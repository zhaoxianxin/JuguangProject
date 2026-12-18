// Original geometric artwork. Regenerate PNGs with: node scripts/generate_startup_assets.mjs
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
const dir = new URL("../apps/mobile/assets/startup/", import.meta.url);
await fs.mkdir(dir, { recursive: true });
const svg = (body, width = 720, height = 1000) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#30233e"/><stop offset="1" stop-color="#101115"/></linearGradient><linearGradient id="a" x2=".8" y2="1"><stop stop-color="#ebd7ff"/><stop offset="1" stop-color="#9670cd"/></linearGradient><linearGradient id="b" x2="1" y2="1"><stop stop-color="#f8d2b3"/><stop offset="1" stop-color="#c4777e"/></linearGradient></defs>${body}</svg>`;
const star = (x, y, r = 12) =>
  `<path d="M${x - r},${y}Q${x},${y} ${x},${y - r}Q${x},${y} ${x + r},${y}Q${x},${y} ${x},${y + r}Q${x},${y} ${x - r},${y}" fill="#eadbff"/>`;
const base = `<rect width="720" height="1000" rx="40" fill="url(#bg)"/><circle cx="650" cy="130" r="280" fill="#c9b1f1" opacity=".035"/><circle cx="30" cy="880" r="340" fill="#eaa184" opacity=".035"/>`;
const images = [
  svg(
    `${base}<circle cx="360" cy="435" r="250" fill="none" stroke="#c9b1f1" stroke-opacity=".2"/><circle cx="360" cy="435" r="195" fill="none" stroke="#c9b1f1" stroke-opacity=".12"/><rect x="185" y="195" width="350" height="500" rx="42" fill="#100f18" transform="rotate(-10 360 445)"/><rect x="205" y="215" width="310" height="460" rx="30" fill="url(#a)" transform="rotate(-10 360 445)"/><circle cx="360" cy="405" r="94" fill="#f5e7ff"/><path d="M342 365L401 405L342 445Z" fill="#66457f"/><path d="M230 608Q350 470 480 590V650H230Z" fill="#795888"/><path d="M240 610Q340 540 480 635" fill="none" stroke="#e9d3f9" stroke-width="3"/>${star(140, 260, 24)}${star(570, 650, 30)}<text x="360" y="835" text-anchor="middle" fill="#b9a4cd" font-family="sans-serif" font-size="18" letter-spacing="6">A STORY STARTS HERE</text>`,
  ),
  svg(
    `${base}<circle cx="360" cy="420" r="235" fill="#c9b1f1" opacity=".06"/><g transform="rotate(-12 260 430)"><rect x="115" y="230" width="220" height="345" rx="25" fill="url(#b)"/><circle cx="225" cy="340" r="52" fill="#fae9d6"/><path d="M130 530L205 410L320 550" fill="#965e6c"/></g><g transform="rotate(12 480 450)"><rect x="355" y="275" width="220" height="345" rx="25" fill="url(#a)"/><circle cx="465" cy="385" r="52" fill="#ebd9fa"/><path d="M370 575L470 460L560 595" fill="#775081"/></g><rect x="240" y="590" width="240" height="70" rx="35" fill="#c9b1f1"/><text x="360" y="635" text-anchor="middle" font-family="sans-serif" font-size="25" fill="#31213e">FIND YOUR STORY</text>${star(565, 180, 28)}${star(140, 700, 18)}<text x="360" y="835" text-anchor="middle" fill="#b9a4cd" font-family="sans-serif" font-size="18" letter-spacing="6">A WORLD TO EXPLORE</text>`,
  ),
  svg(
    `${base}<circle cx="360" cy="445" r="238" fill="none" stroke="#c9b1f1" stroke-opacity=".2" stroke-dasharray="5 18"/><rect x="205" y="190" width="310" height="490" rx="42" fill="#8c6aaa"/><rect x="222" y="208" width="276" height="455" rx="30" fill="#25202e"/><rect x="242" y="240" width="236" height="280" rx="20" fill="url(#a)"/><circle cx="360" cy="350" r="55" fill="#f0defa"/><path d="M250 495L345 390L470 500" fill="#765382"/><rect x="245" y="555" width="230" height="5" rx="3" fill="#61516e"/><rect x="245" y="555" width="145" height="5" rx="3" fill="#eadbff"/><circle cx="390" cy="557" r="8" fill="#eadbff"/><path d="M348 590L375 608L348 626Z" fill="#eadbff"/><circle cx="510" cy="620" r="66" fill="url(#b)"/><path d="M475 620L500 645L545 595" fill="none" stroke="#fff3df" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>${star(125, 320, 26)}${star(575, 260, 19)}<text x="360" y="835" text-anchor="middle" fill="#b9a4cd" font-family="sans-serif" font-size="18" letter-spacing="6">PICK UP THE MOMENT</text>`,
  ),
  svg(
    `${base}<circle cx="360" cy="410" r="190" fill="url(#a)"/><circle cx="360" cy="410" r="245" fill="none" stroke="#c9b1f1" stroke-opacity=".2"/><path d="M360 508L270 422C202 353 292 282 360 353C428 282 518 353 450 422Z" fill="#f2e2fa"/><rect x="135" y="615" width="450" height="80" rx="22" fill="#29222f"/><circle cx="185" cy="655" r="17" fill="#eaa184"/><rect x="220" y="638" width="160" height="8" rx="4" fill="#d5c3e6"/><rect x="220" y="661" width="290" height="6" rx="3" fill="#705f7e"/>${star(135, 230, 26)}${star(585, 490, 28)}<text x="360" y="835" text-anchor="middle" fill="#b9a4cd" font-family="sans-serif" font-size="18" letter-spacing="6">KEEP WHAT YOU LOVE</text>`,
  ),
];
const logo = svg(
  `<rect x="82" y="82" width="348" height="348" rx="112" fill="url(#a)"/><path d="M218 171Q210 165 210 180V332Q210 347 223 339L351 265Q365 256 351 248Z" fill="#30213e"/>`,
  512,
  512,
);
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [name, source, width, height] of [
    ...images.map((source, i) => [`guide-${i + 1}`, source, 720, 1000]),
    ["splash-logo", logo, 512, 512],
  ]) {
    await fs.writeFile(new URL(`${name}.svg`, dir), source);
    await page.setViewportSize({ width, height });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}</style>${source}`,
    );
    await page
      .locator("svg")
      .screenshot({
        path: fileURLToPath(new URL(`${name}.png`, dir)),
        omitBackground: true,
      });
  }
} finally {
  await browser.close();
}
console.log("Generated splash logo and four bundled guide images.");
