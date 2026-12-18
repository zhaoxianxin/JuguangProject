import { test, expect, type Page } from "@playwright/test";

async function workspace(page: Page) {
  const user = {
    id: "1",
    username: "operator",
    permissions: [
      "catalog:read",
      "catalog:write",
      "moderation:review",
      "media:read",
      "media:write",
      "media:delete",
      "app-package:read",
      "app-package:write",
      "campaign:write",
      "system:rbac",
      "system:audit",
      "support:handle",
    ],
  };
  const stamp = "2026-12-11T00:00:00Z";
  const rows = (make: (n: number) => any) =>
    Array.from({ length: 235 }, (_, i) => make(i + 1));
  const datasets: Record<string, any[]> = {
    dramas: rows((n) => ({
      id: String(n),
      title: "作品-" + String(n).padStart(3, "0"),
      revisionId: "3",
      episodeCount: 35,
      contentType: "HYBRID",
      status: n % 2 ? "DRAFT" : "OFFLINE",
      reviewStatus: n % 3 ? "DRAFT" : "SUBMITTED",
      version: 0,
    })),
    "media-assets": rows((n) => ({
      id: "media-" + n,
      name: "素材-" + n,
      originalFilename: "file-" + n + ".txt",
      kind: "LICENSE",
      mimeType: "text/plain",
      sizeBytes: 100,
      status: "READY",
      version: 0,
      referenceCount: 0,
    })),
    "media-tasks": rows((n) => ({
      id: "task-" + n,
      assetId: "media-" + n,
      status: "SUCCEEDED",
      attempt: 1,
      error: "",
    })),
    "app-packages": rows((n) => ({
      id: "package-" + n,
      versionName: "0.1." + n,
      runtimeVersion: "test-pagination",
      platforms: ["ios"],
      status: "DRAFT",
      version: 0,
      createdBy: "1",
      creator: "operator",
      archiveBytes: 1,
      unpackedBytes: 1,
      notes: "",
      reviewNote: "",
      sha256: "a".repeat(64),
      createdAt: stamp,
    })),
    "home-popups": rows((n) => ({
      id: "ad-" + n,
      title: "广告-" + n,
      imageName: "广告素材",
      frequency: "SESSION",
      status: "DRAFT",
      startsAt: stamp,
      endsAt: "2036-01-01T00:00:00Z",
      version: 0,
    })),
    "operation-slots": rows((n) => ({
      id: "slot-" + n,
      title: "运营位-" + n,
      dramaId: "1",
      status: "DRAFT",
      endsAt: stamp,
    })),
    "admin-users": rows((n) => ({
      id: "admin-" + n,
      username: "team_" + n,
      status: "ACTIVE",
    })),
    "audit-logs": rows((n) => ({
      id: "audit-" + n,
      created_at: stamp,
      actor_id: "1",
      action: "分页记录-" + n,
      target_type: "test",
      target_id: String(n),
      result: "SUCCESS",
    })),
    reports: rows((n) => ({
      id: "report-" + n,
      description: "举报-" + n,
      status: "RESOLVED",
      resolution: "已处理",
    })),
    feedback: rows((n) => ({
      id: "feedback-" + n,
      description: "反馈-" + n,
      status: "RESOLVED",
      resolution: "已处理",
    })),
    "deletion-requests": rows((n) => ({
      id: "deletion-" + n,
      reason: "注销-" + n,
      status: "COMPLETED",
    })),
  };
  datasets.dramas.push(
    ...Array.from({ length: 21 }, (_, i) => ({
      id: String(9001 + i),
      title: "末页删除-" + (i + 1),
      revisionId: "3",
      episodeCount: 35,
      contentType: "HYBRID",
      status: "DRAFT",
      reviewStatus: "DRAFT",
      version: 0,
    })),
  );
  const calls: URL[] = [];
  await page.addInitScript(
    (user) =>
      sessionStorage.setItem(
        "juguang.admin.tokens",
        JSON.stringify({
          accessToken: "test",
          refreshToken: "test",
          expiresIn: 60,
          user,
        }),
      ),
    user,
  );
  await page.route("**/api/v1/categories", (r) =>
    r.fulfill({ json: { data: [] } }),
  );
  await page.route("**/admin/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/admin/v1/", "");
    calls.push(url);
    if (req.method() === "DELETE" && path.startsWith("dramas/")) {
      const id = path.split("/")[1];
      datasets.dramas = datasets.dramas.filter((x) => x.id !== id);
      return route.fulfill({ json: { data: { deleted: true } } });
    }
    let data: any = [];
    if (path === "me") data = user;
    else if (path === "roles")
      data = [
        { id: "1", code: "editor", name: "编辑" },
        { id: "2", code: "reviewer", name: "审核" },
      ];
    else if (path === "revisions/3")
      data = {
        id: "3",
        version: 0,
        created_by: "1",
        review_status: "DRAFT",
        title: "剧集分页作品",
        description: "测试",
        content_type: "HYBRID",
        category_ids: "[]",
        license_start: stamp,
        license_end: "2036-01-01T00:00:00Z",
        ai_status: "NON_AI",
        ai_disclosure_text: "测试",
        serial_status: "COMPLETED",
        episodes: Array.from({ length: 35 }, (_, i) => ({
          id: "episode-" + i,
          episodeNo: i + 1,
          title: "第 " + (i + 1) + " 集",
          assetId: "media-1",
          durationMs: 1000,
          status: "READY",
          aiVerified: true,
        })),
      };
    else if (datasets[path]) {
      let items = datasets[path];
      const q = url.searchParams.get("q"),
        status = url.searchParams.get("status"),
        review = url.searchParams.get("reviewStatus");
      if (q) items = items.filter((x) => x.title.includes(q));
      if (status) items = items.filter((x) => x.status === status);
      if (review) items = items.filter((x) => x.reviewStatus === review);
      if (q === "作品-00")
        await new Promise((resolve) => setTimeout(resolve, 300));
      if (url.searchParams.has("page")) {
        const pageSize = Number(url.searchParams.get("pageSize") || 10),
          total = items.length,
          totalPages = Math.max(1, Math.ceil(total / pageSize)),
          number = Math.min(
            Number(url.searchParams.get("page") || 1),
            totalPages,
          );
        data = {
          items: items.slice((number - 1) * pageSize, number * pageSize),
          page: number,
          pageSize,
          total,
          totalPages,
        };
      } else data = items;
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("http://127.0.0.1:5173");
  await expect(
    page.getByRole("navigation", { name: "内容库分页" }),
  ).toContainText("256");
  return { datasets, calls };
}
const menu = (page: Page, name: string) =>
  page.locator(".sidebar nav").getByRole("button", { name, exact: true });
const pager = (page: Page, name: string) =>
  page.getByRole("navigation", { name: name + "分页", exact: true });
async function next(page: Page, label: string) {
  const p = pager(page, label);
  await p.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(p).toContainText("第 2 /");
}

test("content search/filter resets, last-page deletion clamps and episodes paginate", async ({
  page,
}) => {
  const { calls } = await workspace(page);
  const p = pager(page, "内容库");
  await expect(page.locator("table tbody tr")).toHaveCount(10);
  await next(page, "内容库");
  await p.getByLabel("内容库每页条数").selectOption("50");
  await expect(p).toContainText("第 1 / 6 页");
  await expect(page.locator("table tbody tr")).toHaveCount(50);
  await p.getByLabel("内容库每页条数").selectOption("20");
  await next(page, "内容库");
  await page.getByPlaceholder("搜索作品名称").fill("作品-00");
  await expect
    .poll(() => calls.some((x) => x.searchParams.get("q") === "作品-00"))
    .toBe(true);
  await page.getByPlaceholder("搜索作品名称").fill("作品-01");
  await expect(p).toContainText("共 10 条");
  await expect(page.locator("table tbody tr")).toHaveCount(10);
  await page.waitForTimeout(350);
  await expect(page.locator("table tbody tr")).toHaveCount(10);
  await page.getByPlaceholder("搜索作品名称").fill("");
  await expect(p).toContainText("第 1 / 13 页");
  await next(page, "内容库");
  await page.locator(".table-toolbar select").selectOption("OFFLINE");
  await expect(p).toContainText("第 1 /");
  await page.locator(".table-toolbar select").selectOption("ALL");
  await expect(p).toContainText("第 1 / 13 页");
  await page.getByPlaceholder("搜索作品名称").fill("末页删除");
  await expect(p).toContainText("共 21 条");
  await next(page, "内容库");
  await expect(page.locator("table tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "删除作品", exact: true })
    .click();
  await expect(p).toContainText("共 20 条");
  await expect(p).toContainText("第 1 / 1 页");
  await expect(page.locator("table tbody tr")).toHaveCount(20);
  await page.getByRole("button", { name: "管理", exact: true }).first().click();
  await expect(pager(page, "剧集列表")).toContainText("35");
  await expect(page.locator(".episode-row")).toHaveCount(10);
  await next(page, "剧集列表");
  await expect(page.locator(".episode-row")).toHaveCount(10);
});

test("media/task pages are independent and polling retains the selected page", async ({
  page,
}) => {
  const { calls } = await workspace(page);
  await menu(page, "素材与任务").click();
  await expect(pager(page, "素材库")).toContainText("235");
  await next(page, "素材库");
  await next(page, "处理任务");
  await pager(page, "处理任务")
    .getByLabel("处理任务每页条数")
    .selectOption("50");
  await expect(pager(page, "处理任务")).toContainText("第 1 / 5 页");
  await expect(pager(page, "素材库")).toContainText("第 2 / 24 页");
  const count = () =>
    calls.filter(
      (x) =>
        x.pathname.endsWith("/media-assets") &&
        x.searchParams.get("page") === "2",
    ).length;
  const before = count();
  await expect.poll(count, { timeout: 8000 }).toBeGreaterThan(before);
  await expect(pager(page, "素材库")).toContainText("第 2 / 24 页");
  await page.screenshot({
    path: ".local/admin-pagination-media.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const bounds = await pager(page, "素材库").boundingBox();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
});

test("review, packages, advertising, operations, support, audit and accounts all switch pages", async ({
  page,
}) => {
  await workspace(page);
  for (const [title, labels] of [
    ["审核中心", ["审核中心"]],
    ["App包管理", ["App更新包"]],
    ["运营配置", ["首页广告", "运营位"]],
    ["举报与反馈", ["内容举报"]],
    ["操作日志", ["操作日志"]],
    ["账号与权限", ["团队账号"]],
  ] as const) {
    await menu(page, title).click();
    for (const label of labels) {
      const p = pager(page, label);
      await expect(p).toBeVisible();
      await next(page, label);
      await p.getByLabel(label + "跳转页码").fill("3");
      await p.getByRole("button", { name: "跳转", exact: true }).click();
      await expect(p).toContainText("第 3 /");
      await p.getByLabel(label + "每页条数").selectOption("100");
      await expect(p).toContainText("第 1 /");
    }
  }
  await menu(page, "App包管理").click();
  await next(page, "App更新包");
  await page.getByLabel("更新包状态").selectOption("DRAFT");
  await expect(pager(page, "App更新包")).toContainText("第 1 /");
  await menu(page, "举报与反馈").click();
  await next(page, "内容举报");
  await page.getByRole("button", { name: "用户反馈", exact: true }).click();
  await expect(pager(page, "用户反馈")).toContainText("第 1 /");
  await next(page, "用户反馈");
  await page.getByRole("button", { name: "注销申请", exact: true }).click();
  await next(page, "注销申请");
});
