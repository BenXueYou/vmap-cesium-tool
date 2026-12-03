import * as Cesium from "cesium";

// 仅供可行性实验：直接加载业务仓库模块，不向组件公共 API 增加未验收的能力。
const business = new URLSearchParams(location.search).get("business");
if (!business) throw new Error("需要 business 参数指定 AOA 业务仓库");
const moduleUrl = (relative: string) => `/@fs/${business}/${relative}`;
const { createStableAoaDirectionRenderer } = await import(/* @vite-ignore */ moduleUrl("src/pages/largeScreen/hooks/aoa/stableAoaDirectionRenderer.ts"));
const { createRealtimeDeviceDirection } = await import(/* @vite-ignore */ moduleUrl("src/pages/largeScreen/hooks/aoa/realtimeDeviceDirection.ts"));
const host = document.querySelector<HTMLDivElement>("#map")!;
const options = {
  baseLayer: false as const,
  skyBox: false as const,
  skyAtmosphere: false as const,
  baseLayerPicker: false,
  geocoder: false,
  homeButton: false,
  sceneModePicker: false,
  navigationHelpButton: false,
  fullscreenButton: false,
  animation: false,
  timeline: false,
  infoBox: false,
  selectionIndicator: false,
  sceneMode: Cesium.SceneMode.SCENE2D,
  useDefaultRenderLoop: false,
  contextOptions: { webgl: { alpha: true, preserveDrawingBuffer: true } },
};
const base = new Cesium.Viewer(host, options);
base.scene.globe.baseColor = Cesium.Color.fromCssColorString("#29384a");
base.camera.setView({ destination: Cesium.Rectangle.fromDegrees(116.383, 39.894, 116.402, 39.906) });
const layer = document.createElement("div");
layer.className = "aoa-layer";
layer.style.visibility = "hidden";
host.append(layer);
const upper = new Cesium.Viewer(layer, options);
upper.scene.backgroundColor = Cesium.Color.TRANSPARENT;
upper.scene.globe.show = false;
upper.scene.globe.baseColor = Cesium.Color.TRANSPARENT;
upper.scene.globe.translucency.enabled = true;
upper.scene.globe.translucency.frontFaceAlpha = 0;
upper.scene.globe.translucency.backFaceAlpha = 0;
const output = document.createElement("canvas");
output.className = "aoa-output";
host.append(output);
const ctx = output.getContext("2d", { willReadFrequently: true })!;
const image = new Image();
image.src = moduleUrl("src/assets/images/screen/online.png");
await image.decode();

type Raster = { canvas: HTMLCanvasElement; x: number; y: number };
type Unit = {
  name: string;
  index: number;
  primitives: Cesium.Primitive[];
  points: number[][];
  position: Cesium.Cartesian3;
  style?: Record<string, number | string>;
  raster?: Raster;
  clear: () => void;
};
type Mode = "native" | "cached" | "continuous";
let units: Unit[] = [];
let top = "B";
let mode: Mode = "cached";
let dirty = false;
let preparing = false;
let destroyed = false;
let frame = 0;
let renders = 0;
let commits = 0;
let cancelled = 0;
let refreshing = false;
let geometryViewer = upper;
let cameraKey = "";
let cameraRefreshes = 0;
let lateCommits = 0;
const refreshLatencies: number[] = [];
const rasterTasks: Array<{ time: number; cpu: number }> = [];
const frames: Array<{ time: number; cpu: number; visible: boolean }> = [];

function syncCamera() {
  base.resize();
  upper.resize();
  Cesium.Cartesian3.clone(base.camera.position, upper.camera.position);
  Cesium.Cartesian3.clone(base.camera.direction, upper.camera.direction);
  Cesium.Cartesian3.clone(base.camera.up, upper.camera.up);
  Cesium.Cartesian3.clone(base.camera.right, upper.camera.right);
  upper.camera.frustum = base.camera.frustum.clone();
  upper.clock.currentTime = Cesium.JulianDate.clone(base.clock.currentTime);
  const width = Math.round(host.clientWidth * devicePixelRatio);
  const height = Math.round(host.clientHeight * devicePixelRatio);
  if (output.width !== width || output.height !== height) {
    output.width = width;
    output.height = height;
    dirty = true;
  }
}

function renderUpper() {
  upper.render();
  renders++;
}

