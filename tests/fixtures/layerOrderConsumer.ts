import { Rectangle as CesiumRectangle, type Entity, type Viewer } from "cesium";
import {
  CesiumOverlayService,
  OverlayService,
  type Circle,
  type Icon,
  type InfoWindow,
  type Label,
  type Marker,
  type Polygon,
  type Polyline,
  type Rectangle,
  type Ring,
  type SVG,
} from "@xingm/vmap-cesium-toolbar";

export function createLayerOrderConsumer(viewer: Viewer, image: HTMLCanvasElement) {
  const core = new OverlayService(viewer, { enableHoverHandler: false });
  const legacy = new CesiumOverlayService(viewer, { enableHoverHandler: false });
  const position: [number, number] = [120, 30];
  const positions: [number, number][] = [[120, 30], [120.001, 30], [120.001, 30.001]];
  const coordinates = CesiumRectangle.fromDegrees(120, 30, 120.001, 30.001);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
  const ordered = { layerOrder: -1 };
  const zero = { layerOrder: 0 };

  const overlays = {
    marker: core.addMarker({ ...zero, position }),
    icon: core.addIcon({ ...ordered, position, image }),
    svg: core.addSvg({ ...ordered, position, svg }),
    label: core.addLabel({ ...ordered, position, text: "Label" }),
    polyline: core.addPolyline({ ...ordered, positions }),
    polygon: core.addPolygon({ ...ordered, positions, renderMode: "entity", clampToGround: false }),
    rectangle: core.addRectangle({ ...ordered, coordinates, clampToGround: false }),
    circle: core.addCircle({ ...ordered, position, radius: 20, renderMode: "entity", clampToGround: false }),
    ring: core.addRing({ ...ordered, position, radius: 20, clampToGround: false }),
    window: core.addInfoWindow({ ...ordered, position, content: "Information" }),
  } satisfies {
    marker: Marker; icon: Icon; svg: SVG; label: Label; polyline: Polyline;
    polygon: Polygon; rectangle: Rectangle; circle: Circle; ring: Ring; window: InfoWindow;
  };
  const entities = {
    marker: legacy.addMarker({ ...zero, position }),
    icon: legacy.addIcon({ ...ordered, position, image }),
    svg: legacy.addSvg({ ...ordered, position, svg }),
    label: legacy.addLabel({ ...ordered, position, text: "Label" }),
    polyline: legacy.addPolyline({ ...ordered, positions }),
    polygon: legacy.addPolygon({ ...ordered, positions, renderMode: "entity", clampToGround: false }),
    rectangle: legacy.addRectangle({ ...ordered, coordinates, clampToGround: false }),
    circle: legacy.addCircle({ ...ordered, position, radius: 20, renderMode: "entity", clampToGround: false }),
    ring: legacy.addRing({ ...ordered, position, radius: 20, clampToGround: false }),
    window: legacy.addInfoWindow({ ...ordered, position, content: "Information" }),
  } satisfies Record<keyof typeof overlays, Entity>;

  return { core, legacy, overlays, entities };
}
