import { test, expect } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
const root = process.cwd();
const credentials = JSON.parse(
  readFileSync(root + "/.local/development.json", "utf8"),
);
const version = "ui-" + randomUUID().replaceAll("-", "");
const archive = root + "/.local/app-packages/" + version + ".zip";
test("editor deletes unpublished packages after reviewer approval and offline", async ({
  page,
  browser,
}) => {
  mkdirSync(root + "/.local/app-packages", { recursive: true });
  execFileSync(
    "python3",
    [
      "-c",
      `
import sys, json, tempfile
from pathlib import Path
sys.path.insert(0, 'scripts')
from package_mobile import build_archive
with tempfile.TemporaryDirectory() as d:
 p=Path(d);(p/'bundle.hbc').write_bytes(b'isolated UI test runtime')
 (p/'metadata.json').write_text(json.dumps({'fileMetadata':{'ios':{'bundle':'bundle.hbc','assets':[]}}}))
 build_archive(p,sys.argv[1],{'nativeRuntimeVersion':'test-'+sys.argv[2]},'9.9.1', '浏览器审核流程测试',('ios',),build_number=7)
`,
      archive,
      version,
    ],
    { cwd: root },
  );
  const login = async (p: typeof page, role: string) => {
    const isolated = process.env.JUGUANG_TEST_API;
    if (isolated) {
      if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(isolated))
        throw new Error("Expected isolated localhost API");
      await p.route("**/admin/v1/**", async (route) => {
        const url = new URL(route.request().url());
        await route.fulfill({
          response: await route.fetch({
            url: isolated + url.pathname + url.search,
          }),
        });
      });
    }
    await p.goto("http://127.0.0.1:5173");
    await p.getByLabel("账号", { exact: true }).fill(role);
    await p
      .getByLabel("密码", { exact: true })
      .fill(credentials["DRAMA_" + role.toUpperCase() + "_PASSWORD"]);
    await p.getByRole("button", { name: "进入工作空间", exact: true }).click();
    await p.getByRole("button", { name: "App包管理", exact: true }).click();
  };
  await login(page, "editor");
  await page.getByLabel("选择更新包 ZIP").setInputFiles(archive);
  await page.getByRole("button", { name: "上传为草稿", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: version });
  await expect(row.getByText("草稿", { exact: true })).toBeVisible();
  await expect(row).toContainText("9.9.1(7)");
  await row.getByRole("button", { name: "修改", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("9.9.1(7)");
  await expect(dialog.locator("input")).toHaveCount(0);
  await dialog.getByLabel("更新说明").fill("浏览器修改说明已核验");
  await dialog.getByRole("button", { name: "保存说明", exact: true }).click();
  await expect(row).toContainText("浏览器修改说明已核验");
  await row.getByRole("button", { name: "提交审核", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "提交发布审核", exact: true })
    .click();
  await expect(row.getByText("待审核", { exact: true })).toBeVisible();
  await expect(
    row.getByRole("button", { name: "审核通过并上架", exact: true }),
  ).toHaveCount(0);
  await expect(
    row.getByRole("button", { name: "删除", exact: true }),
  ).toBeVisible();
  const context = await browser.newContext();
  try {
    const reviewPage = await context.newPage();
    await login(reviewPage, "reviewer");
    const reviewRow = reviewPage.getByRole("row").filter({ hasText: version });
    await expect(
      reviewPage.getByRole("button", { name: "上传为草稿", exact: true }),
    ).toHaveCount(0);
    await reviewRow.getByRole("button", { name: "详情", exact: true }).click();
    await expect(reviewPage.getByRole("dialog")).toContainText(
      "浏览器修改说明已核验",
    );
    await reviewPage.getByRole("button", { name: "关闭", exact: true }).click();
    await reviewRow
      .getByRole("button", { name: "审核通过并上架", exact: true })
      .click();
    dialog = reviewPage.getByRole("dialog");
    await dialog.getByLabel("审核意见（选填）").fill("核验通过");
    await dialog
      .getByRole("button", { name: "审核通过并上架", exact: true })
      .click();
    await expect(reviewRow.getByText("已上架", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "刷新数据", exact: true }).click();
    await expect(row.getByText("已上架", { exact: true })).toBeVisible();
    await expect(
      row.getByRole("button", { name: "删除", exact: true }),
    ).toHaveCount(0);
    await reviewRow.getByRole("button", { name: "下架", exact: true }).click();
    dialog = reviewPage.getByRole("dialog");
    await dialog.getByLabel("原因").fill("浏览器测试完成，停止分发");
    await dialog
      .getByRole("button", { name: "下架更新包", exact: true })
      .click();
    await expect(reviewRow.getByText("已下架", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "刷新数据", exact: true }).click();
    await expect(row.getByText("已下架", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: "删除", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "删除更新包", exact: true })
      .click();
    await expect(row).toHaveCount(0);
    await reviewPage.screenshot({
      path: root + "/.local/app-packages-review.png",
      fullPage: true,
    });
  } finally {
    await context.close();
  }
});
