import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

const [playwright = "playwright", executablePath, baseUrl = "http://127.0.0.1:7902", outputDirectory] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwright);
const browser = await chromium.launch({ executablePath, headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const report = { browser: browser.version(), viewport: [640, 480], dpr: 1, matrix: [], observations: [], pageErrors: [] };
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
  page.on("pageerror", error => report.pageErrors.push(error.message));
  const call = (method, ...args) => page.evaluate(({ method, args }) => window.layerOrderDelivery[method](...args), { method, args });
  const ready = () => page.waitForFunction(() => window.layerOrderDelivery.status()?.phase === "active");
  const pixel = async ({ x, y }) => {
    const png = await page.screenshot();
    return page.evaluate(async ({ url, x, y }) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d");
      const source = await createImageBitmap(await (await fetch(url)).blob());
      context.drawImage(source, x, y, 1, 1, 0, 0, 1, 1);
      source.close();
      return [...context.getImageData(0, 0, 1, 1).data];
    }, { url: "data:image/png;base64," + png.toString("base64"), x, y });
  };
  async function observe(name, point, color, expectedClick, expectedCandidates) {
    await call("frame");
    const actualPixel = await pixel(point);
    const pick = expectedCandidates && await call("pick", point.x, point.y);
    await call("events");
    await page.mouse.click(point.x, point.y);
    const events = await call("events");
    report.observations.push({ name, point, pixel: actualPixel, pick, events });
    assert.deepEqual(actualPixel, color, name + " screenshot");
    if (expectedCandidates) assert.deepEqual(pick, { candidates: expectedCandidates, completeness: "native-limited" });
    assert.deepEqual(events.filter(event => event !== "map"), [expectedClick]);
    if (expectedClick === "window") assert.deepEqual(events, ["window"]);
  }

  await page.goto(new URL("/tests/fixtures/layer-order-delivery/", baseUrl).href);
  await page.waitForFunction(() => !!window.layerOrderDelivery);
  await page.waitForFunction(() => window.layerOrderDelivery.matrix().every(row => row.layerOrder !== undefined));
  report.matrix = await call("matrix");
  assert.equal(report.matrix.length, 20);
  assert.equal(new Set(report.matrix.map(({ entry, kind }) => entry + ":" + kind)).size, 20);
  for (const row of report.matrix) {
    assert.equal(row.original && row.sameClass, true, JSON.stringify(row));
    assert.equal(row.layerOrder, row.kind === "marker" ? 0 : -1);
    assert.equal(row.pickPriority, 0);
    assert.equal(row.kind === "window" ? row.orderIndex === null : Number.isFinite(row.orderIndex), true);
  }

  assert.deepEqual(await call("startMixed"), { original: true, hasOrdering: false });
  const center = await call("sample");
  const overlap = { x: center.x + 25, y: center.y };
  await page.waitForFunction(() => document.querySelector(".cesium-widget canvas")?.width > 0);
  await observe("old-only", overlap, [255, 0, 0, 255], "old");

  assert.equal(await call("addIcon"), "icon");
  await ready();
  const oldCandidate = { id: "old", layerOrder: null };
  await observe("negative-layer-over-old", overlap, [0, 0, 255, 255], "icon", [{ id: "icon", layerOrder: -1 }, oldCandidate]);
  await observe("transparent-pixel-through", center, [255, 0, 0, 255], "old", [oldCandidate]);
  assert.equal(await call("setOrder", 0), true);
  await ready();
  await observe("original-entity-update", overlap, [0, 0, 255, 255], "icon", [{ id: "icon", layerOrder: 0 }, oldCandidate]);
  await assert.rejects(call("setOrder", 0.5), /layerOrder 必须为安全整数/);
  await observe("failed-order-keeps-committed-state", overlap, [0, 0, 255, 255], "icon", [{ id: "icon", layerOrder: 0 }, oldCandidate]);

  assert.equal(await call("addWindow"), true);
  await page.waitForFunction(({ x, y }) => !!document.elementFromPoint(x, y)?.closest(".delivery-window"), overlap);
  await observe("old-window-over-new-geographic", overlap, [0, 255, 0, 255], "window");
  assert.equal(await call("visible", "window", false), true);
  await page.waitForFunction(({ x, y }) => !document.elementFromPoint(x, y)?.closest(".delivery-window"), overlap);
  await observe("hidden-window-restores-geographic-click", overlap, [0, 0, 255, 255], "icon");
  assert.equal(await call("remove", "icon"), true);
  await observe("removal-restores-old", overlap, [255, 0, 0, 255], "old");
  assert.equal(await call("dispose"), 0);
  assert.deepEqual(report.pageErrors, []);
} catch (error) {
  report.failure = error.stack;
  throw error;
} finally {
  await browser.close();
  const json = JSON.stringify(report, null, 2);
  if (outputDirectory) {
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(join(outputDirectory, "results.json"), json + "\n");
  }
  console.log(json);
}
