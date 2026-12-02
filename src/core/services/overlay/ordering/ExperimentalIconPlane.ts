import * as Cesium from "cesium";
import type { OrderedExperimentEntry } from "./ExperimentalOrderingScene";

interface ProjectedIcon {
  entry: OrderedExperimentEntry;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  mask: HTMLCanvasElement;
}

/** 仅验证屏幕图标子集；不声称覆盖全部 BillboardGraphics 特性。 */
export class ExperimentalIconPlane {
  readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d")!;
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly masks = new WeakMap<Cesium.Entity, HTMLCanvasElement>();
  private readonly lastImages = new WeakMap<Cesium.Entity, HTMLCanvasElement | HTMLImageElement>();
  private projected: ProjectedIcon[] = [];

  constructor(host: HTMLElement, zIndex: number) {
    Object.assign(this.canvas.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      zIndex: String(zIndex),
    });
    host.append(this.canvas);
  }

  draw(viewer: Cesium.Viewer, entries: OrderedExperimentEntry[]): void {
    const width = viewer.scene.canvas.clientWidth;
    const height = viewer.scene.canvas.clientHeight;
    const ratio = window.devicePixelRatio;
    if (this.canvas.width !== width * ratio || this.canvas.height !== height * ratio) {
      this.canvas.width = width * ratio;
      this.canvas.height = height * ratio;
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
    }
    const context = this.context;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    this.projected = [];
    const time = viewer.clock.currentTime;
    const activeUrls = new Set<string>();
    // 输入已按命中顺序排列，反向绘制使首项最终位于上方。
    [...entries].reverse().forEach((entry) => {
      const entity = entry.entity;
      const billboard = entity.billboard;
      if (!entity.isShowing || !entity.isAvailable(time) || !billboard) return;
      const world = entity.position?.getValue(time);
      if (!world) return;
      const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, world);
      if (!point) return;
      const rawImage: unknown = billboard.image?.getValue(time);
      let image: HTMLCanvasElement | HTMLImageElement | undefined;
      if (typeof rawImage === "string") {
        activeUrls.add(rawImage);
        image = this.images.get(rawImage);
        if (!image) {
          image = new Image();
          image.crossOrigin = "anonymous";
          image.src = rawImage;
          this.images.set(rawImage, image);
        }
        if (!image.complete || !image.naturalWidth) image = this.lastImages.get(entity);
      } else if (rawImage instanceof HTMLCanvasElement || rawImage instanceof HTMLImageElement) {
        image = rawImage;
      }
      if (!image?.width || !image.height) return;
      this.lastImages.set(entity, image);
      const scale = billboard.scale?.getValue(time) ?? 1;
      const iconWidth = (billboard.width?.getValue(time) ?? image.width) * scale;
      const iconHeight = (billboard.height?.getValue(time) ?? image.height) * scale;
      const offset = billboard.pixelOffset?.getValue(time) ?? Cesium.Cartesian2.ZERO;
      const horizontal = billboard.horizontalOrigin?.getValue(time) ?? Cesium.HorizontalOrigin.CENTER;
      const vertical = billboard.verticalOrigin?.getValue(time) ?? Cesium.VerticalOrigin.CENTER;
      const rotation = -(billboard.rotation?.getValue(time) ?? 0);
      const x = point.x + offset.x + horizontal * iconWidth / 2;
      const y = point.y + offset.y - (vertical === Cesium.VerticalOrigin.BASELINE ? 1 : vertical) * iconHeight / 2;
      // 显示与命中复用同一份缩放后的透明纹理，Canvas 原地修改也会生效。
      const mask = this.masks.get(entity) ?? document.createElement("canvas");
      this.masks.set(entity, mask);
      const maskWidth = Math.max(1, Math.ceil(iconWidth));
      const maskHeight = Math.max(1, Math.ceil(iconHeight));
      if (mask.width !== maskWidth || mask.height !== maskHeight) {
        mask.width = maskWidth;
        mask.height = maskHeight;
      }
      const maskContext = mask.getContext("2d", { willReadFrequently: true })!;
      maskContext.clearRect(0, 0, mask.width, mask.height);
      maskContext.drawImage(image, 0, 0, mask.width, mask.height);
      try {
        maskContext.getImageData(0, 0, 1, 1);
      } catch {
        // 不显示无法验证透明命中的跨域纹理。
        mask.width = mask.width;
        return;
      }
      context.save();
      context.translate(x, y);
      context.rotate(rotation);
      context.drawImage(mask, -iconWidth / 2, -iconHeight / 2, iconWidth, iconHeight);
      context.restore();
      this.projected.unshift({
        entry,
        x,
        y,
        width: iconWidth,
        height: iconHeight,
        rotation,
        mask,
      });
    });
    this.images.forEach((_image, url) => {
      if (!activeUrls.has(url)) this.images.delete(url);
    });
  }

  pick(position: Cesium.Cartesian2): OrderedExperimentEntry[] {
    return this.projected.filter((icon) => {
      const dx = position.x - icon.x;
      const dy = position.y - icon.y;
      const x = Math.cos(icon.rotation) * dx + Math.sin(icon.rotation) * dy + icon.width / 2;
      const y = -Math.sin(icon.rotation) * dx + Math.cos(icon.rotation) * dy + icon.height / 2;
      if (x < 0 || y < 0 || x >= icon.width || y >= icon.height) return false;
      try {
        return icon.mask.getContext("2d")!.getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3] > 0;
      } catch {
        // 跨域污染纹理不能提供一致命中，明确拒绝而非整矩形猜测。
        return false;
      }
    }).map((icon) =>
      icon.entry,
    );
  }

  clear(): void {
    this.projected = [];
    this.images.clear();
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  destroy(): void {
    this.canvas.remove();
    this.images.clear();
    this.projected = [];
  }
}
