import type { Viewer } from "cesium";

function createPauseState() {
  const tokens = new Set<symbol>();
  const listeners = new Set<(paused: boolean) => void>();
  return {
    get paused() { return tokens.size > 0; },
    listen(listener: (paused: boolean) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    suspend() {
      const token = Symbol();
      tokens.add(token);
      if (tokens.size === 1) listeners.forEach(listener => listener(true));
      return () => {
        if (tokens.delete(token) && !tokens.size) listeners.forEach(listener => listener(false));
      };
    },
  };
}

const pauses = new WeakMap<Viewer, ReturnType<typeof createPauseState>>();

export function getOrderingPause(viewer: Viewer) {
  let pause = pauses.get(viewer);
  if (!pause) {
    pause = createPauseState();
    pauses.set(viewer, pause);
  }
  return pause;
}
