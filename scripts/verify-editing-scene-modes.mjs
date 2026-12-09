import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const [playwright = "playwright", executablePath, baseUrl = "http://127.0.0.1:7898", output] = process.argv.slice(2);
const evidence = new URL(output ?? "../playground/ordering/editing-scene-modes/evidence/", import.meta.url);
const { chromium } = createRequire(import.meta.url)(playwright);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true, args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const report = { browser: browser.version(), viewport: [640, 480], dpr: 1, scenarios: [], errors: [] };
page.on("pageerror", error => report.errors.push(error.message));
await page.addInitScript(() => {
  const contexts = [];
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    const context = getContext.call(this, kind, ...args);
    if (kind.startsWith("webgl") && context && !contexts.includes(context)) contexts.push(context);
    return context;
  };
  const drawImage = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
    if (window.rejectWorkerRead && contexts.slice(1).some(context => context.canvas === source && !context.isContextLost())) {
      throw new Error("test: capture rejected");
    }
    return drawImage.call(this, source, ...args);
  };
});
const call = (method, ...args) => page.evaluate(({ method, args }) => window.editingScene[method](...args), { method, args });
const record = (name, value) => report.scenarios.push({ name, value });
const caps = (crossLayer, sharedSlots = crossLayer) => ({
  crossLayer, sharedSlots, hitCompleteness: crossLayer ? "complete" : "native-limited",
});
const frames = (count = 3) => page.evaluate(async count => {
  for (let frame = 0; frame < count; frame++) await new Promise(requestAnimationFrame);
}, count);

async function state(name, reason, phase, crossLayer = false) {
  await page.waitForFunction(reason => window.editingScene.status().reason === reason, reason, { timeout: 20000 });
  const { effective, guarantees, objects, ...rest } = await call("status");
  assert.equal(effective, crossLayer ? "strict-2d" : "native", name);
  assert.equal(rest.phase, phase, name);
  assert.deepEqual(guarantees, caps(crossLayer), name);
  record(name, { reason, phase, effective, guarantees,
    objects: objects.map(({ id, phase, backend, effective, reasons }) => ({ id, phase, backend, effective, reasons })) });
  return objects;
}

