import * as Cesium from "cesium";
import { Polyline, OverlayService, type PolylineOptions } from "../../../dist/index";

declare const viewer: Cesium.Viewer;
const service = new OverlayService(viewer);
const options: PolylineOptions = { positions: [[120, 30, 123], [121, 31, 456]], layerOrder: -1,
  width: 4, material: new Cesium.PolylineDashMaterialProperty({ color: Cesium.Color.RED }) };
const line: Polyline = service.addPolyline(options);
line.update({ width: 6, color: "blue", clampToGround: true });
line.setPositions([[120, 30], [120.1, 30.1]]);
line.setVisible(false);
line.getPositions(); line.getStyle();
service.setOverlayOrder(line.id, { layerOrder: 0, pickPriority: 0.5 });
service.getOrdering()?.getStatus();
service.pickOverlays(new Cesium.Cartesian2());
line.remove(); service.destroy();