function iconPoint(unit: Unit) {
  const point = Cesium.SceneTransforms.worldToWindowCoordinates(base.scene, unit.position);
  if (!point) throw new Error("设备未投影");
  return { x: point.x * devicePixelRatio, y: point.y * devicePixelRatio };
}

function paintIcon(target: CanvasRenderingContext2D, unit: Unit) {
  const point = iconPoint(unit);
  const dpr = devicePixelRatio;
  target.drawImage(image, point.x - 20 * dpr, point.y - 49 * dpr, 40 * dpr, 49 * dpr);
}

function showOnly(selected: Unit | undefined, pool = units) {
  for (const unit of pool) {
    for (const primitive of unit.primitives) primitive.show = unit === selected;
  }
}

function ordered() {
  return [...units].sort((a, b) =>
    Number(a.name === top) - Number(b.name === top) || a.index - b.index);
}

function releaseRaster(unit: Unit) {
  if (!unit.raster) return;
  unit.raster.canvas.width = 0;
  unit.raster.canvas.height = 0;
  unit.raster = undefined;
}

async function cacheUnit(unit: Unit, pool = units) {
  showOnly(unit, pool);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const started = performance.now();
  renderUpper();
  const projected = unit.points.map((point) =>
    Cesium.SceneTransforms.worldToWindowCoordinates(base.scene, Cesium.Cartesian3.fromDegrees(point[0], point[1], 0)));
  const center = iconPoint(unit);
  const xs = projected.filter((point) => !!point).map((point) =>
    point!.x * devicePixelRatio);
  const ys = projected.filter((point) => !!point).map((point) =>
    point!.y * devicePixelRatio);
  xs.push(center.x - 20 * devicePixelRatio, center.x + 20 * devicePixelRatio);
  ys.push(center.y - 49 * devicePixelRatio, center.y);
  // 屏幕包围盒只裁剪实验栅格，不更改任何几何坐标或高度。
  const x = Math.max(0, Math.floor(Math.min(...xs) - 8 * devicePixelRatio));
  const y = Math.max(0, Math.floor(Math.min(...ys) - 8 * devicePixelRatio));
  const width = Math.max(1, Math.min(output.width - x, Math.ceil(Math.max(...xs) + 8 * devicePixelRatio) - x));
  const height = Math.max(1, Math.min(output.height - y, Math.ceil(Math.max(...ys) + 8 * devicePixelRatio) - y));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const target = canvas.getContext("2d")!;
  target.drawImage(upper.scene.canvas, x, y, width, height, 0, 0, width, height);
  releaseRaster(unit);
  unit.raster = { canvas, x, y };
  rasterTasks.push({ time: started, cpu: performance.now() - started });
}

function compose() {
  ctx.clearRect(0, 0, output.width, output.height);
  for (const unit of ordered()) {
    if (!unit.raster) throw new Error("AOA 栅格未准备");
    ctx.drawImage(unit.raster.canvas, unit.raster.x, unit.raster.y);
    paintIcon(ctx, unit);
  }
  dirty = false;
}

function tick(time: number) {
  if (destroyed) return;
  const start = performance.now();
  syncCamera();
  base.render();
  const nextCameraKey = JSON.stringify([
    ...Cesium.Matrix4.toArray(base.camera.viewMatrix),
    ...Cesium.Matrix4.toArray(base.camera.frustum.projectionMatrix),
    output.width,
    output.height,
  ]);
  if (nextCameraKey !== cameraKey) {
    cameraKey = nextCameraKey;
    dirty = true;
  }
  if (preparing && geometryViewer === upper) renderUpper();
  else if (mode === "native") {
    for (const unit of units) {
      for (const primitive of unit.primitives) primitive.show = true;
    }
    ctx.clearRect(0, 0, output.width, output.height);
    for (const unit of ordered()) paintIcon(ctx, unit);
  }
  if ((mode === "continuous" || dirty) && mode !== "native" && units.length && !preparing && !refreshing) {
    refreshing = true;
    const started = performance.now();
    const capturedCameraKey = cameraKey;
    void (async () => {
      try {
        for (const unit of units) await cacheUnit(unit);
        if (capturedCameraKey === cameraKey) {
          compose();
          cameraRefreshes++;
          refreshLatencies.push(performance.now() - started);
        }
      } finally {
        refreshing = false;
      }
    })();
  }
  frames.push({ time, cpu: performance.now() - start, visible: document.visibilityState === "visible" });
  if (frames.length > 2000) frames.shift();
  frame = requestAnimationFrame(tick);
}

