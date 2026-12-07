import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";

const host = document.querySelector<HTMLElement>("#map")!;
const viewer = new Cesium.Viewer(host, {
  baseLayer: false, skyBox: false, skyAtmosphere: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  useDefaultRenderLoop: false, sceneMode: Cesium.SceneMode.SCENE2D,
  contextOptions: { webgl: { alpha: false, preserveDrawingBuffer: true, antialias: false } },
});
viewer.clock.shouldAnimate = false; viewer.clock.multiplier = 0;
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#203040");
viewer.scene.globe.showGroundAtmosphere = false; viewer.scene.fog.enabled = false;
viewer.scene.postProcessStages.fxaa.enabled = false; viewer.scene.highDynamicRange = false;
viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
const service = new OverlayService(viewer, { enableHoverHandler: false, clickPickMinIntervalMs: 0 });
const blue = document.createElement("canvas"); blue.width = blue.height = 96;
blue.getContext("2d")!.fillStyle = "blue"; blue.getContext("2d")!.fillRect(0, 0, 96, 96);
const content = (color = "#ffff00", hole = true) => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><path fill="${color}" fill-rule="evenodd" d="M0 0H64V64H0Z${hole ? 'M24 24H40V40H24Z' : ''}"/></svg>`;
const url = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
let svg: ReturnType<OverlayService["addSvg"]>;
let running = true, raf = 0;
function frame() { if (running) { viewer.render(); raf = requestAnimationFrame(frame); } }
frame();
const clicks: string[][] = [], callbacks: string[] = [];
service.onOverlayClick(event => clicks.push(event.candidates.map(value => value.root.id)));
const pause = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
async function settled(phase = "active") {
  const start = performance.now();
  while (service.getOrdering()?.getStatus().phase !== phase) {
    if (performance.now() - start > 20000) throw new Error(JSON.stringify(service.getOrdering()?.getStatus()));
    await pause();
  }
  await pause();
}
function point(longitude = 120, latitude = 30) {
  const location = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(longitude, latitude));
  if (!location) throw new Error("Projection unavailable");
  return { x: location.x, y: location.y };
}
function pickAt(location: { x: number; y: number }) {
  return service.pickOverlays(new Cesium.Cartesian2(location.x, location.y)).candidates.map(value => value.root.id);
}
function report() {
  const center = point(), solid = { x: center.x + 20, y: center.y };
  return { center, solid, status: service.getOrdering()?.getStatus(), candidates: pickAt(solid), hole: pickAt(center),
    selected: service.getSelectedOverlayId(), clicks: [...clicks], callbacks: [...callbacks] };
}
async function setup(layer = 3, reverse = false, same = false, highlight = false) {
  service.removeAllOverlays(); clicks.length = callbacks.length = 0;
  const actions = [
    () => service.addRectangle({ id: "rectangle", coordinates: Cesium.Rectangle.fromDegrees(119.9992, 29.9994, 120.0005, 30.0006),
      layerOrder: 0, orderIndex: 1, material: Cesium.Color.RED, outlineColor: Cesium.Color.LIME,
      selectable: true, selectionHighlight: false, pickPriority: 1000, interaction: { group: "shape", priority: 9999 } }),
    () => service.addIcon({ id: "icon", image: blue, position: [120, 30], width: 96, height: 96,
      verticalOrigin: Cesium.VerticalOrigin.CENTER, layerOrder: same ? 0 : 1, orderIndex: 2,
      selectable: true, selectionHighlight: false, pickPriority: 100, interaction: { group: "icon", priority: 999 } }),
    () => service.addMarker({ id: "marker", position: [120, 30], layerOrder: same ? 0 : 2, orderIndex: 3,
      pixelSize: 48, color: Cesium.Color.CYAN, outlineWidth: 0, selectable: true, selectionHighlight: false }),
    () => { svg = service.addSvg({ id: "svg", position: [120, 30, 123], layerOrder: layer, orderIndex: 4,
      svg: content(), width: 64, height: 64, verticalOrigin: Cesium.VerticalOrigin.CENTER,
      selectable: true, selectionHighlight: highlight ? { color: "#ff00ff" } : false, pickPriority: -100, interaction: { group: "svg", priority: -999 },
      onClick: entity => callbacks.push(entity.id) }); },
  ];
  if (reverse) actions.reverse(); actions.forEach(action => action());
  const preparing = service.getOrdering()!.getStatus();
  await settled(); return { ...report(), preparing };
}
const api = {
  ready: false, setup, report, point, pickAt,
  async priority() { await setup(0, false, true); const before = report(); service.setOverlayPickPriority(svg.id, 2000); await settled(); return { before, after: report() }; },
  async order(layerOrder: number) { service.setOverlayOrder(svg.id, { layerOrder }); await settled(); return report(); },
  async eligible(enabled: boolean) { service.setOverlaySelectable(svg.id, enabled); return report(); },
  async border(reverse: boolean) { await setup(0, reverse, true); (service.getOverlay("rectangle") as ReturnType<OverlayService["addRectangle"]>).setCoordinates(Cesium.Rectangle.fromDegrees(119.9992, 29.9994, 120, 30.0006)); await settled(); return report(); },
  async setContent(value = "#ff00ff") { svg.setSvg(content(value)); const preparing = report(); await settled(); return { ...report(), preparing }; },
  async style() { svg.update({ svg: content("#ff00ff"), width: 40, height: 40, rotation: Math.PI / 2, scale: 1.5, pixelOffset: new Cesium.Cartesian2(5, 0), color: Cesium.Color.WHITE }); await settled(); return report(); },
  async move() { svg.setPosition([120.001, 30, 456]); await settled(); return { ...report(), destination: point(120.001, 30) }; },
  async visible(show: boolean) { svg.setVisible(show); await settled(); return report(); },
  async remove() { svg.remove(); svg.remove(); await settled(); return report(); },
  async rapid() { await setup(); svg.setSvg(content("#ff0000")); svg.setSvg(content("#00ff00")); svg.setSvg(content("#ff00ff")); await settled(); return report(); },
  async dynamic() {
    await setup(); const start = Cesium.JulianDate.clone(viewer.clock.currentTime);
    const color = new Cesium.CallbackProperty(time => Cesium.JulianDate.secondsDifference(time!, start) < 1 ? Cesium.Color.WHITE : Cesium.Color.RED, false);
    svg.getEntity().billboard!.color = color; await settled();
    viewer.clock.currentTime = Cesium.JulianDate.addSeconds(start, 2, new Cesium.JulianDate());
    await pause(); await settled(); return { ...report(), sameProperty: svg.getEntity().billboard!.color === color };
  },
  async initialFailure() {
    service.removeAllOverlays();
    svg = service.addSvg({ id: "svg", svg: '<svg invalid', position: [120, 30], layerOrder: 0, selectable: true });
    const preparing = report(); await settled("fallback"); return { ...report(), preparing };
  },
  async selectedFailure() {
    await setup(3, false, false, true); service.selectOverlay(svg.id); await settled();
    const before = svg.getStyle(), root = svg.getEntity(), original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: any[]) {
      if (args[0] instanceof HTMLCanvasElement && args[0].width < 100 && this.canvas.width === 640) throw new Error("injected-selected-failure");
      return original.apply(this, args as any);
    };
    try { svg.update({ color: "red", scale: 2, svg: content("#ff00ff") }); await settled("fallback"); }
    finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    const restored = svg.getStyle(); service.clearSelection(); await settled();
    return { ...report(), before, restored, cleared: svg.getStyle(), sameRoot: root === svg.getEntity() };
  },
  async failure(draw = false) {
    await setup(); const root = svg.getEntity(), graphics = root.billboard!, image = graphics.image, width = graphics.width, position = root.position;
    const before = report(), oldSvg = svg.getSvg(), original = CanvasRenderingContext2D.prototype.drawImage;
    if (draw) CanvasRenderingContext2D.prototype.drawImage = function (...args: any[]) {
      if (args[0] instanceof HTMLCanvasElement && args[0].width < 100 && this.canvas.width === 640) throw new Error("injected-svg-publish-failure");
      return original.apply(this, args as any);
    };
    try {
      svg.update({ svg: draw ? content("#ff00ff") : '<svg invalid', width: 20, position: [120.001, 30] });
      await settled("fallback");
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return { before, after: report(), restored: { graphics: root.billboard === graphics, image: graphics.image === image,
      width: graphics.width === width, position: root.position === position, options: svg.getSvg() === oldSvg } };
  },
  async replacementRollback(inPlace = false) {
    await setup(); await service.getOrdering()!.replaceImage(svg.getEntity(), url(content("#ff00ff"))); await settled();
    const property = svg.getEntity().billboard!.image;
    const value = property!.getValue(viewer.clock.currentTime);
    if (inPlace) (property as Cesium.ConstantProperty).setValue(url('<svg invalid'));
    else svg.update({ svg: '<svg invalid' });
    await settled("fallback");
    return { ...report(), sameImage: svg.getEntity().billboard!.image === property,
      sameValue: svg.getEntity().billboard!.image!.getValue(viewer.clock.currentTime) === value };
  },
  async orderFailure() {
    await setup(); const before = report(), original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: any[]) {
      if (args[0] instanceof HTMLCanvasElement && args[0].width < 100 && this.canvas.width === 640) throw new Error("injected-order-failure");
      return original.apply(this, args as any);
    };
    try { service.setOverlayOrder(svg.id, { layerOrder: -2 }); await settled("fallback"); }
    finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return { before, after: report() };
  },
  async replace(color = "#ff00ff", fail = false) {
    const old = svg.getEntity().billboard!.image;
    const promise = service.getOrdering()!.replaceImage(svg.getEntity(), fail ? url('<svg invalid') : url(content(color)));
    const preparing = report(); let error: string | undefined;
    try { await promise; } catch (value) { error = (value as { code: string }).code; }
    await settled(fail ? "fallback" : "active");
    return { ...report(), preparing, error, sameImage: svg.getEntity().billboard!.image === old };
  },
  async race() {
    await setup();
    const delayed = new Image(); delayed.src = "/delayed.svg?race";
    const first = service.getOrdering()!.replaceImage(svg.getEntity(), delayed).then(() => "committed", error => error.code);
    const second = service.getOrdering()!.replaceImage(svg.getEntity(), url(content("#ff00ff")));
    await second; await settled(); await pause(700);
    return { ...report(), first: await first };
  },
  async detached(destroy = false, external = false) {
    await setup(); const delayed = new Image(); delayed.src = "/delayed.svg?detached";
    const promise = service.getOrdering()!.replaceImage(svg.getEntity(), delayed).then(() => "committed", error => error.code);
    if (destroy) service.destroy(); else if (external) viewer.entities.remove(svg.getEntity()); else { svg.remove(); svg.remove(); }
    const result = await promise; await pause(700);
    return { result, ids: service.getAllOverlayIds(), ...(destroy ? {} : report()) };
  },
  async legacy(reverse: boolean) {
    service.removeAllOverlays();
    const actions = [
      () => service.addIcon({ id: "legacy", image: blue, position: [120, 30], width: 96, height: 96, verticalOrigin: Cesium.VerticalOrigin.CENTER, selectable: true, selectionHighlight: false, pickPriority: 9999 }),
      () => { svg = service.addSvg({ id: "svg", svg: content(), position: [120, 30], width: 64, height: 64, verticalOrigin: Cesium.VerticalOrigin.CENTER, layerOrder: -99, selectable: true, selectionHighlight: false }); },
    ];
    if (reverse) actions.reverse(); actions.forEach(action => action()); await settled(); return report();
  },
  async extra() { svg.getEntity().label = new Cesium.LabelGraphics({ text: "extra" }); await pause(); return report(); },
  async cleanup() { running = false; cancelAnimationFrame(raf); service.destroy(); service.destroy(); viewer.destroy(); await pause(); return { canvases: host.querySelectorAll("canvas").length }; },
};
(window as unknown as { svgOrdering: typeof api }).svgOrdering = api;
await setup(); api.ready = true;
