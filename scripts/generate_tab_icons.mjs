// Small monochrome masks so each native tab can tint its icon without a font dependency.
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const icons = {
  home: '<path d="M3 10Q3 8.5 4.5 7.5L10.2 3.2Q12 1.8 13.8 3.2L19.5 7.5Q21 8.5 21 10V17.5Q21 21 17.5 21H6.5Q3 21 3 17.5Z"/><path fill="white" stroke="none" d="M10 9.4Q10 8.5 11 9L16 12Q17 12.6 16 13.2L11 16.2Q10 16.8 10 15.6Z"/>',
  theater:
    '<rect x="2.5" y="5" width="19" height="14" rx="3.6"/><path d="M7.5 3v18M16.5 3v18M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  library:
    '<path d="M5.5 6Q5.5 3 8.5 3h7Q18.5 3 18.5 6v14q0 1.6-1.4.7L12 17l-5.1 3.7Q5.5 21.6 5.5 20Z"/><path d="M9.4 8.5h5.2"/>',
  profile:
    '<circle cx="12" cy="7.5" r="4.5"/><path d="M3.5 20.5Q4.5 14.8 12 14.8t8.5 5.7"/>',
};
const dir = fileURLToPath(
  new URL("../apps/mobile/assets/navigation/", import.meta.url),
);
await mkdir(dir, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 96, height: 96 } });
  for (const [name, path] of Object.entries(icons)) {
    await page.setContent(
      '<body style="margin:0"><svg viewBox="0 0 24 24" width="96" height="96" fill="none" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
        path +
        "</svg></body>",
    );
    await page.screenshot({ path: dir + name + ".png", omitBackground: true });
  }
} finally {
  await browser.close();
}
