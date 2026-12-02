import type { Ref } from "vue";
import type * as Cesium from "cesium";

/** 业务快照所需的最小运行时；不包含渲染或拾取实现。 */
export interface OverlayRuntime {
  viewer: Ref<Cesium.Viewer | undefined>;
  normalizePositions: (points: number[][]) => number[][];
  trackEntity: (entity: Cesium.Entity) => void;
  requestRender: () => void;
}

/** 业务调试输出在离线快照中关闭，保留原调用位置。 */
export function logTrajectoryDebug(_name: string, _payload: () => unknown): void {}
