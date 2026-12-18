import { test, expect, type Page } from "@playwright/test";
async function mock(page: Page, reviewer = true) {
  const changes: any[] = [];
  const users = Array.from({ length: 12 }, (_, i) => ({
    id: String(1205 - i),
    nickname:
      [
        "听风的橘子",
        "海边拾光",
        "小夏同学",
        "十三月",
        "小鹿与星光",
        "半山微雨",
        "追剧的人",
      ][i] || "剧友" + (2120 - i),
    status: i === 1 ? "BANNED" : "ACTIVE",
    version: 3,
    admin_note: null,
    created_at: "2026-11-15T03:25:00Z",
    last_login: "2026-12-18T01:40:00Z",
    identity_type: i % 2 ? "手机" : "APPLE",
    sessions: i % 3 === 0 ? 1 : 0,
    manual_until: i % 4 === 0 ? "2027-04-21T02:00:00Z" : null,
    store_until: i === 2 ? "2027-01-01T02:00:00Z" : null,
    balance: [120, 45, 1024, 75, 200, 98][i] ?? 100,
    invite_code: "YPQH8868",
  }));
  await page.route("**/admin/v1/**", async (r) => {
    const url = new URL(r.request().url()),
      path = url.pathname;
    let data: any;
    if (path.endsWith("/me"))
      data = {
        id: "2",
        username: reviewer ? "reviewer" : "editor",
        permissions: reviewer
          ? ["account:manage", "commerce:read"]
          : ["commerce:read"],
      };
    else if (path.endsWith("/actions")) {
      changes.push(r.request().postDataJSON());
      data = {};
    } else {
      const pg = Number(url.searchParams.get("page") ?? 1),
        size = Number(url.searchParams.get("pageSize") ?? 10);
      const q = url.searchParams.get("keyword") || "";
      const rows = path.endsWith("/accounts")
        ? users.filter((u) => u.nickname.includes(q))
        : path.endsWith("/credits")
          ? [
              {
                id: "16",
                delta: -15,
                balance_after: 120,
                created_at: "2026-12-18T01:41:00Z",
                reason: "ADMIN_DEBIT",
                operator_name: "reviewer",
                adjustment_note: "补发冲正",
              },
            ]
          : [];
      data = {
        items: rows.slice((pg - 1) * size, pg * size),
        page: pg,
        pageSize: size,
        total: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / size)),
      };
    }
    await r.fulfill({ json: { code: "OK", data } });
  });
  await page.goto("http://127.0.0.1:5173");
  if (reviewer)
    await page.getByRole("button", { name: "账户管理", exact: true }).click();
  return changes;
}
test("reviewer searches accounts, edits profile, adjusts balance and inspects the ledger", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  const writes = await mock(page);
  await expect(page.locator("tbody tr")).toHaveCount(10);
  await page.screenshot({ path: ".local/accounts-list.png" });
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await click("下一页");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.getByLabel("搜索账户").fill("橘子");
  await click("查询");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await click("编辑");
  await page.getByLabel("昵称", { exact: true }).fill("新昵称");
  await click("保存资料");
  await expect.poll(() => writes[0]?.nickname).toBe("新昵称");
  await click("调整积分");
  await click("扣除积分");
  await page.getByLabel("调整数量").fill("121");
  await expect(page.getByRole("button", { name: "确认调整" })).toBeDisabled();
  await page.getByLabel("调整数量").fill("15");
  await page.getByLabel("操作原因").fill("补发冲正");
  await page.screenshot({ path: ".local/accounts-credit.png" });
  await click("确认调整");
  await expect.poll(() => writes[1]?.delta).toBe(-15);
  await click("积分流水 听风的橘子");
  await expect(page.getByText("补发冲正")).toBeVisible();
  await page.keyboard.press("Escape");
  await click("会员");
  await click("+90 天");
  await page.getByLabel("操作原因").fill("活动奖励");
  await click("保存会员");
  await expect.poll(() => writes[2]?.membership).toBe("VIP");
});
test("disable, enable and permanent deletion each require explicit confirmation", async ({
  page,
}) => {
  const writes = await mock(page);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
  let count = 0;
  for (const [name, action] of [
    ["禁用", "DISABLE"],
    ["启用", "ENABLE"],
    ["删除", "DELETE"],
  ]) {
    await click(name);
    const dialog = page.getByRole("dialog", { name: name + "账户" });
    await expect(dialog).toBeVisible();
    await click("取消");
    await expect(dialog).toHaveCount(0);
    expect(writes.length).toBe(count);
    await click(name);
    if (action === "DELETE")
      await page.screenshot({ path: ".local/accounts-delete.png" });
    await click("确认" + name);
    expect(writes.length).toBe(count);
    await page.getByLabel("操作原因").fill("测试核验");
    await click("确认" + name);
    await expect.poll(() => writes[count]?.action).toBe(action);
    expect(writes[count++].confirmed).toBe(true);
    await expect(dialog).toHaveCount(0);
  }
});
test("editor cannot see account management", async ({ page }) => {
  await mock(page, false);
  await expect(
    page.getByRole("heading", { name: "订阅与商品", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "账户管理" })).toHaveCount(0);
});
