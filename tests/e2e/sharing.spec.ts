import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const root = "http://127.0.0.1:8082";
const policy = JSON.parse(
  readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
);
const guide = readFileSync("apps/mobile/src/startup/config.ts", "utf8").match(
  /GUIDE_VERSION\s*=\s*"([^"]+)"/,
)![1];
const tokens = {
  accessToken: "test",
  refreshToken: "test",
  expiresIn: 60,
  user: { id: "8", nickname: "光影旅人" },
};
async function setup(page: Page, loggedIn = false) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ({ guide, consentVersion, tokens, loggedIn }) => {
      localStorage.setItem(
        "juguang.startup.v1",
        JSON.stringify({
          consentVersion,
          guideVersion: guide,
          acceptedAt: new Date().toISOString(),
        }),
      );
      if (loggedIn)
        sessionStorage.setItem("juguang.session", JSON.stringify(tokens));
    },
    { guide, consentVersion: policy.version, tokens, loggedIn },
  );
  const logins: string[] = [];
  const writes: string[] = [];
  await page.route("**/api/v1/**", async (r) => {
    const req = r.request(),
      p = new URL(req.url()).pathname.slice(7);
    let data: any = { items: [], page: 1, totalPages: 1, total: 0 };
    if (p === "/dramas/1")
      data = {
        card: {
          id: "1",
          title: "星河来信",
          coverUrl: "/api/v1/covers/1",
          episodeCount: 2,
          aiDisclosure: { text: "原创演示" },
        },
        description: "穿越时空的信。",
        serialStatus: "COMPLETED",
        isFavorite: false,
      };
    if (p === "/covers/1")
      return r.fulfill({
        contentType: "image/png",
        body: readFileSync("apps/mobile/assets/startup/guide-1.png"),
      });
    if (p === "/me/sharing")
      data = {
        inviteCode: "AY62XQF9",
        invited: 3,
        earned: 37,
        url: "http://localhost/s/AY62XQF9",
      };
    if (p === "/me/wallet") data = { balance: 137, isMember: false };
    if (p === "/me") data = tokens.user;
    if (p === "/store/products" || p === "/operations" || p === "/categories")
      data = [];
    if (p === "/auth/sms/challenges") data = { challengeId: "1" };
    if (p === "/auth/sms/login") {
      logins.push(req.postDataJSON().inviteCode);
      data = tokens;
    }
    if (p.startsWith("/me/shares")) writes.push(p);
    await r.fulfill({ json: { code: "OK", data } });
  });
  return { logins, writes };
}
test("shared drama opens the title and fills registration exactly once", async ({
  page,
}) => {
  const { logins } = await setup(page);
  await page.goto(root + "/invite?code=AY62XQF9&dramaId=1");
  await expect(page.getByText("星河来信", { exact: true })).toBeVisible();
  await page.getByText(/使用好友分享码注册/).click();
  await expect(page.getByLabel("好友分享码", { exact: true })).toHaveValue(
    "AY62XQF9",
  );
  await page.screenshot({ path: ".local/invite-login.png" });
  await page.getByRole("checkbox").click();
  await page.getByText("获取验证码", { exact: true }).click();
  await page.getByLabel("验证码", { exact: true }).fill("123456");
  await page.getByText("登录并继续", { exact: true }).click();
  await expect.poll(() => logins).toEqual(["AY62XQF9"]);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("juguang.pendingInvite.v1")),
    )
    .toBeNull();
  await expect(page.getByRole("button", { name: "分享作品" })).toBeVisible();
  await page.screenshot({ path: ".local/invite-detail.png" });
});
test("profile displays code and rewards; web copy doesn't award points", async ({
  page,
}) => {
  const { writes } = await setup(page, true);
  await page.goto(root + "/me");
  await expect(page.getByText("AY62XQF9")).toBeVisible();
  await expect(page.getByText("累计 +37 积分 ›")).toBeVisible();
  await page.screenshot({ path: ".local/invite-me.png" });
  await page.getByRole("button", { name: "邀请好友" }).click();
  await expect(page.getByText(/链接已复制|localhost\/s\//)).toBeVisible();
  expect(writes).toEqual([]);
});
test("app invite opens login and can be replaced with a manual code", async ({
  page,
}) => {
  const { logins } = await setup(page);
  await page.goto(root + "/invite?code=AY62XQF9");
  const input = page.getByLabel("好友分享码", { exact: true });
  await expect(input).toHaveValue("AY62XQF9");
  await input.fill("bk34fga6");
  await page.getByRole("checkbox").click();
  await page.getByText("获取验证码", { exact: true }).click();
  await page.getByLabel("验证码", { exact: true }).fill("123456");
  await page.getByText("登录并继续", { exact: true }).click();
  await expect.poll(() => logins).toEqual(["BK34FGA6"]);
});

test("profile keeps history and moves preferences, legal, session actions and versions into settings", async ({
  page,
}) => {
  await setup(page, true);
  const profile = {
    ...tokens.user,
    personalizedRecommendations: false,
    optionalAnalytics: true,
  };
  const changes: unknown[] = [];
  await page.route("**/api/v1/me", (route) =>
    route.fulfill({ json: { code: "OK", data: profile } }),
  );
  await page.route("**/api/v1/me/preferences", (route) => {
    const patch = route.request().postDataJSON();
    changes.push(patch);
    Object.assign(profile, patch);
    return route.fulfill({ json: { code: "OK", data: profile } });
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto(root + "/me");
  await expect(page.getByText("最近在看", { exact: true })).toBeVisible();
  await expect(page.getByText("AY62XQF9")).toBeVisible();
  await expect(button("设置")).toBeInViewport();
  await expect(
    page.getByText(/设置与帮助|退出登录|申请注销账号|个性化推荐|本地开发版/),
  ).toHaveCount(0);
  await expect(button("会员与积分")).toBeInViewport();
  await expect(button("积分明细")).toBeInViewport();
  await expect(page.getByText("137", { exact: true })).toBeVisible();
  await page.screenshot({ path: ".local/profile-me.png" });
  for (const [label, path] of [
    ["会员与积分", "membership"],
    ["积分明细", "credits"],
  ]) {
    await button(label).click();
    await expect(page).toHaveURL(new RegExp("/" + path + "$"));
    await page.goBack();
    await expect(page).toHaveURL(/\/me$/);
  }
  await button("设置").click();
  await expect(page).toHaveURL(/\/settings$/);
  for (const label of [
    "意见反馈",
    "用户协议",
    "隐私政策",
    "退出登录",
    "申请注销账号",
  ])
    await expect(button(label)).toBeVisible();
  await expect(page.getByText(/本地开发版（RN /)).toBeVisible();
  await page.screenshot({ path: ".local/settings-detail.png" });
  await page.getByLabel("个性化推荐").click();
  await expect
    .poll(() => changes)
    .toEqual([{ personalizedRecommendations: true, optionalAnalytics: true }]);
  await button("用户协议").click();
  await expect(page.getByText("剧光用户协议", { exact: true })).toBeVisible();
  await button("返回").click();
  await expect(button("积分明细")).not.toBeVisible();
  await expect(button("会员与积分")).not.toBeVisible();
  await expect(button("退出登录")).toBeVisible();
  page.once("dialog", (d) => d.dismiss());
  await button("申请注销账号").click();
  await button("退出登录").click();
  await expect(page).toHaveURL(/\/me$/);
  await expect(button("登录剧光")).toBeVisible();
});
test("guests can open settings and privacy without account actions", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(root + "/me");
  await expect(
    page.getByRole("button", { name: "会员与积分", exact: true }),
  ).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "积分明细", exact: true }),
  ).toBeInViewport();
  await page.screenshot({ path: ".local/profile-guest.png" });
  await page.getByRole("button", { name: "积分明细", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "登录查看积分明细" }),
  ).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await expect(page.getByText(/本地开发版（RN /)).toBeVisible();
  await expect(page.getByText(/退出登录|申请注销账号|个性化推荐/)).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "隐私政策", exact: true }).click();
  await expect(page.getByText("剧光隐私政策", { exact: true })).toBeVisible();
});

