import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import type { PolylineOptions } from "../../../src/core/entities/Polyline";

const host = document.querySelector<HTMLElement>("#map")!;
const viewer = new Cesium.Viewer(host, {
  baseLayer: false, skyBox: false, skyAtmosphere: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  useDefaultRenderLoop: false, sceneMode: Cesium.SceneMode.SCENE2D,
  orderIndependentTranslucency: false,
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
const icon = document.createElement("canvas");
icon.width = icon.height = 100;
const context = icon.getContext("2d")!;
context.fillStyle = "blue"; context.fillRect(0, 0, 100, 100);
const clicks: string[][] = [], callbacks: string[] = [];
service.onOverlayClick(event => clicks.push(event.candidates.map(candidate => candidate.root.id)));
let line: ReturnType<OverlayService["addPolyline"]>;
let frame: number;
function render() { viewer.render(); frame = requestAnimationFrame(render); }
render();
const status = () => service.getOrdering()?.getStatus();
async function settled(phase = "active") {
  const deadline = performance.now() + 20000;
  while (status()?.phase !== phase) {
    if (performance.now() > deadline) throw new Error(JSON.stringify(status()));
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  // Include the native instance restoration and the following rendered frame.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}
function pick(x = 320, y = 240) {
  const result = service.pickOverlays(new Cesium.Cartesian2(x, y));
  return { roots: result.candidates.map(candidate => candidate.root.id), completeness: result.completeness };
}
function report() {
  const g = line?.getEntity().polyline;
  return { status: status(), center: pick(), positions: line?.getPositions(),
    heights: g?.positions?.getValue(viewer.clock.currentTime).map((p: Cesium.Cartesian3) => Cesium.Cartographic.fromCartesian(p).height),
    width: g?.width?.getValue(viewer.clock.currentTime), clamp: g?.clampToGround?.getValue(viewer.clock.currentTime),
    clicks: [...clicks], callbacks: [...callbacks], selected: service.getSelectedOverlayId(), ids: service.getAllOverlayIds() };
}
async function setup(layerOrder = 3, same = false, reverse = false, clampToGround = false, legacy = false, selectable = true, highlight = false) {
  service.removeAllOverlays(); clicks.length = callbacks.length = 0;
  const actions = [
    () => service.addRectangle({ id: "rectangle", coordinates: Cesium.Rectangle.fromDegrees(119.9992, 29.9994, 120.0008, 30.0006),
      material: Cesium.Color.RED, outline: false, layerOrder: legacy ? undefined : 0, orderIndex: 0, selectable: true, selectionHighlight: false }),
    () => service.addIcon({ id: "icon", position: [120, 30], image: icon, width: 100, height: 100, verticalOrigin: Cesium.VerticalOrigin.CENTER,
      layerOrder: legacy ? undefined : same ? 0 : 1, orderIndex: 1, selectable: true, selectionHighlight: false,
      interaction: { group: "icon", priority: 999 } }),
    () => { line = service.addPolyline({ id: "line", positions: [[119.9987, 30, 123], [120.0013, 30, 123]],
      width: 20, color: "yellow", clampToGround, layerOrder, orderIndex: 2, selectable,
      selectionHighlight: highlight ? { color: "#ff00ff" } : false,
      interaction: { group: "line", priority: -999 }, onClick: selectable ? entity => callbacks.push(entity.id) : undefined }); },
  ];
  if (reverse) actions.reverse();
  actions.forEach(add => add());
  const preparing = status(); await settled(); return { ...report(), preparing };
}
const api = {
  setup, pick, report, settled,
  async update(options: Partial<PolylineOptions>) { line.update(options); await settled(); return report(); },
  async move() { line.setPositions([[119.9987, 30.0007, 456], [120.0013, 30.0007, 456]]); await settled(); return report(); },
  async order(layerOrder: number, pickPriority = 0) { service.setOverlayOrder(line.id, { layerOrder, pickPriority }); await settled(); return report(); },
  async priority(pickPriority: number) { service.setOverlayOrder(line.id, { pickPriority }); await settled(); return report(); },
  async material(kind: string) {
    const material = kind === "dash" ? new Cesium.PolylineDashMaterialProperty({ color: Cesium.Color.LIME, gapColor: Cesium.Color.TRANSPARENT, dashLength: 32 })
      : kind === "outline" ? new Cesium.PolylineOutlineMaterialProperty({ color: Cesium.Color.LIME, outlineColor: Cesium.Color.WHITE, outlineWidth: 6 })
      : kind === "glow" ? new Cesium.PolylineGlowMaterialProperty({ color: Cesium.Color.LIME, glowPower: 0.2 })
      : new Cesium.ColorMaterialProperty(Cesium.Color.YELLOW.withAlpha(Number(kind)));
    line.update({ material }); await settled(); return report();
  },
  async materialReference(kind: string) {
    // Compare native material output against the ordered line over the same backdrop.
    service.removeAllOverlays();
    line = service.addPolyline({ id: "reference", positions: [[119.9987, 30, 123], [120.0013, 30, 123]], width: 20 });
    await api.material(kind);
    await new Promise(resolve => setTimeout(resolve, 300));
    return report();
  },
  async visible(show: boolean) { line.setVisible(show); await settled(); return report(); },
  async remove(external = false) {
    if (external) viewer.entities.remove(line.getEntity()); else { line.remove(); line.remove(); }
    await new Promise(resolve => setTimeout(resolve, 150)); return report();
  },
  async failedUpdate(inPlace = false) {
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function () { throw new Error("T07 draw failure"); };
    try {
      if (inPlace) {
        (line.getEntity().polyline!.width as Cesium.ConstantProperty).setValue(50);
        const material = line.getEntity().polyline!.material as Cesium.ColorMaterialProperty;
        (material.color as Cesium.ConstantProperty).setValue(Cesium.Color.WHITE);
      } else line.update({ width: 40, positions: [[119.9987, 30.0007, 456], [120.0013, 30.0007, 456]], color: "white", clampToGround: true });
      await settled("fallback");
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return report();
  },
  async unsupportedUpdate() {
    line.update({ width: 40, material: new Cesium.ImageMaterialProperty({ image: "unprepared-line-texture.png" }) });
    await settled("fallback"); return report();
  },
  async nestedMaterialFailure() {
    const material = line.getEntity().polyline!.material as Cesium.ColorMaterialProperty;
    const color = material.color;
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function () { throw new Error("T07 nested failure"); };
    try { material.color = new Cesium.ConstantProperty(Cesium.Color.WHITE); await settled("fallback"); }
    finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return { ...report(), sameProperty: material.color === color };
  },
  async rapid() {
    line.update({ positions: [[119.9987, 30.0007, 456], [120.0013, 30.0007, 456]], color: "lime", width: 8 });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    line.update({ positions: [[119.9987, 29.9993, 789], [120.0013, 29.9993, 789]], color: "white", width: 12 });
    await settled(); return report();
  },
  async dynamic() {
    const start = Cesium.JulianDate.clone(viewer.clock.currentTime);
    const graphics = line.getEntity().polyline!;
    graphics.positions = new Cesium.CallbackProperty(time => Cesium.Cartesian3.fromDegreesArrayHeights([
      119.9987, Cesium.JulianDate.secondsDifference(time!, start) < 5 ? 30 : 30.0007, 123,
      120.0013, Cesium.JulianDate.secondsDifference(time!, start) < 5 ? 30 : 30.0007, 123,
    ]), false);
    graphics.material = new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(time =>
      Cesium.JulianDate.secondsDifference(time!, start) < 5 ? Cesium.Color.YELLOW : Cesium.Color.WHITE, false));
    await settled();
    viewer.clock.currentTime = Cesium.JulianDate.addSeconds(start, 10, new Cesium.JulianDate());
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settled(); return report();
  },
  async removeDuringPreparation() {
    line.update({ width: 40, positions: [[119.9987, 30.0007], [120.0013, 30.0007]] });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const preparing = status(); line.remove(); line.remove();
    await new Promise(resolve => setTimeout(resolve, 250)); return { preparing, ...report() };
  },
  async modeCycle() {
    const ordering = service.getOrdering()!;
    ordering.setMode("native");
    await new Promise(resolve => requestAnimationFrame(resolve));
    const native = status();
    ordering.setMode("strict-2d"); await settled();
    const release = ordering.suspend(), suspended = status();
    release(); release(); await settled();
    viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.9981, 29.9985, 120.0021, 30.0015) });
    await new Promise(resolve => requestAnimationFrame(resolve));
    const cameraPreparing = status(); await settled();
    viewer.scene.morphTo3D(0);
    await new Promise(resolve => requestAnimationFrame(resolve));
    const scene3d = status();
    viewer.scene.morphTo2D(0);
    viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
    await new Promise(resolve => requestAnimationFrame(resolve));
    await settled(); return { native, suspended, cameraPreparing, scene3d, restored: status() };
  },
  async failedOrder() {
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function () { throw new Error("T07 order failure"); };
    try { service.setOverlayOrder(line.id, { layerOrder: -2 }); await settled("fallback"); }
    finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return report();
  },
  async regression() {
    service.removeAllOverlays();
    service.addMarker({ id: "marker", position: [119.999, 30], color: Cesium.Color.CYAN, pixelSize: 30, layerOrder: 0, selectable: true });
    service.addSvg({ id: "svg", position: [120, 30], svg: '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><rect width="30" height="30" fill="magenta"/></svg>', layerOrder: 0, selectable: true });
    service.addLabel({ id: "label", position: [120.001, 30], text: "H", font: "bold 30px Arial", fillColor: Cesium.Color.YELLOW,
      verticalOrigin: Cesium.VerticalOrigin.CENTER, layerOrder: 0, selectable: true });
    await settled(); return status();
  },
  destroy() { cancelAnimationFrame(frame); service.destroy(); viewer.destroy(); return { canvases: host.querySelectorAll("canvas").length }; },
};
(window as unknown as { polylineIntegration: typeof api }).polylineIntegration = api;
