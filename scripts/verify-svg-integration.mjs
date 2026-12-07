import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { screenshotPixels } from "./ordering-png.mjs";
const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7896"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const evidence = path.resolve("playground/ordering/svg-integration/evidence");
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const results = { started: new Date().toISOString(), errors: [], checks: [], sources: [] }, reads = [];
page.on("pageerror", error => results.errors.push(String(error)));
page.on("response", response => {
  const url = new URL(response.url());
  if (url.pathname.endsWith(".ts") && url.pathname.startsWith("/src/")) reads.push(response.body().then(bytes => results.sources.push({ path: decodeURI(url.pathname), sha256: createHash("sha256").update(bytes).digest("hex") })));
});
await page.route("**/delayed.svg?*", async route => { await new Promise(resolve => setTimeout(resolve, 500)); await route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="red"/></svg>' }); });
const call = (method, ...args) => page.evaluate(({ method, args }) => window.svgOrdering[method](...args), { method, args });
async function screen(name, location, expected) {
  const bytes = await page.screenshot();
  await writeFile(path.join(evidence, `${name}.tmp.png`), bytes);
  await rename(path.join(evidence, `${name}.tmp.png`), path.join(evidence, `${name}.png`));
  const actual = screenshotPixels(bytes).pixel(location.x, location.y);
  if (expected) expected.forEach((value, i) => assert.ok(Math.abs(value - actual[i]) <= 4, `${name}: ${actual} expected ${expected}`));
  return actual;
}
async function click(location, first, selected = true) {
  await page.mouse.click(location.x, location.y); const report = await call("report");
  if (selected) assert.equal(report.selected, first);
  assert.equal(report.clicks.at(-1)[0], first); return report;
}
try {
  await page.goto(`${baseUrl}/playground/ordering/svg-integration/index.html`);
  await page.waitForFunction(() => window.svgOrdering?.ready, null, { timeout: 45000 });
  results.environment = await page.evaluate(() => ({ userAgent: navigator.userAgent, dpr: devicePixelRatio, width: innerWidth, height: innerHeight }));
  for (const reverse of [false, true]) for (const [layer, same, expected, first] of [
    [3, false, [255, 255, 0], "svg"], [-1, false, [0, 255, 255], "marker"], [0, true, [255, 255, 0], "rectangle"],
  ]) {
    const name = `mixed-${layer}-${same}-${reverse}`, result = await call("setup", layer, reverse, same);
    assert.equal(result.status.phase, "active"); assert.equal(result.preparing.phase, "preparing");
    assert.equal(result.candidates[0], first); assert.ok(!result.hole.includes("svg"));
    assert.equal(new Set(result.candidates).size, result.candidates.length);
    const solid = await screen(name, result.solid, expected), hole = await screen(`${name}-hole`, result.center, [0, 255, 255]);
    const clicked = await click(result.solid, first); if (first === "svg") assert.equal(clicked.callbacks.at(-1), "svg");
    await click(result.center, same ? "rectangle" : "marker", false);
    results.checks.push({ name, ...result, solid, hole, clicked });
  }
  for (const reverse of [false, true]) {
    const result = await call("border", reverse);
    results.checks.push({ name: `border-${reverse}`, ...result, pixel: await screen(`border-${reverse}`, result.center, [0, 255, 64]) });
  }
  const priority = await call("priority"); assert.equal(priority.after.candidates[0], "svg");
  results.priority = { ...priority, pixel: await screen("priority", priority.after.solid, [255, 255, 0]) };
  const disabled = await call("eligible", false); assert.ok(!disabled.candidates.includes("svg")); await call("eligible", true);
  await call("setup"); const order = await call("order", -2); assert.equal(order.candidates[0], "marker");
  results.order = { ...order, pixel: await screen("order-below", order.solid, [0, 255, 255]) }; await click(order.solid, "marker");
  const orderFailure = await call("orderFailure"); assert.deepEqual(orderFailure.before.candidates, orderFailure.after.candidates);
  assert.equal(orderFailure.after.status.objects.find(value => value.id === "svg").configured.layerOrder, 3);
  results.orderFailure = { ...orderFailure, pixel: await screen("order-failed", orderFailure.after.solid, [255, 255, 0]) };
  for (const reverse of [false, true]) {
    const result = await call("legacy", reverse); assert.deepEqual(result.candidates, ["svg", "legacy"]); assert.deepEqual(result.hole, ["legacy"]);
    results.checks.push({ name: `legacy-${reverse}`, ...result, pixel: await screen(`legacy-${reverse}`, result.solid, [255, 255, 0]) });
    await click(result.solid, "svg"); await click(result.center, "legacy");
  }
  await call("setup"); const content = await call("setContent"); assert.equal(content.preparing.status.phase, "preparing");
  results.content = { ...content, pixel: await screen("set-svg", content.solid, [255, 0, 255]) };
  const rapid = await call("rapid"); results.rapid = { ...rapid, pixel: await screen("rapid", rapid.solid, [255, 0, 255]) };
  const dynamic = await call("dynamic"); assert.equal(dynamic.sameProperty, true);
  results.dynamic = { ...dynamic, pixel: await screen("dynamic", dynamic.solid, [255, 0, 0]) };
  const initial = await call("initialFailure"); assert.equal(initial.preparing.status.phase, "preparing");
  assert.ok(initial.status.objects[0].reasons.includes("prepare-failed")); results.initialFailure = initial;
  const selected = await call("selectedFailure"); assert.equal(selected.sameRoot, true);
  assert.equal(selected.cleared.scale, 1); assert.equal(selected.restored.scale, selected.before.scale);
  results.selected = { ...selected, pixel: await screen("failed-selection-cleared", selected.solid, [255, 255, 0]) };
  for (const draw of [false, true]) {
    const result = await call("failure", draw); assert.ok(Object.values(result.restored).every(Boolean));
    assert.deepEqual(result.before.candidates, result.after.candidates);
    results.checks.push({ name: `failure-${draw}`, ...result, pixel: await screen(`failure-${draw}`, result.after.solid, [255, 255, 0]) });
  }
  await call("setup"); const replaced = await call("replace"); assert.equal(replaced.preparing.status.phase, "preparing");
  results.replaced = { ...replaced, pixel: await screen("replace", replaced.solid, [255, 0, 255]) };
  const failed = await call("replace", "#ff0000", true); assert.equal(failed.error, "prepare"); assert.equal(failed.sameImage, true);
  results.replaceFailed = { ...failed, pixel: await screen("replace-failed", failed.solid, [255, 0, 255]) };
  const race = await call("race"); assert.equal(race.first, "superseded");
  results.race = { ...race, pixel: await screen("late-result", race.solid, [255, 0, 255]) };
  const replacementRollback = await call("replacementRollback"); assert.equal(replacementRollback.sameImage, true);
  results.replacementRollback = { ...replacementRollback, pixel: await screen("replacement-rollback", replacementRollback.solid, [255, 0, 255]) };
  const inPlace = await call("replacementRollback", true); assert.ok(inPlace.sameImage && inPlace.sameValue);
  results.inPlace = { ...inPlace, pixel: await screen("replacement-in-place-rollback", inPlace.solid, [255, 0, 255]) };
  const removed = await call("detached"); assert.equal(removed.result, "detached"); assert.ok(!removed.ids.includes("svg"));
  results.removed = { ...removed, pixel: await screen("detached", removed.solid, [0, 255, 255]) };
  const external = await call("detached", false, true); assert.equal(external.result, "detached");
  assert.ok(external.status.objects.find(value => value.id === "svg").reasons.includes("source-removed"));
  results.external = { ...external, pixel: await screen("external-removed", external.solid, [0, 255, 255]) };
  await call("setup"); const styled = await call("style"); results.styled = { ...styled, pixel: await screen("style", styled.solid, [255, 0, 255]) };
  const moved = await call("move"); assert.ok(!moved.candidates.includes("svg"));
  const destination = { x: moved.destination.x + 20, y: moved.destination.y };
  assert.deepEqual(await call("pickAt", destination), ["svg"]);
  results.moved = { ...moved, pixel: await screen("moved", destination, [255, 0, 255]) }; await click(destination, "svg");
  await call("visible", false); assert.deepEqual(await call("pickAt", destination), []);
  results.hidden = await screen("hidden", destination, [32, 48, 64]); await call("visible", true);
  await call("remove"); assert.deepEqual(await call("pickAt", destination), []);
  await call("setup"); const extra = await call("extra"); assert.ok(extra.status.objects.find(value => value.id === "svg").reasons.includes("extra-graphics")); results.extra = extra;
  results.destroyed = await call("detached", true); assert.equal(results.destroyed.result, "detached");
  results.cleanup = await call("cleanup"); assert.equal(results.cleanup.canvases, 0);
  assert.deepEqual(results.errors, []); await Promise.all(reads); results.pass = true;
} catch (error) { results.pass = false; results.failure = String(error.stack ?? error); throw error; }
finally {
  results.finished = new Date().toISOString();
  await writeFile(path.join(evidence, "results.tmp.json"), JSON.stringify(results, null, 2));
  await rename(path.join(evidence, "results.tmp.json"), path.join(evidence, "results.json"));
  await browser.close();
}
