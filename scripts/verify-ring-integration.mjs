import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const [playwright = "playwright", executablePath, baseUrl = "http://127.0.0.1:7896", output] = process.argv.slice(2);
const evidence = new URL(output ?? "../playground/ordering/ring-integration/evidence/", import.meta.url);
const { chromium } = createRequire(import.meta.url)(playwright);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
const result = { browser: browser.version(), viewport: [640, 480], dpr: 1, scenarios: [], errors: [] };
page.on("pageerror", error => result.errors.push(String(error)));
const call = (method, ...args) => page.evaluate(({ method, args }) => window.ringIntegration[method](...args), { method, args });
const colors = { yellow: [255, 255, 0], green: [0, 255, 0], blue: [0, 0, 255], magenta: [255, 0, 255] };
const sameColor = (pixel, color) => colors[color].every((value, index) => Math.abs(pixel[index] - value) <= 4);
async function sample(image, options) {
  const { distance, latitude, longitude, color, roots } = options;
  const point = await call("screen", distance, latitude ?? 30, longitude);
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
const ringPoint = { distance: 65, color: "yellow", roots: ["ring", "rectangle"] };
const lowerPoint = { distance: 65, color: "green", roots: ["rectangle"] };
const object = state => state.status.objects.find(({ id }) => id === "ring");
const height = (state, expected) => state.members.forEach(member => assert.ok(Math.abs(member.height - expected) < 1e-5));
const effective = state => object(state).effective.layerOrder;

try {
  await page.goto(baseUrl + "/playground/ordering/ring-integration/index.html");
  await page.waitForFunction(() => window.ringIntegration, null, { timeout: 45000 });
  for (const clamp of [true, false]) for (const reverse of [false, true]) for (const layer of [-1, 0, 1]) {
    const state = await call("setup", layer, reverse, clamp);
    assert.equal(state.preparing.phase, "preparing");
    assert.equal(state.status.phase, "active");
    assert.equal(state.status.guarantees.hitCompleteness, "complete");
    assert.deepEqual(state.members.map(member => [member.width, member.positions, member.closed, member.clamp, member.type]),
      [[18, 129, true, clamp, "PolylineGlow"], [16, 129, true, clamp, "Color"]]);
    height(state, clamp ? 3 : 234);
    const roots = layer > 0 ? ["ring", "icon", "rectangle"] : layer === 0 ? ["icon", "ring", "rectangle"] : ["icon", "rectangle", "ring"];
    await record(`mixed-${clamp}-${reverse}-${layer}`, state,
      { distance: 65, color: layer >= 0 ? "yellow" : "blue", roots },
      { distance: -65, color: layer >= 0 ? "yellow" : "green", roots: layer >= 0 ? ["ring", "rectangle"] : ["rectangle", "ring"] },
      { distance: 0, color: "green", roots: ["rectangle"] });
  }
  let state = await call("setup", 0, false, true);
  const before = await record("priority-before", state, { ...ringPoint, roots: ["icon", "ring", "rectangle"] });
  state = await call("order", 0, 20);
  const after = await record("priority-after", state, { ...ringPoint, roots: ["ring", "icon", "rectangle"] });
  assert.deepEqual(before.samples[0].rgba, after.samples[0].rgba);
  state = await call("order", -1, 20);
  assert.equal(effective(state), -1);
  await record("order-lowered", state, { distance: 65, color: "blue", roots: ["icon", "rectangle", "ring"] },
    { distance: -65, color: "green", roots: ["rectangle", "ring"] });
  state = await call("order", 1, 0);
  assert.equal(effective(state), 1);
  await record("order-raised", state, { ...ringPoint, roots: ["ring", "icon", "rectangle"] },
    { distance: -65, color: "yellow", roots: ["ring", "rectangle"] });
  state = await call("mode", "native");
  assert.equal(state.status.guarantees.hitCompleteness, "native-limited");
  assert.equal(object(state).effective, undefined);
  result.nativeFallback = state.status;
  state = await call("mode", "strict-2d");
  await record("strict-restored", state, { ...ringPoint, roots: ["ring", "icon", "rectangle"] });

  for (const reverse of [true, false]) {
    state = await call("setup", -1, reverse, true, "legacy");
    await record(`legacy-${reverse}`, state, ringPoint);
  }
  state = await call("setup", 2, true, true, "ineligible");
  await record("click-through", state, { ...ringPoint, roots: ["rectangle"] });

  state = await call("setup", 0, false, true, "pair");
  for (const alpha of [0, 0.5, 1]) {
    const value = await call("update", { color: "transparent", lineColor: `rgba(255,0,255,${alpha})` });
    const scenario = await record(`alpha-${alpha}`, value,
      { distance: 65, color: alpha === 0 ? "green" : alpha === 1 ? "magenta" : undefined,
        roots: alpha === 0 ? ["rectangle"] : ["ring", "rectangle"] });
    assert.equal(value.members[0].material.color.alpha, 0);
    assert.equal(value.members[1].material.color.alpha, alpha);
    if (alpha === 0.5) assert.ok(scenario.samples[0].rgba.slice(0, 3).every(channel => channel >= 115 && channel <= 140));
    await call("clearSelection");
  }
  state = await call("update", { showInnerLine: false, color: "rgba(255,0,0,0.5)", glowPower: 0.6, width: 24 });
  assert.equal(state.members.length, 1);
  assert.equal(state.members[0].material.glowPower, 0.6);
  const glow = await record("glow-only", state, { distance: 65, roots: ["ring", "rectangle"] });
  assert.ok(glow.samples[0].rgba[0] > 30 && glow.samples[0].rgba[1] > 40);
  await call("clearSelection");
  state = await call("commitMembers");
  let failed = await call("fail", "add-inner");
  assert.equal(failed.members.length, 1); assert.equal(failed.identities, true); assert.equal(failed.radius, 65);
  await record("failed-add-inner", failed, { distance: 65, roots: ["ring", "rectangle"] });
  await call("clearSelection", "");

  for (const clamp of [true, false]) for (const mode of ["stripe", "dash"]) {
    state = await call("update", { showInnerLine: true, color: "transparent", lineColor: "yellow", lineStyle: "dashed",
      lineMaterialMode: mode, stripeRepeat: 13, dashLength: 18, dashPattern: 43690, gapColor: "transparent", clampToGround: clamp });
    const inner = state.members[1];
    assert.equal(inner.type, mode === "stripe" ? "Stripe" : "PolylineDash");
    if (mode === "stripe") assert.equal(inner.material.repeat, 13);
    else assert.deepEqual([inner.material.dashLength, inner.material.dashPattern], [18, 43690]);
    const screenshot = await page.screenshot();
    // Probe the circumference for a solid stroke pixel and a transparent gap.
    const samples = await page.evaluate(() => Array.from({ length: 360 }, (_, degree) => {
      const angle = degree * Math.PI / 180;
      const distance = 65 * Math.cos(angle), latitude = 30 + 65 * Math.sin(angle) * 180 / (6378137 * Math.PI);
      return { distance, latitude, point: window.ringIntegration.screen(distance, latitude) };
    }));
    const pixels = await screenshotPixels(screenshot, samples.map(sample => sample.point));
    const points = ["yellow", "green"].map(color => {
      const match = samples.find((_, index) => sameColor(pixels[index], color));
      assert.ok(match, `Expected ${color} pixel for ${mode} at clamp=${clamp}`);
      return { distance: match.distance, latitude: match.latitude, color,
        roots: color === "yellow" ? ["ring", "rectangle"] : ["rectangle"] };
    });
    await record(`material-${mode}-${clamp}`, state, ...points);
    await call("clearSelection");
  }

  state = await call("update", { lineStyle: "solid", lineColor: "yellow", color: "transparent" });
  await record("dynamic-inner-shown", await call("dynamicInner", true), ringPoint);
  await call("clearSelection");
  await record("dynamic-inner-hidden", await call("dynamicInner", false), lowerPoint);

  await call("setup", 0, false, true, "pair");
  state = await call("update", { lineStyle: "solid", lineColor: "yellow", width: 18, segments: 64, clampToGround: true, groundHeightEpsilon: 8 });
  height(state, 8);
  assert.deepEqual(state.members.map(member => member.positions), [65, 65]);
  state = await call("move", 120.00014, 80);
  assert.equal(state.radius, 80);
  assert.ok(Math.abs(state.center[0] - 120.00014) < 1e-10);
  const moved = { ...ringPoint, distance: 80, longitude: 120.00014 };
  await record("moved", state, moved, lowerPoint);
  await call("clearSelection");
  state = await call("commitMembers");

  for (const kind of ["invalid", "material", "remove-inner", "order"]) {
    // Start each failing attempt with a successfully committed state.
    await call("update", { lineColor: "yellow" });
    failed = await call("fail", kind);
    assert.equal(failed.identities, true); assert.equal(failed.radius, 80); height(failed, 8);
    assert.deepEqual(failed.members.map(member => member.width), [18, 16]);
    assert.equal(effective(failed), 0);
    if (kind === "invalid") assert.match(failed.error, /RangeError/);
    else {
      assert.equal(failed.status.phase, "fallback");
      assert.equal(failed.status.guarantees.hitCompleteness, "native-limited");
      assert.match(object(failed).reasons[0], /^(unsupported-material:ring|prepare-failed|draw-failed)/);
    }
    await record(`failed-${kind}`, failed, moved, lowerPoint);
  }
  state = await call("visible", false);
  assert.ok(state.members.every(member => !member.show));
  await record("hidden", state, { ...moved, color: "green", roots: ["rectangle"] });
  state = await call("visible", true);
  assert.ok(state.members.every(member => member.show));
  await record("shown", state, moved);

  for (const kind of ["instance", "service", "pending", "external"]) {
    await call("setup", 1, false, true, "pair");
    state = await call("remove", kind);
    assert.equal(state.remainingMembers, 0); assert.deepEqual(state.members, []);
    assert.deepEqual(state.ids, ["rectangle"]);
    await record(`removed-${kind}`, state, lowerPoint);
  }
  assert.equal(await call("destroy"), 0);
  assert.deepEqual(result.errors, []);
  result.canvasAfterDestroy = 0;
  console.log(`${result.scenarios.length} Ring browser scenarios passed in Chromium ${result.browser}`);
} catch (error) {
  result.failure = String(error);
  throw error;
} finally {
  await writeFile(new URL("results.json", evidence), JSON.stringify(result, null, 2) + "\n");
  await browser.close();
}
