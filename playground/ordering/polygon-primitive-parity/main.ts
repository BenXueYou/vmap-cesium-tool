import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import type { PolygonOptions } from "../../../src/core/entities/Polygon";

const viewer = new Cesium.Viewer(document.querySelector<HTMLElement>("#map")!, {
  baseLayer: false, skyBox: false, skyAtmosphere: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  useDefaultRenderLoop: false, sceneMode: Cesium.SceneMode.SCENE2D, orderIndependentTranslucency: false,
  contextOptions: { webgl: { alpha: false, preserveDrawingBuffer: true, antialias: false } },
});
viewer.clock.shouldAnimate = false;
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#203040");
viewer.scene.globe.showGroundAtmosphere = false;
viewer.scene.fog.enabled = false;
viewer.scene.postProcessStages.fxaa.enabled = false;
viewer.scene.highDynamicRange = false;
viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
const service = new OverlayService(viewer, { enableHoverHandler: false, clickPickMinIntervalMs: 0 });
const clicks: string[][] = [], callbacks: string[] = [];
service.onOverlayClick(event => clicks.push(event.candidates.map(candidate => candidate.root.id)));
const click = (entity: Cesium.Entity) => callbacks.push(entity.id);

const markerImage = document.createElement("canvas");
markerImage.width = markerImage.height = 70;
const brush = markerImage.getContext("2d")!;
brush.fillStyle = "blue";
brush.fillRect(0, 0, 70, 70);
let polygon: ReturnType<OverlayService["addPolygon"]>;
let peer: ReturnType<OverlayService["addPolygon"]>;
let peerService: OverlayService | undefined;
let committed: readonly Cesium.Entity[];
const status = () => service.getOrdering()?.getStatus();
let frame = 0;
function render() { viewer.render(); frame = requestAnimationFrame(render); }
render();
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
async function settled(phase = "active") {
  const deadline = performance.now() + 25000;
  while (status()?.phase !== phase) {
    if (performance.now() > deadline) throw new Error(JSON.stringify(status()));
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  await nextFrame(); await nextFrame();
}
function report() {
  const root = polygon.getEntity(), time = viewer.clock.currentTime;
  return { status: status(), clicks: [...clicks], callbacks: [...callbacks], ids: service.getAllOverlayIds(),
    positions: polygon.getPositions(), style: polygon.getStyle(),
    root: root.id, members: polygon.getMembers().map(member => member.id),
    identities: committed?.length === polygon.getMembers().length && committed.every((member, i) => member === polygon.getMembers()[i]),
    height: root.polygon?.height?.getValue(time), reference: root.polygon?.heightReference?.getValue(time),
    borderHeight: polygon.getMembers()[1]?.polyline?.positions?.getValue(time)?.map((position: Cesium.Cartesian3) => Cesium.Cartographic.fromCartesian(position).height),
  };
}
function positions(offset = 0): PolygonOptions["positions"] {
  return [[119.99965 + offset, 29.9996, 100], [120.00035 + offset, 29.9996, 100],
    [120.00035 + offset, 30.0004, 100], [119.99965 + offset, 30.0004, 100]];
}
const api = {
  report,
  screen(longitude: number, latitude = 30) {
    const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(longitude, latitude))!;
    return [Math.round(point.x), Math.round(point.y)];
  },
  pick(x: number, y: number) {
    const result = service.pickOverlays(new Cesium.Cartesian2(x, y));
    return { roots: result.candidates.map(candidate => candidate.root.id), completeness: result.completeness };
  },
  async setup(renderMode: PolygonOptions["renderMode"], layerOrder: number, reverse: boolean, variant = "mixed") {
    peerService?.destroy(); peerService = undefined;
    service.removeAllOverlays(); clicks.length = callbacks.length = 0;
    const adds = [() => {
      polygon = service.addPolygon({ id: "polygon", positions: positions(), renderMode, layerOrder,
        outlineWidth: 12, outlineColor: "yellow", material: "red", selectable: variant !== "ineligible",
        onClick: variant === "ineligible" ? undefined : click, selectionHighlight: false, orderIndex: 0,
        interaction: { group: "polygon", priority: -999 } });
    }, () => {
      service.addRectangle({ id: "rectangle", coordinates: Cesium.Rectangle.fromDegrees(119.999, 29.9991, 120.001, 30.0009),
        layerOrder: variant === "legacy" ? undefined : 0, material: "lime", outline: false,
        selectable: true, onClick: click, selectionHighlight: false, orderIndex: 1 });
    }];
    if (variant === "mixed") adds.push(() => {
      service.addIcon({ id: "icon", position: [120.00035, 30], image: markerImage,
        verticalOrigin: Cesium.VerticalOrigin.CENTER, width: 70, height: 70, layerOrder: 0, pickPriority: 10,
        interaction: { group: "icon", priority: 999 }, selectable: true, selectionHighlight: false, orderIndex: 2, onClick: click });
    });
    if (variant === "pair" || variant === "shared-viewer") {
      if (variant === "shared-viewer") peerService = new OverlayService(viewer, { enableHoverHandler: false, clickPickMinIntervalMs: 0 });
      adds.push(() => {
        peer = (peerService ?? service).addPolygon({ id: "peer", positions: positions(0.0005), renderMode,
          layerOrder, orderIndex: 1, material: "magenta", outlineWidth: 12, outlineColor: "cyan", onClick: click, selectionHighlight: false });
      });
    }
    if (reverse) adds.reverse();
    adds.forEach(add => add());
    const preparing = status(); await settled(); committed = [...polygon.getMembers()];
    return { ...report(), preparing };
  },
  async update(options: Partial<PolygonOptions>) { polygon.update(options); await settled(); return report(); },
  async checkerboard() {
    polygon.update({ material: new Cesium.CheckerboardMaterialProperty({
      evenColor: Cesium.Color.RED, oddColor: Cesium.Color.BLUE, repeat: new Cesium.Cartesian2(4, 4),
    }) });
    await settled(); return report();
  },
  async move(offset: number) { polygon.setPositions(positions(offset)); await settled(); return report(); },
  async order(layerOrder: number, pickPriority: number) { service.setOverlayOrder(polygon.id, { layerOrder, pickPriority }); await settled(); return report(); },
  async visible(show: boolean) { polygon.setVisible(show); await settled(); return report(); },
  async failOneCapture() {
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = () => {
      CanvasRenderingContext2D.prototype.drawImage = original;
      throw new Error("One Polygon capture failed");
    };
    try {
      polygon.update({ material: "blue", outline: false });
      peer.update({ material: "yellow" });
      await settled("fallback");
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return report();
  },
  async setupBatch(reverse: boolean) {
    await api.setup("primitive", -1, reverse, "legacy");
    const create = (id: string, offset: number, material: string, outlineColor: string) => service.addPolygon({
      id, positions: positions(offset), renderMode: "primitive", material, outlineWidth: 12, outlineColor,
      onClick: click, selectionHighlight: false,
    });
    const adds = [() => create("batch-a", -0.0008, "blue", "cyan"), () => create("batch-b", 0.0007, "magenta", "yellow")];
    if (reverse) adds.reverse();
    adds.forEach(add => add());
    const [x, y] = api.screen(120.00083, 30);
    const deadline = performance.now() + 15000;
    while (!api.pick(x, y).roots.includes("batch-b")) {
      if (performance.now() > deadline) throw new Error("The legacy Polygon batch is not pickable");
      await nextFrame();
    }
    return report();
  },
  async removeBatchMember() {
    const member = service.getOverlay("batch-a")!;
    member.remove(); member.remove();
    const [x, y] = api.screen(120.00083, 30);
    // Wait for the surviving batch geometry to be rendered after replacement.
    for (let i = 0; i < 5; i++) await nextFrame();
    const deadline = performance.now() + 15000;
    while (!api.pick(x, y).roots.includes("batch-b")) {
      if (performance.now() > deadline) throw new Error("Removing a Polygon lost its batch peer");
      await nextFrame();
    }
    return report();
  },
  async fail(kind: "invalid" | "material" | "member" | "order") {
    if (kind === "invalid") {
      let error = "";
      try { polygon.update({ positions: [[120, 30]], material: "blue", outline: false }); } catch (reason) { error = String(reason); }
      return { ...report(), error };
    }
    const original = CanvasRenderingContext2D.prototype.drawImage;
    if (kind !== "material") CanvasRenderingContext2D.prototype.drawImage = () => { throw new Error("T12 capture failure"); };
    try {
      if (kind === "material") {
        polygon.update({ positions: positions(0.0002), outline: false });
        polygon.getEntity().polygon!.material = new Cesium.ImageMaterialProperty({ image: "unsupported.png" });
      } else if (kind === "order") service.setOverlayOrder(polygon.id, { layerOrder: -5 });
      else polygon.update({ outline: false, material: "blue" });
      await settled("fallback");
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return report();
  },
  async remove(kind: "instance" | "service" | "pending") {
    if (kind === "pending") { polygon.update({ outlineWidth: 16 }); await nextFrame(); }
    if (kind === "service") service.removeOverlay(polygon.id);
    polygon.remove(); polygon.remove(); service.removeOverlay(polygon.id);
    await settled(); return { ...report(), remainingMembers: committed.filter(member => viewer.entities.contains(member)).length };
  },
  async mode(mode: "native" | "strict-2d") { service.getOrdering()!.setMode(mode); await settled(mode === "native" ? "fallback" : "active"); return report(); },
  destroy() { cancelAnimationFrame(frame); peerService?.destroy(); service.destroy(); viewer.destroy(); return document.querySelectorAll("canvas").length; },
};
(window as unknown as { polygonParity: typeof api }).polygonParity = api;
