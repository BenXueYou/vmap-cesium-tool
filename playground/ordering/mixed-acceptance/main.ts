import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import { Ring } from "../../../src/core/entities/Ring";

const container = document.querySelector<HTMLElement>("#map")!;
const viewer = new Cesium.Viewer(container, {
  baseLayer: false, skyBox: false, skyAtmosphere: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  sceneMode: Cesium.SceneMode.SCENE2D, orderIndependentTranslucency: false,
  contextOptions: { webgl: { antialias: false } },
});
viewer.clock.shouldAnimate = false;
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#203040");
viewer.scene.globe.showGroundAtmosphere = false;
viewer.scene.fog.enabled = false;
viewer.scene.highDynamicRange = false;
viewer.scene.postProcessStages.fxaa.enabled = false;
viewer.scene.screenSpaceCameraController.enableInputs = false;
viewer.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
viewer.entities.remove(viewer.entities.add({ id: "warmup" }));

function camera() {
  viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
}
camera();

const serviceOptions = { enableHoverHandler: false, clickPickMinIntervalMs: 0 };
const services = [new OverlayService(viewer, serviceOptions)];
const events: string[] = [];
const mapClick = () => events.push("map");
viewer.screenSpaceEventHandler.setInputAction(mapClick, Cesium.ScreenSpaceEventType.LEFT_CLICK);
function observe(service: OverlayService, index: number) {
  service.onOverlayClick(event => {
    events.push(`service-${index}:${event.candidates.map(candidate => candidate.root.id).join(",")}`);
  });
}
observe(services[0], 0);

type Kind = "marker" | "icon" | "svg" | "label" | "polyline" | "polygon" | "rectangle" | "circle" | "ring" | "window";
type Input = {
  kind: Kind; id: string; color: string; edge?: string; layerOrder?: number; pickPriority?: number; orderIndex?: number;
  owner?: number; x?: number; y?: number; selectable?: boolean; callback?: boolean; hole?: boolean; url?: string;
};

function image(color: string, hole = false) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const brush = canvas.getContext("2d")!;
  brush.fillStyle = color;
  brush.fillRect(0, 0, 96, 96);
  if (hole) brush.clearRect(36, 36, 24, 24);
  return canvas;
}

