import * as Cesium from "cesium";
import { Circle } from "../../src/core/entities/Circle";
import { Polygon } from "../../src/core/entities/Polygon";

const host = document.querySelector<HTMLDivElement>("#map")!;
const options = {
  baseLayer: false as const, skyBox: false as const, skyAtmosphere: false as const,
  baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
  navigationHelpButton: false, fullscreenButton: false, animation: false, timeline: false,
  infoBox: false, selectionIndicator: false, sceneMode: Cesium.SceneMode.SCENE2D,
  contextOptions: { webgl: { alpha: true, preserveDrawingBuffer: true } },
};
const base = new Cesium.Viewer(host, options);
base.scene.globe.baseColor = Cesium.Color.fromCssColorString("#29384a");
base.camera.setView({ destination: Cesium.Rectangle.fromDegrees(116.382, 39.895, 116.398, 39.905) });
base.scene.screenSpaceCameraController.enableInputs = false;
const layer = document.createElement("div");
layer.className = "layer";
layer.style.visibility = "hidden";
host.append(layer);
const upper = new Cesium.Viewer(layer, { ...options, useDefaultRenderLoop: false });
upper.scene.backgroundColor = Cesium.Color.TRANSPARENT;
upper.scene.globe.baseColor = Cesium.Color.TRANSPARENT;
upper.scene.globe.translucency.enabled = true;
upper.scene.globe.translucency.frontFaceAlpha = 0;
upper.scene.globe.translucency.backFaceAlpha = 0;
upper.scene.screenSpaceCameraController.enableInputs = false;
const canvas = document.createElement("canvas");
canvas.className = "icons";
host.append(canvas);
const ctx = canvas.getContext("2d")!;
type Unit = { name: string; overlay: Circle | Polygon; point: Cesium.Cartesian3; color: string };
let units: Unit[] = [];
let top = "B", changed = false, reverse = false, frame = 0, last = 0, count = 2;
const intervals: number[] = [];
function createUnit(name: string): Unit {
  const point = Cesium.Cartesian3.fromDegrees(name.startsWith("A") ? 116.388 : 116.392, 39.9);
  const color = name.startsWith("A") ? "#ff4343" : "#20d4ff";
  const overlay = name.startsWith("A")
    ? new Circle(upper, { position: [116.388, 39.9], radius: changed ? 460 : 350, material: Cesium.Color.RED.withAlpha(0.55), outlineColor: Cesium.Color.RED, outlineWidth: 6, renderMode: "primitive" })
    : new Polygon(upper, { positions: [[116.387, 39.8975], [116.395, 39.8975], [116.395, 39.9025], [116.387, 39.9025]], material: Cesium.Color.CYAN.withAlpha(0.55), outlineColor: Cesium.Color.CYAN, outlineWidth: 6, renderMode: "primitive" });
  return { name, overlay, point, color };
}
function rebuild() {
  units.forEach((unit) => unit.overlay.destroy());
  const names = Array.from({ length: count }, (_, index) => index < 2 ? ["A", "B"][index] : `${index % 2 ? "B" : "A"}${index}`);
  units = (reverse ? names.reverse() : names).map(createUnit);
}
function render(time: number) {
  if (last) { intervals.push(time - last); if (intervals.length > 600) intervals.shift(); }
  last = time;
  upper.resize();
  const camera = base.camera;
  Cesium.Cartesian3.clone(camera.position, upper.camera.position);
  Cesium.Cartesian3.clone(camera.direction, upper.camera.direction);
  Cesium.Cartesian3.clone(camera.up, upper.camera.up);
  Cesium.Cartesian3.clone(camera.right, upper.camera.right);
  upper.camera.frustum = camera.frustum.clone();
  upper.clock.currentTime = Cesium.JulianDate.clone(base.clock.currentTime);
  const width = host.clientWidth, height = host.clientHeight, dpr = devicePixelRatio;
  if (canvas.width !== width * dpr || canvas.height !== height * dpr) { canvas.width = width * dpr; canvas.height = height * dpr; }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
  const ordered = [...units].sort((a, b) => Number(a.name === top) - Number(b.name === top));
  ordered.forEach((unit) => {
    units.forEach((other) => other.overlay.setVisible(other === unit));
    upper.render();
    ctx.drawImage(upper.scene.canvas, 0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const p = Cesium.SceneTransforms.worldToWindowCoordinates(base.scene, unit.point);
    if (p) { ctx.fillStyle = unit.color; ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "white"; ctx.font = "bold 15px sans-serif"; ctx.fillText(unit.name, p.x - 5, p.y + 5); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  });
  frame = requestAnimationFrame(render);
}
document.querySelector<HTMLButtonElement>("#swap")!.onclick = () => { top = top === "A" ? "B" : "A"; };
document.querySelector<HTMLButtonElement>("#rebuild")!.onclick = () => { reverse = !reverse; rebuild(); };
document.querySelector<HTMLButtonElement>("#update")!.onclick = () => { changed = !changed; (units.find((unit) => unit.name === "A")!.overlay as Circle).setRadius(changed ? 460 : 350); };
document.querySelector<HTMLButtonElement>("#scale")!.onclick = () => { count = count === 2 ? 24 : 2; rebuild(); };
rebuild(); frame = requestAnimationFrame(render);
Object.assign(window, { mixedPrototype: { getState: () => ({ top, changed, reverse, count, auxiliaryContexts: 1, canvases: host.querySelectorAll("canvas").length, intervals: [...intervals], units: units.map((u) => ({ name: u.name, type: (u.overlay.getEntity() as unknown as { _overlayType?: string })._overlayType })) }), destroy: () => { cancelAnimationFrame(frame); units.forEach((u) => u.overlay.destroy()); units = []; upper.destroy(); layer.remove(); canvas.remove(); base.destroy(); } } });
