import type * as Cesium from "cesium";
import type { OverlayOrderingSession } from "../../../src/index";
import { adaptedBusinessImageUpdater } from "../compatibilityFixtures";

export interface PilotViewer extends Cesium.Viewer {
  pilotOrdering: OverlayOrderingSession;
  pilotViewer: Cesium.Viewer;
}

const states = new Map<string, ReturnType<typeof adaptedBusinessImageUpdater>>();
export function readImageUpdates() {
  return [...states].map(([id, updater]) =>
    ({ id, ...updater.state() }),
  );
}

/** 仅替换业务工厂调用；缓存身份、imageKey、复制图片和 dispose 时机由原业务快照保留。 */
export function createDeviceBillboardImageUpdater(viewer: PilotViewer, entity: Cesium.Entity) {
  const updater = adaptedBusinessImageUpdater(viewer.pilotViewer, entity, viewer.pilotOrdering);
  states.set(entity.id, updater);
  return {
    update: updater.update,
    state: updater.state,
    dispose() {
      updater.dispose();
      states.delete(entity.id);
    },
  };
}
