import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { cpus, release, totalmem } from "node:os";

const [playwright = "playwright", executablePath, baseUrl = "http://127.0.0.1:7900", suite = "mixed", filter = ""] = process.argv.slice(2);
const evidence = new URL("../playground/ordering/mixed-acceptance/evidence/", import.meta.url);
const { chromium } = createRequire(import.meta.url)(playwright);
const browser = await chromium.launch({ executablePath, headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const types = ["marker", "icon", "svg", "label", "polyline", "polygon", "rectangle", "circle", "ring"];
const names = ["Marker", "Icon", "SVG", "Label", "Polyline", "Polygon", "Rectangle", "Circle", "Ring"];
const report = {
  browser: browser.version(), os: process.platform + " " + release(), cpu: cpus()[0]?.model,
  logicalProcessors: cpus().length, memoryBytes: totalmem(), node: process.version, viewport: [640, 480], dpr: 1,
  suite, filter, records: [], errors: [], contextWarnings: [],
};
page.on("pageerror", error => report.errors.push(error.message));
page.on("console", message => {
  if (/webgl context|context lost/i.test(message.text())) report.contextWarnings.push(message.text());
});

await page.addInitScript(() => {
  const native = HTMLCanvasElement.prototype.getContext;
  const contexts = new Map(), canvases = new WeakSet();
  let canvasCount = 0, rejected = 0, renderer;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    const webgl = kind.startsWith("webgl");
    if (webgl && window.rejectWebGL) { rejected++; return null; }
    const context = native.call(this, kind, ...args);
    if (context && !canvases.has(this)) { canvases.add(this); canvasCount++; }
    if (webgl && context && ![...contexts.values()].some(reference => reference.deref() === context)) {
      contexts.set(contexts.size, new WeakRef(context));
      const debug = context.getExtension("WEBGL_debug_renderer_info");
      renderer ??= debug && context.getParameter(debug.UNMASKED_RENDERER_WEBGL);
    }
    return context;
  };
  window.browserResources = () => {
    const live = [...contexts.values()].map(reference => reference.deref()).filter(context => context && !context.isContextLost());
    return { canvasesWithContextSinceReload: canvasCount, webglCreated: contexts.size, liveWebGL: live.length,
      liveDetachedWebGL: live.filter(context => !context.canvas.isConnected).length, renderer, rejected };
  };
});

const call = (method, ...args) => page.evaluate(({ method, args }) => window.mixedAcceptance[method](...args), { method, args });
const resources = async () => ({ ...await call("resources"), ...await page.evaluate(() => window.browserResources()) });
const record = (name, value) => report.records.push({ name, value });
async function check(name, test) {
  try { await test(); record(name, "pass"); }
  catch (error) {
    record(name, { result: "fail", reason: error.stack ?? String(error), status: await call("status").catch(() => null) });
    await page.screenshot().then(png => writeFile(new URL(name + "-failure.png", evidence), png)).catch(() => {});
    console.log(name, String(error));
  } finally {
    await call("resume");
  }
}

async function active(timeout) {
  const settled = await call("settle", "active", timeout);
  assert.equal(settled, true, JSON.stringify(await call("status")));
}

async function screenshot(name) {
  const png = await page.screenshot();
  if (name) await writeFile(new URL(name + ".png", evidence), png);
  return "data:image/png;base64," + png.toString("base64");
}

const palette = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]];
async function crossings(a, b, kindA, kindB) {
  return page.evaluate(async ({ images, palette, kindA, kindB }) => {
    const [left, top, width, height] = [200, 155, 240, 170];
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d");
    const [first, second] = await Promise.all(images.map(async url => {
      const bitmap = await createImageBitmap(await (await fetch(url)).blob());
      context.drawImage(bitmap, left, top, width, height, 0, 0, width, height);
      bitmap.close();
      return context.getImageData(0, 0, width, height).data;
    }));
    const seen = new Map();
    const rgba = (data, index) => Array.from(data.slice(index, index + 4));
    const matches = ([r, g, b], data, i) =>
      Math.abs(r - data[i]) <= 3 && Math.abs(g - data[i + 1]) <= 3 && Math.abs(b - data[i + 2]) <= 3;
    for (let i = 0; i < first.length; i += 4) {
      const slotA = palette.slice(0, 2).findIndex(color => matches(color, first, i));
      const slotB = palette.slice(2).findIndex(color => matches(color, second, i));
      if (slotA < 0 || slotB < 0) continue;
      const x = left + ((i / 4) % width), y = top + Math.floor((i / 4) / width);
      // Preserve the nearest sample to the intended overlap anchor for each pair of colors.
      const key = `${slotA}:${slotB}`, distance = (x - 320) ** 2 + (y - 240) ** 2;
      if (distance < (seen.get(key)?.distance ?? Infinity)) {
        seen.set(key, { point: [x, y], slotA: kindA === "ring" ? 2 : slotA, slotB: kindB === "ring" ? 2 : slotB, a: rgba(first, i), b: rgba(second, i), distance });
      }
    }
    return [...seen.values()].map(({ distance, ...sample }) => sample);
  }, { images: [a, b], kindA, kindB, palette: palette.map((color, index) =>
    ["rectangle", "circle"].includes(index < 2 ? kindA : kindB) ? color.map(value => value === 255 ? 182 : value) : color) });
}

