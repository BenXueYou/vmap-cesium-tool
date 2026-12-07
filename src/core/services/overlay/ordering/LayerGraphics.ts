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
export const entityGraphics = [
  "billboard", "box", "corridor", "cylinder", "ellipse", "ellipsoid", "label", "model", "path",
  "plane", "point", "polygon", "polyline", "polylineVolume", "rectangle", "tileset", "wall",
] as const;
export const rectangleProperties = [
  "show", "coordinates", "material", "outline", "outlineColor", "outlineWidth", "height",
  "heightReference", "extrudedHeight", "extrudedHeightReference", "fill", "rotation", "stRotation",
  "granularity", "zIndex",
] as const;
