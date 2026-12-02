/** 第三阶段优化前源码快照，仅用于开发入口的图片路径同环境对照。 */
import * as Cesium from "cesium";
import type { OrderedOverlay } from "../../src/core/services/overlay/ordering/types";

interface Texture {
  image: CanvasImageSource;
  revision: number;
  sourceWidth: number;
  sourceHeight: number;
  sourceUrl?: string;
  colorKey: string;
  canvas: HTMLCanvasElement;
  alpha: Uint8ClampedArray;
}

interface Projection {
  entry: OrderedOverlay;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  texture: Texture;
}

/** 图片变化时复制并回读一次；移动、旋转和拾取仅使用缓存。 */
export class BaselineIconPlane {
  readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d")!;
  private readonly images = new Map<string, HTMLImageElement>();
  private textures = new WeakMap<Cesium.Entity, Texture>();
  private readonly pending = new Map<HTMLImageElement, { load: () => void; error: () => void }>();
  private projected: Projection[] = [];
  private destroyed = false;

  constructor(
    host: HTMLElement,
    zIndex: number,
    private readonly requestRender: () => void,
    private readonly report: (message: string) => void,
  ) {
    Object.assign(this.canvas.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      zIndex: String(zIndex),
    });
    host.append(this.canvas);
  }

  private texture(entry: OrderedOverlay, raw: unknown, revision: number, color: Cesium.Color): Texture | undefined {
    let image: HTMLCanvasElement | HTMLImageElement | undefined;
    if (typeof raw === "string") {
      image = this.images.get(raw);
      if (!image) {
        image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => { if (!this.destroyed) this.requestRender(); };
        image.onerror = () => { if (!this.destroyed) this.report(`图片加载失败：${entry.entity.id}`); };
        this.images.set(raw, image);
        image.src = raw;
      }
    } else if (raw instanceof HTMLCanvasElement || raw instanceof HTMLImageElement) {
      image = raw;
    }
    const previous = this.textures.get(entry.entity);
    if (image instanceof HTMLImageElement && (!image.complete || !image.naturalWidth)) {
      if (!this.pending.has(image)) {
        const pendingImage = image;
        const cleanup = () => {
          const callbacks = this.pending.get(pendingImage);
          if (!callbacks) return;
          pendingImage.removeEventListener("load", callbacks.load);
          pendingImage.removeEventListener("error", callbacks.error);
          this.pending.delete(pendingImage);
        };
        const load = () => { cleanup(); if (!this.destroyed) this.requestRender(); };
        const error = () => { cleanup(); if (!this.destroyed) this.report(`图片加载失败：${entry.entity.id}`); };
        this.pending.set(image, { load, error });
        image.addEventListener("load", load);
        image.addEventListener("error", error);
      }
      return previous;
    }
    if (!image?.width || !image.height) return previous;
    const sourceUrl = image instanceof HTMLImageElement ? image.currentSrc || image.src : undefined;
    const sourceWidth = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    const sourceHeight = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
    const colorKey = `${color.red},${color.green},${color.blue},${color.alpha}`;
    if (previous?.image === image && previous.revision === revision
      && previous.sourceWidth === sourceWidth && previous.sourceHeight === sourceHeight
      && previous.sourceUrl === sourceUrl && previous.colorKey === colorKey) return previous;
    const canvas = document.createElement("canvas");
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    try {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const data = pixels.data;
      for (let index = 0; index < data.length; index += 4) {
        data[index] *= color.red;
        data[index + 1] *= color.green;
        data[index + 2] *= color.blue;
        data[index + 3] *= color.alpha;
      }
      context.putImageData(pixels, 0, 0);
      const texture = {
        image,
        revision,
        sourceWidth,
        sourceHeight,
        sourceUrl,
        colorKey,
        canvas,
        alpha: data,
      };
      this.textures.set(entry.entity, texture);
      return texture;
    } catch {
      this.report(`图片无法读取透明像素：${entry.entity.id}`);
      return undefined;
    }
  }

  draw(viewer: Cesium.Viewer, entries: OrderedOverlay[], revision: (entity: Cesium.Entity) => number): void {
    const width = viewer.scene.canvas.clientWidth;
    const height = viewer.scene.canvas.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    if (this.canvas.width !== Math.round(width * ratio) || this.canvas.height !== Math.round(height * ratio)) {
      this.canvas.width = Math.round(width * ratio);
      this.canvas.height = Math.round(height * ratio);
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
    }
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.context.clearRect(0, 0, width, height);
    this.projected = [];
    const time = viewer.clock.currentTime;
    const activeUrls = new Set<string>();
    const activeImages = new Set<HTMLImageElement>();
    [...entries].reverse().forEach((entry) => {
      const entity = entry.entity;
      const billboard = entity.billboard;
      if (!entity.isShowing || !entity.isAvailable(time) || !billboard) return;
      const world = entity.position?.getValue(time);
      const point = world && Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, world);
      if (!point) return;
      const raw = billboard.image?.getValue(time);
      if (typeof raw === "string") activeUrls.add(raw);
      if (raw instanceof HTMLImageElement) activeImages.add(raw);
      const texture = this.texture(entry, raw, revision(entity), billboard.color?.getValue(time) ?? Cesium.Color.WHITE);
      if (!texture) return;
      const scale = billboard.scale?.getValue(time) ?? 1;
      const iconWidth = (billboard.width?.getValue(time) ?? texture.sourceWidth) * scale;
      const iconHeight = (billboard.height?.getValue(time) ?? texture.sourceHeight) * scale;
      if (iconWidth <= 0 || iconHeight <= 0) return;
      const offset = billboard.pixelOffset?.getValue(time) ?? Cesium.Cartesian2.ZERO;
      const horizontal = billboard.horizontalOrigin?.getValue(time) ?? Cesium.HorizontalOrigin.CENTER;
      const vertical = billboard.verticalOrigin?.getValue(time) ?? Cesium.VerticalOrigin.CENTER;
      const x = point.x + offset.x + horizontal * iconWidth / 2;
      const y = point.y + offset.y - vertical * iconHeight / 2;
      const rotation = -(billboard.rotation?.getValue(time) ?? 0);
      this.context.save();
      this.context.translate(x, y);
      this.context.rotate(rotation);
      this.context.drawImage(texture.canvas, -iconWidth / 2, -iconHeight / 2, iconWidth, iconHeight);
      this.context.restore();
      this.projected.unshift({
        entry,
        x,
        y,
        width: iconWidth,
        height: iconHeight,
        rotation,
        texture,
      });
    });
    this.images.forEach((image, url) => {
      if (activeUrls.has(url)) {
        activeImages.add(image);
        return;
      }
      image.onload = null;
      image.onerror = null;
      this.images.delete(url);
    });
    this.pending.forEach(({ load, error }, image) => {
      if (activeImages.has(image)) return;
      image.removeEventListener("load", load);
      image.removeEventListener("error", error);
      this.pending.delete(image);
    });
  }

  pick(position: Cesium.Cartesian2): OrderedOverlay[] {
    return this.projected.filter((icon) => {
      const dx = position.x - icon.x;
      const dy = position.y - icon.y;
      const x = (Math.cos(icon.rotation) * dx + Math.sin(icon.rotation) * dy) / icon.width + 0.5;
      const y = (-Math.sin(icon.rotation) * dx + Math.cos(icon.rotation) * dy) / icon.height + 0.5;
      if (x < 0 || y < 0 || x >= 1 || y >= 1) return false;
      const texture = icon.texture;
      const index = (Math.floor(y * texture.sourceHeight) * texture.sourceWidth
        + Math.floor(x * texture.sourceWidth)) * 4 + 3;
      return texture.alpha[index] > 0;
    }).map(({ entry }) =>
      entry,
    );
  }

  clear(): void {
    this.projected = [];
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  destroy(): void {
    this.destroyed = true;
    this.images.forEach((image) => { image.onload = null; image.onerror = null; });
    this.pending.forEach(({ load, error }, image) => {
      image.removeEventListener("load", load);
      image.removeEventListener("error", error);
    });
    this.pending.clear();
    this.images.clear();
    this.textures = new WeakMap();
    this.clear();
    this.canvas.remove();
  }
}