async function pixels(image, points) {
  return page.evaluate(async ({ url, points }) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return points.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data));
  }, { url: image, points });
}

async function picked(name, point, roots, ownerCount = 2) {
  await active();
  const pick = await call("pick", ...point);
  await call("events");
  await page.mouse.click(...point);
  const events = await call("events");
  record(name, { point, pick, events, expected: roots });
  assert.deepEqual(pick.roots, roots);
  assert.equal(pick.tenSlotCompleteness, "complete");
  assert.deepEqual(events.filter(event => event.startsWith("root:")), roots.length ? ["root:" + roots[0]] : []);
  assert.deepEqual(events.filter(event => event.startsWith("service-")).sort(),
    Array.from({ length: ownerCount }, (_, owner) => `service-${owner}:${roots.join(",")}`));
}

function pairOptions(kind, first) {
  return { kind, id: first ? "a" : "b", color: first ? "red" : "blue", edge: first ? "lime" : "yellow",
    owner: first ? 0 : 1, layerOrder: first ? 0 : -1, orderIndex: first ? 0 : 1,
    pickPriority: first ? 0 : 100, x: first ? -.000055 : .000055 };
}

async function pair(a, b, i, j, reverse = false) {
  const name = a + "-" + b + (reverse ? "-reverse" : "");
  await call("clear");
  const observed = [];
  const inputs = [pairOptions(a, true), pairOptions(b, false)];
  if (Boolean((i + j) % 2) !== reverse) inputs.reverse();
  for (const input of inputs) observed.push(await call("add", input));
  record(name + "-identity", { inputs, returned: observed });
  assert.deepEqual(observed, inputs.map(input =>
    ({ name: names[types.indexOf(input.kind)], id: input.id, sameInstance: true, rootId: input.id })));
  await active();
  const archive = a === b && !reverse || name === "label-polygon";
  await call("visible", "b", false);
  await active();
  const singleA = await screenshot();
  await call("visible", "a", false);
  await call("visible", "b", true);
  await active();
  const singleB = await screenshot();
  await call("visible", "a", true);
  await active();
  const highA = await screenshot(archive && name + "-a-above");
  assert.deepEqual(await call("orders", [["a", -1, 0], ["b", 0, 100]]), [true, true]);
  await active();
  const highB = await screenshot(archive && name + "-b-above");
  const overlap = await crossings(singleA, singleB, a, b);
  const point = overlap.find(sample => sample.slotA === 0 && sample.slotB === 0)?.point
    ?? overlap[0]?.point;
  const pts = overlap.map(sample => sample.point);
  const crossA = await pixels(highA, pts), crossB = await pixels(highB, pts);
  record(name + "-overlap", { overlap, crossA, crossB });
  assert.ok(point, "Both isolated sources must cover the same pixel");
  assert.deepEqual(crossA, overlap.map(sample => sample.a));
  assert.deepEqual(crossB, overlap.map(sample => sample.b));
  for (const sample of overlap) await picked(name + "-b-pick", sample.point, ["b", "a"]);
  assert.deepEqual(await call("orders", [["a", 0, 0], ["b", -1, 100]]), [true, true]);
  await active();
  await picked(name + "-a-pick", point, ["a", "b"]);

  await call("orders", [["b", 0, 100]]);
  await active();
  const shared = await pixels(await screenshot(archive && name + "-shared"), pts);
  const expected = overlap.map(({ slotA, slotB, a, b }) => slotA > slotB ? a : b);
  record(name + "-shared", { shared, expected });
  for (let sample = 0; sample < shared.length; sample++) {
    assert.ok(shared[sample].every((value, channel) => Math.abs(value - expected[sample][channel]) <= 3),
      "Shared layer must display the higher slot or later orderIndex");
  }
  await picked(name + "-shared-pick", point, ["b", "a"]);
  await call("orders", [["a", 0, 200], ["b", 0, 0]]);
  await active();
  assert.deepEqual(await pixels(await screenshot(), pts), shared);
  await picked(name + "-priority-pick", point, ["a", "b"]);
  await call("orders", [["a", 0, 0]]);
  await active();
  await picked(name + "-index-pick", point, ["a", "b"]);

  await call("visible", "a", false);
  await active();
  await picked(name + "-hidden-pick", point, ["b"]);
  await call("visible", "a", true);
  await active();
  await picked(name + "-shown-pick", point, ["a", "b"]);
  const removed = await call("remove", "a", (i + j) % 2 ? "instance" : "service");
  record(name + "-removed", removed);
  assert.equal(removed.stillPresent, false);
  await active();
  await picked(name + "-removed-pick", point, ["b"]);
  assert.deepEqual(await pixels(await screenshot(), [point]), [overlap.find(sample => sample.point === point).b]);
}

