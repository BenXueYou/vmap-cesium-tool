import type { OverlayOrder } from "./types";

/** Numeric validation shared by creation and transactional root updates. */
export function validateLayerOrder(order: Partial<OverlayOrder>): void {
  if (order.layerOrder !== undefined && (!Number.isSafeInteger(order.layerOrder)
    || !Number.isSafeInteger(order.layerOrder * 10)
    || !Number.isSafeInteger(order.layerOrder * 10 + 9))) {
    throw new RangeError("layerOrder 必须为安全整数，且十倍展开及加9后仍为安全整数");
  }
  if (order.pickPriority !== undefined && !Number.isFinite(order.pickPriority)) {
    throw new RangeError("pickPriority 必须为有限数");
  }
  if (order.orderIndex !== undefined && !Number.isFinite(order.orderIndex)) {
    throw new RangeError("orderIndex 必须为有限数");
  }
}

/** Only internal slots are clamped; caller layers are never rounded or clamped. */
export function layerSlot(layer: number, index: number): number {
  validateLayerOrder({ layerOrder: layer });
  if (!Number.isInteger(index) || index < 0) throw new RangeError("内部槽位必须为非负整数");
  return layer * 10 + Math.min(index, 9);
}
