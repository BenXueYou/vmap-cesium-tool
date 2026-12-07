import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";

const host = document.querySelector<HTMLElement>("#map")!;
const viewer = new Cesium.Viewer(host, {
  baseLayer: false, skyBox: false, skyAtmosphere: false,
  baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
  navigationHelpButton: false, fullscreenButton: false, animation: false, timeline: false,
  infoBox: false, selectionIndicator: false, useDefaultRenderLoop: false,
  sceneMode: Cesium.SceneMode.SCENE2D,
  contextOptions: { webgl: { alpha: false, preserveDrawingBuffer: true, antialias: false } },
});
viewer.clock.shouldAnimate = false;
viewer.clock.multiplier = 0;
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#203040");
viewer.scene.globe.showGroundAtmosphere = false;
viewer.scene.fog.enabled = false;
viewer.scene.postProcessStages.fxaa.enabled = false;
viewer.scene.highDynamicRange = false;
viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
const service = new OverlayService(viewer, { enableHoverHandler: false, clickPickMinIntervalMs: 0 });
const image = document.createElement("canvas");
image.width = image.height = 96;
const context = image.getContext("2d")!;
context.fillStyle = "#0000ff"; context.fillRect(0, 0, 32, 96);
context.fillStyle = "rgba(0,0,255,0.5)"; context.fillRect(32, 0, 32, 96);
const coords = Cesium.Rectangle.fromDegrees(119.9992, 29.9994, 120.0005, 30.0006);
let rectangle: ReturnType<OverlayService["addRectangle"]>;
let icon: ReturnType<OverlayService["addIcon"]>;
let raf = 0, running = true;
function frame() { if (running) { viewer.render(); raf = requestAnimationFrame(frame); } }
frame();
const clicks: string[][] = [];
service.onOverlayClick(event => clicks.push(event.candidates.map(entry => entry.root.id)));
async function active() {
  const start = performance.now();
  while (service.getOrdering()?.getStatus().phase !== "active") {
    if (performance.now() - start > 20000) throw new Error(JSON.stringify(service.getOrdering()?.getStatus()));
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
}
function point(longitude = 120, latitude = 30) {
  const value = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(longitude, latitude));
  if (!value) throw new Error("Projection unavailable");
  return { x: value.x, y: value.y };
}
async function setup(iconAbove = true, reverse = false, alpha = 0.5) {
  service.removeAllOverlays();
  const actions = [
    () => { rectangle = service.addRectangle({
      id: "rectangle", coordinates: coords, material: Cesium.Color.RED.withAlpha(alpha), outline: true,
      outlineColor: Cesium.Color.LIME, layerOrder: iconAbove ? -1 : 2,
      selectable: true, selectionHighlight: false, pickPriority: 20,
      interaction: { group: "shapes", priority: 1000 },
    }); },
    () => { icon = service.addIcon({
      id: "icon", image, position: [120, 30], width: 96, height: 96,
      verticalOrigin: Cesium.VerticalOrigin.CENTER, layerOrder: iconAbove ? 2 : -1,
      selectable: true, selectionHighlight: false, pickPriority: 0,
      interaction: { group: "icons", priority: -1000 },
    }); },
  ];
  if (reverse) actions.reverse();
  actions.forEach(action => action());
  await active();
  return report();
}
function report() {
  const center = point();
  const canvas = document.createElement("canvas");
  canvas.width = viewer.canvas.width; canvas.height = viewer.canvas.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(viewer.canvas, 0, 0);
  for (const overlayCanvas of Array.from(host.querySelectorAll<HTMLCanvasElement>("canvas"))) {
    if (overlayCanvas !== viewer.canvas && overlayCanvas.style.zIndex === "100") ctx.drawImage(overlayCanvas, 0, 0);
  }
  const probes = [-32, 0, 32].map(dx => ({
    pixel: [...ctx.getImageData(Math.round(center.x + dx), Math.round(center.y), 1, 1).data],
    candidates: service.pickOverlays(new Cesium.Cartesian2(center.x + dx, center.y)).candidates.map(entry => entry.root.id),
  }));
  const result = { probes, status: service.getOrdering()?.getStatus(), image: canvas.toDataURL() };
  canvas.width = canvas.height = 0;
  return result;
}
function screenPixel(longitude: number, latitude: number) {
  const location = point(longitude, latitude), result = report();
  const output = Array.from(host.querySelectorAll<HTMLCanvasElement>("canvas")).find(canvas => canvas.style.zIndex === "100")!;
  const ctx = output.getContext("2d")!;
  const neighborhood = ctx.getImageData(Math.round(location.x) - 2, Math.round(location.y) - 2, 5, 5).data;
  const colors = Array.from({ length: 25 }, (_, i) => [...neighborhood.slice(i * 4, i * 4 + 4)]);
  return { location, colors, image: result.image };
}
const api = {
  ready: false, setup, report, point, active,
  clicks: () => clicks,
  selected: () => service.getSelectedOverlayId(),
  async updateOrder() {
    service.setOverlayOrder(icon.id, { layerOrder: 3, pickPriority: 123.5 });
    await active(); return report();
  },
  async idle() {
    const before = service.getOrdering()?.getStatus().resources?.captures;
    await new Promise(resolve => setTimeout(resolve, 300));
    return { before, after: service.getOrdering()?.getStatus().resources?.captures };
  },
  async shared(reverse = false) {
    service.removeAllOverlays();
    const actions = [
      () => service.addRectangle({
        id: "A", coordinates: coords, layerOrder: 0, material: Cesium.Color.RED.withAlpha(0.5),
        outlineColor: Cesium.Color.LIME, selectable: true, selectionHighlight: false,
      }),
      () => service.addRectangle({
        id: "B", coordinates: Cesium.Rectangle.fromDegrees(119.9997, 29.9991, 120.0010, 30.0009),
        layerOrder: 0, material: Cesium.Color.YELLOW.withAlpha(0.5), outlineColor: Cesium.Color.CYAN,
        selectable: true, selectionHighlight: false,
      }),
    ];
    if (reverse) actions.reverse();
    actions.forEach(action => action());
    await active();
    return { a: screenPixel(120.0005, 30), b: screenPixel(119.9997, 30), status: service.getOrdering()?.getStatus() };
  },
  async priority() {
    await setup(true);
    service.setOverlayOrder(rectangle.id, { layerOrder: 0, orderIndex: 1 });
    service.setOverlayOrder(icon.id, { layerOrder: 0, pickPriority: 25.5, orderIndex: 2 });
    await active();
    const before = report();
    service.setOverlayPickPriority(icon.id, -12.5);
    await active();
    const after = report();
    return { before, after };
  },
  async legacy() {
    await setup(true);
    service.removeOverlay(rectangle.id);
    rectangle = service.addRectangle({
      id: "legacy", coordinates: coords, material: Cesium.Color.RED.withAlpha(0.5), outline: false,
      selectable: true, selectionHighlight: false, pickPriority: 9999,
    });
    service.setOverlayOrder(icon.id, { layerOrder: -99 });
    await active();
    let readyFrames = 0;
    const start = performance.now();
    while (readyFrames < 4) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      readyFrames = viewer.dataSourceDisplay.update(viewer.clock.currentTime) ? readyFrames + 1 : 0;
      if (performance.now() - start > 15000) throw new Error("Legacy geometry readiness timeout");
    }
    return report();
  },
  async updates() {
    await setup(true);
    const root = rectangle.getEntity(), material = root.rectangle!.material;
    const coordinates = root.rectangle!.coordinates, parent = root.parent;
    const sourceImage = icon.getEntity().billboard!.image;
    const changes: string[] = [];
    const remove = root.definitionChanged.addEventListener((_, name: string) => changes.push(name));
    await new Promise(resolve => setTimeout(resolve, 150));
    const preserved = {
      material: root.rectangle!.material === material, coordinates: root.rectangle!.coordinates === coordinates,
      parent: root.parent === parent, entity: service.getOverlay(rectangle.id)?.getEntity() === root,
      image: icon.getEntity().billboard!.image === sourceImage, changes: [...changes],
    };
    remove();
    const replacement = document.createElement("canvas");
    replacement.width = replacement.height = 96;
    const ctx = replacement.getContext("2d")!;
    ctx.fillStyle = "#00ff00"; ctx.fillRect(0, 0, 96, 96);
    const before = service.getOrdering()!.getStatus().resources!.captures;
    const transaction = await service.getOrdering()!.replaceImage(icon.getEntity(), replacement);
    await active();
    const changed = report(), after = service.getOrdering()!.getStatus().resources!.captures;
    const committed = icon.getEntity().billboard!.image;
    const invalid = document.createElement("canvas");
    invalid.width = invalid.height = 0;
    let rejected = false;
    try { await service.getOrdering()!.replaceImage(icon.getEntity(), invalid); } catch { rejected = true; }
    const failure = { rejected, sameSource: icon.getEntity().billboard!.image === committed, report: report() };
    rectangle.setCoordinates(Cesium.Rectangle.fromDegrees(120.001, 30.001, 120.002, 30.002));
    rectangle.update({ material: Cesium.Color.YELLOW, outline: false });
    icon.setPosition([120.001, 30]);
    await active();
    const moved = report();
    icon.setVisible(false);
    await active();
    const hidden = report();
    icon.setVisible(true);
    await active();
    icon.remove();
    await active();
    const removed = report();
    replacement.width = replacement.height = 0;
    return { preserved, transaction: transaction.phase, before, after, changed, failure, moved, hidden, removed };
  },
  async cancellation() {
    await setup(true);
    const before = report(), property = icon.getEntity().billboard!.image;
    const replacement = document.createElement("canvas");
    replacement.width = replacement.height = 96;
    replacement.getContext("2d")!.fillRect(0, 0, 96, 96);
    const abort = new AbortController();
    let code: string | undefined;
    const result = service.getOrdering()!.replaceImage(icon.getEntity(), replacement, { signal: abort.signal })
      .catch(error => { code = error.code; });
    // Cancel while auxiliary preparation is between frames, after snapshotting.
    await new Promise(resolve => setTimeout(resolve, 25));
    abort.abort();
    await result;
    await active();
    const after = report();
    replacement.width = replacement.height = 0;
    return { code, sourcePreserved: icon.getEntity().billboard!.image === property, before, after };
  },
  async drawingFailure() {
    await setup(true);
    const before = report(), property = icon.getEntity().billboard!.image;
    const replacement = document.createElement("canvas");
    replacement.width = replacement.height = 96;
    replacement.getContext("2d")!.fillRect(0, 0, 96, 96);
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: any[]) {
      // Inject failure at the browser Canvas boundary after the image snapshot.
      if (args[0] instanceof HTMLCanvasElement && args[0].width === 96 && this.canvas.width === 640) {
        const pixel = args[0].getContext("2d")?.getImageData(16, 48, 1, 1).data;
        if (pixel && pixel[0] === 0 && pixel[1] === 0 && pixel[2] === 0 && pixel[3] === 255) {
          throw new Error("injected-canvas-failure");
        }
      }
      return original.apply(this, args as any);
    };
    let code: string | undefined;
    try {
      await Promise.race([
        service.getOrdering()!.replaceImage(icon.getEntity(), replacement).catch(error => { code = error.code; }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("replacement did not settle")), 10000)),
      ]);
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    const after = report();
    replacement.width = replacement.height = 0;
    return { code, sourcePreserved: icon.getEntity().billboard!.image === property, before, after };
  },
  async dynamic() {
    await setup(true);
    const start = Cesium.JulianDate.clone(viewer.clock.currentTime);
    const color = new Cesium.CallbackProperty(time => Cesium.JulianDate.secondsDifference(time!, start) < 1
      ? Cesium.Color.WHITE : Cesium.Color.BLACK, false);
    icon.getEntity().billboard!.color = color;
    await active();
    const before = report(), captures = service.getOrdering()!.getStatus().resources!.captures;
    viewer.clock.currentTime = Cesium.JulianDate.addSeconds(start, 2, new Cesium.JulianDate());
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    await active();
    const after = report();
    return { before, after, sameProperty: icon.getEntity().billboard!.color === color,
      captureDelta: service.getOrdering()!.getStatus().resources!.captures - captures };
  },
  async cameraFallback() {
    await setup(true);
    viewer.camera.moveRight(5);
    viewer.render();
    const preparing = service.getOrdering()!.getStatus();
    const output = Array.from(host.querySelectorAll<HTMLCanvasElement>("canvas")).find(canvas => canvas.style.zIndex === "100")!;
    const hidden = output.style.display === "none";
    await active();
    const complete = report();
    return { preparing, hidden, complete };
  },
  async unsupported() {
    await setup(true);
    icon.getEntity().billboard!.distanceDisplayCondition = new Cesium.ConstantProperty(new Cesium.DistanceDisplayCondition(0, 1e12));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return report();
  },
  cleanup() {
    running = false; cancelAnimationFrame(raf);
    service.destroy(); viewer.destroy(); image.width = image.height = 0;
    return { viewerDestroyed: viewer.isDestroyed(), canvases: host.querySelectorAll("canvas").length };
  },
};
Object.assign(window, { iconRectangleOrdering: api });
await setup();
api.ready = true;
