<script setup lang="ts">
import {
  onBeforeUnmount,
  onMounted,
  ref,
} from "vue";
import * as Cesium from "cesium";
import { OrderingBenchmark, quantiles } from "./benchmark";
import { buildScenario, deviceIconImage, deviceImagesReady } from "./fixtures";
import { createOverlayOrdering, OverlayService } from "../../src/index";
import { OrderedIconPlane } from "../../src/core/services/overlay/ordering/OrderedIconPlane";
import { imageUpdateChecks, imageUpdateCost } from "./imageUpdateChecks";
import { adaptedBusinessImageUpdater } from "./compatibilityFixtures";

const host = ref<HTMLDivElement>();
const output = ref("");
const message = ref("准备中");
const busy = ref(true);
const visible = ref(true);
const strict = ref(true);
const candidates = ref("");
let benchmark: OrderingBenchmark;
let ordering: ReturnType<typeof createOverlayOrdering>;
let service: OverlayService;
let entities: Cesium.Entity[] = [];
let labels: Cesium.Entity[] = [];
let device: Cesium.Entity;
let aircraft: Cesium.Entity;
let detaches: (() => void)[] = [];
let cleanupClick: (() => void) | undefined;
let revision = 0;
let callbackText = "";
let imageUpdater: ReturnType<typeof adaptedBusinessImageUpdater> | undefined;

function resources() {
  return {
    ...benchmark.resources(),
    registrations: (ordering?.entries.length ?? 0) + (service?.getOrdering()?.entries.length ?? 0),
  };
}

function frames(count = 3): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => { remove(); reject(new Error("等待真实绘制帧超时")); }, 5000);
    const remove = benchmark.viewer.scene.postRender.addEventListener(() => {
      if (--count > 0) { benchmark.viewer.scene.requestRender(); return; }
      clearTimeout(timeout);
      remove();
      resolve();
    });
    benchmark.viewer.scene.requestRender();
  });
}

function clear(): void {
  imageUpdater?.dispose();
  imageUpdater = undefined;
  cleanupClick?.();
  detaches.forEach((detach) => detach());
  detaches = [];
  ordering?.destroy();
  service?.destroy();
  entities.forEach((entity) => benchmark.viewer.entities.remove(entity));
  entities = [];
  labels = [];
  candidates.value = "";
}

async function rebuild(): Promise<void> {
  clear();
  await deviceImagesReady;
  const viewer = benchmark.viewer;
  viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(116.371, 39.889, 116.409, 39.911) });
  ordering = createOverlayOrdering(viewer, { mode: strict.value ? "strict-2d" : "native" });
  service = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
  const scenario = buildScenario(ordering, viewer, service, false, 24);
  entities = scenario.entities;
  const devices = entities.filter((entity) => entity.id.startsWith("device-"));
  device = devices[0];
  imageUpdater = adaptedBusinessImageUpdater(viewer, device, ordering);
  aircraft = entities.find((entity) => entity.id === "aircraft")!;
  devices.forEach((entity, index) => {
    entity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(116.39, 39.9));
    entity.billboard!.image = new Cesium.ConstantProperty(deviceIconImage(index % 2 === 0));
    const name = viewer.entities.add({
      position: new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(116.39, 39.9)),
      label: {
        text: `设备${index + 1}`,
        font: "16px sans-serif",
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 4,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, 48),
        scale: 1,
        showBackground: true,
        backgroundColor: Cesium.Color.BLACK.withAlpha(0.4),
        heightReference: Cesium.HeightReference.NONE,
        disableDepthTestDistance: Infinity,
      },
    });
    entities.push(name);
    labels.push(name);
    detaches.push(ordering.attachOrderedEntity(name, {
      root: entity,
      layerOrder: 10,
      pickPriority: index % 2 === 0 ? 1 : 0,
      orderIndex: index,
      interaction: { group: "device" },
    }));
  });
  const center = Cesium.Cartesian3.fromDegrees(116.39, 39.9);
  const frame = Cesium.Transforms.eastNorthUpToFixedFrame(center);
  const addTick = (radius: number, degrees: number, text: string, pixelOffset: Cesium.Cartesian2) => {
    const angle = Cesium.Math.toRadians(degrees);
    const point = Cesium.Matrix4.multiplyByPoint(frame, new Cesium.Cartesian3(Math.sin(angle) * radius, Math.cos(angle) * radius, 0), new Cesium.Cartesian3());
    const cartographic = Cesium.Cartographic.fromCartesian(point);
    const tick = viewer.entities.add({
      position: Cesium.Cartesian3.fromRadians(cartographic.longitude, cartographic.latitude, 0),
      label: {
        text,
        font: "14px sans-serif",
        fillColor: Cesium.Color.fromCssColorString("#00D6A0"),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        pixelOffset,
        heightReference: Cesium.HeightReference.NONE,
        showBackground: false,
        disableDepthTestDistance: Infinity,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 12000),
      },
    });
    labels.push(tick);
    entities.push(tick);
    detaches.push(ordering.attachOrderedEntity(tick, { layerOrder: 10 }));
  };
  addTick(1000, 75, "1km", new Cesium.Cartesian2(0, 12));
  for (let angle = 0; angle < 360; angle += 30) addTick(1000, angle, `${angle}°`, new Cesium.Cartesian2(18, -12));
  const circle = viewer.entities.add({
    polyline: {
      positions: Array.from({ length: 129 }, (_, index) => {
        const angle = index / 128 * Math.PI * 2;
        return Cesium.Matrix4.multiplyByPoint(frame, new Cesium.Cartesian3(Math.sin(angle) * 1000, Math.cos(angle) * 1000, 0), new Cesium.Cartesian3());
      }),
      clampToGround: true,
      width: 3,
      material: Cesium.Color.fromCssColorString("#00D6A0"),
      classificationType: Cesium.ClassificationType.TERRAIN,
      zIndex: 6,
    },
  });
  entities.push(circle);
  detaches.push(ordering.attachOrderedEntity(circle, { layerOrder: 20 }));
  cleanupClick = ordering.onOverlayClick((event) => {
    candidates.value = event.candidates.map((entry) => entry.root.id).join(", ");
  });
  visible.value = true;
  ordering.setInteractionGroups(["device", "aircraft"]);
  await frames();
  message.value = `${ordering.getStatus().effective}；24个同坐标设备，37个独立文字`;
}

