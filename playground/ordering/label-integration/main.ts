import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import type { LabelOptions } from "../../../src/core/entities/Label";

const host = document.querySelector<HTMLElement>("#map")!;
const viewer = new Cesium.Viewer(host, {
  baseLayer: false, skyBox: false, skyAtmosphere: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  useDefaultRenderLoop: false, sceneMode: Cesium.SceneMode.SCENE2D,
  contextOptions: { webgl: { alpha: false, preserveDrawingBuffer: true, antialias: false } },
});
viewer.clock.shouldAnimate = false;
viewer.clock.multiplier = 0;
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#203040");
viewer.scene.globe.showGroundAtmosphere = false;
viewer.scene.fog.enabled = false;
viewer.scene.postProcessStages.fxaa.enabled = false;
viewer.scene.highDynamicRange = false;
viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
const service = new OverlayService(viewer, { enableHoverHandler: false, clickPickMinIntervalMs: 0 });
const icon = document.createElement("canvas");
icon.width = icon.height = 140;
const iconContext = icon.getContext("2d")!;
iconContext.fillStyle = "blue";
iconContext.fillRect(0, 0, 140, 140);
const clicks: string[][] = [], callbacks: string[] = [];
service.onOverlayClick(event => clicks.push(event.candidates.map(candidate => candidate.root.id)));
let label: ReturnType<OverlayService["addLabel"]>;
let frame: number;
function render() {
  viewer.render();
  frame = requestAnimationFrame(render);
}
render();
const status = () => service.getOrdering()?.getStatus();
async function settled(phase = "active") {
  const deadline = performance.now() + 20000;
  while (status()?.phase !== phase) {
    if (performance.now() > deadline) throw new Error(JSON.stringify(status()));
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}
function pick(x: number, y: number) {
  const result = service.pickOverlays(new Cesium.Cartesian2(x, y));
  return { roots: result.candidates.map(candidate => candidate.root.id), completeness: result.completeness };
}
function report() {
  const position = label?.getEntity().position?.getValue(viewer.clock.currentTime);
  const height = position && Cesium.Cartographic.fromCartesian(position).height;
  return { status: status(), center: pick(320, 240), text: label?.getText(), height,
    font: label?.getStyle().font, scale: label?.getStyle().scale, clicks: [...clicks], callbacks: [...callbacks],
    selected: service.getSelectedOverlayId(), ids: service.getAllOverlayIds() };
}
async function setup(layerOrder = 3, same = false, reverse = false, legacy = false, highlight = false) {
  await document.fonts.ready;
  service.removeAllOverlays();
  clicks.length = callbacks.length = 0;
  const center = Cesium.VerticalOrigin.CENTER;
  const actions = [
    () => service.addIcon({ id: "icon", position: [120, 30], image: icon, width: 140, height: 140,
      verticalOrigin: center, layerOrder: legacy ? undefined : same ? 0 : 1, orderIndex: 0,
      selectable: true, selectionHighlight: false }),
    () => service.addRectangle({ id: "rectangle", coordinates: Cesium.Rectangle.fromDegrees(119.9992, 29.9994, 120.0008, 30.0006),
      outline: false, material: Cesium.Color.RED, layerOrder: 0, orderIndex: 1, selectable: true, selectionHighlight: false }),
    () => service.addSvg({ id: "svg", position: [120, 30], verticalOrigin: center, width: 100, height: 100,
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path fill="magenta" fill-rule="evenodd" d="M0 0H100V100H0Z M25 25H75V75H25Z"/></svg>',
      layerOrder: same ? 0 : 1, orderIndex: 2, selectable: true, selectionHighlight: false }),
    () => service.addMarker({ id: "marker", position: [120, 30], layerOrder: same ? 0 : 2, orderIndex: 3,
      color: Cesium.Color.CYAN, pixelSize: 100, outlineWidth: 0, selectable: true, selectionHighlight: false,
      interaction: { group: "marker", priority: 500 }, pickPriority: 10 }),
    () => { label = service.addLabel({ id: "label", position: [120, 30, 123], text: "O", font: "bold 52px Arial",
      fillColor: Cesium.Color.YELLOW, outlineColor: Cesium.Color.LIME, outlineWidth: 3,
      verticalOrigin: center, layerOrder, orderIndex: 4, selectable: true,
      selectionHighlight: highlight ? { color: "#ff00ff" } : false,
      interaction: { group: "label", priority: -100 }, onClick: entity => callbacks.push(entity.id) }); },
  ];
  const selected = legacy ? [actions[0], actions[4]] : actions;
  if (reverse) selected.reverse();
  selected.forEach(add => add());
  const preparing = status();
  await settled();
  return { ...report(), preparing };
}

const api = {
  setup, pick, report, settled,
  async update() {
    const options: Partial<LabelOptions> = { text: "II\nII", font: "italic 32px monospace",
      fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.LIME, outlineWidth: 2, scale: 1.4,
      showBackground: true, backgroundColor: Cesium.Color.BLUE,
      pixelOffset: new Cesium.Cartesian2(12, 4), horizontalOrigin: Cesium.HorizontalOrigin.LEFT };
    label.update(options);
    label.getEntity().label!.backgroundPadding = new Cesium.ConstantProperty(new Cesium.Cartesian2(14, 10));
    label.setPosition([120.001, 30, 456]);
    const preparing = report();
    await settled();
    return { ...report(), preparing };
  },
  async priority() { service.setOverlayPickPriority(label.id, 50); await settled(); return report(); },
  eligible(selectable: boolean) { service.setOverlaySelectable(label.id, selectable); return report(); },
  async registrationOrder(reverse: boolean) {
    service.removeAllOverlays();
    const colors = reverse ? [Cesium.Color.LIME, Cesium.Color.YELLOW] : [Cesium.Color.YELLOW, Cesium.Color.LIME];
    for (const [index, fillColor] of colors.entries()) {
      label = service.addLabel({ id: "label-" + index, position: [120, 30], layerOrder: 0, text: "O",
        font: "bold 52px Arial", fillColor, style: Cesium.LabelStyle.FILL, verticalOrigin: Cesium.VerticalOrigin.CENTER,
        selectable: true, selectionHighlight: false, onClick: entity => callbacks.push(entity.id) });
    }
    await settled();
    return report();
  },
  async order(layerOrder: number) { service.setOverlayOrder(label.id, { layerOrder }); await settled(); return report(); },
  async setText(text: string, phase = "active") { label.setText(text); await settled(phase); return report(); },
  async visible(show: boolean) { label.setVisible(show); await settled(); return report(); },
  async graphicsVisible(show: boolean) {
    service.getOrdering()!.updateSourceVisibility(label.getEntity(), new Cesium.ConstantProperty(show));
    await settled();
    return report();
  },
  async whitespaceBackground() {
    label.update({ text: "   ", showBackground: true, backgroundColor: Cesium.Color.BLUE });
    await settled();
    return report();
  },
  async cssFont() {
    document.body.style.setProperty("--label-font", "bold 52px/60px Arial");
    label.update({ font: "var(--label-font)" });
    await settled();
    return report();
  },
  async unsupportedFont() {
    label.update({ font: "small-caps 52px Arial" });
    await settled("fallback");
    return report();
  },
  async fontFile() {
    const font = new FontFace("TicketT06", "url(/ticket-t06-font.ttf)");
    (document.fonts as FontFaceSet & Set<FontFace>).add(font);
    label.update({ font: "52px TicketT06" });
    const preparing = report();
    await settled();
    return { ...report(), loadStatus: font.status, preparing };
  },
  async clockJump(x: number, y: number) {
    const start = Cesium.JulianDate.clone(viewer.clock.currentTime);
    const graphics = label.getEntity().label!;
    const location = new Cesium.CallbackProperty(time => Cesium.JulianDate.equals(time!, start)
      ? new Cesium.Cartesian2(0, 0) : new Cesium.Cartesian2(180, 0), false);
    const original = document.fonts.load;
    let release: (() => void) | undefined;
    document.fonts.load = (...args) => release ? original.apply(document.fonts, args) : new Promise(resolve => {
      release = () => resolve(original.apply(document.fonts, args));
    });
    try {
      graphics.pixelOffset = location;
      const deadline = performance.now() + 5000;
      while (!release && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
      if (!release) throw new Error("missing font request");
      viewer.clock.currentTime = Cesium.JulianDate.addSeconds(start, 20, new Cesium.JulianDate());
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      release();
      while (performance.now() < deadline && !pick(x + 180, y).roots.includes("label"))
        await new Promise(resolve => setTimeout(resolve, 25));
      return { ...report(), sameProperty: graphics.pixelOffset === location };
    } finally { document.fonts.load = original; }
  },
  async scaleByDistance() {
    label.getEntity().label!.scaleByDistance = new Cesium.ConstantProperty(new Cesium.NearFarScalar(0, 0.5, 1e8, 0.5));
    await settled();
  },
  async distanceHidden() {
    label.getEntity().label!.distanceDisplayCondition = new Cesium.ConstantProperty(new Cesium.DistanceDisplayCondition(0, 1));
    await settled();
  },
  async prepareFailure() {
    const entity = label.getEntity(), graphics = entity.label!, position = entity.position;
    const original = document.fonts.load;
    document.fonts.load = async (font, ...args) => {
      if (font.includes("FailedFont")) throw new Error("font failed");
      return original.call(document.fonts, font, ...args);
    };
    try {
      label.setText("Failed");
      label.update({ font: "30px FailedFont", position: [120.001, 30], fillColor: Cesium.Color.MAGENTA });
      service.setOverlayOrder(label.id, { layerOrder: -9 });
      const preparing = report();
      await settled("fallback");
      return { ...report(), preparing, sameGraphics: entity.label === graphics, samePosition: entity.position === position };
    } finally { document.fonts.load = original; }
  },
  async selectedFailure() {
    service.clearSelection();
    const captures = status()!.resources!.captures;
    const failed = await api.prepareFailure();
    const deadline = performance.now() + 5000;
    while (performance.now() < deadline && status()!.resources!.captures === captures)
      await new Promise(resolve => setTimeout(resolve, 25));
    return { ...failed, refreshed: status()!.resources!.captures > captures };
  },
  async drawFailure() {
    const graphics = label.getEntity().label!;
    const text = graphics.text as Cesium.ConstantProperty;
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    const output = host.querySelector<HTMLCanvasElement>("canvas[style*='z-index: 100']");
    let injected = false;
    CanvasRenderingContext2D.prototype.drawImage = function (source: CanvasImageSource, ...coordinates: number[]) {
      if (!injected && this.canvas !== output && this.canvas.width === 640
        && source instanceof HTMLCanvasElement && source.width < 100 && coordinates.length === 2) {
        injected = true;
        throw new Error("injected-label-publish-failure");
      }
      Reflect.apply(draw, this, [source, ...coordinates]);
    };
    try {
      text.setValue("X");
      await settled("fallback");
      return { ...report(), injected, sameText: graphics.text === text };
    } finally { CanvasRenderingContext2D.prototype.drawImage = draw; }
  },
  async removeDuringPreparation(external = false, destroy = false) {
    const load = document.fonts.load;
    let finish!: (fonts: FontFace[]) => void;
    let requested = false;
    document.fonts.load = () => {
      requested = true;
      return new Promise(resolve => { finish = resolve; });
    };
    try {
      label.setText("Late");
      const deadline = performance.now() + 5000;
      while (!requested && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
      if (!requested) throw new Error("missing font request");
      const preparing = report();
      if (destroy) {
        const canvases = api.destroy();
        finish([]);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { preparing, canvases, ids: [], status: undefined, center: { roots: [] } };
      }
      if (external) viewer.entities.remove(label.getEntity());
      else { label.remove(); label.remove(); }
      finish([]);
      await settled(external ? "fallback" : "active");
      return { ...report(), preparing };
    } finally { document.fonts.load = load; }
  },
  destroy() {
    cancelAnimationFrame(frame);
    service.destroy(); service.destroy();
    viewer.destroy();
    return host.querySelectorAll("canvas").length;
  },
};
declare global { interface Window { labelIntegration: typeof api } }
window.labelIntegration = api;
