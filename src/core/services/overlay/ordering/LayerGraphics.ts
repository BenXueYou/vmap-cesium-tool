import * as Cesium from "cesium";

/** Area materials whose inputs are available during the same capture. */
export function supportsAreaMaterial(material: Cesium.MaterialProperty | undefined): boolean {
  return !material || material instanceof Cesium.ColorMaterialProperty || material instanceof Cesium.GridMaterialProperty
    || material instanceof Cesium.StripeMaterialProperty || material instanceof Cesium.CheckerboardMaterialProperty;
}

/** Public Cesium Graphics properties supported by the first ten-slot adapter. */
export const iconProperties = [
  "show", "image", "width", "height", "scale", "rotation", "pixelOffset", "eyeOffset",
  "horizontalOrigin", "verticalOrigin", "heightReference", "disableDepthTestDistance", "color",
] as const;
/** Point fill and outline are one native screen-space glyph in slot 0. */
export const pointProperties = [
  "show", "pixelSize", "color", "outlineColor", "outlineWidth", "heightReference",
  "scaleByDistance", "translucencyByDistance", "distanceDisplayCondition", "disableDepthTestDistance",
] as const;
/** The native glyphs, outline and background are captured together in slot 0. */
export const labelProperties = [
  "show", "text", "font", "style", "scale", "showBackground", "backgroundColor", "backgroundPadding",
  "pixelOffset", "eyeOffset", "horizontalOrigin", "verticalOrigin", "heightReference", "fillColor",
  "outlineColor", "outlineWidth", "translucencyByDistance", "pixelOffsetScaleByDistance", "scaleByDistance",
  "distanceDisplayCondition", "disableDepthTestDistance",
] as const satisfies readonly (keyof import("cesium").LabelGraphics)[];
export const entityGraphics = [
  "billboard", "box", "corridor", "cylinder", "ellipse", "ellipsoid", "label", "model", "path",
  "plane", "point", "polygon", "polyline", "polylineVolume", "rectangle", "tileset", "wall",
] as const;
/** The complete native line, including material outline/glow, shares slot 0. */
export const polylineProperties = [
  "show", "positions", "width", "granularity", "material", "depthFailMaterial", "arcType",
  "clampToGround", "shadows", "distanceDisplayCondition", "classificationType", "zIndex",
] as const satisfies readonly (keyof import("cesium").PolylineGraphics)[];
export const rectangleProperties = [
  "show", "coordinates", "material", "outline", "outlineColor", "outlineWidth", "height",
  "heightReference", "extrudedHeight", "extrudedHeightReference", "fill", "rotation", "stRotation",
  "granularity", "zIndex",
] as const;
/** Polygon fill and native outline are captured independently without changing geometry. */
export const polygonProperties = [
  "show", "hierarchy", "height", "heightReference", "extrudedHeight", "extrudedHeightReference",
  "stRotation", "granularity", "fill", "material", "outline", "outlineColor", "outlineWidth",
  "perPositionHeight", "closeTop", "closeBottom", "arcType", "shadows", "distanceDisplayCondition",
  "classificationType", "zIndex", "textureCoordinates",
] as const satisfies readonly (keyof import("cesium").PolygonGraphics)[];
/** Circle keeps native ellipse geometry, height and granularity. */
export const ellipseProperties = [
  "show", "semiMajorAxis", "semiMinorAxis", "height", "heightReference", "extrudedHeight", "extrudedHeightReference",
  "rotation", "stRotation", "granularity", "fill", "material", "outline", "outlineColor", "outlineWidth",
  "numberOfVerticalLines", "shadows", "distanceDisplayCondition", "classificationType", "zIndex",
] as const satisfies readonly (keyof import("cesium").EllipseGraphics)[];
