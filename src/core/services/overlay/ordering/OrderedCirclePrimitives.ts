import * as Cesium from "cesium";
import type { Circle } from "../../../entities/Circle";
import type { OverlayOrderingStatus } from "./types";

type Backend = NonNullable<NonNullable<OverlayOrderingStatus["objects"]>[number]["backend"]>;

export function selectCircleBackend(circle: Circle, time: Cesium.JulianDate): Backend {
  const requested = circle.getRequestedRenderMode();
  if (requested === "entity") return { requested, selected: "entity", reasons: [] };

  const [root, inner] = circle.getMembers();
  const fill = (inner ?? root).ellipse!;
  const border = root.polygon;
  const reasons = new Set<string>();
  try {
    for (const graphics of border ? [fill, border] : [fill]) {
      if (graphics.heightReference?.getValue(time) !== Cesium.HeightReference.CLAMP_TO_GROUND
        || graphics.height?.getValue(time) !== undefined) reasons.add("height-or-clamp");
      if (graphics.extrudedHeight?.getValue(time) !== undefined) reasons.add("extruded-height");
      if (graphics.material && !(graphics.material instanceof Cesium.ColorMaterialProperty)) reasons.add("non-color-material");
      if (graphics.outline?.getValue(time)) reasons.add("native-outline");
      if (graphics.distanceDisplayCondition || graphics.shadows || graphics.stRotation || graphics.classificationType) {
        reasons.add("entity-graphics");
      }
    }
    if (border?.perPositionHeight || border?.textureCoordinates || border?.arcType
      || fill.extrudedHeightReference || border?.extrudedHeightReference) reasons.add("entity-graphics");
  } catch {
    reasons.add("property-evaluation");
  }
  return { requested, selected: reasons.size ? "entity" : "primitive", reasons: [...reasons] };
}

export function* createOrderedCircleParts(root: Cesium.Entity, inner: Cesium.Entity | undefined, time: Cesium.JulianDate) {
  const fill = inner ?? root;
  const parts = [{ entity: fill, graphics: fill.ellipse, slot: 0 }, { entity: root, graphics: root.polygon, slot: 1 }];
  for (const { entity, graphics, slot } of parts) {
    const color = (graphics?.material as Cesium.ColorMaterialProperty | undefined)?.color?.getValue(time) ?? Cesium.Color.WHITE;
    if (!graphics || !root.isShowing || !root.isAvailable(time) || !entity.isShowing || !entity.isAvailable(time)
      || color.alpha === 0 || graphics.show?.getValue(time) === false || graphics.fill?.getValue(time) === false) {
      yield { slot };
      continue;
    }

    const vertexFormat = Cesium.PerInstanceColorAppearance.VERTEX_FORMAT;
    let geometry: Cesium.EllipseGeometry | Cesium.PolygonGeometry;
    if (graphics instanceof Cesium.EllipseGraphics) {
      const center = entity.position?.getValue(time);
      const semiMajorAxis = graphics.semiMajorAxis?.getValue(time);
      const semiMinorAxis = graphics.semiMinorAxis?.getValue(time);
      if (inner && semiMajorAxis === 0 && semiMinorAxis === 0) {
        yield { slot };
        continue;
      }
      if (!center || !(semiMajorAxis > 0) || !(semiMinorAxis > 0)) throw new RangeError("Circle ellipse is empty");
      geometry = new Cesium.EllipseGeometry({ center, semiMajorAxis, semiMinorAxis, vertexFormat,
        rotation: graphics.rotation?.getValue(time), granularity: graphics.granularity?.getValue(time) });
    } else {
      const polygonHierarchy = graphics.hierarchy?.getValue(time);
      if (!polygonHierarchy?.positions || polygonHierarchy.positions.length < 3) throw new RangeError("Circle boundary is empty");
      geometry = new Cesium.PolygonGeometry({ polygonHierarchy, vertexFormat,
        granularity: graphics.granularity?.getValue(time) });
    }
    yield { slot, primitive: new Cesium.GroundPrimitive({
      geometryInstances: new Cesium.GeometryInstance({
        id: entity,
        geometry,
        attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(color) },
      }),
      appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: color.alpha < 1 }),
      asynchronous: false,
    }) };
  }
}
