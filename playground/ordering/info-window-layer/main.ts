import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import type { InfoWindow, InfoWindowOptions } from "../../../src/core/entities/InfoWindow";

const container = document.querySelector<HTMLElement>("#map")!;
const viewer = new Cesium.Viewer(container, {
  baseLayer: false, skyBox: false, skyAtmosphere: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  sceneMode: Cesium.SceneMode.SCENE2D, orderIndependentTranslucency: false,
});
viewer.clock.shouldAnimate = false;
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#203040");
viewer.scene.globe.showGroundAtmosphere = false;
viewer.scene.fog.enabled = false;
viewer.scene.highDynamicRange = false;
viewer.scene.screenSpaceCameraController.enableInputs = false;
viewer.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
const service = new OverlayService(viewer, {
  enableHoverHandler: false, clickPickMinIntervalMs: 0,
  ...(location.search === "?legacy" ? { ordering: { mode: "native" } } : {}),
  ...(location.search === "?strict" ? { ordering: {
    mode: "strict-2d",
    layers: Array.from({ length: 1002 }, (_, layerOrder) => ({ layerOrder, kind: "billboard" as const })),
  } } : {}),
});
const events: string[] = [];
service.onOverlayClick(event => events.push(`pick:${event.candidates.map(candidate => candidate.root.id).join(",")}`));
viewer.screenSpaceEventHandler.setInputAction(() => events.push("map"), Cesium.ScreenSpaceEventType.LEFT_CLICK);
container.addEventListener("click", () => events.push("container"));
container.addEventListener("contextmenu", event => {
  event.preventDefault();
  events.push("contextmenu");
});

const windows = new Map<string, InfoWindow>();
function addWindow(id: string, x: number, backgroundColor: string, layerOrder?: number, pickPriority?: number, y = -70) {
  const content = document.createElement("button");
  content.textContent = id;
  if (x > 0) Object.assign(content.style, { display: "block", marginLeft: "auto" });
  content.addEventListener("click", event => {
    events.push(`content:${id}`);
    if (content.dataset.stop === "yes") event.stopPropagation();
  });
  const window = service.addInfoWindow({
    id, position: [120, 30], layerOrder, pickPriority, backgroundColor, content,
    className: `test-window window-${id}`, width: 160, height: 104, pixelOffset: new Cesium.Cartesian2(x, y),
    anchorPixel: 0, tailGap: 0, closable: true,
    onClick: entity => events.push(`window:${entity.id}`),
    onClose: entity => events.push(`close:${entity.id}`),
  });
  if (service.getOverlay(id) !== window || viewer.entities.getById(id) !== window.getEntity()) {
    throw new Error("The returned InfoWindow or Entity identity changed");
  }
  windows.set(id, window);
}

function addRectangle(layerOrder = 50) {
  service.addRectangle({
    id: "rectangle", coordinates: Cesium.Rectangle.fromDegrees(119.9978, 29.9983, 120.0022, 30.0017),
    layerOrder, material: "blue", outline: false, selectable: true, selectionHighlight: false,
    onClick: entity => events.push(entity.id),
  });
}

function bounds(id: string, selector = "") {
  const rect = document.querySelector(`.window-${id} ${selector}`.trim())?.getBoundingClientRect();
  return rect && { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
}

function counts() {
  return {
    ids: service.getAllOverlayIds(), entities: viewer.entities.values.map(entity => entity.id),
    dom: container.querySelectorAll(".test-window").length,
    containerChildren: container.children.length,
    postRender: viewer.scene.postRender.numberOfListeners,
    moveStart: viewer.camera.moveStart.numberOfListeners, moveEnd: viewer.camera.moveEnd.numberOfListeners,
    events: events.splice(0),
  };
}

async function settle() {
  const deadline = performance.now() + 15000;
  let stableFrames = 0;
  while (stableFrames < 4) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const status = service.getOrdering()?.getStatus();
    stableFrames = status?.phase === "preparing" ? 0 : stableFrames + 1;
    if (performance.now() > deadline) throw new Error(JSON.stringify(status));
  }
}

