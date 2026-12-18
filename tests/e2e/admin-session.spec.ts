import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const credentials = JSON.parse(readFileSync(".local/development.json", "utf8"));
async function login(page: Page, role: string) {
  await page.goto("http://127.0.0.1:5173");
  await page.getByLabel("账号", { exact: true }).fill(role);
  await page
    .locator("input[type=password]")
    .fill(credentials[`DRAMA_${role.toUpperCase()}_PASSWORD`]);
  await page.getByRole("button", { name: "进入工作空间" }).click();
  await expect(page.locator("nav")).toBeVisible();
}
const tokens = (page: Page) =>
  page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("juguang.admin.tokens")!),
  );
test("three tabs in one browser keep independent admin accounts and logout", async ({
  context,
}) => {
  const pages = await Promise.all([
    context.newPage(),
    context.newPage(),
    context.newPage(),
  ]);
  for (const [i, role] of ["editor", "reviewer", "operator"].entries())
    await login(pages[i], role);
  for (const [i, role] of ["editor", "reviewer", "operator"].entries())
    expect((await tokens(pages[i])).user.username).toBe(role);
  await pages[0].getByRole("button", { name: "退出登录" }).click();
  await expect(
    pages[0].getByRole("button", { name: "进入工作空间" }),
  ).toBeVisible();
  for (const page of pages.slice(1)) {
    await page.reload();
    await expect(page.locator("nav")).toBeVisible();
  }
  expect(
    (await context.cookies()).some((c) => c.name === "DRAMA_ADMIN_SESSION"),
  ).toBe(false);
});
test("concurrent 401s refresh once and retry; refresh 401 clears only this tab", async ({
  page,
}) => {
  await login(page, "editor");
  const previous = (await tokens(page)).accessToken;
  let refreshes = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/session/refresh")) refreshes++;
  });
  await page.route("**/admin/v1/me", async (route) => {
    if (route.request().headers().authorization === `Bearer ${previous}`)
      await route.fulfill({ status: 401, json: { code: "AUTH_EXPIRED" } });
    else await route.continue();
  });
  const result = await page.evaluate(async () => {
    const { adminApi } = await import("/src/api.ts");
    return Promise.all([
      adminApi("/me"),
      adminApi("/me", { method: "GET" }),
      adminApi("/me", { method: "GET" }),
    ]);
  });
  expect(result).toHaveLength(3);
  expect(refreshes).toBe(1);
  expect((await tokens(page)).accessToken).not.toBe(previous);
  await page.unroute("**/admin/v1/me");
  await page.route("**/admin/v1/me", (r) =>
    r.fulfill({ status: 401, json: { code: "AUTH_EXPIRED" } }),
  );
  await page.route("**/admin/v1/session/refresh", (r) =>
    r.fulfill({ status: 401, json: { code: "AUTH_EXPIRED" } }),
  );
  await page.evaluate(async () => {
    const { adminApi } = await import("/src/api.ts");
    await adminApi("/me").catch(() => {});
  });
  await expect(
    page.getByRole("button", { name: "进入工作空间" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => sessionStorage.getItem("juguang.admin.tokens")),
  ).toBeNull();
});
