import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const [playwright = "playwright", executablePath, baseUrl = "http://127.0.0.1:7897", output] = process.argv.slice(2);
const evidence = new URL(output ?? "../playground/ordering/polygon-primitive-parity/evidence/", import.meta.url);
const { chromium } = createRequire(import.meta.url)(playwright);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const result = { browser: browser.version(), viewport: [640, 480], dpr: 1, scenarios: [], errors: [] };
page.on("pageerror", error => result.errors.push(String(error)));
const call = (method, ...args) => page.evaluate(({ method, args }) => window.polygonParity[method](...args), { method, args });
const colors = { red: [255, 0, 0], shadedRed: [182, 0, 0], cyan: [0, 255, 255], yellow: [255, 255, 0], green: [0, 255, 0], blue: [0, 0, 255], magenta: [255, 0, 255] };
const sameColor = (pixel, color) => colors[color].every((value, index) => Math.abs(pixel[index] - value) <= 4);
async function sample(image, options) {
  const { latitude, longitude, color, roots } = options;
  const point = await call("screen", longitude, latitude ?? 30);
  const [rgba] = await screenshotPixels(image, [point]);
  if (color) assert.ok(sameColor(rgba, color), `${point}: ${rgba}, expected ${color}`);
  const pick = await call("pick", ...point);
  assert.equal(new Set(pick.roots).size, pick.roots.length);
  if (roots) assert.deepEqual(pick.roots, roots, `${point}: clicked candidates`);
  const previous = await call("report");
  await page.mouse.click(...point);
  const report = await call("report");
  assert.equal(report.clicks.length, previous.clicks.length + 1);
  assert.deepEqual(report.clicks.at(-1), pick.roots);
  assert.deepEqual(report.callbacks.slice(previous.callbacks.length), pick.roots.slice(0, 1));
  return { point, rgba, pick, click: report.clicks.at(-1), callbacks: report.callbacks.slice(previous.callbacks.length) };
}

