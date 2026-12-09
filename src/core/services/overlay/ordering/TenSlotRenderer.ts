import * as Cesium from "cesium";
import type { OrderedOverlay } from "./types";
import { layerSlot } from "./LayerOrder";
import { ellipseProperties, polygonProperties, polylineProperties, rectangleProperties } from "./LayerGraphics";
import { createOrderedPolygonParts } from "./OrderedPolygonPrimitives";
import { createOrderedCircleParts } from "./OrderedCirclePrimitives";
import { retainGeographicOverlayHost } from "./GeographicOverlayHost";
import { destroyAuxiliaryViewer } from "./auxiliaryViewer";

export interface LayerRaster {
  entry: OrderedOverlay;
  slot: number;
  image: HTMLCanvasElement;
  x: number;
  y: number;
  alpha: Uint8ClampedArray;
  reason?: "empty-label";
  backend?: "entity" | "primitive";
}

function surface() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("无法创建二维合成表面");
  return { canvas, context };
}

function emptyRaster(entry: OrderedOverlay, slot: number, backend?: LayerRaster["backend"]): LayerRaster {
  const image = document.createElement("canvas");
  image.width = image.height = 0;
  return { entry: { ...entry }, slot, image, x: 0, y: 0, alpha: new Uint8ClampedArray(), backend };
}

/** A single reusable auxiliary Viewer for all logical layers and members. */
export class TenSlotRenderer {
  readonly output = surface();
  private readonly staging = surface();
  private readonly black = surface();
  private readonly white = surface();
  private readonly recovered = surface();
  private readonly host = document.createElement("div");
  private readonly worker: Cesium.Viewer;
  private readonly geographicHost: ReturnType<typeof retainGeographicOverlayHost>;
  private published: readonly LayerRaster[] = [];
  private destroyed = false;
  captures = 0;

  constructor(private readonly base: Cesium.Viewer) {
    Object.assign(this.host.style, { position: "absolute", inset: "0", visibility: "hidden", pointerEvents: "none" });
    base.container.append(this.host);
    try {
      this.worker = new Cesium.Viewer(this.host, {
        baseLayer: false, skyBox: false, skyAtmosphere: false,
        baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
        navigationHelpButton: false, fullscreenButton: false, animation: false, timeline: false,
        infoBox: false, selectionIndicator: false, useDefaultRenderLoop: false,
        sceneMode: Cesium.SceneMode.SCENE2D, mapProjection: base.scene.mapProjection,
        orderIndependentTranslucency: false,
        contextOptions: { webgl: { alpha: false, preserveDrawingBuffer: true, antialias: false } },
      });
    } catch (error) {
      this.host.remove();
      throw error;
    }
    this.worker.clock.shouldAnimate = false;
    this.worker.clock.multiplier = 0;
    const scene = this.worker.scene;
    scene.globe.showGroundAtmosphere = false;
    scene.fog.enabled = false;
    scene.postProcessStages.fxaa.enabled = false;
    scene.highDynamicRange = false;
    scene.rethrowRenderErrors = true;
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
    scene.screenSpaceCameraController.enableInputs = false;
    Object.assign(this.output.canvas.style, {
      position: "absolute", inset: "0", width: "100%", height: "100%",
      pointerEvents: "none", zIndex: "100",
    });
    this.geographicHost = retainGeographicOverlayHost(base.container as HTMLElement);
    this.geographicHost.element.append(this.output.canvas);
  }

  private sync(time: Cesium.JulianDate): void {
    this.worker.resize();
    Cesium.Cartesian3.clone(this.base.camera.position, this.worker.camera.position);
    Cesium.Cartesian3.clone(this.base.camera.direction, this.worker.camera.direction);
    Cesium.Cartesian3.clone(this.base.camera.up, this.worker.camera.up);
    Cesium.Cartesian3.clone(this.base.camera.right, this.worker.camera.right);
    this.worker.camera.frustum = this.base.camera.frustum.clone();
    this.worker.clock.currentTime = Cesium.JulianDate.clone(time);
    for (const value of [this.staging, this.black, this.white, this.recovered]) {
      if (value.canvas.width !== this.worker.canvas.width) value.canvas.width = this.worker.canvas.width;
      if (value.canvas.height !== this.worker.canvas.height) value.canvas.height = this.worker.canvas.height;
    }
  }

