import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";

// 使用调用方已安装的 Playwright 和浏览器，不安装额外依赖。
const [playwrightPath, executablePath, baseUrl = "http://127.0.0.1:7891"] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath || "playwright");
const browser = await chromium.launch({ executablePath, headless: true });
const evidence = path.resolve("docs/diagnostics/evidence/ordering-alpha-fix");
await fs.mkdir(evidence, { recursive: true });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${baseUrl}/playground/ordering/alpha.html`);
  await page.waitForFunction(() => window.alphaRegression?.sample().center[0] > 150);
  const native = await page.evaluate(() => window.alphaRegression.sample().center);
  await page.evaluate(() => window.alphaRegression.ordering.setMode("strict-2d"));
  await page.waitForTimeout(1500);
  const strict = await page.evaluate(() => {
    const { center, status } = window.alphaRegression.sample();
    return { center, status };
  });
  console.log(JSON.stringify({ native, strict, errors }, null, 2));
  assert.deepEqual(errors, []);
  assert.equal(strict.status.effective, "strict-2d");
  assert.ok(native.every((value, index) => Math.abs(value - strict.center[index]) <= 3),
    "严格分层填充应与原生颜色一致，不能泛白或丢失透明度");
  for (const [alpha, background, radius] of [
    [0, "#859182", 60], [0.2, "#183048", 60], [0.6, "#ffffff", 72],
    [1, "#000000", 50], [0.6, "#859182", 60],
  ]) {
    const result = await page.evaluate(async ({ alpha, background, radius }) =>
      window.alphaRegression.compare(alpha, background, radius), { alpha, background, radius });
    console.log(JSON.stringify(result));
    results.push(result);
    assert.equal(result.differences, 0, "圆环、填充、轨迹全画面应与原生一致（每通道容差3）");
    assert.ok(Math.abs(result.outputAlpha[0][3] - Math.round(alpha * 255)) <= 2, "填充输出 alpha 应等于材质值");
    assert.equal(result.status.effective, "strict-2d");
  }
  await page.evaluate(() => { window.removeAlphaOverlap = window.alphaRegression.addOverlap(); });
  for (const viewport of [{ width: 800, height: 600 }, { width: 1200, height: 800 }]) {
    await page.setViewportSize(viewport);
    const result = await page.evaluate(() => window.alphaRegression.compare());
    console.log(JSON.stringify({ overlap: result, viewport }));
    results.push({ overlap: result, viewport });
    assert.equal(result.differences, 0, "交叠圆和窗口缩放后应保持原生颜色");
  }
  const images = await page.evaluate(() => window.alphaFrames);
  for (const [name, image] of Object.entries(images)) {
    await fs.writeFile(path.join(evidence, `${name}.png`), Buffer.from(image.split(",")[1], "base64"));
  }
  await page.screenshot({ path: path.join(evidence, "strict-screen.png") });
  await page.evaluate(() => window.removeAlphaOverlap());
  const layers = await page.evaluate(() => window.alphaRegression.layers());
  console.log(JSON.stringify({ layers }));
  results.push({ layers });
  assert.ok(layers.above.slice(0, 3).every((value) => Math.abs(value - 128) <= 2),
    "上层半透明黄色应正确覆盖蓝色设备");
  assert.deepEqual(layers.below, [0, 0, 255, 255], "下层几何不能覆盖上层设备");
  const lifecycle = await page.evaluate(() => window.alphaRegression.lifecycle());
  console.log(JSON.stringify({ lifecycle }));
  results.push({ lifecycle });
  const { restoredStatus, ...lifecycleState } = lifecycle;
  assert.deepEqual(restoredStatus, { requested: "strict-2d", effective: "strict-2d", reason: "active", issues: [] });
  assert.deepEqual(lifecycleState, {
    picked: true, hidden: false, suspended: "native", restored: "strict-2d", three: "native",
    two: "strict-2d", sourceRestored: true, canvases: 0,
  });
  const fallbackPage = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await fallbackPage.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, options) {
      if (type === "webgl" && options?.depth === false && options?.stencil === false) return null;
      return original.call(this, type, options);
    };
  });
  await fallbackPage.goto(`${baseUrl}/playground/ordering/alpha.html`);
  await fallbackPage.waitForFunction(() => window.alphaRegression?.sample().center[0] > 150);
  await fallbackPage.evaluate(() => window.alphaRegression.ordering.setMode("strict-2d"));
  await fallbackPage.waitForFunction(() => window.alphaRegression.ordering.getStatus().reason === "unsupported");
  const fallback = await fallbackPage.evaluate(() => {
    const status = window.alphaRegression.ordering.getStatus();
    const sourceVisible = window.alphaRegression.circle.getEntity().polygon.show?.getValue(window.alphaRegression.viewer.clock.currentTime) !== false;
    window.alphaRegression.ordering.destroy();
    window.alphaRegression.viewer.destroy();
    return { status, sourceVisible, canvases: document.querySelectorAll("#map canvas").length };
  });
  console.log(JSON.stringify({ fallback }));
  results.push({ fallback });
  assert.equal(fallback.status.effective, "native", "合成器不可用时整场原生回退");
  assert.equal(fallback.sourceVisible, true);
  assert.equal(fallback.canvases, 0);
  await fallbackPage.close();
  assert.deepEqual(errors, []);
  await fs.writeFile(path.join(evidence, "results.json"), JSON.stringify({
    date: "2026-12-03", browser: browser.version(), checks: results, errors,
  }, null, 2));
} finally {
  await browser.close();
}
