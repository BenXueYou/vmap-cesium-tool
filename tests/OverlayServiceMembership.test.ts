import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Cesium from 'cesium';
import { OverlayService } from '../src/core/services/overlay/OverlayService';
import { Ring } from '../src/core/entities/Ring';

const input = vi.hoisted(() => new WeakMap<object, Map<number, (event: any) => void>[]>());
vi.mock('cesium', async (original) => {
  const actual = await original<typeof Cesium>();
  return {
    ...actual,
    ScreenSpaceEventHandler: class {
      actions = new Map<number, (event: any) => void>();
      constructor(canvas: object) {
        const handlers = input.get(canvas) ?? [];
        handlers.push(this.actions);
        input.set(canvas, handlers);
      }
      setInputAction(callback: (event: any) => void, type: number) { this.actions.set(type, callback); }
      destroy() {}
    },
  };
});

function fixture(ordered = false, unsupported: 'error' | 'native' = 'error') {
  const entities = new Cesium.EntityCollection();
  const viewer = {
    entities,
    isDestroyed: () => false,
    clock: { currentTime: Cesium.JulianDate.now() },
    scene: {
      canvas: {},
      primitives: new Cesium.PrimitiveCollection(),
      mode: Cesium.SceneMode.SCENE3D,
      preRender: new Cesium.Event(),
      postRender: new Cesium.Event(),
      morphStart: new Cesium.Event(),
      morphComplete: new Cesium.Event(),
      requestRender: vi.fn(),
      drillPick: vi.fn(() => entities.values.map((id) => ({ id }))),
    },
  };
  const service = new OverlayService(viewer as unknown as Cesium.Viewer, {
    enableHoverHandler: false,
    clickPickMinIntervalMs: 0,
    ...(ordered ? { ordering: { mode: 'native' as const, unsupported } } : {}),
  });
  services.push(service);
  return {
    service, entities, viewer,
    click: () => input.get(viewer.scene.canvas)!.forEach((actions) =>
      actions.get(Cesium.ScreenSpaceEventType.LEFT_CLICK)?.({ position: new Cesium.Cartesian2() }),
    ),
  };
}

const services: OverlayService[] = [];
afterEach(() => {
  services.splice(0).forEach((service) => service.destroy());
  vi.unstubAllGlobals();
});

