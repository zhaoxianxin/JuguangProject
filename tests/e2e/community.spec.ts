import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const viewer = "http://127.0.0.1:8082";
const policy = JSON.parse(
  readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
);
const guide = readFileSync("apps/mobile/src/startup/config.ts", "utf8").match(
  /GUIDE_VERSION\s*=\s*"([^"]+)"/,
)![1];
const item = {
  id: "42",
  episodeNo: 1,
  kind: "COMMENT",
  body: "这一幕和开场的伏笔呼应了！",
  title: "星河来信",
  name: "星光旅人",
  likes: 8,
  positionMs: 2000,
  spoiler: true,
  status: "VISIBLE",
  version: 0,
  createdAt: "2026-12-17T02:00:00Z",
};
const list = (items: any[]) => ({
  items,
  total: items.length,
  totalPages: 1,
  page: 1,
  pageSize: 10,
});
async function scene(page: Page, member: boolean, lostResponse = false) {
  let unlocks = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  const api = "http://127.0.0.1:8080/api/v1";
  const feed = (await (await page.request.get(api + "/feed")).json()).data;
  const drama = feed.items.find((x: any) => x.title === "星河来信 · 演示");
  test.skip(!drama, "需要项目演示视频");
  const episode = (
    await (
      await page.request.get(api + "/dramas/" + drama.id + "/episodes")
    ).json()
  ).data.items[0];
  const session = (
    await (
      await page.request.post(
        api + "/episodes/" + episode.id + "/play-sessions",
        {
          headers: { "Idempotency-Key": "scene-" + Date.now() },
          data: { deviceId: "browser-test" },
        },
      )
    ).json()
  ).data;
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
          accessToken: "test",
          refreshToken: "test",
          expiresIn: 60,
          user: { id: "8", nickname: "我" },
        }),
      );
    },
    { guide, consentVersion: policy.version },
  );
  const sent: any[] = [],
    casts: string[] = [],
    comments = [item];
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.slice(7);
    let data: any = null;
    if (path.endsWith("/moments"))
      data = [
        { positionMs: 2000, viewers: 6 },
        { positionMs: 11500, viewers: 3 },
      ];
    if (path === "/me/wallet")
      data = { balance: 100, isMember: member, accountToken: "fixture" };
    if (path === "/store/products") data = [];
    if (path.endsWith("/episodes")) data = list([episode]);
    if (path === "/dramas/" + drama.id)
      data = { card: drama, isFavorite: false };
    if (path.endsWith("/unlock")) {
      unlocks++;
      // Simulate a committed purchase whose response was lost in transit.
      return route.abort("connectionreset");
    }
    if (path.endsWith("/access"))
      data = {
        canWatch: !lostResponse || unlocks > 0,
        unlocked: unlocks > 0,
        creditCost: 10,
      };
    if (path.endsWith("/play-sessions")) data = session;
    if (path.endsWith("/messages")) {
      if (req.method() === "POST") {
        const body = req.postDataJSON();
        sent.push(body);
        data = {
          ...body,
          id: "60",
          mine: true,
          name: "云朵剧友D8FC",
          status: "PENDING",
          createdAt: item.createdAt,
        };
        comments.unshift(data);
      } else if (url.searchParams.get("kind") === "DANMAKU")
        data = list([
          {
            ...item,
            kind: "DANMAKU",
            spoiler: false,
            body: "这段太好看了",
            positionMs: 100,
          },
        ]);
      else data = list(comments);
    }
    if (path.endsWith("/cast")) {
      casts.push("start");
      data = {
        id: "9",
        pairingCode: "12345678",
        expiresIn: 120,
        receiverUrl: "https://example.test/tv/",
      };
    }
    if (path === "/casts/9") {
      casts.push(req.method());
      data = { connected: false };
    }
    await route.fulfill({ json: { code: "OK", data } });
  });
  await page.goto(viewer + "/player/" + episode.id + "?dramaId=" + drama.id);
  if (lostResponse) {
    await page.getByText("使用 10 积分解锁", { exact: true }).click();
    await expect(page.getByText("已解锁 · 重看不扣积分")).toBeVisible();
  }
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v && v.videoWidth > 0;
  });
  await page.locator("video").evaluate((v: HTMLVideoElement) => {
    v.pause();
    v.currentTime = 2.5;
  });
  await expect(page.getByText("这段太好看了", { exact: true })).toBeVisible();
  return { sent, casts, unlocks: () => unlocks };
}

test("fullscreen follows device rotation without interrupting video or danmaku", async ({
  page,
}) => {
  // Use the in-page fullscreen path so resizing the viewport never resizes the OS window.
  await page.addInitScript(() => {
    Object.defineProperty(document, "fullscreenEnabled", { value: false });
  });
  await scene(page, false);
  const video = page.locator("video");
  const original = await video.elementHandle();
  await page.getByRole("button", { name: "全屏播放" }).click();
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => video.evaluate((v) => [v.clientWidth, v.clientHeight]))
      .toEqual([width, height]);
    await expect(
      page.getByRole("button", { name: "退出全屏" }),
    ).toBeInViewport();
    await expect(
      page.getByText("这段太好看了", { exact: true }),
    ).toBeInViewport();
    expect(await video.evaluate((v, el) => v === el, original)).toBe(true);
    expect(
      await video.evaluate((v: HTMLVideoElement) => [v.paused, v.currentTime]),
    ).toEqual([true, 2.5]);
  }
  await page.getByRole("button", { name: "退出全屏" }).click();
  await expect(page.getByRole("button", { name: "本集评论" })).toBeVisible();
});