async function build(count: number, reverse = false, changed = false, fail = false, native = false, delay = 0) {
  if (preparing) throw new Error("实验已有候选正在准备");
  preparing = true;
  mode = "cached";
  geometryViewer = native ? base : upper;
  layer.style.visibility = "hidden";
  syncCamera();
  const candidates: Unit[] = [];
  const pending: Promise<void>[] = [];
  const indices = Array.from({ length: count }, (_, index) => index);
  if (reverse) indices.reverse();
  try {
    for (const index of indices) {
      const isA = index % 2 === 0;
      const name = index < 2 ? (isA ? "A" : "B") : `unit-${index}`;
      const longitude = isA ? 116.389 : 116.396;
      const latitude = changed && index === 0 ? 39.90015 : 39.9;
      const unit: Unit = {
        name,
        index,
        primitives: [],
        points: [],
        position: Cesium.Cartesian3.fromDegrees(longitude, latitude, 0),
        clear: () => {},
      };
      candidates.push(unit);
      const viewer = geometryViewer;
      const renderer = createStableAoaDirectionRenderer(() => viewer);
      const capture = (create: () => unknown) => {
        const start = viewer.scene.primitives.length;
        const result = create();
        for (let index = start; index < viewer.scene.primitives.length; index++) {
          unit.primitives.push(viewer.scene.primitives.get(index));
        }
        return result;
      };
      let resolve!: () => void;
      let reject!: (error: unknown) => void;
      const completion = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
      pending.push(completion);
      const overlay = createRealtimeDeviceDirection({
        ...renderer,
        getDevice: () => undefined,
        getMission: () => null,
        canRender: () => true,
        targetIcon: "",
        resolveColorByFeatureId: () => changed && index === 0 ? "#00ff00" : (isA ? "#FFA500" : "#20d4ff"),
        addPolygon: (points: number[][], style: Record<string, number | string>, key: string) => {
          unit.points.push(...points);
          unit.style = { ...style };
          return capture(() => renderer.addPolygon(points, style, key));
        },
        addLine: (points: number[][], color: string, height: number, style: object) => {
          unit.points.push(...points);
          return capture(() => renderer.addLine(points, color, height, style));
        },
        prepareDirectionPair: (ids: string[], commit: () => void, failed: (error: unknown) => void) => {
          if (fail && index === 0) {
            queueMicrotask(() => failed(new Error("实验注入准备失败")));
            setTimeout(() => { lateCommits++; commit(); }, 150);
            return () => { cancelled++; };
          }
          let timeout: ReturnType<typeof setTimeout> | undefined;
          const dispose = renderer.prepareDirectionPair(ids, () => {
            if (delay) timeout = setTimeout(commit, delay);
            else commit();
          }, failed);
          return () => { dispose(); clearTimeout(timeout); };
        },
        onDirectionCommitted: () => resolve(),
        reportError: (_message: string, error: unknown) => reject(error),
        addIcon: () => { throw new Error("OBSERVATION 不应创建目标图片"); },
        updateIcon: () => false,
        removeIcon: () => {},
      });
      unit.clear = () => { overlay.clearAll(); releaseRaster(unit); };
      // 不用 id/deviceNo 替代关联字段；直接消费业务 OBSERVATION 入口。
      overlay.handleAoaEvent({
        defenceZoneEventType: "AOA_EVENT",
        eventBody: {
          eventType: "OBSERVATION",
          aoaRecordId: `record-${index}`,
          featureId: `feature-${index}`,
          observation: {
            id: `unrelated-${index}`,
            deviceNo: `SN-${index}`,
            deviceId: `device-${index}`,
            deviceLongitude: longitude,
            deviceLatitude: latitude,
            azimuth: isA ? 90 : 270,
          },
        },
      });
    }
    await Promise.all(pending);
    // 原 renderer 的 ready 只表示可提交；仍需实际渲染并生成全部候选栅格。
    if (!native) {
      for (const unit of candidates) await cacheUnit(unit, [...units, ...candidates]);
    }
    const old = units;
    units = candidates;
    if (native) {
      ctx.clearRect(0, 0, output.width, output.height);
      for (const unit of ordered()) paintIcon(ctx, unit);
    } else compose();
    commits++;
    for (const unit of old) unit.clear();
  } catch (error) {
    for (const unit of candidates) unit.clear();
    throw error;
  } finally {
    preparing = false;
  }
}

