import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const [playwright = "playwright", executablePath, baseUrl = "http://127.0.0.1:7898", output] = process.argv.slice(2);
const evidence = new URL(output ?? "../playground/ordering/shared-viewer/evidence/", import.meta.url);
const { chromium } = createRequire(import.meta.url)(playwright);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true, args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const result = { browser: browser.version(), viewport: [640, 480], dpr: 1, scenarios: [], errors: [] };
page.on("pageerror", error => result.errors.push(error.message));
await page.addInitScript(() => {
  const getContext = HTMLCanvasElement.prototype.getContext;
  window.contexts = new Set();
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    if (kind.startsWith("webgl") && window.rejectWebGL) return null;
    const context = getContext.call(this, kind, ...args);
    if (context && kind.startsWith("webgl")) window.contexts.add(context);
    return context;
  };
  const drawImage = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
    if (window.rejectWorkerRead && [...window.contexts].slice(1)
      .some(context => context.canvas === source && !context.isContextLost())) {
      throw new Error("test: auxiliary capture rejected");
    }
    return drawImage.call(this, source, ...args);
  };
});

const call = (method, ...args) => page.evaluate(({ method, args }) => window.sharedViewer[method](...args), { method, args });
const record = (name, value) => result.scenarios.push({ name, value });
const center = [320, 240];
const red = [255, 0, 0], blue = [0, 0, 255], lime = [0, 255, 0], yellow = [255, 255, 0];
const loadState = async () => ({
  ...await call("counts"),
  ...await page.evaluate(() => ({
    webgl: [...window.contexts].filter(context => !context.isContextLost()).length,
    detachedWebgl: [...window.contexts].filter(context => !context.isContextLost() && !context.canvas.isConnected).length,
  })),
});

async function resources(name) {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 8; frame++) await new Promise(requestAnimationFrame);
  });
  const state = await loadState();
  const observed = await page.evaluate(() => ({
    contextsCreated: window.contexts.size,
    contextsLost: [...window.contexts].filter(context => context.isContextLost()).length,
  }));
  record(name, { ...state, ...observed });
  return state;
}

