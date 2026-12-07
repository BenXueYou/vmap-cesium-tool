import * as Cesium from "cesium";
import { effectScope, shallowRef } from "vue";
import {
  createOverlayOrdering,
  OverlayService,
  type OrderedOverlay,
  type OrderedEntityOptions,
} from "../../../src/index";
import { InfoWindow } from "../../../src/core/entities/InfoWindow";
import { useLargeScreenDeviceRenderer } from "./source/useLargeScreenDeviceRenderer";
import { useOverlayPolylineLayer } from "./source/useOverlayPolylineLayer";
import { createUavSvgIcon, createFlyerSvgIcon, svgToDataUrl } from "./source/aircraftIcons";
import { resolveLargeScreenDeviceOnlineStatus } from "./source/useLargeScreenDeviceData";
import { buildMockOperation, center, createDevices, mission, type MockAction } from "./fixtures";
import { readImageUpdates, type PilotViewer } from "./imageAdapter";
import type { LargeScreenDeviceRecord } from "./source/useLargeScreenDeviceData";
import { quantiles } from "../benchmark";

export type SelectionMode = "view" | "area" | "range" | "trajectory";

/** 业务装配层只管理对象和公共接口；渲染、alpha 拾取与协调器全部由组件负责。 */
export function createBusinessPilot(
  viewer: Cesium.Viewer,
  notify: (message: string) => void,
  onCandidates: (entries: OrderedOverlay[]) => void,
) {
  const viewerBaseline = {
    entities: viewer.entities.values.length,
    canvases: viewer.container.querySelectorAll("canvas").length,
    preRender: viewer.scene.preRender.numberOfListeners,
    postRender: viewer.scene.postRender.numberOfListeners,
  };
  // 业务整体层序与设备内部排序分开；区域和范围使用不同几何平面。
  const ordering = createOverlayOrdering(viewer, {
    mode: "strict-2d",
    unsupported: "native",
    layers: [
      { layerOrder: -10, kind: "geometry" },
      { layerOrder: 0, kind: "geometry" },
      { layerOrder: 10, kind: "billboard" },
      { layerOrder: 20, kind: "billboard" },
      { layerOrder: 30, kind: "geometry" },
      { layerOrder: 40, kind: "billboard" },
    ],
  });
  const overlays = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
  const symbols = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
  const scope = effectScope();
  const detachers = new Map<Cesium.Entity, () => void>();
  const tracked = new Set<Cesium.Entity>();
  const operations: unknown[] = [];
  let devices = createDevices();
  let reverse = false;
  let ranges = true;
  let visible = true;
  let mode: SelectionMode = "view";
  let timer: ReturnType<typeof setInterval> | undefined;
  let tick = 0;
  let generation = 0;
  let destroyed = false;
  let info: InfoWindow | undefined;
  let aircraft: Cesium.Entity | undefined;
  let pilot: Cesium.Entity | undefined;
  let line: ReturnType<ReturnType<typeof useOverlayPolylineLayer>["addLine"]>;
  let points: number[][] = [];
  const targets = shallowRef<Record<string, { longitude: number; latitude: number }>>({});
  const attach = (entity: Cesium.Entity, order: OrderedEntityOptions) => {
    if (detachers.has(entity)) return;
    detachers.set(entity, ordering.attachOrderedEntity(entity, order));
  };
  const remove = (entity: Cesium.Entity) => {
    detachers.get(entity)?.();
    detachers.delete(entity);
    tracked.delete(entity);
    return viewer.entities.remove(entity);
  };
  const rangeEntities = {
    add(options: Cesium.Entity.ConstructorOptions) {
      const entity = viewer.entities.add(options);
      tracked.add(entity);
      attach(entity, { layerOrder: 0, interaction: { group: "range" } });
      return entity;
    },
    remove,
    getById: (id: string) => viewer.entities.getById(id),
  };
  const facade = {
    entities: rangeEntities,
    scene: viewer.scene,
    pilotViewer: viewer,
    pilotOrdering: ordering,
  } as unknown as PilotViewer;
  const renderer = scope.run(() => useLargeScreenDeviceRenderer({
    viewer: shallowRef(facade),
    optoelectronicTargets: targets,
    addIcon(options) {
      const icon = overlays.addIcon({
        ...options,
        width: options.width ?? options.size?.width ?? 64,
        height: options.height ?? options.size?.height ?? 64,
        horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Infinity,
        clickHighlight: false,
        selectable: true,
      }).getEntity();
      tracked.add(icon);
      return icon;
    },
    addLabel(options) {
      const entity = overlays.addLabel(options).getEntity();
      tracked.add(entity);
      // 雷达刻度在 renderDeviceLayer 后与设备名称分开登记。
      return entity;
    },
    addDashedCircle(options) {
      const origin = Cesium.Cartesian3.fromDegrees(...options.center as [number, number, number]);
      const frame = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
      const segments = Math.min(128, Math.max(48, Math.ceil(Math.sqrt(options.radius) * 2)));
      const positions = Array.from({ length: segments + 1 }, (_, index) => {
        const angle = index / segments * 2 * Math.PI;
        return Cesium.Matrix4.multiplyByPoint(frame, new Cesium.Cartesian3(
          options.radius * Math.cos(angle), options.radius * Math.sin(angle), 0,
        ), new Cesium.Cartesian3());
      });
      return rangeEntities.add({
        polyline: {
          positions,
          width: options.width,
          material: new Cesium.PolylineDashMaterialProperty({
            color: Cesium.Color.fromCssColorString(options.color),
            dashLength: options.dashLength,
          }),
          clampToGround: false,
        },
      });
    },
    removeIcon(ids) {
      for (const id of Object.values(ids)) {
        const entity = viewer.entities.getById(String(id));
        if (!entity) continue;
        detachers.get(entity)?.();
        detachers.delete(entity);
        tracked.delete(entity);
        overlays.removeOverlay(entity.id);
      }
    },
    removeDashedCircle(_viewer, entity) { remove(entity); },
  }))!;
  const trajectory = useOverlayPolylineLayer({
    viewer: shallowRef(viewer),
    normalizePositions: (input) => input,
    requestRender: () => viewer.scene.requestRender(),
    trackEntity(entity) {
      tracked.add(entity);
      attach(entity, { layerOrder: 30, interaction: { group: "trajectory" } });
    },
  });
  function synchronize() {
    renderer.renderDeviceLayer({
      devices: reverse ? [...devices].reverse() : devices,
      isHidingOfflineDevice: visible,
      isHidingOnlineDevice: visible,
      isHidingRange: ranges,
      isShowingCountermeasureArea: ranges,
      isShowingOptoelectronicArea: ranges,
      isShowingRadarArea: ranges,
      countermeasureDeviceVisibility: {
        offline: visible,
        online: visible,
        countering: visible,
      },
      isHidingDeviceModel: {},
    });
    renderer.deviceMarkerIds.value.forEach((marker) => {
      const index = devices.findIndex((device) =>
        String(device.deviceNo) === String(marker.deviceNo),
      );
      const device = devices[index];
      const icon = viewer.entities.getById(String(marker.id.icon));
      const label = viewer.entities.getById(String(marker.id.label));
      if (!icon || !label) return;
      const order = {
        layerOrder: 10,
        pickPriority: resolveLargeScreenDeviceOnlineStatus(device),
        orderIndex: index,
        interaction: { group: "device" },
      };
      attach(icon, order);
      attach(label, { ...order, root: icon });
      ordering.setOverlayOrder(icon, order);
      ordering.setOverlayOrder(label, order);
      icon.name = device.deviceName;
      label.name = device.deviceName;
    });
    for (const entity of tracked) {
      if (entity.label && !detachers.has(entity)) attach(entity, { layerOrder: 10 });
    }
    viewer.scene.requestRender();
  }
  function setMode(next: SelectionMode) {
    mode = next;
    ordering.setInteractionGroups(next === "view" ? ["device", "aircraft"] : [next]);
    info?.destroy();
    info = undefined;
    onCandidates([]);
  }
  function selectDevice(entry: OrderedOverlay): LargeScreenDeviceRecord | undefined {
    const marker = renderer.deviceMarkerIds.value.find((item) =>
      String(item.id.icon) === entry.root.id,
    );
    return devices.find((device) =>
      String(device.deviceNo) === String(marker?.deviceNo),
    );
  }
  function record(action: MockAction, device: LargeScreenDeviceRecord) {
    try {
      const operation = buildMockOperation(action, device);
      operations.push({ action, selected: { ...device }, operation });
      notify(`本地演练已记录：${device.deviceName}，未向真实设备发送指令`);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }
  function open(entry: OrderedOverlay) {
    info?.destroy();
    const position = entry.root.position?.getValue(viewer.clock.currentTime);
    if (!position) return;
    const content = document.createElement("div");
    content.className = "pilot-info";
    const device = selectDevice(entry);
    const heading = document.createElement("strong");
    heading.textContent = device?.deviceName ?? entry.root.name ?? "地图对象";
    content.append(heading);
    if (device) {
      const summary = document.createElement("p");
      summary.textContent = `${device.deviceNo} · ${resolveLargeScreenDeviceOnlineStatus(device) ? "在线" : "离线"}`;
      content.append(summary);
      const choices: [MockAction, string][] = [["detail", "详情演练"]];
      if (device.categoryCode === "JAM") choices.push(["counter", "反制演练"]);
      if (device.categoryCode === "EOD") choices.push(["tracking", "光电追踪演练"]);
      choices.forEach(([action, text]) => {
        const button = document.createElement("button");
        button.textContent = text;
        button.addEventListener("click", () => record(action, {
          ...device,
          longitude: Number(device.longitude),
          latitude: Number(device.latitude),
        }));
        content.append(button);
      });
    }
    info = new InfoWindow(viewer, {
      position,
      content,
      width: 325,
      closable: true,
      anchorPixel: 18,
      tailGap: 24,
      positionOffset: "bottom",
      updateInterval: 200,
      hideWhenOutOfView: true,
    });
  }
  const offClick = ordering.onOverlayClick(({ candidates: entries }) => {
    const candidates = entries.filter((entry): entry is OrderedOverlay =>
      entry.layerOrder !== undefined,
    );
    onCandidates(candidates);
    notify(candidates.length ? `已选中${candidates.length}个对象` : "此处没有对象");
    if (candidates.length === 1) open(candidates[0]);
  });
  function clear() {
    generation++;
    if (timer) clearInterval(timer);
    timer = undefined;
    info?.destroy();
    info = undefined;
    renderer.clearRenderedDevices();
    for (const entity of [...tracked]) remove(entity);
    overlays.removeAllOverlays();
    symbols.getOrdering()!.clear();
    symbols.removeAllOverlays();
    trajectory.clearLineEntities();
    aircraft = undefined;
    pilot = undefined;
    line = null;
    onCandidates([]);
    viewer.scene.requestRender();
  }
  function rebuild(count = 8, overlap = false, reversed = false) {
    clear();
    reverse = reversed;
    devices = createDevices(count, overlap);
    viewer.camera.setView({
      destination: Cesium.Rectangle.fromDegrees(
        center[0] - (count > 24 ? 0.022 : 0.016),
        center[1] - (count > 24 ? 0.016 : 0.009),
        center[0] + (count > 24 ? 0.022 : 0.016),
        center[1] + (count > 24 ? 0.016 : 0.009),
      ),
    });
    tick = 0;
    targets.value = { "2003": { longitude: mission.longitude, latitude: mission.latitude } };
    synchronize();
    points = [
      [center[0] - 0.009, center[1] - 0.002, 90],
      [center[0], center[1], 105],
      [mission.longitude, mission.latitude, mission.altitude],
    ];
    line = trajectory.addLine(points, "#FF578D", 0, { width: 5, texture: 1 });
    aircraft = symbols.addIcon({
      position: [mission.longitude, mission.latitude, mission.altitude],
      image: svgToDataUrl(createUavSvgIcon("#FF578D")),
      width: 46,
      height: 46,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
      disableDepthTestDistance: Infinity,
      layerOrder: 40,
      interaction: { group: "aircraft", priority: 1 },
    }).getEntity();
    aircraft.name = "飞机701";
    pilot = symbols.addIcon({
      position: [center[0] + 0.007, center[1] - 0.003, 0],
      image: svgToDataUrl(createFlyerSvgIcon("#FFBC45")),
      width: 40,
      height: 49,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
      disableDepthTestDistance: Infinity,
      layerOrder: 20,
      interaction: { group: "aircraft", priority: 1 },
    }).getEntity();
    pilot.name = "飞手701";
    const area = overlays.addPolygon({
      positions: [
        [center[0] - 0.007, center[1] - 0.005],
        [center[0] + 0.007, center[1] - 0.005],
        [center[0] + 0.007, center[1] + 0.005],
        [center[0] - 0.007, center[1] + 0.005],
      ],
      material: Cesium.Color.fromCssColorString("#EC6C43").withAlpha(0.18),
      outline: true,
      outlineColor: "#EC6C43",
      renderMode: "entity",
      layerOrder: -10,
      interaction: { group: "area" },
    }).getEntity();
    area.name = "演练防区";
    if (area.polygon) area.polygon.zIndex = new Cesium.ConstantProperty(0);
    setMode("view");
    notify(overlap ? `${count}台设备完全重叠于同一坐标，${count / 2}台在线、${count / 2}台离线` : `已显示${count}台设备、飞机与飞手`);
  }
  function refresh() {
    if (!aircraft) return;
    tick++;
    const point = [mission.longitude + tick * 0.00008, mission.latitude + Math.sin(tick / 4) * 0.0003, mission.altitude];
    line?.appendFn(point);
    points.push(point);
    aircraft!.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(
      point[0], point[1], point[2],
    ));
    synchronize();
  }
  function resources() {
    return {
      entities: viewer.entities.values.length,
      ownedRegistrations: detachers.size,
      registrations: ordering.entries.length,
      canvases: viewer.container.querySelectorAll("canvas").length,
      preRender: viewer.scene.preRender.numberOfListeners,
      postRender: viewer.scene.postRender.numberOfListeners,
    };
  }
  const baseline = resources();
  setMode("view");
  return {
    ordering,
    viewer,
    operations,
    readImageUpdates,
    baseline,
    viewerBaseline,
    rebuild,
    clear,
    open,
    refresh,
    resources,
    setMode,
    get devices() { return devices; },
    get mode() { return mode; },
    get markers() { return renderer.deviceMarkerIds.value; },
    get aircraft() { return aircraft; },
    screenPoint(id: string, offsetY = 0) {
      const entity = viewer.entities.getById(id);
      const position = entity?.position?.getValue(viewer.clock.currentTime);
      if (!position) return undefined;
      const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, position);
      if (!point) return undefined;
      return { x: point.x, y: point.y + offsetY };
    },
    toggleStatus() {
      devices[0].online = devices[0].online === 1 ? 0 : 1;
      devices[3].online = 1;
      devices[3].countermeasureExecuting = !devices[3].countermeasureExecuting;
      synchronize();
    },
    rename() {
      devices[0].deviceName = `雷达名称${Date.now() % 1000}`;
      synchronize();
    },
    mutate() {
      const entity = viewer.entities.getById(String(renderer.deviceMarkerIds.value[0]?.id.icon));
      const image = entity?.billboard?.image?.getValue(viewer.clock.currentTime);
      if (!(image instanceof HTMLCanvasElement) || !entity) return;
      const context = image.getContext("2d")!;
      context.fillStyle = "#FFBC45";
      context.fillRect(45, 35, 30, 20);
      ordering.invalidateImage(entity);
    },
    toggleVisible() { visible = !visible; synchronize(); },
    toggleRanges() { ranges = !ranges; synchronize(); },
    startPush() {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      } else timer = setInterval(refresh, 1000);
      return !!timer;
    },
    overlapAircraft() {
      if (!aircraft) return;
      const device = devices[0];
      // 保留真实飞行高度，只改变演练航迹位置。
      aircraft!.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(
        Number(device.longitude), Number(device.latitude), mission.altitude,
      ));
      viewer.scene.requestRender();
    },
    toggleAttach() {
      if (!aircraft) return false;
      const session = symbols.getOrdering()!;
      const registered = session.entries.some((entry) =>
        entry.entity === aircraft,
      );
      if (registered) {
        // 自动登记由服务管理；使用公共会话 clear 解绑后实体仍由原服务持有。
        session.clear();
      } else {
        for (const entity of [aircraft, pilot!]) session.attachOrderedEntity(entity, {
          layerOrder: entity === aircraft ? 40 : 20,
          interaction: { group: "aircraft", priority: 1 },
        });
      }
      return !registered;
    },
    async transactionRace() {
      const entity = viewer.entities.getById(String(renderer.deviceMarkerIds.value[0]?.id.icon));
      if (!entity) return;
      const previous = entity.billboard!.image!.getValue(viewer.clock.currentTime) as HTMLCanvasElement;
      const copy = () => {
        const canvas = document.createElement("canvas");
        canvas.width = previous.width;
        canvas.height = previous.height;
        canvas.getContext("2d")!.drawImage(previous, 0, 0);
        return canvas;
      };
      const older = ordering.replaceImage(entity, copy()).then(
        () => "submitted",
        (error) => error.code,
      );
      const latest = await ordering.replaceImage(entity, copy());
      return { older: await older, latest: latest.phase };
    },
    async outOfOrder() {
      const current = generation;
      const device = devices[0];
      const entity = viewer.entities.getById(String(renderer.deviceMarkerIds.value[0]?.id.icon));
      if (!entity) return;
      const first = { ...device, deviceName: "过期名称" };
      await new Promise<void>((resolve) => {
        setTimeout(() => {
          if (generation === current) {
            device.deviceName = "最新名称";
            synchronize();
          }
          resolve();
        }, 80);
        setTimeout(() => {
          // 模拟业务缓存身份/imageKey 保护；旧响应不覆盖最新数据。
          if (generation !== current || device.deviceName === "最新名称") return;
          Object.assign(device, first);
          synchronize();
        }, 450);
      });
    },
    async sample(duration = 5000) {
      const frames: number[] = [];
      const clicks: number[] = [];
      const refreshes: number[] = [];
      const started = performance.now();
      let last = started;
      const off = viewer.scene.postRender.addEventListener(() => {
        const now = performance.now();
        frames.push(now - last);
        last = now;
      });
      const interval = setInterval(() => {
        const before = performance.now();
        refresh();
        refreshes.push(performance.now() - before);
        const entity = viewer.entities.getById(String(renderer.deviceMarkerIds.value[0]?.id.icon));
        const position = entity?.position?.getValue(viewer.clock.currentTime);
        const screen = position && Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, position);
        if (!screen) return;
        screen.y -= 25;
        const click = performance.now();
        ordering.pickOverlays(screen);
        clicks.push(performance.now() - click);
      }, 500);
      await new Promise((resolve) => setTimeout(resolve, duration));
      off();
      clearInterval(interval);
      return {
        duration: performance.now() - started,
        count: devices.length,
        mode: ordering.getStatus(),
        viewport: [innerWidth, innerHeight],
        dpr: devicePixelRatio,
        userAgent: navigator.userAgent,
        frameIntervals: frames,
        pickLatency: clicks,
        refreshCPU: refreshes,
        summary: {
          frames: quantiles(frames),
          picks: quantiles(clicks),
          refreshes: quantiles(refreshes),
        },
        resources: resources(),
      };
    },
    destroy() {
      if (destroyed) return;
      clear();
      offClick();
      scope.stop();
      symbols.destroy();
      overlays.destroy();
      ordering.destroy();
      destroyed = true;
    },
  };
}

export type BusinessPilot = ReturnType<typeof createBusinessPilot>;
