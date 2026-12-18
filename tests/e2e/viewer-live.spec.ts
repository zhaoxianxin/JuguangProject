import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// This test uses only a guest session and the project's generated sample videos.
test("local HLS follows portrait and landscape in fullscreen without reloading or losing position", async ({
  page,
  request,
}) => {
  const origin = "http://127.0.0.1:8080/api/v1";
  const feed = (await (await request.get(origin + "/feed")).json()).data;
  const drama = feed.items.find(
    (x: { title: string }) => x.title === "星河来信 · 演示",
  );
  test.skip(
    !drama,
    "Run scripts/seed_demo.py to create the generated local sample first",
  );
  const { items } = (
    await (
      await request.get(origin + "/dramas/" + drama.id + "/episodes")
    ).json()
  ).data;
  const policy = JSON.parse(
    readFileSync("apps/mobile/assets/legal/documents.json", "utf8"),
  );
  const guide = readFileSync("apps/mobile/src/startup/config.ts", "utf8").match(
    /GUIDE_VERSION\s*=\s*"([^"]+)"/,
  )![1];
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
      localStorage.setItem(
        "juguang.playback.v1",
        JSON.stringify({ rate: 1.25, autoNext: false }),
      );
    },
    { guide, consentVersion: policy.version },
  );
  const accesses: string[] = [],
    debits: string[] = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/access")) accesses.push(path);
    if (path.endsWith("/unlock")) debits.push(path);
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(
    "http://127.0.0.1:8082/player/" + items[0].id + "?dramaId=" + drama.id,
  );
  const video = page.locator("video");
  await expect(video).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth), {
      timeout: 12000,
    })
    .toBeGreaterThan(0);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.playbackRate))
    .toBe(1.25);
  const prev = page.getByRole("button", { name: "上一集", exact: true });
  const next = page.getByRole("button", { name: "下一集", exact: true });
  const enter = page.getByRole("button", { name: "全屏播放" });
  const exit = page.getByRole("button", { name: "退出全屏" });
  await expect(prev).toBeDisabled();
  await expect(next).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 640 });
  const left = (await prev.boundingBox())!,
    right = (await next.boundingBox())!;
  expect(left.y).toBe(right.y);
  expect(left.x + left.width).toBeLessThan(right.x);
  expect(right.x + right.width).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 390, height: 844 });
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause();
    v.currentTime = 2;
  });
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v && !v.seeking && v.readyState >= 2;
  });
  const original = await video.elementHandle();
  const normal = await video.boundingBox();
  await page.screenshot({ path: ".local/player-toolbar.png" });
  await enter.click();
  await expect(exit).toBeVisible();
  await expect(next).toBeHidden();
  await expect
    .poll(async () => (await video.boundingBox())!.height)
    .toBeGreaterThan(normal!.height + 100);
  await expect
    .poll(() => video.evaluate((v) => v.clientWidth < v.clientHeight))
    .toBe(true);
  await page.screenshot({ path: ".local/player-portrait.png" });
  await exit.click();
  await page.waitForFunction(() => !document.fullscreenElement);
  await expect(next).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await enter.click();
  await expect(next).toBeHidden();
  await expect
    .poll(() => video.evaluate((v) => v.clientWidth > v.clientHeight))
    .toBe(true);
  await page.screenshot({ path: ".local/player-landscape.png" });
  await exit.click();
  await page.waitForFunction(() => !document.fullscreenElement);
  await expect(next).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => video.evaluate((v) => v.clientWidth < v.clientHeight))
    .toBe(true);
  await expect(next).toBeVisible();
  await expect
    .poll(async () => (await video.boundingBox())!.height)
    .toBe(normal!.height);
  expect(await video.evaluate((v, original) => v === original, original)).toBe(
    true,
  );
  expect(
    await video.evaluate((v: HTMLVideoElement) => [
      v.paused,
      v.currentTime,
      v.playbackRate,
    ]),
  ).toEqual([true, 2, 1.25]);
  await enter.click();
  await page.getByRole("button", { name: "返回普通播放" }).click();
  await expect(next).toBeVisible();
  await enter.click();
  await page.keyboard.press("Escape");
  await expect(next).toBeVisible();
  const finish = () =>
    video.evaluate(async (v: HTMLVideoElement) => {
      v.muted = true;
      v.currentTime = v.duration - 0.6;
      await v.play();
    });
  await finish();
  await expect(page.getByText("本集已播完，可选集或重播。")).toBeVisible();
  expect(accesses).toEqual(["/api/v1/episodes/" + items[0].id + "/access"]);
  await page.getByRole("button", { name: "播放设置" }).click();
  await page.getByLabel("自动播放下一集").click();
  await page.getByRole("button", { name: "1.5×", exact: true }).click();
  await page.getByText("完成", { exact: true }).click();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.playbackRate))
    .toBe(1.5);
  await enter.click();
  await finish();
  await expect
    .poll(() => accesses.at(-1))
    .toBe("/api/v1/episodes/" + items[1].id + "/access");
  if (!items[1].isFree) {
    await expect(
      page.getByText("下一集尚未解锁，可在选集中查看解锁权益。"),
    ).toBeVisible();
    await expect(prev).toBeDisabled();
    await expect(next).toBeEnabled();
    await next.click();
    await expect(page.getByText("登录查看解锁权益")).toBeVisible();
  }
  if (items[1].isFree)
    await page.getByRole("button", { name: "返回普通播放" }).click();
  await expect(prev).toBeEnabled();
  await expect(next).toBeDisabled();
  await prev.click();
  await expect
    .poll(() => accesses.at(-1))
    .toBe("/api/v1/episodes/" + items[0].id + "/access");
  await expect(video).toBeVisible();
  await expect(prev).toBeDisabled();
  await expect(next).toBeEnabled();
  await next.click();
  await expect
    .poll(() => accesses.at(-1))
    .toBe("/api/v1/episodes/" + items[1].id + "/access");
  expect(debits).toEqual([]);
});
