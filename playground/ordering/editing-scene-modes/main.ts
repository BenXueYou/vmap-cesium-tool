import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { DrawService } from "../../../src/core/services/draw/DrawService";
import { MarkService } from "../../../src/core/services/mark/MarkService";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import { CesiumOverlayService } from "../../../src/libs/CesiumOverlayService";

const viewer = new Cesium.Viewer(document.querySelector<HTMLElement>("#map")!, {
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
viewer.cesiumWidget.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
function resetCamera() {
  viewer.camera.cancelFlight();
  viewer.scene.screenSpaceCameraController.enableInputs = false;
  viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
}
resetCamera();
viewer.entities.remove(viewer.entities.add({ id: "warmup" }));

const events: string[] = [];
const serviceOptions = { enableHoverHandler: false, clickPickMinIntervalMs: 0 };
const backdrop = new OverlayService(viewer, serviceOptions);
const draw = new DrawService(viewer);
const mark = new MarkService(viewer, { showToolbar: false }, undefined, backdrop);
const compat = new CesiumOverlayService(viewer, {
  ...serviceOptions, onOverlayEditChange: entity => events.push(`compat-change:${entity.id}`),
  onOverlayEditEnd: entity => events.push(`compat-end:${entity?.id}`),
});
draw.onDrawStart(() => events.push("draw-start"));
draw.onDrawEnd(result => events.push(`draw-end:${result?.type ?? "empty"}`));

function createOwner() {
  return new OverlayService(viewer, {
    ...serviceOptions, onOverlayEditChange: entity => events.push(`change:${entity.id}`),
    onOverlayEditEnd: entity => events.push(`end:${entity?.id}`),
  });
}
let owner = createOwner();
backdrop.addRectangle({
  id: "backdrop", layerOrder: 0, material: "blue", outline: false, clampToGround: false,
  coordinates: Cesium.Rectangle.fromDegrees(119.999, 29.999, 120.001, 30.001),
  onClick: () => events.push("click:backdrop"), selectionHighlight: false,
});
const view = backdrop.getOrdering()!;
view.onStatusChange(status => events.push(`status:${status.reason}`));
const center = new Cesium.Cartesian2(320, 240);

type Kind = "point" | "polyline" | "polygon" | "rectangle" | "circle";
type Backend = "entity" | "primitive" | "auto";
function add(kind: Kind, renderMode: Backend = "entity") {
  const common = {
    id: "target", layerOrder: 1, onClick: () => events.push("click:target"),
    selectionHighlight: false, clampToGround: false,
  };
  const positions: [number, number][] = [
    [119.9996, 29.9996], [120.0004, 29.9996], [120.0004, 30.0004], [119.9996, 30.0004],
  ];
  switch (kind) {
    case "point": return owner.addMarker({ ...common, position: [120, 30], color: "red", pixelSize: 24 });
    case "polyline": return owner.addPolyline({ ...common, positions: [[119.9996, 30], [120.0004, 30]], material: "red", width: 12 });
    case "polygon": return owner.addPolygon({ ...common, positions, renderMode, clampToGround: renderMode !== "entity",
      material: "red", outline: false });
    case "rectangle": return owner.addRectangle({ ...common, material: "red", outline: true, outlineColor: "lime",
      outlineWidth: 4, coordinates: Cesium.Rectangle.fromDegrees(119.9996, 29.9996, 120.0004, 30.0004) });
    case "circle": return owner.addCircle({ ...common, position: [120, 30], radius: 35, material: "red",
      outline: true, outlineWidth: 12, outlineColor: "lime", renderMode, clampToGround: renderMode !== "entity" });
  }
}

const rounded = (point: Cesium.Cartesian2) => [Math.round(point.x), Math.round(point.y)];
const position = (x = center.x, y = center.y) => new Cesium.Cartesian2(x, y);
const status = () => view.getStatus();
let release: (() => void) | undefined;
Object.assign(globalThis, { editingScene: {
  version: (Cesium as unknown as { VERSION: string }).VERSION, status, add, resetCamera,
  mode: () => viewer.scene.mode,
  destroyOwner() { owner.destroy(); owner = createOwner(); },
  remove: () => owner.removeOverlay("target"),
  externalRemove: () => viewer.entities.removeById("target"),
  start: () => owner.startOverlayEdit("target"),
  order: (layerOrder: number, pickPriority: number) => owner.setOverlayOrder("target", { layerOrder, pickPriority }),
  stop: () => owner.stopOverlayEdit()?.id,
  disableEdit: () => owner.setOverlayEditMode(false),
  targets: () => viewer.entities.values.map(entity => entity.id),
  targetPixel() {
    const entity = viewer.entities.getById("target")!;
    return rounded(Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, entity.position!.getValue(viewer.clock.currentTime)!)!);
  },
  targetLocation() {
    const value = viewer.entities.getById("target")!.position!.getValue(viewer.clock.currentTime)!;
    return [value.x, value.y, value.z];
  },
  handles(id = "target") {
    return viewer.entities.values.filter(entity => entity.id.startsWith(`${id}__edit_handle_`)).map(entity => ({
      id: entity.id, pixel: rounded(Cesium.SceneTransforms.worldToWindowCoordinates(
        viewer.scene, entity.position!.getValue(viewer.clock.currentTime)!)!),
    }));
  },
  nativePick: (x?: number, y?: number) => viewer.scene.pick(position(x, y))?.id?.id,
  nativeHits: (x: number, y: number) => viewer.scene.drillPick(position(x, y)).map(pick => pick.id?.id),
  picks: (x?: number, y?: number) => backdrop.pickOverlays(position(x, y)).candidates.map(candidate => candidate.root.id),
  events: () => events.splice(0),
  pause() { release = view.suspend(); },
  resume() { release?.(); release = undefined; },
  startDraw: () => draw.startDrawingLine({ clampToGround: false }),
  cancelDraw: () => draw.cancelDrawing(),
  clearDraw: () => draw.clearAll(),
  startMark: () => mark.drawPoint({ onComplete: result => events.push(`mark-created:${result?.entity.id}`) }),
  cancelMark: () => mark.cancelDrawing(),
  editMark: (id: string) => mark.startEdit(id),
  stopMark: () => mark.stopEdit(),
  clearMark: () => mark.clearAll(),
  startCompat() {
    const point = compat.addMarker({ id: "compat", position: [119.9997, 29.9996], layerOrder: 1, pixelSize: 24, color: "red" });
    return compat.startOverlayEdit(point);
  },
  stopCompat: () => { compat.stopOverlayEdit(); compat.removeOverlay("compat"); },
  morph3D: () => viewer.scene.morphTo3D(0.8),
  morph2D: () => viewer.scene.morphTo2D(0.8),
  counts: () => ({ entities: viewer.entities.values.length, canvas: document.querySelectorAll("canvas").length,
    collectionListeners: viewer.entities.collectionChanged.numberOfListeners }),
} });
