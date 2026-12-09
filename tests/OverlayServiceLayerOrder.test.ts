import { afterEach, describe, expect, it, vi } from "vitest";
import * as Cesium from "cesium";
import { OverlayService } from "../src/core/services/overlay/OverlayService";
import { layerSlot } from "../src/core/services/overlay/ordering/LayerOrder";
import { createOverlayOrdering } from "../src/core/services/overlay/ordering/OverlayOrdering";
import { DrawService } from "../src/core/services/draw/DrawService";
import { MarkService } from "../src/core/services/mark/MarkService";

const clicks = vi.hoisted(() => new Set<(event: { position: Cesium.Cartesian2 }) => void>());
vi.mock("cesium", async original => ({
  ...await original<typeof Cesium>(),
  ScreenSpaceEventHandler: class {
    private click?: (event: { position: Cesium.Cartesian2 }) => void;
    setInputAction(callback: (event: { position: Cesium.Cartesian2 }) => void, type: number) {
      if (type !== 2) return;
      this.click = callback;
      clicks.add(callback);
    }
    destroy() { if (this.click) clicks.delete(this.click); }
  },
}));
const services: OverlayService[] = [];
function sharedViewer() {
  const entities = new Cesium.EntityCollection();
  const viewer = {
    entities, isDestroyed: () => false,
    clock: { currentTime: Cesium.JulianDate.now() },
    scene: {
      canvas: { style: {} }, primitives: new Cesium.PrimitiveCollection(),
      mode: Cesium.SceneMode.SCENE3D,
      preRender: new Cesium.Event(), postRender: new Cesium.Event(),
      morphStart: new Cesium.Event(), morphComplete: new Cesium.Event(),
      requestRender: vi.fn(), drillPick: () => entities.values.map(id => ({ id })),
    },
  };
  return viewer as unknown as Cesium.Viewer;
}
function fixture(legacyOrdering = false, viewer = sharedViewer()) {
  const service = new OverlayService(viewer, {
    enableHoverHandler: false,
    clickPickMinIntervalMs: 0,
    ...(legacyOrdering ? { ordering: { mode: "native" as const } } : {}),
  });
  services.push(service);
  return service;
}
afterEach(() => services.splice(0).forEach(service => service.destroy()));

