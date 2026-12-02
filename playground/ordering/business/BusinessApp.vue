<script setup lang="ts">
import {
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
} from "vue";
import * as Cesium from "cesium";
import type { OrderedOverlay } from "../../../src/index";
import { useMapInit } from "../../useMapInit";
import { center } from "./fixtures";
import { createBusinessPilot, type BusinessPilot, type SelectionMode } from "./pilot";

const map = useMapInit("business-map");
const ready = ref(false);
const hasScene = ref(false);
const message = ref("正在加载地图");
const basemap = ref("正在请求天地图影像");
const candidates = shallowRef<OrderedOverlay[]>([]);
const layered = ref(true);
const onDemand = ref(false);
const pushing = ref(false);
const selection = ref<SelectionMode>("view");
const capability = ref("");
const development = new URLSearchParams(location.search).has("acceptance");
const report = ref("");
const running = ref(false);
let pilot: BusinessPilot | undefined;
let offStatus: (() => void) | undefined;
let tileTimer: ReturnType<typeof setTimeout> | undefined;
let tileFailed = false;
const tileListeners: Array<() => void> = [];

function rebuild(count = 8, overlap = false, reverse = false) {
  pushing.value = false;
  selection.value = "view";
  pilot?.rebuild(count, overlap, reverse);
  hasScene.value = true;
}
function clearScene() {
  pilot?.clear();
  hasScene.value = false;
  pushing.value = false;
  message.value = "场景已清理，选择分散设备或重叠场景重新开始";
}
function choose(mode: SelectionMode) {
  selection.value = mode;
  pilot?.setMode(mode);
}
function layering() {
  layered.value = !layered.value;
  pilot?.ordering.setMode(layered.value ? "strict-2d" : "native");
}
function dimension() {
  const viewer = map.viewer.value;
  if (!viewer) return;
  if (viewer.scene.mode === Cesium.SceneMode.SCENE2D) viewer.scene.morphTo3D(0);
  else viewer.scene.morphTo2D(0);
}
function demand() {
  const viewer = map.viewer.value;
  if (!viewer) return;
  onDemand.value = !onDemand.value;
  viewer.scene.requestRenderMode = onDemand.value;
  viewer.scene.maximumRenderTimeChange = onDemand.value ? Infinity : 0;
  viewer.scene.requestRender();
}
function offline() {
  if (tileTimer) clearTimeout(tileTimer);
  map.viewer.value?.imageryLayers.removeAll();
  basemap.value = "离线演练：无地图影像，可重载页面重试";
}
async function sample() {
  if (!pilot) return;
  running.value = true;
  report.value = JSON.stringify(await pilot.sample(), null, 2);
  running.value = false;
}
onMounted(async () => {
  const viewer = await map.initMap({
    viewerOptions: {
      sceneMode: Cesium.SceneMode.SCENE2D,
      mapProjection: new Cesium.WebMercatorProjection(),
      geocoder: false,
      infoBox: false,
      selectionIndicator: false,
    },
    camera: { center: [center[0], center[1], 3000], pitch: -90, heading: 0, roll: 0 },
    noFlyZone: { autoLoad: false, visible: false },
    services: { overlay: false, draw: false, toolbar: false },
  });
  if (!viewer) {
    message.value = "地图初始化失败，请刷新重试";
    return;
  }
  viewer.scene.globe.enableLighting = false;
  viewer.scene.globe.depthTestAgainstTerrain = false;
  viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#162735");
  viewer.camera.setView({
    destination: Cesium.Rectangle.fromDegrees(
      center[0] - 0.016, center[1] - 0.009, center[0] + 0.016, center[1] + 0.009,
    ),
  });
  tileTimer = setTimeout(() => {
    if (tileFailed) return;
    basemap.value = viewer.scene.globe.tilesLoaded
      ? "天地图影像 · 北京"
      : "影像仍在加载；可切换离线演练或刷新重试";
  }, 12000);
  for (let index = 0; index < viewer.imageryLayers.length; index++) {
    const provider = viewer.imageryLayers.get(index).imageryProvider;
    tileListeners.push(provider.errorEvent.addEventListener(() => {
      tileFailed = true;
      basemap.value = "影像服务请求失败，可切换离线演练或刷新重试";
    }));
  }
  pilot = createBusinessPilot(viewer, (value) => { message.value = value; }, (entries) => {
    candidates.value = entries;
  });
  offStatus = pilot.ordering.onStatusChange((status) => {
    capability.value = status.effective === "strict-2d"
      ? "二维分层已启用"
      : status.reason === "scene-mode" ? "三维使用原生显示" : `原生显示：${status.issues.join("；") || status.reason}`;
  });
  capability.value = "二维分层已启用";
  rebuild();
  ready.value = true;
  // 开发验收接口只在专用查询入口开放，不进入产品操作文案。
  if (development) (window as unknown as { businessPilot: BusinessPilot }).businessPilot = pilot;
});
onBeforeUnmount(() => {
  if (tileTimer) clearTimeout(tileTimer);
  tileListeners.forEach((off) => off());
  offStatus?.();
  pilot?.destroy();
  map.destroyMap();
});
</script>

