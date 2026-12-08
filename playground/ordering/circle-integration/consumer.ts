import { OverlayService, Circle, type CircleOptions } from "../../../dist/index";
import type { Viewer } from "cesium";

export function circleConsumer(viewer: Viewer) {
  const service = new OverlayService(viewer);
  const options: CircleOptions = { position: [120, 30], radius: 100, renderMode: "entity", layerOrder: 0, outlineWidth: 6 };
  const circle: Circle = service.addCircle(options);
  circle.update({ outline: false });
  circle.setPosition([121, 31]); circle.setRadius(120);
  service.setOverlayOrder(circle.id, { layerOrder: -1, pickPriority: 3 });
  service.pickOverlays({ x: 0, y: 0 } as import("cesium").Cartesian2);
  return { circle, status: service.getOrdering()?.getStatus() };
}