async function screenshotPixels(bytes, points) {
  return page.evaluate(async ({ png, points }) => {
    const bitmap = await createImageBitmap(await (await fetch(png)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
  }, { png: "data:image/png;base64," + bytes.toString("base64"), points });
}

async function record(name, state, ...points) {
  const bytes = await page.screenshot();
  await writeFile(new URL(name + ".png", evidence), bytes);
  const scenario = { name, state: { ...state, clicks: undefined, callbacks: undefined }, samples: [] };
  result.scenarios.push(scenario);
  for (const point of points) scenario.samples.push(await sample(bytes, point));
  return scenario;
}
const middle = { longitude: 120, color: "green", roots: ["polygon", "rectangle"] };
const edge = { longitude: 120.00035, color: "yellow", roots: ["polygon", "rectangle"] };
const backend = state => state.status.objects.find(object => object.id === "polygon").backend;
const modes = ["entity", "primitive", "auto"];
try {
  await page.goto(baseUrl + "/playground/ordering/polygon-primitive-parity/index.html");
  await page.waitForFunction(() => window.polygonParity, null, { timeout: 45000 });
  for (const mode of modes) for (const reverse of [false, true]) for (const layer of [-1, 0, 1]) {
    const state = await call("setup", mode, layer, reverse);
    assert.equal(state.preparing.phase, "preparing");
    assert.equal(state.status.phase, "active");
    assert.equal(backend(state).effective, mode === "entity" ? "entity" : "primitive");
    const roots = layer > 0 ? ["polygon", "icon", "rectangle"] : layer === 0 ? ["icon", "polygon", "rectangle"] : ["icon", "rectangle", "polygon"];
    const middleRoots = layer < 0 ? ["rectangle", "polygon"] : ["polygon", "rectangle"];
    await record(`mixed-${mode}-${reverse}-${layer}`, state,
      { ...edge, color: layer >= 0 ? "yellow" : "blue", roots },
      { ...middle, color: layer > 0 ? "red" : "green", roots: middleRoots });
  }
  for (const mode of modes) {
    let state;
    for (const reverse of [false, true]) {
      state = await call("setup", mode, 0, reverse, "pair");
      await record(`shared-${mode}-${reverse}`, state, { ...edge, roots: ["polygon", ...(reverse ? ["peer", "rectangle"] : ["rectangle", "peer"])] },
        { longitude: 120.00015, color: "cyan", roots: ["polygon", ...(reverse ? ["peer", "rectangle"] : ["rectangle", "peer"])] });
    }
    state = await call("order", 2, 20);
    await record(`raised-${mode}`, state, { ...middle, color: "red" });
    state = await call("update", { material: "rgba(255,0,0,0.5)", outlineColor: "transparent" });
    const alpha = await record(`alpha-${mode}`, state, { ...middle, color: undefined });
    assert.ok(alpha.samples[0].rgba[0] >= 120 && alpha.samples[0].rgba[1] >= 120);
    state = await call("update", { material: "transparent", outlineColor: "yellow" });
    await record(`transparent-${mode}`, state, { ...middle, color: "green", roots: ["rectangle"] });
    state = await call("update", { material: "red", groundHeightEpsilon: 8 });
    assert.equal(state.height, 8);
    assert.equal(backend(state).effective, "entity");
    await record(`height-${mode}`, state, { ...middle, color: "shadedRed" });
    state = await call("update", { groundHeightEpsilon: 0, clampToGround: false });
    assert.equal(state.reference, 0);
    assert.ok(state.borderHeight.every(height => Math.abs(height - 100) < 1e-5));
    await record(`nonclamp-${mode}`, state, { ...middle, color: "red" });
    state = await call("update", { clampToGround: true, outline: false });
    assert.equal(state.members.length, 1);
    state = await call("update", { outline: true });
    assert.equal(state.members.length, 2);
    state = await call("move", -0.0003);
    await record(`move-${mode}`, state, { longitude: 119.9995, color: "red", roots: ["polygon", "rectangle"] });
    state = await call("visible", false);
    await record(`hidden-${mode}`, state, { longitude: 119.9995, color: "green", roots: ["rectangle"] });
    state = await call("visible", true);
    await record(`shown-${mode}`, state, { longitude: 119.9995, color: "red", roots: ["polygon", "rectangle"] });
    state = await call("setup", mode, 1, false, "pair");
    for (const kind of ["invalid", "material", "member", "order"]) {
      await call("update", { material: "red" });
      state = await call("fail", kind);
      assert.equal(state.identities, true);
      assert.equal(state.status.objects.find(object => object.id === "polygon").effective.layerOrder, 1);
      if (kind === "invalid") assert.match(state.error, /RangeError/);
      else assert.equal(state.status.phase, "fallback");
      await record(`failed-${mode}-${kind}`, state, { ...middle, color: "red" });
    }
    for (const kind of ["instance", "service", "pending"]) {
      await call("setup", mode, 1, false, "pair");
      state = await call("remove", kind);
      assert.equal(state.remainingMembers, 0);
      assert.deepEqual(state.ids.sort(), ["peer", "rectangle"]);
      await record(`removed-${mode}-${kind}`, state, { ...middle, roots: ["rectangle"] },
        { longitude: 120.0006, roots: ["peer", "rectangle"], color: "magenta" });
    }
    state = await call("setup", mode, -1, false, "legacy");
    await record(`legacy-${mode}`, state, { ...middle, color: "red" }, edge);
    state = await call("setup", mode, 1, true, "ineligible");
    await record(`ineligible-${mode}`, state, { ...middle, color: "red", roots: ["rectangle"] });
    state = await call("setup", mode, 1, false);
    state = await call("mode", "native");
    assert.equal(backend(state).effective, "entity");
    state = await call("mode", "strict-2d");
    assert.equal(backend(state).effective, mode === "entity" ? "entity" : "primitive");
    await call("setup", mode, 0, false);
    const before = await record(`priority-before-${mode}`, await call("report"), { ...edge, roots: ["icon", "polygon", "rectangle"] });
    const after = await record(`priority-after-${mode}`, await call("order", 0, 20), { ...edge, roots: ["polygon", "icon", "rectangle"] });
    assert.deepEqual(before.samples[0].rgba, after.samples[0].rgba);
    state = await call("order", 1, 0);
    state = await call("checkerboard");
    assert.equal(backend(state).effective, "entity");
    assert.deepEqual(backend(state).reasons, mode === "entity" ? [] : ["non-color-material"]);
    const checkerboard = await record(`checkerboard-${mode}`, state, { ...middle, color: undefined }, { ...edge, roots: ["polygon", "icon", "rectangle"] });
    assert.equal(checkerboard.samples[0].rgba[1], 0);
    assert.ok(checkerboard.samples[0].rgba[0] + checkerboard.samples[0].rgba[2] >= 245);
  }
  await call("setup", "primitive", 1, false, "shared-viewer");
  const isolated = await call("failOneCapture");
  assert.equal(isolated.identities, true);
  assert.deepEqual(isolated.status.objects.find(object => object.id === "polygon").reasons, ["prepare-failed"]);
  assert.equal(isolated.status.objects.find(object => object.id === "peer").phase, "active");
  await record("failed-capture-shared-viewer", isolated, { ...middle, color: "red" },
    { longitude: 120.0006, roots: ["peer", "rectangle"], color: "yellow" });

  for (const reverse of [false, true]) {
    const state = await call("setupBatch", reverse);
    await record(`legacy-batch-${reverse}`, state,
      { longitude: 119.99893, color: "blue", roots: ["batch-a"] },
      { longitude: 120.00105, color: "yellow", roots: ["batch-b"] });
    const removed = await call("removeBatchMember");
    await record(`legacy-batch-removed-${reverse}`, removed, { longitude: 119.99893, roots: [] },
      { longitude: 120.00105, color: "yellow", roots: ["batch-b"] });
  }
  assert.equal(await call("destroy"), 0);
  assert.deepEqual(result.errors, []);
  result.canvasAfterDestroy = 0;
  console.log(`${result.scenarios.length} Polygon browser scenarios passed in Chromium ${result.browser}`);
} catch (error) { result.failure = String(error); throw error; }
finally { await writeFile(new URL("results.json", evidence), JSON.stringify(result, null, 2) + "\n"); await browser.close(); }
