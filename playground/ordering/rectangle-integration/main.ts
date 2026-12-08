import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import type { RectangleOptions } from "../../../src/core/entities/Rectangle";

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
const icon = document.createElement("canvas"); icon.width = icon.height = 70;
icon.getContext("2d")!.fillStyle = "blue"; icon.getContext("2d")!.fillRect(0, 0, 70, 70);
const bounds = (west: number, east: number, latitude = 30) =>
  Cesium.Rectangle.fromDegrees(west, latitude - 0.00048, east, latitude + 0.00048);
const initial = bounds(119.9993, 120.00055);
let rectangle: ReturnType<OverlayService["addRectangle"]>, committed: readonly Cesium.Entity[];
let frame: number;
function render() { viewer.render(); frame = requestAnimationFrame(render); }
render();

const status = () => service.getOrdering()?.getStatus();
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
async function settled(phase = "active") {
  const deadline = performance.now() + 25000;
  while (status()?.phase !== phase) {
    if (performance.now() > deadline) throw new Error(JSON.stringify(status()));
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  await nextFrame(); await nextFrame();
}
function pick(x = 320, y = 240) {
  const result = service.pickOverlays(new Cesium.Cartesian2(x, y));
  return { roots: result.candidates.map(candidate => candidate.root.id), completeness: result.completeness };
}
function report() {
  const time = viewer.clock.currentTime;
  const members = rectangle.getMembers();
  return { status: status(), clicks: [...clicks], callbacks: [...callbacks], ids: service.getAllOverlayIds(),
    coordinates: rectangle.getCoordinates(), selected: service.getSelectedOverlayId(),
    identities: committed?.length === members.length && committed.every((member, i) => members[i] === member),
    members: members.map(member => {
      const graphics = member.rectangle ?? member.polygon!;
      return { show: member.show, polygon: !!member.polygon, height: graphics.height?.getValue(time),
        heightReference: graphics.heightReference?.getValue(time), extrusion: graphics.extrudedHeight?.getValue(time),
        material: graphics.material?.getValue(time), rotation: member.rectangle?.rotation?.getValue(time),
        innerWest: member.rectangle?.coordinates?.getValue(time).west };
    }),
  };
}
function add(layerOrder: number | undefined, clampToGround: boolean, options: Partial<RectangleOptions>) {
  return service.addRectangle({ id: "thick", coordinates: initial, layerOrder, clampToGround,
    outlineWidth: 14, outlineColor: "yellow", material: "red", orderIndex: 0, selectable: true,
    selectionHighlight: false, interaction: { group: "thick", priority: -999 },
    onClick: entity => callbacks.push(entity.id), ...options });
}
function reset() { service.removeAllOverlays(); clicks.length = callbacks.length = 0; }
const api = {
  pick, report,
  screen(longitude: number, latitude = 30) {
    const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(longitude, latitude))!;
    return [Math.round(point.x), Math.round(point.y)];
  },
  async setup(layerOrder = 0, reverse = false, clamp = true, variant = "mixed") {
    reset();
    const adds = [() => { rectangle = add(layerOrder, clamp, variant === "selected"
      ? { outlineWidth: 1, selectionHighlight: { color: "magenta", fillAlpha: 1 } }
      : variant === "ineligible" ? { selectable: false, onClick: undefined } : {}); }];
    if (variant === "mixed" || variant === "legacy" || variant === "ineligible") {
      adds.push(() => {
        service.addRectangle({ id: "ordinary", coordinates: bounds(119.99908, 120.00125), layerOrder: variant === "legacy" ? undefined : 0,
          orderIndex: 2, outline: false, material: "lime", selectable: true, selectionHighlight: false });
        service.addIcon({ id: "icon", position: [120, 30], image: icon, width: 70, height: 70,
          verticalOrigin: Cesium.VerticalOrigin.CENTER, layerOrder: variant === "legacy" ? undefined : 0, orderIndex: 3,
          pickPriority: 5, selectable: true, selectionHighlight: false, interaction: { group: "icon", priority: 999 } });
      });
    }
    if (variant === "pair") adds.push(() => {
      service.addRectangle({ id: "other", coordinates: bounds(119.9998, 120.00105), layerOrder: 0, orderIndex: 1,
        clampToGround: clamp, outlineWidth: 14, outlineColor: "cyan", material: "lime", selectable: true, selectionHighlight: false });
    });
    if (reverse) adds.reverse();
    adds.forEach(run => run());
    const preparing = status();
    await settled();
    committed = [...rectangle.getMembers()];
    return { ...report(), preparing };
  },
  async update(options: Partial<RectangleOptions>) { rectangle.update(options); await settled(); return report(); },
  async move(latitude: number) { rectangle.setCoordinates(bounds(119.9993, 120.00055, latitude)); await settled(); return report(); },
  async rotate(angle: number) {
    rectangle.getEntity().rectangle!.rotation = new Cesium.ConstantProperty(angle);
    await settled(); return report();
  },
  async tryThick() {
    let error = "";
    try { rectangle.update({ outlineWidth: 14 }); } catch (failure) { error = String(failure); }
    await settled(); return { ...report(), error };
  },
  async alpha(value: number) {
    rectangle.update({ material: Cesium.Color.RED.withAlpha(value) });
    await settled(); return report();
  },
  async subscriptions() {
    const material = new Cesium.ColorMaterialProperty(Cesium.Color.RED);
    rectangle.update({ material });
    await settled();
    const original = material.definitionChanged.numberOfListeners;
    for (const latitude of [30.00008, 30.00016, 30]) {
      rectangle.setCoordinates(bounds(119.9993, 120.00055, latitude));
      await settled();
    }
    return { ...report(), original, final: material.definitionChanged.numberOfListeners };
  },
  async order(layerOrder: number, pickPriority = 0, id = rectangle.id) {
    service.setOverlayOrder(id, { layerOrder, pickPriority }); await settled(); return report();
  },
  async selected(value: boolean) {
    if (value) service.selectOverlay(rectangle.id); else service.clearSelection();
    await settled(); return report();
  },
  async visible(value: boolean) { rectangle.setVisible(value); await settled(); return report(); },
  async fail(kind: "order" | "members" | "geometry" | "material" | "height" | "mode") {
    const original = CanvasRenderingContext2D.prototype.drawImage;
    const requestRenderMode = viewer.scene.requestRenderMode;
    if (kind === "mode") viewer.scene.requestRenderMode = true;
    if (kind === "order" || kind === "members" || kind === "geometry") {
      CanvasRenderingContext2D.prototype.drawImage = () => { throw new Error("T10 draw failure"); };
    }
    try {
      switch (kind) {
        case "order": service.setOverlayOrder(rectangle.id, { layerOrder: -3 }); break;
        case "members": rectangle.update({ outline: false }); break;
        case "geometry": rectangle.update({ coordinates: bounds(120.0008, 120.0015), outlineWidth: 30, material: "white" }); break;
        case "material": rectangle.update({ material: new Cesium.ImageMaterialProperty({ image: "unsupported.png" }) }); break;
        case "height": rectangle.update({ heightReference: Cesium.HeightReference.NONE, material: "white" }); break;
        case "mode": rectangle.update({ renderMode: "primitive" }); break;
      }
      await settled("fallback");
    } finally {
      CanvasRenderingContext2D.prototype.drawImage = original;
      viewer.scene.requestRenderMode = requestRenderMode;
    }
    return report();
  },
  async destroyRectangle(kind: "instance" | "service" | "pending") {
    if (kind === "pending") { rectangle.update({ material: "white" }); await nextFrame(); }
    if (kind === "service") service.removeOverlay(rectangle.id);
    rectangle.remove(); rectangle.remove();
    await settled(); return report();
  },
  async destroy() { cancelAnimationFrame(frame); service.destroy(); viewer.destroy(); return document.querySelectorAll("canvas").length; },
};
(window as unknown as { rectangleIntegration: typeof api }).rectangleIntegration = api;
