// Derive launcher artwork from the existing Juguang splash mark.
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const { generateImageAsync } = require("@expo/image-utils");
const projectRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const dir = new URL("../apps/mobile/assets/icons/", import.meta.url);
const brand = await fs.readFile(new URL("../apps/mobile/assets/startup/splash-logo.svg", import.meta.url), "utf8");
const defs = brand.match(/<defs>[\s\S]*?<\/defs>/)?.[0];
const glyph = brand.match(/<path d="([^"]+)"/)?.[1];
if (!defs || !glyph) throw new Error("Splash artwork is missing its gradients or play mark.");
await fs.mkdir(dir, { recursive: true });

// Full-bleed backgrounds: iOS and Android apply their own icon masks.
const background = (fill) => `<rect x="82" y="82" width="348" height="348" fill="${fill}"/>`;
const mark = (fill) => `<path d="${glyph}" fill="${fill}"/>`;
const variants = [
  ["app-icon", background("url(#a)") + mark("#30213e"), true],
  ["app-icon-dark", background("url(#bg)") + mark("url(#a)"), true],
  ["app-icon-tinted", background("#000000") + mark("#ffffff"), true],
  ["android-background", background("url(#a)"), true],
  ["android-foreground", mark("#30213e"), false],
  ["android-monochrome", mark("#000000"), false],
];
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
  for (const [name, body, opaque] of variants) {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="82 82 348 348">${defs}${body}</svg>`;
    await fs.writeFile(new URL(`${name}.svg`, dir), source + "\n");
    const output = fileURLToPath(new URL(`${name}.png`, dir));
    await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${source}`);
    await page.locator("svg").screenshot({ path: output, omitBackground: true });
    if (opaque) {
      const { source: png } = await generateImageAsync({ projectRoot }, {
        src: output, width: 1024, height: 1024, resizeMode: "cover",
        removeTransparency: true, backgroundColor: "#ffffff",
      });
      await fs.writeFile(output, png);
    }
  }
} finally {
  await browser.close();
}
console.log("Generated iOS light/dark/tinted and Android adaptive/monochrome icon artwork.");
if (process.argv.includes("--sync")) {
  execFileSync(process.execPath, [fileURLToPath(new URL("./sync_native_icons.cjs", import.meta.url))], { stdio: "inherit" });
}
