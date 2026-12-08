import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import type { PolygonOptions } from "../../../src/core/entities/Polygon";

const host = document.querySelector<HTMLElement>("#map")!;
const viewer = new Cesium.Viewer(host, {
  baseLayer: false, skyBox: false, skyAtmosphere: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  useDefaultRenderLoop: false, sceneMode: Cesium.SceneMode.SCENE2D, orderIndependentTranslucency: false,
  contextOptions: { webgl: { alpha: false, preserveDrawingBuffer: true, antialias: false } },
});
viewer.clock.shouldAnimate = false; viewer.clock.multiplier = 0;
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#203040");
viewer.scene.globe.showGroundAtmosphere = false; viewer.scene.fog.enabled = false;
viewer.scene.postProcessStages.fxaa.enabled = false; viewer.scene.highDynamicRange = false;
viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
const service = new OverlayService(viewer, { enableHoverHandler: false, clickPickMinIntervalMs: 0 });
const clicks: string[][] = [], callbacks: string[] = [];
service.onOverlayClick(event => clicks.push(event.candidates.map(candidate => candidate.root.id)));
const icon = document.createElement("canvas"); icon.width = icon.height = 100;
icon.getContext("2d")!.fillStyle = "blue"; icon.getContext("2d")!.fillRect(0, 0, 100, 100);
let polygon: ReturnType<OverlayService["addPolygon"]>;
let frame: number;
function render() { viewer.render(); frame = requestAnimationFrame(render); }
render();
const status = () => service.getOrdering()?.getStatus();
async function settled(phase = "active") {
  const deadline = performance.now() + 25000;
  while (status()?.phase !== phase) {
    if (performance.now() > deadline) throw new Error(JSON.stringify(status()));
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}
function pick(x = 320, y = 240) {
  const result = service.pickOverlays(new Cesium.Cartesian2(x, y));
  return { roots: result.candidates.map(candidate => candidate.root.id), completeness: result.completeness };
}
function report() {
  const root = polygon?.getEntity(), graphics = root?.polygon, time = viewer.clock.currentTime;
  const hierarchy = graphics?.hierarchy?.getValue(time);
  return { status: status(), center: pick(), clicks: [...clicks], callbacks: [...callbacks],
    members: polygon?.getMembers().map(member => ({ id: member.id, show: member.show,
      width: member.polyline?.width?.getValue(time), positions: member.polyline?.positions?.getValue(time) })),
    outline: graphics?.outline?.getValue(time), width: graphics?.outlineWidth?.getValue(time),
    holes: hierarchy?.holes?.length ?? 0, positions: polygon?.getPositions(), ids: service.getAllOverlayIds(),
    height: graphics?.height?.getValue(time), heightReference: graphics?.heightReference?.getValue(time),
    extrudedHeight: graphics?.extrudedHeight?.getValue(time), perPositionHeight: graphics?.perPositionHeight?.getValue(time),
    selected: service.getSelectedOverlayId() };
}
const positions: [number, number][] = [[119.9988, 29.9994], [120.0003, 29.9994], [120.0003, 30.0006], [119.9988, 30.0006]];
function add(layerOrder: number | undefined, clampToGround: boolean, outlineWidth = 10, highlight = false) {
  return service.addPolygon({ id: "polygon", positions, renderMode: "entity", layerOrder, clampToGround,
    outlineWidth, outlineColor: "yellow", material: "red", orderIndex: 2, selectable: true,
    selectionHighlight: highlight ? { color: "magenta", fillAlpha: 1 } : false,
    interaction: { group: "polygon", priority: -999 }, onClick: entity => callbacks.push(entity.id) });
}
const api = {
  pick, report, settled,
  screen(lng: number, lat: number) {
    const position = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(lng, lat))!;
    return [Math.round(position.x), Math.round(position.y)];
  },
  async pair(reverse = false, clampToGround = true, width = 10) {
    service.removeAllOverlays(); clicks.length = callbacks.length = 0;
    const adds = [() => { polygon = add(0, clampToGround, width); }, () => service.addPolygon({ id: "other", renderMode: "entity",
      positions: [[119.9996, 29.9992], [120.0012, 29.9992], [120.0012, 30.0002], [119.9996, 30.0002]],
      layerOrder: 0, orderIndex: 3, material: "lime", outlineColor: "cyan", outlineWidth: width,
      clampToGround, selectable: true, selectionHighlight: false })];
    if (reverse) adds.reverse(); adds.forEach(add => add());
    const preparing = status(); await settled(); return { ...report(), preparing };
  },
  async setup(layerOrder = 3, reverse = false, clampToGround = true, legacy = false, highlight = false) {
    service.removeAllOverlays(); clicks.length = callbacks.length = 0;
    const adds = [
      () => service.addRectangle({ id: "rectangle", coordinates: Cesium.Rectangle.fromDegrees(119.9992, 29.9994, 120.0008, 30.0006),
        layerOrder: legacy ? undefined : 0, orderIndex: 0, material: "lime", outline: true, outlineColor: "cyan", selectable: true, selectionHighlight: false }),
      () => service.addIcon({ id: "icon", position: [120, 30], image: icon, width: 100, height: 100,
        verticalOrigin: Cesium.VerticalOrigin.CENTER, layerOrder: legacy ? undefined : 1, orderIndex: 1,
        selectable: true, selectionHighlight: false, interaction: { group: "icon", priority: 999 } }),
      () => { polygon = add(layerOrder, clampToGround, 10, highlight); },
    ];
    if (reverse) adds.reverse(); adds.forEach(add => add());
    const preparing = status(); await settled(); return { ...report(), preparing };
  },
  async update(options: Partial<PolygonOptions>) { polygon.update(options); await settled(); return report(); },
  async move() { polygon.setPositions(positions.map(([lng, lat]) => [lng!, lat! + 0.0012])); await settled(); return report(); },
  async order(layerOrder: number, pickPriority = 0) { service.setOverlayOrder(polygon.id, { layerOrder, pickPriority }); await settled(); return report(); },
  async priority(pickPriority: number) { service.setOverlayOrder(polygon.id, { pickPriority }); await settled(); return report(); },
  async sameLayer() {
    service.setOverlayOrder("icon", { layerOrder: 0 }); service.setOverlayOrder(polygon.id, { layerOrder: 0 });
    await settled(); return report();
  },
  async visible(show: boolean) { polygon.setVisible(show); await settled(); return report(); },
  async holes() {
    polygon.update({ outlineWidth: 1 });
    polygon.getEntity().polygon!.hierarchy = new Cesium.ConstantProperty(new Cesium.PolygonHierarchy(
      Cesium.Cartesian3.fromDegreesArray([119.9988, 29.9994, 120.0003, 29.9994, 120.0003, 30.0006, 119.9988, 30.0006]),
      [new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray([119.9993, 29.9998, 119.9999, 29.9998, 119.9999, 30.0002, 119.9993, 30.0002]))],
    ));
    await settled(); return report();
  },
  async failedUpdate(kind: string) {
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function () { throw new Error("T08 injected draw failure"); };
    try {
      if (kind === "order") service.setOverlayOrder(polygon.id, { layerOrder: -2 });
      else if (kind === "member") polygon.update({ outline: false });
      else if (kind === "in-place") {
        (polygon.getEntity().polygon!.outlineWidth as Cesium.ConstantProperty).setValue(40);
        const material = polygon.getEntity().polygon!.material as Cesium.ColorMaterialProperty;
        (material.color as Cesium.ConstantProperty).setValue(Cesium.Color.WHITE);
      } else if (kind === "hierarchy") {
        const graphics = polygon.getEntity().polygon!;
        const hierarchy = graphics.hierarchy!.getValue(viewer.clock.currentTime);
        hierarchy.positions[0].x += 1000;
        (graphics.outlineWidth as Cesium.ConstantProperty).setValue(40);
      } else if (kind === "border-graphics") {
        polygon.getMembers()[1].polyline = new Cesium.PolylineGraphics({
          positions: Cesium.Cartesian3.fromDegreesArray([119.999, 30.001, 120.001, 30.001]), width: 40, material: Cesium.Color.WHITE,
        });
      } else polygon.update({ positions: positions.map(([lng, lat]) => [lng!, lat! + 0.0012]), material: "white", outlineWidth: 40 });
      await settled("fallback");
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return report();
  },
  async unsupported() {
    polygon.update({ material: new Cesium.ImageMaterialProperty({ image: "unprepared-polygon.png" }) });
    await settled("fallback"); return report();
  },
  async height() {
    polygon.update({ outlineWidth: 1, extrudedHeight: 30 });
    const graphics = polygon.getEntity().polygon!;
    graphics.height = new Cesium.ConstantProperty(15);
    graphics.heightReference = new Cesium.ConstantProperty(Cesium.HeightReference.NONE);
    graphics.perPositionHeight = new Cesium.ConstantProperty(false);
    await settled(); return report();
  },
  async dynamic() {
    const time = Cesium.JulianDate.clone(viewer.clock.currentTime), graphics = polygon.getEntity().polygon!;
    polygon.update({ outlineWidth: 1 });
    graphics.hierarchy = new Cesium.CallbackProperty(now => new Cesium.PolygonHierarchy(
      positions.map(([lng, lat]) => Cesium.Cartesian3.fromDegrees(lng, lat + (Cesium.JulianDate.secondsDifference(now!, time) < 5 ? 0 : 0.0012))),
    ), false);
    graphics.material = new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(now =>
      Cesium.JulianDate.secondsDifference(now!, time) < 5 ? Cesium.Color.RED : Cesium.Color.WHITE, false));
    await settled(); viewer.clock.currentTime = Cesium.JulianDate.addSeconds(time, 10, new Cesium.JulianDate());
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settled(); return report();
  },
  async rapid() {
    polygon.update({ material: "lime", positions: positions.map(([lng, lat]) => [lng, lat + 0.0012]) });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    polygon.update({ material: "white", positions: positions.map(([lng, lat]) => [lng, lat - 0.0007]) });
    await settled(); return report();
  },
  async nativeMode() {
    service.getOrdering()!.setMode("native"); await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const native = status(); service.getOrdering()!.setMode("strict-2d"); await settled(); return { native, restored: status() };
  },
  async mode(mode: "native" | "strict-2d") {
    service.getOrdering()!.setMode(mode);
    if (mode === "strict-2d") await settled();
    else await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return report();
  },
  async removePending() {
    polygon.update({ material: "white", positions: positions.map(([lng, lat]) => [lng, lat + 0.0012]) });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const preparing = status(); polygon.remove(); polygon.remove();
    await new Promise(resolve => setTimeout(resolve, 250)); return { preparing, ...report() };
  },
  async sourceRemoved() {
    viewer.entities.remove(polygon.getEntity());
    await new Promise(resolve => setTimeout(resolve, 150)); return report();
  },
  async regression() {
    service.removeAllOverlays();
    service.addMarker({ id: "marker", position: [119.999, 30], pixelSize: 30, color: "cyan", layerOrder: 0, selectable: true, selectionHighlight: false });
    service.addSvg({ id: "svg", position: [120, 30], svg: '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><rect width="30" height="30" fill="magenta"/></svg>', layerOrder: 0, selectable: true, selectionHighlight: false });
    service.addLabel({ id: "label", position: [120.001, 30], text: "H", font: "bold 30px Arial", fillColor: Cesium.Color.YELLOW, layerOrder: 0, selectable: true, selectionHighlight: false });
    service.addPolyline({ id: "line", positions: [[119.999, 30.0005], [120.001, 30.0005]], width: 10, color: "lime", layerOrder: 0, selectable: true, selectionHighlight: false });
    await settled(); return report();
  },
  async remove(direct = true) {
    if (direct) { polygon.remove(); polygon.remove(); } else service.removeOverlay(polygon.id);
    await new Promise(resolve => setTimeout(resolve, 150)); return report();
  },
  async selected(value: boolean) { if (value) service.selectOverlay(polygon.id); else service.clearSelection(); await settled(); return report(); },
  async destroy() { cancelAnimationFrame(frame); service.destroy(); viewer.destroy(); return { canvases: document.querySelectorAll("canvas").length }; },
};
(window as unknown as { polygonIntegration: typeof api }).polygonIntegration = api;