test("VIP wallet and recent posters stay usable on small screens", async ({
  page,
}) => {
  await setup(page, true);
  const reply = (data: unknown) => ({ json: { code: "OK", data } });
  await page.route("**/api/v1/me/wallet", (r) =>
    r.fulfill(
      reply({
        balance: 2380,
        isMember: true,
        memberExpiresAt: "2028-09-09T12:00:00Z",
      }),
    ),
  );
  await page.route("**/api/v1/covers/*", (r) =>
    r.fulfill({
      contentType: "image/png",
      body: readFileSync(
        "apps/mobile/assets/startup/guide-" + r.request().url().at(-1) + ".png",
      ),
    }),
  );
  let cleared = false;
  await page.route("**/api/v1/me/history*", (r) => {
    if (r.request().method() === "DELETE") {
      cleared = true;
      return r.fulfill({ status: 204 });
    }
    const items = cleared
      ? []
      : ["星河来信", "海边拾光", "山海之间"].map((title, i) => ({
          drama: {
            id: String(i + 1),
            title,
            coverUrl: "/api/v1/covers/" + (i + 1),
          },
          positionMs: (i + 1) * 15000,
          durationMs: 60000,
          episodeNo: i + 2,
          playEpisodeNo: i + 2,
          playEpisodeId: String(i + 3),
        }));
    return r.fulfill(
      reply({ items, page: 1, totalPages: 1, total: items.length }),
    );
  });
  await page.goto(root + "/me");
  await expect(page.getByText(/2028.*到期/)).toBeVisible();
  await expect(page.getByText("山海之间", { exact: true })).toBeVisible();
  await expect(page.getByText("AY62XQF9")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: ".local/profile-vip.png" });
  await page.setViewportSize({ width: 320, height: 640 });
  const balance = page.getByText("2,380", { exact: true });
  await expect
    .poll(() => balance.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    .toBe(true);
  await page.screenshot({ path: ".local/profile-small.png" });
  await expect(
    page.getByRole("button", { name: "积分明细", exact: true }),
  ).toBeInViewport();
  await page.getByRole("button", { name: "星河来信，继续看第 2 集" }).click();
  await expect(page).toHaveURL(/player\/3/);
  await page.goBack();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "清空历史" }).click();
  await expect(page.getByText("还没有观看记录")).toBeVisible();
});
