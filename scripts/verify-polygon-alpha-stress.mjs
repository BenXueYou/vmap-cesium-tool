import assert from "node:assert/strict";
import { writeFile, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import { screenshotPixels } from "./ordering-png.mjs";

const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7896"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const browser = await chromium.launch({ executablePath, headless: true });
const result = { started: new Date().toISOString(), cycles: 0, clicks: 0, errors: [] };
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
  page.on("pageerror", error => result.errors.push(String(error)));
  await page.goto(baseUrl + "/playground/ordering/polygon-integration/index.html");
  await page.waitForFunction(() => window.polygonIntegration);
  await page.evaluate(() => window.polygonIntegration.setup());
  for (let cycle = 0; cycle < 60; cycle++) {
    for (const alpha of [0.5, 0, 1]) {
      await page.evaluate(alpha => window.polygonIntegration.update({ material: `rgba(255,0,0,${alpha})` }), alpha);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const pixels = screenshotPixels(await page.screenshot());
      const actual = pixels.pixel(320, 240), expected = alpha === 0.5 ? [128, 0, 127] : alpha ? [255, 0, 0] : [0, 0, 255];
      assert.ok(expected.every((value, i) => Math.abs(value - actual[i]) <= 5), `cycle ${cycle}, alpha ${alpha}: ${actual}`);
      const picked = await page.evaluate(() => window.polygonIntegration.pick());
      assert.equal(picked.roots[0], alpha === 0 ? "icon" : "polygon", `cycle ${cycle}, alpha ${alpha}`);
      await page.mouse.click(320, 240);
      assert.deepEqual((await page.evaluate(() => window.polygonIntegration.report())).clicks.at(-1), picked.roots);
      result.clicks++;
    }
    result.cycles++;
  }
  result.remainingCanvases = (await page.evaluate(() => window.polygonIntegration.destroy())).canvases;
  assert.equal(result.remainingCanvases, 0); assert.deepEqual(result.errors, []); result.pass = true;
} catch (error) { result.pass = false; result.failure = String(error.stack ?? error); throw error; }
finally {
  result.finished = new Date().toISOString();
  try {
    const directory = new URL("../playground/ordering/polygon-integration/evidence/", import.meta.url);
    await writeFile(new URL("alpha-stress.tmp.json", directory), JSON.stringify(result, null, 2));
    await rename(new URL("alpha-stress.tmp.json", directory), new URL("alpha-stress.json", directory));
  } finally { await browser.close(); }
}
