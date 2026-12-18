import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const policy = JSON.parse(
  readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
);
const guide = readFileSync("apps/mobile/src/startup/config.ts", "utf8").match(
  /GUIDE_VERSION\s*=\s*"([^"]+)"/,
)![1];
const renderErrors: string[] = [];
test.beforeEach(({ page }) => {
  renderErrors.length = 0;
  page.on("console", (msg) => {
    if (msg.type() === "error" && msg.text().includes("Unexpected text node"))
      renderErrors.push(msg.text());
  });
});
test.afterEach(() => {
  expect(renderErrors).toEqual([]);
});
async function capture(page: Page, path: string) {
  const size = page.viewportSize()!;
  const content = await page.getByTestId("membership-content").boundingBox();
  await page.setViewportSize({
    width: size.width,
    height: Math.ceil(content!.height) + 80,
  });
  await page.screenshot({ path, fullPage: true });
  await page.setViewportSize(size);
}
const list = [
  {
    id: "1",
    name: "剧光月度会员",
    kind: "SUBSCRIPTION",
    credits: 0,
    referencePriceUsd: 9.9,
    storeProductId: "id1",
    basePlanId: "monthly",
    available: false,
  },
  ...[100, 300, 500, 1000].map((credits, i) => ({
    id: String(i + 2),
    name: `${credits} 积分`,
    kind: "CREDITS",
    credits,
    referencePriceUsd: credits / 100,
    storeProductId: `id${i + 2}`,
    basePlanId: null,
    available: false,
  })),
];
async function fixture(
  page: Page,
  { loggedIn = false, member = false, offline = false } = {},
) {
  let fail = offline,
    products = list,
    reads = 0;
  await page.addInitScript(
    ({ consent, guide, loggedIn }) => {
      localStorage.setItem(
        "juguang.startup.v1",
        JSON.stringify({
          consentVersion: consent,
          acceptedAt: new Date().toISOString(),
          guideVersion: guide,
        }),
      );
      if (loggedIn)
        sessionStorage.setItem(
          "juguang.session",
          JSON.stringify({
            accessToken: "fixture-access",
            refreshToken: "fixture-refresh",
            expiresIn: 60,
            user: { id: "5", nickname: "测试用户" },
          }),
        );
    },
    { consent: policy.version, guide, loggedIn },
  );
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: any = null;
    if (path === "/api/v1/store/products") {
      reads++;
      expect(route.request().headers()["authorization"]).toBeUndefined();
      if (fail)
        return route.fulfill({
          status: 503,
          json: { code: "UNAVAILABLE", message: "Service unavailable" },
        });
      data = products;
    }
    if (path === "/api/v1/me/wallet")
      data = {
        balance: 100,
        accountToken: "wallet-fixture",
        isMember: member,
        memberExpiresAt: member ? "2030-01-01T00:00:00Z" : null,
      };
    if (path === "/api/v1/feed")
      data = { items: [], hasMore: false, nextCursor: null };
    await route.fulfill({ json: { code: "OK", data } });
  });
  await page.goto("http://127.0.0.1:8082/membership");
  await expect(
    page
      .getByText("好故事，完整看。", { exact: true })
      .or(page.getByText("每个故事，都能继续。", { exact: true })),
  ).toBeVisible();
  return {
    recover: () => {
      fail = false;
    },
    setProducts: (next: typeof list) => {
      products = next;
    },
    reads: () => reads,
  };
}
test.use({ viewport: { width: 390, height: 844 } });
test("anonymous users see configured products, separate purchase types and clear reference prices", async ({
  page,
}) => {
  await fixture(page);
  await expect(page.getByTestId("store-product-1")).toBeVisible();
  await expect(
    page.getByText("参考价格 · 非商店结算价", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "请在 App 内购买", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "恢复购买", exact: true }),
  ).toBeVisible();
  await capture(page, ".local/membership-subscriptions.png");
  await page.getByRole("tab", { name: "积分购买 · 4" }).click();
  await expect(page.getByTestId("store-product-2")).toBeVisible();
  await expect(page.getByTestId("store-product-3")).toBeVisible();
  await expect(page.getByTestId("store-product-1")).toHaveCount(0);
  await expect(
    page.getByText("一次性购买 · 不自动续费", { exact: true }),
  ).toHaveCount(1);
  await capture(page, ".local/membership-credits.png");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page
    .getByRole("button", { name: "用户协议（服务条款）", exact: true })
    .click();
  await expect(page.getByText("剧光用户协议", { exact: true })).toBeVisible();
});
test("catalog read errors can retry and newly listed products replace the prior list", async ({
  page,
}) => {
  const state = await fixture(page, { offline: true });
  await expect(
    page.getByText("商品暂时加载失败，请重试", { exact: true }),
  ).toBeVisible();
  state.recover();
  await page.getByRole("button", { name: "重新加载商品", exact: true }).click();
  await expect(page.getByTestId("store-product-1")).toBeVisible();
  state.setProducts([{ ...list[0], id: "10", name: "后台新方案" }]);
  await page.getByRole("button", { name: "刷新商品", exact: true }).click();
  await expect(page.getByText("后台新方案", { exact: true })).toBeVisible();
  await expect(page.getByTestId("store-product-1")).toHaveCount(0);
  expect(state.reads()).toBeGreaterThanOrEqual(3);
});
test("signed-in members see verified balance and expiry, including on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await fixture(page, { loggedIn: true, member: true });
  await expect(page.getByText("会员生效中", { exact: true })).toBeVisible();
  await expect(page.getByText("100", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "会员已生效", exact: true }),
  ).toBeDisabled();
  await page.getByRole("tab", { name: "积分购买 · 4" }).click();
  await expect(page.getByTestId("store-product-2")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await capture(page, ".local/membership-narrow.png");
});

