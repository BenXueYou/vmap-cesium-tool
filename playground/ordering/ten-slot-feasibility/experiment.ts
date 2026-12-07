import * as Cesium from "cesium";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import type { BaseOverlay } from "../../../src/core/entities/BaseOverlay";
import { slotKey } from "./slotKey";

export type Member = {
  id: string;
  layer: number;
  slot: number;
  sequence: number;
  overlay: BaseOverlay;
};

const options = {
  baseLayer: false as const, skyBox: false as const, skyAtmosphere: false as const,
  baseLayerPicker: false, geocoder: false, homeButton: false,
  sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  sceneMode: Cesium.SceneMode.SCENE2D, useDefaultRenderLoop: false,
  orderIndependentTranslucency: new URLSearchParams(location.search).get("oit") === "1",
  contextOptions: { webgl: { alpha: true, preserveDrawingBuffer: true, antialias: false } },
};

function canvas() {
  const value = document.createElement("canvas");
  const context = value.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("2D canvas unavailable");
  return { canvas: value, context };
}

/**
 * One reusable scratch Viewer; each occupied slot/member is captured serially.
 * No changes to production ordering, no Cesium private APIs or height offsets.
 * Two opaque mattes avoid trusting Cesium's transparent ground/OIT framebuffer.
 */
export class TenSlotExperiment {
  readonly base: Cesium.Viewer;
  readonly worker: Cesium.Viewer;
  readonly service: OverlayService;
  readonly output = canvas();
  readonly staging = canvas();
  readonly black = canvas();
  readonly white = canvas();
  readonly recovered = canvas();
  members: Member[] = [];
  renders = 0;
  private destroyed = false;
  private readonly scratch = document.createElement("div");

