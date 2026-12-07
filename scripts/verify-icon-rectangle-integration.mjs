import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { screenshotPixels } from "./ordering-png.mjs";
const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7894"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const evidence = path.resolve("playground/ordering/icon-rectangle-integration/evidence/final");
await mkdir(evidence, { recursive: true });
async function save(name, bytes) {
  const filename = path.join(evidence, name);
  const old = await readFile(filename).catch(() => undefined);
  if (!old?.equals(bytes)) await writeFile(filename, bytes);
}
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const results = { started: new Date().toISOString(), errors: [], checks: [] };
const loadedSources = [], sourceReads = [];
page.on("response", response => {
  const url = new URL(response.url());
  if (url.pathname.endsWith(".ts") && (url.pathname.startsWith("/src/") || url.pathname.includes("icon-rectangle-integration"))) {
    sourceReads.push(response.body().then(bytes => loadedSources.push({
      path: decodeURI(url.pathname), sha256: createHash("sha256").update(bytes).digest("hex"),
    })));
  }
});
page.on("pageerror", error => results.errors.push(String(error)));
try {
  await page.goto(`${baseUrl}/playground/ordering/icon-rectangle-integration/index.html`);
  await page.waitForFunction(() => window.iconRectangleOrdering?.ready, null, { timeout: 45000 });
  results.environment = await page.evaluate(() => ({ userAgent: navigator.userAgent, dpr: devicePixelRatio, width: innerWidth, height: innerHeight }));
  for (const above of [true, false]) for (const reverse of [false, true]) {
    const result = await page.evaluate(({ above, reverse }) => window.iconRectangleOrdering.setup(above, reverse), { above, reverse });
    const name = `${above ? "above" : "below"}-${reverse ? "reverse" : "forward"}`;
    await save(`${name}.png`, Buffer.from(result.image.split(",")[1], "base64"));
    delete result.image; results.checks.push({ name, ...result });
    const screenBytes = await page.screenshot();
    await save(`${name}-screen.png`, screenBytes);
    const screenshot = screenshotPixels(screenBytes);
    const expected = above ? [[0, 0, 255], [72, 12, 144], [144, 24, 32]]
      : [[128, 0, 128], [136, 12, 80], [144, 24, 32]];
    result.probes.forEach((probe, i) => expected[i].forEach((value, c) => assert.ok(Math.abs(probe.pixel[c] - value) <= 4, `${name}:${i}:${probe.pixel}`)));
    assert.equal(result.probes[0].candidates[0], above ? "icon" : "rectangle");
    assert.deepEqual(result.probes[2].candidates, ["rectangle"]);
    const center = await page.evaluate(() => window.iconRectangleOrdering.point());
    result.screenPixels = [-32, 0, 32].map(dx => screenshot.pixel(center.x + dx, center.y));
    result.screenPixels.forEach((pixel, i) => expected[i].forEach((value, c) => assert.ok(Math.abs(pixel[c] - value) <= 4, `screen ${name}:${i}:${pixel}`)));
    await page.mouse.click(center.x - 32, center.y);
    assert.equal(await page.evaluate(() => window.iconRectangleOrdering.selected()), above ? "icon" : "rectangle");
  }
  for (const reverse of [false, true]) {
    const result = await page.evaluate(reverse => window.iconRectangleOrdering.shared(reverse), reverse);
    const screenBytes = await page.screenshot();
    await save(`shared-${reverse}-screen.png`, screenBytes);
    const screen = screenshotPixels(screenBytes);
    await save(`shared-${reverse}.png`, Buffer.from(result.a.image.split(",")[1], "base64"));
    // 1px native outlines straddle the pixel grid. At these edges the 0.75
    // outline coverage over two/one 0.5 fills gives these independent
    // source-over RGBA values; drawing either fill last changes them materially.
    for (const [key, wanted] of [["a", [51, reverse ? 221 : 238, 0, 239]], ["b", [37, 218, 218, 223]]]) {
      assert.ok(result[key].colors.some(pixel => wanted.every((value, i) => Math.abs(pixel[i] - value) <= 4)), `shared border ${key}`);
      const location = result[key].location;
      const expectedScreen = wanted.slice(0, 3).map((value, i) => value * wanted[3] / 255 + [32, 48, 64][i] * (1 - wanted[3] / 255));
      result[key].screenColors = [];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) result[key].screenColors.push(screen.pixel(location.x + dx, location.y + dy));
      assert.ok(result[key].screenColors.some(pixel => expectedScreen.every((value, i) => Math.abs(pixel[i] - value) <= 4)), `screen shared border ${key}`);
      delete result[key].image;
    }
    results.checks.push({ name: `shared-${reverse}`, ...result });
  }
  for (const [alpha, expected] of [
    [0, [[0, 0, 255], [16, 24, 160], [32, 48, 64]]],
    [0.2, [[0, 0, 255], [38, 19, 153], [77, 38, 51]]],
    [1, [[0, 0, 255], [128, 0, 128], [255, 0, 0]]],
  ]) {
    const result = await page.evaluate(alpha => window.iconRectangleOrdering.setup(true, false, alpha), alpha);
    const center = await page.evaluate(() => window.iconRectangleOrdering.point());
    const bytes = await page.screenshot();
    await save(`alpha-${alpha}-screen.png`, bytes);
    const screen = screenshotPixels(bytes);
    result.screenPixels = [-32, 0, 32].map(dx => screen.pixel(center.x + dx, center.y));
    result.screenPixels.forEach((pixel, i) => expected[i].forEach((value, c) => assert.ok(Math.abs(pixel[c] - value) <= 4)));
    assert.deepEqual(result.probes[2].candidates, alpha === 0 ? [] : ["rectangle"]);
    delete result.image; results.checks.push({ name: `alpha-${alpha}`, ...result });
  }
  const priority = await page.evaluate(() => window.iconRectangleOrdering.priority());
  assert.equal(priority.before.image, priority.after.image, "pickPriority must not change pixels");
  assert.deepEqual(priority.before.probes[0].candidates, ["icon", "rectangle"]);
  assert.deepEqual(priority.after.probes[0].candidates, ["rectangle", "icon"]);
  delete priority.before.image; delete priority.after.image;
  results.priority = priority;
  const legacy = await page.evaluate(() => window.iconRectangleOrdering.legacy());
  await writeFile(path.join(evidence, "legacy.png"), Buffer.from(legacy.image.split(",")[1], "base64"));
  assert.deepEqual(legacy.probes[0].pixel, [0, 0, 255, 255]);
  assert.deepEqual(legacy.probes[0].candidates, ["icon", "legacy"]);
  assert.deepEqual(legacy.probes[2].candidates, ["legacy"]);
  delete legacy.image; results.legacy = legacy;
  const updates = await page.evaluate(() => window.iconRectangleOrdering.updates());
  assert.ok(Object.entries(updates.preserved).every(([key, value]) => key === "changes" ? value.length === 0 : value === true));
  assert.equal(updates.transaction, "draw-submitted");
  assert.equal(updates.after - updates.before, 1, "Only the replaced icon should be re-captured");
  assert.deepEqual(updates.changed.probes[0].pixel, [0, 255, 0, 255]);
  assert.equal(updates.failure.rejected, true);
  assert.equal(updates.failure.sameSource, true);
  assert.equal(updates.failure.report.image, updates.changed.image);
  assert.ok(updates.removed.probes.every(probe => !probe.candidates.includes("icon")));
  for (const report of [updates.changed, updates.failure.report, updates.moved, updates.hidden, updates.removed]) delete report.image;
  results.updates = updates;
  const cancellation = await page.evaluate(() => window.iconRectangleOrdering.cancellation());
  await writeFile(path.join(evidence, "cancel-before.png"), Buffer.from(cancellation.before.image.split(",")[1], "base64"));
  await writeFile(path.join(evidence, "cancel-after.png"), Buffer.from(cancellation.after.image.split(",")[1], "base64"));
  delete cancellation.before.image; delete cancellation.after.image;
  results.cancellation = cancellation;
  assert.equal(cancellation.code, "cancelled");
  assert.equal(cancellation.sourcePreserved, true);
  assert.deepEqual(cancellation.before.probes, cancellation.after.probes, "aborted replacement must not change pixels or hits");
  const dynamic = await page.evaluate(() => window.iconRectangleOrdering.dynamic());
  assert.equal(dynamic.sameProperty, true);
  assert.deepEqual(dynamic.before.probes[0].pixel, [0, 0, 255, 255]);
  assert.deepEqual(dynamic.after.probes[0].pixel, [0, 0, 0, 255]);
  assert.equal(dynamic.captureDelta, 1);
  delete dynamic.before.image; delete dynamic.after.image;
  results.dynamic = dynamic;
  results.idle = await page.evaluate(() => window.iconRectangleOrdering.idle());
  assert.equal(results.idle.before, results.idle.after);
  const drawingFailure = await page.evaluate(() => window.iconRectangleOrdering.drawingFailure());
  assert.equal(drawingFailure.code, "draw");
  assert.equal(drawingFailure.sourcePreserved, true);
  assert.deepEqual(drawingFailure.before.probes, drawingFailure.after.probes);
  assert.equal(drawingFailure.after.status.phase, "fallback");
  delete drawingFailure.before.image; delete drawingFailure.after.image;
  results.drawingFailure = drawingFailure;
  const camera = await page.evaluate(() => window.iconRectangleOrdering.cameraFallback());
  assert.equal(camera.hidden, true);
  assert.equal(camera.preparing.phase, "preparing");
  assert.equal(camera.complete.status.phase, "active");
  delete camera.complete.image; results.camera = camera;
  const unsupported = await page.evaluate(() => window.iconRectangleOrdering.unsupported());
  assert.equal(unsupported.status.phase, "fallback");
  assert.ok(unsupported.status.issues.some(issue => issue.includes("unsupported-property:billboard.distanceDisplayCondition")));
  assert.equal(unsupported.probes[0].candidates[0], "icon");
  const unsupportedCenter = await page.evaluate(() => window.iconRectangleOrdering.point());
  await page.mouse.click(unsupportedCenter.x - 32, unsupportedCenter.y);
  assert.equal(await page.evaluate(() => window.iconRectangleOrdering.selected()), "icon");
  delete unsupported.image; results.unsupported = unsupported;
  results.cleanup = await page.evaluate(() => window.iconRectangleOrdering.cleanup());
  assert.equal(results.cleanup.canvases, 0);
  assert.deepEqual(results.errors, []);
  results.pass = true;
} catch (error) {
  results.pass = false; results.failure = String(error.stack); process.exitCode = 1;
  await page.screenshot({ path: path.join(evidence, "production-failure.png") });
} finally {
  await Promise.allSettled(sourceReads);
  results.loadedSources = loadedSources;
  await writeFile(path.join(evidence, "public-results.json"), JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify(results, null, 2));
  await browser.close();
}