<template>
  <main class="business-page">
    <div id="business-map" class="map-host"></div>
    <aside class="panel">
      <header>
        <span class="eyebrow">低空态势 · 本地演练</span>
        <h1>地图指挥台</h1>
        <p>固定演练数据，所有操作仅记录在本机，不控制真实设备。</p>
      </header>
      <p class="map-status" aria-live="polite">{{ basemap }}</p>
      <button @click="offline">离线演练</button>
      <fieldset :disabled="!ready">
        <legend>场景</legend>
        <div class="actions">
          <button @click="rebuild()">分散设备</button>
          <button @click="rebuild(24, true)">24台同坐标重叠</button>
          <button @click="rebuild(24, true, true)">倒序创建重叠设备</button>
          <button @click="pilot?.overlapAircraft()">飞机覆盖设备</button>
          <button @click="rebuild(100)">100台分散设备</button>
        </div>
      </fieldset>
      <fieldset :disabled="!ready || !hasScene">
        <legend>查看与选择</legend>
        <div class="actions">
          <button :aria-pressed="selection === 'view'" @click="choose('view')">退出选择</button>
          <button :aria-pressed="selection === 'area'" @click="choose('area')">选择区域</button>
          <button :aria-pressed="selection === 'range'" @click="choose('range')">选择监控范围</button>
          <button :aria-pressed="selection === 'trajectory'" @click="choose('trajectory')">选择轨迹</button>
          <button @click="pilot?.toggleVisible()">显隐设备</button>
          <button @click="pilot?.toggleRanges()">显隐监控范围</button>
        </div>
        <p>查看时区域、范围与轨迹允许点击穿透，飞机与飞手优先响应。</p>
      </fieldset>
      <fieldset :disabled="!ready || !hasScene">
        <legend>动态变化</legend>
        <div class="actions">
          <button @click="pilot?.toggleStatus()">切换状态与反制演练</button>
          <button @click="pilot?.rename()">更新设备名称</button>
          <button @click="pilot?.mutate()">原地更新产品图</button>
          <button @click="pilot?.refresh()">刷新位置与轨迹</button>
          <button @click="pushing = pilot?.startPush() ?? false">{{ pushing ? "停止动态更新" : "开始动态更新" }}</button>
          <button @click="pilot?.outOfOrder()">模拟延迟更新</button>
        </div>
      </fieldset>
      <fieldset :disabled="!ready">
        <legend>地图操作</legend>
        <div class="actions">
          <button @click="layering">{{ layered ? "关闭分层" : "开启分层" }}</button>
          <button @click="dimension">切换二维 / 三维</button>
          <button @click="demand">{{ onDemand ? "持续绘制" : "按需绘制" }}</button>
          <button @click="pilot?.toggleAttach()">切换飞机登记</button>
          <button @click="clearScene">清理场景</button>
        </div>
      </fieldset>
      <p aria-live="polite">{{ capability }}</p>
      <p class="notice" aria-live="polite">{{ message }}</p>
      <ol class="candidates">
        <li v-for="(entry, index) in candidates" :key="entry.root.id">
          <button @click="pilot?.open(candidates[index])">{{ index + 1 }} · {{ entry.root.name || '监控范围' }}</button>
        </li>
      </ol>
      <section v-if="development" class="acceptance">
        <h2>开发验收</h2>
        <button :disabled="running || !ready || !hasScene" @click="sample">采样五秒帧时间与点击</button>
        <button @click="report = JSON.stringify(pilot?.operations, null, 2)">查看本地操作参数</button>
        <label for="pilot-report">验收原始数据</label>
        <textarea id="pilot-report" v-model="report" rows="8"></textarea>
      </section>
    </aside>
  </main>
</template>

<style>
html, body, #app { width: 100%; height: 100%; margin: 0; }
body { font-family: "Microsoft YaHei", sans-serif; background: #142333; color: #e3ecf4; }
button { padding: 7px 10px; border: 1px solid #486275; border-radius: 4px; background: #213a4c; color: #f0f6fc; cursor: pointer; font: inherit; font-size: 12px; }
button:hover, button[aria-pressed="true"] { background: #126d7d; border-color: #49bbc7; }
button:focus-visible { outline: 2px solid #ffe28a; outline-offset: 2px; }
button:disabled { opacity: 0.5; cursor: wait; }
.business-page, .map-host { width: 100%; height: 100%; }
.panel { position: absolute; z-index: 2000; left: 16px; top: 16px; bottom: 16px; width: 290px; padding: 18px; box-sizing: border-box; overflow: auto; background: #102333ed; border: 1px solid #4b6578; border-radius: 8px; box-shadow: 0 8px 36px #0008; }
.eyebrow { color: #6fd3d4; font-size: 12px; letter-spacing: 2px; }
h1 { margin: 8px 0; font-size: 25px; font-weight: 500; }
p { font-size: 12px; line-height: 1.7; color: #bacbd7; }
.map-status { color: #8ae0ca; }
fieldset { margin: 18px 0 0; padding: 12px 0 0; border: 0; border-top: 1px solid #385366; }
legend { font-size: 13px; color: #d9e8ef; padding-right: 12px; }
.actions { display: flex; flex-wrap: wrap; gap: 7px; }
.notice { padding: 10px; background: #1b4053; border-left: 2px solid #71d9cf; }
.candidates { padding-left: 20px; }
.candidates li { margin: 6px 0; }
.pilot-info { color: #edf4fa; padding: 8px; background: #142c3d; }
.pilot-info button { margin: 5px; }
.acceptance { border-top: 1px solid #647b8e; padding-top: 12px; }
.acceptance h2 { font-size: 14px; }
.acceptance label { display: block; margin-top: 12px; font-size: 12px; }
.acceptance textarea { width: 100%; box-sizing: border-box; background: #081826; color: #d3e4eb; }
@media (max-width: 720px) { .panel { width: 240px; left: 8px; top: 8px; bottom: 8px; padding: 12px; } }
</style>
