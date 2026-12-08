import * as Cesium from "cesium";
import type { Polygon } from "../../../entities/Polygon";
import type { OverlayOrderingStatus } from "./types";

type Backend = NonNullable<NonNullable<OverlayOrderingStatus["objects"]>[number]["backend"]>;
type Part = { slot: number; primitive?: Cesium.GroundPrimitive | Cesium.GroundPolylinePrimitive };

export function selectPolygonBackend(polygon: Polygon, time: Cesium.JulianDate): Backend {
  const requested = polygon.getRequestedRenderMode();
  const reasons: string[] = [];
  if (requested !== "entity") {
    const [root, border] = polygon.getMembers();
    const fill = root.polygon!;
    const line = border?.polyline;
    try {
      if (fill.heightReference?.getValue(time) !== Cesium.HeightReference.CLAMP_TO_GROUND || fill.height?.getValue(time) !== undefined
        || fill.perPositionHeight?.getValue(time) || (line && !line.clampToGround?.getValue(time))) reasons.push("height-or-clamp");
      if (fill.extrudedHeight?.getValue(time) !== undefined) reasons.push("extruded-height");
      if ((fill.outline?.getValue(time) ?? true) && !line) reasons.push("native-outline");
    } catch {
      // The renderer will report preparation failure if the Entity path also
      // cannot evaluate the supplied property.
      reasons.push("property-evaluation");
    }
    if ((fill.material && !(fill.material instanceof Cesium.ColorMaterialProperty))
      || (line?.material && !(line.material instanceof Cesium.ColorMaterialProperty))) reasons.push("non-color-material");
    if (fill.textureCoordinates || fill.distanceDisplayCondition || fill.shadows || fill.stRotation
      || fill.arcType || fill.granularity || fill.classificationType
      || line?.distanceDisplayCondition || line?.depthFailMaterial || line?.shadows
      || line?.classificationType || line?.arcType || line?.granularity) reasons.push("entity-graphics");
  }
  return { requested, selected: requested === "entity" || reasons.length ? "entity" : "primitive", reasons };
}

export function createOrderedPolygonParts(root: Cesium.Entity, border: Cesium.Entity | undefined, time: Cesium.JulianDate): Part[] {
  const fill = root.polygon!;
  const line = border?.polyline;
  const visible = root.isShowing && root.isAvailable(time);
  const parts: Part[] = [{ slot: 0 }, { slot: 1 }];
  if (!visible) return parts;

  const fillColor = (fill.material as Cesium.ColorMaterialProperty | undefined)?.color?.getValue(time) ?? Cesium.Color.WHITE;
  if (fillColor.alpha > 0 && (fill.show?.getValue(time) ?? true) && (fill.fill?.getValue(time) ?? true)) {
    const hierarchy = fill.hierarchy?.getValue(time);
    if (!hierarchy?.positions || hierarchy.positions.length < 3) throw new RangeError("Polygon hierarchy is empty");
    parts[0].primitive = new Cesium.GroundPrimitive({
      geometryInstances: new Cesium.GeometryInstance({
        id: root,
        geometry: new Cesium.PolygonGeometry({ polygonHierarchy: hierarchy, vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT }),
        attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(fillColor) },
      }),
      appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: fillColor.alpha < 1 }),
      asynchronous: false,
    });
  }
  const lineColor = (line?.material as Cesium.ColorMaterialProperty | undefined)?.color?.getValue(time) ?? Cesium.Color.WHITE;
  if (line && border.isShowing && border.isAvailable(time) && (line.show?.getValue(time) ?? true) && lineColor.alpha > 0) {
    const positions = line.positions?.getValue(time);
    if (!positions || positions.length < 2) throw new RangeError("Polygon border is empty");
    parts[1].primitive = new Cesium.GroundPolylinePrimitive({
      geometryInstances: new Cesium.GeometryInstance({
        id: border,
        geometry: new Cesium.GroundPolylineGeometry({ positions, width: line.width?.getValue(time) ?? 1 }),
        attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(lineColor) },
      }),
      appearance: new Cesium.PolylineColorAppearance({ translucent: lineColor.alpha < 1 }),
      asynchronous: false,
    });
  }
  return parts;
}
