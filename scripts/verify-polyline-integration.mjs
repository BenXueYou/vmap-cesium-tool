import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import { screenshotPixels } from "./ordering-png.mjs";

const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7896"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const evidence = new URL("../playground/ordering/polyline-integration/evidence/", import.meta.url);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const results = { started: new Date().toISOString(), environment: { browser: browser.version(), width: 640, height: 480, dpr: 1 }, checks: [], sources: [], errors: [] };
const reads = [];
page.on("pageerror", error => results.errors.push(String(error)));
page.on("response", response => {
  const { pathname } = new URL(response.url());
  if (pathname.endsWith(".ts") && pathname.startsWith("/src/")) reads.push(response.body().then(bytes => {
    results.sources.push({ path: decodeURI(pathname), sha256: createHash("sha256").update(bytes).digest("hex") });
  }));
});
const call = (method, ...args) => page.evaluate(({ method, args }) => window.polylineIntegration[method](...args), { method, args });
const yellow = [255, 255, 0], blue = [0, 0, 255], red = [255, 0, 0], green = [0, 255, 0], white = [255, 255, 255];
const matches = (pixel, color) => color.every((value, i) => Math.abs(pixel[i] - value) <= 5);
async function screen(name) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const bytes = await page.screenshot();
  await writeFile(new URL(name + ".tmp.png", evidence), bytes);
  await rename(new URL(name + ".tmp.png", evidence), new URL(name + ".png", evidence));
  return screenshotPixels(bytes);
}
function find(pixels, color, bounds = [180, 90, 460, 280]) {
  for (let y = bounds[1]; y <= bounds[3]; y++) for (let x = bounds[0]; x <= bounds[2]; x++) if (matches(pixels.pixel(x, y), color)) return [x, y];
  assert.fail("Missing " + color + " within " + bounds);
}
async function click(location, first) {
  const pick = await call("pick", ...location); assert.equal(pick.roots[0], first);
  assert.equal(new Set(pick.roots).size, pick.roots.length);
  await page.mouse.click(...location);
  const report = await call("report"); assert.deepEqual(report.clicks.at(-1), pick.roots);
  if (first === "line") assert.equal(report.callbacks.at(-1), "line");
  return pick;
}
try {
  await page.goto(baseUrl + "/playground/ordering/polyline-integration/index.html");
  await page.waitForFunction(() => window.polylineIntegration, null, { timeout: 45000 });
  for (const clamp of [false, true]) for (const reverse of [false, true]) for (const layer of [-1, 0, 3]) {
    const same = layer === 0, name = `mixed-${layer}-${reverse}-${clamp}`;
    const state = await call("setup", layer, same, reverse, clamp);
    assert.equal(state.preparing.phase, "preparing"); assert.equal(state.status.phase, "active");
    assert.ok(state.heights.every(height => Math.abs(height - 123) < 0.01));
    const pixels = await screen(name);
    assert.ok(matches(pixels.pixel(320, 240), layer < 0 ? blue : yellow), name + ": " + pixels.pixel(320, 240));
    assert.ok(matches(pixels.pixel(240, 240), layer < 0 ? red : yellow), name);
    const picked = await click([320, 240], layer < 0 ? "icon" : same ? "rectangle" : "line");
    assert.ok(picked.roots.includes("line"));
    results.checks.push({ name, state, picked });
  }
  await call("setup", 0, true);
  const before = await screen("priority-before");
  await call("priority", -100);
  const after = await screen("priority-after"); assert.deepEqual(after.pixel(320, 240), before.pixel(320, 240));
  await click([320, 240], "rectangle");
  await call("priority", 100); await click([320, 240], "line");
  results.checks.push({ name: "pickPriority-does-not-change-pixels" });
  const legacy = await call("setup", -5, false, false, false, true);
  assert.ok(matches((await screen("legacy")).pixel(320, 240), yellow)); await click([320, 240], "line");
  results.checks.push({ name: "negative-above-legacy", legacy });
  await call("setup", 3, false, false, false, false, false);
  await click([320, 240], "icon"); results.checks.push({ name: "display-only-passes-through" });
  await call("setup");
  for (const material of ["dash", "outline", "glow", "0.5", "0", "1"]) {
    const state = await call("material", material), pixels = await screen("material-" + material);
    if (["dash", "outline"].includes(material)) find(pixels, green);
    if (material === "glow") { find(pixels, white); await click([320, 240], "line"); }
    if (material === "outline") find(pixels, white);
    if (material === "0") { assert.ok(matches(pixels.pixel(320, 240), blue)); await click([320, 240], "icon"); }
    if (material === "0.5") {
      const p = pixels.pixel(320, 240); assert.ok(Math.abs(p[0] - 128) < 5 && Math.abs(p[1] - 128) < 5 && Math.abs(p[2] - 127) < 5, String(p));
      await click([320, 240], "line");
    }
    results.checks.push({ name: "material-" + material, state });
  }
  const moved = await call("move"), movedPixels = await screen("moved");
  assert.ok(moved.heights.every(height => Math.abs(height - 456) < 0.01));
  assert.ok(matches(movedPixels.pixel(320, 240), blue)); await click([320, 240], "icon");
  const movedPoint = find(movedPixels, yellow); await click(movedPoint, "line");
  const narrow = await call("update", { width: 4, color: "lime" });
  const narrowPixels = await screen("narrow"); find(narrowPixels, green);
  assert.equal(narrow.width, 4);
  await call("visible", false); const hidden = await screen("hidden"); assert.ok(!matches(hidden.pixel(...movedPoint), green));
  assert.ok(!(await call("pick", ...movedPoint)).roots.includes("line"));
  await call("visible", true); find(await screen("visible"), green);
  results.checks.push({ name: "geometry-style-visibility", moved, narrow, movedPoint });
  await call("setup");
  await call("order", -2); assert.ok(matches((await screen("order-below")).pixel(320, 240), blue)); await click([320, 240], "icon");
  await call("order", 4); assert.ok(matches((await screen("order-above")).pixel(320, 240), yellow)); await click([320, 240], "line");
  const epsilon = await call("update", { positions: [[119.9987, 30, 123], [120.0013, 30, 456]], clampToGround: true, groundHeightEpsilon: 7 });
  assert.ok(epsilon.heights.every(height => Math.abs(height - 7) < 0.01));
  assert.ok(matches((await screen("ground-epsilon")).pixel(320, 240), yellow)); await click([320, 240], "line");
  const epsilonMove = await call("move"); assert.ok(epsilonMove.heights.every(height => Math.abs(height - 7) < 0.01));
  assert.ok(matches((await screen("ground-epsilon-moved")).pixel(320, 240), blue));
  results.checks.push({ name: "order-and-existing-ground-epsilon", epsilon, epsilonMove });
  for (const inPlace of [false, true]) {
    await call("setup");
    const failed = await call("failedUpdate", inPlace);
    assert.equal(failed.width, 20); assert.equal(failed.clamp, false);
    assert.ok(failed.heights.every(height => Math.abs(height - 123) < 0.01));
    assert.ok(matches((await screen("failed-update-" + inPlace)).pixel(320, 240), yellow));
    await click([320, 240], "line"); results.checks.push({ name: "failed-update-" + inPlace, failed });
  }
  await call("setup"); const failedOrder = await call("failedOrder");
  assert.equal(failedOrder.status.objects.find(object => object.id === "line").effective.layerOrder, 3);
  assert.ok(matches((await screen("failed-order")).pixel(320, 240), yellow)); await click([320, 240], "line");
  results.checks.push({ name: "failed-order", failedOrder });
  await call("setup"); const nested = await call("nestedMaterialFailure"); assert.equal(nested.sameProperty, true);
  assert.ok(matches((await screen("nested-material-rollback")).pixel(320, 240), yellow));
  await click([320, 240], "line"); results.checks.push({ name: "nested-material-rollback", nested });
  await call("setup"); const unsupported = await call("unsupportedUpdate"); assert.equal(unsupported.width, 20);
  assert.ok(unsupported.status.objects.find(object => object.id === "line").reasons.includes("unsupported-material:polyline.material"));
  assert.ok(matches((await screen("unsupported-material-rollback")).pixel(320, 240), yellow));
  await click([320, 240], "line"); results.checks.push({ name: "unsupported-material-rollback", unsupported });
  await call("setup", 3, false, false, false, false, true, true);
  await click([320, 240], "line"); await call("settled");
  assert.ok(matches((await screen("selected")).pixel(320, 240), [242, 0, 255]));
  const selectedFailure = await call("failedUpdate");
  assert.ok(matches((await screen("selected-failed")).pixel(320, 240), [242, 0, 255]));
  await click([320, 240], "line"); await call("settled");
  assert.ok(matches((await screen("selection-cleared")).pixel(320, 240), yellow));
  results.checks.push({ name: "selection-failure-cleared", selectedFailure });
  for (const kind of ["dash", "outline", "glow"]) {
    await call("setup"); await call("material", kind); const ordered = await screen("ordered-reference-" + kind);
    await call("materialReference", kind); const native = await screen("native-reference-" + kind);
    for (let y = 227; y <= 252; y++) {
      const actual = ordered.pixel(160, y), expected = native.pixel(160, y);
      assert.ok(actual.every((value, index) => Math.abs(value - expected[index]) <= 5), kind + " at " + y + ": " + actual + " != " + expected);
    }
    results.checks.push({ name: "native-material-parity-" + kind });
  }
  for (const external of [false, true]) {
    await call("setup", 3, false, false, true);
    const removed = await call("remove", external);
    assert.ok(matches((await screen("removed-" + external)).pixel(320, 240), blue));
    assert.ok(!(await call("pick")).roots.includes("line"));
    if (external) assert.deepEqual(removed.status.objects.find(object => object.id === "line").reasons, ["source-removed"]);
    else assert.ok(!removed.ids.includes("line"));
    results.checks.push({ name: "removed-" + external, removed });
  }
  await call("setup"); const rapid = await call("rapid"), rapidPixels = await screen("rapid");
  assert.equal(rapid.width, 12); assert.ok(rapid.heights.every(height => Math.abs(height - 789) < 0.01));
  const latest = find(rapidPixels, white, [180, 330, 460, 380]); await click(latest, "line");
  assert.ok(!(await call("pick", 320, 128)).roots.includes("line"));
  assert.ok(matches(rapidPixels.pixel(320, 240), blue));
  results.checks.push({ name: "rapid-latest-geometry", rapid, latest });
  await call("setup"); const dynamic = await call("dynamic"), dynamicPixels = await screen("dynamic");
  const timed = find(dynamicPixels, white); await click(timed, "line");
  assert.ok(matches(dynamicPixels.pixel(320, 240), blue));
  assert.ok(!(await call("pick", 320, 240)).roots.includes("line"));
  results.checks.push({ name: "dynamic-time-snapshot", dynamic, timed });
  await call("setup"); const pendingRemoval = await call("removeDuringPreparation");
  assert.equal(pendingRemoval.preparing.phase, "preparing");
  assert.ok(matches((await screen("removed-during-preparation")).pixel(320, 240), blue));
  assert.ok(!(await call("pick", 320, 128)).roots.includes("line"));
  results.checks.push({ name: "removed-during-preparation", pendingRemoval });
  await call("setup"); const modes = await call("modeCycle");
  for (const state of [modes.native, modes.suspended, modes.scene3d]) {
    const object = state.objects.find(value => value.id === "line");
    assert.equal(state.phase, "fallback"); assert.equal(object.phase, "fallback"); assert.equal(object.effective, undefined);
  }
  const cameraObject = modes.cameraPreparing.objects.find(value => value.id === "line");
  assert.equal(cameraObject.phase, "preparing"); assert.equal(cameraObject.effective, undefined);
  assert.equal(modes.restored.phase, "active");
  assert.ok(matches((await screen("mode-restored")).pixel(320, 240), yellow)); await click([320, 240], "line");
  results.checks.push({ name: "public-mode-and-camera-state", modes });
  const regression = await call("regression"), regressionPixels = await screen("marker-svg-label");
  for (const color of [[0, 255, 255], [255, 0, 255], yellow]) find(regressionPixels, color, [130, 195, 520, 270]);
  results.checks.push({ name: "marker-svg-label", regression });
  results.remainingCanvases = (await call("destroy")).canvases; assert.equal(results.remainingCanvases, 0);
  assert.deepEqual(results.errors, []); await Promise.all(reads); results.pass = true;
} catch (error) { results.pass = false; results.failure = String(error.stack ?? error); throw error; }
finally {
  results.finished = new Date().toISOString();
  try {
    await writeFile(new URL("results.tmp.json", evidence), JSON.stringify(results, null, 2));
    await rename(new URL("results.tmp.json", evidence), new URL("results.json", evidence));
  } finally { await browser.close(); }
}
