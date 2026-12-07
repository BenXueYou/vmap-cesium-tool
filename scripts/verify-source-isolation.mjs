import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7894"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const evidence = path.resolve("playground/ordering/icon-rectangle-integration/evidence");
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const results = { started: new Date().toISOString(), errors: [], probes: [] };
page.on("pageerror", error => results.errors.push(String(error)));
try {
  await page.goto(`${baseUrl}/playground/ordering/icon-rectangle-integration/source-isolation.html`);
  await page.waitForFunction(() => window.iconRectangleIntegration?.ready, null, { timeout: 45000 });
  results.environment = await page.evaluate(() => ({ userAgent: navigator.userAgent, dpr: devicePixelRatio }));
  results.publicEntry = await page.evaluate(() => window.iconRectangleIntegration.publicEntry());
  // Real browser input reaches OverlayService's existing ScreenSpaceEventHandler.
  const center = await page.evaluate(() => window.iconRectangleIntegration.point());
  await page.mouse.click(center.x - 32, center.y);
  results.click = {
    expected: "source-icon",
    actual: await page.evaluate(() => window.iconRectangleIntegration.selected()),
  };
  await page.evaluate(() => window.iconRectangleIntegration.clearSelection());
  for (const mode of ["none", "graphics", "entity-update", "graphics-update", "collection-update", "render-instances"]) {
    const probe = await page.evaluate(mode => window.iconRectangleIntegration.probe(mode), mode);
    for (const [suffix, image] of [["", probe.image], ["-reference", probe.referenceImage]]) {
      await writeFile(path.join(evidence, `${mode}${suffix}.png`), Buffer.from(image.split(",")[1], "base64"));
    }
    delete probe.image; delete probe.referenceImage;
    results.probes.push(probe);
  }
  results.restored = await page.evaluate(() => window.iconRectangleIntegration.identity());
  results.cleanup = await page.evaluate(() => window.iconRectangleIntegration.cleanup());
  assert.deepEqual(results.errors, []);
  assert.equal(results.cleanup.viewersDestroyed, true);
  assert.equal(results.cleanup.attachedCanvases, 0);
  results.experimentCompleted = true;
} catch (error) {
  results.experimentCompleted = false;
  results.failure = String(error.stack);
  process.exitCode = 1;
} finally {
  await writeFile(path.join(evidence, "results.json"), JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify(results, null, 2));
  await browser.close();
}
