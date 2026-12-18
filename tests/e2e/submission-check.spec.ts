import { test, expect, type Page } from "@playwright/test";

async function openDraft(page: Page, missing = false) {
  const state = { verified: false, submits: 0 };
  await page.route("**/admin/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown;
    if (path.endsWith("/me"))
      data = {
        id: "7",
        username: "editor",
        permissions: ["catalog:read", "catalog:write", "media:read"],
      };
    else if (path.endsWith("/dramas"))
      data = [
        {
          id: "4",
          revisionId: "8",
          title: "审核检查测试",
          episodeCount: 1,
          reviewStatus: "DRAFT",
          status: "DRAFT",
          version: 0,
        },
      ];
    else if (path.endsWith("/media-assets"))
      data = [
        { id: "7", kind: "COVER", status: "READY" },
        { id: "1", kind: "LICENSE", status: "READY" },
        { id: "8", kind: "VIDEO", status: "READY", durationMs: 8670 },
      ];
    else if (path.endsWith("/revisions/8"))
      data = {
        id: "8",
        version: 2,
        created_by: 7,
        review_status: "DRAFT",
        title: "审核检查测试",
        description: "测试",
        content_type: "HYBRID",
        category_ids: "[]",
        cover_asset_id: missing ? null : "7",
        license_asset_id: missing ? null : "1",
        license_start: "2026-01-01T00:00:00Z",
        license_end: "2036-12-31T00:00:00Z",
        ai_status: missing ? "NON_AI" : "DECLARED",
        ai_disclosure_text: "测试声明",
        serial_status: "ONGOING",
        episodes: [
          {
            id: "27",
            episodeNo: missing ? 2 : 1,
            title: "第一集",
            assetId: "8",
            status: "READY",
            durationMs: 8670,
            aiVerified: state.verified,
          },
        ],
      };
    else if (path.endsWith("/submit")) {
      state.submits++;
      data = {};
    } else throw new Error("Unexpected route " + path);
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
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ json: { data: [] } }),
  );
  await page.goto("http://127.0.0.1:5173");
  await page.getByRole("button", { name: "管理", exact: true }).click();
  return state;
}

test("unverified AI video shows the exact asset and reviewer step; recheck reloads saved state", async ({
  page,
}) => {
  const state = await openDraft(page);
  const region = page.getByRole("region", { name: "提交审核前检查" });
  await expect(region).toContainText(
    "第 1 集的视频素材 #8 尚未完成 AI 标识复核",
  );
  await expect(region).toContainText("请 reviewer");
  await expect(
    page.getByRole("button", { name: "提交审核", exact: true }),
  ).toBeDisabled();
  state.verified = true;
  await region.getByRole("button", { name: "重新检查" }).click();
  await expect(region).toContainText("检查通过，可以提交审核。");
  await expect(
    page.getByRole("button", { name: "提交审核", exact: true }),
  ).toBeEnabled();
  expect(state.submits).toBe(0);
});

test("missing saved materials and episode sequence gaps are listed before submission", async ({
  page,
}) => {
  await openDraft(page, true);
  const region = page.getByRole("region", { name: "提交审核前检查" });
  await expect(region).toContainText("尚未保存封面");
  await expect(region).toContainText("尚未保存版权材料");
  await expect(region).toContainText("集序不连续");
  await expect(
    page.getByRole("button", { name: "提交审核", exact: true }),
  ).toBeDisabled();
});
