import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const policy = JSON.parse(
  readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
);
const guide = readFileSync("apps/mobile/src/startup/config.ts", "utf8").match(
  /GUIDE_VERSION\s*=\s*"([^"]+)"/,
)![1];
const origin = "http://127.0.0.1:8082";
test.use({ viewport: { width: 390, height: 844 } });
async function accepted(page: Page) {
  await page.addInitScript(
    ({ consent, guide }) =>
      localStorage.setItem(
        "juguang.startup.v1",
        JSON.stringify({
          consentVersion: consent,
          acceptedAt: new Date().toISOString(),
          guideVersion: guide,
        }),
      ),
    { consent: policy.version, guide },
  );
}
const drama = (title: string) => ({
  id: "501",
  title,
  coverUrl: "/api/v1/covers/501",
  contentType: "COMIC",
  episodeCount: 2,
  serialStatus: "COMPLETED",
  aiDisclosure: { status: "NON_AI", text: "演示" },
});
test("cached home renders before background refresh finishes, then replaces data after success", async ({
  page,
}) => {
  await accepted(page);
  let phase = "first";
  let delayed: (() => Promise<void>) | undefined;
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/covers/"))
      return route.fulfill({
        contentType: "image/png",
        body: readFileSync("apps/mobile/assets/startup/guide-1.png"),
      });
    if (path === "/api/v1/feed") {
      if (phase === "delayed")
        return new Promise<void>((resolve) => {
          delayed = async () => {
            await route.fulfill({
              json: {
                code: "OK",
                data: {
                  items: [drama("更新后的作品")],
                  nextCursor: null,
                  hasMore: false,
                },
              },
            });
            resolve();
          };
        });
      if (phase === "offline") return route.abort();
      return route.fulfill({
        json: {
          code: "OK",
          data: {
            items: [drama("缓存中的作品")],
            nextCursor: null,
            hasMore: false,
          },
        },
      });
    }
    return route.fulfill({
      json: { code: "OK", data: path.endsWith("/home-popup") ? null : [] },
    });
  });
  await page.goto(origin);
  await expect(
    page.getByText("缓存中的作品", { exact: true }).first(),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(localStorage).some(
          (k) =>
            k.startsWith("juguang.public-catalog.") &&
            localStorage[k].includes("缓存中的作品"),
        ),
      ),
    )
    .toBe(true);
  phase = "delayed";
  await page.reload();
  await expect(
    page.getByText("缓存中的作品", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("已显示缓存内容，正在后台更新。", { exact: true }),
  ).toBeVisible();
  await expect.poll(() => !!delayed).toBe(true);
  await delayed!();
  await expect(
    page.getByText("更新后的作品", { exact: true }).first(),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(localStorage).some(
          (k) =>
            k.startsWith("juguang.public-catalog.") &&
            localStorage[k].includes("更新后的作品"),
        ),
      ),
    )
    .toBe(true);
  phase = "offline";
  await page.reload();
  await expect(
    page.getByText("更新后的作品", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("网络暂时不可用，正在显示已缓存内容。", { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: ".local/mobile-offline-cache.png" });
});
test("fresh install reaches the bundled legal and guide screens without any API", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/v1/**", (route) => {
    calls++;
    return route.abort();
  });
  await page.goto(origin);
  await expect(page.getByText("欢迎来到剧光", { exact: true })).toBeVisible();
  expect(calls).toBe(0);
  await page.getByRole("button", { name: "同意并继续", exact: true }).click();
  await expect(
    page.getByLabel("第 1 页，共 4 页", { exact: true }),
  ).toBeVisible();
  expect(calls).toBe(0);
  await page.getByRole("button", { name: "跳过", exact: true }).click();
  await expect(
    page.getByText("故事，正在发生。", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "重新加载", exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText(/Development servers|Enter URL|服务器配置/),
  ).toHaveCount(0);
  await page.screenshot({ path: ".local/mobile-fresh-offline.png" });
});

test("first connection failure recovers after network access is allowed without restarting the app", async ({ page }) => {
  await accepted(page);
  let attempts = 0;
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/feed") {
      attempts++;
      if (attempts === 1) return route.abort("internetdisconnected");
      return route.fulfill({json:{code:"OK",data:{items:[drama("网络授权后已恢复")],nextCursor:null,hasMore:false}}});
    }
    if (path.includes("/covers/")) return route.fulfill({contentType:"image/png",body:readFileSync("apps/mobile/assets/startup/guide-1.png")});
    return route.fulfill({json:{code:"OK",data:path.endsWith("/home-popup")?null:[]}});
  });
  await page.goto(origin);
  await expect(page.getByText("网络授权后已恢复",{exact:true}).first()).toBeVisible({timeout:10000});
  expect(attempts).toBe(2);
});
