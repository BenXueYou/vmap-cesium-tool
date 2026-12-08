import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const [playwright = "playwright", executablePath, baseUrl = "http://127.0.0.1:7898", output] = process.argv.slice(2);
const evidence = new URL(output ?? "../playground/ordering/info-window-layer/evidence/", import.meta.url);
const { chromium } = createRequire(import.meta.url)(playwright);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const result = { browser: browser.version(), viewport: [640, 480], dpr: 1, scenarios: [], errors: [] };
page.on("pageerror", error => result.errors.push(error.message));
const call = (method, ...args) => page.evaluate(({ method, args }) => window.windowLayer[method](...args), { method, args });

async function pixel(name, point, rgb) {
  const screenshot = await page.screenshot();
  const rgba = await page.evaluate(async ({ url, point }) => {
    const image = await createImageBitmap(await (await fetch(url)).blob());
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    context.drawImage(image, -point[0], -point[1]);
    image.close();
    return [...context.getImageData(0, 0, 1, 1).data];
  }, { url: "data:image/png;base64," + screenshot.toString("base64"), point });
  assert.deepEqual(rgba, [...rgb, 255], name);
  await writeFile(new URL(name + ".png", evidence), screenshot);
  result.scenarios.push({ name, point, rgba });
}

async function click(name, point, expected, options) {
  await call("counts");
  await page.mouse.click(...point, options);
  const { events } = await call("counts");
  assert.deepEqual([...events].sort(), [...expected].sort(), name);
  result.scenarios.push({ name, point, events });
}

async function button(id, selector) {
  const { left, right, top, bottom } = await call("bounds", id, selector);
  return [Math.round((left + right) / 2), Math.round((top + bottom) / 2)];
}

const red = [255, 0, 0], lime = [0, 255, 0], blue = [0, 0, 255], yellow = [255, 255, 0];
const overlap = [320, 225], crossLayer = [320, 265], outside = [500, 250];
const uncovered = ["map", "pick:rectangle", "rectangle", "container"];

