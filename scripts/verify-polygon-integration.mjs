import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import { screenshotPixels } from "./ordering-png.mjs";

const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7896"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const evidence = new URL("../playground/ordering/polygon-integration/evidence/", import.meta.url);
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
const call = (method, ...args) => page.evaluate(({ method, args }) => window.polygonIntegration[method](...args), { method, args });
const yellow = [255, 255, 0], cyan = [0, 255, 255], red = [255, 0, 0], blue = [0, 0, 255], green = [0, 255, 0];
const matches = (pixel, color) => color.every((value, i) => Math.abs(pixel[i] - value) <= 5);
async function screen(name) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const bytes = await page.screenshot();
  await writeFile(new URL(name + ".tmp.png", evidence), bytes);
  await rename(new URL(name + ".tmp.png", evidence), new URL(name + ".png", evidence));
  return screenshotPixels(bytes);
}
async function colorAt(pixels, lng, lat, color) {
  const point = await call("screen", lng, lat);
  assert.ok(matches(pixels.pixel(...point), color), `${point}: ${pixels.pixel(...point)} expected ${color}`);
  return point;
}
async function click(point, first) {
  const picked = await call("pick", ...point);
  assert.equal(picked.roots[0], first); assert.equal(new Set(picked.roots).size, picked.roots.length);
  await page.mouse.click(...point);
  assert.deepEqual((await call("report")).clicks.at(-1), picked.roots);
  return picked;
}
try {
  await page.goto(baseUrl + "/playground/ordering/polygon-integration/index.html");
  await page.waitForFunction(() => window.polygonIntegration, null, { timeout: 45000 });
  for (const clamp of [false, true]) for (const reverse of [false, true]) {
    const name = `shared-${clamp}-${reverse}`, state = await call("pair", reverse, clamp);
    assert.equal(state.preparing.phase, "preparing"); assert.equal(state.status.phase, "active");
    const pixels = await screen(name);
    // A's right edge crosses B's fill; B's top edge crosses A's fill.
    const edgeA = await colorAt(pixels, 120.0003, 30, yellow);
    const edgeB = await colorAt(pixels, 120, 30.0002, cyan);
    await colorAt(pixels, 119.9998, 30, green);
    const picks = [await click(edgeA, "polygon"), await click(edgeB, "polygon")];
    results.checks.push({ name, state, edgeA, edgeB, picks });
  }
  for (const clamp of [false, true]) for (const reverse of [false, true]) for (const layer of [-1, 0, 3]) {
    const name = `mixed-${clamp}-${reverse}-${layer}`, state = await call("setup", layer, reverse, clamp);
    assert.equal(state.status.phase, "active"); const pixels = await screen(name);
    const center = await colorAt(pixels, 120, 30, layer > 1 ? red : blue);
    await colorAt(pixels, 120.0003, 30, layer > 1 ? yellow : blue);
    const picked = await click(center, layer > 1 ? "polygon" : "icon");
    results.checks.push({ name, state, picked });
  }
  await call("setup");
  const before = await screen("before-failure");
  for (const kind of ["member", "update", "in-place", "order", "hierarchy", "border-graphics"]) {
    await call("setup"); const failed = await call("failedUpdate", kind);
    const pixels = await screen("failed-" + kind);
    assert.equal(failed.members.length, 2); assert.equal(failed.outline, true); assert.equal(failed.width, 10);
    assert.equal(failed.members[1].width, 10);
    assert.ok(Math.abs(failed.positions[0][0] - 119.9988) < 1e-8);
    assert.deepEqual(pixels.pixel(320, 240), before.pixel(320, 240));
    await colorAt(pixels, 120.0003, 30, yellow); await click([320, 240], "polygon");
    assert.equal(failed.status.objects.find(object => object.id === "polygon").effective.layerOrder, 3);
    results.checks.push({ name: "rollback-" + kind, failed });
  }
  for (const clamp of [false, true]) {
    const state = await call("pair", false, clamp, 1), pixels = await screen("thin-" + clamp);
    // Native one-pixel outlines have fractional coverage. A over B's green
    // fill must retain yellow's red; B over A must retain cyan's blue.
    const edgeA = await call("screen", 120.0003, 30), edgeB = await call("screen", 120, 30.0002);
    const a = pixels.pixel(...edgeA), b = pixels.pixel(...edgeB);
    assert.ok(a[0] > 100 && a[1] > 250 && a[2] < 5, String(a));
    assert.ok(b[1] > 100 && b[2] > 100 && b[0] < 150, String(b));
    await click(edgeA, "polygon"); await click(edgeB, "polygon");
    results.checks.push({ name: "native-thin-outline-" + clamp, state, edgeA, edgeB, a, b });
  }
  await call("setup"); const unsupported = await call("unsupported");
  assert.ok(unsupported.status.objects.find(object => object.id === "polygon").reasons.includes("unsupported-material:polygon.material"));
  await colorAt(await screen("unsupported-rollback"), 120, 30, red); await click([320, 240], "polygon");
  results.checks.push({ name: "unsupported-material-rollback", unsupported });
  await call("setup"); const holes = await call("holes"), holePixels = await screen("holes");
  assert.equal(holes.holes, 1);
  const hole = await colorAt(holePixels, 119.9996, 30, green); await click(hole, "rectangle");
  const filled = await colorAt(holePixels, 119.9991, 30, red); await click(filled, "polygon");
  results.checks.push({ name: "holes-retained", holes, hole, filled });
  await call("setup"); const height = await call("height");
  assert.equal(height.height, 15); assert.equal(height.extrudedHeight, 30); assert.equal(height.heightReference, 0);
  const heightPixels = await screen("height-extrusion"); await click([320, 240], "polygon");
  const heightPoint = await call("screen", 119.9991, 30);
  await call("mode", "native"); const heightNative = await screen("height-extrusion-native");
  assert.deepEqual(heightPixels.pixel(...heightPoint), heightNative.pixel(...heightPoint));
  await call("mode", "strict-2d");
  results.checks.push({ name: "native-height-extrusion-preserved", height, heightPoint, pixel: heightPixels.pixel(...heightPoint) });
  await call("setup");
  const off = await call("update", { outline: false }); assert.equal(off.members.length, 1);
  await screen("outline-off");
  const on = await call("update", { outline: true }); assert.equal(on.members.length, 2);
  await colorAt(await screen("outline-on"), 120.0003, 30, yellow);
  const thin = await call("update", { outlineWidth: 1 }); assert.equal(thin.members.length, 1);
  const thick = await call("update", { outlineWidth: 14 }); assert.equal(thick.members.length, 2);
  await colorAt(await screen("outline-replaced"), 120.0003, 30, yellow);
  results.checks.push({ name: "outline-membership", off, on, thin, thick });
  await call("setup"); await call("sameLayer"); const priorityBefore = await screen("priority-before");
  await call("priority", 9999); const priorityAfter = await screen("priority-after");
  assert.deepEqual(priorityBefore.pixel(320, 240), priorityAfter.pixel(320, 240)); await click([320, 240], "polygon");
  await call("priority", -9999); await click([320, 240], "rectangle");
  results.checks.push({ name: "pickPriority-only-changes-interaction" });
  await call("setup", -5, false, true, true); await colorAt(await screen("legacy"), 120, 30, red); await click([320, 240], "polygon");
  results.checks.push({ name: "negative-above-legacy" });
  await call("setup");
  for (const alpha of [0.5, 0, 1]) {
    const state = await call("update", { material: `rgba(255,0,0,${alpha})` }), pixels = await screen("alpha-" + alpha);
    if (alpha === 0.5) {
      const pixel = pixels.pixel(320, 240); assert.ok(Math.abs(pixel[0] - 128) < 5 && Math.abs(pixel[2] - 127) < 5, String(pixel));
    } else await colorAt(pixels, 120, 30, alpha ? red : blue);
    await click([320, 240], alpha ? "polygon" : "icon");
    results.checks.push({ name: "alpha-" + alpha, state });
  }
  await call("setup"); await call("move");
  const movedPixels = await screen("moved"); await colorAt(movedPixels, 120, 30, blue);
  const moved = await colorAt(movedPixels, 120, 30.0012, red); await click(moved, "polygon");
  await click([320, 240], "icon");
  await call("visible", false); const hidden = await screen("hidden"); assert.ok(!matches(hidden.pixel(...moved), red));
  assert.ok(!(await call("pick", ...moved)).roots.includes("polygon"));
  await call("visible", true); await colorAt(await screen("visible"), 120, 30.0012, red);
  results.checks.push({ name: "geometry-and-visibility", moved });
  await call("setup"); const rapid = await call("rapid");
  const rapidPoint = await colorAt(await screen("rapid"), 120, 29.9993, [255,255,255]); await click(rapidPoint, "polygon");
  results.checks.push({ name: "rapid-latest-only", rapid });
  await call("setup"); const dynamic = await call("dynamic"), dynamicPixels = await screen("dynamic");
  const dynamicPoint = await colorAt(dynamicPixels, 120, 30.0012, [255,255,255]); await click(dynamicPoint, "polygon");
  await colorAt(dynamicPixels, 120, 30, blue); assert.ok(!(await call("pick", 320, 240)).roots.includes("polygon"));
  results.checks.push({ name: "dynamic-hierarchy-and-material", dynamic });
  await call("setup", 3, false, true, false, true); await call("selected", true); await screen("selected");
  const selectedFailure = await call("failedUpdate", "update"); await screen("selected-failed");
  assert.equal(selectedFailure.selected, "polygon"); await call("selected", false);
  await colorAt(await screen("selection-cleared"), 120, 30, red);
  results.checks.push({ name: "selection-rollback-restores-base-style", selectedFailure });
  await call("setup", 3, false, true, false, true); await call("selected", true);
  await call("update", { outlineWidth: 1 });
  const selectedReplacement = await call("update", { outlineWidth: 10 });
  const selectedReplacementPixels = await screen("selected-member-replacement");
  const selectedEdge = await call("screen", 120.0003, 30);
  const selectedColor = selectedReplacementPixels.pixel(...selectedEdge);
  assert.ok(selectedColor[0] > 240 && selectedColor[1] < 20 && selectedColor[2] > 240, String(selectedColor));
  assert.equal(selectedReplacement.members[1].width, 11);
  await call("update", { outline: false }); await call("update", { outline: true });
  const selectedReenabled = await screen("selected-member-reenabled"), reenabledColor = selectedReenabled.pixel(...selectedEdge);
  assert.ok(reenabledColor[0] > 240 && reenabledColor[1] < 20 && reenabledColor[2] > 240, String(reenabledColor));
  const failedReplacement = await call("failedUpdate", "member");
  assert.equal(failedReplacement.members.length, 2); assert.equal(failedReplacement.members[1].width, 11);
  await call("selected", false);
  await colorAt(await screen("selected-member-deselected"), 120.0003, 30, yellow);
  results.checks.push({ name: "selected-member-replacement-and-rollback", selectedReplacement, failedReplacement });
  await call("setup"); const modes = await call("nativeMode");
  const native = modes.native.objects.find(object => object.id === "polygon");
  assert.equal(native.phase, "fallback"); assert.equal(native.effective, undefined); assert.equal(modes.restored.phase, "active");
  results.checks.push({ name: "public-mode-state", modes });
  for (const direct of [false, true]) {
    await call("setup"); const removed = await call("remove", direct);
    await colorAt(await screen("removed-" + direct), 120, 30, blue);
    assert.ok(!(await call("pick", 320, 240)).roots.includes("polygon"));
    assert.ok(!removed.ids.includes("polygon")); results.checks.push({ name: "remove-" + direct, removed });
  }
  await call("setup"); const pending = await call("removePending");
  assert.equal(pending.preparing.phase, "preparing"); await colorAt(await screen("removed-pending"), 120, 30, blue);
  results.checks.push({ name: "remove-pending", pending });
  await call("setup"); const external = await call("sourceRemoved");
  assert.ok(external.status.objects.find(object => object.id === "polygon").reasons.includes("source-removed"));
  assert.ok(!(await call("pick", 320, 240)).roots.includes("polygon")); await screen("external-source-removal");
  results.checks.push({ name: "external-source-removal", external });
  const regression = await call("regression"), regressionPixels = await screen("supported-regression");
  for (const color of [cyan, [255,0,255], yellow, green]) {
    let found = false;
    for (let y = 100; y < 300 && !found; y++) for (let x = 100; x < 550 && !found; x++) found = matches(regressionPixels.pixel(x,y), color);
    assert.ok(found, "Missing regression color " + color);
  }
  results.checks.push({ name: "marker-svg-label-polyline-regression", regression });
  results.remainingCanvases = (await call("destroy")).canvases;
  assert.equal(results.remainingCanvases, 0); assert.deepEqual(results.errors, []);
  await Promise.all(reads); results.pass = true;
} catch (error) { results.pass = false; results.failure = String(error.stack ?? error); throw error; }
finally {
  results.finished = new Date().toISOString();
  try {
    await writeFile(new URL("results.tmp.json", evidence), JSON.stringify(results, null, 2));
    await rename(new URL("results.tmp.json", evidence), new URL("results.json", evidence));
  }
  finally { await browser.close(); }
}
