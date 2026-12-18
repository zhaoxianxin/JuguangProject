import { test, expect, type Page } from "@playwright/test";

async function mockAdmin(page: Page) {
  const state = { dramas: 0, delay: 0, fail: false };
  await page.route("**/admin/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/me")) {
      data = {
        id: "test-admin",
        username: "operator",
        permissions: ["analytics:read", "catalog:read", "system:audit"],
      };
    } else if (path.endsWith("/metrics")) {
      data = { publishedDramas: 3, playSessions: 0, users: 0, favorites: 0 };
    } else if (path.endsWith("/dramas")) {
      state.dramas++;
      if (state.delay)
        await new Promise((resolve) => setTimeout(resolve, state.delay));
      if (state.fail) {
        await route.fulfill({
          status: 500,
          json: { message: "列表服务暂时不可用" },
        });
        return;
      }
    }
    const query = new URL(route.request().url()).searchParams;
    if (Array.isArray(data) && query.has("page")) {
      const size = Number(query.get("pageSize") || 20),
        total = data.length;
      const totalPages = Math.max(1, Math.ceil(total / size)),
        page = Math.min(Number(query.get("page") || 1), totalPages);
      data = {
        items: data.slice((page - 1) * size, page * size),
        page,
        pageSize: size,
        total,
        totalPages,
      };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("http://127.0.0.1:5173");
  await expect(page.locator(".metric").first()).toContainText("3");
  await expect.poll(() => state.dramas).toBe(1);
  return state;
}

const menu = (page: Page, name: string) =>
  page.locator("nav").getByRole("button", { name });

test("StrictMode menu mounts issue one completed list request, with no canceled requests", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("requestfailed", (request) => {
    if (request.url().includes("/admin/v1/"))
      failures.push(request.failure()?.errorText ?? "failed");
  });
  const state = await mockAdmin(page);
  for (let i = 0; i < 3; i++) {
    await menu(page, "操作日志").click();
    await expect(
      page.getByRole("columnheader", { name: "操作时间" }),
    ).toBeVisible();
    await menu(page, "内容库").click();
    await expect(page.locator(".table-scroll")).toBeVisible();
    expect(state.dramas).toBe(i + 2);
  }
  expect(failures).toEqual([]);
});

test("leaving and returning during a slow request shares it without aborting", async ({
  page,
}) => {
  const state = await mockAdmin(page);
  state.delay = 500;
  const failures: string[] = [];
  page.on("requestfailed", (request) =>
    failures.push(request.failure()?.errorText ?? "failed"),
  );
  await menu(page, "内容库").click();
  await expect.poll(() => state.dramas).toBe(2);
  await menu(page, "操作日志").click();
  await menu(page, "内容库").click();
  await expect(page.locator(".table-scroll")).toBeVisible();
  expect(state.dramas).toBe(2);
  expect(failures).toEqual([]);
});

test("real list failures remain visible and a later visit retries", async ({
  page,
}) => {
  const state = await mockAdmin(page);
  state.fail = true;
  await menu(page, "内容库").click();
  await expect(
    page.getByText("列表服务暂时不可用", { exact: true }),
  ).toBeVisible();
  state.fail = false;
  await menu(page, "操作日志").click();
  await menu(page, "内容库").click();
  await expect(page.locator(".table-scroll")).toBeVisible();
  await expect(
    page.getByText("列表服务暂时不可用", { exact: true }),
  ).toHaveCount(0);
  expect(state.dramas).toBe(3);
});
