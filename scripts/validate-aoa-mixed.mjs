import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

// 使用调用方指定的已有浏览器依赖；不安装包、不连接业务服务。
const require = createRequire(import.meta.url);
const [modulePath, executablePath, businessRoot, base = "http://127.0.0.1:5178"] = process.argv.slice(2);
assert.ok(modulePath && executablePath && businessRoot, "需要 Playwright、浏览器和业务仓库路径");
const { chromium } = require(modulePath);
const root = fileURLToPath(new URL("../", import.meta.url));
const evidence = path.join(root, "playground/ordering/evidence/aoa-mixed");
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: false });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
await page.addInitScript(() => {
  const original = HTMLCanvasElement.prototype.getContext;
  const contexts = new Set();
  window.aoaContextCount = () => contexts.size;
  HTMLCanvasElement.prototype.getContext = function (...args) {
    const context = original.apply(this, args);
    if (context && ["webgl", "webgl2", "experimental-webgl"].includes(args[0])) contexts.add(context);
    return context;
  };
});
const result = { date: new Date().toISOString(), checks: [], errors: [], measurements: [] };
page.on("pageerror", (error) => result.errors.push(error.message));
const sourcePaths = [
  "src/pages/largeScreen/hooks/aoa/stableAoaDirectionRenderer.ts",
  "src/pages/largeScreen/hooks/aoa/largeScreenAoaOverlay.ts",
  "src/pages/largeScreen/hooks/aoa/realtimeDeviceDirection.ts",
  "src/assets/images/screen/online.png",
];
const fingerprint = async () => Promise.all(sourcePaths.map(async (relative) => {
  const bytes = await readFile(path.join(businessRoot, relative));
  return { path: relative, sha256: createHash("sha256").update(bytes).digest("hex") };
}));
try {
  result.sources = await fingerprint();
  await page.goto(`${base}/playground/ordering/aoa-prototype.html?business=${encodeURIComponent(businessRoot.replaceAll("\\", "/"))}`);
  await page.bringToFront();
  await page.waitForFunction(() => window.aoaPrototype?.ready === true, null, { timeout: 30000 });
  result.environment = await page.evaluate(() => window.aoaPrototype.environment());
  // 原生单组像素作为独立参照；断言跨对象覆盖和裁剪后的完整像素结果。
  const check = async (name, action) => {
    const data = await action();
    assert.equal(data.pass, true, `${name}: ${JSON.stringify(data)}`);
    result.checks.push({ name, ...data });
  };
  await check("AOA 两组全部准备后提交，保持业务样式与零高度", () =>
    page.evaluate(() => window.aoaPrototype.verifyContract()));
  await check("B 整体在 A 上方：填充、边界、射线、设备图片", () =>
    page.evaluate(() => window.aoaPrototype.verifyPixels("B")));
  await page.screenshot({ path: path.join(evidence, "two-b-top.png") });
  await check("交换后 A 整体在 B 上方", () =>
    page.evaluate(() => window.aoaPrototype.verifyPixels("A")));
  await page.screenshot({ path: path.join(evidence, "two-a-top.png") });
  await check("倒序创建和重建保持显式顺序", () =>
    page.evaluate(() => window.aoaPrototype.verifyRebuild()));
  await check("准备期间保留完整旧帧，位置和颜色更新后整体提交", () =>
    page.evaluate(() => window.aoaPrototype.verifyUpdate()));
  await check("准备失败保留旧帧，取消后不回写", () =>
    page.evaluate(() => window.aoaPrototype.verifyFailure()));
  await check("相机变化后重新投影并提交完整画面", () =>
    page.evaluate(() => window.aoaPrototype.verifyCamera()));
  await check("24 组同类 AOA 交叠的整体像素顺序", () =>
    page.evaluate(() => window.aoaPrototype.verifyScale()));
  result.webglContexts = await page.evaluate(() => window.aoaContextCount());
  assert.equal(result.webglContexts, 2, "主地图和唯一辅助 Viewer 共两个上下文");
  await page.screenshot({ path: path.join(evidence, "twenty-four.png") });
  for (const count of [2, 24]) {
    for (const mode of ["native", "cached", "continuous"]) {
      const measurement = await page.evaluate(async ({ count, mode }) =>
        window.aoaPrototype.measure(count, mode, 1000, 3000), { count, mode });
      assert.equal(measurement.allVisible, true, "帧采样期间页面必须持续可见");
      assert.ok(measurement.frameMs.samples >= 30, "必须实际取得完整帧间隔样本");
      result.measurements.push(measurement);
    }
  }
  await check("清空和重复销毁释放实验副本及 Viewer", () =>
    page.evaluate(() => window.aoaPrototype.verifyDestroy()));
  await check("重复销毁安全", () =>
    page.evaluate(() => window.aoaPrototype.verifyDestroy()));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(await fingerprint(), result.sources, "采样期间业务源码保持同一版本");
  result.pass = true;
} catch (error) {
  result.pass = false;
  result.failure = error.stack;
  await page.screenshot({ path: path.join(evidence, "failure.png") }).catch(() => {});
  process.exitCode = 1;
} finally {
  await writeFile(path.join(evidence, "results.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
}
