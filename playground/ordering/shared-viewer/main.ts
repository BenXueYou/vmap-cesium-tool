import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import { createOverlayOrdering } from "../../../src/core/services/overlay/ordering";

const container = document.querySelector<HTMLElement>("#map")!;
const viewer = new Cesium.Viewer(container, {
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
viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
// Warm Cesium's default collection before recording listener baselines.
viewer.entities.remove(viewer.entities.add({ id: "warmup" }));

const services = new Map<string, OverlayService>();
const events: string[] = [];
const pauses = new Map<string, () => void>();
let legacy: ReturnType<typeof createOverlayOrdering> | undefined;
let detach: (() => void) | undefined;
let external: Cesium.Entity | undefined;
let externalImage: Cesium.Property | undefined;
let externalShow: Cesium.Property | undefined;
const service = (owner: string) => services.get(owner)!;
const status = (owner: string) => service(owner).getOrdering()!.getStatus();
const center = new Cesium.Cartesian2(320, 240);

function image(color: string, transparentCenter = false) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 180;
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, 180, 180);
  if (transparentCenter) context.clearRect(70, 70, 40, 40);
  return canvas;
}

function create(owner: string) {
  const next = new OverlayService(viewer, { enableHoverHandler: false, clickPickMinIntervalMs: 0 });
  next.onOverlayClick(event => events.push(`${owner}:${event.candidates.map(candidate => candidate.root.id).join(",")}`));
  services.set(owner, next);
}

function icon(owner: string, id: string, color: string, layerOrder?: number, url?: string, transparentCenter = false) {
  service(owner).addIcon({ id, layerOrder, position: [120, 30], image: url ?? image(color, transparentCenter),
    verticalOrigin: Cesium.VerticalOrigin.CENTER, onClick: () => events.push(`click:${id}`), selectionHighlight: false });
}

function rectangle(owner: string, id: string, color: string, layerOrder?: number, outlineColor?: string) {
  service(owner).addRectangle({ id, layerOrder, material: color, outline: !!outlineColor, outlineColor,
    clampToGround: false, coordinates: Cesium.Rectangle.fromDegrees(119.99964, 29.99964, 120.00036, 30.00036),
    onClick: () => events.push(`click:${id}`), selectionHighlight: false });
}

async function settle(owner: string, phase = "active", id?: string) {
  const deadline = performance.now() + 20000;
  let frames = 0;
  while (frames < 3) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const value = status(owner);
    const observed = id ? value.objects?.find(object => object.id === id)?.phase : value.phase;
    frames = observed === phase ? frames + 1 : 0;
    if (performance.now() > deadline) throw new Error(JSON.stringify(value));
  }
  return status(owner);
}

Object.assign(globalThis, { sharedViewer: {
  create, icon, rectangle, status, settle,
  attachExternal() {
    legacy = createOverlayOrdering(viewer, { mode: "strict-2d",
      layers: Array.from({ length: 120 }, (_, layerOrder) => ({ layerOrder, kind: "billboard" as const })) });
    external = viewer.entities.add({ id: "external", position: Cesium.Cartesian3.fromDegrees(120, 30),
      billboard: { image: image("yellow"), verticalOrigin: Cesium.VerticalOrigin.CENTER, show: true } });
    externalImage = external.billboard!.image;
    externalShow = external.billboard!.show;
    detach = legacy.attachOrderedEntity(external, { layerOrder: 119, interaction: { group: "external" } });
    legacy.onOverlayClick(event => events.push(`planes:${event.candidates.map(candidate => candidate.root.id).join(",")}`));
  },
  externalState: () => ({
    source: !!external && viewer.entities.contains(external),
    registered: legacy!.entries.map(entry => entry.root.id),
    image: external?.billboard?.image === externalImage,
    restoredShow: external?.billboard?.show === externalShow,
  }),
  detachExternal() { detach?.(); detach?.(); },
  destroyExternalSession() { legacy?.destroy(); legacy?.destroy(); },
  order: (owner: string, id: string, layerOrder: number, pickPriority?: number) =>
    service(owner).setOverlayOrder(id, { layerOrder, pickPriority }),
  picks: (owner: string, x = center.x, y = center.y) => service(owner).pickOverlays(new Cesium.Cartesian2(x, y))
    .candidates.map(candidate => ({ id: candidate.root.id, layer: candidate.layerOrder })),
  pause(token: string, owner?: string) {
    pauses.set(token, (owner ? service(owner).getOrdering()! : legacy!).suspend());
  },
  resume(token: string) { const release = pauses.get(token); pauses.delete(token); release?.(); release?.(); },
  clear(owner: string) { service(owner).getOrdering()!.clear(); },
  removeInstance(owner: string, id: string) { const overlay = service(owner).getOverlay(id)!; overlay.remove(); overlay.remove(); },
  removeEntity(id: string) { viewer.entities.removeById(id); },
  destroy(owner: string) { const current = service(owner); services.delete(owner); current.destroy(); current.destroy(); },
  async replace(owner: string, id: string, url: string) {
    const root = service(owner).getOverlay(id)!.getEntity(), property = root.billboard!.image;
    try {
      await service(owner).getOrdering()!.replaceImage(root, url);
      return { result: "committed", sourcePreserved: root.billboard!.image === property };
    } catch (error) {
      return { result: (error as { code?: string }).code, sourcePreserved: root.billboard!.image === property };
    }
  },
  events: () => events.splice(0),
  counts: () => ({
    entities: viewer.entities.values.map(entity => entity.id).sort(),
    selection: [...services].map(([owner, value]) => [owner, value.getSelectedOverlayId()]),
    canvas: container.querySelectorAll("canvas").length,
    children: container.children.length,
    pre: viewer.scene.preRender.numberOfListeners, post: viewer.scene.postRender.numberOfListeners,
    collection: viewer.entities.collectionChanged.numberOfListeners,
    cameraStart: viewer.camera.moveStart.numberOfListeners, cameraEnd: viewer.camera.moveEnd.numberOfListeners,
  }),
  finish() { viewer.destroy(); return document.querySelectorAll("canvas").length; },
  cesiumVersion: (Cesium as typeof Cesium & { VERSION: string }).VERSION,
} });