  /** Snapshots go only to auxiliary entities; source references and ownership stay intact. */
  private mirrors(entry: OrderedOverlay, time: Cesium.JulianDate, replacement?: HTMLCanvasElement, members: readonly Cesium.Entity[] = [entry.entity]) {
    const source = entry.entity;
    const make = (source = entry.entity) => new Cesium.Entity({
      position: source.position?.isConstant === false ? source.position.getValue(time) : source.position,
      orientation: source.orientation, availability: source.availability,
      show: source.isShowing && entry.root.isShowing,
    });
    const line = (source: Cesium.Entity, slot: number) => {
      const mirror = make(source);
      mirror.polyline = source.polyline!.clone();
      // Freeze dynamic geometry at the same time as material and hit capture.
      polylineProperties.forEach(key => {
        if (key === "material" || key === "depthFailMaterial") return;
        const property = mirror.polyline![key];
        if (property?.isConstant === false) Object.assign(mirror.polyline!, { [key]: new Cesium.ConstantProperty(property.getValue(time)) });
      });
      return { mirror, slot, scale: undefined };
    };
    const ellipse = (source: Cesium.Entity, slot: number, split: boolean) => {
      const mirror = make(source);
      mirror.ellipse = source.ellipse!.clone();
      ellipseProperties.forEach(key => {
        if (key === "material") return;
        const property = mirror.ellipse![key];
        if (property?.isConstant === false) Object.assign(mirror.ellipse!, { [key]: new Cesium.ConstantProperty(property.getValue(time)) });
      });
      if (split) {
        if (slot === 0) mirror.ellipse.outline = new Cesium.ConstantProperty(false);
        else mirror.ellipse.fill = new Cesium.ConstantProperty(false);
      }
      return { mirror, slot, scale: undefined };
    };
    const type = (source as import("../../../entities/BaseOverlay").OverlayEntity)._overlayType;
    const polygon = () => {
      const mirror = make();
      mirror.polygon = source.polygon!.clone();
      polygonProperties.forEach(key => {
        if (key === "material") return;
        const property = mirror.polygon![key];
        if (property?.isConstant === false) Object.assign(mirror.polygon!, { [key]: new Cesium.ConstantProperty(property.getValue(time)) });
      });
      return { mirror, graphics: mirror.polygon };
    };
    const rectangle = (member: Cesium.Entity, slot: number, split: boolean) => {
      const mirror = make(member);
      mirror.rectangle = member.rectangle!.clone();
      rectangleProperties.forEach(key => {
        if (key === "material") return;
        const property = mirror.rectangle![key];
        if (property?.isConstant === false) Object.assign(mirror.rectangle!, { [key]: new Cesium.ConstantProperty(property.getValue(time)) });
      });
      if (split) {
        if (slot === 0) mirror.rectangle.outline = new Cesium.ConstantProperty(false);
        else mirror.rectangle.fill = new Cesium.ConstantProperty(false);
      }
      return { mirror, slot, scale: undefined };
    };
    if (type === "ring") {
      // Both strokes are borders. The center stroke shares the glow's path and covers it.
      return members.map(member => line(member, member === source ? 1 : 2));
    }
    if (type === "rectangle" && source.polygon) {
      return [{ mirror: polygon().mirror, slot: 1, scale: undefined },
        ...members.filter(member => member !== source).map(member => rectangle(member, 0, false))];
    }
    if (type === "circle") {
      if (source.ellipse) return [ellipse(source, 0, true), ellipse(source, 1, true)];
      return [{ mirror: polygon().mirror, slot: 1, scale: undefined }, ...members.filter(member => member !== source).map(member => ellipse(member, 0, false))];
    }
    if (source.polygon) {
      const parts = [0, 1].map(slot => {
        const { mirror, graphics } = polygon();
        if (slot === 0) graphics.outline = new Cesium.ConstantProperty(false);
        else graphics.fill = new Cesium.ConstantProperty(false);
        return { mirror, slot, scale: undefined };
      });
      members.filter(member => member !== source).forEach(member => parts.push(line(member, 1)));
      return parts;
    }
    if (source.billboard) {
      const mirror = make();
      mirror.billboard = source.billboard.clone();
      if (replacement) mirror.billboard.image = new Cesium.ConstantProperty(replacement);
      return [{ mirror, slot: 0, scale: mirror.billboard.scale }];
    }
    if (source.point) {
      const mirror = make();
      mirror.point = source.point.clone();
      return [{ mirror, slot: 0, scale: undefined }];
    }
    if (source.label) {
      const mirror = make();
      mirror.label = source.label.clone();
      return [{ mirror, slot: 0, scale: undefined }];
    }
    if (source.polyline) {
      return [line(source, 0)];
    }
    if (!source.rectangle) throw new Error("覆盖物类型尚未接入统一分层");
    return [rectangle(source, 0, true), rectangle(source, 1, true)];
  }

