import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { screenshotPixels } from "./ordering-png.mjs";

const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7896"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const evidence = new URL("../playground/ordering/circle-integration/evidence/", import.meta.url);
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
const call = (method, ...args) => page.evaluate(({ method, args }) => window.circleIntegration[method](...args), { method, args });
const red = [255, 0, 0], yellow = [255, 255, 0], cyan = [0, 255, 255], blue = [0, 0, 255], green = [0, 255, 0], white = [255, 255, 255];
// Native non-ground geometry retains Cesium lighting (about 182 at this view).
const matches = (pixel, color) => color.every((value, i) => value ? pixel[i] >= 120 : pixel[i] <= 6);
async function screen(name) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const bytes = await page.screenshot(); await writeFile(new URL(name + ".png", evidence), bytes);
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
  const report = await call("report");
  assert.deepEqual(report.clicks.at(-1), picked.roots);
  if (first === "circle") assert.equal(report.callbacks.at(-1), "circle");
  return picked;
}
try {
  await page.goto(baseUrl + "/playground/ordering/circle-integration/index.html");
  await page.waitForFunction(() => window.circleIntegration, null, { timeout: 45000 });
  for (const width of [1, 10]) for (const clamp of [false, true]) for (const alpha of [0, 0.5, 1]) {
    const name = `native-style-${width}-${clamp}-${alpha}`, state = await call("solo", width, clamp, alpha);
    const ordered = await screen(name);
    const picked = await call("pick"); assert.equal(picked.roots.includes("circle"), alpha > 0);
    if (alpha > 0) await click([320, 240], "circle");
    await call("mode", "native"); const native = await screen(name + "-native");
    for (const point of [[320, 240], [427, 240]]) {
      const a = ordered.pixel(...point), b = native.pixel(...point);
      assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 3), `${name} ${point}: ordered ${a} native ${b}`);
    }
    await call("mode", "strict-2d"); results.checks.push({ name, state, picked });
  }
  for (const clamp of [false, true]) for (const reverse of [false, true]) {
    const name = `thin-shared-${clamp}-${reverse}`, state = await call("pair", reverse, clamp, 1), pixels = await screen(name);
    const a = await call("screen", 120.000726, 30), b = await call("screen", 119.999774, 30);
    const neighborhood = p => [-2, -1, 0, 1, 2].map(dx => pixels.pixel(p[0] + dx, p[1]));
    assert.ok(neighborhood(a).some(p => p[0] > 40 && p[1] > 100 && p[2] < 6), `${name} A ${JSON.stringify(neighborhood(a))}`);
    assert.ok(neighborhood(b).some(p => p[1] > 40 && p[2] > 40), `${name} B ${JSON.stringify(neighborhood(b))}`);
    await click(a, "circle"); await click(b, "circle"); results.checks.push({ name, state, a, b });
  }
  for (const clamp of [false, true]) for (const reverse of [false, true]) {
    const name = `shared-${clamp}-${reverse}`, state = await call("pair", reverse, clamp);
    assert.equal(state.preparing.phase, "preparing"); assert.equal(state.status.phase, "active");
    const pixels = await screen(name);
    const a = await colorAt(pixels, 120.00067, 30, yellow);
    const b = await colorAt(pixels, 119.99983, 30, cyan);
    const picks = [await click(a, "circle"), await click(b, "circle")];
    results.checks.push({ name, state, a, b, picks });
    await call("otherOrder", -1); const lower = await screen(name + "-lower-circle");
    await colorAt(lower, 119.99983, 30, red); await click(b, "circle");
    await call("otherOrder", 1); const higher = await screen(name + "-higher-circle");
    await colorAt(higher, 120.00067, 30, green); await click(a, "other");
    results.checks.push({ name: name + "-whole-circle-migration", state: await call("report") });
  }
  for (const clamp of [false, true]) for (const reverse of [false, true]) for (const layer of [-1, 0, 3]) {
    const name = `mixed-${clamp}-${reverse}-${layer}`, state = await call("setup", layer, reverse, clamp);
    const pixels = await screen(name);
    const center = await colorAt(pixels, 120, 30, layer > 1 ? red : blue);
    await colorAt(pixels, 120.00067, 30, layer >= 0 ? yellow : green);
    const picked = await click(center, layer > 1 ? "circle" : "icon");
    results.checks.push({ name, state, picked });
  }
  for (const kind of ["order", "member", "position", "in-place", "graphics", "update"]) {
    await call("setup"); const before = await screen("before-" + kind);
    const failed = await call("failed", kind), pixels = await screen("failed-" + kind);
    assert.equal(failed.identities, true); assert.equal(failed.radius, 70);
    assert.equal(failed.members.length, 2); assert.equal(failed.members[1].radius, 60);
    assert.deepEqual(pixels.pixel(320, 240), before.pixel(320, 240));
    await colorAt(pixels, 120.00067, 30, yellow); await click([320, 240], "circle");
    assert.equal(failed.status.objects.find(object => object.id === "circle").effective.layerOrder, 3);
    results.checks.push({ name: "rollback-" + kind, failed });
  }
  for (const highlighted of [false, true]) for (const kind of ["member", "geometry"]) {
    await call("setup", 3, false, true, false, highlighted, kind === "member" ? 1 : 10);
    if (highlighted) await call("selected", true);
    const before = await screen(`sync-before-${kind}-${highlighted}`), failed = await call("synchronousFailure", kind);
    const after = await screen(`sync-after-${kind}-${highlighted}`);
    assert.ok(failed.error); assert.equal(failed.identities, true); assert.equal(failed.radius, 70);
    assert.equal(failed.members.length, kind === "member" ? 1 : 2);
    assert.deepEqual(after.pixel(320, 240), before.pixel(320, 240));
    assert.deepEqual(after.pixel(427, 240), before.pixel(427, 240));
    await click([320, 240], "circle");
    if (highlighted) { await call("selected", false); await colorAt(await screen("sync-cleared-" + kind), 120, 30, red); }
    results.checks.push({ name: `sync-rollback-${kind}-${highlighted}`, failed });
  }
  await call("setup"); const unsupported = await call("unsupported");
  assert.ok(unsupported.status.objects.find(object => object.id === "circle").reasons.includes("unsupported-material:circle.material"));
  await colorAt(await screen("unsupported-rollback"), 120, 30, red); await click([320, 240], "circle");
  results.checks.push({ name: "unsupported-material-rollback", unsupported });
  await call("setup", 3, false, true, false, true, 1); await call("selected", true);
  for (const options of [{ outlineWidth: 10 }, { outline: false }, { outline: true }, { outlineWidth: 1 }, { outlineWidth: 12 }]) {
    const state = await call("update", options), pixels = await screen("selected-" + results.checks.length);
    await colorAt(pixels, 120, 30, [255, 0, 255]);
    results.checks.push({ name: "selection-members", options, state });
  }
  const selectedFailure = await call("failed", "member");
  await colorAt(await screen("selected-failed-member"), 120, 30, [255, 0, 255]);
  await call("selected", false); await colorAt(await screen("selection-restored"), 120, 30, red);
  results.checks.push({ name: "selection-rollback-and-clear", selectedFailure });
  for (const clamp of [false, true]) {
    await call("setup", 3, false, clamp);
    const updated = await call("update", { radius: 90, position: [120, 30.0012, 123], material: "white", outlineWidth: 12 });
    const pixels = await screen("moved-" + clamp);
    const moved = await colorAt(pixels, 120, 30.0012, white); await click(moved, "circle");
    assert.equal((await call("pick", 320, 240)).roots.includes("circle"), false);
    assert.equal(updated.members[1].radius, 78);
    assert.ok(Math.abs((updated.members[1].height ?? 0) - (clamp ? 0 : 123.1)) < 1e-5);
    results.checks.push({ name: "dynamic-geometry-" + clamp, updated, moved });
  }
  await call("setup"); await call("sameLayer"); const beforePriority = await screen("priority-before");
  const priority = await call("priority", 50), afterPriority = await screen("priority-after");
  assert.deepEqual(afterPriority.pixel(320, 240), beforePriority.pixel(320, 240));
  await click([320, 240], "circle"); results.checks.push({ name: "pickPriority-only-interaction", priority });
  await call("setup", -3, true, true, true); await colorAt(await screen("legacy"), 120, 30, red);
  await click([320, 240], "circle"); results.checks.push({ name: "negative-above-legacy", state: await call("report") });
  await call("setup"); const dynamic = await call("dynamic"), dynamicPixels = await screen("callback");
  const moved = await colorAt(dynamicPixels, 120, 30.0012, white); await click(moved, "circle");
  assert.equal((await call("pick", 320, 240)).roots.includes("circle"), false);
  await call("mode", "native"); const dynamicNative = await screen("callback-native");
  assert.deepEqual(dynamicPixels.pixel(...moved), dynamicNative.pixel(...moved)); await call("mode", "strict-2d");
  results.checks.push({ name: "dynamic-properties", dynamic });
  for (const direct of [false, true]) {
    await call("setup"); await call("visible", false);
    await colorAt(await screen("hidden-" + direct), 120, 30, blue); await click([320, 240], "icon");
    await call("visible", true); await colorAt(await screen("shown-" + direct), 120, 30, red);
    const removed = await call("remove", direct); assert.equal(removed.ids.includes("circle"), false);
    assert.equal(removed.center.roots.includes("circle"), false);
    await colorAt(await screen("removed-" + direct), 120, 30, blue);
    results.checks.push({ name: "visibility-removal-" + direct, removed });
  }
  await call("setup"); const pending = await call("removePending");
  assert.equal(pending.ids.includes("circle"), false); assert.equal(pending.center.roots.includes("circle"), false);
  results.checks.push({ name: "remove-pending", pending });
  await call("setup"); const removedSource = await call("sourceRemoved");
  assert.ok(removedSource.status.objects.find(object => object.id === "circle").reasons.includes("source-removed"));
  assert.equal(removedSource.center.roots.includes("circle"), false);
  results.checks.push({ name: "source-removal", removedSource });
  await call("setup"); const native = await call("mode", "native");
  assert.equal(native.status.objects.find(object => object.id === "circle").effective, undefined);
  await call("mode", "strict-2d"); results.checks.push({ name: "native-fallback-and-restore", native });
  results.cleanup = await call("destroy"); assert.equal(results.cleanup.canvases, 0);
  assert.deepEqual(results.errors, []); results.pass = true;
} catch (error) {
  results.failure = String(error); results.failureStack = error.stack;
  try { results.state = await call("report"); await screen("failure"); } catch {}
  process.exitCode = 1;
} finally {
  await Promise.allSettled(reads); results.finished = new Date().toISOString();
  await writeFile(new URL("results.json", evidence), JSON.stringify(results, null, 2));
  await browser.close(); console.log(JSON.stringify({ pass: results.pass, failure: results.failure, checks: results.checks.length, errors: results.errors, cleanup: results.cleanup }));
}
