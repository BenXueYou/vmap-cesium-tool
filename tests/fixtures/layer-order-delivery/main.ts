import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { CesiumOverlayService } from "@xingm/vmap-cesium-toolbar";
import { createLayerOrderConsumer } from "../layerOrderConsumer";

const viewer = new Cesium.Viewer("map", {
  baseLayer: false, skyBox: false, skyAtmosphere: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  sceneMode: Cesium.SceneMode.SCENE2D, orderIndependentTranslucency: false,
  contextOptions: { webgl: { antialias: false } },
});
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#203040");
viewer.scene.globe.showGroundAtmosphere = false;
viewer.scene.fog.enabled = false;
viewer.scene.highDynamicRange = false;
viewer.scene.postProcessStages.fxaa.enabled = false;
viewer.scene.screenSpaceCameraController.enableInputs = false;
viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });

const position = [120, 30] as const;
const sample = () => {
  const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(...position));
  return { x: Math.floor(point!.x), y: Math.floor(point!.y) };
};
const image = document.createElement("canvas");
image.width = image.height = 80;
const brush = image.getContext("2d")!;
brush.fillStyle = "#0000ff";
brush.fillRect(0, 0, 80, 80);
brush.clearRect(32, 32, 16, 16);

const { core, legacy, overlays, entities } = createLayerOrderConsumer(viewer, image);
const legacyCore = legacy.getCoreService();
const entries = Object.entries(overlays) as [keyof typeof overlays, (typeof overlays)[keyof typeof overlays]][];
const matrix = () => [core, legacyCore].flatMap(service => {
  const status = service.getOrdering()?.getStatus();
  return entries.map(([kind, instance]) => {
    const root = service === core ? instance.getEntity() : entities[kind];
    const registered = service.getOverlay(root.id);
    const ordered = kind === "window"
      ? (service === core ? overlays.window : legacyCore.getOverlay(entities.window.id) as typeof overlays.window)
        .getWindowOrderingStatus()
      : status?.objects?.find(object => object.id === root.id)?.effective;
    return {
      kind, entry: service === core ? "core" : "legacy",
      original: root instanceof Cesium.Entity && registered?.getEntity() === root
        && (service === core ? registered === instance : legacy.getOverlay(root.id) === root),
      sameClass: registered?.constructor === instance.constructor,
      layerOrder: ordered?.layerOrder, pickPriority: ordered?.pickPriority,
      orderIndex: ordered?.orderIndex ?? null,
    };
  });
});

const events: string[] = [];
let mixed: InstanceType<typeof CesiumOverlayService> | undefined;
const record = (entity: Cesium.Entity) => events.push(entity.id);
viewer.screenSpaceEventHandler.setInputAction(() => events.push("map"), Cesium.ScreenSpaceEventType.LEFT_CLICK);
function startMixed() {
  core.destroy();
  legacy.destroy();
  mixed = new CesiumOverlayService(viewer, { enableHoverHandler: false, clickPickMinIntervalMs: 0 });
  const old = mixed.addMarker({ id: "old", position: [...position], color: "#ff0000", pixelSize: 100,
    outlineWidth: 0, onClick: record, selectionHighlight: false });
  return { original: mixed.getOverlay("old") === old, hasOrdering: !!mixed.getCoreService().getOrdering() };
}
function addIcon() {
  return mixed!.addIcon({ id: "icon", position: [...position], image, layerOrder: -1,
    verticalOrigin: Cesium.VerticalOrigin.CENTER, onClick: record, selectionHighlight: false }).id;
}
function addWindow() {
  const root = mixed!.addInfoWindow({ id: "window", position: [...position], content: "Information", width: 120,
    height: 80, className: "delivery-window", showArrow: false, backgroundColor: "#00ff00",
    pixelOffset: new Cesium.Cartesian2(0, -50), onClick: record });
  return mixed!.getOverlay(root.id) === root;
}

Object.assign(window, { layerOrderDelivery: {
  matrix, startMixed, addIcon, addWindow, sample,
  frame: () => new Promise<void>(resolve => {
    const remove = viewer.scene.postRender.addEventListener(() => { remove(); resolve(); });
    viewer.scene.requestRender();
  }),
  status: () => mixed?.getCoreService().getOrdering()?.getStatus(),
  pick: (x: number, y: number) => {
    const { candidates, completeness } = mixed!.getCoreService().pickOverlays(new Cesium.Cartesian2(x, y));
    return { candidates: candidates.map(({ root, layerOrder }) => ({ id: root.id, layerOrder: layerOrder ?? null })), completeness };
  },
  setOrder: (layerOrder: number) => mixed!.getCoreService().setOverlayOrder(mixed!.getOverlay("icon")!, { layerOrder }),
  visible: (id: string, show: boolean) => mixed!.setOverlayVisible(id, show),
  remove: (id: string) => mixed!.removeOverlay(id),
  events: () => events.splice(0),
  dispose: () => {
    mixed!.destroy();
    const remaining = viewer.entities.values.length;
    viewer.destroy();
    return remaining;
  },
} });
