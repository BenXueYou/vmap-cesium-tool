import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { screenshotPixels } from "./ordering-png.mjs";

const [playwright = "playwright", executablePath, baseUrl = "http://127.0.0.1:7896", output] = process.argv.slice(2);
const evidence = new URL(output ?? "../playground/ordering/rectangle-integration/evidence/", import.meta.url);
const { chromium } = createRequire(import.meta.url)(playwright);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const result = { browser: browser.version(), viewport: [640, 480], dpr: 1, scenarios: [], errors: [] };
page.on("pageerror", error => result.errors.push(String(error)));
const call = (method, ...args) => page.evaluate(({ method, args }) => window.rectangleIntegration[method](...args), { method, args });
const red = [1, 0, 0], cyan = [0, 1, 1], yellow = [1, 1, 0], green = [0, 1, 0], blue = [0, 0, 1], magenta = [1, 0, 1];
const ring = [120.00048, 30], center = [120, 30], fill = [119.99962, 30], otherRing = [119.99987, 30];
const matches = (pixel, color) => color.every((v, i) => v ? pixel[i] >= 120 : pixel[i] <= 6);
async function screenshot(name) {
  const bytes = await page.screenshot();
  await writeFile(new URL(name + ".png", evidence), bytes);
  return screenshotPixels(bytes);
}
async function sample(image, coordinates, color, first, candidates) {
  const point = await call("screen", ...coordinates);
  const rgb = image.pixel(...point);
  if (color) assert.ok(matches(rgb, color), `${point}: ${rgb}, expected color ${color}`);
  const pick = await call("pick", ...point);
  assert.equal(new Set(pick.roots).size, pick.roots.length);
  if (candidates) assert.deepEqual(pick.roots, candidates);
  if (first) {
    assert.equal(pick.roots[0], first);
    await page.mouse.click(...point);
    const report = await call("report");
    assert.deepEqual(report.clicks.at(-1), pick.roots);
    if (first === "thick") assert.equal(report.callbacks.at(-1), "thick");
  }
  return { coordinates, point, rgb, pick, clicked: first ?? null };
}
const object = state => state.status.objects.find(value => value.id === "thick");
async function record(name, state, run) {
  const image = await screenshot(name);
  result.scenarios.push({ name, state, samples: await run(image) });
}
try {
  await page.goto(baseUrl + "/playground/ordering/rectangle-integration/index.html");
  await page.waitForFunction(() => window.rectangleIntegration, null, { timeout: 45000 });
  for (const clamp of [true, false]) for (const reverse of [false, true]) for (const layer of [-1, 0, 3]) {
    const state = await call("setup", layer, reverse, clamp);
    assert.equal(state.preparing.phase, "preparing"); assert.equal(state.status.phase, "active");
    assert.equal(state.status.guarantees.hitCompleteness, "complete");
    await record(`mixed-${clamp}-${reverse}-${layer}`, state, async image => [
      await sample(image, center, layer === 3 ? red : blue, layer === 3 ? "thick" : "icon",
        layer === 3 ? ["thick", "icon", "ordinary"] : layer === 0 ? ["icon", "thick", "ordinary"] : ["icon", "ordinary", "thick"]),
      await sample(image, ring, layer < 0 ? green : yellow, layer < 0 ? "ordinary" : "thick"),
      await sample(image, fill, layer < 3 ? green : red, layer < 0 ? "ordinary" : "thick"),
    ]);
  }
  for (const reverse of [false, true]) {
    const state = await call("setup", 0, reverse, true, "pair");
    await record(`shared-${reverse}`, state, async image => [
      await sample(image, ring, yellow, "thick", ["thick", "other"]),
      await sample(image, otherRing, cyan, "thick", ["thick", "other"]),
    ]);
    for (const layer of [-1, 1]) {
      const moved = await call("order", layer, 0, "other");
      await record(`shared-${reverse}-other-${layer}`, moved, async image => [
        await sample(image, ring, layer < 0 ? yellow : green, layer < 0 ? "thick" : "other"),
        await sample(image, otherRing, layer < 0 ? red : cyan, layer < 0 ? "thick" : "other"),
      ]);
    }
  }
  for (const reverse of [false, true]) {
    const state = await call("setup", -1, reverse, true, "legacy");
    await record(`legacy-${reverse}`, state, async image => [
      await sample(image, center, red, "thick"), await sample(image, ring, yellow, "thick"),
    ]);
  }
  let state = await call("setup", 3, false, true, "ineligible");
  await record("ineligible", state, async image => [await sample(image, center, red, "icon", ["icon", "ordinary"])]);
  state = await call("setup", 0);
  const priorityBefore = await screenshot("priority-before");
  await sample(priorityBefore, center, blue, "icon");
  state = await call("order", 0, 20);
  await record("priority-after", state, async image => [await sample(image, center, blue, "thick", ["thick", "icon", "ordinary"])]);
  for (const kind of ["order", "members", "geometry", "material"]) {
    await call("setup", 3);
    const failed = await call("fail", kind);
    assert.equal(failed.identities, true);
    assert.equal(object(failed).effective.layerOrder, 3);
    assert.equal(failed.status.guarantees.hitCompleteness, "native-limited");
    assert.ok(object(failed).reasons.length);
    await record(`failed-${kind}`, failed, async image => [
      await sample(image, center, red, "thick"), await sample(image, ring, yellow, "thick"),
    ]);
  }
  await call("setup", 3, false, false, "solo");
  state = await call("update", { outlineWidth: 28, height: 123, extrudedHeight: 30, material: "magenta", outlineColor: "cyan" });
  assert.ok(state.members.every(member => member.height === 123.1));
  assert.equal(state.members[1].extrusion, 30);
  await record("width-height-material", state, async image => [
    await sample(image, center, magenta, "thick"), await sample(image, [120.00035, 30], cyan, "thick"),
  ]);
  state = await call("move", 30.001);
  await record("moved", state, async image => [
    await sample(image, center, undefined, undefined, []), await sample(image, [120, 30.001], magenta, "thick"),
  ]);
  state = await call("update", { outline: false });
  assert.equal(state.members.length, 1);
  await record("border-off", state, async image => [await sample(image, [120.00048, 30.001], magenta, "thick")]);
  state = await call("update", { outline: true });
  assert.equal(state.members.length, 2);
  await record("border-on", state, async image => [await sample(image, [120.00048, 30.001], cyan, "thick")]);
  state = await call("update", { outlineWidth: 1 });
  assert.equal(state.members.length, 1);
  const corner = [120.00049, 30.00058];
  await record("before-rotation", state, async image => [await sample(image, corner, magenta, "thick")]);
  state = await call("rotate", Math.PI / 4);
  assert.equal(state.members[0].rotation, Math.PI / 4);
  await record("rotated", state, async image => [
    await sample(image, corner, undefined, undefined, []), await sample(image, [120, 30.001], magenta, "thick"),
  ]);
  await call("setup", 3, false, false, "selected");
  await call("selected", true);
  state = await call("update", { outlineWidth: 14 });
  await record("selected-thick", state, async image => [
    await sample(image, center, magenta, "thick"), await sample(image, ring, magenta, "thick"),
  ]);
  state = await call("selected", false);
  await record("selection-cleared", state, async image => [
    await sample(image, center, red, "thick"), await sample(image, ring, yellow, "thick"),
  ]);
  state = await call("visible", false);
  assert.ok(state.members.every(member => !member.show));
  await record("hidden", state, async image => [
    await sample(image, center, undefined, undefined, []), await sample(image, ring, undefined, undefined, []),
  ]);
  state = await call("visible", true);
  await record("shown", state, async image => [await sample(image, center, red, "thick"), await sample(image, ring, yellow, "thick")]);
  for (const kind of ["instance", "service", "pending"]) {
    await call("setup", 3);
    const removed = await call("destroyRectangle", kind);
    assert.ok(!removed.ids.includes("thick")); assert.equal(removed.members.length, 0);
    await record(`removed-${kind}`, removed, async image => [
      await sample(image, center, blue, "icon"), await sample(image, ring, green, "ordinary"),
    ]);
  }
  assert.equal(await call("destroy"), 0);
  assert.deepEqual(result.errors, []);
} catch (error) {
  result.failure = String(error);
  throw error;
} finally {
  await writeFile(new URL("results.json", evidence), JSON.stringify(result, null, 2) + "\n");
  await browser.close();
}
console.log(`Rectangle browser acceptance passed ${result.scenarios.length} scenarios.`);
