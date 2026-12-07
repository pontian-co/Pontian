// Shoots each chapter of the education stories at rest into public/education/stills.
// The pictures stand in until the 3D is ready and for browsers without it, so re-run
// this after changing a scene.
//   node scripts/education-stills.mjs [baseUrl]
// Needs a running server and an installed Chrome.

import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const base = process.argv[2] ?? "http://localhost:3000";
const stories = {
  nursingstudybyally: ["audience-nurse", "street", "scott-1", "scott-2", "scott-3", "own"],
  civilgriffin: ["audience-engineer", "yard", null, null, null, "bridge"],
};
const shapes = { wide: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }, tall: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 } };
const out = path.resolve("public", "education", "stills");
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
for (const [shape, options] of Object.entries(shapes)) {
  for (const [handle, names] of Object.entries(stories)) {
    // With reduced motion every chapter opens in its finished state.
    const page = await browser.newPage({ ...options, reducedMotion: "reduce" });
    await page.goto(`${base}/education/${handle}`, { waitUntil: "load" });
    const stage = page.locator("[data-story] > div").first();
    await page.locator("[data-story] > div[data-ready]").waitFor({ timeout: 60000 });
    await page.addStyleTag({ content: "header, nextjs-portal, [data-chapter] > * { visibility: hidden !important; }" });
    for (const [index, name] of names.entries()) {
      if (!name) continue;
      await page.locator("[data-chapter]").nth(index).evaluate((chapter) => {
        const { top, height } = chapter.getBoundingClientRect();
        window.scrollTo({ top: top + window.scrollY + height / 2 - window.innerHeight * 0.6, behavior: "instant" });
      });
      await page.waitForTimeout(3500);
      const file = path.join(out, `${name}-${shape}.webp`);
      const { size } = await sharp(await stage.screenshot()).webp({ quality: 80, effort: 6 }).toFile(file);
      console.log(`wrote ${path.relative(process.cwd(), file)} (${Math.round(size / 1024)} KB)`);
    }
    await page.close();
  }
}
await browser.close();
