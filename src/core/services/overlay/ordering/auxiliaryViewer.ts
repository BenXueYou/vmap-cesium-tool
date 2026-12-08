import type { Viewer } from "cesium";

/** Release the private WebGL context as soon as Cesium has deleted its resources. */
export function destroyAuxiliaryViewer(viewer: Viewer): void {
  const canvas = viewer.canvas;
  const context = canvas?.getContext?.("webgl2") ?? canvas?.getContext?.("webgl");
  try { viewer.destroy(); }
  finally { context?.getExtension("WEBGL_lose_context")?.loseContext(); }
}
