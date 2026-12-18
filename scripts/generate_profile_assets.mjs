// Local vector artwork, rendered at high density for both native clients.
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(
  new URL("../apps/mobile/assets/profile/", import.meta.url),
);
await mkdir(dir, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 3 });
  async function render(name, w, h, content) {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(
      `<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${content}</svg></body>`,
    );
    await page.screenshot({ path: dir + name + ".png", omitBackground: true });
  }
  const sparkle =
    '<path id="star" d="M0 -10Q1 -1 9 0Q1 1 0 10Q-1 1 -9 0Q-1 -1 0 -10Z"/>';
  await render(
    "avatar",
    80,
    80,
    `<defs>
  <linearGradient id="sky" x1="0" y1="0" x2=".9" y2="1"><stop stop-color="#b59afa"/><stop offset="1" stop-color="#544278"/></linearGradient>
  <linearGradient id="fur" x2=".35" y2="1"><stop stop-color="#fffaf4"/><stop offset="1" stop-color="#e0c8ff"/></linearGradient>${sparkle}
 </defs>
 <rect width="80" height="80" fill="url(#sky)"/>
 <use href="#star" x="63" y="14" fill="#ffe89d"/>
 <use href="#star" transform="translate(11 38) scale(.55)" fill="#fff9d9"/>
 <circle cx="25" cy="10" r="1.5" fill="white"/><circle cx="72" cy="37" r="1.2" fill="#ffe4e6"/>
 <g transform="rotate(-9 40 40)">
 <path d="M10 83Q10 60 16 47Q14 27 20 20Q24 17 35 28Q43 26 50 29Q62 18 65 22Q68 25 65 44Q74 58 71 83Z" fill="url(#fur)"/>
 <path d="M21 36L22 25Q26 26 30 31M55 32L62 26L62 38" fill="#f6b3c5"/>
 <g fill="#38294d"><ellipse cx="33" cy="47" rx="2.4" ry="3.5"/><ellipse cx="53" cy="47" rx="2.4" ry="3.5"/></g>
 <path d="M39 51q2 4 4 0q2 4 4 0" stroke="#38294d" stroke-width="1.6" fill="none" stroke-linecap="round"/>
 <g fill="#fcb0b8"><ellipse cx="26" cy="52" rx="4" ry="2.2"/><ellipse cx="60" cy="52" rx="4" ry="2.2"/></g>
 <rect x="27" y="61" width="32" height="24" rx="6" fill="#735692"/><path d="M40 66l9 5-9 5Z" fill="#fff4cc"/>
 <g fill="#fff2ff"><ellipse cx="25" cy="69" rx="8" ry="6"/><ellipse cx="60" cy="69" rx="8" ry="6"/></g></g>`,
  );
  await render(
    "ticket",
    360,
    128,
    `<defs>
 <linearGradient id="paper" x2="1" y2=".48"><stop stop-color="#eedbff"/><stop offset=".48" stop-color="#d0b4ff"/><stop offset=".77" stop-color="#c9aeef"/><stop offset="1" stop-color="#f4d6df"/></linearGradient>
 <linearGradient id="ribbon" x1=".25" y1="1" x2=".72" y2="0"><stop stop-color="#9272d6" stop-opacity=".05"/><stop offset="1" stop-color="#ffffff" stop-opacity=".62"/></linearGradient>
 ${sparkle}</defs>
 <rect width="360" height="128" fill="url(#paper)"/>
 <path d="M82 143 Q187 134 229 -15L280 -15Q218 127 140 148Z" fill="url(#ribbon)"/>
 <path d="M16 153 Q163 149 218 -7M66 146 Q212 146 257 -8M105 158Q233 140 267 -5" stroke="#fff" opacity=".43" fill="none"/>
 <path d="M96 154 Q198 126 259 -14L297 -14Q234 136 118 160Z" fill="#ae85e8" opacity=".19"/>
 <g fill="#fff"><use href="#star" x="184" y="50"/><use href="#star" transform="translate(199 37) scale(.46)"/><use href="#star" transform="translate(157 98) scale(.55)"/></g>`,
  );
  const icons = {
    sliders:
      '<path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="2.8"/><circle cx="15" cy="17" r="2.8"/>',
    crown:
      '<path fill="white" stroke="none" d="M2.4 6.2Q2 4.6 3.4 5.5L8 9l3.1-5.4q.9-1.5 1.8 0L16 9l4.6-3.5q1.4-.9 1 1L19.4 17H4.6Z"/><path d="M6 20h12"/>',
    gift: '<rect x="2.5" y="8" width="19" height="4.5" rx="1.25"/><path d="M4 13v6q0 2 2 2h12q2 0 2-2v-6M12 8v13M12 8Q11 2.8 7.6 2.8Q5 2.8 5 5Q5 8 12 8Q19 8 19 5Q19 2.8 16.4 2.8Q13 2.8 12 8Z"/>',
    play: '<path stroke="none" fill="white" d="M6 4Q6 2 8 3L21 11Q22.5 12 21 13L8 21Q6 22 6 20Z"/>',
    history: '<path d="M3 5v5h5M3.5 9.5A9 9 0 1 1 4 16M12 7v5l3 2"/>',
  };
  for (const [name, path] of Object.entries(icons))
    await render(
      name,
      24,
      24,
      `<g fill="none" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</g>`,
    );
} finally {
  await browser.close();
}