test("lost redemption response is reconciled by reading rights and never replayed on reload", async ({
  page,
}) => {
  const { unlocks } = await scene(page, false, true);
  await page.reload();
  await expect(page.getByText("已解锁 · 重看不扣积分")).toBeVisible();
  await expect(page.getByText("使用 10 积分解锁")).toHaveCount(0);
  await expect(page.locator("video")).toBeVisible();
  expect(unlocks()).toBe(1);
});
test("comment and timestamp, spoiler reveal, VIP bullet and cast cleanup", async ({
  page,
}) => {
  const { sent, casts } = await scene(page, true);
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v && !v.seeking && v.readyState >= 2;
  });
  await page.screenshot({ path: ".local/social-player.png" });
  await page.getByRole("button", { name: "本集评论" }).click();
  await expect(page.getByText(item.body)).toHaveCount(0);
  await page.getByText("含剧透 · 点击查看").click();
  await expect(page.getByText("高能时刻")).toBeVisible();
  await expect(page.getByText(item.body)).toBeVisible();
  await page.getByLabel("评论内容").fill("第一次看到这个细节。");
  await page.getByText(/带上 0:02/).click();
  await page.getByText("含剧透", { exact: true }).click();
  await page.getByText("发送", { exact: true }).click();
  await expect(page.getByText("仅自己可见 · 待审核")).toBeVisible();
  expect(sent[0].spoiler).toBe(true);
  expect(sent[0].positionMs).toBeGreaterThan(1900);
  await page.screenshot({ path: ".local/social-comments.png" });
  await page.getByText("完成", { exact: true }).click();
  await page.getByText("弹幕 · 开").click();
  await page.getByText("标准三行").click();
  await page.getByLabel("弹幕内容").fill("追到了！");
  await page.getByText("发送", { exact: true }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].kind).toBe("DANMAKU");
  await page.getByText("完成", { exact: true }).click();
  await page.getByText("投屏", { exact: true }).click();
  await expect(page.getByText("1234 5678")).toBeVisible();
  await expect(page.getByText("附近电视", { exact: true })).toBeVisible();
  await expect(page.getByText("请使用 iOS 或 Android App 搜索电视。")).toBeVisible();
  await page.getByText("关闭并断开").click();
  await expect.poll(() => casts.includes("DELETE")).toBe(true);
});
test("nonmembers can view and hide bullets but cannot cast or send them", async ({
  page,
}) => {
  const { casts, sent } = await scene(page, false);
  await page.getByText("弹幕 · 开").click();
  await expect(page.getByText("VIP 可发弹幕 · 查看会员")).toBeVisible();
  await page.getByText("关闭弹幕").click();
  await page.getByText("完成", { exact: true }).click();
  await expect(page.getByText("弹幕 · 关")).toBeVisible();
  await page.getByText("投屏", { exact: true }).click();
  await expect(page.getByText("查看会员方案")).toBeVisible();
  expect(casts).toEqual([]);
  expect(sent).toEqual([]);
});
test("reviewer filters and approves pending messages using optimistic concurrency", async ({
  page,
}) => {
  const user = {
    id: "3",
    username: "reviewer",
    permissions: ["moderation:review", "catalog:read"],
  };
  await page.addInitScript(
    (user) =>
      sessionStorage.setItem(
        "juguang.admin.tokens",
        JSON.stringify({
          user,
          accessToken: "test",
          refreshToken: "test",
          expiresIn: 60,
        }),
      ),
    user,
  );
  let action: any = null;
  await page.route("**/api/v1/categories", (r) =>
    r.fulfill({ json: { data: [] } }),
  );
  await page.route("**/admin/v1/**", async (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      path = url.pathname.slice(10);
    let data: any = path === "me" ? user : list([]);
    if (path === "community")
      data = list(action ? [] : [{ ...item, status: "PENDING" }]);
    if (path === "community/42") action = req.postDataJSON();
    await r.fulfill({ json: { data } });
  });
  await page.goto("http://127.0.0.1:5173");
  await page.getByText("互动审核", { exact: true }).first().click();
  await page.getByLabel("互动类型").selectOption("COMMENT");
  await expect(page.getByText("通过发布")).toBeVisible();
  await page.screenshot({ path: ".local/social-moderation.png" });
  await page.getByText("通过发布").click();
  await expect.poll(() => action).toEqual({ action: "APPROVE", version: 0 });
  await expect(page.getByText("当前没有符合条件的互动")).toBeVisible();
});