function update(): void {
  revision++;
  callbackText = `设备名称${revision}\n反制中 00:30`;
  labels[0].label!.text = new Cesium.CallbackProperty(() => callbackText, false);
  const position = Cesium.Cartesian3.fromDegrees(116.394, 39.904);
  device.position = new Cesium.ConstantPositionProperty(position);
  labels[0].position = new Cesium.ConstantPositionProperty(position);
  benchmark.viewer.scene.requestRender();
}

function show(): void {
  visible.value = !visible.value;
  labels.forEach((entity) => { entity.show = visible.value; });
  benchmark.viewer.scene.requestRender();
}

function mode(): void {
  strict.value = !strict.value;
  ordering.setMode(strict.value ? "strict-2d" : "native");
  message.value = ordering.getStatus().effective;
}

function dimension(): void {
  const scene = benchmark.viewer.scene;
  if (scene.mode === Cesium.SceneMode.SCENE2D) scene.morphTo3D(0);
  else scene.morphTo2D(0);
  scene.requestRender();
}

async function run(): Promise<void> {
  busy.value = true;
  const checks: { name: string; pass: boolean; evidence?: unknown }[] = [];
  const check = (name: string, pass: boolean, evidence?: unknown) => checks.push({ name, pass, evidence });
  const viewer = benchmark.viewer;
  try {
    await rebuild();
    const source = labels[0].label!;
    const sourcePosition = labels[0].position;
    check("独立Label进入strict", ordering.getStatus().effective === "strict-2d", ordering.getStatus());
    const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, device.position!.getValue(viewer.clock.currentTime)!)!;
    const picked = ordering.pickOverlays(point).candidates;
    check("同坐标24个根、在线优先输入序", picked.length === 24 && picked.map((item) => item.root.id).join(",") === Array.from({ length: 24 }, (_, index) => `device-${index < 12 ? index * 2 + 1 : (index - 12) * 2 + 2}`).join(","), picked.map((item) => item.root.id));
    const labelPoint = new Cesium.Cartesian2(point.x, point.y + 40);
    check("名称点击按根去重24项", ordering.pickOverlays(labelPoint).candidates.length === 24);
    update();
    await frames();
    check("位置与CallbackProperty原引用保留", labels[0].label === source && labels[0].position !== sourcePosition && source.text instanceof Cesium.CallbackProperty);
    callbackText = "倒计时动态 00:29";
    viewer.scene.requestRender();
    await frames();
    check("Callback动态更新", source.text!.getValue(viewer.clock.currentTime) === callbackText);
    source.scale = new Cesium.ConstantProperty(1.5);
    source.pixelOffset = new Cesium.ConstantProperty(new Cesium.Cartesian2(12, 60));
    await frames();
    check("直接scale/pixelOffset更新保留", source.scale.getValue(viewer.clock.currentTime) === 1.5);
    source.show = new Cesium.ConstantProperty(false);
    await frames();
    const movedPoint = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, device.position!.getValue(viewer.clock.currentTime)!)!;
    const movedLabelPoint = new Cesium.Cartesian2(movedPoint.x + 12, movedPoint.y + 55);
    check("直接Graphics.show隐藏后文字区域不命中", ordering.pickOverlays(movedLabelPoint).candidates.length === 0);
    source.show = undefined;
    await frames();
    check("直接Graphics.show恢复后文字区域命中", ordering.pickOverlays(movedLabelPoint).candidates.length === 1);
    source.font = new Cesium.ConstantProperty("24px serif");
    await frames();
    check("超出字体子集整场回退", ordering.getStatus().effective === "native" && ordering.getStatus().reason === "unsupported");
    source.font = new Cesium.ConstantProperty("16px sans-serif");
    await frames();
    check("修正字体后恢复strict", ordering.getStatus().effective === "strict-2d");
    show();
    await frames();
    check("全部Label隐藏", labels.every((entity) => !entity.isShowing));
    show();
    viewer.scene.requestRenderMode = true;
    update();
    await frames();
    check("按需绘制更新仍在strict", ordering.getStatus().effective === "strict-2d");
    const parent = viewer.entities.add(new Cesium.Entity());
    entities.push(parent);
    labels[0].parent = parent;
    const second = createOverlayOrdering(viewer);
    detaches[0]();
    await frames();
    check("解绑保留源Entity/Graphics/parent", viewer.entities.contains(labels[0]) && labels[0].label === source && labels[0].parent === parent && source.show === undefined);
    detaches[0] = second.attachOrderedEntity(labels[0], { root: device, layerOrder: 10 });
    await frames();
    second.destroy();
    check("第二会话释放后第一会话仍有效", ordering.getStatus().effective === "strict-2d");
    dimension();
    await frames();
    check("三维恢复原生", ordering.getStatus().effective === "native");
    dimension();
    await frames();
    check("二维恢复分层", ordering.getStatus().effective === "strict-2d");
    const before = resources();
    clear();
    await frames();
    const after = resources();
    check("资源释放", after.entities === 0 && after.canvases === 1, { before, after });
    await rebuild();
    output.value = JSON.stringify({
      date: new Date().toISOString(),
      environment: { ...benchmark.environment(), measurement: "24图标/37独立Label和几何；真实帧属性/状态回归，画面另存截图" },
      checks,
      note: "属性与状态检查不替代人工截图；未通过项保留",
    }, null, 2);
    message.value = `自动检查 ${checks.filter((item) => item.pass).length}/${checks.length} 通过`;
  } catch (error) {
    output.value = JSON.stringify({ checks, error: String(error) }, null, 2);
    message.value = String(error);
  } finally {
    busy.value = false;
  }
}

