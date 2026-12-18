import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const policy = JSON.parse(
  readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
);
const guide = readFileSync("apps/mobile/src/startup/config.ts", "utf8").match(
  /GUIDE_VERSION\s*=\s*"([^"]+)"/,
)![1];
const root = "http://127.0.0.1:8082";
const list = (items: any[]) => ({
  items,
  page: 1,
  pageSize: 10,
  total: items.length,
  totalPages: 1,
  nextCursor: null,
  hasMore: false,
});
const stamp = "2026-12-17T04:20:00Z";
const dramas = ["星河来信", "落日之后", "山海之间", "远方的灯塔"].map(
  (title, i) => ({
    id: String(i + 1),
    title,
    coverUrl: "/api/v1/covers/" + (i + 1),
    episodeCount: 2,
    freeEpisodeCount: 1,
    serialStatus: "COMPLETED",
    contentType: "COMIC",
    aiDisclosure: { status: "AI_GENERATED", text: "部分画面由 AI 生成" },
  }),
);
async function mobile(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ({ guide, consentVersion }) => {
      localStorage.setItem(
        "juguang.startup.v1",
        JSON.stringify({
          consentVersion,
          guideVersion: guide,
          acceptedAt: new Date().toISOString(),
        }),
      );
      sessionStorage.setItem(
        "juguang.session",
        JSON.stringify({
          accessToken: "ui-test",
          refreshToken: "test",
          expiresIn: 60,
          user: { id: "8", nickname: "观众" },
        }),
      );
    },
    { guide, consentVersion: policy.version },
  );
  let unlocks = 0,
    removed = false;
  const tickets: any[] = [
    {
      id: "8",
      status: "RESOLVED",
      type: "ACCOUNT",
      description: "如何同步进度？",
      reply: "在新设备登录同一账号即可。",
      createdAt: stamp,
    },
  ];
  const recent = {
    drama: dramas[0],
    episodeId: "11",
    playEpisodeId: "12",
    episodeNo: 1,
    playEpisodeNo: 2,
    completed: true,
    durationMs: 59000,
    positionMs: 59000,
  };
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.slice(7);
    if (path.startsWith("/covers/"))
      return route.fulfill({
        contentType: "image/png",
        body: readFileSync(
          "apps/mobile/assets/startup/guide-" + path.at(-1) + ".png",
        ),
      });
    let data: any = null;
    if (path === "/feed") data = list(dramas);
    if (path === "/operations") data = dramas.slice(0, 2);
    if (path === "/rankings") data = list(dramas.slice(1));
    if (path === "/me") data = { id: "8", nickname: "更新后的昵称" };
    if (path === "/me/wallet")
      data = { balance: 90, isMember: false, accountToken: "fixture" };
    if (path === "/me/history/1" && req.method() === "DELETE") {
      removed = true;
      return route.fulfill({ status: 204 });
    }
    if (path === "/me/history") data = list(removed ? [] : [recent]);
    if (path === "/me/favorites") data = list(dramas);
    if (path === "/store/products") data = [];
    if (path === "/categories")
      data = [
        { id: "1", name: "奇幻" },
        { id: "2", name: "都市" },
      ];
    if (path === "/search/hotwords") data = ["星河", "落日", "山海"];
    if (path === "/search")
      data = list(
        dramas.filter((d) => d.title.includes(url.searchParams.get("q") || "")),
      );
    if (path === "/dramas/1")
      data = {
        card: dramas[0],
        description: "一封穿越时空的来信。",
        resume: recent,
        serialStatus: "COMPLETED",
        unlockedEpisodeNos: [],
        isFavorite: false,
      };
    if (path === "/dramas/1/episodes")
      data = list(
        [1, 2].map((n) => ({
          id: "1" + n,
          episodeNo: n,
          title: "故事开场",
          isFree: n === 1,
          creditCost: n === 1 ? 0 : 10,
          durationMs: 59000,
        })),
      );
    if (path === "/episodes/12/access")
      data = { canWatch: false, creditCost: 10 };
    if (path.endsWith("/unlock")) unlocks++;
    if (path === "/me/feedback") data = list(tickets);
    if (path === "/feedback") {
      data = {
        id: "9",
        status: "OPEN",
        ...req.postDataJSON(),
        createdAt: stamp,
      };
      tickets.unshift(data);
    }
    if (path === "/me/credits")
      data = list([
        {
          id: "4",
          delta: -8,
          balance_after: 90,
          reason: "ADMIN_DEBIT",
          created_at: stamp,
        },
        {
          id: "3",
          delta: 8,
          balance_after: 98,
          reason: "ADMIN_CREDIT",
          created_at: stamp,
        },
        {
          id: "1",
          delta: -10,
          balance_after: 90,
          reason: "EPISODE_UNLOCK",
          created_at: stamp,
        },
        {
          id: "2",
          delta: 100,
          balance_after: 100,
          reason: "WELCOME",
          created_at: stamp,
        },
      ]);
    await route.fulfill({ json: { code: "OK", data } });
  });
  return () => unlocks;
}
test("home resumes into access check, settings survive reload and never spend credits", async ({
  page,
}) => {
  const charges = await mobile(page);
  await page.goto(root);
  await expect(page.getByText("追剧周榜")).toBeVisible();
  await page.getByRole("button", { name: "查看第2部推荐" }).click();
  await expect(
    page.getByRole("button", { name: "观看落日之后" }),
  ).toBeInViewport({ ratio: 0.99 });
  await expect(
    page.getByRole("button", { name: "观看星河来信" }),
  ).not.toBeInViewport();
  await page.screenshot({ path: ".local/viewer-home.png" });
  await page.getByRole("button", { name: "星河来信，继续看第 2 集" }).click();
  await expect(page.getByText("使用 10 积分解锁")).toBeVisible();
  await page.getByRole("button", { name: "播放设置" }).click();
  await page.getByRole("button", { name: "1.5×", exact: true }).click();
  await page.getByLabel("自动播放下一集").click();
  await expect(page.getByLabel("自动播放下一集")).not.toBeChecked();
  await page.screenshot({
    path: ".local/viewer-settings.png",
    animations: "disabled",
  });
  await page.getByText("完成", { exact: true }).click();
  await page.reload();
  await expect(page.getByText("1.5× 设置")).toBeVisible();
  await page.getByRole("button", { name: "播放设置" }).click();
  await expect(page.getByLabel("自动播放下一集")).not.toBeChecked();
  expect(charges()).toBe(0);
});
test("hotword search opens an accurately priced detail and history can be removed", async ({
  page,
}) => {
  await mobile(page);
  await page.goto(root);
  await page.getByRole("button", { name: "搜索作品" }).click();
  await page.getByRole("button", { name: "星河", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "搜索作品" })).toHaveValue(
    "星河",
  );
  const results = page.getByTestId("theater-results");
  await expect(results.getByLabel("观看落日之后")).toHaveCount(0);
  await results.getByLabel("观看星河来信").click();
  await expect(page.getByText("10 积分", { exact: true })).toBeVisible();
  await expect(page.getByText("免费", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "继续看第 2 集" }),
  ).toBeEnabled();
  await page.goto(root + "/following?section=history");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "移除星河来信的观看记录" }).click();
  await expect(page.getByText("还没有观看记录")).toBeVisible();
});
test("signed-in users can check replies, submit tickets and see running balances", async ({
  page,
}) => {
  await mobile(page);
  await page.goto(root + "/feedback");
  await expect(page.getByText("在新设备登录同一账号即可。")).toBeVisible();
  await page.getByText("产品建议", { exact: true }).click();
  await page.getByLabel("反馈内容").fill("希望支持更多语言");
  await page.getByRole("button", { name: "提交反馈" }).click();
  await expect(page.getByText("待处理")).toBeVisible();
  await expect(page.getByText("希望支持更多语言")).toBeVisible();
  await page.screenshot({ path: ".local/viewer-feedback.png" });
  await page.goto(root + "/credits");
  await expect(page.getByText("余额 90").first()).toBeVisible();
  await expect(page.getByText("后台增加积分")).toBeVisible();
  await expect(page.getByText("后台扣除积分")).toBeVisible();
  await expect(page.getByText("首次注册赠送")).toBeVisible();
  await expect(page.getByText("-10", { exact: true })).toBeVisible();
  await page.goto(root + "/me");
  await expect(page.getByText("更新后的昵称")).toBeVisible();
});
test("operations can schedule a keyword and must explicitly opt in to reply", async ({
  page,
}) => {
  const user = {
    id: "1",
    username: "operator",
    permissions: ["catalog:read", "campaign:write", "support:handle"],
  };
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
  const words: any[] = [],
    replies: any[] = [];
  await page.route("**/api/v1/categories", (r) =>
    r.fulfill({ json: { data: [] } }),
  );
  await page.route("**/admin/v1/**", async (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      path = url.pathname.slice(10);
    let data: any = url.searchParams.has("page") ? list([]) : [];
    if (path === "me") data = user;
    if (path === "search-hotwords") {
      if (req.method() === "POST")
        words.push({ ...req.postDataJSON(), id: "1" });
      data = list(words);
    }
    if (path === "feedback")
      data = list([
        {
          id: "5",
          type: "PLAYBACK",
          can_reply: 1,
          description: "画面卡顿",
          status: "OPEN",
          created_at: stamp,
        },
      ]);
    if (path === "feedback/5") replies.push(req.postDataJSON());
    await r.fulfill({ json: { data } });
  });
  await page.goto("http://127.0.0.1:5173");
  await page.getByText("运营配置", { exact: true }).first().click();
  await page.getByRole("button", { name: "新增热词" }).click();
  await page.getByPlaceholder("输入可搜索到的作品关键词").fill("星河");
  await page.getByRole("button", { name: "保存热词" }).click();
  await expect(page.getByRole("cell", { name: "星河" })).toBeVisible();
  await page.getByText("举报与反馈", { exact: true }).first().click();
  await page.getByRole("button", { name: "用户反馈", exact: true }).click();
  await page.getByRole("button", { name: "处理", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByRole("combobox")).toHaveValue("private");
  await dlg.getByRole("textbox").fill("仅供内部核验");
  await dlg.getByRole("combobox").selectOption("public");
  await expect(dlg.getByRole("textbox")).toHaveValue("");
  await dlg.getByRole("textbox").fill("已修复，请重试。");
  await page.screenshot({ path: ".local/viewer-admin.png" });
  await dlg.getByRole("button", { name: "发送回复并完成" }).click();
  await expect.poll(() => replies.length).toBe(1);
  expect(replies[0]).toEqual({
    resolution: "已修复，请重试。",
    replyToUser: true,
  });
});
