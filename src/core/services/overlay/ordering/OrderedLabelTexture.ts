import * as Cesium from "cesium";

export interface LabelTexture {
  canvas: HTMLCanvasElement;
  alpha: Uint8ClampedArray;
  sourceWidth: number;
  sourceHeight: number;
  key: string;
}

/** 只缓存字形和背景；位置、显隐、距离、偏移和缩放继续逐帧读取源 Property。 */
export class OrderedLabelTexture {
  private textures = new WeakMap<Cesium.Entity, LabelTexture>();
  private fontRevision = 0;
  private readonly fonts = typeof document !== "undefined" ? document.fonts : undefined;
  private readonly onFontsLoaded = () => {
    this.fontRevision++;
    this.requestRender();
  };

  constructor(private readonly requestRender: () => void) {
    this.fonts?.addEventListener("loadingdone", this.onFontsLoaded);
  }

  get(entity: Cesium.Entity, time: Cesium.JulianDate, ratio: number): LabelTexture | undefined {
    const label = entity.label;
    const text = label?.text?.getValue(time) ?? "";
    if (!label || !text) return;
    const font = label.font?.getValue(time) ?? "30px sans-serif";
    const fill = (label.fillColor?.getValue(time) ?? Cesium.Color.WHITE).toCssColorString();
    const outline = (label.outlineColor?.getValue(time) ?? Cesium.Color.BLACK).toCssColorString();
    const outlineWidth = label.outlineWidth?.getValue(time) ?? 1;
    const style = label.style?.getValue(time) ?? Cesium.LabelStyle.FILL;
    const background = label.showBackground?.getValue(time) ?? false;
    const color = (label.backgroundColor?.getValue(time) ?? new Cesium.Color(0.165, 0.165, 0.165, 0.8)).toCssColorString();
    const padding = label.backgroundPadding?.getValue(time) ?? new Cesium.Cartesian2(7, 5);
    const horizontal = label.horizontalOrigin?.getValue(time) ?? Cesium.HorizontalOrigin.CENTER;
    const key = JSON.stringify([
      text, font, fill, outline, outlineWidth, style, background, color,
      padding.x, padding.y, horizontal, ratio, this.fontRevision,
    ]);
    const previous = this.textures.get(entity);
    if (previous?.key === key) return previous;
    const canvas = previous?.canvas ?? document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Label 无法创建二维绘制上下文");
    context.font = font;
    const lines = String(text).split("\n");
    const metrics = lines.map((line) =>
      context.measureText(line || " "),
    );
    const sample = context.measureText("国Mg");
    const ascent = Math.max(...metrics.map((metric) =>
      metric.actualBoundingBoxAscent,
    )) || sample.actualBoundingBoxAscent;
    const descent = Math.max(...metrics.map((metric) =>
      metric.actualBoundingBoxDescent,
    ));
    const fontSize = Number(/(\d+(?:\.\d+)?)px/.exec(context.font)?.[1]);
    const lineHeight = fontSize > 0 ? fontSize * 1.2 : ascent + descent;
    if (!Number.isFinite(lineHeight) || lineHeight <= 0) throw new Error("Label 字体无法测量");
    const stroke = style === Cesium.LabelStyle.FILL ? 0 : outlineWidth;
    const insetX = Math.max(stroke, background ? padding.x : 0) + 1;
    const insetY = Math.max(stroke, background ? padding.y : 0) + 1;
    // 墨迹外伸也纳入快照，避免斜体和描边被裁切。
    const textWidth = Math.max(...metrics.map((metric) =>
      Math.max(metric.width, metric.actualBoundingBoxLeft + metric.actualBoundingBoxRight),
    ));
    const width = Math.ceil(textWidth + insetX * 2);
    const height = Math.ceil(ascent + descent + lineHeight * (lines.length - 1) + insetY * 2);
    if (width * ratio > 8192 || height * ratio > 8192 || width * height * ratio * ratio > 16777216) {
      throw new Error("Label 快照超过尺寸限制");
    }
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (background) {
      context.fillStyle = color;
      context.fillRect(1, 1, width - 2, height - 2);
    }
    context.font = font;
    context.textBaseline = "alphabetic";
    context.textAlign = horizontal === Cesium.HorizontalOrigin.LEFT ? "left"
      : horizontal === Cesium.HorizontalOrigin.RIGHT ? "right" : "center";
    const x = horizontal === Cesium.HorizontalOrigin.LEFT ? insetX
      : horizontal === Cesium.HorizontalOrigin.RIGHT ? width - insetX : width / 2;
    context.fillStyle = fill;
    context.strokeStyle = outline;
    // Canvas 描边跨路径两侧，Cesium 的 outlineWidth 表示外扩宽度。
    context.lineWidth = outlineWidth * 2;
    context.lineJoin = "round";
    lines.forEach((line, index) => {
      const y = insetY + ascent + index * lineHeight;
      if (style !== Cesium.LabelStyle.FILL && outlineWidth > 0) context.strokeText(line, x, y);
      if (style !== Cesium.LabelStyle.OUTLINE) context.fillText(line, x, y);
    });
    const texture = {
      canvas,
      alpha: context.getImageData(0, 0, canvas.width, canvas.height).data,
      sourceWidth: width,
      sourceHeight: height,
      key,
    };
    this.textures.set(entity, texture);
    return texture;
  }

  release(entity: Cesium.Entity): void {
    this.textures.delete(entity);
  }

  destroy(): void {
    this.fonts?.removeEventListener("loadingdone", this.onFontsLoaded);
    this.textures = new WeakMap();
  }
}
