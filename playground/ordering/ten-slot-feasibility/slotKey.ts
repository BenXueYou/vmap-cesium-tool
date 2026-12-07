/** Experimental only: production validation/integration belongs to ticket 03. */
export function slotKey(layer: number, slot: number): number {
  if (!Number.isSafeInteger(layer) || !Number.isSafeInteger(layer * 10)
    || !Number.isSafeInteger(layer * 10 + 9)) throw new Error("Invalid logical layer");
  if (!Number.isSafeInteger(slot) || slot < 0) throw new Error("Invalid internal slot");
  return layer * 10 + Math.min(9, slot);
}
