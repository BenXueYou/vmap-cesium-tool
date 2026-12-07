<template>
  <main class="ordering-page">
    <div ref="mapHost" class="map-host"></div>
    <aside class="controls">
      <h1>地图分层</h1>
      <p>蓝：在线设备　灰：离线设备<br>粉：飞机　黄：飞手　青：轨迹</p>
      <div class="actions">
        <button @click="rebuild(false)">重建</button>
        <button @click="rebuild(true)">倒序重建</button>
        <button @click="toggleLayering">{{ layered ? "关闭分层" : "开启分层" }}</button>
        <button @click="switchStatus">切换设备状态</button>
        <button @click="toggleVisible">显隐飞机与飞手</button>
        <button @click="toggleShapes">显隐区域与轨迹</button>
        <button :aria-pressed="interactionMode === 'select-area'" @click="setInteractionMode('select-area')">选择区域</button>
        <button :aria-pressed="interactionMode === 'select-range'" @click="setInteractionMode('select-range')">选择监控范围</button>
        <button :aria-pressed="interactionMode === 'select-trajectory'" @click="setInteractionMode('select-trajectory')">选择轨迹</button>
        <button :aria-pressed="interactionMode === 'view'" @click="setInteractionMode('view')">退出选择</button>
        <button @click="overlapAircraft">飞机移至设备</button>
        <button @click="overlapRange">设备移至范围</button>
        <button @click="mutateImage">更新设备名称</button>
        <button @click="updateImageAsync">加载设备图片</button>
        <button @click="rebuild(false, 24)">24台设备重叠</button>
        <button @click="toggleDimension">切换二维 / 三维</button>
        <button :aria-pressed="editing" @click="toggleEditing">{{ editing ? "结束编辑" : "编辑区域" }}</button>
        <button @click="toggleAircraftRegistration">{{ aircraftRegistered ? "解绑飞机" : "登记飞机" }}</button>
        <button @click="toggleRenderMode">{{ renderOnDemand ? "持续绘制" : "按需绘制" }}</button>
        <button @click="clear">清空</button>
        <button @click="disposeScene">移除场景</button>
      </div>
      <p>{{ interactionHelp[interactionMode] }}</p>
      <p aria-live="polite">{{ message }}</p>
      <ol>
        <li v-for="entry in candidates" :key="entry.entity.id">
          <button @click="openInfoWindow(entry)">{{ entry.entity.name }}</button>
        </li>
      </ol>
    </aside>
  </main>
</template>

<script setup lang="ts">
import {
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
} from "vue";
import * as Cesium from "cesium";
import {
  compareOverlayOrder,
  createOverlayOrdering,
  OverlayService,
  type OverlayOrderingSession,
  type OrderedOverlay,
} from "../../src/index";
import { InfoWindow } from "../../src/core/entities/InfoWindow";
import {
  buildScenario,
  center,
  deviceImage,
  deviceImagesReady,
} from "./fixtures";

const mapHost = ref<HTMLDivElement>();
const message = ref("点击地图查看对象");
const candidates = shallowRef<OrderedOverlay[]>([]);
const layered = ref(false);
const editing = ref(false);
const aircraftRegistered = ref(true);
const renderOnDemand = ref(false);
type InteractionMode = "view" | "select-area" | "select-range" | "select-trajectory";
const interactionMode = ref<InteractionMode>("view");
const interactionHelp: Record<InteractionMode, string> = {
  view: "查看模式：区域、范围和轨迹允许点击穿透；飞机与飞手优先响应。",
  "select-area": "区域选择：只选择绘制区域。点击“退出选择”恢复设备查看。",
  "select-range": "范围选择：只选择监控范围。点击“退出选择”恢复设备查看。",
  "select-trajectory": "轨迹选择：只选择飞行轨迹。点击“退出选择”恢复设备查看。",
};
let viewer: Cesium.Viewer | undefined;
let ordering: OverlayOrderingSession | undefined;
let sceneEntities: Cesium.Entity[] = [];
let detachers = new Map<string, () => void>();
let editService: OverlayService | undefined;
let infoWindow: InfoWindow | undefined;
let imageRevision = 0;

function rebuild(reverse: boolean, count = 4): void {
  if (!viewer) return;
  if (!ordering) createSession();
  if (!ordering) return;
  imageRevision++;
  stopEditing();
  infoWindow?.destroy();
  ordering.clear();
  editService?.removeAllOverlays();
  sceneEntities.forEach((entity) =>
    viewer!.entities.remove(entity),
  );
  setInteractionMode("view");
  const scenario = buildScenario(ordering, viewer, editService!, reverse, count);
  sceneEntities = scenario.entities;
  detachers = scenario.detachers;
  aircraftRegistered.value = true;
  candidates.value = [];
  message.value = count === 24 ? "24台设备位于同一点，点击设备查看全部" : `已显示${count}台设备`;
}

