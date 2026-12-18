import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const legal = JSON.parse(
  readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
);
const mobile = "http://127.0.0.1:8082";
test.use({ viewport: { width: 390, height: 844 } });

test("consent blocks APIs, refusal stays gated, guide can skip and survives reload", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    requests.push(route.request().url());
    await route.fulfill({
      json: {
        code: "OK",
        data: route.request().url().includes("/feed")
          ? { items: [], nextCursor: null }
          : null,
      },
    });
  });
  await page.goto(mobile);
  await expect(page.getByText("欢迎来到剧光", { exact: true })).toBeVisible();
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "《隐私政策》" }).click();
  await expect(page.getByText("剧光隐私政策", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await page.getByRole("button", { name: "不同意", exact: true }).click();
  await expect(
    page.getByText("需要同意后才能使用", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "暂不使用", exact: true }).click();
  expect(requests).toEqual([]);
  await page.reload();
  await expect(page.getByText("欢迎来到剧光", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "同意并继续", exact: true }).click();
  await expect(
    page.getByLabel("第 1 页，共 4 页", { exact: true }),
  ).toBeVisible();
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(
    page.getByLabel("第 2 页，共 4 页", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "跳过", exact: true }).click();
  await expect(
    page.getByText("故事，正在发生。", { exact: true }),
  ).toBeVisible();
  // The embedded home shell renders before its background request starts.
  await expect.poll(() => requests.some((x) => x.endsWith("/feed"))).toBe(true);
  await page.reload();
  await expect(
    page.getByText("故事，正在发生。", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("欢迎来到剧光", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: ".local/startup-home.png" });
});

test("bundled guides support all four pages; consent revision requires acceptance again", async ({
  page,
}) => {
  await page.addInitScript(
    ({ version }) =>
      localStorage.setItem(
        "juguang.startup.v1",
        JSON.stringify({
          consentVersion: version,
          acceptedAt: new Date().toISOString(),
        }),
      ),
    { version: legal.version },
  );
  await page.route("**/api/v1/**", (r) =>
    r.fulfill({
      json: {
        code: "OK",
        data: r.request().url().includes("/feed") ? { items: [] } : null,
      },
    }),
  );
  await page.goto(mobile);
  await page.getByLabel("引导图 1", { exact: true }).hover();
  await page.mouse.wheel(390, 0);
  await expect(
    page.getByLabel("第 2 页，共 4 页", { exact: true }),
  ).toBeVisible();
  await page.mouse.wheel(-390, 0);
  await expect(
    page.getByLabel("第 1 页，共 4 页", { exact: true }),
  ).toBeVisible();
  for (let i = 1; i < 4; i++) {
    await expect(
      page.getByLabel(`第 ${i} 页，共 4 页`, { exact: true }),
    ).toBeVisible();
    if (i === 1) await page.screenshot({ path: ".local/startup-guide.png" });
    await page.getByRole("button", { name: "下一页", exact: true }).click();
  }
  await expect(
    page.getByLabel("第 4 页，共 4 页", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "开始体验", exact: true }).click();
  await expect(
    page.getByText("故事，正在发生。", { exact: true }),
  ).toBeVisible();
  await page.evaluate(() =>
    localStorage.setItem(
      "juguang.startup.v1",
      JSON.stringify({
        consentVersion: "old",
        acceptedAt: "2025-01-01",
        guideVersion: "0.1.0",
      }),
    ),
  );
  // init script deliberately removed by a fresh page in the same context below.
  const fresh = await page.context().newPage();
  await fresh.goto(mobile);
  await expect(fresh.getByText("欢迎来到剧光", { exact: true })).toBeVisible();
  await fresh.screenshot({ path: ".local/startup-consent.png" });
  await fresh.close();
});

test("two independent legal HTMLs render on mobile and link to one another", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:8080/legal/user-agreement.html");
  await expect(
    page.getByRole("heading", { level: 1, name: "剧光用户协议" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: ".local/user-agreement-preview.png" });
  await page.getByRole("link", { name: "查看隐私政策" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "剧光隐私政策" }),
  ).toBeVisible();
  await page.screenshot({ path: ".local/privacy-policy-preview.png" });
});

test("animated home ad closes and daily frequency persists", async ({
  page,
}) => {
  await page.addInitScript(
    ({ version }) =>
      localStorage.setItem(
        "juguang.startup.v1",
        JSON.stringify({
          consentVersion: version,
          acceptedAt: new Date().toISOString(),
          guideVersion: "0.1.0",
        }),
      ),
    { version: legal.version },
  );
  await page.route("**/api/v1/**", async (r) => {
    if (r.request().url().includes("/home-popup/77/image"))
      return r.fulfill({
        contentType: "image/gif",
        body: readFileSync("tests/fixtures/home-popup.gif"),
      });
    const data = r.request().url().endsWith("/home-popup")
      ? {
          id: "77",
          title: "精彩预告",
          version: 1,
          imageUrl: "/api/v1/home-popup/77/image",
          dramaId: null,
          frequency: "DAILY",
        }
      : r.request().url().includes("/feed")
        ? { items: [] }
        : null;
    return r.fulfill({ json: { code: "OK", data } });
  });
  await page.goto(mobile);
  await expect(
    page.getByRole("button", { name: "关闭广告", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByRole("button", { name: "关闭广告", exact: true })
        .evaluate((el) => {
          let node: Element | null = el;
          while (node) {
            if (Number(getComputedStyle(node).opacity) < 1) return false;
            node = node.parentElement;
          }
          return true;
        }),
    )
    .toBe(true);
  await page.screenshot({ path: ".local/startup-ad.png" });
  await page.getByRole("button", { name: "关闭广告", exact: true }).click();
  await page.reload();
  await expect(
    page.getByText("故事，正在发生。", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "关闭广告", exact: true }),
  ).toHaveCount(0);
});
