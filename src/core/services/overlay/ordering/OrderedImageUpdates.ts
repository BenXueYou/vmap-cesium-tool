import * as Cesium from "cesium";

export type OrderedImageInput = string | HTMLCanvasElement | HTMLImageElement;
export type OrderedImageErrorCode = "cancelled" | "superseded" | "detached" | "conflict" | "prepare" | "draw";

/** 仅事务绘制可复用；显式 invalidateImage 仍重新读取，允许调用方修改提交后的Canvas。 */
export const preparedImageAlpha = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();

export class OrderedImageUpdateError extends Error {
  constructor(readonly code: OrderedImageErrorCode, message: string) {
    super(message);
    this.name = "OrderedImageUpdateError";
  }
}

export interface OrderedImageCommit {
  /** 已完成屏幕 Canvas 绘制提交；不是浏览器合成或 GPU 完成通知。 */
  phase: "draw-submitted";
  image: HTMLCanvasElement;
}

interface Update {
  source: Cesium.BillboardGraphics;
  property: Cesium.Property | undefined;
  value: unknown;
  canvas?: HTMLCanvasElement;
  resolve: (result: OrderedImageCommit) => void;
  reject: (error: OrderedImageUpdateError) => void;
  cleanup: () => void;
}

/** 每个 Viewer 共享队列；不创建备份 Entity、不访问原生 atlas。 */
export class OrderedImageUpdates {
  private readonly updates = new Map<Cesium.Entity, Update>();

  constructor(private readonly requestRender: () => void) {}

  request(entity: Cesium.Entity, input: OrderedImageInput, time: Cesium.JulianDate, signal?: AbortSignal): Promise<OrderedImageCommit> {
    this.cancel(entity, "superseded");
    const source = entity.billboard;
    if (!source) return Promise.reject(new OrderedImageUpdateError("prepare", "实体没有 Billboard"));
    return new Promise((resolve, reject) => {
      const update: Update = {
        source,
        property: source.image,
        value: source.image?.getValue(time),
        resolve,
        reject,
        cleanup: () => undefined,
      };
      this.updates.set(entity, update);
      const abort = () => this.cancel(entity, "cancelled");
      signal?.addEventListener("abort", abort, { once: true });
      update.cleanup = () => signal?.removeEventListener("abort", abort);
      if (signal?.aborted) { abort(); return; }
      let image: HTMLCanvasElement | HTMLImageElement;
      let requestedUrl: string | undefined;
      const fail = (error: unknown) => {
        if (this.updates.get(entity) !== update) return;
        this.finish(entity, new OrderedImageUpdateError("prepare", `图片准备失败：${String(error)}`));
      };
      const prepare = () => {
        if (this.updates.get(entity) !== update) return;
        try {
          if (image instanceof HTMLImageElement && requestedUrl !== undefined && image.src !== requestedUrl) {
            throw new Error("等待加载期间输入Image的src已改变");
          }
          const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
          const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
          if (!width || !height || width > 8192 || height > 8192 || width * height > 16777216) {
            throw new Error("图片为空或超出快照尺寸限制");
          }
          // 请求时即复制 Canvas；后续原地修改不会改变已排队的内容。
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (!context) throw new Error("无法创建图片快照");
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(0, 0, width, height);
          preparedImageAlpha.set(canvas, pixels.data);
          update.canvas = canvas;
          this.requestRender();
        } catch (error) { fail(error); }
      };
      if (typeof input === "string") {
        image = new Image();
        image.crossOrigin = "anonymous";
      } else if (input instanceof HTMLCanvasElement || input instanceof HTMLImageElement) {
        image = input;
      } else { fail("不支持的图片类型"); return; }
      if (image instanceof HTMLImageElement && typeof input !== "string") requestedUrl = image.src;
      if (image instanceof HTMLImageElement && (typeof input === "string" || !image.complete)) {
        const loading = image;
        const load = () => {
          loading.removeEventListener("load", load);
          loading.removeEventListener("error", error);
          update.cleanup = removeAbort;
          prepare();
        };
        const error = () => fail("图片加载或解码失败");
        const removeAbort = update.cleanup;
        update.cleanup = () => {
          removeAbort();
          loading.removeEventListener("load", load);
          loading.removeEventListener("error", error);
        };
        loading.addEventListener("load", load);
        loading.addEventListener("error", error);
        if (typeof input === "string") {
          loading.src = input;
          requestedUrl = loading.src;
        }
      } else prepare();
    });
  }

  ready(time: Cesium.JulianDate): Map<Cesium.Entity, HTMLCanvasElement> {
    const ready = new Map<Cesium.Entity, HTMLCanvasElement>();
    this.updates.forEach((update, entity) => {
      if (entity.billboard !== update.source || update.source.image !== update.property
        || update.source.image?.getValue(time) !== update.value) {
        this.cancel(entity, "conflict");
      } else if (update.canvas) ready.set(entity, update.canvas);
    });
    return ready;
  }

  commit(entity: Cesium.Entity): void {
    const update = this.updates.get(entity);
    if (!update?.canvas) return;
    // 这是 replaceImage 的显式写入契约；不更改 show、parent 或集合。
    this.updates.delete(entity);
    update.cleanup();
    preparedImageAlpha.delete(update.canvas);
    update.source.image = new Cesium.ConstantProperty(update.canvas);
    update.resolve({ phase: "draw-submitted", image: update.canvas });
  }

  cancel(entity: Cesium.Entity, code: OrderedImageErrorCode = "cancelled"): void {
    this.finish(entity, new OrderedImageUpdateError(code, `图片替换结束：${code}`));
  }

  private finish(entity: Cesium.Entity, error: OrderedImageUpdateError): void {
    const update = this.updates.get(entity);
    if (!update) return;
    this.updates.delete(entity);
    update.cleanup();
    if (update.canvas) preparedImageAlpha.delete(update.canvas);
    update.reject(error);
  }
}
