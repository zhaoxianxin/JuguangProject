import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const credentials = JSON.parse(readFileSync(".local/development.json", "utf8"));

test("editor creates a work, adds and edits episodes, then reopens the editable draft", async ({
  page,
}) => {
  const title = `剧集页面回归-${Date.now()}`;
  await page.goto("http://127.0.0.1:5173");
  await page.getByLabel("账号", { exact: true }).fill("editor");
  await page
    .locator("input[type=password]")
    .fill(credentials.DRAMA_EDITOR_PASSWORD);
  await page.getByRole("button", { name: "进入工作空间" }).click();
  await page.getByRole("button", { name: "创建作品", exact: true }).click();
  await page.getByLabel("作品名称", { exact: true }).fill(title);
  await page
    .getByLabel("作品简介", { exact: true })
    .fill("内部回归测试，不发布");
  await page.getByRole("button", { name: "保存并创建草稿" }).click();
  await expect(
    page.getByRole("heading", { name: "添加剧集", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("作品名称", { exact: true })).toBeEnabled();
  const videos = page.getByRole("combobox", { name: "视频素材", exact: true });
  await videos.selectOption({ index: 1 });
  await page.getByLabel("剧集名称", { exact: true }).fill("初始第一集");
  await page.getByRole("button", { name: "添加剧集", exact: true }).click();
  const row = page.locator(".episode-row");
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "编辑", exact: true }).click();
  await page.getByLabel("剧集名称", { exact: true }).fill("修改后的第二集");
  await page.getByLabel("集序", { exact: true }).fill("2");
  await page.getByRole("button", { name: "保存剧集", exact: true }).click();
  await expect(row).toContainText("修改后的第二集");
  await expect(
    page.getByRole("heading", { name: "添加剧集", exact: true }),
  ).toBeVisible();
  await page.getByLabel("集序", { exact: true }).fill("1");
  await page.getByLabel("剧集名称", { exact: true }).fill("补充的第一集");
  await videos.selectOption({ index: 1 });
  await page.getByRole("button", { name: "添加剧集", exact: true }).click();
  await expect(row).toHaveCount(2);
  page.once("dialog", (dialog) => dialog.accept());
  await row
    .filter({ hasText: "修改后的第二集" })
    .getByRole("button", { name: "删除", exact: true })
    .click();
  await expect(row).toHaveCount(1);
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByPlaceholder("搜索作品名称").fill(title);
  await page.getByRole("button", { name: "管理", exact: true }).click();
  await expect(row).toContainText("补充的第一集");
  await expect(
    row.getByRole("button", { name: "编辑", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "添加剧集", exact: true }),
  ).toBeDisabled();
});

test("editor opens a new revision and supplements episodes without changing the approved version", async ({
  page,
  request,
}) => {
  const base = "http://127.0.0.1:5173/admin/v1";
  const login = async (role: "editor" | "reviewer") => {
    const response = await request.post(base + "/session", {
      data: {
        username: role,
        password: credentials[`DRAMA_${role.toUpperCase()}_PASSWORD`],
      },
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data.accessToken;
  };
  let csrf = await login("editor");
  const post = async (path: string, data: unknown) => {
    const response = await request.post(base + path, {
      data,
      headers: { Authorization: `Bearer ${csrf}` },
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data;
  };
  const assets = (
    await (
      await request.get(base + "/media-assets", {
        headers: { Authorization: `Bearer ${csrf}` },
      })
    ).json()
  ).data;
  const asset = (kind: string) =>
    assets.find((a: any) => a.kind === kind && a.status === "READY").id;
  const title = `修订页面回归-${Date.now()}`;
  const work = await post("/dramas", {
    title,
    description: "内部回归测试，不发布",
    contentType: "HYBRID",
    coverAssetId: asset("COVER"),
    licenseAssetId: asset("LICENSE"),
    licenseStart: "2026-01-01T00:00:00Z",
    licenseEnd: "2036-12-31T00:00:00Z",
    aiStatus: "NON_AI",
    aiDisclosureText: "内部非AI测试素材",
    serialStatus: "ONGOING",
    categoryIds: [],
  });
  let rev = await post(`/revisions/${work.revisionId}/episodes`, {
    episodeNo: 1,
    title: "保留的第一集",
    assetId: asset("VIDEO"),
  });
  rev = await post(`/revisions/${work.revisionId}/submit`, {
    expectedVersion: rev.version,
  });
  csrf = await login("reviewer");
  await post(`/revisions/${work.revisionId}/review`, {
    expectedVersion: rev.version,
    decision: "APPROVE",
    comment: "内部回归验证",
  });
  await page.goto("http://127.0.0.1:5173");
  await page.getByLabel("账号", { exact: true }).fill("editor");
  await page
    .locator("input[type=password]")
    .fill(credentials.DRAMA_EDITOR_PASSWORD);
  await page.getByRole("button", { name: "进入工作空间" }).click();
  await page.getByPlaceholder("搜索作品名称").fill(title);
  await page.getByRole("button", { name: "管理", exact: true }).click();
  await expect(page.getByLabel("作品名称", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "创建新修订", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "添加剧集", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".episode-row")).toContainText("保留的第一集");
  await page.getByLabel("剧集名称", { exact: true }).fill("补充第二集");
  await page
    .getByRole("combobox", { name: "视频素材", exact: true })
    .selectOption(asset("VIDEO"));
  await page.getByRole("button", { name: "添加剧集", exact: true }).click();
  await expect(page.locator(".episode-row")).toHaveCount(2);
  const access = await page.evaluate(
    () =>
      JSON.parse(sessionStorage.getItem("juguang.admin.tokens")!).accessToken,
  );
  const original = await page.request.get(
    base + `/revisions/${work.revisionId}`,
    { headers: { Authorization: `Bearer ${access}` } },
  );
  expect((await original.json()).data.episodes).toHaveLength(1);
});