Object.assign(globalThis, { windowLayer: {
  addWindow, addRectangle, bounds, counts, settle,
  reset() { service.removeAllOverlays(); windows.clear(); events.length = 0; },
  change(id: string, options: Partial<InfoWindowOptions>) {
    try { windows.get(id)!.update(options); return true; }
    catch (error) { if (error instanceof RangeError) return false; throw error; }
  },
  order(id: string, layerOrder: number, pickPriority?: number) {
    try { return service.setOverlayOrder(id, { layerOrder, pickPriority }); }
    catch (error) { if (error instanceof RangeError) return false; throw error; }
  },
  status: (id: string) => windows.get(id)!.getWindowOrderingStatus(),
  getPosition: (id: string) => windows.get(id)!.getPosition(),
  rejectedLateUpdate(id: string) {
    const window = windows.get(id)!;
    const source = document.createElement("div");
    const node = document.createElement("strong");
    const sibling = document.createElement("span");
    source.append(node, sibling);
    const request = viewer.scene.requestRender;
    viewer.scene.requestRender = () => { throw new Error("render rejected"); };
    try {
      window.update({ layerOrder: 8, pickPriority: 55, content: node, backgroundColor: "black", position: [119.999, 30] });
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "render rejected") throw error;
      return source.firstChild === node && node.nextSibling === sibling;
    } finally {
      viewer.scene.requestRender = request;
    }
    return false;
  },
  duplicateWithExistingContent(id: string) {
    const content = document.querySelector<HTMLButtonElement>(`.window-${id} button`)!;
    const parent = content.parentElement;
    try { service.addInfoWindow({ id, content, layerOrder: 1 }); }
    catch (error) {
      if (!(error instanceof Error) || !error.message.includes("duplicate overlay id")) throw error;
      return content.parentElement === parent;
    }
    return false;
  },
  legacyBillboard() {
    const image = document.createElement("canvas");
    image.width = image.height = 180;
    const context = image.getContext("2d")!;
    context.fillStyle = "blue";
    context.fillRect(0, 0, 180, 180);
    const entity = viewer.entities.add({
      id: "legacy-plane", position: Cesium.Cartesian3.fromDegrees(120, 30), billboard: { image },
    });
    service.attachOrderedEntity(entity, { layerOrder: 1001 });
  },
  applicationUI() {
    const button = document.createElement("button");
    Object.assign(button.style, {
      position: "absolute", left: "310px", top: "250px", width: "20px", height: "20px",
      border: "0", background: "magenta", zIndex: "1001",
    });
    button.setAttribute("aria-label", "应用操作");
    button.addEventListener("click", () => events.push("application"));
    container.append(button);
  },
  content: (id: string) => document.querySelector(`.window-${id} .cesium-info-window-content`)?.textContent,
  stopContentClick(id: string) {
    document.querySelector<HTMLButtonElement>(`.window-${id} .cesium-info-window-content button`)!.dataset.stop = "yes";
  },
  geographicEntries: () => service.getOrdering()?.entries.map(entry => entry.root.id) ?? [],
  position(id: string, x: number) { windows.get(id)!.setPosition([x, 30]); },
  visible: (id: string) => windows.get(id)!.isVisible(),
  priority: (id: string, value: number) => service.setOverlayPickPriority(id, value),
  show: (id: string) => windows.get(id)!.show(),
  remove(id: string) {
    const node = document.querySelector<HTMLElement>(`.window-${id}`)!;
    const close = node.querySelector<HTMLButtonElement>(".cesium-info-window-close")!;
    windows.get(id)!.remove();
    windows.get(id)!.destroy();
    node.click();
    close.click();
  },
  destroy() { service.destroy(); service.destroy(); },
} });
