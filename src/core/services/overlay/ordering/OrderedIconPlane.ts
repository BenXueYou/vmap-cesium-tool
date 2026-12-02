import * as Cesium from "cesium";
import type { OrderedOverlay } from "./types";
import { OrderedLabelTexture, type LabelTexture } from "./OrderedLabelTexture";
import { preparedImageAlpha } from "./OrderedImageUpdates";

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
  texture: Texture | LabelTexture;
}

/** 图片变化时复制并回读一次；移动、旋转和拾取仅使用缓存。 */
export class OrderedIconPlane {
  private screen = document.createElement("canvas");
  get canvas(): HTMLCanvasElement { return this.screen; }
  private context = this.canvas.getContext("2d")!;
  private readonly images = new Map<string, HTMLImageElement>();
  private textures = new WeakMap<Cesium.Entity, Texture>();
  private readonly pending = new Map<HTMLImageElement, { load: () => void; error: () => void }>();
  private projected: Projection[] = [];
  private destroyed = false;
  private readonly labels: OrderedLabelTexture;
  private staging?: HTMLCanvasElement;

  constructor(
    host: HTMLElement,
    zIndex: number,
    private readonly requestRender: () => void,
    private readonly report: (message: string) => void,
  ) {
    this.labels = new OrderedLabelTexture(requestRender);
    Object.assign(this.canvas.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      zIndex: String(zIndex),
    });
    host.append(this.canvas);
  }

  private texture(entry: OrderedOverlay, raw: unknown, revision: number, color: Cesium.Color, transactional = false): Texture | undefined {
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
      // error事件可能早于登记，完成且无有效像素时也必须明确报告。
      if (image.complete && image.src && !image.naturalWidth) {
        this.report(`图片加载失败：${entry.entity.id}`);
        return previous;
      }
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
    const alpha = transactional && image instanceof HTMLCanvasElement && preparedImageAlpha.get(image);
    if (alpha && Cesium.Color.equals(color, Cesium.Color.WHITE)) {
      const texture: Texture = {
        image,
        revision,
        sourceWidth,
        sourceHeight,
        sourceUrl,
        colorKey,
        canvas: image as HTMLCanvasElement,
        alpha,
      };
      this.textures.set(entry.entity, texture);
      return texture;
    }
    // 同一Entity复用自己的快照，不跨对象共享；新图未解码时此前已返回旧快照。
    const canvas = (!transactional && previous?.canvas !== image && previous?.canvas) || document.createElement("canvas");
    if (canvas.width !== sourceWidth) canvas.width = sourceWidth;
    if (canvas.height !== sourceHeight) canvas.height = sourceHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0);
    try {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const data = pixels.data;
      // 默认白色为恒等乘色，保留原始快照，避免每次换图逐像素改写和回传。
      if (!Cesium.Color.equals(color, Cesium.Color.WHITE)) {
        for (let index = 0; index < data.length; index += 4) {
          data[index] *= color.red;
          data[index + 1] *= color.green;
          data[index + 2] *= color.blue;
          data[index + 3] *= color.alpha;
        }
        context.putImageData(pixels, 0, 0);
      }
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
      if (transactional) throw new Error(`图片无法读取透明像素：${entry.entity.id}`);
      this.report(`图片无法读取透明像素：${entry.entity.id}`);
      return undefined;
    }
  }

  draw(
    viewer: Cesium.Viewer,
    entries: OrderedOverlay[],
    revision: (entity: Cesium.Entity) => number,
    visible: (entity: Cesium.Entity, key: "billboard" | "label") => boolean = () => true,
    replacements = new Map<Cesium.Entity, HTMLCanvasElement>(),
    target = this.canvas,
  ): void {
    const context = target === this.canvas ? this.context : target.getContext("2d")!;
    const width = viewer.scene.canvas.clientWidth;
    const height = viewer.scene.canvas.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    if (target.width !== Math.round(width * ratio) || target.height !== Math.round(height * ratio)) {
      target.width = Math.round(width * ratio);
      target.height = Math.round(height * ratio);
      target.style.width = `${width}px`;
      target.style.height = `${height}px`;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    this.projected = [];
    const time = viewer.clock.currentTime;
    const activeUrls = new Set<string>();
    const activeImages = new Set<HTMLImageElement>();
    [...entries].reverse().forEach((entry) => {
      const entity = entry.entity;
      const billboard = entity.billboard;
      if (!entity.isShowing || !entity.isAvailable(time)) return;
      const world = entity.position?.getValue(time);
      const point = world && Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, world);
      if (!point) return;
      const paint = (
        texture: Texture | LabelTexture,
        graphics: Cesium.BillboardGraphics | Cesium.LabelGraphics,
        label: boolean,
      ) => {
        const scale = graphics.scale?.getValue(time) ?? 1;
        const iconWidth = (!label ? billboard!.width?.getValue(time) ?? texture.sourceWidth : texture.sourceWidth) * scale;
        const iconHeight = (!label ? billboard!.height?.getValue(time) ?? texture.sourceHeight : texture.sourceHeight) * scale;
        if (iconWidth <= 0 || iconHeight <= 0) return;
        const offset = graphics.pixelOffset?.getValue(time) ?? Cesium.Cartesian2.ZERO;
        const horizontal = graphics.horizontalOrigin?.getValue(time) ?? Cesium.HorizontalOrigin.CENTER;
        const vertical = graphics.verticalOrigin?.getValue(time)
          ?? (label ? Cesium.VerticalOrigin.BOTTOM : Cesium.VerticalOrigin.CENTER);
        const x = point.x + offset.x + horizontal * iconWidth / 2;
        const y = point.y + offset.y - vertical * iconHeight / 2;
        const rotation = label ? 0 : -(billboard!.rotation?.getValue(time) ?? 0);
        context.save();
        context.translate(x, y);
        context.rotate(rotation);
        context.drawImage(texture.canvas, -iconWidth / 2, -iconHeight / 2, iconWidth, iconHeight);
        context.restore();
        this.projected.unshift({
          entry,
          x,
          y,
          width: iconWidth,
          height: iconHeight,
          rotation,
          texture,
        });
      };
      if (billboard && visible(entity, "billboard")) {
        const raw = replacements.get(entity) ?? billboard.image?.getValue(time);
        if (typeof raw === "string") activeUrls.add(raw);
        if (raw instanceof HTMLImageElement) activeImages.add(raw);
        const texture = this.texture(entry, raw, revision(entity), billboard.color?.getValue(time) ?? Cesium.Color.WHITE, replacements.has(entity));
        if (texture) paint(texture, billboard, false);
      }
      const label = entity.label;
      if (label && visible(entity, "label")) {
        const condition = label.distanceDisplayCondition?.getValue(time);
        // Cesium 二维距离使用 UniformState.eyeHeight2D，即正交视锥宽度的一半。
        const frustum = viewer.camera.frustum as Cesium.OrthographicOffCenterFrustum;
        if (frustum.right === undefined || frustum.left === undefined) throw new Error("Label 需要二维正交视锥");
        const distance = (frustum.right - frustum.left) * 0.5;
        if (condition && (distance < condition.near || distance > condition.far)) return;
        const texture = this.labels.get(entity, time, ratio);
        if (texture) paint(texture, label, true);
      }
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

  /** 事务帧先完整画到离屏缓冲；失败时保留原屏幕和原命中快照。 */
  drawReplacement(
    viewer: Cesium.Viewer,
    entries: OrderedOverlay[],
    revision: (entity: Cesium.Entity) => number,
    visible: (entity: Cesium.Entity, key: "billboard" | "label") => boolean,
    replacements: Map<Cesium.Entity, HTMLCanvasElement>,
  ): Cesium.Entity[] {
    const previous = this.projected;
    const textures = new Map(entries.map(({ entity }) =>
      [entity, this.textures.get(entity)] as const,
    ));
    this.staging ??= document.createElement("canvas");
    try {
      this.staging.style.cssText = this.canvas.style.cssText;
      this.draw(viewer, entries, revision, visible, replacements, this.staging);
      const submitted = this.projected.filter((item) =>
        replacements.has(item.entry.entity) && "image" in item.texture
        && item.texture.image === replacements.get(item.entry.entity),
      ).map((item) =>
        item.entry.entity,
      );
      // DOM交换同时提交整帧；不先清空/缩放旧屏幕，绘制错误仍保留原图。
      const previousCanvas = this.screen;
      previousCanvas.replaceWith(this.staging);
      this.screen = this.staging;
      this.context = this.screen.getContext("2d")!;
      this.staging = previousCanvas;
      return submitted;
    } catch (error) {
      this.projected = previous;
      textures.forEach((texture, entity) => {
        if (texture) this.textures.set(entity, texture);
        else this.textures.delete(entity);
      });
      throw error;
    }
  }

  pick(position: Cesium.Cartesian2): OrderedOverlay[] {
    return this.projected.filter((icon) => {
      const dx = position.x - icon.x;
      const dy = position.y - icon.y;
      const x = (Math.cos(icon.rotation) * dx + Math.sin(icon.rotation) * dy) / icon.width + 0.5;
      const y = (-Math.sin(icon.rotation) * dx + Math.cos(icon.rotation) * dy) / icon.height + 0.5;
      if (x < 0 || y < 0 || x >= 1 || y >= 1) return false;
      const texture = icon.texture;
      const index = (Math.floor(y * texture.canvas.height) * texture.canvas.width
        + Math.floor(x * texture.canvas.width)) * 4 + 3;
      return texture.alpha[index] > 0;
    }).map(({ entry }) =>
      entry,
    );
  }

  clear(): void {
    this.projected = [];
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** 外部Entity解绑后仍可能存活，不让它继续持有本平面的离屏快照。 */
  release(entity: Cesium.Entity): void {
    this.textures.delete(entity);
    this.labels.release(entity);
    this.projected = this.projected.filter((projection) =>
      projection.entry.entity !== entity,
    );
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
    this.labels.destroy();
    if (this.staging) {
      this.staging.width = 0;
      this.staging.height = 0;
    }
    this.staging = undefined;
    this.clear();
    this.canvas.remove();
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
