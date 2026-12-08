import * as Cesium from "cesium";

function destroyed(value: any): boolean {
  // Polyline exposes a boolean getter; Cesium collections expose a method.
  return typeof value.isDestroyed === "function" ? value.isDestroyed() : value.isDestroyed === true;
}

/**
 * Masks native render instances without replacing source Entity/Property objects.
 * Discovery of EntityCluster/ordered-ground containers is version coupled.
 * Writes use public Billboard.show / GeometryInstance attributes, never commands.
 * Always restore after the frame (including before detaching/rebuilding).
 */
export class SourceInstanceMask {
  private undo: (() => void)[] = [];

  restore(): void {
    this.undo.splice(0).reverse().forEach(restore => restore());
  }

  apply(scene: Cesium.Scene, sources: ReadonlySet<Cesium.Entity>): void {
    this.restore();
    const visit = (value: any): void => {
      if (!value || destroyed(value)) return;
      if (value instanceof Cesium.PrimitiveCollection || value instanceof Cesium.BillboardCollection
        || value instanceof Cesium.PointPrimitiveCollection || value instanceof Cesium.LabelCollection
        || value instanceof Cesium.PolylineCollection) {
        for (let i = 0; i < value.length; i++) visit(value.get(i));
      } else if (value instanceof Cesium.Billboard || value instanceof Cesium.PointPrimitive || value instanceof Cesium.Label
        || value instanceof Cesium.Polyline) {
        if (!sources.has(value.id)) return;
        const show = value.show;
        value.show = false;
        this.undo.push(() => { if (!destroyed(value)) value.show = show; });
      } else if (value instanceof Cesium.GroundPrimitive || value instanceof Cesium.Primitive
        || value instanceof Cesium.GroundPolylinePrimitive) {
        if (!value.ready) return;
        sources.forEach(source => {
          const attributes = value.getGeometryInstanceAttributes(source);
          if (!attributes?.show) return;
          const show = attributes.show.slice();
          attributes.show = Cesium.ShowGeometryInstanceAttribute.toValue(false);
          this.undo.push(() => { if (!value.isDestroyed()) attributes.show = show; });
        });
      } else if (value instanceof Cesium.EntityCluster) {
        // No public traversal exists for these Cesium-owned containers.
        visit((value as any)._billboardCollection);
        visit((value as any)._pointCollection);
        visit((value as any)._labelCollection);
      } else if (Array.isArray(value._collectionsArray)) {
        value._collectionsArray.forEach(visit);
      }
    };
    visit(scene.primitives);
    visit(scene.groundPrimitives);
  }
}
