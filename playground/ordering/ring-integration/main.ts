import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import type { RingOptions } from "../../../src/core/entities/Ring";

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
const center = [120, 30] as const;
const centerHeight = 234;
const radius = 65;
const ringLongitude = (distance: number) => center[0] + Cesium.Math.toDegrees(distance / (6378137 * Math.cos(Cesium.Math.toRadians(center[1]))));
let ring: ReturnType<OverlayService["addRing"]>, committed: readonly Cesium.Entity[];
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
  await nextFrame();
  await nextFrame();
}

function report() {
  const time = viewer.clock.currentTime;
  const members = ring.getMembers();
  return { status: status(), clicks: [...clicks], callbacks: [...callbacks], ids: service.getAllOverlayIds(),
    radius: ring.getRadius(), center: ring.getPosition(), selected: service.getSelectedOverlayId(),
    identities: committed?.length === members.length && committed.every((member, i) => members[i] === member),
    members: members.map(member => {
      const line = member.polyline!;
      const positions = line.positions?.getValue(time) as Cesium.Cartesian3[];
      const first = Cesium.Cartographic.fromCartesian(positions[0]);
      const last = Cesium.Cartographic.fromCartesian(positions.at(-1)!);
      return { id: member.id, show: member.isShowing, width: line.width?.getValue(time),
        positions: positions.length, closed: Cesium.Cartographic.equals(first, last), height: first.height,
        clamp: line.clampToGround?.getValue(time), type: line.material?.getType(time), material: line.material?.getValue(time) };
    }),
  };
}
const api = {
  report,
  screen(distance: number, latitude = 30, longitude = 120) {
    const world = Cesium.Cartesian3.fromDegrees(longitude + ringLongitude(distance) - 120, latitude);
    const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, world)!;
    return [Math.round(point.x), Math.round(point.y)];
  },
  pick(x: number, y: number) {
    const result = service.pickOverlays(new Cesium.Cartesian2(x, y));
    return { roots: result.candidates.map(candidate => candidate.root.id), completeness: result.completeness };
  },
  async setup(layerOrder: number, reverse: boolean, clamp: boolean, variant = "mixed") {
    service.removeAllOverlays();
    clicks.length = callbacks.length = 0;
    const adds = [() => {
      ring = service.addRing({ id: "ring", position: [...center, centerHeight], radius, width: 18,
        glowPower: 0.5, color: "red", lineColor: "yellow", layerOrder, clampToGround: clamp,
        groundHeightEpsilon: 3, selectable: variant !== "ineligible",
        selectionHighlight: false, onClick: variant === "ineligible" ? undefined : click,
        interaction: { group: "ring", priority: -999 }, orderIndex: 0 });
    }, () => {
      service.addRectangle({ id: "rectangle", coordinates: Cesium.Rectangle.fromDegrees(119.999, 29.9991, 120.001, 30.0009),
        layerOrder: variant === "legacy" ? undefined : 0, material: "lime", outline: false,
        selectable: true, onClick: click, selectionHighlight: false, orderIndex: 1 });
    }];
    if (variant === "mixed") adds.push(() => {
      service.addIcon({ id: "icon", position: [ringLongitude(radius), 30], image: markerImage,
        verticalOrigin: Cesium.VerticalOrigin.CENTER, width: 70, height: 70, layerOrder: 0, pickPriority: 10,
        interaction: { group: "icon", priority: 999 }, selectable: true, selectionHighlight: false, orderIndex: 2, onClick: click });
    });
    if (reverse) adds.reverse();
    adds.forEach(add => add());
    const preparing = status();
    await settled();
    committed = [...ring.getMembers()];
    return { ...report(), preparing };
  },
  async order(layerOrder: number, pickPriority: number) {
    service.setOverlayOrder(ring.id, { layerOrder, pickPriority }); await settled(); return report();
  },
  async update(options: Partial<RingOptions>) { ring.update(options); await settled(); return report(); },
  async move(longitude: number, radius: number) {
    ring.setPosition([longitude, 30, centerHeight]); ring.setRadius(radius); await settled(); return report();
  },
  async visible(show: boolean) { ring.setVisible(show); await settled(); return report(); },
  async mode(mode: "native" | "strict-2d") {
    service.getOrdering()!.setMode(mode);
    await settled(mode === "native" ? "fallback" : "active");
    return report();
  },
  async fail(kind: "invalid" | "material" | "remove-inner" | "add-inner" | "order") {
    let error = "";
    if (kind === "invalid") {
      try { ring.update({ radius: NaN, showInnerLine: false }); } catch (reason) { error = String(reason); }
      return { ...report(), error };
    }
    const original = CanvasRenderingContext2D.prototype.drawImage;
    if (kind !== "material") CanvasRenderingContext2D.prototype.drawImage = () => { throw new Error("T11 capture failure"); };
    try {
      if (kind === "material") {
        ring.update({ width: 22, radius: 85, clampToGround: false, position: [120.0003, 30, 300] });
        ring.getMembers()[1]!.polyline!.material = new Cesium.ImageMaterialProperty({ image: "unsupported.png" });
      } else if (kind === "order") {
        service.setOverlayOrder(ring.id, { layerOrder: -4 });
      } else {
        ring.update({ showInnerLine: kind === "add-inner", radius: 75, lineColor: "magenta" });
      }
      await settled("fallback");
    } finally { CanvasRenderingContext2D.prototype.drawImage = original; }
    return report();
  },
  async dynamicInner(visible: boolean) {
    const time = viewer.clock.currentTime;
    const inner = ring.getMembers()[1]!.polyline!;
    if (visible) inner.show = new Cesium.CallbackProperty(
      date => !!date && Cesium.JulianDate.secondsDifference(date, time) < 1, false,
    );
    else viewer.clock.currentTime = Cesium.JulianDate.addSeconds(time, 2, new Cesium.JulianDate());
    await nextFrame();
    await settled();
    return report();
  },
  async clearSelection(phase = "active") { service.clearSelection(); if (phase) await settled(phase); },
  commitMembers() { committed = [...ring.getMembers()]; return report(); },
  async remove(kind: "instance" | "service" | "pending" | "external") {
    if (kind === "pending") { ring.update({ width: 26 }); await nextFrame(); }
    if (kind === "service") service.removeOverlay(ring.id);
    if (kind === "external") {
      viewer.entities.remove(ring.getEntity());
      if (service.getOverlay(ring.id) || committed.some(member => viewer.entities.contains(member))) {
        throw new Error("External source removal retained a Ring member");
      }
    }
    ring.remove(); ring.remove(); service.removeOverlay(ring.id);
    await settled();
    return { ...report(), remainingMembers: committed.filter(member => viewer.entities.contains(member)).length };
  },
  destroy() { cancelAnimationFrame(frame); service.destroy(); viewer.destroy(); return document.querySelectorAll("canvas").length; },
};
(window as unknown as { ringIntegration: typeof api }).ringIntegration = api;
