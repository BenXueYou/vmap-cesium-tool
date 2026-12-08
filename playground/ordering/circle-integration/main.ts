import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import type { CircleOptions } from "../../../src/core/entities/Circle";

const viewer = new Cesium.Viewer(document.querySelector<HTMLElement>("#map")!, {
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
let circle: ReturnType<OverlayService["addCircle"]>, committedMembers: readonly Cesium.Entity[];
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
  const time = viewer.clock.currentTime;
  return { status: status(), center: pick(), clicks: [...clicks], callbacks: [...callbacks],
    radius: circle?.getRadius(), position: circle?.getPosition(), ids: service.getAllOverlayIds(),
    identities: committedMembers?.every((member, i) => circle.getMembers()[i] === member),
    members: circle?.getMembers().map(member => ({ id: member.id, show: member.show,
      ellipse: !!member.ellipse, polygon: !!member.polygon, position: member.position?.getValue(time),
      radius: member.ellipse?.semiMajorAxis?.getValue(time),
      height: (member.ellipse ?? member.polygon)?.height?.getValue(time),
      color: (member.ellipse ?? member.polygon)?.material?.getValue(time).color })),
    selected: service.getSelectedOverlayId() };
}
function reset() { service.removeAllOverlays(); clicks.length = callbacks.length = 0; }
function add(layerOrder: number | undefined, clampToGround: boolean, width = 10, highlight = false) {
  return service.addCircle({ id: "circle", position: [120, 30], radius: 70, renderMode: "entity", layerOrder, clampToGround,
    outlineWidth: width, outlineColor: "yellow", material: "red", orderIndex: 2, selectable: true,
    selectionHighlight: highlight ? { color: "magenta", fillAlpha: 1 } : false,
    interaction: { group: "circle", priority: -999 }, onClick: entity => callbacks.push(entity.id) });
}
const api = {
  report, pick, settled,
  async solo(width = 10, clamp = true, alpha = 1) {
    reset(); circle = add(0, clamp, width);
    circle.update({ material: new Cesium.Color(1, 0, 0, alpha) });
    await settled(); committedMembers = [...circle.getMembers()]; return report();
  },
  screen(lng: number, lat: number) {
    const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(lng, lat))!;
    return [Math.round(point.x), Math.round(point.y)];
  },
  async pair(reverse = false, clamp = true, width = 10) {
    reset();
    const adds = [() => { circle = add(0, clamp, width); }, () => service.addCircle({ id: "other", position: [120.0005, 30], radius: 70,
      renderMode: "entity", layerOrder: 0, clampToGround: clamp, outlineWidth: width, outlineColor: "cyan", material: "lime",
      orderIndex: 3, selectable: true, selectionHighlight: false })];
    if (reverse) adds.reverse(); adds.forEach(add => add());
    const preparing = status(); await settled(); committedMembers = [...circle.getMembers()]; return { ...report(), preparing };
  },
  async setup(layerOrder = 3, reverse = false, clamp = true, legacy = false, highlight = false, width = 10) {
    reset();
    const adds = [
      () => service.addRectangle({ id: "rectangle", coordinates: Cesium.Rectangle.fromDegrees(119.9992, 29.9994, 120.0008, 30.0006),
        layerOrder: legacy ? undefined : 0, orderIndex: 0, material: "lime", outline: false, selectable: true, selectionHighlight: false }),
      () => service.addIcon({ id: "icon", position: [120, 30], image: icon, width: 100, height: 100,
        verticalOrigin: Cesium.VerticalOrigin.CENTER, layerOrder: legacy ? undefined : 1, orderIndex: 1,
        selectable: true, selectionHighlight: false, interaction: { group: "icon", priority: 999 } }),
      () => { circle = add(layerOrder, clamp, width, highlight); },
    ];
    if (reverse) adds.reverse(); adds.forEach(add => add());
    const preparing = status(); await settled(); committedMembers = [...circle.getMembers()]; return { ...report(), preparing };
  },
  async update(options: Partial<CircleOptions>) { circle.update(options); await settled(); return report(); },
  async order(layerOrder: number, pickPriority = 0) { service.setOverlayOrder(circle.id, { layerOrder, pickPriority }); await settled(); return report(); },
  async otherOrder(layerOrder: number) { service.setOverlayOrder("other", { layerOrder }); await settled(); return report(); },
  async sameLayer() { service.setOverlayOrder("icon", { layerOrder: 0 }); service.setOverlayOrder(circle.id, { layerOrder: 0 }); await settled(); return report(); },
  async priority(pickPriority: number) { service.setOverlayOrder(circle.id, { pickPriority }); await settled(); return report(); },
  async visible(show: boolean) { circle.setVisible(show); await settled(); return report(); },
  async synchronousFailure(kind: string) {
    const add = Cesium.EntityCollection.prototype.add;
    let error = "";
    if (kind === "member") Cesium.EntityCollection.prototype.add = function () { throw new Error("T09 synchronous member failure"); };
    try {
      circle.update(kind === "member" ? { outlineWidth: 10 } : { outlineWidth: 1, position: [] as unknown as [number, number] });
    } catch (failure) { error = String(failure); }
    finally { Cesium.EntityCollection.prototype.add = add; }
    await settled(); return { ...report(), error };
  },
  async failed(kind: string) {
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function () { throw new Error("T09 injected draw failure"); };
    try {
      if (kind === "order") service.setOverlayOrder(circle.id, { layerOrder: -2 });
      else if (kind === "member") circle.update({ outlineWidth: 1 });
      else if (kind === "position") circle.setPosition([120, 30.0012, 123]);
      else if (kind === "in-place") {
        const graphics = circle.getMembers().at(-1)!.ellipse!;
        (graphics.semiMajorAxis as Cesium.ConstantProperty).setValue(120);
        ((graphics.material as Cesium.ColorMaterialProperty).color as Cesium.ConstantProperty).setValue(Cesium.Color.WHITE);
      } else if (kind === "graphics") {
        circle.getMembers().at(-1)!.ellipse = new Cesium.EllipseGraphics({ semiMajorAxis: 120, semiMinorAxis: 120, material: Cesium.Color.WHITE });
      } else circle.update({ radius: 100, material: "white", outlineWidth: 20 });
      await settled("fallback");
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return report();
  },
  async unsupported() { circle.update({ material: new Cesium.ImageMaterialProperty({ image: "unsupported-circle.png" }) }); await settled("fallback"); return report(); },
  async dynamic() {
    circle.update({ outlineWidth: 1 });
    const start = Cesium.JulianDate.clone(viewer.clock.currentTime), graphics = circle.getEntity().ellipse!;
    circle.getEntity().position = new Cesium.CallbackPositionProperty(time => Cesium.Cartesian3.fromDegrees(120,
      30 + (Cesium.JulianDate.secondsDifference(time!, start) < 5 ? 0 : 0.0012)), false);
    graphics.material = new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(time =>
      Cesium.JulianDate.secondsDifference(time!, start) < 5 ? Cesium.Color.RED : Cesium.Color.WHITE, false));
    await settled(); viewer.clock.currentTime = Cesium.JulianDate.addSeconds(start, 10, new Cesium.JulianDate());
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settled(); return report();
  },
  async selected(value: boolean) { if (value) service.selectOverlay(circle.id); else service.clearSelection(); await settled(); return report(); },
  async remove(direct = true) { if (direct) { circle.remove(); circle.remove(); } else service.removeOverlay(circle.id); await new Promise(resolve => setTimeout(resolve, 200)); return report(); },
  async removePending() { circle.update({ material: "white" }); await new Promise(resolve => requestAnimationFrame(resolve)); circle.remove(); await new Promise(resolve => setTimeout(resolve, 300)); return report(); },
  async sourceRemoved() { viewer.entities.remove(circle.getEntity()); await new Promise(resolve => setTimeout(resolve, 150)); return report(); },
  async mode(mode: "native" | "strict-2d") { service.getOrdering()!.setMode(mode); if (mode === "strict-2d") await settled(); else await new Promise(resolve => setTimeout(resolve, 100)); return report(); },
  async destroy() { cancelAnimationFrame(frame); service.destroy(); viewer.destroy(); return { canvases: document.querySelectorAll("canvas").length }; },
};
(window as unknown as { circleIntegration: typeof api }).circleIntegration = api;
