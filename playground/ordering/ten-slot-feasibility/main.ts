import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { TenSlotExperiment } from "./experiment";

type Scenario = "icon-above" | "icon-below" | "geometry-layers" | "shared-borders" | "overflow";
const host = document.querySelector<HTMLElement>("#map")!;
let experiment = new TenSlotExperiment(host);
const boundsA = [119.9992, 29.9994, 120.0005, 30.0006];
const boundsB = [119.9997, 29.9991, 120.0010, 30.0009];
const icon = document.createElement("canvas");
icon.width = icon.height = 96;
const iconContext = icon.getContext("2d")!;
iconContext.fillStyle = "#0000ff";
iconContext.fillRect(0, 0, 32, 96);
iconContext.fillStyle = "rgba(0,0,255,0.5)";
iconContext.fillRect(32, 0, 32, 96);
// Right third remains fully transparent.

function resources() {
  const renderer = experiment.resources();
  const fixtureCanvases = icon.width && icon.height ? 1 : 0;
  return {
    ...renderer,
    fixtureCanvases,
    fixtureCanvasBytesRGBA: icon.width * icon.height * 4,
    totalCanvases: renderer.attachedCanvases + renderer.detachedCanvases + fixtureCanvases,
  };
}

function rgba(surface: HTMLCanvasElement, x: number, y: number) {
  return [...surface.getContext("2d")!.getImageData(Math.round(x), Math.round(y), 1, 1).data];
}

function screen(longitude: number, latitude: number) {
  const point = Cesium.SceneTransforms.worldToWindowCoordinates(experiment.base.scene,
    Cesium.Cartesian3.fromDegrees(longitude, latitude, 0));
  if (!point) throw new Error("Projection unavailable");
  return { x: point.x * experiment.base.canvas.width / host.clientWidth, y: point.y * experiment.base.canvas.height / host.clientHeight };
}

async function build(scenario: Scenario, reverse: boolean, alpha = 0.5) {
  experiment.clear();
  const rectangleA = () => experiment.addRectangle("A",
    scenario === "icon-below" ? 2 : -1, boundsA,
    Cesium.Color.RED.withAlpha(alpha), Cesium.Color.LIME);
  const rectangleB = () => experiment.addRectangle("B",
    scenario === "shared-borders" ? -1 : 2, boundsB,
    Cesium.Color.YELLOW.withAlpha(0.5), Cesium.Color.CYAN);
  const addIcon = () => experiment.addIcon("icon", scenario === "icon-below" ? -1 : 2, icon);
  const actions = scenario === "geometry-layers" || scenario === "shared-borders"
    ? [rectangleA, rectangleB] : [rectangleA, addIcon];
  if (reverse) actions.reverse();
  actions.forEach(action => action());
  if (scenario === "overflow") {
    // Internal-only stress fixture: no new product parameter.
    experiment.members.find(member => member.id === "icon")!.slot = 15;
    experiment.members.find(member => member.id === "icon")!.layer = -1;
    experiment.addRectangle("next", 0, boundsB, Cesium.Color.YELLOW, Cesium.Color.CYAN);
  }
  await experiment.prepare();
}

/** Explicit oracle order from the contract; never calls slotKey/sorter under test. */
function expectedOrder(scenario: Scenario, reverse: boolean) {
  if (scenario === "icon-above") return ["A-fill", "A-border", "icon"];
  if (scenario === "icon-below") return ["icon", "A-fill", "A-border"];
  if (scenario === "geometry-layers") return ["A-fill", "A-border", "B-fill", "B-border"];
  if (scenario === "shared-borders") return reverse
    ? ["B-fill", "A-fill", "B-border", "A-border"]
    : ["A-fill", "B-fill", "A-border", "B-border"];
  return ["A-fill", "A-border", "icon", "next-fill", "next-border"];
}