async function measure(): Promise<void> {
  busy.value = true;
  const rows: unknown[] = [];
  const original = OrderedIconPlane.prototype.draw;
  let draws: number[] = [];
  let currentFrameDraw = 0;
  OrderedIconPlane.prototype.draw = function (...args) {
    const start = performance.now();
    try { return original.apply(this, args); }
    finally {
      const elapsed = performance.now() - start;
      draws.push(elapsed);
      currentFrameDraw += elapsed;
    }
  };
  try {
    for (const withLabels of [false, true]) {
      labels.forEach((entity) => { entity.show = withLabels; });
      await frames(30);
      draws = [];
      currentFrameDraw = 0;
      const intervals: number[] = [];
      const frameDraws: number[] = [];
      let previous = performance.now();
      const remove = benchmark.viewer.scene.postRender.addEventListener(() => {
        const now = performance.now();
        intervals.push(now - previous);
        frameDraws.push(currentFrameDraw);
        currentFrameDraw = 0;
        previous = now;
      });
      let frame = 0;
      let sampling = true;
      const request = () => {
        if (!sampling) return;
        benchmark.viewer.scene.requestRender();
        frame = requestAnimationFrame(request);
      };
      request();
      try { await new Promise((resolve) => window.setTimeout(resolve, 5000)); }
      finally {
        sampling = false;
        cancelAnimationFrame(frame);
        remove();
      }
      rows.push({
        withLabels,
        valid: draws.length > 0 && intervals.length > 0,
        draw: quantiles(draws),
        drawPerFrame: quantiles(frameDraws),
        frameInterval: quantiles(intervals),
        resources: resources(),
        hidden: document.hidden,
      });
    }
    output.value = JSON.stringify({
      environment: { ...benchmark.environment(), measurement: "同场景隐藏/显示37个独立Label，24图标和几何相同，5秒热缓存" },
      rows,
      note: "draw仅屏幕平面CPU，frameInterval为整帧间隔，非GPU耗时；隐藏Label保留登记管理开销，不是完全移除Label的基线",
    }, null, 2);
    message.value = "有无文字成本测量完成";
  } finally {
    OrderedIconPlane.prototype.draw = original;
    labels.forEach((entity) => { entity.show = true; });
    benchmark.viewer.scene.requestRender();
    busy.value = false;
  }
}

