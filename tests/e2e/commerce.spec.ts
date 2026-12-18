import { test, expect } from "@playwright/test";
const rows = Array.from({ length: 13 }, (_, i) => ({
  id: String(i + 1),
  code: i === 0 ? "vip_monthly" : "credits_" + i,
  name: i === 0 ? "剧光月度会员" : "积分商品 " + (i + 1),
  kind: i === 0 ? "SUBSCRIPTION" : "CREDITS",
  price_usd: 1,
  credits: i === 0 ? 0 : 100,
  apple_product_id: "id" + (i + 1),
  google_product_id: i === 2 ? null : "id" + (i + 1),
  google_base_plan_id: i === 0 ? "monthly" : null,
  enabled: false,
  version: 0,
}));
async function mock(page: any, write: boolean) {
  await page.route("**/admin/v1/**", async (route: any) => {
    const url = new URL(route.request().url());
    let data: any = [];
    if (url.pathname === "/admin/v1/me")
      data = {
        id: "1",
        username: write ? "editor" : "reviewer",
        permissions: ["commerce:read", ...(write ? ["commerce:write"] : [])],
      };
    if (url.pathname === "/admin/v1/store/products") {
      const page = Number(url.searchParams.get("page") || 1),
        pageSize = Number(url.searchParams.get("pageSize") || 10);
      data = {
        items: rows.slice((page - 1) * pageSize, page * pageSize),
        page,
        pageSize,
        total: rows.length,
        totalPages: Math.ceil(rows.length / pageSize),
      };
    }
    if (
      url.pathname === "/admin/v1/store/purchases" ||
      url.pathname === "/admin/v1/store/credits"
    )
      data = { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
    await route.fulfill({ json: { code: "OK", data } });
  });
  await page.goto("http://127.0.0.1:5173");
  await page
    .getByRole("heading", { name: "订阅与商品", exact: true, level: 2 })
    .waitFor();
}
test("editor paginates products and the compact product modal keeps footer visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await mock(page, true);
  await expect(page.locator("tbody tr")).toHaveCount(10);
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByRole("button", { name: "新增商品", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "新增商品" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "保存商品" }),
  ).toBeInViewport();
  const rect = await dialog.boundingBox();
  expect(rect!.height).toBeLessThanOrEqual(672);
  await page.screenshot({ path: ".local/commerce-product-dialog.png" });
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await page.getByRole("button", { name: "购买与订阅", exact: true }).click();
  await expect(page.getByText("暂无记录", { exact: true })).toBeVisible();
});
test("reviewer can inspect commerce but cannot create or edit products", async ({
  page,
}) => {
  await mock(page, false);
  await expect(page.locator("tbody tr")).toHaveCount(10);
  await expect(
    page.getByRole("button", { name: "新增商品", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "编辑", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "积分流水", exact: true }).click();
  await expect(page.getByText("暂无记录", { exact: true })).toBeVisible();
});

test("Google plans appear in parentheses only for mapped subscriptions", async ({
  page,
}) => {
  await mock(page, true);
  const google = page.locator("tbody tr td:nth-child(5)");
  await expect(google.nth(0)).toHaveText("id1（monthly）");
  await expect(google.nth(1)).toHaveText("id2");
  await expect(google.nth(2)).toHaveText("未关联");
  await page
    .locator("tbody tr")
    .first()
    .getByRole("button", { name: "编辑" })
    .click();
  await expect(page.getByLabel("Google Play 产品 ID")).toHaveValue("id1");
  await expect(page.getByLabel("Google 基础方案 ID")).toHaveValue("monthly");
});
