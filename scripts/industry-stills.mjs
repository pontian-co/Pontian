// Shoots the opening frame of each 3D industry tile on the homepage into
// public/pontian/models. The still stands in for the model until it has loaded,
// so re-run this after changing a tile's scene or camera.
//   node scripts/industry-stills.mjs [baseUrl] [slug,slug]
// Needs a running server and an installed Chrome.

import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const base = process.argv[2] ?? "http://localhost:3000";
const only = process.argv[3]?.split(",");
const slugs = ["construction", "design-engineering", "logistics", "manufacturing", "retail", "property-services", "equipment-rental"];
const shapes = { wide: { width: 1455, height: 900 }, tall: { width: 600, height: 1000 } };
const out = path.resolve("public", "pontian", "models");
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
for (const [shape, viewport] of Object.entries(shapes)) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1.75 });
  await page.goto(base, { waitUntil: "load" });
  // Paused, a model draws its opening frame and stays there.
  await page.getByRole("button", { name: "Pause industry slideshow" }).click();
  await page.addStyleTag({ content: "header, nextjs-portal, #industries article a > span:not([class*=modelSlot]), #industries article > div { display: none !important; } #industries article { border-radius: 0 !important; }" });
  for (const [index, slug] of slugs.entries()) {
    if (only && !only.includes(slug)) continue;
    await page.locator("#industries button[aria-pressed]").nth(index).click();
    const tile = page.locator("#industries article").nth(slugs.length + 1 + index);
    await tile.locator("[data-shown=true] canvas").waitFor({ timeout: 60000 });
    await page.waitForTimeout(2500);
    const file = path.join(out, `${slug}-${shape}.webp`);
    const { size } = await sharp(await tile.screenshot()).webp({ quality: 88, effort: 6 }).toFile(file);
    console.log(`wrote ${path.relative(process.cwd(), file)} (${Math.round(size / 1024)} KB)`);
  }
  await page.close();
}
await browser.close();
