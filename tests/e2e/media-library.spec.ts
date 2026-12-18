import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const credentials = JSON.parse(readFileSync(".local/development.json", "utf8"));
async function login(page: any, role: string) {
  await page.goto("http://127.0.0.1:5173");
  await page.getByLabel("账号", { exact: true }).fill(role);
  await page
    .locator("input[type=password]")
    .fill(credentials[`DRAMA_${role.toUpperCase()}_PASSWORD`]);
  await page.getByRole("button", { name: "进入工作空间" }).click();
  await page.locator("nav").getByRole("button", { name: "素材与任务" }).click();
}
test("editor uploads named cover, previews it, renames and deletes the unused asset", async ({
  page,
}) => {
  await login(page, "editor");
  const filename = `素材界面-${Date.now()}.png`,
    renamed = `已改名-${Date.now()}`;
  await page.locator(".upload-controls select").selectOption("COVER");
  await page.locator("input[type=file]").setInputFiles({
    name: filename,
    mimeType: "image/png",
    buffer: readFileSync(".local/demo/cover-0.png"),
  });
  const row = page.locator("tbody tr").filter({ hasText: filename });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "预览", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "素材预览", exact: true });
  await expect
    .poll(() =>
      preview
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.screenshot({ path: ".local/media-library-preview.png" });
  await preview.getByRole("button", { name: "关闭预览" }).click();
  await row.getByRole("button", { name: "修改", exact: true }).click();
  await page.getByLabel("素材名称", { exact: true }).fill(renamed);
  await page.getByRole("button", { name: "保存名称" }).click();
  await expect(row).toContainText(renamed);
  const base = "http://127.0.0.1:5173/admin/v1";
  const assets = (
    await (
      await page.request.get(base + "/media-assets", {
        headers: {
          Authorization: `Bearer ${JSON.parse((await page.evaluate(() => sessionStorage.getItem("juguang.admin.tokens")))!).accessToken}`,
        },
      })
    ).json()
  ).data;
  const asset = assets.find((a: any) => a.originalFilename === filename);
  const csrf = await page.evaluate(
    () =>
      JSON.parse(sessionStorage.getItem("juguang.admin.tokens")!).accessToken,
  );
  const content = {
    title: `删除保护-${Date.now()}`,
    description: "内部测试，不发布",
    contentType: "HYBRID",
    coverAssetId: asset.id,
    licenseAssetId: null,
    licenseStart: "2026-01-01T00:00:00Z",
    licenseEnd: "2036-12-31T00:00:00Z",
    aiStatus: "NON_AI",
    aiDisclosureText: "内部非AI测试",
    serialStatus: "ONGOING",
    categoryIds: [],
  };
  const created = await page.request.post(base + "/dramas", {
    data: content,
    headers: { Authorization: `Bearer ${csrf}` },
  });
  expect(created.status()).toBe(200);
  const work = (await created.json()).data;
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "删除", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("无法删除");
  await expect(page.getByRole("alert")).toContainText("先移除关联");
  await expect(row).toHaveCount(1);
  const detached = await page.request.patch(
    base + `/revisions/${work.revisionId}`,
    {
      data: { expectedVersion: 0, content: { ...content, coverAssetId: null } },
      headers: { Authorization: `Bearer ${csrf}` },
    },
  );
  expect(detached.status()).toBe(200);
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "删除", exact: true }).click();
  await expect(row).toHaveCount(0);
});
test("reviewer can preview video and license text before verification but cannot edit or delete", async ({
  page,
}) => {
  await login(page, "reviewer");
  const data = (
    await (
      await page.request.get("http://127.0.0.1:5173/admin/v1/media-assets", {
        headers: {
          Authorization: `Bearer ${JSON.parse((await page.evaluate(() => sessionStorage.getItem("juguang.admin.tokens")))!).accessToken}`,
        },
      })
    ).json()
  ).data;
  const video = data.find(
    (a: any) =>
      a.kind === "VIDEO" &&
      a.status === "READY" &&
      a.originalFilename === "original-demo.mp4",
  );
  const row = page.locator("tbody tr").filter({
    has: page.getByText(`#${video.id} · ${video.originalFilename}`, {
      exact: true,
    }),
  });
  await expect(
    row.getByRole("button", { name: "修改", exact: true }),
  ).toHaveCount(0);
  await expect(
    row.getByRole("button", { name: "删除", exact: true }),
  ).toHaveCount(0);
  await row.getByRole("button", { name: "预览", exact: true }).click();
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
    )
    .toBeGreaterThanOrEqual(2);
  await page.getByRole("button", { name: "关闭预览" }).click();
  const license = data.find(
    (a: any) =>
      a.kind === "LICENSE" &&
      a.status === "READY" &&
      a.mimeType === "text/plain",
  );
  const licenseRow = page.locator("tbody tr").filter({
    has: page.getByText(`#${license.id} · ${license.originalFilename}`, {
      exact: true,
    }),
  });
  await licenseRow.getByRole("button", { name: "预览", exact: true }).click();
  await expect(page.locator(".asset-text")).not.toContainText("正在加载文本");
  await expect(page.locator(".asset-text")).not.toBeEmpty();
});