function setInteractionMode(mode: InteractionMode): void {
  interactionMode.value = mode;
  ordering?.setInteractionGroups(mode === "view" ? ["device", "aircraft"] : [mode.slice(7)]);
  infoWindow?.destroy();
  candidates.value = [];
  message.value = mode === "view" ? "已退出选择，可以点击设备" : "请点击地图选择对象";
}

function createSession(): void {
  if (!viewer) return;
  ordering = createOverlayOrdering(viewer, { mode: layered.value ? "strict-2d" : "native" });
  editService = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
  ordering.setInteractionGroups(["device", "aircraft"]);
  ordering.onOverlayClick(({ candidates: entries }) => {
    candidates.value = entries.filter((entry): entry is OrderedOverlay =>
      entry.layerOrder !== undefined,
    );
    message.value = entries.length ? `命中${entries.length}个对象` : "此处没有对象";
  });
}

function disposeScene(): void {
  clear();
  ordering?.destroy();
  ordering = undefined;
  editService?.destroy();
  editService = undefined;
  message.value = "场景已移除，点击“重建”重新显示";
}

function stopEditing(): void {
  editService?.stopOverlayEdit();
  editService?.clearSelection();
  editing.value = false;
}

function toggleEditing(): void {
  if (!viewer || !ordering) return;
  if (editing.value) {
    stopEditing();
    message.value = "区域编辑已结束";
    return;
  }
  const area = sceneEntities.find((entity) =>
    entity.id === "area",
  );
  if (!area) return;
  // 独立服务共享点击协调器；编辑时使用已有原生控制点交互。
  if (!editService) return;
  editing.value = editService.startOverlayEdit(area);
  infoWindow?.destroy();
  candidates.value = [];
  message.value = editing.value ? "拖动区域控制点调整形状，完成后点击“结束编辑”" : "区域暂时无法编辑";
}

function toggleAircraftRegistration(): void {
  if (!viewer || !ordering) return;
  const entity = sceneEntities.find((item) =>
    item.id === "aircraft",
  );
  if (!entity) return;
  if (aircraftRegistered.value) {
    detachers.get("aircraft")?.();
    detachers.delete("aircraft");
    message.value = "飞机保留在地图中，点击“登记飞机”恢复分层";
  } else {
    detachers.set("aircraft", ordering.attachOrderedEntity(entity, {
      layerOrder: 40,
      orderIndex: 0,
      interaction: { group: "aircraft", priority: 1 },
    }));
    message.value = "飞机已加入分层";
  }
  aircraftRegistered.value = !aircraftRegistered.value;
}

function toggleRenderMode(): void {
  if (!viewer) return;
  renderOnDemand.value = !renderOnDemand.value;
  viewer.scene.requestRenderMode = renderOnDemand.value;
  viewer.scene.maximumRenderTimeChange = renderOnDemand.value ? Infinity : 0;
  viewer.scene.requestRender();
  message.value = renderOnDemand.value ? "地图按变化绘制" : "地图持续绘制";
}

function openInfoWindow(entry: OrderedOverlay): void {
  if (!viewer) return;
  const position = entry.entity.position?.getValue(viewer.clock.currentTime);
  if (!position) return;
  infoWindow?.destroy();
  const content = document.createElement("div");
  const button = document.createElement("button");
  button.textContent = `确认选择${entry.entity.name}`;
  button.addEventListener("click", () => {
    message.value = `已选择${entry.entity.name}`;
    infoWindow?.destroy();
    infoWindow = undefined;
  });
  content.append(button);
  infoWindow = new InfoWindow(viewer, {
    position,
    content,
    closable: false,
    pixelOffset: new Cesium.Cartesian2(0, -50),
  });
}

function toggleLayering(): void {
  layered.value = !layered.value;
  ordering?.setMode(layered.value ? "strict-2d" : "native");
  message.value = layered.value ? "已开启分层" : "已关闭分层";
}

function toggleShapes(): void {
  sceneEntities.forEach((entity) => {
    if (entity.polygon || entity.ellipse || entity.polyline) entity.show = !entity.show;
  });
}

function mutateImage(): void {
  const entity = ordering?.entries.find((entry) =>
    entry.entity.id === "device-1",
  )?.entity;
  const image = entity?.billboard?.image?.getValue(viewer!.clock.currentTime);
  if (!(image instanceof HTMLCanvasElement)) return;
  const context = image.getContext("2d")!;
  context.fillStyle = "#15243b";
  context.fillRect(6, 69, 148, 25);
  context.fillStyle = "#ffffff";
  context.fillText("设备名称已更新", 80, 88);
  ordering?.invalidateImage(entity!);
  message.value = "设备名称已更新";
}