test("swiping browses only, taps select a tier and refresh never checks out a removed product", async ({
  page,
}) => {
  const state = await fixture(page);
  await page.getByRole("tab", { name: "积分购买 · 4" }).click();
  const rail = page.getByTestId("credit-carousel");
  const summary = page.getByTestId("credit-summary");
  await expect(rail.getByRole("radio")).toHaveCount(4);
  await expect(summary).toContainText("已选 100 积分");
  await rail.scrollIntoViewIfNeeded();
  await rail.hover();
  await page.mouse.wheel(650, 0);
  await expect
    .poll(() => rail.evaluate((e) => e.scrollLeft))
    .toBeGreaterThan(150);
  await expect(summary).toContainText("已选 100 积分");
  await page.getByTestId("store-product-5").click();
  await expect(page.getByTestId("store-product-5")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(summary).toContainText(/已选 1,?000 积分/);
  await expect(page.getByRole("button", { name: "下一档" })).toBeDisabled();
  await page.getByRole("button", { name: "上一档" }).click();
  await expect(summary).toContainText("已选 500 积分");
  await page.getByRole("tab", { name: "会员订阅" }).click();
  await page.getByRole("tab", { name: "积分购买" }).click();
  await expect(summary).toContainText("已选 500 积分");
  await expect
    .poll(() => rail.evaluate((e) => e.scrollLeft))
    .toBeGreaterThan(160);
  state.setProducts([list[0], list[2], list[1]]);
  await page.getByRole("button", { name: "刷新商品", exact: true }).click();
  await expect(rail.getByRole("radio")).toHaveCount(2);
  await expect(summary).toContainText("已选 100 积分");
  await expect(page.getByRole("button", { name: "上一档" })).toBeDisabled();
});

test("local preview cards remain selectable without enabling a payment", async ({
  page,
}) => {
  const state = await fixture(page, { loggedIn: true });
  state.setProducts(
    list.map((p) =>
      p.credits > 100 ? { ...p, preview: true, storeProductId: "" } : p,
    ),
  );
  await page.getByRole("tab", { name: "积分购买" }).click();
  await page.getByRole("button", { name: "刷新商品", exact: true }).click();
  await page.getByTestId("store-product-3").click();
  await expect(page.getByTestId("credit-summary")).toContainText(
    "已选 300 积分",
  );
  await expect(page.getByRole("button", { name: "仅供预览" })).toBeDisabled();
  await expect(page.getByTestId("store-product-3")).toContainText("USD 3.00");
  await expect
    .poll(() =>
      page.getByTestId("credit-carousel").evaluate((e) => e.scrollLeft),
    )
    .toBeGreaterThan(40);
  await capture(page, ".local/membership-credit-selection.png");
});

test("credit cards zoom at the nearest reachable center without empty end spacers", async ({
  page,
}) => {
  const state = await fixture(page);
  await page.getByRole("tab", { name: "积分购买" }).click();
  const rail = page.getByTestId("credit-carousel");
  const check = async (id: string) => {
    const card = page.getByTestId("store-product-" + id);
    await expect(card).toHaveAttribute("aria-checked", "true");
    await expect
      .poll(() =>
        rail.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          const selected = element
            .querySelector('[aria-checked="true"]')!
            .getBoundingClientRect();
          const cards = element.querySelectorAll('[role="radio"]');
          if (cards[0].getAttribute("aria-checked") === "true")
            return Math.abs(selected.left - bounds.left - 20);
          if (cards[cards.length - 1].getAttribute("aria-checked") === "true")
            return Math.abs(bounds.right - selected.right - 20);
          return Math.abs(
            (selected.left + selected.right - bounds.left - bounds.right) / 2,
          );
        }),
      )
      .toBeLessThan(1.1);
    await expect
      .poll(() =>
        rail.evaluate((element) => {
          const main = element
            .querySelector('[aria-checked="true"]')!
            .getBoundingClientRect();
          const others = Array.from(
            element.querySelectorAll('[aria-checked="false"]'),
            (e) => e.getBoundingClientRect().width,
          );
          return main.width / Math.max(...others);
        }),
      )
      .toBeGreaterThan(1.2);
  };
  await check("2");
  await page.getByTestId("store-product-3").click();
  await check("3");
  await page.setViewportSize({ width: 320, height: 740 });
  await check("3");
  await page.getByRole("button", { name: "下一档" }).click();
  await check("4");
  await page.getByRole("button", { name: "下一档" }).click();
  await check("5");
  await page.setViewportSize({ width: 600, height: 800 });
  await check("5");
  await page.setViewportSize({ width: 390, height: 844 });
  await check("5");
  state.setProducts([list[1], list[4]]);
  await page.getByRole("button", { name: "刷新商品", exact: true }).click();
  await expect(rail.getByRole("radio")).toHaveCount(2);
  await expect
    .poll(() => rail.evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBe(0);
  await page.getByTestId("store-product-2").click();
  await expect(rail.getByRole("radio").first()).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect.poll(() => rail.evaluate((e) => e.scrollLeft)).toBe(0);
  state.setProducts([list[4]]);
  await page.getByRole("button", { name: "刷新商品", exact: true }).click();
  await expect(rail.getByRole("radio")).toHaveCount(1);
  await expect
    .poll(() => rail.evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBe(0);
});
