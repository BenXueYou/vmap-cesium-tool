import * as Cesium from "cesium";
import {
  OverlayService,
  type NativeOverlayPick,
  type OrderedOverlay,
  type OrderedOverlayClick,
} from "../../../dist/index";

declare const viewer: Cesium.Viewer;
const service = new OverlayService(viewer);
const rectangle = service.addRectangle({
  coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31),
  layerOrder: -1,
  pickPriority: 0.5,
});
rectangle.setCoordinates(Cesium.Rectangle.fromDegrees(120, 30, 122, 31));
service.setOverlayOrder(rectangle.id, { layerOrder: 0 });
const consume = (event: OrderedOverlayClick) => {
  const candidates: (OrderedOverlay | NativeOverlayPick)[] = event.candidates;
  return candidates.map(candidate => candidate.layerOrder);
};
service.onOverlayClick(consume);
service.getOrdering()?.getStatus().guarantees?.sharedSlots;
service.destroy();