async function updateImageAsync(): Promise<void> {
  const entity = ordering?.entries.find((entry) =>
    entry.entity.id === "device-1",
  )?.entity;
  if (!entity?.billboard) return;
  const revision = ++imageRevision;
  const online = ordering!.entries.find((entry) =>
    entry.entity === entity,
  )!.pickPriority > 0;
  const image = new Image();
  image.src = deviceImage("设备图片已加载", online).toDataURL();
  await image.decode();
  // 仅更新原对象，重建或状态改变后不应用过期异步结果。
  if (revision !== imageRevision || !ordering?.entries.some((entry) =>
    entry.entity === entity,
  )) return;
  entity.billboard.image = new Cesium.ConstantProperty(image);
  ordering?.invalidateImage(entity);
  message.value = "设备图片已加载";
}

function switchStatus(): void {
  imageRevision++;
  const entry = ordering?.entries.find((item) =>
    item.entity.id === "device-1",
  );
  if (!entry?.entity.billboard || !ordering) return;
  const online = entry.pickPriority === 0;
  entry.entity.billboard.image = new Cesium.ConstantProperty(deviceImage("设备1", online));
  ordering.setOverlayOrder(entry.entity, { pickPriority: online ? 1 : 0 });
  candidates.value = [...candidates.value].map((candidate) =>
    candidate.entity === entry.entity ? { ...candidate, pickPriority: online ? 1 : 0 } : candidate,
  ).sort(compareOverlayOrder);
  message.value = online ? "设备1在线" : "设备1离线";
}

function toggleVisible(): void {
  ordering?.entries.forEach(({ entity }) => {
    if (entity.id === "aircraft" || entity.id === "pilot") entity.show = !entity.show;
  });
}

function overlapAircraft(): void {
  const entity = ordering?.entries.find((entry) =>
    entry.entity.id === "aircraft",
  )?.entity;
  if (entity) entity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(...center));
}

function overlapRange(): void {
  ordering?.entries.forEach(({ entity, interaction }) => {
    if (interaction?.group !== "device") return;
    entity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(116.397, 39.9));
  });
  candidates.value = [];
  message.value = "设备已移至监控范围中心";
}

function toggleDimension(): void {
  if (!viewer) return;
  if (viewer.scene.mode === Cesium.SceneMode.SCENE2D) {
    viewer.scene.morphTo3D(0);
    message.value = "三维地图";
  } else {
    viewer.scene.morphTo2D(0);
    message.value = "二维地图";
  }
}

function clear(): void {
  imageRevision++;
  stopEditing();
  infoWindow?.destroy();
  ordering?.clear();
  editService?.removeAllOverlays();
  sceneEntities.forEach((entity) =>
    viewer?.entities.remove(entity),
  );
  sceneEntities = [];
  detachers.clear();
  candidates.value = [];
  message.value = "地图已清空";
}

onMounted(async () => {
  if (!mapHost.value) return;
  await deviceImagesReady;
  if (!mapHost.value) return;
  viewer = new Cesium.Viewer(mapHost.value, {
    baseLayer: false,
    baseLayerPicker: false,
    geocoder: false,
    animation: false,
    timeline: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    sceneMode: Cesium.SceneMode.SCENE2D,
  });
  viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#233950");
  viewer.imageryLayers.addImageryProvider(new Cesium.GridImageryProvider({
    cells: 16,
    color: Cesium.Color.SLATEGRAY,
    glowWidth: 0,
    backgroundColor: Cesium.Color.fromCssColorString("#233950"),
  }));
  viewer.camera.setView({
    destination: Cesium.Rectangle.fromDegrees(116.378, 39.893, 116.402, 39.907),
  });
  createSession();
  rebuild(false);
});

onBeforeUnmount(() => {
  imageRevision++;
  infoWindow?.destroy();
  ordering?.destroy();
  editService?.destroy();
  viewer?.destroy();
});
</script>

<style scoped>
:global(body) { margin: 0; overflow: hidden; }
.ordering-page { position: relative; width: 100vw; height: 100vh; color: #edf5ff; background: #233950; }
.map-host { width: 100%; height: 100%; }
.controls { position: absolute; top: 16px; left: 16px; z-index: 100; width: 260px; max-height: 88vh; padding: 16px; overflow: auto; background: #112035ed; border-radius: 10px; }
h1 { margin: 0 0 12px; font-size: 20px; }
p { font-size: 13px; line-height: 1.6; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
button { padding: 8px 10px; color: #edf5ff; background: #274c73; border: 1px solid #709ac1; border-radius: 5px; cursor: pointer; }
ol { padding-left: 24px; }
li { margin: 5px 0; }
</style>
