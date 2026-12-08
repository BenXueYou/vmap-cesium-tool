import { OverlayService, Rectangle, type RectangleOptions } from "../../../dist/index";
import { Rectangle as Bounds, type Viewer } from "cesium";

export function rectangleConsumer(viewer: Viewer) {
  const service = new OverlayService(viewer);
  const options: RectangleOptions = { coordinates: Bounds.fromDegrees(120, 30, 121, 31), layerOrder: 0, outlineWidth: 14 };
  const rectangle: Rectangle = service.addRectangle(options);
  rectangle.update({ outline: false, height: 20, clampToGround: false });
  rectangle.setCoordinates(Bounds.fromDegrees(121, 31, 122, 32));
  service.setOverlayOrder(rectangle.id, { layerOrder: -1, pickPriority: 3 });
  service.pickOverlays({ x: 0, y: 0 } as import("cesium").Cartesian2);
  return { rectangle, status: service.getOrdering()?.getStatus() };
}
