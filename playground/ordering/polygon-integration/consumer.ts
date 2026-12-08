import { OverlayService, Polygon, type PolygonOptions } from "../../../dist/index";
import type { Viewer } from "cesium";

export function polygonConsumer(viewer: Viewer) {
  const service = new OverlayService(viewer);
  const options: PolygonOptions = {
    positions: [[120, 30], [121, 30], [121, 31]], renderMode: "entity", layerOrder: 0, outlineWidth: 6,
  };
  const polygon: Polygon = service.addPolygon(options);
  polygon.update({ outline: false });
  polygon.setPositions([[120, 30], [122, 30], [122, 31]]);
  service.setOverlayOrder(polygon.id, { layerOrder: -1, pickPriority: 3 });
  service.pickOverlays({ x: 0, y: 0 } as import("cesium").Cartesian2);
  return { polygon, status: service.getOrdering()?.getStatus() };
}
