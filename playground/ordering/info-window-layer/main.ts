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
  for (let frame = 0; frame < 5; frame++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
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