async function pixel(name, sample, expected) {
  await frames();
  const png = await page.screenshot();
  const value = await page.evaluate(async ({ data, sample }) => {
    const image = await createImageBitmap(await (await fetch("data:image/png;base64," + data)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    image.close();
    return Array.from(context.getImageData(...sample, 1, 1).data);
  }, { data: png.toString("base64"), sample });
  await writeFile(new URL(name + ".png", evidence), png);
  record(name, { sample, value });
  assert.deepEqual(value, [...expected, 255], name);
}

async function click(name, position, expected) {
  await call("events");
  await page.mouse.click(...position);
  const events = (await call("events")).filter(event => event.startsWith("click:"));
  const roots = await call("picks", ...position);
  record(name, { events, roots });
  assert.deepEqual(events, expected.map(id => "click:" + id).slice(0, 1), name);
  assert.deepEqual(roots, expected, name);
}

async function drag(from, to) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
  await frames();
}

const center = [320, 240], newCenter = [400, 240], blue = [0, 0, 255], red = [255, 0, 0];
try {
  await page.goto(baseUrl + "/playground/ordering/editing-scene-modes/");
  await page.waitForFunction(() => window.editingScene);
  report.cesium = await page.evaluate(() => window.editingScene.version);
  await state("viewer-baseline", "active", "active", true);
  const baseline = await call("counts");
  record("baseline-resources", baseline);
  await call("add", "point");
  await state("initial-2d", "active", "active", true);
  await pixel("initial-2d-pixel", center, red);
  await click("initial-root-click", center, ["target", "backdrop"]);

  assert.equal(await call("start"), true);
  await state("edit-native", "suspended", "fallback");
  await frames();
  const [handle] = await call("handles");
  const nativeHits = await call("nativeHits", ...handle.pixel);
  assert.ok(nativeHits.includes(handle.id));
  await pixel("edit-native-fill", [350, 240], blue);
  record("native-handle-hit", { ...handle, nativeHits });
  await click("ordered-click-suppressed", [350, 240], []);
  await call("events");
  await drag(handle.pixel, newCenter);
  assert.equal(await call("stop"), "target");
  const editEvents = (await call("events")).filter(event => /^(change|end):/.test(event));
  assert.ok(editEvents.includes("change:target"));
  assert.deepEqual(editEvents.filter(event => event.startsWith("end:")), ["end:target"]);
  record("point-drag-events", editEvents);
  assert.deepEqual(await call("handles"), []);
  await state("edit-restored", "active", "active", true);
  await pixel("old-location", center, blue);
  await pixel("new-location", newCenter, red);
  await click("old-root-click", center, ["backdrop"]);
  await click("new-root-click", newCenter, ["target", "backdrop"]);

  await call("start");
  await call("pause");
  await call("externalRemove");
  assert.deepEqual(await call("handles"), []);
  await state("delete-keeps-other-pause", "suspended", "fallback");
  await call("resume");
  await state("external-removal-reported", "unsupported", "fallback");
  await call("remove");
  await state("delete-restores", "active", "active", true);
  await click("delete-root-click", newCenter, ["backdrop"]);
  await call("destroyOwner");

  for (const [kind, modes] of [["polyline", ["entity"]], ["polygon", ["entity", "primitive", "auto"]],
    ["rectangle", ["entity"]], ["circle", ["entity", "primitive", "auto"]]]) {
    for (const mode of modes) {
      const scenario = kind + "-" + mode;
      await call("add", kind, mode);
      const initial = await state(scenario + "-initial", "active", "active", true);
      if (kind === "polygon" || kind === "circle") {
        assert.equal(initial.find(object => object.id === "target").backend.effective,
          mode === "entity" ? "entity" : "primitive", scenario);
      }
      assert.equal(await call("start"), true);
      const native = await state(scenario + "-native", "suspended", "fallback");
      if (kind === "polygon" || kind === "circle") {
        assert.equal(native.find(object => object.id === "target").backend.effective, "entity", scenario);
      }
      await frames();
      const handles = await call("handles");
      const handle = handles[0];
      assert.ok(handle, scenario);
      assert.ok((await call("nativeHits", ...handle.pixel)).includes(handle.id), scenario);
      await call("events");
      await drag(handle.pixel, [handle.pixel[0] - 12, handle.pixel[1] + 8]);
      if (mode === "auto") await page.mouse.dblclick(170, 120);
      else assert.equal(await call("stop"), "target");
      const events = (await call("events")).filter(event => /^(change|end):/.test(event));
      assert.ok(events.includes("change:target"), scenario);
      assert.deepEqual(events.filter(event => event.startsWith("end:")), ["end:target"], scenario);
      record(scenario + "-edit-events", { handles: handles.map(handle => handle.id), events });
      const restored = await state(scenario + "-restored", "active", "active", true);
      if (kind === "polygon" || kind === "circle") {
        assert.equal(restored.find(object => object.id === "target").backend.effective,
          mode === "entity" ? "entity" : "primitive", scenario);
      }
      await click(scenario + "-root", center, ["target", "backdrop"]);
      await call("remove");
    }
  }

  await call("add", "point");
  await state("before-draw", "active", "active", true);
  await call("events");
  await call("startDraw");
  await state("draw-start", "suspended", "fallback");
  await frames();
  assert.equal(await call("nativePick"), "target");
  await pixel("draw-native-pixel", center, red);
  await page.mouse.click(220, 180);
  await page.mouse.click(270, 200);
  await page.mouse.dblclick(280, 205);
  await state("draw-commit", "active", "active", true);
  assert.deepEqual((await call("events")).filter(event => event.startsWith("draw-")), ["draw-start", "draw-end:line"]);
  await call("clearDraw");
  await call("startDraw");
  await page.mouse.click(220, 180);
  await call("cancelDraw");
  await state("draw-cancel", "active", "active", true);
  assert.ok((await call("targets")).every(id => !id.startsWith("draw_")));

  await call("startMark");
  await state("mark-start", "suspended", "fallback");
  await call("cancelMark");
  await state("mark-cancel", "active", "active", true);
  await call("startMark");
  await page.mouse.click(380, 180);
  await state("mark-commit", "active", "active", true);
  const markResult = (await call("events")).find(event => event.startsWith("mark-created:"));
  assert.ok(markResult);
  const markId = markResult.slice("mark-created:".length);
  assert.ok(await call("editMark", markId));
  await state("mark-edit", "suspended", "fallback");
  await call("stopMark");
  await call("clearMark");
  await state("mark-edit-ended", "active", "active", true);

  assert.ok(await call("startCompat"));
  await state("compat-edit", "suspended", "fallback");
  await frames();
  const [compatHandle] = await call("handles", "compat");
  assert.ok((await call("nativeHits", ...compatHandle.pixel)).includes(compatHandle.id));
  await drag(compatHandle.pixel, newCenter);
  await call("stopCompat");
  const compatEvents = (await call("events")).filter(event => event.startsWith("compat-"));
  assert.ok(compatEvents.includes("compat-change:compat"));
  assert.equal(compatEvents.at(-1), "compat-end:compat");
  record("compat-edit-events", compatEvents);
  await state("compat-edit-ended", "active", "active", true);

  await call("events");
  await call("morph3D");
  await state("morph-to-3d", "scene-mode", "fallback");
  await page.waitForFunction(() => window.editingScene.mode() === 0);
  await state("cesium-morphing", "scene-mode", "fallback");
  await page.waitForFunction(() => window.editingScene.mode() === 3);
  await state("3d", "scene-mode", "fallback");
  await call("start");
  await call("morph2D");
  await state("morph-to-2d-during-edit", "suspended", "fallback");
  await page.waitForFunction(() => window.editingScene.mode() === 2);
  await call("resetCamera");
  await state("2d-still-editing", "suspended", "fallback");
  await call("disableEdit");
  await state("2d-restored", "active", "active", true);
  const transitions = (await call("events")).filter(event => event.startsWith("status:"));
  assert.ok(transitions.includes("status:scene-mode"));
  assert.ok(transitions.includes("status:preparing"));
  record("scene-transition-events", transitions);
  await pixel("2d-returned-pixel", center, red);
  await click("2d-returned-click", center, ["target", "backdrop"]);

  await call("start");
  await frames();
  const [failureHandle] = await call("handles");
  const beforeFailureEdit = await call("targetPixel");
  await call("events");
  await drag(failureHandle.pixel, newCenter);
  assert.ok((await call("events")).includes("change:target"));
  const editedPixel = await call("targetPixel");
  const editedLocation = await call("targetLocation");
  record("edit-before-failed-capture", { before: beforeFailureEdit, after: editedPixel });
  assert.ok(editedPixel[0] > beforeFailureEdit[0] + 20);
  assert.equal(await call("order", -1, 17), true);
  await page.evaluate(() => { window.rejectWorkerRead = true; });
  await call("stop");
  const failure = await state("prepare-failure", "unsupported", "fallback");
  const previousOrder = failure.find(object => object.id === "target").configured;
  assert.equal(previousOrder.layerOrder, 1);
  assert.equal(previousOrder.pickPriority, 0);
  record("failed-order-transaction", previousOrder);
  assert.deepEqual(await call("handles"), []);
  assert.deepEqual(await call("targetLocation"), editedLocation);
  const fallbackPixel = await call("targetPixel");
  await pixel("prepare-failure-keeps-edit", fallbackPixel, red);
  await click("prepare-failure-root-click", fallbackPixel, ["target", "backdrop"]);
  await page.evaluate(() => { window.rejectWorkerRead = false; });
  assert.equal(await call("start"), true);
  await call("pause");
  await call("destroyOwner");
  await state("destroy-keeps-other-pause", "suspended", "fallback");
  await call("resume");
  await state("destroy-recovers-other", "active", "active", true);
  assert.deepEqual(await call("handles"), []);
  const cleaned = await call("counts");
  record("released-edit-resources", cleaned);
  assert.deepEqual(cleaned, baseline);
  await call("add", "point");
  await state("recreated", "active", "active", true);
  await click("recreated-root-click", center, ["target", "backdrop"]);
  assert.deepEqual(report.errors, []);
} catch (error) {
  record("failed-state", await call("status").catch(() => null));
  throw error;
} finally {
  await writeFile(new URL("results.json", evidence), JSON.stringify(report, null, 2) + "\n");
  await browser.close();
}