async function mixed() {
  await call("secondOwner");
  for (const [i, first] of types.entries()) {
    for (const [j, second] of types.entries()) {
      if (j < i || (filter && !(first + "-" + second).includes(filter))) continue;
      await check(first + "-" + second, () => pair(first, second, i, j));
      if (i === j || (i >= 5 && j >= 5)) {
        await check(first + "-" + second + "-reverse", () => pair(first, second, i, j, true));
      }
    }
  }
  if (filter) return;
  for (const kind of types) await check(kind + "-external-morph-window", async () => {
    await call("clear");
    await call("add", { ...pairOptions(kind, true), layerOrder: 80 });
    await active();
    // Each window sits above an actual geography hit. Use the projected region reported
    // by the window's DOM bounds for window input, and the central overlap anchor for geography.
    await picked(kind + "-before-morph", [320, 240], ["a"]);
    await call("suspend");
    assert.equal((await call("status")).reason, "suspended");
    record(kind + "-paused-3d", await call("mode", "3d"));
    await call("mode", "2d");
    assert.equal((await call("status")).reason, "suspended");
    await call("resume");
    await active();
    const scene3d = await call("mode", "3d");
    record(kind + "-3d", scene3d);
    assert.equal(scene3d.reason, "scene-mode");
    await call("mode", "2d");
    await active();
    await picked(kind + "-after-morph", [320, 240], ["a"]);
    const before = await screenshot();
    const identity = await call("add", { kind: "window", id: "w", color: "magenta", layerOrder: -10, owner: 1 });
    assert.deepEqual(identity, { name: "InfoWindow", id: "w", sameInstance: true, rootId: "w" });
    await call("frames", 4);
    const bounds = await call("windowBounds");
    const point = [Math.floor(bounds.x + bounds.width / 2), Math.floor(bounds.y + bounds.height / 2)];
    const beneath = await call("pick", ...point);
    const old = (await pixels(before, [point]))[0];
    const color = (await pixels(await screenshot(), [point]))[0];
    await call("events");
    await page.mouse.click(...point);
    const events = await call("events");
    record(kind + "-window", { bounds, point, color, old, events, beneath });
    assert.deepEqual(beneath.roots, ["a"]);
    assert.deepEqual(color, [255, 0, 255, 255]);
    assert.deepEqual(events, ["root:w"]);
    const windowRemoval = await call("remove", "w", "external");
    record(kind + "-external-window", windowRemoval);
    assert.equal(windowRemoval.stillRegistered, false);
    const afterRemoval = await pixels(await screenshot(), [point]);
    await picked(kind + "-window-reveals-geography", point, ["a"]);
    const result = await call("remove", "a", "external");
    await call("frames", 4);
    const session = await call("status");
    const removedPixel = await pixels(await screenshot(), [point]);
    const pick = await call("pick", ...point);
    await call("events");
    await page.mouse.click(...point);
    const afterEvents = await call("events");
    record(kind + "-external-geo", { result, session, afterRemoval, removedPixel, pick, afterEvents });
    assert.equal(result.stillPresent, false);
    assert.ok(!session?.guarantees?.crossLayer || !session.objects?.some(entry => entry.id === "a"));
    assert.deepEqual(afterRemoval[0], old, "externally removed window must expose geography again");
    assert.deepEqual(pick.roots, []);
    assert.ok(!afterEvents.includes("root:a"));
    assert.deepEqual(removedPixel[0], [32, 48, 64, 255]);
  });
  await check("transparency-and-legacy", async () => {
    await call("clear");
    await call("add", { ...pairOptions("rectangle", false), layerOrder: undefined, edge: undefined });
    await call("add", { ...pairOptions("icon", true), layerOrder: -25, hole: true, color: "rgba(255,0,0,0.5)" });
    await active();
    const center = [312, 240], translucent = [336, 240];
    const rgba = await pixels(await screenshot("transparent-and-legacy"), [center, translucent]);
    record("alpha", { center, translucent, rgba });
    assert.deepEqual(rgba[0], [0, 0, 182, 255]);
    assert.deepEqual(rgba[1], [128, 0, 91, 255]);
    await picked("transparent-hole", center, ["b"]);
    await picked("semi-transparent", translucent, ["a", "b"]);
  });
  await check("window-scene-modes", async () => {
    await call("clear");
    await call("add", pairOptions("marker", true));
    await call("add", { kind: "window", id: "w", color: "magenta", layerOrder: -10, owner: 1 });
    await active();
    const initial = await call("windowState", "w");
    const bounds = await call("windowBounds");
    const point = [Math.floor(bounds.x + bounds.width / 2), Math.floor(bounds.y + bounds.height / 2)];
    const first = await pixels(await screenshot(), [point]);
    await call("suspend");
    try {
      const scene = await call("mode", "3d");
      const state = await call("windowState", "w");
      record("window-during-3d", { scene, state, bounds: await call("windowBounds") });
      assert.deepEqual(state, initial);
    } finally {
      await call("mode", "2d");
      await call("resume");
    }
    await active();
    const final = await call("windowState", "w");
    const restored = await pixels(await screenshot("window-after-morph"), [point]);
    await call("events");
    await page.mouse.click(...point);
    const events = await call("events");
    record("window-after-morph", { initial, final, point, first, restored, events });
    assert.deepEqual(final, initial);
    assert.deepEqual(restored, first);
    assert.deepEqual(events, ["root:w"]);
  });
  await check("qualification", async () => {
    for (const config of [
      { selectable: undefined, callback: false, eligible: false },
      { selectable: false, callback: true, eligible: false },
      { selectable: true, callback: false, eligible: true },
      { selectable: undefined, callback: true, eligible: true },
    ]) {
      await call("clear");
      await call("add", { ...pairOptions("rectangle", false), layerOrder: -20, edge: undefined });
      await call("add", { ...pairOptions("marker", true), ...config });
      await active();
      const point = [320, 240], expected = config.eligible ? ["a", "b"] : ["b"];
      const result = await call("pick", ...point);
      await call("events");
      await page.mouse.click(...point);
      const events = await call("events");
      record("qualification-sample", { config, result, events });
      assert.deepEqual(result.roots, expected);
      assert.ok(events.includes("service-0:" + expected.join(",")));
      assert.deepEqual(events.filter(event => event.startsWith("root:")),
        config.eligible ? (config.callback ? ["root:a"] : []) : ["root:b"]);
      await call("clear");
      await call("add", { ...pairOptions("rectangle", false), layerOrder: -20, edge: undefined });
      await call("add", { ...pairOptions("marker", true), ...config, layerOrder: undefined });
      await active();
      const legacy = await call("pick", ...point);
      record("legacy-qualification-sample", { config, legacy });
      assert.deepEqual(legacy.roots, config.eligible ? ["b", "a"] : ["b"]);
    }
  });
  for (const [kind, change] of [["icon", "image"], ["label", "text"], ["rectangle", "geometry"],
    ["ring", "ring"], ["marker", "position"]]) await check(kind + "-update", async () => {
    await call("clear");
    await call("add", { ...pairOptions("rectangle", false), edge: undefined, layerOrder: -80 });
    await call("add", { ...pairOptions(kind, true), x: 0 });
    await active();
    const point = [320, 240];
    const before = (await pixels(await screenshot(), [point]))[0];
    await picked(kind + "-before-update", point, ["a", "b"]);
    const members = await call("change", "a", change);
    const phase = change === "text" ? "fallback" : "active";
    assert.equal(await call("settle", phase), true);
    const state = await call("status");
    const after = (await pixels(await screenshot(kind + "-updated"), [point]))[0];
    const pick = await call("pick", ...point);
    await call("events");
    await page.mouse.click(...point);
    const events = await call("events");
    record(kind + "-update-observation", { before, after, members, pick, events, state });
    assert.equal(members.rootPreserved, true);
    assert.notDeepEqual(after, before);
    assert.deepEqual(pick.roots, change === "image" ? ["a", "b"] : ["b"]);
    assert.deepEqual(events.filter(event => event.startsWith("root:")), ["root:" + pick.roots[0]]);
    if (["geometry", "ring"].includes(change)) assert.equal(members.members, 1);
    if (change === "text") assert.ok(state.issues.includes("a:empty-label"));
  });
  await check("asynchronous-destroy-recreate", async () => {
    await call("clear");
    const baseline = await resources();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("**/pending-image.svg", async route => {
      await gate;
      await route.fulfill({ contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="lime"/></svg>' });
    });
    const requested = page.waitForRequest("**/pending-image.svg");
    await call("add", { ...pairOptions("icon", false), url: "/pending-image.svg" });
    await requested;
    const preparing = await call("status");
    try { await call("destroySecondOwner"); } finally { release(); }
    await call("frames", 8);
    const released = await resources();
    record("async-destroy", { preparing, baseline, released });
    assert.equal(preparing.phase, "preparing");
    assert.equal(released.liveWebGL, baseline.liveWebGL);
    await call("secondOwner");
    await call("add", pairOptions("svg", false));
    await active();
    await picked("recreated-svg", [330, 240], ["b"]);
  });
  await check("mixed-owner-recreation", async () => {
    await call("clear");
    const before = await resources();
    for (let round = 0; round < 2; round++) {
      for (const [index, kind] of [...types, "window"].entries()) {
        await call("add", { ...pairOptions(kind, index % 2 === 0), id: kind, layerOrder: index });
      }
      await active();
      const running = await resources();
      await call("destroySecondOwner");
      await active();
      const survivors = (await call("status")).objects.map(object => object.id);
      await call("clear");
      await call("frames", 8);
      const after = await resources();
      record("mixed-owner-cleanup", { round, before, running, survivors, after });
      assert.deepEqual(survivors.sort(), types.filter((_, index) => index % 2 === 0).sort());
      assert.equal(after.windowCount, 0);
      assert.equal(after.attachedCanvas, before.attachedCanvas);
      assert.equal(after.liveWebGL, before.liveWebGL);
      await call("secondOwner");
      const recreated = await resources();
      record("recreated-owner-resources", { round, recreated });
      assert.deepEqual(recreated.listeners, before.listeners);
    }
  });
}

const sample = (values, p) => {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.ceil(p * sorted.length) - 1] ?? null;
};
function summary(run) {
  const { frames, renderMs, operationMs, ...data } = run;
  return { ...data, frameCount: frames.length, p50: sample(frames, .5), p95: sample(frames, .95),
    max: sample(frames, 1), mainRenderP95: sample(renderMs, .95), updateP95: sample(operationMs, .95),
    rawFrameMs: frames, rawMainRenderMs: renderMs, rawOperationMs: operationMs };
}

async function capacity() {
  const matrix = [
    { count: 1, layers: 1, kinds: ["icon"] },
    { count: 18, layers: 1, kinds: ["icon"] },
    { count: 18, layers: 18, kinds: ["icon"] },
    { count: 18, layers: 1, kinds: ["icon", "label", "polygon"] },
    { count: 18, layers: 18, kinds: ["icon", "label", "polygon", ...types.filter(kind => !["icon", "label", "polygon"].includes(kind))] },
    { count: 72, layers: 36, kinds: ["icon", "label", "polygon", ...types.filter(kind => !["icon", "label", "polygon"].includes(kind))] },
    { count: 108, layers: 108, kinds: ["icon", "label", "polygon", ...types.filter(kind => !["icon", "label", "polygon"].includes(kind))] },
    { count: 144, layers: 144, kinds: ["icon", "label", "polygon", ...types.filter(kind => !["icon", "label", "polygon"].includes(kind))] },
  ];
  record("idle", summary(await call("measure", 1600, 0, false)));
  await call("add", { ...pairOptions("marker", true), layerOrder: 0 });
  await active();
  await call("clear");
  await call("frames", 8);
  record("empty-session-baseline", await resources());
  for (const config of matrix) await check(`load-${config.count}-${config.layers}-${config.kinds.length}`, async () => {
    const { count, layers, kinds } = config;
    await call("clear");
    await call("frames", 4);
    const before = await resources();
    const start = performance.now();
    for (let i = 0; i < count; i++) await call("add", { id: "load-" + i, color: i % 2 ? "blue" : "red",
      kind: kinds[i % kinds.length], layerOrder: (i % layers) - 10,
      x: ((i % 9) - 4) * .00027, y: ((Math.floor(i / 9) % 7) - 3) * .00022 });
    const phaseBeforeWait = (await call("status")).phase;
    const ready = await call("settle", "active", 40000);
    const elapsed = performance.now() - start;
    const during = await resources();
    const state = await call("status");
    const runs = [];
    if (ready) {
      const loads = [[0, false], [2, false], [12, false]];
      if (kinds.length > 1) loads.push([2, true], [12, true]);
      for (const [hz, content] of loads) {
        const beforeRun = await resources();
        const run = summary(await call("measure", 1800, hz, content));
        const drainStart = performance.now();
        const recovered = await call("settle", "active", 25000);
        runs.push({ hz, content, ...run, captureDelta: run.captures - beforeRun.captures,
          afterDrain: { recovered, elapsedMs: performance.now() - drainStart, ...await resources() } });
      }
    }
    await call("clear");
    await call("frames", 8);
    const after = await resources();
    record("load", { ...config, ready, elapsed, phaseBeforeWait, before, during, runs, after,
      phase: state.phase, reason: state.reason, guarantees: state.guarantees, issues: state.issues });
    assert.equal(after.liveWebGL, before.liveWebGL);
    assert.equal(after.attachedCanvas, before.attachedCanvas);
    assert.deepEqual(after.listeners, before.listeners);
    assert.equal(state.guarantees.crossLayer, ready, "reported guarantee must reflect initial readiness");
    assert.ok(runs.every(run => run.afterDrain.recovered), "ordering must recover after updates stop");
  });
  await check("webgl-denied", async () => {
    await page.evaluate(() => { window.rejectWebGL = true; });
    try {
      await call("add", { ...pairOptions("marker", true), layerOrder: 0 });
      const reached = await call("settle", "fallback", 5000);
      const fallback = await call("status");
      record("webgl-fallback", { reached, fallback, resources: await resources() });
      assert.equal(reached, true);
      assert.ok(fallback.issues.some(issue => issue.startsWith("prepare-failed:")));
      assert.equal(fallback.guarantees.crossLayer, false);
      assert.equal(fallback.guarantees.sharedSlots, false);
      assert.equal(fallback.guarantees.hitCompleteness, "native-limited");
    } finally {
      await page.evaluate(() => { window.rejectWebGL = false; });
    }
    await call("clear");
    await call("add", { ...pairOptions("marker", true), layerOrder: 0 });
    await active();
    record("webgl-recovered", await call("status"));
  });
}

try {
  await mkdir(evidence, { recursive: true });
  await page.goto(baseUrl + "/playground/ordering/mixed-acceptance/index.html");
  await page.waitForFunction(() => window.mixedAcceptance);
  report.cesium = await page.evaluate(() => window.mixedAcceptance.cesiumVersion);
  await call("frames", 10);
  record("baseline", await resources());
  await (suite === "capacity" ? capacity() : mixed());
  await call("destroy");
  record("destroy", await resources());
} finally {
  await writeFile(new URL((filter ? suite + "-" + filter : suite) + ".json", evidence), JSON.stringify(report, null, 2) + "\n");
  await browser.close();
}
const failed = report.records.filter(entry => entry.value?.result === "fail").length;
console.log(`${suite}: ${report.records.length} records, ${failed} failed cases, ${report.errors.length} page errors`);
if (failed || report.errors.length) process.exitCode = 1;
