import * as Cesium from "cesium";

type Scene = Cesium.Viewer["scene"];
type Listener = (morphing: boolean) => void;
const states = new WeakMap<Scene, { morphing: boolean; listeners: Set<Listener>; remove: () => void }>();

export function isOrderingScene2D(scene: Scene): boolean {
  return !states.get(scene)?.morphing && scene.mode === Cesium.SceneMode.SCENE2D;
}

export function watchOrderingSceneMode(scene: Scene, listener: Listener): () => void {
  let state = states.get(scene);
  if (!state) {
    const listeners = new Set<Listener>();
    const notify = (morphing: boolean) => {
      const current = states.get(scene)!;
      // The preflight flight may still report SCENE2D after morphStart.
      current.morphing = morphing;
      for (const callback of [...listeners]) {
        if (listeners.has(callback)) callback(morphing);
      }
    };
    const removeStart = scene.morphStart.addEventListener(() => notify(true));
    const removeComplete = scene.morphComplete.addEventListener(() => notify(false));
    state = { morphing: false, listeners, remove: () => { removeStart(); removeComplete(); } };
    states.set(scene, state);
  }
  const session = state;
  session.listeners.add(listener);
  return () => {
    if (session.listeners.delete(listener) && session.listeners.size === 0) {
      session.remove();
      states.delete(scene);
    }
  };
}
