import { OrderedIconPlane } from "../../src/core/services/overlay/ordering/OrderedIconPlane";
import { BaselineIconPlane } from "./baselineIconPlane";

export type TextureBackend = "baseline" | "current";

/** 仅替换开发页图片快照路径；场景、对象数量、绘制和拾取方法保持一致。 */
export function installTextureBenchmark(backend: TextureBackend): () => void {
  if (backend === "current") return () => undefined;
  const original = Object.getOwnPropertyDescriptor(OrderedIconPlane.prototype, "texture")!;
  const baseline = Object.getOwnPropertyDescriptor(BaselineIconPlane.prototype, "texture")!;
  Object.defineProperty(OrderedIconPlane.prototype, "texture", baseline);
  return () => { Object.defineProperty(OrderedIconPlane.prototype, "texture", original); };
}