function compare(expected: HTMLCanvasElement) {
  const { canvas, context } = experiment.output;
  const actual = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const wanted = expected.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  let differentPixels = 0, visiblePixels = 0, maximum = 0;
  // Compare alpha and premultiplied RGB: zero-alpha RGB is not visually observable.
  for (let i = 0; i < actual.length; i += 4) {
    let different = false;
    if (wanted[i + 3]) visiblePixels++;
    for (let c = 0; c < 4; c++) {
      const delta = c === 3 ? Math.abs(actual[i + c] - wanted[i + c])
        : Math.abs(actual[i + c] * actual[i + 3] / 255 - wanted[i + c] * wanted[i + 3] / 255);
      maximum = Math.max(maximum, delta);
      if (delta > 3) different = true;
    }
    if (different) differentPixels++;
  }
  return { differentPixels, visiblePixels, maximum, pass: differentPixels === 0 && visiblePixels > 1000 };
}

async function verify(scenario: Scenario, reverse = false, alpha = 0.5, method: "matte" | "direct" = "matte") {
  await build(scenario, reverse, alpha);
  experiment.compose(method);
  const center = screen(120, 30);
  const probes = [-32, 0, 32].map(offset => ({
    x: center.x + offset, y: center.y,
    rgba: rgba(experiment.output.canvas, center.x + offset, center.y),
  }));
  // Native isolated member captures are independent of candidate ordering.
  const reference = document.createElement("canvas");
  reference.width = experiment.output.canvas.width;
  reference.height = experiment.output.canvas.height;
  const target = reference.getContext("2d")!;
  for (const id of expectedOrder(scenario, reverse)) {
    const member = experiment.members.find(member => member.id === id)!;
    target.drawImage(experiment.capture(member), 0, 0);
  }
  const comparison = compare(reference);
  const referenceImage = reference.toDataURL();
  const isolated = experiment.members.map(member => {
    const frame = experiment.capture(member);
    const pixels = frame.getContext("2d")!.getImageData(0, 0, frame.width, frame.height).data;
    let visiblePixels = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) visiblePixels++;
    const entity = member.overlay.getEntity();
    const position = entity.position?.getValue(experiment.worker.clock.currentTime);
    const projected = position && Cesium.SceneTransforms.worldToWindowCoordinates(experiment.worker.scene, position);
    return {
      id: member.id, projected, showing: entity.isShowing, visiblePixels,
      probes: [-32, 0, 32].map(offset => rgba(frame, center.x + offset, center.y)),
      black: rgba(experiment.black.canvas, center.x, center.y),
      white: rgba(experiment.white.canvas, center.x, center.y),
    };
  });
  // Incorrect-order negative control must change visible pixels.
  target.clearRect(0, 0, reference.width, reference.height);
  for (const id of expectedOrder(scenario, reverse).reverse()) {
    target.drawImage(experiment.capture(experiment.members.find(member => member.id === id)!), 0, 0);
  }
  const wrong = compare(reference);
  // Scalar oracle checks alpha recovery, independently of the matte/reference path.
  const expectedProbes = scenario === "icon-above"
    ? [[0, 0, 255, 255], [255 * alpha / (1 + alpha), 0, 255 / (1 + alpha), 127.5 * (1 + alpha)], [255, 0, 0, 255 * alpha]]
    : scenario === "icon-below"
      ? [[255 * alpha, 0, 255 * (1 - alpha), 255], [255 * alpha / (alpha + 0.5 * (1 - alpha)), 0,
        127.5 * (1 - alpha) / (alpha + 0.5 * (1 - alpha)), 255 * (alpha + 0.5 * (1 - alpha))], [255, 0, 0, 255 * alpha]]
      : undefined;
  const scalarPass = !expectedProbes || probes.every((probe, index) =>
    probe.rgba.every((value, channel) => channel < 3 && expectedProbes[index][3] === 0
      ? true : Math.abs(value - expectedProbes[index][channel]) <= 4));
  const backdrops = ["#203040", "#ffffff", "#000000"].map(background => {
    target.fillStyle = background;
    target.fillRect(0, 0, reference.width, reference.height);
    target.drawImage(experiment.output.canvas, 0, 0);
    const backgroundRGB = Cesium.Color.fromCssColorString(background).toBytes().slice(0, 3);
    const observed = probes.map(probe => rgba(reference, probe.x, probe.y));
    const pass = !expectedProbes || observed.every((pixel, index) =>
      pixel.every((value, channel) => Math.abs(value - (channel === 3 ? 255
        : expectedProbes[index][channel] * expectedProbes[index][3] / 255
          + backgroundRGB[channel] * (1 - expectedProbes[index][3] / 255))) <= 4));
    return { background, observed, pass };
  });
  target.fillStyle = "#203040";
  target.fillRect(0, 0, reference.width, reference.height);
  target.drawImage(experiment.output.canvas, 0, 0);
  const backdropImage = reference.toDataURL();
  const image = experiment.output.canvas.toDataURL();
  reference.width = reference.height = 0;
  return {
    scenario, reverse, alpha, method, ...comparison, scalarPass, isolated,
    negativeControlDifferentPixels: wrong.differentPixels, probes, expectedProbes,
    pass: comparison.pass && (alpha === 0 || wrong.differentPixels > 10) && scalarPass
      && backdrops.every(backdrop => backdrop.pass)
      && isolated.every(member => member.visiblePixels > 20 || (member.id === "A-fill" && alpha === 0)),
    image, referenceImage, backdropImage, backdrops, resources: resources(),
  };
}