try {
  await page.goto(baseUrl + "/playground/ordering/info-window-layer/index.html");
  await page.waitForFunction(() => window.windowLayer);
  await call("addWindow", "new", 0, "red", -1);
  await call("addWindow", "legacy", 0, "lime");
  await call("settle");
  await pixel("negative-above-later-legacy", [320, 260], red);
  await click("negative-receives-click", [320, 260], ["window:new"]);

  for (const reverse of [false, true]) {
    await call("reset");
    const additions = [
      ["addRectangle"], ["addWindow", "legacy", -75, "yellow"], ["addWindow", "new", 30, "red", -1],
    ];
    for (const [method, ...args] of reverse ? additions.reverse() : additions) await call(method, ...args);
    await call("settle");
    assert.deepEqual(await call("geographicEntries"), ["rectangle"]);
    await pixel(`mixed-legacy-${reverse}`, [200, 260], yellow);
    await pixel(`mixed-ordered-${reverse}`, [285, 260], red);
    await click(`mixed-legacy-click-${reverse}`, [200, 260], ["window:legacy"]);
    await click(`mixed-window-click-${reverse}`, [285, 260], ["window:new"]);
    await pixel(`mixed-outside-${reverse}`, outside, blue);
    await click(`mixed-map-click-${reverse}`, outside, uncovered);
    assert.equal(await call("order", "rectangle", 900719925474098), true);
    await call("settle");
    await pixel(`mixed-geography-layer-update-${reverse}`, [285, 260], red);
    await pixel(`mixed-geography-still-visible-${reverse}`, outside, blue);
  }

  for (const reverse of [false, true]) {
    await call("reset");
    const entries = [["a", -52, "red", -1, 500], ["b", 52, "lime", -1, -500]];
    for (const entry of reverse ? entries.reverse() : entries) await call("addWindow", ...entry);
    await call("settle");
    await pixel(`same-layer-initial-${reverse}`, overlap, reverse ? red : lime);
  }

  await call("reset");
  const baseline = await call("counts");
  await call("addWindow", "a", -52, "red", -1, 500);
  await call("addWindow", "b", 52, "lime", -1, -500);
  await call("addWindow", "high", 0, "yellow", 0, 0, -120);
  await call("settle");
  const aOrder = await call("status", "a");
  await call("stopContentClick", "a");
  await click("content-that-stops-bubbling", await button("a", ".cesium-info-window-content button"), ["content:a"]);
  await pixel("same-layer-a-raised", overlap, red);
  await pixel("higher-layer-stays-on-top", crossLayer, yellow);
  assert.deepEqual(await call("status", "a"), aOrder);
  await click("content-b", await button("b", ".cesium-info-window-content button"), ["content:b", "window:b"]);
  await pixel("same-layer-b-raised", overlap, lime);
  assert.equal(await call("priority", "a", 1000), true);
  await pixel("priority-does-not-raise", overlap, lime);
  assert.equal((await call("status", "a")).pickPriority, 1000);

  assert.equal(await call("order", "a", 1, 10), true);
  await pixel("window-layer-update", crossLayer, red);
  const updatedOrder = await call("status", "a");
  const oldBounds = await call("bounds", "a");
  const oldPosition = await call("getPosition", "a");
  assert.equal(await call("order", "a", 0.5, 99), false);
  assert.equal(await call("change", "a", { layerOrder: 0.5, content: "Rejected", width: 10, show: false }), false);
  assert.deepEqual(await call("status", "a"), updatedOrder);
  assert.deepEqual(await call("bounds", "a"), oldBounds);
  assert.equal(await call("content", "a"), "a");
  assert.equal(await call("visible", "a"), true);
  await assert.rejects(call("change", "a", { layerOrder: 8, content: "Rejected", backgroundColor: "black", style: { length: 1 } }), /length/);
  assert.equal(await call("rejectedLateUpdate", "a"), true);
  assert.deepEqual(await call("status", "a"), updatedOrder);
  assert.deepEqual(await call("bounds", "a"), oldBounds);
  assert.deepEqual(await call("getPosition", "a"), oldPosition);
  assert.equal(await call("content", "a"), "a");
  await pixel("failed-order-keeps-window", crossLayer, red);
  result.scenarios.push({ name: "failed-update-retains-order-and-position", order: updatedOrder, position: oldPosition });
  assert.equal(await call("change", "a", { content: "<strong>Updated</strong>", backgroundColor: "magenta", style: { zIndex: "-10" } }), true);
  assert.equal(await call("content", "a"), "Updated");
  await pixel("updated-content-and-style", crossLayer, [255, 0, 255]);
  await call("position", "a", 119.9995);
  assert.ok((await call("bounds", "a")).left < oldBounds.left);
  await pixel("moved-window", crossLayer, yellow);

  await call("addRectangle");
  await call("settle");
  await click("close-button-blocks-map", await button("high", ".cesium-info-window-close"), ["close:high"]);
  assert.equal(await call("visible", "high"), false);
  await pixel("close-reveals-window", crossLayer, lime);
  await call("show", "high");
  await pixel("show-restores-layer", crossLayer, yellow);
  await click("contextmenu-contract", crossLayer, ["contextmenu"], { button: "right" });
  assert.equal(await call("change", "high", { show: false }), true);
  await pixel("hide-reveals-window", crossLayer, lime);
  assert.equal(await call("change", "high", { show: true, style: { pointerEvents: "none" } }), true);
  await click("pointer-events-none-passes-through", [365, 330], uncovered);

  const beforeInvalid = await call("counts");
  await assert.rejects(call("addWindow", "invalid", 0, "red", 0.5), /layerOrder/);
  await assert.rejects(call("addWindow", "a", 0, "red", 0), /a/);
  assert.equal(await call("duplicateWithExistingContent", "b"), true);
  assert.deepEqual(await call("counts"), beforeInvalid);
  await call("remove", "a");
  assert.equal((await call("status", "a")).phase, "removed");
  const afterRemove = await call("counts");
  assert.ok(!afterRemove.ids.includes("a") && !afterRemove.entities.includes("a"));
  for (const key of ["dom", "postRender", "moveStart", "moveEnd"]) assert.equal(afterRemove[key], beforeInvalid[key] - 1);
  assert.deepEqual(afterRemove.events, []);
  await call("reset");
  assert.deepEqual(await call("counts"), baseline);
  result.scenarios.push({ name: "failure-and-direct-removal", baseline, beforeInvalid, afterRemove });

  for (const legacySession of [false, true]) {
    await page.goto(baseUrl + "/playground/ordering/info-window-layer/index.html" + (legacySession ? "?legacy" : ""));
    await page.waitForFunction(() => window.windowLayer);
    const before = await call("counts");
    await call("addWindow", "a", -52, "red");
    await call("addWindow", "b", 52, "lime");
    await call("addWindow", "high", 0, "yellow", -2, 0, -120);
    await call("settle");
    assert.deepEqual(await call("geographicEntries"), []);
    assert.equal((await call("status", "a")).layerOrder, undefined);
    await pixel(`legacy-initial-${legacySession}`, overlap, lime);
    await click(`legacy-a-click-${legacySession}`, [195, 260], ["window:a"]);
    await pixel(`legacy-a-raised-${legacySession}`, overlap, red);
    await pixel(`legacy-stays-below-negative-${legacySession}`, crossLayer, yellow);
    assert.equal(await call("order", "a", -1), true);
    await pixel(`legacy-promotion-${legacySession}`, crossLayer, red);
    await call("destroy");
    const destroyed = await call("counts");
    assert.deepEqual(destroyed.ids, []);
    assert.deepEqual(destroyed.entities, []);
    assert.equal(destroyed.dom, 0);
    assert.equal(destroyed.containerChildren, before.containerChildren);
    for (const key of ["postRender", "moveStart", "moveEnd"]) assert.ok(destroyed[key] <= before[key], key);
    result.scenarios.push({ name: `repeated-service-destroy-${legacySession}`, before, destroyed });
  }

  await page.goto(baseUrl + "/playground/ordering/info-window-layer/index.html?strict");
  await page.waitForFunction(() => window.windowLayer);
  const beforeStrict = await call("counts");
  await call("addWindow", "legacy", 0, "red");
  await call("legacyBillboard");
  await call("settle");
  assert.deepEqual(await call("geographicEntries"), ["legacy-plane"]);
  await pixel("high-legacy-plane-visible", [320, 175], blue);
  await pixel("high-legacy-plane-below-window", [320, 260], red);
  await click("high-legacy-plane-window-click", [320, 260], ["window:legacy"]);
  await call("destroy");
  const afterStrict = await call("counts");
  assert.equal(afterStrict.containerChildren, beforeStrict.containerChildren);
  assert.deepEqual(afterStrict.entities, ["legacy-plane"]);
  assert.deepEqual(afterStrict.ids, []);
  result.scenarios.push({ name: "strict-destroy-preserves-external-entity-and-releases-dom", beforeStrict, afterStrict });

  await page.goto(baseUrl + "/playground/ordering/info-window-layer/index.html");
  await page.waitForFunction(() => window.windowLayer);
  await call("addWindow", "legacy", 0, "red");
  await call("settle");
  await call("applicationUI");
  await pixel("application-ui-above-window", [320, 260], [255, 0, 255]);
  await click("application-ui-click", [320, 260], ["application", "container"]);
  assert.deepEqual(result.errors, []);
  await writeFile(new URL("results.json", evidence), JSON.stringify(result, null, 2) + "\n");
} finally {
  await browser.close();
}
