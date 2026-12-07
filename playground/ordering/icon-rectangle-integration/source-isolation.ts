import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { OverlayService } from "../../../src/core/services/overlay/OverlayService";
import { TenSlotExperiment } from "../ten-slot-feasibility/experiment";

// A production-integration gate, not a replacement implementation of ticket 03.
// Keep the independently validated matte path unchanged and investigate only
// the extra requirement that production source objects remain in the main Viewer.
const host = document.querySelector<HTMLElement>("#map")!;
const experiment = new TenSlotExperiment(host);
const service = new OverlayService(experiment.base, {
  enableHoverHandler: false, clickPickMinIntervalMs: 0,
});
const image = document.createElement("canvas");
image.width = image.height = 96;
const context = image.getContext("2d")!;
context.fillStyle = "#0000ff";
context.fillRect(0, 0, 32, 96);
context.fillStyle = "rgba(0,0,255,0.5)";
context.fillRect(32, 0, 32, 96);
const bounds = [119.9992, 29.9994, 120.0005, 30.0006];
const sourceMaterial = new Cesium.ColorMaterialProperty(Cesium.Color.RED.withAlpha(0.5));
const rectangle = service.addRectangle({
  id: "source-rectangle", coordinates: Cesium.Rectangle.fromDegrees(...bounds as [number, number, number, number]),
  material: sourceMaterial, outline: false, pickPriority: 20, selectable: true,
  selectionHighlight: false,
});
const icon = service.addIcon({
  id: "source-icon", image, position: [120, 30, 0], width: 96, height: 96,
  verticalOrigin: Cesium.VerticalOrigin.CENTER, pickPriority: 0,
  selectable: true, selectionHighlight: false,
});
const root = rectangle.getEntity();
const graphics = root.rectangle!;
// Explicit source Property makes identity loss observable through public APIs.
graphics.show = new Cesium.ConstantProperty(true);
const originalShow = graphics.show;
const originalCoordinates = graphics.coordinates;
const legacy = service.addIcon({
  id: "legacy-child", image, position: [120.0014, 30, 0], width: 24, height: 24,
  verticalOrigin: Cesium.VerticalOrigin.CENTER,
});
legacy.getEntity().parent = root;
const originalParent = legacy.getEntity().parent;
const changes: { target: string; property: string; showing: boolean; sourceProperty: boolean }[] = [];
const observe = (target: Cesium.Entity) => target.definitionChanged.addEventListener((_, property: string) => {
  changes.push({
    target: target.id, property, showing: target.isShowing,
    sourceProperty: graphics.show === originalShow,
  });
});
const removers = [observe(root), observe(legacy.getEntity())];

experiment.addRectangle("mirror", -1, bounds, Cesium.Color.RED.withAlpha(0.5), Cesium.Color.LIME);
// Source outline=false; independently composed fill only.
const border = experiment.members.find(member => member.id === "mirror-border")!;
border.overlay.setVisible(false);
experiment.members = experiment.members.filter(member => member !== border);
border.overlay.remove();
experiment.addIcon("mirror-icon", 2, image);

function point(longitude = 120, latitude = 30) {
  const value = Cesium.SceneTransforms.worldToWindowCoordinates(experiment.base.scene,
    Cesium.Cartesian3.fromDegrees(longitude, latitude, 0));
  if (!value) throw new Error("Projection unavailable");
  return { x: value.x, y: value.y };
}

function pixels(canvas: HTMLCanvasElement, x: number, y: number) {
  // WebGL canvas must be copied before reading through the 2D API.
  const copy = document.createElement("canvas");
  copy.width = canvas.width; copy.height = canvas.height;
  const ctx = copy.getContext("2d")!;
  ctx.drawImage(canvas, 0, 0);
  const pixel = [...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data];
  copy.width = copy.height = 0;
  return pixel;
}

function displayed() {
  const result = document.createElement("canvas");
  result.width = experiment.base.canvas.width; result.height = experiment.base.canvas.height;
  const target = result.getContext("2d")!;
  target.drawImage(experiment.base.canvas, 0, 0);
  target.drawImage(experiment.output.canvas, 0, 0);
  return result;
}

async function settle() {
  for (let i = 0; i < 12; i++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    experiment.base.render();
  }
}

function identity() {
  return {
    entity: service.getOverlay(rectangle.id)?.getEntity() === root,
    coordinates: graphics.coordinates === originalCoordinates,
    material: graphics.material === sourceMaterial,
    showProperty: graphics.show === originalShow,
    sourceShow: root.show,
    childParent: legacy.getEntity().parent === originalParent,
    sourceCollection: experiment.base.entities.contains(root),
    legacyCollection: experiment.base.entities.contains(legacy.getEntity()),
    legacyShowing: legacy.getEntity().isShowing,
  };
}

