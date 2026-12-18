import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const origin = process.env.TASK_TEST_ORIGIN;
test.skip(!origin, "由 scripts/test_engagement_tasks.py --ui 启动临时任务服务");
const site = "http://127.0.0.1:8082";
async function proxy(page: Page) {
  await page.route(/\/(admin|api)\/v1\//, async (route) => {
    const u = new URL(route.request().url());
    if (route.request().method() === "OPTIONS")
      return route.fulfill({
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "*",
          "Access-Control-Allow-Methods":
            "GET, PUT, POST, DELETE, PATCH, OPTIONS",
        },
      });
    const response = await route.fetch({ url: origin + u.pathname + u.search });
    await route.fulfill({
      response,
      headers: { ...response.headers(), "access-control-allow-origin": "*" },
    });
  });
}
test("editor and reviewer publish two tasks, viewer signs once, claims and opens ranking/history", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(110000);
  const creds = JSON.parse(readFileSync(".local/development.json", "utf8"));
  await proxy(page);
  async function admin(role: string) {
    await page.goto("http://127.0.0.1:5173");
    await page.getByLabel("账号", { exact: true }).fill(role);
    await page
      .locator("input[type=password]")
      .fill(creds["DRAMA_" + role.toUpperCase() + "_PASSWORD"]);
    await page.getByRole("button", { name: "进入工作空间" }).click();
    await page.getByRole("button", { name: "用户任务", exact: true }).click();
  }
  await admin("editor");
  for (const [name, video] of [
    ["七日签到测试", false],
    ["看剧挑战测试", true],
  ] as const) {
    await page.getByRole("button", { name: "新建任务" }).click();
    await page.getByLabel("任务名称").fill(name);
    if (video) {
      await page.getByLabel("任务类型").selectOption("VIDEO");
      await expect(page.getByText("观看目标")).toBeVisible();
      await page.getByLabel("参与奖（积分，0 表示关闭）").fill("3");
    } else {
      await expect(page.getByLabel("签到次数（天）")).toHaveValue("7");
      await expect(page.getByLabel("每次奖励（积分）")).toHaveValue("1");
      await page.getByLabel("签到次数（天）").fill("1");
      await page
        .getByLabel("上传任务图标")
        .setInputFiles("tests/fixtures/home-popup.gif");
      await expect(page.locator(".task-upload img")).toBeVisible();
    }
    await page.getByRole("button", { name: "保存草稿" }).click();
    const row = page.getByRole("row").filter({ hasText: name });
    await row.getByRole("button", { name: "提交审核" }).click();
    await expect(row).toContainText("待审核");
  }
  await page.getByRole("button", { name: "退出登录", exact: true }).click();
  await expect(page.getByLabel("账号", { exact: true })).toBeVisible();
  await admin("reviewer");
  await expect(page.getByRole("button", { name: "新建任务" })).toHaveCount(0);
  for (const name of ["七日签到测试", "看剧挑战测试"]) {
    const row = page.getByRole("row").filter({ hasText: name });
    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "审核并上架" }).click();
    await expect(row).toContainText("进行中");
  }
  await page.screenshot({ path: ".local/task-review.png", fullPage: true });
  const viewer = await context.newPage();
  await proxy(viewer);
  await viewer.setViewportSize({ width: 390, height: 844 });
  const guide = readFileSync("apps/mobile/src/startup/config.ts", "utf8").match(
    /GUIDE_VERSION\s*=\s*"([^"]+)"/,
  )![1];
  const consentVersion = JSON.parse(
    readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
  ).version;
  const phone = "19900000078",
    deviceId = "ui-task";
  async function post(path: string, data: any) {
    const response = await request.post(origin + "/api/v1/auth/sms/" + path, {
      data,
      headers: { "Idempotency-Key": crypto.randomUUID() },
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data;
  }
  const c = await post("challenges", { phone, deviceId, purpose: "LOGIN" });
  const session = await post("login", {
    phone,
    deviceId,
    code: "123456",
    challengeId: c.challengeId,
  });
  await viewer.addInitScript(
    ({ guide, consentVersion, session }) => {
      localStorage.setItem(
        "juguang.startup.v1",
        JSON.stringify({
          guideVersion: guide,
          consentVersion,
          acceptedAt: new Date().toISOString(),
        }),
      );
      sessionStorage.setItem("juguang.session", JSON.stringify(session));
    },
    { guide, consentVersion, session },
  );
  await viewer.goto(site);
  await expect(viewer.getByText("签到任务完成", { exact: true })).toBeVisible({
    timeout: 40000,
  });
  await viewer.screenshot({
    path: ".local/task-completion.png",
    animations: "disabled",
  });
  await viewer.getByRole("button", { name: "领取 10 积分" }).click();
  await expect(viewer.getByText("签到任务完成", { exact: true })).toHaveCount(
    0,
  );
  await expect(viewer.getByText("奖励已到账", { exact: true })).toBeVisible();
  await viewer.getByRole("button", { name: "知道了" }).click();
  const video = viewer.getByRole("button", { name: "任务：看剧挑战测试" });
  await expect(video).toBeVisible({ timeout: 11000 });
  await video.click();
  await expect(viewer.getByText("观看进度", { exact: true })).toBeVisible();
  await expect(viewer.getByText("参与奖", { exact: true })).toBeVisible();
  await viewer.screenshot({ path: ".local/task-video.png" });
  await viewer.goto(site + "/me");
  await expect(viewer.getByText("我的任务", { exact: true })).toBeVisible();
  await viewer.getByRole("button", { name: "历史任务" }).click();
  await expect(viewer.getByText("我参与的任务 · 共 1 个")).toBeVisible();
  await viewer
    .getByRole("button", { name: /七日签到测试，已领 10 积分/ })
    .last()
    .click({ timeout: 8000 });
  await expect(viewer.getByText("任务奖励 10 积分已到账")).toBeVisible();
  await expect(viewer.getByText("签到任务完成", { exact: true })).toHaveCount(
    0,
  );
  // Replace the completed one-day task with a default task on the same local test service.
  page.once("dialog", (d) => d.accept());
  const first = page.getByRole("row").filter({ hasText: "七日签到测试" });
  await first.getByRole("button", { name: "下架" }).click();
  await expect(first).toContainText("已下架");
  await page.getByRole("button", { name: "退出登录", exact: true }).click();
  await expect(page.getByLabel("账号", { exact: true })).toBeVisible();
  await admin("editor");
  await page.getByRole("button", { name: "新建任务" }).click();
  await page.getByLabel("任务名称").fill("每日领积分");
  await page.getByRole("button", { name: "保存草稿" }).click();
  const daily = page.getByRole("row").filter({ hasText: "每日领积分" });
  await daily.getByRole("button", { name: "提交审核" }).click();
  await expect(daily).toContainText("待审核");
  await page.getByRole("button", { name: "退出登录", exact: true }).click();
  await expect(page.getByLabel("账号", { exact: true })).toBeVisible();
  await admin("reviewer");
  page.once("dialog", (d) => d.accept());
  await daily.getByRole("button", { name: "审核并上架" }).click();
  await expect(daily).toContainText("进行中");
  await viewer.goto(site);
  await expect(viewer.getByText("签到成功", { exact: true })).toBeVisible();
  await expect(viewer.getByText(/再签到 6 天可领取 10 积分/)).toBeVisible();
  await viewer.getByRole("button", { name: "知道了" }).click();
  await viewer.goto(site + "/me");
  await expect(
    viewer.getByRole("button", { name: "每日领积分，今日已签" }),
  ).toBeVisible();
  await expect(viewer.getByText("签到成功", { exact: true })).toHaveCount(0);
  await viewer
    .getByRole("button", { name: "每日领积分，今日已签" })
    .scrollIntoViewIfNeeded();
  await viewer.screenshot({
    path: ".local/task-me.png",
    animations: "disabled",
  });
});