describe('OverlayService composite membership through public operations', () => {
  it('resolves a newly enabled ring line to its original root and forgets a removed line', () => {
    const { service, entities } = fixture();
    const ring = service.addRing({
      position: [120, 30], radius: 100, showInnerLine: false, selectable: true,
    });
    const root = ring.getEntity();
    ring.update({ showInnerLine: true });
    // Cesium supplies these source objects as pick IDs.
    const line = entities.values.find((entity) => entity !== root)!;
    expect(line).toBeDefined();
    expect(service.selectOverlay(line)).toBe(true);
    expect(service.getSelectedOverlay()).toBe(root);
    service.clearSelection();
    ring.update({ showInnerLine: false });
    expect(service.selectOverlay(line)).toBe(false);
    expect(service.getOverlay(ring.id)).toBe(ring);
  });

  it('keeps a new ring member in the existing ordering session and removes all registrations on direct deletion', () => {
    const { service } = fixture(true);
    const ring = service.addRing({
      position: [120, 30], radius: 100, showInnerLine: false, selectable: true,
      layerOrder: 20, interaction: { group: 'shapes' },
    });
    const root = ring.getEntity();
    service.setOverlayOrder(root, { layerOrder: 30, pickPriority: 7, orderIndex: 12 });
    ring.update({ showInnerLine: true });
    expect(service.getOrdering()!.entries).toHaveLength(2);
    expect(service.getOrdering()!.entries.every((entry) =>
      entry.root === root && entry.layerOrder === 30 && entry.pickPriority === 7 && entry.orderIndex === 12,
    )).toBe(true);
    expect(service.pickOverlays(new Cesium.Cartesian2()).candidates.map((entry) => entry.root)).toEqual([root]);
    ring.remove();
    expect(service.getOrdering()!.entries).toEqual([]);
    expect(service.getOverlay(ring.id)).toBeUndefined();
    expect(service.removeOverlay(ring.id)).toBe(false);
    ring.destroy();
  });

  it('registers polygon fill and border without changing their source properties or collection', () => {
    const { service, entities } = fixture(true);
    const material = new Cesium.ColorMaterialProperty(Cesium.Color.RED);
    const polygon = service.addPolygon({
      positions: [[120, 30], [120.01, 30], [120, 30.01]],
      outlineWidth: 8, renderMode: 'entity', material, selectable: true, selectionHighlight: false,
      layerOrder: 20, interaction: { group: 'shapes' },
    });
    const root = polygon.getEntity();
    const border = entities.values.find((entity) => entity !== root)!;
    expect(service.getOrdering()!.entries.map((entry) => entry.entity)).toEqual([root, border]);
    expect(service.selectOverlay(border)).toBe(true);
    expect(service.getSelectedOverlay()).toBe(root);
    const hierarchy = root.polygon!.hierarchy;
    polygon.update({ outlineColor: Cesium.Color.BLUE });
    expect(root.polygon!.material).toBe(material);
    expect(root.polygon!.hierarchy).toBe(hierarchy);
    expect(entities.contains(border)).toBe(true);
    expect(border.parent).toBeUndefined();
    service.setOverlayVisible(polygon.id, false);
    expect([root.show, border.show]).toEqual([false, false]);
    expect(service.removeOverlay(polygon.id)).toBe(true);
    expect(entities.values).toEqual([]);
    expect(service.getOrdering()!.entries).toEqual([]);
  });

  it.each(['circle', 'rectangle'] as const)('tracks %s fill addition and removal using the original interfaces', (kind) => {
    const { service, entities } = fixture(true);
    const common = {
      outlineWidth: 8, renderMode: 'entity' as const, selectable: true, selectionHighlight: false,
      layerOrder: 20, interaction: { group: 'shapes' },
    };
    const options = kind === 'circle'
      ? { ...common, position: [120, 30] as [number, number], radius: 100 }
      : { ...common, coordinates: Cesium.Rectangle.fromDegrees(120, 30, 120.01, 30.01) };
    const overlay = kind === 'circle'
      ? service.addCircle({ ...options, outlineWidth: 1 } as Parameters<OverlayService['addCircle']>[0])
      : service.addRectangle({ ...options, outlineWidth: 1 } as Parameters<OverlayService['addRectangle']>[0]);
    const root = overlay.getEntity();
    expect(service.getOrdering()!.entries).toHaveLength(1);
    overlay.update(options);
    const oldFill = entities.values.find((entity) => entity !== root)!;
    expect(service.getOrdering()!.entries).toHaveLength(2);
    expect(service.selectOverlay(oldFill)).toBe(true);
    expect(service.getSelectedOverlay()).toBe(root);
    service.clearSelection();
    // The existing style transition removes the auxiliary fill, never the root.
    overlay.update({ ...options, outlineWidth: 1 });
    expect(service.getOrdering()!.entries).toHaveLength(1);
    expect(service.selectOverlay(oldFill)).toBe(false);
    expect(service.getOverlay(overlay.id)).toBe(overlay);
    service.selectOverlay(root);
    overlay.remove();
    expect(service.getSelectedOverlay()).toBeNull();
    expect(service.getOrdering()!.entries).toEqual([]);
    expect(service.getOverlay(overlay.id)).toBeUndefined();
    expect(entities.values).toEqual([]);
    overlay.remove();
  });

  it('returns the same root once per click when both ring lines are picked after replacement', () => {
    const { service, viewer, click } = fixture();
    const onClick = vi.fn();
    const ring = service.addRing({ position: [120, 30], radius: 100, onClick, showInnerLine: true });
    ring.update({ showInnerLine: false });
    ring.update({ showInnerLine: true });
    // drillPick at the Cesium boundary reports all live source objects.
    click();
    expect(onClick).toHaveBeenCalledExactlyOnceWith(ring.getEntity());
    expect(service.getSelectedOverlay()).toBe(ring.getEntity());
    expect(viewer.scene.drillPick).toHaveBeenCalledTimes(1);
  });

  it('resolves legacy primitive string aliases once and forgets them after direct removal', () => {
    const { service, viewer, click } = fixture();
    const onClick = vi.fn();
    const polygon = service.addPolygon({
      id: 'string-picks', positions: [[120, 30], [120.01, 30], [120, 30.01]],
      renderMode: 'entity', onClick,
    });
    viewer.scene.drillPick.mockReturnValue([
      { id: 'string-picks__fill' }, { primitive: { id: 'string-picks__border' } },
    ] as any);
    click();
    expect(onClick).toHaveBeenCalledExactlyOnceWith(polygon.getEntity());
    polygon.remove();
    click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(service.getSelectedOverlay()).toBeNull();
  });

  it.each(['circle', 'polygon'] as const)('preserves the %s primitive backend and detaches its original members on direct destroy', (kind) => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    const { service, entities } = fixture(true, 'native');
    const common = {
      outlineWidth: 8, renderMode: 'primitive' as const, selectable: true,
      interaction: { group: 'shapes' },
    };
    const overlay = kind === 'circle'
      ? service.addCircle({ ...common, layerOrder: 20, position: [120, 30], radius: 100 })
      : service.addPolygon({ ...common, positions: [[120, 30], [120.01, 30], [120, 30.01]] });
    const root = overlay.getEntity();
    const entries = service.getOrdering()!.entries;
    expect(entries).toHaveLength(kind === 'circle' ? 2 : 0);
    expect(entities.contains(root)).toBe(false);
    expect(entries.every((entry) => entry.root === root)).toBe(true);
    expect(service.selectOverlay(overlay.getMembers()[1])).toBe(true);
    expect(service.getSelectedOverlay()).toBe(root);
    overlay.destroy();
    expect(overlay.isDestroyed()).toBe(true);
    expect(service.getOrdering()!.entries).toEqual([]);
    expect(service.getOverlay(overlay.id)).toBeUndefined();
    overlay.destroy();
  });

  it('unbinds without removing source entities or changing their parent and material', () => {
    const { service, entities } = fixture(true);
    const ring = service.addRing({
      position: [120, 30], radius: 100, showInnerLine: true,
      layerOrder: 20, interaction: { group: 'shapes' },
    });
    const root = ring.getEntity();
    const source = [...entities.values];
    const parent = entities.add({ id: 'external-parent' });
    root.parent = parent;
    const material = root.polyline!.material;
    service.unregisterOverlay(ring.id);
    expect(service.getOrdering()!.entries).toEqual([]);
    expect(source.every((entity) => entities.contains(entity))).toBe(true);
    expect(root.parent).toBe(parent);
    expect(root.polyline!.material).toBe(material);
    service.unregisterOverlay(ring.id);
    ring.destroy();
  });

  it('cleans ordering using the service registration ID when it differs from the source entity ID', () => {
    const { service, viewer, entities } = fixture(true);
    const ring = new Ring(viewer as unknown as Cesium.Viewer, {
      id: 'source-root', position: [120, 30], radius: 100,
      layerOrder: 20, interaction: { group: 'shapes' },
    });
    entities.add(ring.getEntity());
    service.registerOverlay('service-registration', ring);
    service.unregisterOverlay('service-registration');
    expect(service.getOrdering()!.entries).toEqual([]);
    service.registerOverlay('service-registration', ring);
    ring.remove();
    expect(service.getOverlay('service-registration')).toBeUndefined();
    expect(service.getOrdering()!.entries).toEqual([]);
  });

  it('restores an existing member alias after a colliding root is removed', () => {
    const { service, viewer, click } = fixture();
    const onClick = vi.fn();
    const positions: [number, number][] = [[120, 30], [120.01, 30], [120, 30.01]];
    const first = service.addPolygon({ id: 'shape', positions, renderMode: 'entity', onClick });
    const second = service.addPolygon({ id: 'shape__fill', positions, renderMode: 'entity' });
    viewer.scene.drillPick.mockReturnValue([{ id: 'shape__fill' }] as any);
    click();
    expect(onClick).not.toHaveBeenCalled();
    second.remove();
    click();
    expect(onClick).toHaveBeenCalledExactlyOnceWith(first.getEntity());
  });
});