function svg(color: string) {
  const fill = Cesium.Color.fromCssColorString(color).toCssHexString();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="${fill}"/></svg>`;
}

const owners = new Map<string, OverlayService>();
function owner(id: string) { return owners.get(id)!; }
function overlay(id: string) { return owner(id).getOverlay(id)!; }

function add(input: Input) {
  const { kind, id, color, edge, layerOrder, orderIndex, pickPriority, selectable, callback = true,
    owner: index = 0, x = 0, y = 0 } = input;
  const lon = 120 + x, lat = 30 + y;
  const options = { id, layerOrder, pickPriority, orderIndex, selectable, selectionHighlight: false,
    interaction: { group: id, priority: id === "a" ? -999 : 999 },
    position: [lon, lat] as [number, number],
    onClick: callback ? (entity: Cesium.Entity) => events.push(`root:${entity.id}`) : undefined };
  const points: [number, number][] = [[lon - .00035, lat - .00035], [lon + .00035, lat - .00035],
    [lon + .00035, lat + .00035], [lon - .00035, lat + .00035]];
  const verticalOrigin = Cesium.VerticalOrigin.CENTER;
  const service = services[index];
  const instance = (() => {
    switch (kind) {
      case "marker": return service.addMarker({ ...options, color, pixelSize: 100, outlineWidth: 0 });
      case "icon": return service.addIcon({ ...options, image: input.url ?? image(color, input.hole), verticalOrigin });
      case "svg": return service.addSvg({ ...options, svg: svg(color), verticalOrigin });
      case "label": return service.addLabel({ ...options, text: "TEXT", font: "24px sans-serif", verticalOrigin,
        showBackground: true, backgroundColor: color, backgroundPadding: new Cesium.Cartesian2(20, 20),
        fillColor: color, style: Cesium.LabelStyle.FILL });
      case "polyline": return service.addPolyline({ ...options, positions: [[lon - .0006, lat], [lon + .0006, lat]],
        width: 26, material: color });
      case "polygon": return service.addPolygon({ ...options, positions: points, renderMode: "entity", clampToGround: false,
        material: color, outline: !!edge, outlineColor: edge, outlineWidth: 12 });
      case "rectangle": return service.addRectangle({ ...options, coordinates: Cesium.Rectangle.fromDegrees(
        lon - .00035, lat - .00035, lon + .00035, lat + .00035), clampToGround: false,
        material: color, outline: !!edge, outlineColor: edge, outlineWidth: 8 });
      case "circle": return service.addCircle({ ...options, radius: 35, renderMode: "entity", clampToGround: false,
        material: color, outline: !!edge, outlineColor: edge, outlineWidth: 8 });
      case "ring": return service.addRing({ ...options, position: [lon - .00036, lat, 10], radius: 35,
        clampToGround: false, color, lineColor: color, width: 24, glowPower: .18 });
      case "window": return service.addInfoWindow({ ...options, content: " ", className: "sample-window",
        width: 100, height: 70, showArrow: false, backgroundColor: color, pixelOffset: new Cesium.Cartesian2(0, -51) });
    }
  })();
  owners.set(id, service);
  return { name: instance.constructor.name, id: instance.getId(),
    sameInstance: instance === service.getOverlay(id), rootId: instance.getEntity().id };
}

const nextFrame = () => new Promise<number>(requestAnimationFrame);
const status = () => services.find(service => service.getOrdering())?.getOrdering()?.getStatus();
async function settle(target: string, timeout = 25000) {
  const start = performance.now();
  let stable = 0;
  while (stable < 2) {
    await nextFrame();
    const state = status();
    stable = (state?.phase ?? "configured") === target ? stable + 1 : 0;
    if (performance.now() - start > timeout) return false;
  }
  return true;
}

function resources() {
  return {
    viewers: (viewer.isDestroyed() ? 0 : 1) + (status()?.resources?.auxiliaryViewers ?? 0),
    captures: status()?.resources?.captures ?? 0,
    attachedCanvas: document.querySelectorAll("canvas").length,
    windowCount: document.querySelectorAll(".sample-window").length,
    listeners: viewer.isDestroyed() ? undefined : {
      preRender: viewer.scene.preRender.numberOfListeners, postRender: viewer.scene.postRender.numberOfListeners,
      sourceChanged: viewer.entities.collectionChanged.numberOfListeners,
      moveStart: viewer.camera.moveStart.numberOfListeners, moveEnd: viewer.camera.moveEnd.numberOfListeners,
    },
  };
}

async function measure(duration: number, hz: number, content: boolean) {
  const renderMs: number[] = [];
  let renderStart = 0;
  const pre = viewer.scene.preRender.addEventListener(() => { renderStart = performance.now(); });
  const post = viewer.scene.postRender.addEventListener(() => { renderMs.push(performance.now() - renderStart); });
  try {
    return await sampleFrames(duration, hz, content, renderMs);
  } finally {
    pre();
    post();
  }
}

async function sampleFrames(duration: number, hz: number, content: boolean, renderMs: number[]) {
  const start = await nextFrame();
  let previous = start, frames: number[] = [], updates = 0, nextUpdate = start;
  const operationMs: number[] = [];
  while (previous - start < duration) {
    const now = await nextFrame();
    frames.push(now - previous);
    previous = now;
    if (!hz || now < nextUpdate || now - start >= duration) continue;
    const began = performance.now();
    nextUpdate = now + 1000 / hz;
    const alternate = Boolean(updates++ % 2);
    if (content) {
      const peer = services[0];
      const icon = peer.getOverlay("load-0");
      const label = peer.getOverlay("load-1");
      const polygon = peer.getOverlay("load-2");
      if (icon && "setImage" in icon) icon.setImage(image(alternate ? "blue" : "red"));
      if (label && "setText" in label) label.setText(alternate ? "TEXT" : "UPDATE");
      if (polygon && "setPositions" in polygon) {
        const east = alternate ? 120.0002 : 120.00035;
        polygon.setPositions([[119.99965, 29.99965], [east, 29.99965], [east, 30.00035], [119.99965, 30.00035]]);
      }
    }
    if (!services[0].setOverlayOrder("load-0", { layerOrder: alternate ? 0 : 1, pickPriority: updates })) {
      throw new Error("Load target did not accept the order update");
    }
    operationMs.push(performance.now() - began);
  }
  return { elapsed: previous - start, updates, frames, renderMs, operationMs, status: status()?.phase,
    captures: status()?.resources?.captures ?? 0 };
}

Object.assign(globalThis, { mixedAcceptance: {
  add, camera, measure, resources, settle, status,
  cesiumVersion: (Cesium as typeof Cesium & { VERSION: string }).VERSION,
  secondOwner() {
    const next = new OverlayService(viewer, serviceOptions);
    services.push(next);
    observe(next, 1);
  },
  destroySecondOwner() { services.pop()!.destroy(); },
  events: () => events.splice(0),
  frames: async (count: number) => { for (let i = 0; i < count; i++) await nextFrame(); },
  orders: (changes: [string, number, number][]) =>
    changes.map(([id, layerOrder, pickPriority]) => owner(id).setOverlayOrder(id, { layerOrder, pickPriority })),
  visible: (id: string, show: boolean) => owner(id).setOverlayVisible(id, show),
  change(id: string, name: "image" | "text" | "geometry" | "ring" | "position") {
    const object = overlay(id);
    const root = object.getEntity();
    if (name === "image" && "setImage" in object) object.setImage(image("lime"));
    if (name === "text" && "setText" in object) object.setText("");
    if (name === "geometry" && "setCoordinates" in object) {
      object.update({ outline: false, coordinates: Cesium.Rectangle.fromDegrees(120.00055, 29.99965, 120.00125, 30.00035) });
    }
    if (name === "ring" && object instanceof Ring) {
      object.update({ showInnerLine: false, radius: 62 });
    }
    if (name === "position" && "setPosition" in object) object.setPosition([120.001, 30]);
    return { members: object.getMembers().length,
      rootPreserved: object.getEntity() === root && owner(id).getOverlay(id) === object };
  },
  pick(x: number, y: number) {
    const result = services[0].pickOverlays(new Cesium.Cartesian2(x, y));
    return { roots: result.candidates.map(({ root }) => root.id), completeness: result.completeness, tenSlotCompleteness: result.status.guarantees?.hitCompleteness };
  },
  remove(id: string, how: "service" | "instance" | "external") {
    const instance = overlay(id);
    const service = owner(id);
    const root = instance.getEntity();
    if (how === "service") service.removeOverlay(id);
    if (how === "instance") { instance.remove(); instance.remove(); }
    if (how === "external") viewer.entities.remove(root);
    return { stillRegistered: service.getOverlay(id) === instance, stillPresent: viewer.entities.contains(root),
      stillVisible: instance.isVisible(), members: instance.getMembers().map(member => viewer.entities.contains(member)) };
  },
  destroy() { for (const service of services.splice(0)) service.destroy(); viewer.destroy(); },
  clear() { for (const service of services) service.removeAllOverlays(); owners.clear(); events.length = 0; },
  suspend() { resume = services[0].getOrdering()!.suspend(); },
  resume() { resume?.(); resume = undefined; },
  async mode(mode: "2d" | "3d") {
    if (mode === "3d") viewer.scene.morphTo3D(0);
    else { viewer.scene.morphTo2D(0); camera(); }
    await nextFrame();
    return { reason: status()?.reason, phase: status()?.phase, sceneMode: viewer.scene.mode };
  },
  windowBounds() {
    const { x, y, width, height } = document.querySelector(".sample-window")!.getBoundingClientRect();
    return { x, y, width, height };
  },
  windowState(id: string) {
    const instance = overlay(id);
    if (!("getWindowOrderingStatus" in instance)) throw new Error("Expected InfoWindow");
    return instance.getWindowOrderingStatus();
  },
} });
let resume: (() => void) | undefined;