async function compareReference(expected: string[]) {
  const reference = document.createElement("canvas");
  reference.width = output.width;
  reference.height = output.height;
  const target = reference.getContext("2d", { willReadFrequently: true })!;
  for (const name of expected) {
    const unit = units.find((candidate) => candidate.name === name)!;
    showOnly(unit);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    renderUpper();
    // 独立原生全屏截图，不使用缓存、裁剪或被测排序函数。
    target.drawImage(upper.scene.canvas, 0, 0, reference.width, reference.height);
    paintIcon(target, unit);
  }
  const actual = ctx.getImageData(0, 0, output.width, output.height).data;
  const wanted = target.getImageData(0, 0, reference.width, reference.height).data;
  let differences = 0;
  let maximum = 0;
  let visible = 0;
  const examples: object[] = [];
  for (let index = 0; index < actual.length; index++) {
    // 比较最终上屏颜色，避免低 alpha 的反预乘 RGB 舍入被误判为视觉差异。
    const offset = index - index % 4;
    const alpha = actual[offset + 3] / 255;
    const expectedAlpha = wanted[offset + 3] / 255;
    const background = [41, 56, 74][index % 4] ?? 0;
    const delta = index % 4 === 3
      ? Math.abs(actual[index] - wanted[index])
      : Math.abs(actual[index] * alpha + background * (1 - alpha) - wanted[index] * expectedAlpha - background * (1 - expectedAlpha));
    if (delta > 2) {
      differences++;
      if (examples.length < 5) examples.push({
        x: Math.floor(index / 4) % output.width,
        y: Math.floor(index / 4 / output.width),
        actual: Array.from(actual.slice(offset, offset + 4)),
        expected: Array.from(wanted.slice(offset, offset + 4)),
      });
    }
    maximum = Math.max(maximum, delta);
    if (index % 4 === 3 && actual[index] > 0) visible++;
  }
  reference.width = 0;
  reference.height = 0;
  return {
    pass: differences === 0 && visible > 1000,
    differences,
    maximum,
    visible,
    examples,
  };
}

async function verifyPixels(nextTop: string) {
  top = nextTop;
  mode = "cached";
  compose();
  const expected = top === "B" ? ["A", "B"] : ["B", "A"];
  const correct = await compareReference(expected);
  const wrong = await compareReference([...expected].reverse());
  return { ...correct, reversedDifferences: wrong.differences, pass: correct.pass && !wrong.pass };
}

function pixels() {
  return new Uint8ClampedArray(ctx.getImageData(0, 0, output.width, output.height).data);
}

function equals(previous: Uint8ClampedArray) {
  const current = pixels();
  return current.length === previous.length && current.every((value, index) =>
    value === previous[index]);
}

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (ratio: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))];
  return {
    samples: sorted.length,
    median: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    over33ms: values.filter((value) =>
      value > 33.4).length / Math.max(1, values.length),
  };
}

function resources() {
  return {
    units: units.length,
    primitives: units.reduce((sum, unit) =>
      sum + unit.primitives.length, 0),
    geometrySegments: units.length,
    attachedCanvases: host.querySelectorAll("canvas").length,
    cachedCanvases: units.filter((unit) =>
      !!unit.raster).length,
    cacheBytesRGBA: units.reduce((sum, unit) =>
      sum + (unit.raster ? unit.raster.canvas.width * unit.raster.canvas.height * 4 : 0), 0),
  };
}

