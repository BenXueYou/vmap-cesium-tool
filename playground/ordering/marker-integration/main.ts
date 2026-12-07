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
const image = document.createElement("canvas"); image.width = image.height = 96;
image.getContext("2d")!.fillStyle = "#0000ff"; image.getContext("2d")!.fillRect(0, 0, 96, 96);
let marker: ReturnType<OverlayService["addMarker"]>;
let running = true, raf = 0;
function frame() { if (running) { viewer.render(); raf = requestAnimationFrame(frame); } }
frame();
const clicks: string[][] = [], callbacks: string[] = [];
service.onOverlayClick(event => clicks.push(event.candidates.map(value => value.root.id)));
async function active() {
  const start = performance.now();
  while (service.getOrdering()?.getStatus().phase !== "active") {
    if (performance.now() - start > 20000) throw new Error(JSON.stringify(service.getOrdering()?.getStatus()));
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
}
function point(longitude = 120, latitude = 30) {
  const location = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(longitude, latitude));
  if (!location) throw new Error("Projection unavailable");
  return { x: location.x, y: location.y };
}
function report() {
  const center = point();
  return { center, status: service.getOrdering()?.getStatus(),
    candidates: service.pickOverlays(new Cesium.Cartesian2(center.x, center.y)).candidates.map(value => value.root.id),
    selected: service.getSelectedOverlayId(), clicks: [...clicks], callbacks: [...callbacks] };
}
async function setup(layer = 2, reverse = false, same = false, alpha = 1, highlight = false) {
  service.removeAllOverlays(); clicks.length = callbacks.length = 0;
  const actions = [
    () => service.addRectangle({ id: "rectangle", coordinates: Cesium.Rectangle.fromDegrees(119.9992, 29.9994, 120.0005, 30.0006),
      layerOrder: 0, orderIndex: 1, material: Cesium.Color.RED, outlineColor: Cesium.Color.LIME,
      selectable: true, selectionHighlight: false, pickPriority: 1000, interaction: { group: "shape", priority: 9999 } }),
    () => service.addIcon({ id: "icon", image, position: [120, 30], width: 96, height: 96,
      verticalOrigin: Cesium.VerticalOrigin.CENTER, layerOrder: same ? 0 : 1, orderIndex: 2,
      selectable: true, selectionHighlight: false, pickPriority: 100, interaction: { group: "icon", priority: 999 } }),
    () => { marker = service.addMarker({ id: "marker", position: [120, 30, 123], layerOrder: layer, orderIndex: 3,
      pixelSize: 64, color: Cesium.Color.YELLOW.withAlpha(alpha), outlineColor: Cesium.Color.CYAN, outlineWidth: 8,
      selectable: true, selectionHighlight: highlight ? { color: "#ff00ff" } : false, pickPriority: -100,
      interaction: { group: "point", priority: -999 }, onClick: entity => callbacks.push(entity.id) }); },
  ];
  if (reverse) actions.reverse(); actions.forEach(action => action());
  const preparing = service.getOrdering()!.getStatus();
  await active(); return { ...report(), preparing };
}
const api = {
  ready: false, setup, report, point, active,
  pickAt(location: { x: number; y: number }) { return service.pickOverlays(new Cesium.Cartesian2(location.x, location.y)).candidates.map(value => value.root.id); },
  async border(reverse = false) {
    await setup(0, reverse, true);
    const rectangle = service.getOverlay("rectangle") as ReturnType<OverlayService["addRectangle"]>;
    rectangle.setCoordinates(Cesium.Rectangle.fromDegrees(119.9992, 29.9994, 120, 30.0006));
    await active(); return report();
  },
  async priority() {
    await setup(0, false, true);
    const before = report(); service.setOverlayPickPriority(marker.id, 2000); await active();
    return { before, after: report() };
  },
  async update() {
    await setup();
    const entity = marker.getEntity(), graphics = entity.point!, position = entity.position;
    let changes = 0; const remove = entity.definitionChanged.addEventListener(() => changes++);
    await new Promise(resolve => setTimeout(resolve, 200)); remove();
    const preserved = { root: service.getOverlay(marker.id) === marker, graphics: entity.point === graphics,
      position: entity.position === position, height: Cesium.Cartographic.fromCartesian(position!.getValue(viewer.clock.currentTime)!).height, changes };
    marker.update({ pixelSize: 32, color: "#ff00ff", outlineColor: "#00ff00", outlineWidth: 4 });
    await active(); const styled = report();
    marker.setPosition([120.001, 30, 456]); await active(); const moved = report(), destination = point(120.001, 30);
    marker.setVisible(false); await active(); const hidden = report();
    marker.setVisible(true); await active(); const visible = report();
    marker.remove(); marker.remove(); await active(); const removed = report();
    return { preserved, styled, moved, destination, hidden, visible, removed };
  },
  async legacy(reverse = false) {
    await setup(); service.removeAllOverlays();
    const actions = [
      () => service.addMarker({ id: "legacy", position: [120, 30], pixelSize: 64, color: "#ff0000", outlineWidth: 0,
        selectable: true, selectionHighlight: false, pickPriority: 9999 }),
      () => { marker = service.addMarker({ id: "marker", position: [120, 30], pixelSize: 64, color: "#ffff00", outlineWidth: 0,
        layerOrder: -99, selectable: true, selectionHighlight: false }); },
    ];
    if (reverse) actions.reverse(); actions.forEach(action => action()); await active();
    await new Promise(resolve => setTimeout(resolve, 150)); return report();
  },
  async dynamic() {
    await setup(); const start = Cesium.JulianDate.clone(viewer.clock.currentTime);
    const color = new Cesium.CallbackProperty(time => Cesium.JulianDate.secondsDifference(time!, start) < 1 ? Cesium.Color.YELLOW : Cesium.Color.MAGENTA, false);
    marker.getEntity().point!.color = color; await active(); const before = report();
    viewer.clock.currentTime = Cesium.JulianDate.addSeconds(start, 2, new Cesium.JulianDate());
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); await active();
    return { before, after: report(), sameProperty: marker.getEntity().point!.color === color };
  },
  async order(layerOrder: number) { service.setOverlayOrder(marker.id, { layerOrder }); await active(); return report(); },
  async eligible(enabled: boolean) { service.setOverlaySelectable(marker.id, enabled); return report(); },
  async transparent() { marker.update({ color: Cesium.Color.TRANSPARENT, outlineColor: Cesium.Color.TRANSPARENT }); await active(); return report(); },
  async failure() {
    await setup(); const before = report(), original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: any[]) {
      if (args[0] instanceof HTMLCanvasElement && args[0].width < 100 && this.canvas.width === 640) throw new Error("injected-marker-publish-failure");
      return original.apply(this, args as any);
    };
    try { service.setOverlayOrder(marker.id, { layerOrder: -2 }); await new Promise(resolve => setTimeout(resolve, 200)); }
    finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    const after = report(); return { before, after };
  },
  async highlight(selected: boolean) {
    if (!selected) service.clearSelection();
    else { await setup(2, false, false, 1, true); service.selectOverlay(marker.id); }
    await active(); return { ...report(), style: marker.getStyle() };
  },
  async distances() {
    await setup(); marker.update({ scaleByDistance: new Cesium.NearFarScalar(0, 0.5, 1e12, 0.5), disableDepthTestDistance: 0,
      heightReference: Cesium.HeightReference.NONE }); await active(); return report();
  },
  async style() { marker.update({ pixelSize: 32, color: "#ff00ff", outlineColor: "#00ff00", outlineWidth: 4 }); await active(); return report(); },
  async move() { marker.setPosition([120.001, 30, 456]); await active(); return { ...report(), destination: point(120.001, 30) }; },
  async visible(show: boolean) { marker.setVisible(show); await active(); return report(); },
  async styleFailure(selected = false) {
    await setup(2, false, false, 1, selected);
    if (selected) { service.selectOverlay(marker.id); await active(); }
    const root = marker.getEntity(), graphics = root.point!, color = graphics.color, position = root.position;
    const before = report(), original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: any[]) {
      if (args[0] instanceof HTMLCanvasElement && args[0].width < 100 && this.canvas.width === 640) throw new Error("injected-marker-style-failure");
      return original.apply(this, args as any);
    };
    try {
      marker.update({ color: "#ff00ff", pixelSize: 30, position: [120.001, 30] });
      const start = performance.now();
      while (service.getOrdering()!.getStatus().phase !== "fallback") {
        if (performance.now() - start > 15000) throw new Error("style failure did not settle");
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    const after = report(), restored = { graphics: root.point === graphics, color: root.point!.color === color, position: root.position === position };
    if (selected) { service.clearSelection(); await active(); }
    return { before, after, restored, cleared: report(), clearedStyle: marker.getStyle() };
  },
  async constantFailure(inertial = false) {
    await setup(); const root = marker.getEntity();
    if (inertial) {
      root.position = new Cesium.ConstantPositionProperty(root.position!.getValue(viewer.clock.currentTime), Cesium.ReferenceFrame.INERTIAL);
      await active();
    }
    const color = root.point!.color as Cesium.ConstantProperty, position = root.position as Cesium.ConstantPositionProperty;
    const savedFrame = position.referenceFrame, savedValue = position.getValueInReferenceFrame(viewer.clock.currentTime, savedFrame);
    const before = report(), oldPosition = position.getValue(viewer.clock.currentTime)!, original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: any[]) {
      if (args[0] instanceof HTMLCanvasElement && args[0].width < 100 && this.canvas.width === 640) throw new Error("injected-constant-failure");
      return original.apply(this, args as any);
    };
    try {
      color.setValue(Cesium.Color.MAGENTA); position.setValue(Cesium.Cartesian3.fromDegrees(120.001, 30, 456), Cesium.ReferenceFrame.FIXED);
      const start = performance.now();
      while (service.getOrdering()!.getStatus().phase !== "fallback") {
        if (performance.now() - start > 15000) throw new Error("constant failure did not settle");
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return { before, after: report(), restored: { colorReference: root.point!.color === color, positionReference: root.position === position,
      colorValue: Cesium.Color.equals(color.getValue(viewer.clock.currentTime), Cesium.Color.YELLOW),
      referenceFrame: position.referenceFrame === savedFrame,
      frameValue: Cesium.Cartesian3.equals(position.getValueInReferenceFrame(viewer.clock.currentTime, savedFrame)!, savedValue!),
      positionValue: Cesium.Cartesian3.equals(position.getValue(viewer.clock.currentTime)!, oldPosition) } };
  },
  async extra() {
    marker.getEntity().label = new Cesium.LabelGraphics({ text: "X" });
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); return report();
  },
  cleanup() { running = false; cancelAnimationFrame(raf); service.destroy(); service.destroy(); viewer.destroy(); image.width = image.height = 0;
    return { canvases: host.querySelectorAll("canvas").length, destroyed: viewer.isDestroyed() }; },
};
Object.assign(window, { markerOrdering: api }); await setup(); api.ready = true;
