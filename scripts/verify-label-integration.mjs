import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { screenshotPixels } from "./ordering-png.mjs";

const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7896",
  fontPath = "C:/Windows/Fonts/arialbd.ttf"] = process.argv.slice(2);
const fontFile = await readFile(fontPath);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const evidence = new URL("../playground/ordering/label-integration/evidence/", import.meta.url);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
await page.route("**/ticket-t06-font.ttf", async route => {
  await new Promise(resolve => setTimeout(resolve, 300));
  await route.fulfill({ contentType: "font/ttf", body: fontFile });
});
const results = { environment: { browser: browser.version(), width: 640, height: 480, dpr: 1 }, checks: [], sources: [], errors: [] };
const reads = [];
page.on("pageerror", error => results.errors.push(String(error)));
page.on("response", response => {
  const { pathname } = new URL(response.url());
  if (pathname.endsWith(".ts") && pathname.startsWith("/src/")) {
    reads.push(response.body().then(bytes => {
      results.sources.push({ path: decodeURI(pathname), sha256: createHash("sha256").update(bytes).digest("hex") });
    }));
  }
});
const call = (method, ...args) => page.evaluate(({ method, args }) => window.labelIntegration[method](...args), { method, args });
const yellow = [255, 255, 0], cyan = [0, 255, 255], blue = [0, 0, 255], white = [255, 255, 255], green = [0, 255, 0];
const matches = (pixel, color) => color.every((value, i) => Math.abs(pixel[i] - value) <= 5);
async function screen(name) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const bytes = await page.screenshot();
  await writeFile(new URL(name + ".png", evidence), bytes);
  return screenshotPixels(bytes);
}
function find(screen, color, bounds = [292, 215, 348, 265]) {
  for (let y = bounds[1]; y <= bounds[3]; y++) for (let x = bounds[0]; x <= bounds[2]; x++) {
    if (matches(screen.pixel(x, y), color)) return [x, y];
  }
  assert.fail("Missing " + color + " within " + bounds);
}
const center = [320, 240];
async function click(location, first) {
  const pick = await call("pick", ...location);
  const before = await call("report");
  assert.equal(new Set(pick.roots).size, pick.roots.length);
  assert.equal(pick.roots[0], first);
  await page.mouse.click(...location);
  const report = await call("report");
  assert.deepEqual(report.clicks.at(-1), pick.roots);
  assert.equal(report.selected, before.selected === first ? null : first);
  if (first === "label") assert.equal(report.callbacks.at(-1), "label");
  return pick;
}