async function screenshot(name, rgb, border = false) {
  const screenshot = await page.screenshot();
  await writeFile(new URL(name + ".png", evidence), screenshot);
  const pixels = await page.evaluate(async url => {
    const image = await createImageBitmap(await (await fetch(url)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    image.close();
    const row = Array.from(context.getImageData(230, 240, 180, 1).data);
    const edge = row.findIndex((value, i) =>
      i % 4 === 0 && value === 0 && row[i + 1] === 255 && row[i + 2] === 0);
    return { center: row.slice(90 * 4, 91 * 4), border: edge < 0 ? null : edge / 4 + 230 };
  }, "data:image/png;base64," + screenshot.toString("base64"));
  record(name, pixels);
  assert.deepEqual(pixels.center, [...rgb, 255], name);
  if (border) assert.ok(pixels.border >= 240 && pixels.border <= 290, name);
}

async function click(name, expected) {
  await call("events");
  await page.mouse.click(...center);
  const events = await call("events");
  record(name, events);
  assert.deepEqual(events.sort(), [...expected].sort(), name);
}

try {
  await page.goto(baseUrl + "/playground/ordering/shared-viewer/index.html");
  await page.waitForFunction(() => window.sharedViewer);
  result.cesium = await page.evaluate(() => window.sharedViewer.cesiumVersion);
  const bare = await resources("viewer-baseline");
  await call("attachExternal");
  const base = await resources("external-session-baseline");
  assert.equal(base.webgl, 1);
  for (const reverse of [false, true]) {
    await call("create", "a");
    await call("create", "b");
    await call("create", "old");
    await call("rectangle", "old", "native", "black");
    if (reverse) {
      await call("rectangle", "b", "rect", "blue", -2, "lime");
      await call("icon", "a", "icon", "red", -1);
    } else {
      await call("icon", "a", "icon", "red", -1);
      await call("rectangle", "b", "rect", "blue", -2, "lime");
    }
    await call("settle", "a");
    const active = await resources(`active-${reverse}`);
    assert.equal(active.webgl, base.webgl + 1);
    assert.equal(active.canvas, base.canvas + 2); // ten-slot output and worker
    await screenshot(`negative-layer-${reverse}`, red);
    const initial = await call("picks", "old");
    record(`ordered-candidates-${reverse}`, initial);
    assert.deepEqual(initial, [{ id: "icon", layer: -1 }, { id: "rect", layer: -2 }, { id: "external", layer: 119 }, { id: "native", layer: undefined }]);
    await click(`one-owner-${reverse}`, ["planes:external", "a:icon,rect,external,native", "b:icon,rect,external,native",
      "old:icon,rect,external,native", "click:icon"]);
    await call("order", "b", "rect", -1, 100);
    await call("settle", "b");
    await screenshot(`shared-slot-${reverse}`, reverse ? red : blue, true);
    await click(`same-slot-priority-${reverse}`, ["planes:external", "a:rect,icon,external,native", "b:rect,icon,external,native",
      "old:rect,icon,external,native", "click:rect"]);
    await call("pause", "reorder", "a");
    await call("order", "b", "rect", -3);
    await call("resume", "reorder");
    await call("settle", "b");
    await screenshot(`reorder-during-pause-${reverse}`, red);
    assert.deepEqual((await call("picks", "a")).slice(0, 2), [{ id: "icon", layer: -1 }, { id: "rect", layer: -3 }]);
    await call("pause", "legacy");
    await call("pause", "service", "a");
    assert.equal((await call("status", "b")).reason, "suspended");
    await click(`paused-${reverse}`, []);
    await call("order", "b", "rect", 70);
    await call("resume", reverse ? "service" : "legacy");
    assert.equal((await call("status", "b")).reason, "suspended");
    if (reverse) {
      await call("destroy", "a");
      assert.equal((await call("status", "b")).reason, "suspended");
      await call("resume", "legacy");
    } else {
      await call("destroy", "a");
      await call("resume", "service");
    }
    await call("settle", "b");
    await screenshot(`survivor-${reverse}`, blue);
    await call("removeEntity", "rect");
    await call("settle", "b", "fallback", "rect");
    await screenshot(`external-plane-${reverse}`, yellow);
    await click(`external-winner-${reverse}`, ["planes:external", "b:external,native", "old:external,native"]);
    await call("removeInstance", "b", "rect");
    await call("destroy", "b");
    await call("destroy", "old");
    assert.deepEqual(await resources(`clean-${reverse}`), base);
    assert.deepEqual(await call("externalState"), { source: true, registered: ["external"], image: true, restoredShow: false });
  }

  await call("detachExternal");
  assert.deepEqual(await call("externalState"), { source: true, registered: [], image: true, restoredShow: true });
  await call("removeEntity", "external");
  await call("destroyExternalSession");
  assert.deepEqual(await resources("legacy-session-released"), bare);

  await call("create", "a");
  await call("create", "old");
  await call("rectangle", "old", "native", "blue");
  await call("icon", "a", "hole", "red", -1, undefined, true);
  await call("settle", "a");
  await screenshot("transparent-center-reveals-native", blue);
  await click("transparent-center-clicks-native-owner", ["a:native", "old:native", "click:native"]);
  await call("destroy", "a");
  await call("destroy", "old");

  await call("create", "a");
  await page.evaluate(() => { window.rejectWebGL = true; });
  await call("icon", "a", "initial", "red", 0);
  const resourceFailure = await call("settle", "a", "fallback");
  record("renderer-preparation-failed", resourceFailure);
  assert.match(resourceFailure.issues.join(), /prepare-failed/);
  assert.equal((await resources("failed-worker-cleanup")).canvas, bare.canvas);
  await page.evaluate(() => { window.rejectWebGL = false; });
  await call("removeInstance", "a", "initial");
  await call("destroy", "a");
  assert.deepEqual(await resources("after-renderer-failure"), bare);

  await page.route("**/t15-invalid.png", route => route.fulfill({ contentType: "image/png", body: "invalid PNG" }));
  await call("create", "a");
  await call("create", "b");
  await call("icon", "a", "icon", "red", 0);
  await call("rectangle", "b", "rect", "blue", -1);
  await call("settle", "b");
  const replacementFailure = await call("replace", "a", "icon", "/t15-invalid.png");
  assert.deepEqual(replacementFailure, { result: "prepare", sourcePreserved: true });
  record("failed-replacement", replacementFailure);
  assert.equal((await call("status", "a")).phase, "fallback");
  await screenshot("failed-replacement-preserves-frame", red);
  const replacementUrl = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><path fill="lime" d="M0 0h180v180H0z"/></svg>');
  await page.evaluate(() => { window.rejectWorkerRead = true; });
  const captureFailure = await call("replace", "a", "icon", replacementUrl);
  await page.evaluate(() => { window.rejectWorkerRead = false; });
  assert.deepEqual(captureFailure, { result: "draw", sourcePreserved: true });
  record("decoded-replacement-capture-failed", captureFailure);
  await screenshot("capture-failure-preserves-frame", red);
  await call("icon", "a", "initial-bad-image", "", 100, "/t15-invalid.png");
  assert.equal((await call("settle", "b", "fallback", "initial-bad-image")).objects.find(object => object.id === "rect").phase, "active");
  await call("removeInstance", "a", "initial-bad-image");

  let releaseNetwork, requestStarted;
  const gate = new Promise(resolve => { releaseNetwork = resolve; });
  const started = new Promise(resolve => { requestStarted = resolve; });
  await page.route("**/t15-late.svg", async route => {
    requestStarted();
    await gate;
    await route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><path fill="lime" d="M0 0h180v180H0z"/></svg>' });
  });
  const pending = call("replace", "a", "icon", "/t15-late.svg");
  await started;
  const pendingState = await call("status", "a");
  record("pending-replacement", pendingState);
  assert.equal(pendingState.phase, "preparing");
  await call("destroy", "a");
  assert.deepEqual(await pending, { result: "detached", sourcePreserved: true });
  releaseNetwork();
  await call("order", "b", "rect", 99);
  await call("settle", "b");
  await screenshot("late-image-cannot-replace-survivor", blue);
  await call("clear", "b");
  assert.equal((await resources("detached-but-source-owned")).canvas, 1);
  await call("destroy", "b");
  assert.deepEqual(await resources("after-image-failures"), bare);

  let releaseInitial, initialRequestStarted;
  const initialGate = new Promise(resolve => { releaseInitial = resolve; });
  const initialStarted = new Promise(resolve => { initialRequestStarted = resolve; });
  await page.route("**/t15-late-initial.svg", async route => {
    initialRequestStarted();
    await initialGate;
    await route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path fill="lime" d="M0 0h20v20H0z"/></svg>' });
  });
  await call("create", "a");
  await call("icon", "a", "late", "", 50, "/t15-late-initial.svg");
  await initialStarted;
  record("pending-initial-icon", await call("settle", "a", "preparing"));
  await call("destroy", "a");
  releaseInitial();
  assert.deepEqual(await resources("after-late-initial-image"), bare);

  await call("create", "new");
  await call("icon", "new", "icon", "red", 0);
  await call("settle", "new");
  await screenshot("recreated-on-original-viewer", red);
  await click("recreated-click", ["new:icon", "click:icon"]);
  await call("destroy", "new");
  assert.deepEqual(await resources("final-viewer-baseline"), bare);
  const attachedCanvases = await call("finish");
  record("viewer-destroyed", { attachedCanvases });
  assert.equal(attachedCanvases, 0);
  assert.deepEqual(result.errors, []);
  result.pass = true;
} catch (error) {
  result.pass = false;
  result.failure = String(error.stack ?? error);
  throw error;
} finally {
  await writeFile(new URL("results.json", evidence), JSON.stringify(result, null, 2) + "\n");
  await browser.close();
}