function statistics(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    samples: sorted.length,
    median: sorted[Math.floor(sorted.length * 0.5)],
    p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
    maximum: sorted.at(-1),
  };
}

async function measure(layers: number, mode: "idle" | "redraw" | "camera", samples = 20) {
  experiment.clear();
  for (let i = 0; i < layers; i++) {
    experiment.addRectangle(`R${i}`, i - 1, boundsA, Cesium.Color.RED.withAlpha(0.25), Cesium.Color.LIME);
    experiment.addIcon(`I${i}`, i - 1, icon);
  }
  await experiment.prepare();
  experiment.compose();
  const cpu: number[] = [], intervals: number[] = [];
  let previous = await new Promise<number>(resolve => requestAnimationFrame(resolve));
  const rendersBefore = experiment.renders;
  for (let i = 0; i < samples; i++) {
    const stamp = await new Promise<number>(resolve => requestAnimationFrame(resolve));
    intervals.push(stamp - previous);
    previous = stamp;
    const started = performance.now();
    if (mode === "camera") experiment.base.camera.moveRight(i % 2 ? 0.25 : -0.25);
    experiment.base.render();
    if (mode !== "idle") experiment.compose();
    cpu.push(performance.now() - started);
  }
  return {
    layers, mode, members: experiment.members.length, visible: document.visibilityState,
    cpuMs: statistics(cpu), frameIntervalMs: statistics(intervals),
    renderPasses: experiment.renders - rendersBefore, resources: resources(),
  };
}

function environment() {
  const gl = experiment.worker.canvas.getContext("webgl2")!;
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  return {
    browser: navigator.userAgent, cesium: (Cesium as unknown as { VERSION: string }).VERSION, dpr: devicePixelRatio,
    viewport: { width: innerWidth, height: innerHeight },
    drawingBuffer: { width: experiment.worker.canvas.width, height: experiment.worker.canvas.height },
    gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : "unavailable",
    contextAttributes: gl.getContextAttributes(),
    orderIndependentTranslucency: new URLSearchParams(location.search).get("oit") === "1",
  };
}

const api = {
  ready: false, verify, measure, environment,
  async cleanup() {
    const viewers = [experiment.base, experiment.worker];
    const gls = viewers.map(viewer => viewer.canvas.getContext("webgl2")!);
    experiment.destroy();
    experiment.destroy();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const afterDestroy = {
      viewersDestroyed: viewers.every(viewer => viewer.isDestroyed()),
      contextsLost: gls.map(gl => gl.isContextLost()),
      // Source image stays allocated only for the immediately following recreation.
      resources: resources(),
    };
    experiment = new TenSlotExperiment(host);
    const recreated = await verify("icon-above");
    experiment.destroy();
    icon.width = icon.height = 0;
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return { afterDestroy, recreatedPass: recreated.pass, finalResources: resources() };
  },
};
Object.assign(window, { tenSlotExperiment: api });
await build("icon-above", false);
experiment.compose();
api.ready = true;