try {
  await page.goto(baseUrl + "/playground/ordering/label-integration/index.html");
  await page.waitForFunction(() => window.labelIntegration, null, { timeout: 45000 });
  let glyph;
  for (const reverse of [false, true]) {
    for (const [layer, same, first] of [[3, false, "label"], [-1, false, "marker"], [0, true, "marker"]]) {
      const name = "mixed-" + layer + "-" + reverse;
      const state = await call("setup", layer, same, reverse);
      assert.equal(state.preparing.phase, "preparing");
      assert.equal(state.status.phase, "active");
      assert.ok(Math.abs(state.height - 123) < 0.01);
      const pixels = await screen(name);
      if (layer === 3) glyph = find(pixels, yellow);
      assert.ok(matches(pixels.pixel(...glyph), layer < 0 ? cyan : yellow));
      if (layer >= 0) find(pixels, green);
      assert.ok(matches(pixels.pixel(...center), cyan));
      if (!reverse && layer === 3) {
        assert.ok(matches(pixels.pixel(365, 207), [255, 0, 255]));
        assert.ok(matches(pixels.pixel(380, 240), blue));
        assert.ok(matches(pixels.pixel(240, 240), [255, 0, 0]));
        const svgPixel = await click([365, 207], "icon");
        assert.ok(svgPixel.roots.includes("svg"));
        results.underlying = {
          svgPixel, icon: await click([380, 240], "icon"),
          rectangle: await click([240, 240], "rectangle"),
        };
        assert.equal(state.status.guarantees.hitCompleteness, "complete");
        assert.equal(state.center.completeness, "native-limited");
      }
      const solid = await click(glyph, first);
      const hole = await click(center, "marker");
      assert.equal(hole.roots.includes("label"), false);
      results.checks.push({ name, state, point: glyph, rgb: pixels.pixel(...glyph), solid, hole });
    }
  }
  const priority = await call("priority");
  assert.equal(priority.status.phase, "active");
  assert.ok(matches((await screen("priority")).pixel(...glyph), yellow));
  results.priority = await click(glyph, "label");
  await call("eligible", false);
  assert.ok(matches((await screen("ineligible")).pixel(...glyph), yellow));
  results.ineligible = await click(glyph, "marker");
  await call("eligible", true);
  await call("order", -4);
  assert.ok(matches((await screen("reordered")).pixel(...glyph), cyan));
  results.reordered = await click(glyph, "marker");
  for (const reverse of [false, true]) {
    await call("registrationOrder", reverse);
    const pixels = await screen("registration-" + reverse);
    assert.ok(matches(pixels.pixel(...glyph), reverse ? yellow : green));
    const picked = await click(glyph, "label-0");
    assert.deepEqual(picked.roots, ["label-0", "label-1"]);
    results.checks.push({ name: "registration-" + reverse, picked, color: pixels.pixel(...glyph) });
  }

  await call("setup", -8, false, true, true);
  const legacy = await screen("legacy");
  assert.ok(matches(legacy.pixel(...glyph), yellow));
  assert.ok(matches(legacy.pixel(...center), blue));
  assert.deepEqual((await click(glyph, "label")).roots, ["label", "icon"]);
  results.legacy = await click(center, "icon");

  await call("setup");
  const failed = await call("prepareFailure");
  assert.ok(failed.sameGraphics && failed.samePosition);
  assert.equal(failed.preparing.status.phase, "preparing");
  assert.equal(failed.text, "O");
  const failedObject = failed.status.objects.find(object => object.id === "label");
  assert.ok(failedObject.reasons.includes("prepare-failed:label-font-load-failed"));
  assert.equal(failedObject.effective.layerOrder, 3);
  assert.ok(matches((await screen("rollback")).pixel(...glyph), yellow));
  results.failure = { ...failed, pick: await click(glyph, "label") };
  await call("setup");
  const drawFailure = await call("drawFailure");
  assert.ok(drawFailure.injected && drawFailure.sameText);
  assert.equal(drawFailure.text, "O");
  assert.ok(drawFailure.status.objects.find(object => object.id === "label").reasons.includes("draw-failed"));
  assert.ok(matches((await screen("draw-rollback")).pixel(...glyph), yellow));
  results.drawFailure = { ...drawFailure, pick: await click(glyph, "label") };
  const empty = await call("setText", "", "fallback");
  const emptyObject = empty.status.objects.find(object => object.id === "label");
  assert.deepEqual(emptyObject.reasons, ["empty-label"]);
  assert.equal(emptyObject.effective, undefined);
  assert.ok(matches((await screen("empty")).pixel(...glyph), cyan));
  results.empty = { ...empty, pick: await click(glyph, "marker") };
  const controlOnly = await call("setText", "\u00ad", "fallback");
  assert.deepEqual(controlOnly.status.objects.find(object => object.id === "label").reasons, ["empty-label"]);
  await call("whitespaceBackground");
  const whitespace = await screen("whitespace-background");
  assert.ok(matches(whitespace.pixel(...center), blue));
  results.whitespaceBackground = await click(center, "label");
  await call("graphicsVisible", false);
  assert.ok(matches((await screen("graphics-hidden")).pixel(...center), cyan));
  assert.ok(!(await call("pick", ...center)).roots.includes("label"));
  await call("graphicsVisible", true);

  await call("setup");
  const css = await call("cssFont");
  assert.equal(css.font, "var(--label-font)");
  assert.ok(matches((await screen("css-font")).pixel(...glyph), yellow));
  const unsupported = await call("unsupportedFont");
  assert.ok(unsupported.status.objects.find(object => object.id === "label").reasons
    .includes("prepare-failed:label-font-unsupported-variant"));
  assert.equal(unsupported.font, css.font);
  const loaded = await call("fontFile");
  assert.equal(loaded.preparing.status.phase, "preparing");
  assert.equal(loaded.loadStatus, "loaded");
  assert.ok(matches((await screen("loaded-font")).pixel(...glyph), yellow));
  results.font = { css, loaded };

  await call("setup");
  const clock = await call("clockJump", ...glyph);
  assert.equal(clock.sameProperty, true);
  const clockPixels = await screen("clock-jump");
  const newGlyph = [glyph[0] + 180, glyph[1]];
  assert.ok(matches(clockPixels.pixel(...newGlyph), yellow));
  assert.ok(matches(clockPixels.pixel(...glyph), cyan));
  results.clock = { ...clock, pick: await click(newGlyph, "label") };

  await call("setup", 3, false, false, false, true);
  await click(glyph, "label");
  await call("settled");
  find(await screen("selected"), [255, 0, 255]);
  const selection = await call("selectedFailure");
  assert.equal(selection.selected, null);
  assert.equal(selection.refreshed, true);
  assert.ok(matches((await screen("selection-rollback")).pixel(...glyph), yellow));
  results.selection = selection;

  await call("setup");
  await call("setText", "O");
  const resized = await call("update");
  assert.equal(resized.text, "II\nII");
  assert.equal(resized.font, "italic 32px monospace");
  assert.ok(Math.abs(resized.height - 456) < 0.01);
  const updated = await screen("updated"), bounds = [485, 180, 570, 300];
  const whitePixel = find(updated, white, bounds), background = find(updated, blue, bounds);
  assert.ok(matches(updated.pixel(...glyph), cyan));
  results.updated = { ...resized, whitePixel, background, pick: await click(background, "label") };
  await call("visible", false);
  assert.ok(matches((await screen("hidden")).pixel(...whitePixel), [32, 48, 64]));
  assert.deepEqual((await call("pick", ...whitePixel)).roots, []);
  await call("visible", true);
  assert.ok(matches((await screen("visible")).pixel(...whitePixel), white));
  await call("scaleByDistance");
  assert.notDeepEqual((await screen("distance-scale")).pixel(...whitePixel), white.concat(255));
  await call("distanceHidden");
  assert.deepEqual((await call("pick", ...background)).roots, []);
  assert.ok(matches((await screen("distance-hidden")).pixel(...background), [32, 48, 64]));
  for (const external of [false, true]) {
    await call("setup");
    const removed = await call("removeDuringPreparation", external);
    assert.equal(removed.preparing.status.phase, "preparing");
    assert.ok(!removed.center.roots.includes("label"));
    if (external) assert.deepEqual(removed.status.objects.find(object => object.id === "label").reasons, ["source-removed"]);
    else assert.ok(!removed.ids.includes("label"));
    assert.ok(matches((await screen("removed-" + external)).pixel(...glyph), cyan));
    results.checks.push({ name: "removed-" + external, removed });
  }
  await call("setup");
  const destroyed = await call("removeDuringPreparation", false, true);
  assert.equal(destroyed.preparing.status.phase, "preparing");
  results.remainingCanvases = destroyed.canvases;
  assert.equal(results.remainingCanvases, 0);
  assert.deepEqual(results.errors, []);
  await Promise.all(reads);
  results.pass = true;
} catch (error) {
  results.pass = false;
  results.failure = String(error.stack ?? error);
  throw error;
} finally {
  await writeFile(new URL("results.json", evidence), JSON.stringify(results, null, 2));
  await browser.close();
}
