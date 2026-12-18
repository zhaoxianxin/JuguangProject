import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const api = "http://127.0.0.1:8080/api/v1";
const policy = JSON.parse(
  readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
);
const guide = readFileSync("apps/mobile/src/startup/config.ts", "utf8").match(
  /GUIDE_VERSION\s*=\s*"([^"]+)"/,
)![1];

async function setup(page: Page, allowed: boolean) {
  const feed = (await (await page.request.get(api + "/feed")).json()).data;
  const drama = feed.items.find((d: any) => d.title === "星河来信 · 演示");
  test.skip(!drama, "需要项目演示视频");
  const episodes = (
    await (
      await page.request.get(api + "/dramas/" + drama.id + "/episodes")
    ).json()
  ).data.items;
  const first = episodes[0],
    second = episodes[1];
  const sessions = [];
  // Both UI fixtures use generated, publicly playable media; no paid API is bypassed.
  for (let n = 0; n < 2; n++)
    sessions.push(
      (
        await (
          await page.request.post(
            api + "/episodes/" + first.id + "/play-sessions",
            {
              headers: {
                "Idempotency-Key": "autoplay-" + Date.now() + "-" + n,
              },
              data: { deviceId: "autoplay-ui-" + n },
            },
          )
        ).json()
      ).data,
    );
  await page.addInitScript(
    ({ guide, version }) => {
      localStorage.setItem(
        "juguang.startup.v1",
        JSON.stringify({
          consentVersion: version,
          guideVersion: guide,
          acceptedAt: new Date().toISOString(),
        }),
      );
      localStorage.setItem(
        "juguang.playback.v1",
        JSON.stringify({ rate: 1, autoNext: true }),
      );
      sessionStorage.setItem(
        "juguang.session",
        JSON.stringify({
          accessToken: "fixture",
          refreshToken: "fixture",
          user: { id: "8", nickname: "观众" },
        }),
      );
    },
    { guide, version: policy.version },
  );
  const starts: string[] = [],
    debits: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.slice(7);
    let data: any = null;
    if (path === "/me/wallet") data = { isMember: true, balance: 100 };
    else if (path === "/store/products") data = [];
    else if (path.endsWith("/episodes"))
      data = {
        items: episodes,
        total: episodes.length,
        totalPages: 1,
        page: 1,
        pageSize: 10,
      };
    else if (path === "/dramas/" + drama.id)
      data = { card: drama, isFavorite: false };
    else if (path.endsWith("/access"))
      data = {
        canWatch: path.includes("/" + first.id + "/") || allowed,
        unlocked: allowed,
        creditCost: 10,
      };
    else if (path.endsWith("/play-sessions")) {
      starts.push(path);
      data = sessions[path.includes("/" + first.id + "/") ? 0 : 1];
    } else if (path.endsWith("/unlock")) debits.push(path);
    else if (path.endsWith("/messages") || path.endsWith("/moments"))
      data = { items: [] };
    await route.fulfill({ json: { code: "OK", data } });
  });
  await page.goto(
    "http://127.0.0.1:8082/player/" + first.id + "?dramaId=" + drama.id,
  );
  await page.waitForFunction(
    () => (document.querySelector("video")?.videoWidth ?? 0) > 0,
  );
  return { first, second, starts, debits };
}

async function finish(page: Page) {
  await page.locator("video").evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    v.currentTime = v.duration - 0.3;
    await v.play();
  });
}

test("automatically plays an unlocked next episode without charging credits", async ({
  page,
}) => {
  const { second, starts, debits } = await setup(page, true);
  await finish(page);
  await expect
    .poll(() => starts.at(-1))
    .toBe("/episodes/" + second.id + "/play-sessions");
  await page.waitForFunction(
    () => (document.querySelector("video")?.videoWidth ?? 0) > 0,
  );
  expect(
    starts.filter(
      (path) => path === "/episodes/" + second.id + "/play-sessions",
    ),
  ).toHaveLength(1);
  expect(debits).toEqual([]);
});

test("stays on the completed episode when the next episode is locked", async ({
  page,
}) => {
  const { first, starts, debits } = await setup(page, false);
  await finish(page);
  await expect(
    page.getByText("下一集尚未解锁，可在选集中查看解锁权益。"),
  ).toBeVisible();
  expect(
    starts.every((path) => path === "/episodes/" + first.id + "/play-sessions"),
  ).toBe(true);
  expect(debits).toEqual([]);
});

test("closing casting returns to the receiver's episode and position", async ({
  page,
}) => {
  const { second, starts } = await setup(page, true);
  await page.route("**/api/v1/play-sessions/*/cast", (route) =>
    route.fulfill({
      json: {
        code: "OK",
        data: {
          id: "9",
          pairingCode: "12345678",
          receiverUrl: "http://127.0.0.1:8080/tv/",
          expiresIn: 120,
        },
      },
    }),
  );
  await page.route("**/api/v1/casts/9", (route) =>
    route.fulfill({
      json: {
        code: "OK",
        data: {
          connected: true,
          episodeId: second.id,
          episodeNo: 2,
          durationMs: second.durationMs,
          positionMs: 2500,
          paused: true,
          ended: false,
        },
      },
    }),
  );
  await page.getByText("投屏", { exact: true }).click();
  await expect(page.getByText("正在电视播放 · 第 2 集")).toBeVisible();
  await page.getByText("关闭并断开", { exact: true }).click();
  await expect
    .poll(() => starts.at(-1))
    .toBe("/episodes/" + second.id + "/play-sessions");
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime),
    )
    .toBeGreaterThanOrEqual(2.4);
});
