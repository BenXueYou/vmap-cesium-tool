import * as Cesium from "cesium";
import {
  createOverlayOrdering,
  OverlayService,
} from "../../src/index";
import { buildScenario, deviceImagesReady } from "./fixtures";
import { radarBands, rangeEffects } from "./compatibilityFixtures";

/** 人工画面验收使用同一批真实夹具，退出时解绑并保留源集合的清理顺序。 */
export async function compatibilityPreview(viewer: Cesium.Viewer, labels: boolean) {
  await deviceImagesReady;
  const ordering = createOverlayOrdering(viewer, {
    mode: "strict-2d",
    unsupported: "native",
  });
  const overlays = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
  const scenario = buildScenario(ordering, viewer, overlays, false, 24);
  const extras = [...rangeEffects(viewer), ...radarBands(viewer)];
  extras.forEach((entity) => ordering.attachOrderedEntity(entity, { layerOrder: 20 }));
  if (labels) {
    const name = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(116.39, 39.9),
      label: {
        text: "独立设备名称",
        font: "16px sans-serif",
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 4,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(0, 48),
        showBackground: true,
        backgroundColor: Cesium.Color.BLACK.withAlpha(0.4),
        disableDepthTestDistance: Infinity,
      },
    });
    extras.push(name);
    ordering.attachOrderedEntity(name, { layerOrder: 10 });
    const center = Cesium.Cartesian3.fromDegrees(116.39, 39.9);
    const frame = Cesium.Transforms.eastNorthUpToFixedFrame(center);
    const addRadarLabel = (east: number, north: number, text: string, offset: Cesium.Cartesian2) => {
      const point = Cesium.Matrix4.multiplyByPoint(frame, new Cesium.Cartesian3(east, north, 0), new Cesium.Cartesian3());
      const cartographic = Cesium.Cartographic.fromCartesian(point);
      const entity = viewer.entities.add({
        position: Cesium.Cartesian3.fromRadians(cartographic.longitude, cartographic.latitude, 0),
        label: {
          text,
          font: "14px sans-serif",
          fillColor: Cesium.Color.fromCssColorString("#00D6A0"),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          heightReference: Cesium.HeightReference.NONE,
          pixelOffset: offset,
          showBackground: false,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 12000),
        },
      });
      extras.push(entity);
      ordering.attachOrderedEntity(entity, { layerOrder: 10 });
    };
    addRadarLabel(1000 * Math.sin(Cesium.Math.toRadians(75)), 1000 * Math.cos(Cesium.Math.toRadians(75)), "1km", new Cesium.Cartesian2(0, 12));
    for (let degrees = 0; degrees < 360; degrees += 30) {
      const angle = Cesium.Math.toRadians(degrees);
      addRadarLabel(1000 * Math.sin(angle), 1000 * Math.cos(angle), `${degrees}°`, new Cesium.Cartesian2(18, -12));
    }
  }
  ordering.setInteractionGroups(["device", "aircraft"]);
  viewer.scene.requestRender();
  return {
    status: ordering.getStatus(),
    clear: () => {
      ordering.destroy();
      overlays.destroy();
      [...scenario.entities, ...extras].forEach((entity) => viewer.entities.remove(entity));
    },
  };
}