const api = {
  ready: false,
  environment: () => {
    const gl = upper.scene.canvas.getContext("webgl2")!;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      browser: navigator.userAgent,
      viewport: { width: innerWidth, height: innerHeight },
      dpr: devicePixelRatio,
      gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : "unavailable",
      visibility: document.visibilityState,
      cesium: (Cesium as unknown as { VERSION: string }).VERSION,
      resources: resources(),
    };
  },
  verifyContract: () => ({
    pass: units.length === 2 && units.every((unit) =>
      unit.primitives.length === 3 && unit.primitives.every((primitive) =>
        primitive.ready && primitive.allowPicking === false) &&
      unit.points.every((point) =>
        point[2] === 0) &&
      unit.style?.fillOpacity === 0.22 && unit.style.strokeOpacity === 0.85 && unit.style.outlineWidth === 1),
    resources: resources(),
  }),
  verifyPixels,
  verifyRebuild: async () => {
    const previous = pixels();
    await build(2, true);
    const same = equals(previous);
    const reference = await compareReference(["B", "A"]);
    return { ...reference, same, pass: same && reference.pass };
  },
  verifyUpdate: async () => {
    const previous = pixels();
    const updating = build(2, false, true, false, false, 200);
    const held = equals(previous);
    let observedFrames = 0;
    let corruptedFrames = 0;
    let watching = true;
    const observe = () => {
      if (!watching) return;
      observedFrames++;
      if (!equals(previous)) corruptedFrames++;
      requestAnimationFrame(observe);
    };
    requestAnimationFrame(observe);
    await updating;
    watching = false;
    const changed = !equals(previous);
    const reference = await compareReference(["B", "A"]);
    return {
      ...reference,
      held,
      changed,
      observedFrames,
      corruptedFrames,
      pass: reference.pass && held && changed && observedFrames > 0 && corruptedFrames === 0,
    };
  },
  verifyFailure: async () => {
    const previous = pixels();
    const previousCancelled = cancelled;
    const previousLateCommits = lateCommits;
    let failed = false;
    try { await build(2, true, false, true); } catch { failed = true; }
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    return {
      pass: failed && equals(previous) && upper.scene.primitives.length === 6 && cancelled > previousCancelled && lateCommits > previousLateCommits,
      failed,
      cancelled,
      lateCommits,
      primitives: upper.scene.primitives.length,
    };
  },
  verifyCamera: async () => {
    const previousRefreshes = cameraRefreshes;
    base.camera.setView({ destination: Cesium.Rectangle.fromDegrees(116.381, 39.893, 116.404, 39.907) });
    const start = performance.now();
    while (cameraRefreshes === previousRefreshes || refreshing || dirty) {
      if (performance.now() - start > 5000) throw new Error("相机自动刷新超时");
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    return { ...await compareReference(["B", "A"]), automaticRefreshes: cameraRefreshes - previousRefreshes };
  },
  verifyScale: async () => {
    await build(24, true);
    const expected = ["B", ...Array.from({ length: 22 }, (_, index) =>
      `unit-${index + 2}`), "A"];
    return { ...await compareReference(expected), resources: resources() };
  },
  measure: async (count: number, nextMode: Mode, warmup: number, duration: number) => {
    mode = "cached";
    while (refreshing) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await build(count, false, false, false, nextMode === "native");
    mode = nextMode;
    await new Promise((resolve) => setTimeout(resolve, warmup));
    const start = performance.now();
    const beforeRenders = renders;
    const beforeRefreshes = refreshLatencies.length;
    await new Promise((resolve) => setTimeout(resolve, duration));
    const samples = frames.filter((entry) =>
      entry.time >= start);
    const intervals = samples.slice(1).map((entry, index) =>
      entry.time - samples[index].time);
    mode = "cached";
    while (refreshing) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    return {
      count,
      mode: nextMode,
      warmup,
      duration,
      allVisible: samples.every((entry) =>
        entry.visible),
      frameMs: stats(intervals),
      mainLoopCpuMs: stats(samples.map((entry) =>
        entry.cpu)),
      rasterTaskCpuMs: stats(rasterTasks.filter((entry) =>
        entry.time >= start).map((entry) =>
        entry.cpu)),
      auxiliaryRenders: renders - beforeRenders,
      refreshMs: stats(refreshLatencies.slice(beforeRefreshes)),
      resources: resources(),
    };
  },
  verifyDestroy: () => {
    if (!destroyed) {
      cancelAnimationFrame(frame);
      for (const unit of units) unit.clear();
      units = [];
      upper.destroy();
      base.destroy();
      output.remove();
      layer.remove();
      destroyed = true;
    }
    return {
      pass: upper.isDestroyed() && base.isDestroyed() && host.querySelectorAll("canvas").length === 0,
      remainingCanvases: host.querySelectorAll("canvas").length,
      commits,
    };
  },
};
Object.assign(window, { aoaPrototype: api });
syncCamera();
frame = requestAnimationFrame(tick);
await build(2);
api.ready = true;