  constructor(readonly host: HTMLElement) {
    this.base = new Cesium.Viewer(host, options);
    this.scratch.className = "scratch";
    host.append(this.scratch);
    this.worker = new Cesium.Viewer(this.scratch, options);
    this.service = new OverlayService(this.worker);
    this.output.canvas.className = "output";
    host.append(this.output.canvas);
    for (const viewer of [this.base, this.worker]) {
      viewer.scene.globe.showGroundAtmosphere = false;
      viewer.scene.fog.enabled = false;
      viewer.scene.postProcessStages.fxaa.enabled = false;
      viewer.scene.highDynamicRange = false;
      viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.998, 29.9985, 120.002, 30.0015) });
    }
    this.base.scene.globe.baseColor = Cesium.Color.fromCssColorString("#203040");
    this.sync();
    this.base.render();
  }

  sync() {
    this.base.resize();
    this.worker.resize();
    Cesium.Cartesian3.clone(this.base.camera.position, this.worker.camera.position);
    Cesium.Cartesian3.clone(this.base.camera.direction, this.worker.camera.direction);
    Cesium.Cartesian3.clone(this.base.camera.up, this.worker.camera.up);
    Cesium.Cartesian3.clone(this.base.camera.right, this.worker.camera.right);
    this.worker.camera.frustum = this.base.camera.frustum.clone();
    for (const surface of [this.output, this.staging, this.black, this.white, this.recovered]) {
      if (surface.canvas.width !== this.worker.canvas.width) surface.canvas.width = this.worker.canvas.width;
      if (surface.canvas.height !== this.worker.canvas.height) surface.canvas.height = this.worker.canvas.height;
    }
  }

  addRectangle(id: string, layer: number, bounds: number[], color: Cesium.Color, border: Cesium.Color) {
    const coordinates = Cesium.Rectangle.fromDegrees(...bounds as [number, number, number, number]);
    // Experimental adaptation of the public component outputs. Ordinary Rectangle only.
    // Same coordinates/material/height; fill and outline become independent source members.
    const fill = this.service.addRectangle({ id: `${id}-fill`, coordinates, material: color, outline: false });
    const outline = this.service.addRectangle({
      id: `${id}-border`, coordinates, material: color, outline: true, outlineColor: border, outlineWidth: 1,
    });
    outline.getEntity().rectangle!.fill = new Cesium.ConstantProperty(false);
    this.members.push(
      { id: `${id}-fill`, layer, slot: 0, sequence: this.members.length, overlay: fill },
      { id: `${id}-border`, layer, slot: 1, sequence: this.members.length + 1, overlay: outline },
    );
  }

  addIcon(id: string, layer: number, image: HTMLCanvasElement, slot = 0) {
    const overlay = this.service.addIcon({
      id, image, position: [120, 30, 0], width: 96, height: 96,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
    });
    this.members.push({ id, layer, slot, sequence: this.members.length, overlay });
  }

  clear() {
    this.service.removeAllOverlays();
    this.members = [];
    this.output.context.clearRect(0, 0, this.output.canvas.width, this.output.canvas.height);
  }

  showOnly(member?: Member) {
    for (const candidate of this.members) {
      const billboard = candidate.overlay.getEntity().billboard;
      if (billboard) {
        // Entity.show=false makes BillboardVisualizer release/recreate its atlas entry.
        // Keep the scratch billboard alive and suppress only its raster footprint.
        billboard.scale = new Cesium.ConstantProperty(candidate === member ? 1 : 0);
      } else candidate.overlay.setVisible(candidate === member);
    }
  }

  private render() { this.worker.render(); this.renders++; }

  async prepare() {
    this.sync();
    // Check each isolated member: a hidden Entity is not necessarily GPU-ready.
    for (const member of this.members) {
      this.showOnly(member);
      const start = performance.now();
      let readyFrames = 0;
      for (;;) {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        this.base.render();
        this.render();
        const ready = this.worker.dataSourceDisplay.update(this.worker.clock.currentTime);
        readyFrames = ready ? readyFrames + 1 : 0;
        if (readyFrames >= 4) break;
        if (performance.now() - start > 15000) throw new Error(`Preparation timeout: ${member.id}`);
      }
      this.render();
    }
  }

  /** Capture a member through public Viewer rendering. No framebuffer/command internals. */
  capture(member: Member, method: "matte" | "direct" = "matte"): HTMLCanvasElement {
    this.showOnly(member);
    const scene = this.worker.scene;
    if (method === "direct") {
      scene.backgroundColor = Cesium.Color.TRANSPARENT;
      scene.globe.baseColor = Cesium.Color.TRANSPARENT;
      scene.globe.translucency.enabled = true;
      scene.globe.translucency.frontFaceAlpha = 0;
      scene.globe.translucency.backFaceAlpha = 0;
      this.render();
      this.recovered.context.clearRect(0, 0, this.recovered.canvas.width, this.recovered.canvas.height);
      this.recovered.context.drawImage(this.worker.canvas, 0, 0);
      return this.recovered.canvas;
    }
    scene.globe.translucency.enabled = false;
    for (const [surface, background] of [[this.black, Cesium.Color.BLACK], [this.white, Cesium.Color.WHITE]] as const) {
      scene.backgroundColor = background;
      scene.globe.baseColor = background;
      this.render();
      surface.context.drawImage(this.worker.canvas, 0, 0);
    }
    const { width, height } = this.black.canvas;
    const b = this.black.context.getImageData(0, 0, width, height);
    const w = this.white.context.getImageData(0, 0, width, height).data;
    const restored = this.recovered.context.createImageData(width, height);
    for (let i = 0; i < b.data.length; i += 4) {
      const alpha = Math.max(0, Math.min(255, 255 - (
        w[i] - b.data[i] + w[i + 1] - b.data[i + 1] + w[i + 2] - b.data[i + 2]
      ) / 3));
      restored.data[i + 3] = alpha;
      for (let c = 0; c < 3; c++) restored.data[i + c] = alpha > 0 ? Math.min(255, b.data[i + c] * 255 / alpha) : 0;
    }
    this.recovered.context.putImageData(restored, 0, 0);
    return this.recovered.canvas;
  }

  compose(method: "matte" | "direct" = "matte") {
    this.sync();
    this.staging.context.clearRect(0, 0, this.staging.canvas.width, this.staging.canvas.height);
    const ordered = [...this.members].sort((a, b) =>
      slotKey(a.layer, a.slot) - slotKey(b.layer, b.slot) || a.sequence - b.sequence);
    for (const member of ordered) this.staging.context.drawImage(this.capture(member, method), 0, 0);
    // Complete frame is published only after every member has been captured.
    this.output.context.clearRect(0, 0, this.output.canvas.width, this.output.canvas.height);
    this.output.context.drawImage(this.staging.canvas, 0, 0);
    this.showOnly();
  }

  resources() {
    return {
      logicalLayers: new Set(this.members.map(member => member.layer)).size,
      members: this.members.length,
      occupiedSlots: new Set(this.members.map(member => slotKey(member.layer, member.slot))).size,
      viewers: this.destroyed ? 0 : 2,
      attachedCanvases: this.host.querySelectorAll("canvas").length,
      detachedCanvases: this.destroyed ? 0 : 4,
      // 5 owned 2D surfaces + base/worker GL (excludes browser/GPU/temporary buffers).
      canvasBackingBytesRGBA: this.destroyed ? 0 : this.output.canvas.width * this.output.canvas.height * 4 * 7,
      renders: this.renders,
    };
  }

  destroy() {
    if (this.destroyed) return;
    const contexts = [this.base, this.worker].map(viewer => viewer.canvas.getContext("webgl2"));
    this.clear();
    this.service.destroy();
    this.worker.destroy();
    this.base.destroy();
    contexts.forEach(gl => gl?.getExtension("WEBGL_lose_context")?.loseContext());
    this.scratch.remove();
    this.output.canvas.remove();
    for (const surface of [this.output, this.staging, this.black, this.white, this.recovered]) {
      surface.canvas.width = surface.canvas.height = 0;
    }
    this.destroyed = true;
  }
}
