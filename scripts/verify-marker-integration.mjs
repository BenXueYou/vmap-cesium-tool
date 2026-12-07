import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { screenshotPixels } from "./ordering-png.mjs";
const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7895"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const evidence = path.resolve("playground/ordering/marker-integration/evidence");
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const results = { started: new Date().toISOString(), errors: [], checks: [], sources: [] }, reads = [];
page.on("pageerror", error => results.errors.push(String(error)));
page.on("response", response => {
  const url = new URL(response.url());
  if (url.pathname.endsWith(".ts") && (url.pathname.startsWith("/src/") || url.pathname.includes("marker-integration"))) {
    reads.push(response.body().then(bytes => results.sources.push({ path: decodeURI(url.pathname), sha256: createHash("sha256").update(bytes).digest("hex") })));
  }
});
const call = (method, ...args) => page.evaluate(({ method, args }) => window.markerOrdering[method](...args), { method, args });
async function screen(name, center, expected) {
  const bytes = await page.screenshot();
  await writeFile(path.join(evidence, `${name}.tmp.png`), bytes);
  await rename(path.join(evidence, `${name}.tmp.png`), path.join(evidence, `${name}.png`));
  const pixels = screenshotPixels(bytes), actual = pixels.pixel(center.x, center.y);
  if (expected) expected.forEach((value, i) => assert.ok(Math.abs(value - actual[i]) <= 4, `${name}: ${actual} expected ${expected}`));
  return { center: actual, ring: pixels.pixel(center.x + 35, center.y), outside: pixels.pixel(center.x + 43, center.y) };
}
try {
  await page.goto(`${baseUrl}/playground/ordering/marker-integration/index.html`);
  await page.waitForFunction(() => window.markerOrdering?.ready, null, { timeout: 45000 });
  results.environment = await page.evaluate(() => ({ userAgent: navigator.userAgent, dpr: devicePixelRatio, width: innerWidth, height: innerHeight }));
  for (const reverse of [false, true]) for (const [layer, same, expected, first] of [
    [2, false, [255, 255, 0], "marker"], [-1, false, [0, 0, 255], "icon"], [0, true, [255, 255, 0], "rectangle"],
  ]) {
    const name = `mixed-${layer}-${same}-${reverse}`, result = await call("setup", layer, reverse, same);
    assert.equal(result.status.phase, "active");
    assert.equal(result.preparing.phase, "preparing");
    const pixels = await screen(name, result.center, expected);
    if (layer === 2) assert.deepEqual(pixels.ring.slice(0, 3), [0, 255, 255]);
    assert.equal(result.candidates[0], first);
    assert.equal(new Set(result.candidates).size, result.candidates.length);
    await page.mouse.click(result.center.x, result.center.y);
    const clicked = await call("report"); assert.equal(clicked.selected, first);
    assert.deepEqual(clicked.clicks.at(-1), result.candidates);
    if (first === "marker") assert.equal(clicked.callbacks.at(-1), "marker");
    results.checks.push({ name, ...result, pixels, clicked });
  }
  for (const reverse of [false, true]) {
    const border = await call("border", reverse);
    const pixels = await screen(`shared-border-${reverse}`, border.center);
    // A one-pixel outline has .75 coverage on the projected boundary;
    // green over yellow produces (64,255,0), independent of creation order.
    [64, 255, 0].forEach((value, i) => assert.ok(Math.abs(pixels.center[i] - value) <= 4, `shared border ${pixels.center}`));
    results.checks.push({ name: `shared-border-${reverse}`, ...border, pixels });
  }
  const alpha = await call("setup", 2, false, false, 0.5);
  results.alpha = { ...alpha, pixels: await screen("alpha-half", alpha.center, [128, 128, 128]) };
  // Outside Marker but inside Icon: no duplicate native point may leak through.
  assert.deepEqual(results.alpha.pixels.outside.slice(0, 3), [0, 0, 255]);
  const priority = await call("priority");
  assert.deepEqual(priority.before.candidates, ["rectangle", "icon", "marker"]);
  assert.deepEqual(priority.after.candidates, ["marker", "rectangle", "icon"]);
  results.priority = { ...priority, pixels: await screen("same-priority", priority.after.center, [255, 255, 0]) };
  const disabled = await call("eligible", false); assert.ok(!disabled.candidates.includes("marker"));
  await call("eligible", true); const transparent = await call("transparent");
  assert.ok(!transparent.candidates.includes("marker")); results.transparent = transparent;
  for (const reverse of [false, true]) {
    const legacy = await call("legacy", reverse); assert.deepEqual(legacy.candidates, ["marker", "legacy"]);
    results.checks.push({ name: `legacy-${reverse}`, ...legacy, pixels: await screen(`legacy-${reverse}`, legacy.center, [255, 255, 0]) });
  }
  const update = await call("update");
  assert.ok(update.preserved.root && update.preserved.graphics && update.preserved.position);
  assert.ok(Math.abs(update.preserved.height - 123) < 0.001); assert.equal(update.preserved.changes, 0);
  assert.ok(!update.moved.candidates.includes("marker")); assert.ok(!update.hidden.candidates.includes("marker"));
  assert.ok(!update.removed.status.objects.some(value => value.id === "marker")); results.update = update;
  results.removedPixels = await screen("instance-removed", update.destination, [32, 48, 64]);
  await call("setup"); const styled = await call("style");
  results.styled = { ...styled, pixels: await screen("style-magenta", styled.center, [255, 0, 255]) };
  const moved = await call("move");
  results.moved = { ...moved, pixels: await screen("position-moved", moved.destination, [255, 0, 255]) };
  assert.deepEqual(await call("pickAt", moved.destination), ["marker"]);
  await page.mouse.click(moved.destination.x, moved.destination.y); assert.equal((await call("report")).selected, "marker");
  const hidden = await call("visible", false);
  assert.deepEqual(await call("pickAt", moved.destination), []);
  results.hidden = { ...hidden, pixels: await screen("hidden", moved.destination, [32, 48, 64]) };
  await call("visible", true);
  const dynamic = await call("dynamic"); assert.equal(dynamic.sameProperty, true);
  results.dynamic = { ...dynamic, pixels: await screen("dynamic-magenta", dynamic.after.center, [255, 0, 255]) };
  const movedOrder = await call("order", -2); assert.equal(movedOrder.candidates[0], "icon");
  results.movedOrder = { ...movedOrder, pixels: await screen("order-below", movedOrder.center, [0, 0, 255]) };
  const failure = await call("failure");
  assert.equal(failure.after.status.phase, "fallback");
  assert.deepEqual(failure.before.candidates, failure.after.candidates);
  assert.equal(failure.after.status.objects.find(value => value.id === "marker").configured.layerOrder, 2);
  results.failure = { ...failure, pixels: await screen("failed-order", failure.after.center, [255, 255, 0]) };
  const styleFailure = await call("styleFailure");
  assert.ok(Object.values(styleFailure.restored).every(Boolean)); assert.deepEqual(styleFailure.before.candidates, styleFailure.after.candidates);
  results.styleFailure = { ...styleFailure, pixels: await screen("failed-style", styleFailure.after.center, [255, 255, 0]) };
  results.retried = await call("order", 3); assert.equal(results.retried.status.phase, "active");
  const constantFailure = await call("constantFailure"); assert.ok(Object.values(constantFailure.restored).every(Boolean));
  assert.deepEqual(constantFailure.before.candidates, constantFailure.after.candidates);
  results.constantFailure = { ...constantFailure, pixels: await screen("failed-constant", constantFailure.after.center, [255, 255, 0]) };
  results.inertialFailure = await call("constantFailure", true);
  assert.ok(Object.values(results.inertialFailure.restored).every(Boolean));
  const selectedFailure = await call("styleFailure", true);
  assert.ok(Object.values(selectedFailure.restored).every(Boolean)); assert.equal(selectedFailure.clearedStyle.pixelSize, 64);
  assert.deepEqual(selectedFailure.clearedStyle.color, { red: 1, green: 1, blue: 0, alpha: 1 });
  results.selectedFailure = { ...selectedFailure, pixels: await screen("failed-selected-cleared", selectedFailure.cleared.center, [255, 255, 0]) };
  const highlight = await call("highlight", true);
  // Existing selection uses alpha .95, composited over the blue Icon.
  results.highlight = { ...highlight, pixels: await screen("highlight", highlight.center, [242, 0, 255]) };
  const restored = await call("highlight", false);
  results.restored = { ...restored, pixels: await screen("highlight-restored", restored.center, [255, 255, 0]) };
  const distances = await call("distances"); assert.equal(distances.status.phase, "active");
  results.distances = { ...distances, pixels: await screen("distance-scaled", distances.center, [255, 255, 0]) };
  assert.deepEqual(results.distances.pixels.ring.slice(0, 3), [0, 0, 255]);
  const extra = await call("extra"); assert.equal(extra.status.phase, "fallback");
  assert.ok(extra.status.objects.find(value => value.id === "marker").reasons.includes("extra-graphics")); results.extra = extra;
  results.cleanup = await call("cleanup"); assert.equal(results.cleanup.canvases, 0);
  assert.deepEqual(results.errors, []); await Promise.all(reads); results.pass = true;
} catch (error) { results.pass = false; results.failureError = String(error.stack ?? error); throw error; }
finally {
  results.finished = new Date().toISOString();
  await writeFile(path.join(evidence, "results.tmp.json"), JSON.stringify(results, null, 2));
  await rename(path.join(evidence, "results.tmp.json"), path.join(evidence, "results.json"));
  await browser.close();
}
