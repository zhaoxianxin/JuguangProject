import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const credentials = JSON.parse(readFileSync(".local/development.json", "utf8"));
test.use({ viewport: { width: 1400, height: 1000 } });
async function login(page: Page, role: string) {
  await page.goto("http://127.0.0.1:5173");
  await page.getByLabel("账号", { exact: true }).fill(role);
  await page
    .locator("input[type=password]")
    .fill(credentials[`DRAMA_${role.toUpperCase()}_PASSWORD`]);
  await page.getByRole("button", { name: "进入工作空间" }).click();
  await expect(page.locator("nav")).toBeVisible();
  return page.evaluate(
    () =>
      JSON.parse(sessionStorage.getItem("juguang.admin.tokens")!).accessToken,
  );
}
test("editor uploads GIF and operator previews, creates, edits and deletes an ad", async ({
  page,
}) => {
  const editorToken = await login(page, "editor");
  const filename = `广告测试-${Date.now()}.gif`,
    title = `广告界面-${Date.now()}`;
  let asset: any = null,
    operatorToken = "",
    popup: any = null;
  try {
    await page
      .locator("nav")
      .getByRole("button", { name: "素材与任务" })
      .click();
    await page.locator(".upload-controls select").selectOption("AD_IMAGE");
    await page.locator("input[type=file]").setInputFiles({
      name: filename,
      mimeType: "image/gif",
      buffer: readFileSync("tests/fixtures/home-popup.gif"),
    });
    await expect(
      page.locator("tbody tr").filter({ hasText: filename }),
    ).toHaveCount(1);
    const assets = await (
      await page.request.get("http://127.0.0.1:5173/admin/v1/media-assets", {
        headers: { Authorization: `Bearer ${editorToken}` },
      })
    ).json();
    asset = assets.data.find((x: any) => x.originalFilename === filename);
    expect(asset.mimeType).toBe("image/gif");
    await page.getByRole("button", { name: "退出登录", exact: true }).click();
    operatorToken = await login(page, "operator");
    await page.locator("nav").getByRole("button", { name: "运营配置" }).click();
    await page.getByLabel("广告标题", { exact: true }).fill(title);
    await page.getByLabel("广告素材", { exact: true }).selectOption(asset.id);
    await expect
      .poll(() =>
        page
          .getByAltText("广告素材预览")
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
    await page.screenshot({ path: ".local/startup-admin.png", fullPage: true });
    await page.getByRole("button", { name: "创建广告", exact: true }).click();
    const row = page.locator("tbody tr").filter({ hasText: title });
    await expect(row).toHaveCount(1);
    let list = await (
      await page.request.get("http://127.0.0.1:5173/admin/v1/home-popups", {
        headers: { Authorization: `Bearer ${operatorToken}` },
      })
    ).json();
    popup = list.data.find((x: any) => x.title === title);
    await row.getByRole("button", { name: "编辑", exact: true }).click();
    await page.getByLabel("展示频次", { exact: true }).selectOption("ONCE");
    await page.getByRole("button", { name: "保存广告", exact: true }).click();
    await expect(row).toContainText("每台设备一次");
    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "删除", exact: true }).click();
    await expect(row).toHaveCount(0);
    popup = null;
  } finally {
    // Leave a cleanup window even if an assertion times out.
    test.info().setTimeout(test.info().timeout + 15000);
    if (popup) {
      const list = await (
        await page.request.get("http://127.0.0.1:5173/admin/v1/home-popups", {
          headers: { Authorization: `Bearer ${operatorToken}` },
        })
      ).json();
      const row = list.data.find((x: any) => x.id === popup.id);
      if (row)
        await page.request.delete(
          "http://127.0.0.1:5173/admin/v1/home-popups/" + row.id,
          {
            headers: { Authorization: `Bearer ${operatorToken}` },
            data: { expectedVersion: row.version },
          },
        );
    }
    if (asset) {
      // The UI logout revoked editorToken; obtain a fresh, independent cleanup session.
      const signedIn = await (
        await page.request.post("http://127.0.0.1:5173/admin/v1/session", {
          data: {
            username: "editor",
            password: credentials.DRAMA_EDITOR_PASSWORD,
          },
        })
      ).json();
      const cleanupToken = signedIn.data.accessToken;
      const r = await page.request.delete(
        "http://127.0.0.1:5173/admin/v1/media-assets/" + asset.id,
        {
          headers: { Authorization: `Bearer ${cleanupToken}` },
          data: { expectedVersion: asset.version },
        },
      );
      expect(r.status()).toBe(204);
      await page.request.delete("http://127.0.0.1:5173/admin/v1/session", {
        headers: { Authorization: `Bearer ${cleanupToken}` },
      });
    }
  }
});