describe("OverlayService logical layer contract", () => {
  it.each(["service", "instance", "collection"])("ends editing when its target is removed through %s", path => {
    const viewer = sharedViewer();
    const owner = fixture(false, viewer);
    const other = fixture(false, viewer);
    const target = owner.addMarker({ id: "edit", position: [120, 30], layerOrder: 1 });
    const remaining = other.addMarker({ id: "other", position: [120, 30], layerOrder: 0, selectable: true });
    const status = other.getOrdering()!;
    const end = vi.fn();
    expect(owner.startOverlayEdit("edit", { onEnd: end })).toBe(true);
    expect(status.getStatus().reason).toBe("suspended");
    if (path === "service") owner.removeOverlay("edit");
    else if (path === "instance") target.remove();
    else viewer.entities.remove(target.getEntity());

    expect(end).toHaveBeenCalledExactlyOnceWith(target.getEntity());
    expect(viewer.entities.values).toEqual([remaining.getEntity()]);
    expect(status.getStatus().reason).toBe("scene-mode");
    expect(other.pickOverlays(new Cesium.Cartesian2()).candidates.map(entry => entry.root)).toEqual([remaining.getEntity()]);
  });

  it("releases partial edit preparation while preserving another owner's pause", () => {
    const viewer = sharedViewer();
    const owner = fixture(false, viewer);
    const other = fixture(false, viewer);
    const target = owner.addRectangle({ id: "edit", layerOrder: 1,
      coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31) });
    other.addMarker({ id: "other", position: [120, 30], layerOrder: 0 });
    const status = other.getOrdering()!;
    const release = status.suspend();
    const listeners = viewer.entities.collectionChanged.numberOfListeners;
    const add = viewer.entities.add.bind(viewer.entities);
    vi.spyOn(viewer.entities, "add")
      .mockImplementationOnce(add)
      .mockImplementationOnce(() => { throw new Error("handle preparation failed"); });
    const end = vi.fn();
    expect(() => owner.startOverlayEdit("edit", { onEnd: end })).toThrow("handle preparation failed");
    expect(end).not.toHaveBeenCalled();
    expect(viewer.entities.values.some(entity => entity.id.includes("__edit_handle_"))).toBe(false);
    expect(viewer.entities.collectionChanged.numberOfListeners).toBe(listeners);
    expect(owner.getOverlayEditModeEnabled()).toBe(false);
    expect(status.getStatus().reason).toBe("suspended");
    release();
    expect(status.getStatus().reason).toBe("scene-mode");
    expect(owner.startOverlayEdit("edit")).toBe(true);
    expect(owner.stopOverlayEdit()).toBe(target.getEntity());
  });

  it("publishes native fallback at morph start before Cesium updates scene.mode", () => {
    const viewer = sharedViewer();
    const service = fixture(true, viewer);
    service.addMarker({ id: "point", position: [120, 30], layerOrder: 0 });
    const view = service.getOrdering()!;
    view.setMode("strict-2d");
    const reasons: string[] = [];
    viewer.scene.mode = Cesium.SceneMode.SCENE2D;
    view.onStatusChange(status => reasons.push(status.reason));
    viewer.scene.morphStart.raiseEvent();
    expect(view.getStatus()).toMatchObject({ reason: "scene-mode", phase: "fallback", effective: "native",
      legacy: { reason: "scene-mode", effective: "native" },
      guarantees: { crossLayer: false, sharedSlots: false, hitCompleteness: "native-limited" } });
    expect(reasons).toEqual(["preparing", "scene-mode"]);
    viewer.scene.mode = Cesium.SceneMode.SCENE3D;
    viewer.scene.morphComplete.raiseEvent();
    expect(view.getStatus().reason).toBe("scene-mode");
    viewer.scene.morphStart.raiseEvent();
    viewer.scene.mode = Cesium.SceneMode.SCENE2D;
    viewer.scene.morphComplete.raiseEvent();
    expect(reasons).toEqual(["preparing", "scene-mode", "preparing"]);
  });

  it("releases edit preparation if a synchronous status observer removes the target", () => {
    const viewer = sharedViewer();
    const owner = fixture(false, viewer);
    const other = fixture(false, viewer);
    const target = owner.addMarker({ id: "edit", position: [120, 30], layerOrder: 1 });
    other.addMarker({ id: "other", position: [120, 30], layerOrder: 0 });
    other.getOrdering()!.onStatusChange(status => {
      if (status.reason === "suspended") viewer.entities.remove(target.getEntity());
    });
    expect(owner.startOverlayEdit("edit")).toBe(false);
    expect(other.getOrdering()!.getStatus().reason).toBe("scene-mode");
    expect(viewer.entities.values.map(entity => entity.id)).toEqual(["other"]);
  });

  it("releases the draw pause if the draw-start callback rejects preparation", () => {
    const viewer = sharedViewer();
    const service = fixture(false, viewer);
    service.addMarker({ id: "point", position: [120, 30], layerOrder: 0 });
    const draw = new DrawService(viewer);
    try {
      draw.onDrawStart(() => { throw new Error("draw preparation failed"); });
      expect(() => draw.startDrawingLine()).toThrow("draw preparation failed");
      expect(service.getOrdering()!.getStatus().reason).toBe("scene-mode");
      expect(draw.isDrawingMode()).toBe(false);
      draw.onDrawStart(() => {});
      draw.startDrawingLine();
      expect(service.getOrdering()!.getStatus().reason).toBe("suspended");
      draw.cancelDrawing();
      expect(service.getOrdering()!.getStatus().reason).toBe("scene-mode");
    } finally {
      draw.destroy();
    }
  });

  it.each(["point", "polyline"] as const)("releases the mark draw pause after %s startup fails", kind => {
    const viewer = sharedViewer();
    const service = fixture(false, viewer);
    service.addMarker({ id: "point", position: [120, 30], layerOrder: 0 });
    const reject = () => { throw new Error("mark preparation failed"); };
    const mark = new MarkService(viewer, { showToolbar: false, callbacks: {
      onDrawStart: reject, onColorChange: reject,
    } }, undefined, service);
    try {
      expect(() => mark.startDrawing(kind)).toThrow("mark preparation failed");
      expect(service.getOrdering()!.getStatus().reason).toBe("scene-mode");
    } finally {
      mark.destroy();
    }
  });

  it("dispatches one shared winner across a layered service and an old-only service", () => {
    const viewer = sharedViewer();
    const first = fixture(false, viewer);
    const second = fixture(false, viewer);
    const layeredClick = vi.fn(), nativeClick = vi.fn();
    const old = first.addRectangle({ id: "native", coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31),
      onClick: nativeClick });
    const top = second.addIcon({ id: "top", image: "icon.png", position: [120, 30], layerOrder: -4, onClick: layeredClick });
    const position = new Cesium.Cartesian2();
    const observer = vi.fn();
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const off = first.onOverlayClick(() => { throw new Error("subscriber failed"); });
    first.onOverlayClick(observer);
    clicks.forEach(click => click({ position }));
    expect(observer.mock.calls[0][0].candidates.map(({ root }: { root: Cesium.Entity }) => root))
      .toEqual([top.getEntity(), old.getEntity()]);
    expect(nativeClick).not.toHaveBeenCalled();
    expect(layeredClick).toHaveBeenCalledOnce();
    expect(warning).toHaveBeenCalled();
    off();
    warning.mockRestore();
    top.remove();
    clicks.forEach(click => click({ position }));
    expect(nativeClick).toHaveBeenCalledOnce();
    expect(observer).toHaveBeenCalledOnce();
  });

  it("uses the native owner's pick footprint regardless of which service handles the click", () => {
    const viewer = sharedViewer();
    const leader = fixture(false, viewer);
    const owner = new OverlayService(viewer, { enableHoverHandler: false, picking: { pickWidth: 9 } });
    services.push(owner);
    const callback = vi.fn();
    leader.addIcon({ id: "decorative", image: "icon.png", position: [120, 30], layerOrder: 0, selectable: false });
    const legacy = owner.addRectangle({ id: "legacy", coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), onClick: callback });
    vi.spyOn(viewer.scene, "drillPick").mockImplementation((_position, _limit, width) => width === 9 ? [{ id: legacy.getEntity() }] : []);
    const position = new Cesium.Cartesian2();
    expect(leader.pickOverlays(position).candidates.map(entry => entry.root.id)).toEqual(["legacy"]);
    expect(owner.pickOverlays(position).candidates.map(entry => entry.root.id)).toEqual(["legacy"]);
    clicks.forEach(click => click({ position }));
    expect(callback).toHaveBeenCalledOnce();
  });

  it.each([false, true])("shares nested pause tokens with the public plane session (destroy second: %s)", destroySecond => {
    const viewer = sharedViewer();
    const planes = createOverlayOrdering(viewer);
    try {
      const releaseFirst = planes.suspend();
      const first = fixture(false, viewer);
      const second = fixture(false, viewer);
      first.addIcon({ id: "first", position: [120, 30], image: "icon.png", layerOrder: 0, selectable: true });
      second.addRectangle({ id: "second", coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31),
        layerOrder: -1, selectable: true });
      const status = second.getOrdering()!;
      expect(status.getStatus().reason).toBe("suspended");
      const states: string[] = [];
      status.onStatusChange(value => states.push(value.reason));
      const releaseSecond = first.getOrdering()!.suspend();
      if (destroySecond) first.destroy();
      else releaseFirst();
      expect(status.getStatus().reason).toBe("suspended");
      expect(planes.getStatus().reason).toBe("suspended");
      expect(second.pickOverlays(new Cesium.Cartesian2()).candidates).toEqual([]);
      if (destroySecond) releaseFirst();
      else releaseSecond();
      expect(states).toEqual(["suspended", "scene-mode"]);
    } finally {
      planes.destroy();
    }
  });

  it("preserves external sources on detach and drops external registrations when their source is removed", () => {
    const viewer = sharedViewer();
    const planes = createOverlayOrdering(viewer, { unsupported: "native" });
    const first = fixture(false, viewer);
    const second = fixture(false, viewer);
    const top = first.addIcon({ id: "top", position: [120, 30], image: "icon.png", layerOrder: 0 });
    const survivor = second.addRectangle({ id: "survivor", coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31),
      layerOrder: -1 });
    const source = viewer.entities.add({ id: "external", rectangle: { coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31) } });
    const original = source.rectangle!.coordinates;
    const detach = planes.attachOrderedEntity(source, { interaction: { group: "external" } });
    first.getOrdering()!.clear();
    expect(viewer.entities.contains(top.getEntity())).toBe(true);
    expect(planes.entries.map(entry => entry.root)).toEqual([source]);
    first.destroy();
    expect(viewer.entities.contains(survivor.getEntity())).toBe(true);
    expect(viewer.entities.contains(source)).toBe(true);
    expect(source.rectangle!.coordinates).toBe(original);
    viewer.entities.remove(source);
    expect(planes.entries).toEqual([]);
    viewer.entities.add(source);
    const detachAgain = planes.attachOrderedEntity(source);
    detach();
    expect(planes.entries).toHaveLength(1);
    detachAgain();
    expect(viewer.entities.contains(source)).toBe(true);
    planes.destroy();
  });

  it("destroys a service ordering view without taking its sources or another owner's ordering", () => {
    const viewer = sharedViewer();
    const first = fixture(false, viewer);
    const second = fixture(false, viewer);
    const source = first.addIcon({ id: "first", position: [120, 30], image: "icon.png", layerOrder: 0 });
    second.addRectangle({ id: "second", coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), layerOrder: 1 });
    const view = first.getOrdering()!;
    const listener = vi.fn();
    view.onOverlayClick(listener);
    view.suspend();
    view.destroy();
    view.destroy();
    expect(() => view.suspend()).toThrow("已销毁");
    expect(() => view.clear()).toThrow("已销毁");
    expect(viewer.entities.contains(source.getEntity())).toBe(true);
    expect(second.getOrdering()!.getStatus().reason).toBe("scene-mode");
    expect(second.setOverlayOrder("second", { layerOrder: 2 })).toBe(true);
    first.addIcon({ id: "new", position: [120, 30], image: "icon.png", layerOrder: -1 });
    expect(first.getOrdering()!.entries.map(entry => entry.root.id)).toEqual(["new"]);
    clicks.forEach(click => click({ position: new Cesium.Cartesian2() }));
    expect(listener).not.toHaveBeenCalled();
  });

  it("rolls back source creation failure and preserves a different owner's reused Entity id", () => {
    const viewer = sharedViewer();
    const first = fixture(false, viewer);
    const second = fixture(false, viewer);
    const options = { id: "same", position: [120, 30] as [number, number], image: "icon.png", layerOrder: 0 };
    const add = viewer.entities.add.bind(viewer.entities);
    vi.spyOn(viewer.entities, "add").mockImplementationOnce(entity => {
      add(entity);
      throw new Error("source registration failed");
    });
    expect(() => first.addIcon(options)).toThrow("source registration failed");
    expect(viewer.entities.getById("same")).toBeUndefined();
    const removed = first.addIcon(options);
    viewer.entities.remove(removed.getEntity());
    const replacement = second.addIcon(options);
    first.destroy();
    expect(viewer.entities.getById("same")).toBe(replacement.getEntity());
    expect(second.getOrdering()!.entries.map(entry => entry.root.id)).toEqual(["same"]);
  });
  it.each([0, -2])("automatically orders both Ring lines as one root at layer %s", layerOrder => {
    const service = fixture();
    const ring = service.addRing({ position: [120, 30], radius: 100, layerOrder, selectable: true,
      interaction: { group: "ring", priority: -100 } });
    const icon = service.addIcon({ position: [120, 30], image: "icon.png", layerOrder: layerOrder - 1,
      selectable: true, pickPriority: 50, interaction: { group: "icon", priority: 100 } });
    expect(service.getOverlay(ring.id)).toBe(ring);
    expect(service.getOrdering()!.getStatus().objects!.find(value => value.id === ring.id)?.reasons).toEqual([]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root))
      .toEqual([ring.getEntity(), icon.getEntity()]);
  });
  it.each([0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER])("rejects invalid Ring layer %s before registration", layerOrder => {
    const service = fixture();
    expect(() => service.addRing({ id: "ring", position: [120, 30], radius: 100, layerOrder })).toThrow(RangeError);
    expect(service.getAllOverlayIds()).toEqual([]);
    expect(service.getOrdering()).toBeUndefined();
    expect(service.addRing({ id: "ring", position: [120, 30], radius: 100, layerOrder: 0 }).getMembers()).toHaveLength(2);
  });

  it.each([{}, { selectable: false, onClick: () => {} }, { selectable: true }, { onClick: () => {} }, { clickHighlight: false }])(
    "retains original Ring click eligibility %j with a legacy ordering session", eligibility => {
      const service = fixture(true);
      const options = { position: [120, 30] as [number, number], radius: 100, ...eligibility };
      const legacy = service.addRing(options);
      const ordered = service.addRing({ ...options, layerOrder: -1 });
      const candidates = service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root);
      const selectable = eligibility.selectable ?? ("onClick" in eligibility || "clickHighlight" in eligibility);
      expect(candidates).toEqual(selectable ? [ordered.getEntity(), legacy.getEntity()] : []);
      expect(service.getOrdering()!.getStatus().objects!.find(value => value.id === ordered.id)?.reasons).toEqual([]);
    });

  it("keeps a Ring intact when a child cannot be added and releases removed child properties", () => {
    const service = fixture();
    const ring = service.addRing({ position: [120, 30], radius: 100, color: "red", layerOrder: 0, showInnerLine: false });
    const root = ring.getEntity(), collection = root.entityCollection!;
    const unsubscribe = collection.collectionChanged.addEventListener((_collection, added) => {
      if (added.some(entity => entity.parent === root)) throw new Error("child creation rejected");
    });
    try {
      expect(() => ring.update({ showInnerLine: true, radius: 200 })).toThrow("child creation rejected");
      expect(ring.getRadius()).toBe(100);
      expect(collection.values).toEqual([root]);
    } finally {
      unsubscribe();
    }

    ring.setRadius(150);
    const positions = root.polyline!.positions!;
    const subscriptions = positions.definitionChanged.numberOfListeners;
    for (let i = 0; i < 3; i++) {
      ring.update({ showInnerLine: true });
      ring.update({ showInnerLine: false });
    }
    expect(positions.definitionChanged.numberOfListeners).toBe(subscriptions);
    ring.update({ color: undefined, radius: undefined });
    ring.update({ glowPower: 0.6, segments: 48 });
    const time = Cesium.JulianDate.now();
    expect(root.polyline!.material!.getValue(time).color).toEqual(Cesium.Color.RED);
    expect(root.polyline!.positions!.getValue(time)).toHaveLength(49);
    expect(ring.getRadius()).toBe(150);
  });

  it("cleans the ordered Ring and child when its source Entity is removed externally", () => {
    const service = fixture();
    const ring = service.addRing({ position: [120, 30], radius: 100, layerOrder: 0, selectable: true });
    const root = ring.getEntity(), collection = root.entityCollection!;
    collection.remove(root);
    expect(service.getOverlay(ring.id)).toBeUndefined();
    expect(ring.getMembers()).toEqual([]);
    expect(collection.values).toEqual([]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates).toEqual([]);
    ring.remove();
  });

  it.each([0, -2])("registers both thick Rectangle members under one eligible root at layer %s", layerOrder => {
    const service = fixture();
    const rectangle = service.addRectangle({ coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31),
      outlineWidth: 8, layerOrder, selectable: true, interaction: { group: "rectangle", priority: -100 } });
    const icon = service.addIcon({ position: [120, 30], image: "icon.png", layerOrder: layerOrder - 1,
      selectable: true, pickPriority: 50, interaction: { group: "icon", priority: 100 } });
    const root = rectangle.getEntity();
    expect(service.getOverlay(rectangle.id)).toBe(rectangle);
    expect(service.getOrdering()!.getStatus().objects!.find(value => value.id === rectangle.id)!.reasons).toEqual([]);
    expect(service.getOrdering()!.entries.filter(value => value.root === root)).toHaveLength(2);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([root, icon.getEntity()]);
  });
  it("updates both Rectangle members and switches styles without losing coordinates or fill", () => {
    const service = fixture();
    const coordinates = Cesium.Rectangle.fromDegrees(120, 30, 121, 31);
    const rectangle = service.addRectangle({ coordinates, material: "red", outlineColor: "yellow", outlineWidth: 8,
      height: 20, clampToGround: false, layerOrder: 0 });
    const root = rectangle.getEntity(), fill = rectangle.getMembers()[1];
    rectangle.update({ material: "lime" });
    rectangle.update({ outlineWidth: 16, height: 45, extrudedHeight: 28 });
    expect(rectangle.getMembers()[1]).toBe(fill);
    expect(fill.rectangle!.coordinates!.getValue().west).toBeGreaterThan(coordinates.west + 2e-6);
    expect(fill.rectangle!.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.LIME);
    expect(fill.rectangle!.height!.getValue()).toBeCloseTo(45.1);
    expect(root.polygon!.height!.getValue()).toBeCloseTo(45.1);
    expect(fill.rectangle!.extrudedHeight!.getValue()).toBe(28);
    const moved = Cesium.Rectangle.fromDegrees(122, 32, 123, 33);
    rectangle.setCoordinates(moved);
    rectangle.update({ outline: false });
    expect(rectangle.getMembers()).toEqual([root]);
    expect(root.polygon).toBeUndefined();
    expect(root.rectangle!.coordinates!.getValue()).toEqual(moved);
    expect(root.rectangle!.outline!.getValue()).toBe(false);
    expect(root.rectangle!.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.LIME);
    expect(fill.entityCollection!.contains(fill)).toBe(false);
    rectangle.update({ outline: true });
    expect(rectangle.getMembers()).toHaveLength(2);
    expect(rectangle.getCoordinates()).toEqual(moved);
    rectangle.update({ outlineWidth: 1 });
    expect(rectangle.getMembers()).toEqual([root]);
    expect(root.polygon).toBeUndefined();
    rectangle.remove();
    rectangle.remove();
    expect(service.getAllOverlayIds()).toEqual([]);
    expect(service.getOrdering()!.entries).toEqual([]);
  });
  it.each([0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])("rejects a thick Rectangle at invalid layer %s before creating either entity", layerOrder => {
    const service = fixture();
    const coordinates = Cesium.Rectangle.fromDegrees(120, 30, 121, 31);
    const anchor = service.addRectangle({ id: "anchor", coordinates });
    const collection = anchor.getEntity().entityCollection!;
    expect(() => service.addRectangle({ id: "invalid", coordinates, outlineWidth: 8, layerOrder })).toThrow(RangeError);
    expect(service.getAllOverlayIds()).toEqual(["anchor"]);
    expect(collection.values).toEqual([anchor.getEntity()]);
    expect(service.getOrdering()).toBeUndefined();
  });
  it.each([{}, { selectable: false }, { selectable: true }, { onClick: () => {} }, { clickHighlight: false }])(
    "preserves thick Rectangle interaction eligibility %j", eligibility => {
      const service = fixture(true);
      const options = { coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), outlineWidth: 8, ...eligibility };
      const legacy = service.addRectangle(options);
      const ordered = service.addRectangle({ ...options, layerOrder: -1 });
      const roots = service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root);
      expect(roots.includes(ordered.getEntity())).toBe(roots.includes(legacy.getEntity()));
      if (roots.length) expect(roots).toEqual([ordered.getEntity(), legacy.getEntity()]);
    });
  it("reports Rectangle options that the ordered Entity geometry cannot apply", () => {
    const service = fixture();
    service.addRectangle({ coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), outlineWidth: 8, layerOrder: 0,
      renderMode: "primitive", heightReference: Cesium.HeightReference.NONE });
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual([
      "unsupported-property:rectangle.renderMode", "unsupported-property:rectangle.heightReference",
    ]);
  });
  it("keeps the selected Rectangle and original style when a synchronous fill creation fails", () => {
    const service = fixture();
    const coordinates = Cesium.Rectangle.fromDegrees(120, 30, 121, 31);
    const rectangle = service.addRectangle({ coordinates, layerOrder: 0, material: "red", outlineWidth: 1,
      selectable: true, selectionHighlight: { color: "magenta", fillAlpha: 1 } });
    service.selectOverlay(rectangle.id);
    const root = rectangle.getEntity(), graphics = root.rectangle;
    const failure = vi.spyOn(root.entityCollection!, "add").mockImplementationOnce(() => { throw new Error("fill creation failed"); });
    try {
      expect(() => rectangle.update({ outlineWidth: 8, material: "white" })).toThrow("fill creation failed");
    } finally {
      failure.mockRestore();
    }
    expect(rectangle.getMembers()).toEqual([root]);
    expect(root.rectangle).toBe(graphics);
    expect(root.polygon).toBeUndefined();
    expect(service.getSelectedOverlayId()).toBe(rectangle.id);
    service.clearSelection();
    rectangle.update({ outlineWidth: 8 });
    expect(rectangle.getMembers()[1].rectangle!.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.RED);
  });
  it("preserves changes made to the original RectangleGraphics across a compatible style switch", () => {
    const service = fixture();
    const rectangle = service.addRectangle({ coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), layerOrder: 0 });
    const graphics = rectangle.getEntity().rectangle!;
    const moved = Cesium.Rectangle.fromDegrees(123, 32, 124, 33);
    const material = new Cesium.ColorMaterialProperty(Cesium.Color.LIME);
    graphics.coordinates = new Cesium.ConstantProperty(moved);
    graphics.material = material;
    graphics.height = new Cesium.ConstantProperty(123);
    graphics.heightReference = new Cesium.ConstantProperty(Cesium.HeightReference.NONE);
    graphics.rotation = new Cesium.ConstantProperty(Math.PI / 4);
    expect(() => rectangle.update({ outlineWidth: 8 })).toThrow("rectangle.rotation");
    expect(rectangle.getMembers()).toHaveLength(1);
    expect(graphics.rotation.getValue()).toBe(Math.PI / 4);
    graphics.rotation = undefined;
    rectangle.update({ outlineWidth: 8 });
    expect(rectangle.getCoordinates()).toEqual(moved);
    expect(rectangle.getMembers()[1].rectangle!.material).toBe(material);
    expect(rectangle.getEntity().polygon!.height!.getValue()).toBe(123);
    expect(rectangle.getMembers()[1].rectangle!.heightReference!.getValue()).toBe(Cesium.HeightReference.NONE);
    rectangle.update({ outlineWidth: 1 });
    expect(rectangle.getCoordinates()).toEqual(moved);
    expect(rectangle.getEntity().rectangle!.material).toBe(material);
    expect(rectangle.getEntity().rectangle!.height!.getValue()).toBe(123);
  });
  it("releases retired Rectangle fill subscriptions when switching shape repeatedly", () => {
    const service = fixture();
    const material = new Cesium.ColorMaterialProperty(Cesium.Color.RED);
    const rectangle = service.addRectangle({ coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), layerOrder: 0, material });
    const initialListeners = material.definitionChanged.numberOfListeners;
    for (const outlineWidth of [8, 1, 12, 1, 18, 1]) rectangle.update({ outlineWidth });
    expect(material.definitionChanged.numberOfListeners).toBe(initialListeners);
  });
  it("leaves Rectangle graphics used by another entity intact after switching shape", () => {
    const service = fixture();
    const material = new Cesium.ColorMaterialProperty(Cesium.Color.RED);
    const rectangle = service.addRectangle({ coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), layerOrder: 0, material });
    const other = new Cesium.Entity({ rectangle: rectangle.getEntity().rectangle });
    rectangle.update({ outlineWidth: 8 });
    expect(other.rectangle!.material).toBe(material);
  });
  it.each([1, 8])("does not retain material subscribers on repeated Rectangle coordinate updates at width %s", outlineWidth => {
    const service = fixture();
    const material = new Cesium.ColorMaterialProperty(Cesium.Color.RED);
    const rectangle = service.addRectangle({ coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), layerOrder: 0,
      outlineWidth, material });
    const initialListeners = material.definitionChanged.numberOfListeners;
    for (let index = 0; index < 5; index++) {
      rectangle.setCoordinates(Cesium.Rectangle.fromDegrees(120 + index, 30, 121 + index, 31));
    }
    expect(material.definitionChanged.numberOfListeners).toBe(initialListeners);
  });
  it.each([false, true])("preserves the complete Entity Circle when synchronous rebuild fails, selected=%s", selected => {
    const service = fixture();
    const circle = service.addCircle({ position: [120, 30], radius: 100, renderMode: "entity", layerOrder: 0,
      outlineWidth: 1, material: "red", selectable: true, selectionHighlight: { color: "magenta", fillAlpha: 1 } });
    if (selected) service.selectOverlay(circle.id);
    const root = circle.getEntity(), ellipse = root.ellipse;
    expect(() => circle.update({ outlineWidth: 10, position: undefined })).toThrow();
    expect(circle.getEntity()).toBe(root);
    expect(root.ellipse).toBe(ellipse);
    expect(root.polygon).toBeUndefined();
    expect(circle.getMembers()).toEqual([root]);
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual([]);
    if (selected) service.clearSelection();
    expect(root.ellipse!.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.RED);
    circle.setRadius(120);
    expect(root.ellipse!.semiMajorAxis!.getValue()).toBe(120);
  });
  it.each(["entity", "primitive", "auto"] as const)("reports ordered Circle backend selection for %s", renderMode => {
    const service = fixture(true);
    const circle = service.addCircle({ position: [120, 30], radius: 100, layerOrder: -1,
      renderMode, outlineWidth: 8, material: "red", selectable: true });
    const root = circle.getEntity();
    const state = () => service.getOrdering()!.getStatus().objects!.find(object => object.id === circle.id)!;
    expect(state().backend).toEqual({ requested: renderMode, selected: renderMode === "entity" ? "entity" : "primitive",
      effective: "entity", reasons: renderMode === "entity" ? [] : ["native-scene"] });
    expect(service.getOverlay(circle.id)).toBe(circle);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(candidate => candidate.root)).toEqual([root]);
    circle.setPosition([120, 30, 125]);
    circle.update({ clampToGround: false });
    expect(circle.getPosition()?.[0]).toBeCloseTo(120);
    expect(circle.getPosition()?.[1]).toBeCloseTo(30);
    expect(circle.getMembers()[1].ellipse?.height?.getValue()).toBeCloseTo(125.1);
    expect(state().backend).toMatchObject({ selected: "entity", effective: "entity",
      reasons: renderMode === "entity" ? [] : ["height-or-clamp"] });
  });

  it.each(["add", "remove"])("rolls back an ordered Circle when its fill %s listener throws", operation => {
    const service = fixture();
    const circle = service.addCircle({ id: "circle", position: [120, 30], radius: 100, renderMode: "primitive",
      layerOrder: 0, material: "red", outlineWidth: 8, outline: operation === "remove", selectable: true });
    const original = [...circle.getMembers()];
    const collection = circle.getEntity().entityCollection!;
    const unsubscribe = collection.collectionChanged.addEventListener((_collection, added, removed) => {
      if ((operation === "add" ? added : removed).some(entity => entity !== circle.getEntity())) {
        throw new Error("fill mutation rejected");
      }
    });
    try {
      expect(() => circle.update({ outline: operation === "add", material: "blue" })).toThrow("fill mutation rejected");
      expect(circle.getMembers()).toEqual(original);
      expect(collection.values).toEqual(expect.arrayContaining(original));
      expect(collection.values).toHaveLength(original.length);
      expect(original.at(-1)!.ellipse?.material?.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.RED);
    } finally {
      unsubscribe();
    }
  });

  it("reports the existing Entity Circle segments limitation instead of claiming it is applied", () => {
    const service = fixture();
    service.addCircle({ position: [120, 30], radius: 100, renderMode: "entity", layerOrder: 0, segments: 64 });
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["unsupported-property:circle.segments"]);
  });
  it.each(["primitive", "auto"] as const)("reports Circle segments and native-outline limits for %s", renderMode => {
    const service = fixture();
    const circle = service.addCircle({ position: [120, 30], radius: 100, layerOrder: 0, renderMode, segments: 16 });
    const state = () => service.getOrdering()!.getStatus().objects![0];
    expect(state()).toMatchObject({ phase: "fallback", reasons: ["unsupported-property:circle.segments"],
      backend: { requested: renderMode, selected: "entity", reasons: ["height-or-clamp", "native-outline"] } });
    circle.update({ segments: undefined, outlineWidth: 8 });
    expect(state()).toMatchObject({ reasons: [], backend: { requested: renderMode, selected: "primitive" } });
    circle.update({ outlineWidth: 1 });
    expect(state().backend).toMatchObject({ requested: renderMode, selected: "entity",
      reasons: ["height-or-clamp", "native-outline"] });
  });
  it("reports the current ordered Circle center after switching to a thick border", () => {
    const service = fixture();
    const circle = service.addCircle({ position: [120, 30], radius: 100, layerOrder: 0, renderMode: "primitive" });
    circle.update({ outlineWidth: 8 });
    circle.setPosition([121, 31]);
    expect(circle.getPosition()?.[0]).toBeCloseTo(121);
    expect(circle.getPosition()?.[1]).toBeCloseTo(31);
    expect(circle.getEntity().position).toBeUndefined();
  });
  it("rejects duplicate ordered Circle ids without creating another fill", () => {
    const service = fixture();
    const options = { id: "circle", position: [120, 30] as [number, number], radius: 100, layerOrder: 0, outlineWidth: 8 };
    const circle = service.addCircle(options);
    expect(() => service.addCircle(options)).toThrow(/duplicate overlay id/);
    expect(circle.getEntity().entityCollection!.values).toHaveLength(2);
    expect(service.getOverlay(circle.id)).toBe(circle);
  });
  it("keeps new Circle fill members in the existing selection kernel", () => {
    const service = fixture();
    const circle = service.addCircle({ position: [120, 30], radius: 100, renderMode: "entity", layerOrder: 0,
      material: "red", outlineColor: "yellow", outlineWidth: 1, selectable: true, selectionHighlight: { color: "magenta", fillAlpha: 0.2 } });
    service.selectOverlay(circle.id);
    circle.update({ outlineWidth: 8 });
    expect(circle.getEntity().polygon!.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.MAGENTA.withAlpha(0.2));
    const fill = circle.getMembers()[1].ellipse!;
    expect(fill.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.MAGENTA.withAlpha(0.2));
    service.clearSelection();
    expect(circle.getEntity().polygon!.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.YELLOW);
    expect(fill.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.RED);
    circle.setVisible(false);
    expect(circle.getMembers().every(member => member.show === false)).toBe(true);
  });
  it.each([false, true])("normalizes Entity Circle hits with legacy ordering %s", legacy => {
    const service = fixture(legacy);
    const circle = service.addCircle({ position: [120, 30], radius: 100, renderMode: "entity", outlineWidth: 8,
      layerOrder: -1, selectable: true, interaction: { group: "circle", priority: -999 } });
    service.addIcon({ position: [120, 30], image: "icon.png", layerOrder: -2, selectable: true,
      interaction: { group: "icon", priority: 999 } });
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates[0].root).toBe(circle.getEntity());
    expect(service.getOrdering()!.getStatus().objects!.find(value => value.id === circle.id)!.reasons).toEqual([]);
  });
  it.each([0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER])("rejects invalid Circle layer %s without members", layerOrder => {
    const service = fixture();
    expect(() => service.addCircle({ position: [120, 30], radius: 100, renderMode: "entity", outlineWidth: 8, layerOrder })).toThrow(RangeError);
    expect(service.getAllOverlayIds()).toEqual([]);
    expect(service.getOrdering()).toBeUndefined();
  });
  it.each([{}, { selectable: false }, { selectable: true }, { onClick: () => {} }, { clickHighlight: false }])(
    "preserves Circle interaction eligibility %j", eligibility => {
      const service = fixture();
      const options = { position: [120, 30] as [number, number], radius: 100, renderMode: "entity" as const, ...eligibility };
      const old = service.addCircle(options), circle = service.addCircle({ ...options, layerOrder: 0 });
      const roots = service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root);
      expect(roots.includes(circle.getEntity())).toBe(roots.includes(old.getEntity()));
    });
  it.each(["circle", "rectangle"] as const)("releases the %s fill when the root is removed during a thickness change", kind => {
    const service = fixture();
    const overlay = kind === "circle"
      ? service.addCircle({ id: kind, position: [120, 30], radius: 100, renderMode: "entity", outline: false, layerOrder: 0 })
      : service.addRectangle({ id: kind, coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), outline: false, layerOrder: 0 });
    const root = overlay.getEntity();
    const collection = root.entityCollection!;
    let fill: Cesium.Entity | undefined;
    const stop = collection.collectionChanged.addEventListener((_collection, added) => {
      if (fill || !added.length) return;
      fill = added[0];
      collection.remove(root);
    });
    try {
      expect(() => overlay.update({ outline: true, outlineWidth: 8 })).toThrow(/source was removed/);
      expect(fill).toBeDefined();
      expect(collection.contains(fill!)).toBe(false);
      expect(service.getOverlay(kind)).toBeUndefined();
    } finally {
      stop();
    }
  });
  it("reports unsupported Circle material and source removal", () => {
    const service = fixture();
    const circle = service.addCircle({ position: [120, 30], radius: 100, renderMode: "entity", layerOrder: 0,
      material: new Cesium.ImageMaterialProperty({ image: "texture.png" }) });
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["unsupported-material:circle.material"]);
    circle.getEntity().entityCollection!.remove(circle.getEntity());
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["source-removed"]);
  });
  it("updates ordered Circle radius, center and boundary while retaining its root and current options", () => {
    const service = fixture();
    const circle = service.addCircle({ position: [120, 30, 123], radius: 100, clampToGround: false,
      renderMode: "entity", outlineWidth: 8, material: "red", outlineColor: "yellow", layerOrder: -2, selectable: true });
    const root = circle.getEntity(), inner = circle.getMembers()[1];
    circle.setRadius(120);
    circle.setPosition([121, 31, 456]);
    circle.update({ material: "lime" });
    expect(circle.getEntity()).toBe(root);
    expect(circle.getMembers()[1]).toBe(inner);
    expect(inner.ellipse!.semiMajorAxis!.getValue()).toBe(112);
    expect(inner.ellipse!.height!.getValue()).toBeCloseTo(456.1);
    expect(inner.ellipse!.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.LIME);
    circle.update({ outlineWidth: 1 });
    expect(circle.getMembers()).toEqual([root]);
    expect(root.polygon).toBeUndefined();
    expect(root.ellipse!.semiMajorAxis!.getValue()).toBe(120);
    circle.update({ outlineWidth: 10 });
    expect(circle.getMembers()).toHaveLength(2);
    expect(service.getOrdering()!.entries.map(value => value.layerOrder)).toEqual([-2, -2]);
    circle.update({ outline: false });
    expect(circle.getMembers()).toEqual([root]);
    circle.update({ outline: true });
    expect(circle.getMembers()).toHaveLength(2);
    circle.remove(); circle.remove();
    expect(service.getAllOverlayIds()).toEqual([]);
    expect(service.getOrdering()!.entries).toEqual([]);
  });
  it.each([1, 8])("registers Entity Circle fill and boundary width %s through the original entry", outlineWidth => {
    const service = fixture();
    const circle = service.addCircle({ position: [120, 30, 123], radius: 100, renderMode: "entity",
      outlineWidth, layerOrder: 0, selectable: true });
    expect(service.getOverlay(circle.id)).toBe(circle);
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual([]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([circle.getEntity()]);
  });
  it("keeps selected Polygon replacement members in the existing highlight kernel", () => {
    const service = fixture();
    const polygon = service.addPolygon({ positions: [[120, 30], [121, 30], [121, 31]], renderMode: "entity",
      layerOrder: 0, outlineWidth: 1, outlineColor: "yellow", selectable: true, selectionHighlight: { color: "magenta" } });
    service.selectOverlay(polygon.id);
    polygon.update({ outlineWidth: 10 });
    const border = polygon.getMembers()[1].polyline!;
    expect(border.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.MAGENTA.withAlpha(0.95));
    expect(border.width!.getValue()).toBe(11);
    service.clearSelection();
    expect(border.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.YELLOW);
    expect(border.width!.getValue()).toBe(10);
  });
  it.each([0, -3])("keeps Entity Polygon geometry, material and hierarchy at layer %s", layerOrder => {
    const service = fixture();
    const material = new Cesium.GridMaterialProperty({ color: Cesium.Color.RED });
    const polygon = service.addPolygon({ positions: [[120, 30, 123], [121, 30, 456], [121, 31, 789]],
      material, renderMode: "entity", layerOrder, outlineWidth: 1, extrudedHeight: 20,
      heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, selectable: true });
    const root = polygon.getEntity(), graphics = root.polygon!;
    expect(graphics.material).toBe(material);
    expect(graphics.extrudedHeight!.getValue()).toBe(20);
    expect(graphics.heightReference!.getValue()).toBe(Cesium.HeightReference.RELATIVE_TO_GROUND);
    const hole = new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray([120.2, 30.2, 120.3, 30.2, 120.3, 30.3]));
    const hierarchy = new Cesium.ConstantProperty(new Cesium.PolygonHierarchy(graphics.hierarchy!.getValue().positions, [hole]));
    graphics.hierarchy = hierarchy;
    service.setOverlayOrder(polygon.id, { layerOrder: 2, pickPriority: 9 });
    expect(root.polygon).toBe(graphics);
    expect(graphics.hierarchy).toBe(hierarchy);
    expect(graphics.hierarchy!.getValue().holes[0]).toBe(hole);
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual([]);
  });
  it.each(["entity", "primitive", "auto"] as const)(
    "reports Polygon backend selection and native fallback for %s through the public session",
    renderMode => {
      const service = fixture(true);
      const polygon = service.addPolygon({ positions: [[120, 30], [121, 30], [121, 31]],
        material: Cesium.Color.RED.withAlpha(0.5), outlineWidth: 8, renderMode, layerOrder: -1, selectable: true });
      const root = polygon.getEntity();
      const state = () => service.getOrdering()!.getStatus().objects!.find(object => object.id === polygon.id)!;
      expect(state().backend).toEqual({ requested: renderMode, selected: renderMode === "entity" ? "entity" : "primitive",
        effective: "entity", reasons: renderMode === "entity" ? [] : ["native-scene"] });
      expect(service.getOverlay(polygon.id)).toBe(polygon);
      if (renderMode !== "entity") expect(polygon.getStyle()).toMatchObject({ renderMode, material: Cesium.Color.RED.withAlpha(0.5) });
      expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(candidate => candidate.root)).toEqual([root]);
      polygon.update({ extrudedHeight: 35 });
      expect(state().backend).toMatchObject({ requested: renderMode, selected: "entity", effective: "entity",
        reasons: renderMode === "entity" ? [] : ["extruded-height"] });
      expect(root.polygon?.extrudedHeight?.getValue()).toBe(35);
    },
  );
  it.each(["add", "remove"])("rolls back a Polygon when its border %s listener throws", operation => {
    const service = fixture();
    const polygon = service.addPolygon({ id: "polygon", positions: [[120, 30], [121, 30], [121, 31]],
      renderMode: "primitive", layerOrder: 0, material: "red", outlineWidth: 8, outline: operation === "remove", selectable: true });
    const original = [...polygon.getMembers()];
    const collection = polygon.getEntity().entityCollection!;
    const unsubscribe = collection.collectionChanged.addEventListener((_collection, added, removed) => {
      if ((operation === "add" ? added : removed).some(entity => entity.polyline)) throw new Error("border mutation rejected");
    });
    try {
      expect(() => polygon.update({ outline: operation === "add", material: "blue" })).toThrow("border mutation rejected");
      expect(polygon.getMembers()).toEqual(original);
      expect(collection.values).toEqual(original);
      expect(polygon.getStyle().material).toBe("red");
    } finally {
      unsubscribe();
    }
  });
  it("rejects duplicate ordered Polygon ids without touching existing members", () => {
    const service = fixture();
    const options = { id: "polygon", positions: [[120, 30], [121, 30], [121, 31]] as [number, number][],
      renderMode: "primitive" as const, layerOrder: 0, outlineWidth: 8 };
    const polygon = service.addPolygon(options);
    expect(() => service.addPolygon(options)).toThrow(/duplicate overlay id/);
    expect(service.getOverlay(polygon.id)).toBe(polygon);
    expect(polygon.getEntity().entityCollection!.values).toHaveLength(2);
  });
  it.each([0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER])("rejects invalid Polygon layer %s before creating members", layerOrder => {
    const service = fixture();
    expect(() => service.addPolygon({ positions: [[120, 30], [121, 30], [121, 31]],
      outlineWidth: 8, renderMode: "entity", layerOrder })).toThrow(RangeError);
    expect(service.getAllOverlayIds()).toEqual([]);
    expect(service.getOrdering()).toBeUndefined();
  });
  it.each([{}, { selectable: false }, { selectable: true }, { onClick: () => {} }, { clickHighlight: false }])(
    "preserves Polygon selection eligibility: %j", eligibility => {
      const service = fixture();
      const options = { positions: [[120, 30], [121, 30], [121, 31]] as [number, number][], renderMode: "entity" as const, ...eligibility };
      const old = service.addPolygon(options), polygon = service.addPolygon({ ...options, layerOrder: -1 });
      const roots = service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root);
      expect(roots.includes(polygon.getEntity())).toBe(roots.includes(old.getEntity()));
    });
  it("reports unsupported Polygon material and source removal without claiming a guarantee", () => {
    const service = fixture();
    const polygon = service.addPolygon({ positions: [[120, 30], [121, 30], [121, 31]], renderMode: "entity", layerOrder: 0,
      material: new Cesium.ImageMaterialProperty({ image: "texture.png" }) });
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["unsupported-material:polygon.material"]);
    polygon.getEntity().entityCollection!.remove(polygon.getEntity());
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["source-removed"]);
  });
  it("does not advertise effective Entity Polygon ordering outside its supported scene", () => {
    const service = fixture();
    const polygon = service.addPolygon({ positions: [[120, 30], [121, 30], [121, 31]], renderMode: "entity", layerOrder: 0 });
    service.setOverlayOrder(polygon.id, { layerOrder: -2 });
    const state = service.getOrdering()!.getStatus().objects![0];
    expect(state.phase).toBe("fallback");
    expect(state.effective).toBeUndefined();
  });
  it("synchronizes Entity Polygon border membership across outline and width changes", () => {
    const service = fixture();
    const polygon = service.addPolygon({ id: "polygon", positions: [[120, 30], [121, 30], [121, 31]],
      renderMode: "entity", outlineWidth: 6, layerOrder: -1, selectable: true });
    polygon.update({ outline: false });
    expect(polygon.getMembers()).toHaveLength(1);
    expect(service.getOrdering()!.entries).toHaveLength(1);
    polygon.update({ outline: true });
    expect(polygon.getMembers()).toHaveLength(2);
    const border = polygon.getMembers()[1];
    polygon.update({ outlineWidth: 1 });
    expect(polygon.getMembers()).toHaveLength(1);
    polygon.update({ outlineWidth: 8 });
    expect(polygon.getMembers()).toHaveLength(2);
    expect(polygon.getMembers()[1]).not.toBe(border);
    polygon.setPositions([[122, 32], [123, 32], [123, 33]]);
    const positions = polygon.getMembers()[1].polyline!.positions!.getValue();
    expect(Cesium.Math.toDegrees(Cesium.Cartographic.fromCartesian(positions[0]).longitude)).toBeCloseTo(122);
    expect(positions[0]).toEqual(positions.at(-1));
    service.setOverlayOrder(polygon.id, { layerOrder: 3 });
    expect(service.getOrdering()!.entries.map(value => value.layerOrder)).toEqual([3, 3]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([polygon.getEntity()]);
  });
  it.each([false, true])("registers Entity Polygon and normalizes fill/border hits with legacy session %s", legacy => {
    const service = fixture(legacy);
    const polygon = service.addPolygon({ id: "polygon", positions: [[120, 30], [121, 30], [121, 31]],
      renderMode: "entity", outlineWidth: 6, layerOrder: 0, selectable: true });
    expect(service.getOverlay("polygon")).toBe(polygon);
    expect(polygon.getMembers()).toHaveLength(2);
    expect(service.getOrdering()!.getStatus().objects?.find(value => value.id === polygon.id)?.reasons).toEqual([]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([polygon.getEntity()]);
    polygon.remove(); polygon.remove();
    expect(service.getOrdering()!.entries).toEqual([]);
  });
  it.each([false, true])("registers Polyline at layer zero with legacy session %s", legacy => {
    const service = fixture(legacy);
    const line = service.addPolyline({ id: "line", positions: [[120, 30], [121, 31]], layerOrder: 0, selectable: true });
    expect(service.getOverlay("line")).toBe(line);
    expect(service.getOrdering()!.getStatus().objects?.find(value => value.id === line.id)?.reasons).toEqual([]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([line.getEntity()]);
    line.remove(); line.remove();
    expect(service.getOrdering()!.entries).toEqual([]);
  });
  it.each([0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER])("rejects invalid Polyline layer %s without residue", layerOrder => {
    const service = fixture();
    expect(() => service.addPolyline({ positions: [[120, 30], [121, 31]], layerOrder })).toThrow(RangeError);
    expect(service.getAllOverlayIds()).toEqual([]);
    expect(service.getOrdering()).toBeUndefined();
  });
  it.each([{}, { selectable: false }, { selectable: true }, { onClick: () => {} }, { clickHighlight: false }])(
    "preserves Polyline selection eligibility: %j", eligibility => {
      const service = fixture();
      const options = { positions: [[120, 30], [121, 31]] as [number, number][], ...eligibility };
      const old = service.addPolyline(options);
      const line = service.addPolyline({ ...options, layerOrder: -1 });
      const roots = service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root);
      expect(roots.includes(line.getEntity())).toBe(roots.includes(old.getEntity()));
    });
  it("preserves Polyline material, coordinate height and update semantics", () => {
    const service = fixture();
    const material = new Cesium.PolylineDashMaterialProperty({ color: Cesium.Color.RED });
    const line = service.addPolyline({ positions: [[120, 30, 123], [121, 31, 456]], material, layerOrder: -1 });
    const graphics = line.getEntity().polyline!;
    expect(graphics.material).toBe(material);
    expect(graphics.width!.getValue()).toBe(2);
    expect(graphics.clampToGround!.getValue()).toBe(false);
    expect(Cesium.Cartographic.fromCartesian(graphics.positions!.getValue()[0]).height).toBeCloseTo(123);
    line.update({ width: 6, color: "blue" });
    expect(line.getEntity().polyline).toBe(graphics);
    expect(graphics.width!.getValue()).toBe(6);
    expect(graphics.material!.getValue(Cesium.JulianDate.now()).color).toEqual(Cesium.Color.BLUE);
    line.getEntity().point = new Cesium.PointGraphics();
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["extra-graphics"]);
    line.getEntity().entityCollection!.remove(line.getEntity());
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["source-removed"]);
  });
  it("reports Polyline materials whose resources cannot be prepared by the line adapter", () => {
    const service = fixture();
    const line = service.addPolyline({ positions: [[120, 30], [121, 31]], layerOrder: 0,
      material: new Cesium.ImageMaterialProperty({ image: "texture.png" }) });
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["unsupported-material:polyline.material"]);
    expect(line.getEntity().polyline!.material).toBeInstanceOf(Cesium.ImageMaterialProperty);
  });
  it("does not advertise effective Polyline ordering in a native scene", () => {
    const service = fixture();
    const line = service.addPolyline({ positions: [[120, 30], [121, 31]], layerOrder: 0 });
    service.setOverlayOrder(line.id, { layerOrder: 1 });
    const state = service.getOrdering()!.getStatus().objects![0];
    expect(state.phase).toBe("fallback");
    expect(state.effective).toBeUndefined();
  });
  it.each([false, true])("registers a label at layer zero with legacy session %s", legacy => {
    const service = fixture(legacy);
    const label = service.addLabel({ id: "label", position: [120, 30], text: "Label", layerOrder: 0, selectable: true });
    expect(service.getOverlay("label")).toBe(label);
    expect(service.getOrdering()!.getStatus().objects?.find(value => value.id === label.id)?.reasons).toEqual([]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([label.getEntity()]);
    label.remove();
    label.remove();
    expect(service.getOrdering()!.entries).toEqual([]);
  });

  it.each([0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER])("rejects invalid label layer %s without residue", layerOrder => {
    const service = fixture();
    expect(() => service.addLabel({ id: "invalid", position: [120, 30], text: "Label", layerOrder })).toThrow(RangeError);
    expect(service.getAllOverlayIds()).toEqual([]);
    expect(service.getOrdering()).toBeUndefined();
  });

  it.each([{}, { selectable: false }, { selectable: true }, { onClick: () => {} }, { clickHighlight: false }])(
    "preserves label selection eligibility when opting in: %j", eligibility => {
      const service = fixture();
      const options = { position: [120, 30] as [number, number], text: "Label", ...eligibility };
      const legacy = service.addLabel(options);
      const layered = service.addLabel({ ...options, layerOrder: 0 });
      const roots = service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root);
      expect(roots.includes(layered.getEntity())).toBe(roots.includes(legacy.getEntity()));
    },
  );

  it("retains label picking eligibility and reports extra graphics and source removal", () => {
    const service = fixture();
    const options = { position: [120, 30] as [number, number], text: "Label", selectable: true };
    const legacy = service.addLabel({ ...options, id: "legacy" });
    const label = service.addLabel({ ...options, id: "label", layerOrder: -1, interaction: { group: "labels" } });
    const pick = () => service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root);
    expect(pick()).toEqual([label.getEntity(), legacy.getEntity()]);
    service.getOrdering()!.setInteractionGroups(["other"]);
    expect(pick()).toEqual([legacy.getEntity()]);
    service.getOrdering()!.setInteractionGroups(null);
    label.getEntity().point = new Cesium.PointGraphics({ pixelSize: 12 });
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["extra-graphics"]);
    label.getEntity().entityCollection!.remove(label.getEntity());
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["source-removed"]);
  });
  it.each([0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER])("rejects invalid SVG layer %s without residue", layerOrder => {
    const service = fixture();
    expect(() => service.addSvg({ id: "invalid", position: [120, 30], svg: "<svg/>", layerOrder })).toThrow(RangeError);
    expect(service.getAllOverlayIds()).toEqual([]);
  });
  it.each([{}, { selectable: false }, { selectable: true }, { onClick: () => {} }, { clickHighlight: false }])(
    "preserves SVG eligibility when opting into layer zero: %j", eligibility => {
      const service = fixture();
      const old = service.addSvg({ position: [120, 30], svg: "<svg/>", ...eligibility });
      const layered = service.addSvg({ position: [120, 30], svg: "<svg/>", layerOrder: 0, ...eligibility });
      const roots = service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root);
      expect(roots.includes(old.getEntity())).toBe(roots.includes(layered.getEntity()));
    },
  );
  it("keeps SVG filters, unsupported-property and external-removal states observable", () => {
    const service = fixture();
    const svg = service.addSvg({ position: [120, 30], svg: "<svg/>", layerOrder: 0, selectable: true, interaction: { group: "svg" } });
    service.getOrdering()!.setInteractionGroups(["other"]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates).toEqual([]);
    service.getOrdering()!.setInteractionGroups(null);
    svg.getEntity().billboard!.sizeInMeters = new Cesium.ConstantProperty(true);
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["unsupported-property:billboard.sizeInMeters"]);
    svg.getEntity().entityCollection!.remove(svg.getEntity());
    expect(service.getOrdering()!.getStatus().objects![0].reasons).toEqual(["source-removed"]);
  });
  it.each([false, true])("accepts SVG without internal configuration with legacy session %s", legacy => {
    const service = fixture(legacy);
    const svg = service.addSvg({ id: "svg", position: [120, 30], svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', layerOrder: -1, selectable: true });
    expect(service.getOverlay("svg")).toBe(svg);
    expect(service.getOrdering()!.getStatus().objects?.find(value => value.id === svg.id)?.reasons).toEqual([]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([svg.getEntity()]);
    svg.remove(); svg.remove();
    expect(service.getOverlay("svg")).toBeUndefined();
    expect(service.getOrdering()!.entries).toEqual([]);
  });
  it("automatically registers an ordinary Rectangle at a negative layer without changing its return interface", () => {
    const service = fixture();
    const rectangle = service.addRectangle({
      id: "negative", coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31),
      layerOrder: -1, selectable: true,
    });
    expect(service.getOverlay("negative")).toBe(rectangle);
    expect(service.getOrdering()?.entries.map(entry => [entry.root, entry.layerOrder, entry.pickPriority]))
      .toEqual([[rectangle.getEntity(), -1, 0]]);
  });

  it.each([0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER, 900719925474099])(
    "rejects invalid/unsafe layer %s before creating any source members", layerOrder => {
      const service = fixture();
      expect(() => service.addRectangle({
        coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), layerOrder, outlineWidth: 8,
      })).toThrow(RangeError);
      expect(service.getAllOverlayIds()).toEqual([]);
    },
  );

  it("uses layers before finite fractional pickPriority and ignores group priority for new candidates", () => {
    const service = fixture();
    const a = service.addRectangle({
      coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), layerOrder: -1,
      selectable: true, pickPriority: 100, interaction: { group: "low", priority: 999 },
    });
    const b = service.addIcon({
      position: [120, 30], image: "icon.png", layerOrder: 0, selectable: true,
      pickPriority: -0.5, interaction: { group: "high", priority: -999 },
    });
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(entry => entry.root))
      .toEqual([b.getEntity(), a.getEntity()]);
    expect(service.setOverlayOrder(a.id, { layerOrder: 1, pickPriority: 1.5 })).toBe(true);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(entry => entry.root))
      .toEqual([a.getEntity(), b.getEntity()]);
    expect(() => service.setOverlayOrder(a.id, { layerOrder: 2.5 })).toThrow(RangeError);
    expect(service.getOrdering()!.entries.find(entry => entry.root === a.getEntity())?.layerOrder).toBe(1);
  });

  it("keeps selection eligibility, root deduplication and legacy fallback", () => {
    const service = fixture();
    const old = service.addRectangle({
      coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), selectable: true,
    });
    const display = service.addIcon({ image: "icon.png", position: [120, 30], layerOrder: 100 });
    const eligible = service.addIcon({
      image: "icon.png", position: [120, 30], layerOrder: -100, selectable: true,
    });
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(entry => entry.root))
      .toEqual([eligible.getEntity(), old.getEntity()]);
    service.setOverlaySelectable(eligible.id, false);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(entry => entry.root)).toEqual([old.getEntity()]);
    expect(service.getOrdering()!.entries.map(entry => entry.root)).toContain(display.getEntity());
  });

  it("forgets all layer state on service removal and permits recreating the same id", () => {
    const service = fixture();
    service.addRectangle({
      id: "reused", coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), layerOrder: 0,
    });
    service.removeAllOverlays();
    expect(service.getOrdering()!.entries).toEqual([]);
    expect(service.getOrdering()!.getStatus().objects).toEqual([]);
    service.addIcon({ id: "reused", image: "icon.png", position: [120, 30], layerOrder: 1 });
    expect(service.getOrdering()!.entries.map(entry => entry.root.id)).toEqual(["reused"]);
  });

  it("still updates legacy pickPriority after a new-contract object joined the service", () => {
    const service = fixture();
    const legacy = service.addRectangle({
      coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), selectable: true,
    });
    service.addIcon({ image: "icon.png", position: [120, 30], layerOrder: 0 });
    expect(service.setOverlayPickPriority(legacy.id, 4.5)).toBe(true);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(entry => entry.pickPriority)).toEqual([4.5]);
  });

  it("includes native legacy objects even when an explicit legacy ordering session exists", () => {
    const service = fixture(true);
    const legacy = service.addRectangle({
      coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), selectable: true,
    });
    service.addIcon({ image: "icon.png", position: [120, 30], layerOrder: 0 });
    const result = service.pickOverlays(new Cesium.Cartesian2());
    expect(result.candidates.map(entry => entry.root)).toEqual([legacy.getEntity()]);
    expect(result.candidates[0].layerOrder).toBeUndefined();
    expect(service.getOrdering()!.getStatus().phase).toBe("fallback");
    expect(service.getOrdering()!.getStatus().legacy?.reason).toBe("requested");
    let observed: unknown;
    const remove = service.getOrdering()!.onStatusChange(status => { observed = status; });
    expect(observed).toEqual(service.getOrdering()!.getStatus());
    remove();
  });

  it("routes an opted-in Marker through unified layers when a legacy session already exists", () => {
    const service = fixture(true);
    const marker = service.addMarker({ position: [120, 30], layerOrder: 0, selectable: true });
    const status = service.getOrdering()!.getStatus();
    expect(status.objects?.find(value => value.id === marker.id)?.reasons).toEqual([]);
    expect(status.legacy?.reason).toBe("requested");
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([marker.getEntity()]);
  });

  it("accepts Marker Point without a second ordering configuration and reports external source removal", () => {
    const service = fixture();
    const point = service.addMarker({ position: [120, 30], layerOrder: 0 });
    expect(service.getOrdering()!.getStatus().objects?.find(object => object.id === point.id)?.reasons)
      .toEqual([]);
    point.getEntity().entityCollection!.remove(point.getEntity());
    expect(service.getOrdering()!.getStatus().objects?.find(object => object.id === point.id)?.reasons)
      .toEqual(["source-removed"]);
    point.remove();
    expect(service.getOrdering()!.getStatus().objects).toEqual([]);
  });

  it("clamps only internal slot overflow and preserves adjacent logical layers", () => {
    expect([layerSlot(-1, 0), layerSlot(-1, 9), layerSlot(-1, 10), layerSlot(-1, 27), layerSlot(0, 0)])
      .toEqual([-10, -1, -1, -1, 0]);
    expect(layerSlot(900719925474098, 9)).toBe(9007199254740989);
    expect(() => layerSlot(900719925474099, 0)).toThrow(RangeError);
  });

  it("preserves Marker source, height, defaults, eligibility and cleanup while mixing layers", () => {
    const service = fixture();
    const marker = service.addMarker({ id: "marker", position: [120, 30, 123], layerOrder: -1 });
    const root = marker.getEntity(), graphics = root.point!, position = root.position;
    expect(service.getOverlay(marker.id)).toBe(marker);
    expect(marker.getStyle()).toMatchObject({ pixelSize: 10, outlineWidth: 2, heightReference: Cesium.HeightReference.NONE });
    expect(root.position!.getValue(Cesium.JulianDate.now())).toEqual(Cesium.Cartesian3.fromDegrees(120, 30, 123));
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates).toEqual([]);
    service.setOverlaySelectable(marker.id, true);
    const icon = service.addIcon({ image: "icon.png", position: [120, 30], layerOrder: 0, selectable: true });
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([icon.getEntity(), root]);
    marker.update({ pixelSize: 24, color: "#00ff00", outlineWidth: 4 });
    expect(root.point).toBe(graphics);
    expect(root.position).toBe(position);
    expect(marker.getStyle()).toMatchObject({ pixelSize: 24, color: Cesium.Color.LIME, outlineWidth: 4 });
    expect(() => service.setOverlayOrder(marker.id, { layerOrder: NaN })).toThrow(RangeError);
    expect(service.getOrdering()!.entries.find(value => value.root === root)!.layerOrder).toBe(-1);
    marker.remove(); marker.remove();
    expect(service.getOverlay(marker.id)).toBeUndefined();
    expect(service.getOrdering()!.entries.map(value => value.root)).toEqual([icon.getEntity()]);
  });

  it.each([0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER])("rejects invalid Marker layer %s without residue", layerOrder => {
    const service = fixture();
    expect(() => service.addMarker({ id: "invalid-marker", position: [120, 30], layerOrder })).toThrow(RangeError);
    expect(service.getAllOverlayIds()).toEqual([]);
  });

  it.each([{}, { selectable: false }, { selectable: true }, { onClick: () => {} }, { clickHighlight: false }])(
    "keeps Marker eligibility independent of opting into layers: %j", eligibility => {
      const service = fixture();
      const old = service.addMarker({ id: "old", position: [120, 30], ...eligibility });
      const layered = service.addMarker({ id: "layered", position: [120, 30], layerOrder: 0, ...eligibility });
      const roots = service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root);
      expect(roots.includes(old.getEntity())).toBe(roots.includes(layered.getEntity()));
    },
  );

  it("reports extra Marker graphics and keeps interaction enabled/group filters", () => {
    const service = fixture();
    const disabled = service.addMarker({ position: [120, 30], layerOrder: 4, selectable: true, interaction: { group: "hidden", enabled: false } });
    const marker = service.addMarker({ position: [120, 30], layerOrder: 0, selectable: true, interaction: { group: "shown" } });
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map(value => value.root)).toEqual([marker.getEntity()]);
    service.getOrdering()!.setInteractionGroups(["hidden"]);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates).toEqual([]);
    service.getOrdering()!.setInteractionGroups(null);
    marker.getEntity().label = new Cesium.LabelGraphics({ text: "extra" });
    expect(service.getOrdering()!.getStatus().objects!.find(value => value.id === marker.id)!.reasons).toEqual(["extra-graphics"]);
    disabled.remove();
  });

  it("updates an ordinary Rectangle material without replacing its geometry or other source properties", () => {
    const service = fixture();
    const rectangle = service.addRectangle({
      coordinates: Cesium.Rectangle.fromDegrees(120, 30, 121, 31), layerOrder: 0,
      material: Cesium.Color.RED, outlineColor: Cesium.Color.GREEN,
    });
    const graphics = rectangle.getEntity().rectangle!;
    const coordinates = graphics.coordinates, outlineColor = graphics.outlineColor;
    rectangle.update({ material: Cesium.Color.YELLOW });
    expect(rectangle.getEntity().rectangle).toBe(graphics);
    expect(graphics.coordinates).toBe(coordinates);
    expect(graphics.outlineColor).toBe(outlineColor);
    expect((graphics.material as Cesium.ColorMaterialProperty).color!.getValue(Cesium.JulianDate.now()))
      .toEqual(Cesium.Color.YELLOW);
  });
});
