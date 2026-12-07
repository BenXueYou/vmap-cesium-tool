import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

// Reuse an installed Playwright/browser; never install dependencies in this repo.
const [playwrightPath = "playwright", executablePath, baseUrl = "http://127.0.0.1:7893"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath);
const evidence = path.resolve("playground/ordering/ten-slot-feasibility/evidence");
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const result = { started: new Date().toISOString(), checks: [], measurements: [], errors: [] };
const loadedSources = [];
const pendingSources = [];
page.on("response", response => {
  const url = new URL(response.url());
  if ((url.pathname.startsWith("/src/") || url.pathname.startsWith("/playground/ordering/ten-slot-feasibility/"))
    && url.pathname.endsWith(".ts")) {
    pendingSources.push(response.body().then(bytes => loadedSources.push({
      path: decodeURI(url.pathname), sha256: createHash("sha256").update(bytes).digest("hex"),
    })));
  }
});
page.on("pageerror", error => result.errors.push(String(error)));
await page.addInitScript(() => {
  const original = HTMLCanvasElement.prototype.getContext;
  const contexts = new Set();
  HTMLCanvasElement.prototype.getContext = function (type, ...args) {
    const value = original.call(this, type, ...args);
    if (value && (type === "webgl" || type === "webgl2" || type === "experimental-webgl")) contexts.add(value);
    return value;
  };
  window.tenSlotContexts = () => ({
    created: contexts.size,
    live: [...contexts].filter(gl => !gl.isContextLost()).length,
    lost: [...contexts].filter(gl => gl.isContextLost()).length,
  });
});
async function saveCheck(check, name) {
  for (const [suffix, image] of [["", check.image], ["-reference", check.referenceImage], ["-backdrop", check.backdropImage]]) {
    const filename = path.join(evidence, `${name}${suffix}.png`);
    const bytes = Buffer.from(image.split(",")[1], "base64");
    // An open image preview may prevent Windows overwriting identical evidence.
    // Always compare actual newly rendered bytes; never accept stale, different pixels.
    const previous = await readFile(filename).catch(() => undefined);
    if (!previous?.equals(bytes)) await writeFile(filename, bytes);
  }
  delete check.image;
  delete check.referenceImage;
  delete check.backdropImage;
  result.checks.push(check);
  return check;
}
try {
  await page.goto(`${baseUrl}/playground/ordering/ten-slot-feasibility/index.html`);
  await page.waitForFunction(() => window.tenSlotExperiment?.ready, null, { timeout: 30000 });
  result.environment = await page.evaluate(() => window.tenSlotExperiment.environment());
  for (const scenario of ["icon-above", "icon-below", "geometry-layers", "shared-borders", "overflow"]) {
    for (const reverse of [false, true]) {
      const check = await saveCheck(await page.evaluate(({ scenario, reverse }) =>
        window.tenSlotExperiment.verify(scenario, reverse), { scenario, reverse }), `${scenario}-${reverse ? "reverse" : "forward"}`);
      assert.equal(check.pass, true, JSON.stringify(check));
    }
  }
  for (const alpha of [0, 0.2, 1]) {
    const check = await saveCheck(await page.evaluate(alpha =>
      window.tenSlotExperiment.verify("icon-above", false, alpha), alpha), `alpha-${alpha}`);
    assert.equal(check.pass, true, JSON.stringify(check));
  }
  const direct = await saveCheck(await page.evaluate(() =>
    window.tenSlotExperiment.verify("icon-above", false, 0.5, "direct")), "direct-transparent");
  result.directTransparentPass = direct.pass; // An alternative under evaluation; failure is evidence.
  await page.screenshot({ path: path.join(evidence, "direct-transparent-screen.png") });
  for (const layers of [1, 4, 12]) {
    for (const mode of ["idle", "redraw", "camera"]) {
      const measured = await page.evaluate(({ layers, mode }) =>
        window.tenSlotExperiment.measure(layers, mode), { layers, mode });
      measured.contexts = await page.evaluate(() => window.tenSlotContexts());
      result.measurements.push(measured);
      assert.equal(measured.visible, "visible");
      assert.equal(measured.contexts.live, 2, "Logical layers must not allocate more WebGL contexts");
    }
  }
  result.cleanup = await page.evaluate(() => window.tenSlotExperiment.cleanup());
  result.finalContexts = await page.evaluate(() => window.tenSlotContexts());
  assert.equal(result.cleanup.afterDestroy.viewersDestroyed, true);
  assert.deepEqual(result.cleanup.afterDestroy.contextsLost, [true, true]);
  assert.equal(result.cleanup.recreatedPass, true);
  assert.equal(result.cleanup.finalResources.attachedCanvases, 0);
  assert.equal(result.cleanup.finalResources.fixtureCanvases, 0);
  assert.equal(result.cleanup.finalResources.totalCanvases, 0);
  assert.equal(result.finalContexts.live, 0);
  // A fresh page independently reproduces OIT failure without consuming extra live contexts.
  await page.goto(`${baseUrl}/playground/ordering/ten-slot-feasibility/index.html?oit=1`);
  await page.waitForFunction(() => window.tenSlotExperiment?.ready);
  const oit = await saveCheck(await page.evaluate(() =>
    window.tenSlotExperiment.verify("icon-above")), "oit-failure");
  result.oitPass = oit.pass;
  result.oitCleanup = await page.evaluate(() => window.tenSlotExperiment.cleanup());
  result.oitFinalContexts = await page.evaluate(() => window.tenSlotContexts());
  assert.deepEqual(result.errors, []);
  result.pass = true;
} catch (error) {
  result.pass = false;
  result.failure = String(error.stack);
  process.exitCode = 1;
} finally {
  await page.screenshot({ path: path.join(evidence, result.pass ? "cleanup-screen.png" : "failure.png") }).catch(() => {});
  await Promise.allSettled(pendingSources);
  result.loadedSources = loadedSources;
  await writeFile(path.join(evidence, "results.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
}