async function probe(mode: "none" | "graphics" | "entity-update" | "graphics-update" | "collection-update" | "render-instances") {
  changes.length = 0;
  const display = experiment.base.dataSourceDisplay;
  const originalUpdate = display.update;
  let restore = () => {};
  if (mode === "graphics") {
    graphics.show = new Cesium.ConstantProperty(false);
    icon.getEntity().billboard!.show = new Cesium.ConstantProperty(false);
    restore = () => { graphics.show = originalShow; icon.getEntity().billboard!.show = undefined; };
  } else if (mode === "render-instances") {
    const undo: (() => void)[] = [];
    const suppress = () => {
      const visit = (value: any) => {
        if (!value) return;
        if (value instanceof Cesium.PrimitiveCollection || value instanceof Cesium.BillboardCollection) {
          for (let i = 0; i < value.length; i++) visit(value.get(i));
        } else if (value instanceof Cesium.Billboard) {
          if (value.id === root || value.id === icon.getEntity()) {
            const show = value.show;
            value.show = false;
            undo.push(() => { value.show = show; });
          }
        } else if (value instanceof Cesium.GroundPrimitive || value instanceof Cesium.Primitive) {
          if (!value.ready) return;
          const attributes = value.getGeometryInstanceAttributes(root);
          if (attributes?.show) {
            const previous = attributes.show.slice();
            attributes.show = Cesium.ShowGeometryInstanceAttribute.toValue(false);
            undo.push(() => { attributes.show = previous; });
          }
        } else if (value instanceof Cesium.EntityCluster) {
          // Version-coupled discovery only. Actual writes use public render-instance
          // attributes, never Cesium draw commands or source Entity properties.
          visit((value as any)._billboardCollection);
        } else if (Array.isArray(value._collectionsArray)) {
          value._collectionsArray.forEach(visit);
        }
      };
      visit(experiment.base.scene.primitives);
      visit(experiment.base.scene.groundPrimitives);
    };
    const removePre = experiment.base.scene.preRender.addEventListener(suppress);
    const removePost = experiment.base.scene.postRender.addEventListener(() => {
      undo.splice(0).reverse().forEach(restore => restore());
    });
    restore = () => { removePre(); removePost(); undo.splice(0).reverse().forEach(restore => restore()); };
  } else if (mode !== "none") {
    display.update = function (time) {
      const sources = [root, icon.getEntity()];
      const shows = sources.map(entity => entity.show);
      const sourceGraphics = [graphics, icon.getEntity().billboard!];
      const properties = sourceGraphics.map(value => value.show);
      const collectionShow = experiment.base.entities.show;
      try {
        if (mode === "entity-update") sources.forEach(entity => { entity.show = false; });
        if (mode === "graphics-update") sourceGraphics.forEach(value => { value.show = new Cesium.ConstantProperty(false); });
        if (mode === "collection-update") experiment.base.entities.show = false;
        return originalUpdate.call(this, time);
      } finally {
        if (mode === "entity-update") sources.forEach((entity, i) => { entity.show = shows[i]; });
        if (mode === "graphics-update") sourceGraphics.forEach((value, i) => { value.show = properties[i]; });
        if (mode === "collection-update") experiment.base.entities.show = collectionShow;
      }
    };
    restore = () => { display.update = originalUpdate; };
  }
  try {
    await settle();
    const center = point();
    const child = point(120.0014);
    const actual = displayed();
    const expected = document.createElement("canvas");
    expected.width = actual.width; expected.height = actual.height;
    const expectedContext = expected.getContext("2d")!;
    expectedContext.fillStyle = "#203040";
    expectedContext.fillRect(0, 0, expected.width, expected.height);
    expectedContext.drawImage(experiment.output.canvas, 0, 0);
    const result = {
      mode, during: identity(),
      changes: [...changes],
      probes: [-32, 0, 32].map(dx => ({
        actual: pixels(actual, center.x + dx, center.y),
        expected: pixels(expected, center.x + dx, center.y),
      })),
      legacyChildNativePixel: pixels(experiment.base.canvas, child.x, child.y),
      image: actual.toDataURL(), referenceImage: expected.toDataURL(),
    };
    actual.width = actual.height = expected.width = expected.height = 0;
    return result;
  } finally {
    restore();
    await settle();
  }
}

const api = {
  ready: false, probe, point, identity,
  selected: () => service.getSelectedOverlayId(),
  clearSelection: () => service.clearSelection(),
  publicEntry() {
    let pickError: string | undefined;
    try { service.pickOverlays(new Cesium.Cartesian2(point().x, point().y)); }
    catch (error) { pickError = String(error); }
    return {
      registered: service.getAllOverlayIds(),
      orderingAvailable: !!service.getOrdering(), pickError,
    };
  },
  cleanup() {
    removers.forEach(remove => remove());
    service.destroy(); experiment.destroy();
    image.width = image.height = 0;
    return {
      sourceServiceIds: service.getAllOverlayIds(),
      viewersDestroyed: experiment.base.isDestroyed() && experiment.worker.isDestroyed(),
      attachedCanvases: host.querySelectorAll("canvas").length,
      imageWidth: image.width,
    };
  },
};
Object.assign(window, { iconRectangleIntegration: api });
await experiment.prepare();
experiment.compose();
await settle();
api.ready = true;
