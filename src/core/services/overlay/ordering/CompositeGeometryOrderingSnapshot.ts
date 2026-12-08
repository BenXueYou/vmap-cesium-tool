import * as Cesium from "cesium";
import { ellipseProperties, polygonProperties, polylineProperties, rectangleProperties } from "./LayerGraphics";

/** ConstantProperty does not recursively clone a PolygonHierarchy or Cartesian arrays. */
function freeze(value: any): any {
  if (Array.isArray(value)) return value.map(freeze);
  if (value instanceof Cesium.PolygonHierarchy || (value && Array.isArray(value.positions))) {
    return new Cesium.PolygonHierarchy(freeze(value.positions), (value.holes ?? []).map(freeze));
  }
  return value?.clone?.() ?? value;
}

/** Capture both source graphics and their nested material properties, retaining identities. */
export function snapshotCompositeGeometryMembers(members: readonly Cesium.Entity[], time: Cesium.JulianDate): () => void {
  const restores = members.map(entity => {
    const polygon = entity.polygon, line = entity.polyline, ellipse = entity.ellipse, show = entity.show;
    const rectangle = entity.rectangle;
    const position = entity.position;
    const graphics = polygon ?? ellipse ?? rectangle ?? line!;
    const keys = polygon ? polygonProperties : ellipse ? ellipseProperties : rectangle ? rectangleProperties : polylineProperties;
    const source = graphics as unknown as Record<string, unknown>;
    const values = keys.map(key => ({ key, value: source[key] }));
    const constants: (() => void)[] = [];
    const remember = (property: unknown) => {
      if (!(property instanceof Cesium.ConstantProperty)) return;
      const value = freeze(property.getValue(time));
      constants.push(() => property.setValue(value));
    };
    values.forEach(({ value }) => remember(value));
    if (position instanceof Cesium.ConstantPositionProperty) {
      const frame = position.referenceFrame, value = position.getValueInReferenceFrame(time, frame);
      constants.push(() => position.setValue(value, frame));
    }
    for (const material of [graphics.material, line?.depthFailMaterial]) {
      if (!material) continue;
      const references: Record<string, unknown> = {};
      for (const key of ["color", "evenColor", "oddColor", "orientation", "repeat", "offset", "cellAlpha", "lineCount", "lineThickness", "lineOffset", "gapColor", "dashLength", "dashPattern", "glowPower", "taperPower"]) {
        if (!(key in material)) continue;
        references[key] = (material as unknown as Record<string, unknown>)[key];
        remember(references[key]);
      }
      constants.push(() => Object.assign(material, references));
    }
    return () => {
      constants.forEach(restore => restore());
      entity.polygon = polygon; entity.ellipse = ellipse; entity.polyline = line; entity.rectangle = rectangle;
      entity.position = position;
      values.forEach(({ key, value }) => { if (source[key] !== value) source[key] = value; });
      entity.show = show;
    };
  });
  return () => restores.forEach(restore => restore());
}
