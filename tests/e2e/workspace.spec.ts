import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const credentials = JSON.parse(readFileSync(".local/development.json", "utf8"));
test("operator can view live data, content and audit log", async ({ page }) => {
  await page.goto("http://127.0.0.1:5173");
  await page.getByLabel("账号", { exact: true }).fill("operator");
  await page
    .locator("input[type=password]")
    .fill(credentials.DRAMA_OPERATOR_PASSWORD);
  await page.getByRole("button", { name: "进入工作空间" }).click();
  await expect(
    page.getByRole("heading", { name: "每一个好故事，都值得被看见。" }),
  ).toBeVisible();
  const token = await page.evaluate(
    () =>
      JSON.parse(sessionStorage.getItem("juguang.admin.tokens")!).accessToken,
  );
  const metrics = (
    await (
      await page.request.get("http://127.0.0.1:5173/admin/v1/metrics", {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()
  ).data;
  await expect(page.locator(".metric").first()).toContainText(
    String(metrics.publishedDramas),
  );
  await page.screenshot({ path: ".local/admin-overview.png", fullPage: true });
  await page.locator("nav").getByRole("button", { name: "内容库" }).click();
  await expect(
    page
      .locator("tbody tr")
      .filter({ hasText: /星河来信 · 演示|落日之后 · 演示|山海之间 · 演示/ }),
  ).toHaveCount(3);
  await page
    .locator("tbody tr")
    .filter({ hasText: "山海之间 · 演示" })
    .getByRole("button", { name: "管理", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "山海之间 · 演示" }),
  ).toBeVisible();
  await expect(page.locator(".episode-row")).toHaveCount(2);
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await page.locator("nav").getByRole("button", { name: "操作日志" }).click();
  await expect(page.locator("tbody tr").first()).toBeVisible();
});
test("mobile preview discovers, searches, selects episodes and signs in", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:8082");
  await expect(page.getByText("故事，正在发生。")).toBeVisible();
  await expect(page.getByText("山海之间 · 演示").first()).toBeVisible();
  await page.screenshot({ path: ".local/mobile-home.png", fullPage: true });
  await page.getByLabel("搜索作品", { exact: true }).click();
  await page.getByRole("textbox", { name: "搜索作品" }).fill("星河");
  await expect(page.getByText("星河来信 · 演示").first()).toBeVisible();
  await expect(page.getByText("搜索结果", { exact: true })).toBeVisible();
  await page.getByLabel("观看星河来信 · 演示").last().click();
  await expect(page.getByText("全部剧集")).toBeVisible();
  await page.getByLabel("播放第1集").click();
  await expect(page.getByText("选集 · 2 集", { exact: false })).toBeVisible();
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
    )
    .toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: ".local/mobile-player.png" });
  await page.getByText("♡  追剧", { exact: true }).click();
  await expect(page.getByText("欢迎来到剧光。")).toBeVisible();
  await page
    .getByRole("textbox", { name: "手机号码" })
    .fill(
      "1990000" + String(Math.floor(Math.random() * 10000)).padStart(4, "0"),
    );
  await page.getByRole("checkbox").click();
  await page.getByRole("button", { name: "获取验证码" }).click();
  await page
    .getByRole("textbox", { name: "验证码", exact: true })
    .fill("123456");
  await page.getByRole("button", { name: "登录并继续" }).click();
  await expect(page.getByText("选集 · 2 集", { exact: false })).toBeVisible();
  expect(errors).toEqual([]);
});

test("editor uploads a real cover with streaming hash verification", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5173");
  await page.getByLabel("账号", { exact: true }).fill("editor");
  await page
    .locator("input[type=password]")
    .fill(credentials.DRAMA_EDITOR_PASSWORD);
  await page.getByRole("button", { name: "进入工作空间" }).click();
  await page.locator("nav").getByRole("button", { name: "素材与任务" }).click();
  await page.locator(".upload-controls select").selectOption("COVER");
  await page
    .locator("input[type=file]")
    .setInputFiles(".local/demo/cover-0.png");
  await expect(page.getByRole("status")).toContainText("文件已接收");
});

test("admin logout clears the browser session and returns to login", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5173");
  await page.getByLabel("账号", { exact: true }).fill("operator");
  await page
    .locator("input[type=password]")
    .fill(credentials.DRAMA_OPERATOR_PASSWORD);
  await page.getByRole("button", { name: "进入工作空间" }).click();
  await expect(page.locator("nav")).toBeVisible();
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/admin/v1/session") &&
      r.request().method() === "DELETE",
  );
  await page.getByRole("button", { name: "退出登录" }).click();
  expect((await response).status()).toBe(204);
  await expect(
    page.getByRole("button", { name: "进入工作空间" }),
  ).toBeVisible();
  expect(
    (await page.context().cookies()).some(
      (c) => c.name === "DRAMA_ADMIN_SESSION",
    ),
  ).toBe(false);
  expect(
    await page.evaluate(() => sessionStorage.getItem("juguang.csrf")),
  ).toBeNull();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "进入工作空间" }),
  ).toBeVisible();
});