async function verifyImages(): Promise<void> {
  busy.value = true;
  output.value = "";
  clear();
  try {
    const result = await imageUpdateChecks(benchmark.viewer);
    output.value = JSON.stringify({
      environment: { ...benchmark.environment(), measurement: "单图标真实绘制帧/屏幕像素/拾取/事务与清理回归；非GPU完成" },
      ...result,
    }, null, 2);
    message.value = `图片替换检查完成：${result.results.length}项通过`;
  } catch (error) {
    output.value = JSON.stringify({ error: String(error) }, null, 2);
    message.value = `图片替换检查失败：${String(error)}`;
  } finally {
    await rebuild();
    busy.value = false;
  }
}

async function measureImages(): Promise<void> {
  busy.value = true;
  try {
    await rebuild();
    const devices = entities.filter((entity) => entity.id.startsWith("device-"));
    const before = resources();
    const result = await imageUpdateCost(benchmark.viewer, ordering, devices, (index) => deviceIconImage(index % 2 === 0));
    output.value = JSON.stringify({
      environment: { ...benchmark.environment(), measurement: "相同24图标/37独立Label/几何，5秒全量图片更新，CPU和整帧间隔；非GPU完成" },
      before,
      after: resources(),
      ...result,
    }, null, 2);
    message.value = "图片替换成本测量完成";
  } catch (error) {
    output.value = JSON.stringify({ error: String(error) });
  } finally { busy.value = false; }
}

async function updateImage(): Promise<void> {
  imageUpdater?.update(deviceIconImage(false));
  await frames(12);
  message.value = `设备图片更新：${imageUpdater?.state().result}`;
}

onMounted(async () => {
  if (!host.value) return;
  benchmark = new OrderingBenchmark(host.value);
  await rebuild();
  busy.value = false;
});
onBeforeUnmount(() => { clear(); benchmark?.destroy(); });
</script>

<template>
  <main>
    <div ref="host" class="map-host"></div>
    <aside>
      <h1>独立文字开发验收</h1>
      <button :disabled="busy" @click="run">运行自动回归</button>
      <button :disabled="busy" @click="measure">测量有无文字成本</button>
      <button :disabled="busy" @click="verifyImages">验收图片替换</button>
      <button :disabled="busy" @click="measureImages">测量图片替换成本</button>
      <button :disabled="busy" @click="updateImage">更新设备图片</button>
      <button :disabled="busy" @click="update">更新名称和位置</button>
      <button :disabled="busy" @click="show">{{ visible ? "隐藏文字" : "显示文字" }}</button>
      <button :disabled="busy" @click="mode">{{ strict ? "原生对照" : "开启分层" }}</button>
      <button :disabled="busy" @click="dimension">切换二维三维</button>
      <button :disabled="busy" @click="benchmark.viewer.camera.zoomIn(2000)">放大地图</button>
      <button :disabled="busy" @click="benchmark.viewer.camera.zoomOut(20000)">缩小地图</button>
      <button :disabled="busy" @click="aircraft.position = device.position">飞机移至设备</button>
      <button :disabled="busy" @click="clear">清空</button>
      <button :disabled="busy" @click="rebuild">重建</button>
      <p aria-live="polite">{{ message }}</p>
      <p>点击候选：{{ candidates || "无" }}</p>
      <label for="label-evidence">验收原始数据</label>
      <textarea id="label-evidence" :value="output" readonly></textarea>
    </aside>
  </main>
</template>

<style scoped>
:global(body) { margin: 0; background: #233950; }
.map-host { width: 100vw; height: 100vh; }
aside { position: absolute; left: 12px; top: 12px; width: 280px; max-height: 90vh; overflow: auto; padding: 12px; color: white; background: #112035ed; z-index: 100; }
h1 { font-size: 18px; }
button { padding: 8px; margin: 3px; }
p { font-size: 12px; overflow-wrap: anywhere; }
textarea { width: 100%; height: 180px; }
</style>