  private render(time: Cesium.JulianDate): void {
    this.worker.clock.currentTime = Cesium.JulianDate.clone(time);
    this.worker.render();
  }

  private async snapshotImage(input: unknown, cancelled: () => boolean): Promise<HTMLCanvasElement> {
    let image: HTMLCanvasElement | HTMLImageElement;
    if (typeof input === "string") {
      image = new Image();
      image.crossOrigin = "anonymous";
      image.src = input;
    } else if (input instanceof HTMLCanvasElement || input instanceof HTMLImageElement) image = input;
    else throw new Error("unsupported-image");
    const start = performance.now();
    while (image instanceof HTMLImageElement && !image.complete) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (cancelled() || this.destroyed) throw new Error("分层准备已失效");
      if (performance.now() - start > 15000) throw new Error("image-timeout");
    }
    const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
    if (!width || !height || width > 8192 || height > 8192 || width * height > 16777216) throw new Error("image-size");
    const snapshot = document.createElement("canvas");
    snapshot.width = width; snapshot.height = height;
    const context = snapshot.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    context.getImageData(0, 0, width, height); // Fail tainted/undecodable images before commit.
    return snapshot;
  }

  private async prepareLabel(label: Cesium.LabelGraphics, time: Cesium.JulianDate, cancelled: () => boolean): Promise<boolean> {
    const content = label.text?.getValue(time) ?? "";
    const { filterUnsupportedCharacters } = Cesium.Label as typeof Cesium.Label & {
      filterUnsupportedCharacters?: (text: string) => string;
    };
    const renderable = filterUnsupportedCharacters?.(content) ?? content;
    const hasBackground = label.showBackground?.getValue(time) && renderable.replaceAll("\n", "").length;
    if (!renderable.trim() && !hasBackground) return false;
    const font = label.font?.getValue(time) ?? "30px sans-serif";
    // Match Cesium's body-based CSS resolution for variables, inherited sizes and line height.
    const sample = document.createElement("div");
    sample.style.position = "absolute";
    sample.style.opacity = "0";
    sample.style.font = font;
    document.body.append(sample);
    let fontRequest: string;
    try {
      const style = getComputedStyle(sample);
      // Cesium uses family, style and weight to generate glyphs. It does not use
      // the CSS shorthand's variant or stretch when it builds its glyph atlas.
      if (style.fontVariantCaps !== "normal") throw new Error("label-font-unsupported-variant");
      if (style.fontStretch !== "normal" && style.fontStretch !== "100%") throw new Error("label-font-unsupported-stretch");
      fontRequest = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    } finally { sample.remove(); }
    let loaded = false;
    let failure: unknown;
    // Freeze text/font at the same logical time used by the renderer and the hit raster.
    label.text = new Cesium.ConstantProperty(content);
    label.font = new Cesium.ConstantProperty(font);
    void document.fonts.load(fontRequest, renderable).then(
      () => { loaded = true; },
      error => { failure = error; loaded = true; },
    );
    const start = performance.now();
    while (!loaded) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (cancelled() || this.destroyed) throw new Error("分层准备已失效");
      if (performance.now() - start > 15000) throw new Error("label-font-timeout");
    }
    if (failure) throw new Error("label-font-load-failed", { cause: failure });
    return true;
  }

  async capture(entry: OrderedOverlay, time: Cesium.JulianDate, cancelled: () => boolean, replacement?: HTMLCanvasElement,
    sources?: readonly Cesium.Entity[], backend?: "entity" | "primitive"): Promise<LayerRaster[]> {
    this.sync(time);
    const type = (entry.root as import("../../../entities/BaseOverlay").OverlayEntity)._overlayType;
    if (backend === "primitive") return this.captureGroundPrimitives(entry, time, cancelled, sources?.[1], type === "circle");
    const image = entry.entity.billboard
      ? await this.snapshotImage(replacement ?? entry.entity.billboard.image?.getValue(time), cancelled) : undefined;
    const members = this.mirrors(entry, time, image, sources);
    const visible = new Map(members.map(member => [member, member.mirror.show
      && (type !== "circle" || (entry.root.isAvailable(time) && member.mirror.isAvailable(time)))]));
    const choose = (selected: typeof members[number]) => members.forEach(member => {
      if (member.mirror.billboard) {
        member.mirror.billboard.scale = member === selected ? member.scale : new Cesium.ConstantProperty(0);
      } else member.mirror.show = member === selected && visible.get(member)!;
    });
    const rasters: LayerRaster[] = [];
    try {
      for (const member of members) {
        if (member.mirror.label && !(await this.prepareLabel(member.mirror.label, time, cancelled))) {
          const empty = document.createElement("canvas");
          empty.width = empty.height = 0;
          return [{ entry: { ...entry }, slot: member.slot, image: empty, x: 0, y: 0,
            alpha: new Uint8ClampedArray(), reason: "empty-label" }];
        }
      }
      if (this.destroyed || cancelled()) throw new Error("分层准备已失效");
      members.forEach(({ mirror }) => this.worker.entities.add(mirror));
      for (const member of members) {
        choose(member);
        if (backend === "entity") {
          const { polygon, polyline, ellipse, show } = member.mirror;
          const outline = member.slot === 1 && (type === "circle" ? ellipse : polygon);
          const material = polygon?.material ?? polyline?.material ?? ellipse?.material;
          const alpha = outline ? outline.outlineColor?.getValue(time)?.alpha
            : material instanceof Cesium.ColorMaterialProperty ? material.color?.getValue(time)?.alpha : undefined;
          if (!show || alpha === 0 || (outline && outline.outline?.getValue(time) === false)
            || ellipse?.semiMajorAxis?.getValue(time) === 0) {
            rasters.push(emptyRaster(entry, member.slot, backend));
            continue;
          }
        }
        const start = performance.now();
        let readyFrames = 0;
        while (readyFrames < 4) {
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          if (this.destroyed || cancelled()) throw new Error("分层准备已失效");
          this.render(time);
          const cluster = this.worker.dataSourceDisplay.defaultDataSource.clustering as unknown as { ready: boolean };
          readyFrames = this.worker.dataSourceDisplay.update(time)
            && (!(member.mirror.billboard || member.mirror.label) || cluster.ready)
            ? readyFrames + 1 : 0;
          if (performance.now() - start > 15000) throw new Error("辅助场景资源准备超时");
        }
        rasters.push({ ...this.captureMember(entry, member.slot, time), backend });
      }
      return rasters;
    } catch (error) {
      rasters.forEach(raster => { raster.image.width = raster.image.height = 0; });
      throw error;
    } finally {
      members.forEach(({ mirror }) => {
        if (!this.destroyed) this.worker.entities.remove(mirror);
        if (type !== "rectangle" && type !== "ring" && type !== "polygon" && type !== "circle") return;
        if (mirror.polyline) polylineProperties.forEach(key => Object.assign(mirror.polyline!, { [key]: undefined }));
        // Cloned Graphics subscribe to source Properties even after the mirror
        // leaves the auxiliary collection. Release those subscriptions here.
        if (mirror.rectangle) rectangleProperties.forEach(key => Object.assign(mirror.rectangle!, { [key]: undefined }));
        if (mirror.polygon) polygonProperties.forEach(key => Object.assign(mirror.polygon!, { [key]: undefined }));
        if (mirror.ellipse) ellipseProperties.forEach(key => Object.assign(mirror.ellipse!, { [key]: undefined }));
        mirror.position = undefined;
        mirror.orientation = undefined;
        mirror.availability = undefined;
      });
      // The Cesium atlas can still have this image queued after a cancelled
      // capture. Let the atlas release the canvas after the upload.
    }
  }

  private async captureGroundPrimitives(entry: OrderedOverlay, time: Cesium.JulianDate, cancelled: () => boolean,
    member: Cesium.Entity | undefined, circle: boolean): Promise<LayerRaster[]> {
    // The worker's ground data is shared with Cesium's Entity ground geometry path.
    await Promise.all([Cesium.GroundPrimitive.initializeTerrainHeights(), Cesium.GroundPolylinePrimitive.initializeTerrainHeights()]);
    if (this.destroyed || cancelled()) throw new Error("分层准备已失效");
    const scene = this.worker.scene;
    const parts = circle ? createOrderedCircleParts(entry.root, member, time) : createOrderedPolygonParts(entry.root, member, time);
    const rasters: LayerRaster[] = [];
    try {
      for (const { primitive, slot } of parts) {
        if (!primitive) {
          rasters.push(emptyRaster(entry, slot, "primitive"));
          continue;
        }
        try {
          scene.groundPrimitives.add(primitive);
          // The primitive can be ready before the auxiliary globe supplies terrain depth.
          const started = performance.now();
          let readyFrames = 0;
          while (readyFrames < 4) {
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
            if (this.destroyed || cancelled()) throw new Error("分层准备已失效");
            this.render(time);
            readyFrames = primitive.ready && scene.globe.tilesLoaded ? readyFrames + 1 : 0;
            if (performance.now() - started > 15000) throw new Error("ground-primitive-not-ready");
          }
          rasters.push({ ...this.captureMember(entry, slot, time), backend: "primitive" });
        } finally {
          if (!this.destroyed) scene.groundPrimitives.remove(primitive);
          if (!primitive.isDestroyed()) primitive.destroy();
        }
      }
      return rasters;
    } catch (error) {
      rasters.forEach(raster => { raster.image.width = raster.image.height = 0; });
      throw error;
    } finally {
      if (Array.isArray(parts)) parts.forEach(({ primitive }) => { if (primitive && !primitive.isDestroyed()) primitive.destroy(); });
    }
  }

  private captureMember(entry: OrderedOverlay, slot: number, time: Cesium.JulianDate): LayerRaster {
    const scene = this.worker.scene;
    scene.globe.translucency.enabled = false;
    for (const [target, background] of [[this.black, Cesium.Color.BLACK], [this.white, Cesium.Color.WHITE]] as const) {
      scene.backgroundColor = background;
      scene.globe.baseColor = background;
      this.render(time);
      target.context.drawImage(this.worker.canvas, 0, 0);
    }
    this.captures++;
    const { width, height } = this.black.canvas;
    const b = this.black.context.getImageData(0, 0, width, height);
    const w = this.white.context.getImageData(0, 0, width, height).data;
    const pixels = this.recovered.context.createImageData(width, height);
    let left = width, top = height, right = -1, bottom = -1;
    for (let i = 0; i < b.data.length; i += 4) {
      const alpha = Math.max(0, Math.min(255, 255 - (
        w[i] - b.data[i] + w[i + 1] - b.data[i + 1] + w[i + 2] - b.data[i + 2]
      ) / 3));
      pixels.data[i + 3] = alpha;
      for (let c = 0; c < 3; c++) pixels.data[i + c] = alpha ? Math.min(255, b.data[i + c] * 255 / alpha) : 0;
      if (pixels.data[i + 3]) {
        const x = (i / 4) % width, y = Math.floor(i / 4 / width);
        left = Math.min(left, x); top = Math.min(top, y);
        right = Math.max(right, x); bottom = Math.max(bottom, y);
      }
    }
    this.recovered.context.putImageData(pixels, 0, 0);
    const image = document.createElement("canvas");
    image.width = Math.max(0, right - left + 1); image.height = Math.max(0, bottom - top + 1);
    let alpha = new Uint8ClampedArray();
    if (image.width && image.height) {
      const target = image.getContext("2d")!;
      target.drawImage(this.recovered.canvas, left, top, image.width, image.height, 0, 0, image.width, image.height);
      alpha = target.getImageData(0, 0, image.width, image.height).data;
    }
    return { entry: { ...entry }, slot, image, x: left, y: top, alpha };
  }

  publish(rasters: readonly LayerRaster[]): void {
    if (rasters.length === this.published.length && rasters.every((raster, index) => raster === this.published[index])) return;
    const target = this.staging;
    const { width, height } = this.worker.canvas;
    if (target.canvas.width !== width) target.canvas.width = width;
    if (target.canvas.height !== height) target.canvas.height = height;
    target.context.clearRect(0, 0, target.canvas.width, target.canvas.height);
    [...rasters].sort((a, b) =>
      layerSlot(a.entry.layerOrder, a.slot) - layerSlot(b.entry.layerOrder, b.slot)
      || a.entry.orderIndex - b.entry.orderIndex,
    ).forEach(raster => {
      if (raster.image.width && raster.image.height) target.context.drawImage(raster.image, raster.x, raster.y);
    });
    // Commit only after all drawing succeeds. A failed resize/draw leaves the
    // complete previous screen canvas attached and its hit snapshots untouched.
    target.canvas.style.cssText = this.output.canvas.style.cssText;
    const previous = { ...this.output };
    this.output.canvas.replaceWith(target.canvas);
    this.output.canvas = target.canvas;
    this.output.context = target.context;
    target.canvas = previous.canvas;
    target.context = previous.context;
    this.published = rasters;
  }

  hide(): void { this.output.canvas.style.display = "none"; }
  show(): void { this.output.canvas.style.display = ""; }
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.published = [];
    try { destroyAuxiliaryViewer(this.worker); }
    finally {
      this.host.remove(); this.output.canvas.remove();
      this.geographicHost.release();
      for (const value of [this.output, this.staging, this.black, this.white, this.recovered]) {
        value.canvas.width = value.canvas.height = 0;
      }
    }
  }
}
