import { test, expect, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";

const site = "http://127.0.0.1:8082";
const api = "http://127.0.0.1:8080/api/v1";
const common = {
  active: true,
  startsAt: "2020-01-01T00:00:00Z",
  endsAt: "2099-01-01T00:00:00Z",
  daysDone: 0,
  categories: 0,
  episodes: 0,
  watchMs: 0,
  score: 0,
};
const sign = {
  ...common,
  id: "101",
  title: "每日领积分",
  type: "CHECKIN",
  rules: { days: 7, dailyPoints: 1, completionPoints: 10 },
};
const video = {
  ...common,
  id: "102",
  title: "看剧挑战",
  type: "VIDEO",
  rules: {
    categoryGoal: 2,
    episodeGoal: 5,
    secondsGoal: 600,
    tiers: [{ through: 1, points: 100 }],
    minPercent: 100,
  },
};
test.use({ viewport: { width: 390, height: 844 } });
async function prepare(page: Page, tasks = [sign, video]) {
  const policy = JSON.parse(
    readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
  );
  const guide = readFileSync("apps/mobile/src/startup/config.ts", "utf8").match(
    /GUIDE_VERSION\s*=\s*"([^"]+)"/,
  )![1];
  await page.addInitScript(
    ({ guide, consentVersion }) => {
      localStorage.setItem(
        "juguang.startup.v1",
        JSON.stringify({
          guideVersion: guide,
          consentVersion,
          acceptedAt: new Date().toISOString(),
        }),
      );
    },
    { guide, consentVersion: policy.version },
  );
  await page.route("**/api/v1/home-popup", (r) =>
    r.fulfill({ json: { code: "OK", data: null } }),
  );
  await page.route("**/api/v1/tasks**", (r) => {
    const last = new URL(r.request().url()).pathname.split("/").at(-1);
    return r.fulfill({
      json: {
        code: "OK",
        data: last === "tasks" ? tasks : tasks.find((t) => t.id === last),
      },
    });
  });
  return page.getByRole("button", { name: /^任务：/ });
}
async function drag(page: Page, icon: Locator, x: number, y: number) {
  const box = (await icon.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 14 });
  await page.mouse.up();
}
async function edge(icon: Locator, x: number) {
  await expect
    .poll(async () => Math.round((await icon.boundingBox())?.x ?? -1), {
      timeout: 3500,
    })
    .toBe(x);
}
test("only three tabs float tasks, visiting profile keeps the dock until cold start", async ({
  page,
}) => {
  const icon = await prepare(page);
  await page.goto(site);
  await expect(icon).toBeVisible({ timeout: 30000 });
  await edge(icon, 312);
  await drag(page, icon, 115, 2);
  await edge(icon, 12);
  expect((await icon.boundingBox())!.y).toBeGreaterThanOrEqual(72);
  for (const label of ["剧场", "追剧", "我的", "推荐"]) {
    await page
      .getByText(label, { exact: true })
      .last()
      .click({ timeout: 5000 });
    await expect(page).toHaveURL(
      site +
        { 剧场: "/theater", 追剧: "/following", 我的: "/me", 推荐: "/" }[label],
    );
    if (label === "我的") {
      await expect(page.getByText("我的任务", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("button", { name: "历史任务" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /看剧挑战，/ }),
      ).toBeVisible();
      await expect(icon).toHaveCount(0);
    } else {
      await expect(icon).toHaveCount(1);
      await edge(icon, 12);
    }
  }
  await expect(
    page.getByRole("button", { name: "任务：看剧挑战" }),
  ).toBeVisible({ timeout: 10000 });
  await drag(page, icon, 245, 843);
  await edge(icon, 312);
  expect((await icon.boundingBox())!.y).toBeLessThanOrEqual(680);
  await drag(page, icon, 95, 380);
  await edge(icon, 12);
  await page.setViewportSize({ width: 320, height: 568 });
  await edge(icon, 12);
  await page.reload();
  await edge(icon, 242);
  expect(Math.round((await icon.boundingBox())!.y)).toBe(404);
});
test("video task appears on detail, disappears throughout playback and returns on back", async ({
  page,
  request,
}) => {
  const feed = (await (await request.get(api + "/feed")).json()).data;
  const drama = feed.items.find((x: any) => x.title === "星河来信 · 演示");
  test.skip(!drama, "需要本地演示剧集");
  const icon = await prepare(page);
  await page.goto(site + "/drama/" + drama.id);
  await expect(icon).toHaveAccessibleName("任务：看剧挑战", { timeout: 20000 });
  await drag(page, icon, 120, 270);
  await edge(icon, 12);
  await page
    .getByText(/立即观看/)
    .first()
    .click({ timeout: 8000 });
  await expect(page.getByRole("button", { name: "全屏播放" })).toBeVisible();
  await expect(icon).toHaveCount(0);
  await page.getByRole("button", { name: "全屏播放" }).click();
  await expect(page.getByRole("button", { name: "退出全屏" })).toBeVisible();
  await expect(icon).toHaveCount(0);
  await page.getByRole("button", { name: "退出全屏" }).click();
  await expect(page.getByRole("button", { name: "全屏播放" })).toBeVisible();
  await expect(icon).toHaveCount(0);
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await expect(icon).toHaveAccessibleName("任务：看剧挑战");
  await edge(icon, 12);
  await icon.click();
  await expect(page.getByText("观看进度", { exact: true })).toBeVisible();
  await expect(icon).toHaveCount(0);
});
test("a check-in alone never floats on a drama or a playing episode", async ({
  page,
}) => {
  const icon = await prepare(page, [sign]);
  await page.goto(site);
  await expect(icon).toBeVisible();
  const feed = (await (await page.request.get(api + "/feed")).json()).data;
  const drama = feed.items.find((x: any) => x.title === "星河来信 · 演示");
  test.skip(!drama, "需要本地演示剧集");
  await page.goto(site + "/drama/" + drama.id);
  await expect(page.getByText(/立即观看/).first()).toBeVisible();
  await expect(icon).toHaveCount(0);
  await page
    .getByText(/立即观看/)
    .first()
    .click();
  await expect(page.getByRole("button", { name: "全屏播放" })).toBeVisible();
  await expect(icon).toHaveCount(0);
});

test.describe("touch gestures", () => {
  test.use({ hasTouch: true });
  test("touch drag stays on the page, cancellation docks and a tap opens the task", async ({
    page,
  }) => {
    const icon = await prepare(page, [video]);
    await page.goto(site);
    await edge(icon, 312);
    const touch = await page.context().newCDPSession(page);
    const start = (await icon.boundingBox())!;
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: start.x + 33, y: start.y + 37 }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 112, y: 302 }],
    });
    await expect
      .poll(async () => Math.round((await icon.boundingBox())!.x))
      .toBe(79);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchCancel",
      touchPoints: [],
    });
    await edge(icon, 12);
    await icon.tap();
    await expect(page.getByText("观看进度", { exact: true })).toBeVisible();
  });
});
