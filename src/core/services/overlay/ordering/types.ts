import type * as Cesium from "cesium";

export interface OverlayOrder {
  layerOrder: number;
  pickPriority: number;
  orderIndex: number;
}

export interface OrderedEntityOptions extends Partial<OverlayOrder> {
  /** 复合图形、备份纹理显式指定同一逻辑根。 */
  root?: Cesium.Entity;
  /** 不传时仅展示；priority 最高的命中组独占本次交互。 */
  interaction?: { group: string; priority?: number; enabled?: boolean };
}

export interface OverlayOrderingOptions {
  mode?: "native" | "strict-2d";
  unsupported?: "error" | "native";
  /** billboard 平面接受受限 Billboard/Label；几何平面内部保留原生 pass/zIndex，每平面一个 WebGL 上下文。 */
  layers?: { layerOrder: number; kind: "billboard" | "geometry" }[];
}

export interface OrderedOverlay extends OverlayOrder {
  entity: Cesium.Entity;
  root: Cesium.Entity;
  interaction?: OrderedEntityOptions["interaction"];
}

/** Native candidates have no implicit logical layer. */
export interface NativeOverlayPick {
  entity: Cesium.Entity;
  root: Cesium.Entity;
  pickPriority: number;
  orderIndex: number;
  layerOrder?: undefined;
  interaction?: OrderedEntityOptions["interaction"];
}

export interface OverlayOrderingStatus {
  requested: "native" | "strict-2d";
  effective: "native" | "strict-2d";
  reason: "requested" | "active" | "scene-mode" | "unsupported" | "suspended" | "preparing";
  issues: readonly string[];
  phase?: "configured" | "preparing" | "active" | "fallback";
  guarantees?: { crossLayer: boolean; sharedSlots: boolean; hitCompleteness: "complete" | "native-limited" };
  objects?: readonly {
    id: string;
    phase: string;
    configured: OverlayOrder;
    effective?: OverlayOrder;
    reasons: readonly string[];
    /** Circle and Polygon renderer selection is independent of the ordering guarantee. */
    backend?: {
      requested: "auto" | "entity" | "primitive";
      selected: "entity" | "primitive";
      effective?: "entity" | "primitive";
      reasons: readonly string[];
    };
  }[];
  resources?: { auxiliaryViewers: number; captures: number };
  /** Existing plane-session status stays separately observable in mixed sessions. */
  legacy?: OverlayOrderingStatus;
}

export interface OrderedOverlayPick<TCandidate = OrderedOverlay | NativeOverlayPick> {
  candidates: TCandidate[];
  /** 当前查询的命中完整性。混入原生候选时，遮挡对象可能受 Cesium 拾取限制。 */
  completeness: "complete" | "native-limited";
  status: OverlayOrderingStatus;
}

export interface OrderedOverlayClick<TCandidate = OrderedOverlay | NativeOverlayPick> extends OrderedOverlayPick<TCandidate> {
  position: Cesium.Cartesian2;
}

export class OverlayOrderingCapabilityError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`二维分层不支持：${issues.join("；")}`);
    this.name = "OverlayOrderingCapabilityError";
  }
}

export function compareOverlayOrder(left: OverlayOrder, right: OverlayOrder): number {
  return right.layerOrder - left.layerOrder
    || right.pickPriority - left.pickPriority
    || left.orderIndex - right.orderIndex;
}

/** 输入已排序；交互过滤不再次排序，卡片与回调共享同一索引。 */
export function resolveOrderedInteraction(
  entries: OrderedOverlay[],
  groups: readonly string[] | null,
): OrderedOverlay[] {
  const eligible = entries.filter(({ interaction }) =>
    interaction?.enabled !== false && !!interaction
    && (groups === null || groups.includes(interaction.group)),
  );
  const priority = Math.max(...eligible.map(({ interaction }) =>
    interaction?.priority ?? 0,
  ));
  const roots = new Set<Cesium.Entity>();
  return eligible.filter((entry) => {
    if ((entry.interaction?.priority ?? 0) !== priority || roots.has(entry.root)) return false;
    roots.add(entry.root);
    return true;
  });
}
