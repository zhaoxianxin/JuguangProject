const { chromium } = require("@playwright/test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  const { origin, code, id, access } = JSON.parse(fs.readFileSync(0, "utf8"));
  const browser = await chromium.launch({
    channel: process.env.TV_BROWSER_CHANNEL || undefined,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1120, height: 630 },
    });
    page.setDefaultTimeout(10000);
    const command = async (action, positionMs = 0) => {
      const r = await fetch(origin + "/api/v1/casts/" + id, {
        method: action === "STOP" ? "DELETE" : "PATCH",
        headers: {
          Authorization: "Bearer " + access,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action, positionMs }),
      });
      assert.equal(r.status, 200);
    };
    await page.goto(origin + "/tv/");
    await page.screenshot({ path: ".local/social-tv.png" });
    await page.getByLabel("投屏码").fill(code);
    await page.getByText("连接并播放").click();
    try {
      await page.waitForFunction(
        () => document.querySelector("video").videoWidth > 0,
      );
      await page.waitForFunction(
        () =>
          !document.querySelector("video").paused ||
          !document.querySelector("#start").hidden,
      );
      if (await page.locator("#start").isVisible())
        await page.locator("#start").click();
      const initialTime = await page
        .locator("video")
        .evaluate((v) => v.currentTime);
      await page.waitForFunction(
        (initialTime) =>
          document.querySelector("video").currentTime > initialTime + 0.2,
        initialTime,
      );
    } catch (error) {
      console.error(
        await page.evaluate(() => ({
          hint: document.querySelector("#hint").textContent,
          mediaError: document.querySelector("video").error?.message,
          nativeHls: document
            .createElement("video")
            .canPlayType("application/vnd.apple.mpegurl"),
          mseHls: window.Hls?.isSupported(),
        })),
      );
      throw error;
    }
    await command("PAUSE");
    await page.waitForFunction(() => document.querySelector("video").paused);
    await command("SEEK", 5500);
    await page.waitForFunction(
      () => Math.abs(document.querySelector("video").currentTime - 5.5) < 0.3,
    );
    await command("PLAY");
    await page.waitForFunction(() => !document.querySelector("video").paused);
    await command("STOP");
    await page.getByText("投屏已结束，可重新连接").waitFor();
    console.log("PASS TV browser HLS, pause, seek, resume, remote revocation");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
