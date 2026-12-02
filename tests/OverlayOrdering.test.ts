import {
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as Cesium from "cesium";
import {
  createOverlayOrdering,
  suspendOverlayOrdering,
} from "../src/core/services/overlay/ordering/OverlayOrdering";
import { OverlayOrderingCapabilityError } from "../src/core/services/overlay/ordering/types";
import { OverlayService } from "../src/core/services/overlay/OverlayService";
import { OverlayServiceAdapter } from "../src/adapters/OverlayServiceAdapter";
import { CesiumOverlayService } from "../src/libs/CesiumOverlayService";

const state = vi.hoisted(() => ({
  handlers: [] as { callback?: (event: { position: object }) => void; destroyed: boolean }[],
  auxiliary: [] as any[],
  draws: [] as string[][],
}));
vi.mock("cesium", async (original) => {
  const actual = await original<typeof Cesium>();
  return {
    ...actual,
    ScreenSpaceEventHandler: class {
      destroyed = false;
      callback?: (event: { position: object }) => void;
      constructor() { state.handlers.push(this); }
      setInputAction(callback: (event: { position: object }) => void) { this.callback = callback; }
      destroy() { this.destroyed = true; }
    },
    Viewer: class {
      entities = new actual.EntityCollection();
      scene = {
        globe: { translucency: {} },
        screenSpaceCameraController: {},
        requestRender: vi.fn(),
        drillPick: vi.fn(() => this.entities.values.map((id) =>
          ({ id }),
        )),
      };
      destroyed = false;
      constructor() { state.auxiliary.push(this); }
      destroy() { this.destroyed = true; }
    },
  };
});
vi.mock("../src/core/services/overlay/ordering/OrderedIconPlane", () => ({
  OrderedIconPlane: class {
    canvas = {};
    draw = vi.fn((_viewer, entries: { entity: Cesium.Entity }[]) => {
      state.draws.push(entries.map((entry) =>
        entry.entity.id,
      ));
    });
    pick = vi.fn(() => []);
    clear = vi.fn();
    release = vi.fn();
    destroy = vi.fn();
  },
}));

function fixture(mode = Cesium.SceneMode.SCENE3D) {
  const host = { style: {}, append: vi.fn(), remove: vi.fn() };
  vi.stubGlobal("document", { createElement: () => ({ ...host, style: {} }) });
  vi.stubGlobal("HTMLCanvasElement", class {});
  vi.stubGlobal("HTMLImageElement", class {});
  const entities = new Cesium.EntityCollection();
  const preRender = new Cesium.Event();
  const postRender = new Cesium.Event();
  const viewer = {
    entities,
    container: host,
    clock: { currentTime: Cesium.JulianDate.now() },
    isDestroyed: () => false,
    scene: {
      mode,
      canvas: {},
      preRender,
      postRender,
      morphStart: new Cesium.Event(),
      morphComplete: new Cesium.Event(),
      requestRender: vi.fn(),
      drillPick: vi.fn(() => entities.values.map((id) =>
        ({ id }),
      )),
    },
  };
  return {
    viewer: viewer as unknown as Cesium.Viewer,
    raw: viewer,
    entities,
    preRender,
  };
}

function icon(id: string): Cesium.Entity {
  return new Cesium.Entity({ id, billboard: { image: "data:image/png;base64,test" } });
}

describe("正式二维分层接口", () => {
  it("同根同顺序时独立名称画在自身图标上方，其他设备仍按原顺序", () => {
    const { viewer, entities, raw, preRender } = fixture(Cesium.SceneMode.SCENE2D);
    const ordering = createOverlayOrdering(viewer, { mode: "strict-2d" });
    const entity = entities.add(icon("device-label-order"));
    const name = entities.add(new Cesium.Entity({
      id: "name-label-order",
      label: { text: "设备", font: "16px sans-serif", disableDepthTestDistance: Infinity },
    }));
    const lower = entities.add(icon("lower-device"));
    ordering.attachOrderedEntity(entity, { orderIndex: 0 });
    ordering.attachOrderedEntity(lower, { orderIndex: 1 });
    ordering.attachOrderedEntity(name, { root: entity, orderIndex: 0 });
    preRender.raiseEvent();
    raw.scene.postRender.raiseEvent();
    // 平面接收从顶到下顺序，绘制时倒序。
    expect(state.draws.at(-1)).toEqual(["name-label-order", "device-label-order", "lower-device"]);
    ordering.destroy();
  });
  it("业务独立Label在图标平面保留Property，运行时不支持属性整场回退并可恢复", () => {
    const { viewer, entities, preRender, raw } = fixture(Cesium.SceneMode.SCENE2D);
    const ordering = createOverlayOrdering(viewer, { mode: "strict-2d" });
    const shared = createOverlayOrdering(viewer);
    const parent = entities.add(new Cesium.Entity());
    let name = "设备名称";
    const text = new Cesium.CallbackProperty(() => name, false);
    const show = new Cesium.ConstantProperty(true);
    const entity = entities.add(new Cesium.Entity({
      parent,
      position: Cesium.Cartesian3.fromDegrees(116.39, 39.9),
      label: {
        text,
        show,
        font: "16px sans-serif",
        pixelOffset: new Cesium.Cartesian2(0, 48),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 12000),
        disableDepthTestDistance: Infinity,
      },
    }));
    const graphics = entity.label!;
    const sourceBillboard = new Cesium.BillboardGraphics({ image: "device.png", show: true });
    entity.billboard = sourceBillboard;
    const detach = shared.attachOrderedEntity(entity, { layerOrder: 10 });
    preRender.raiseEvent();
    expect(ordering.getStatus().effective).toBe("strict-2d");
    expect(graphics.show!.getValue(viewer.clock.currentTime)).toBe(false);
    expect(sourceBillboard.show!.getValue(viewer.clock.currentTime)).toBe(false);
    expect(graphics.text).toBe(text);
    name = "倒计时\n00:30";
    expect(graphics.text!.getValue(viewer.clock.currentTime)).toBe(name);
    graphics.scaleByDistance = new Cesium.ConstantProperty(new Cesium.NearFarScalar(1, 1, 10000, 0));
    preRender.raiseEvent();
    expect(ordering.getStatus().reason).toBe("unsupported");
    expect(graphics.show).toBe(show);
    expect(sourceBillboard.show!.getValue(viewer.clock.currentTime)).toBe(true);
    graphics.scaleByDistance = undefined;
    preRender.raiseEvent();
    expect(ordering.getStatus().effective).toBe("strict-2d");
    graphics.font = new Cesium.ConstantProperty("bold 24px serif");
    preRender.raiseEvent();
    expect(ordering.getStatus().reason).toBe("unsupported");
    graphics.font = new Cesium.ConstantProperty("16px sans-serif");
    preRender.raiseEvent();
    expect(ordering.getStatus().effective).toBe("strict-2d");
    raw.scene.mode = Cesium.SceneMode.SCENE3D;
    preRender.raiseEvent();
    expect(graphics.show).toBe(show);
    raw.scene.mode = Cesium.SceneMode.SCENE2D;
    preRender.raiseEvent();
    detach();
    detach();
    expect(entity.label).toBe(graphics);
    expect(entity.billboard).toBe(sourceBillboard);
    expect(graphics.show).toBe(show);
    expect(entity.parent).toBe(parent);
    expect(entities.contains(entity)).toBe(true);
    shared.destroy();
    ordering.destroy();
  });
  it("多OverlayService销毁移除各自mouseleave监听，重复销毁不重复移除", () => {
    const { viewer, raw } = fixture();
    const listeners = new Set<EventListener>();
    const canvas = raw.scene.canvas as {
      addEventListener: (type: string, callback: EventListener) => void;
      removeEventListener: (type: string, callback: EventListener) => void;
    };
    canvas.addEventListener = (type, callback) => {
      if (type === "mouseleave") listeners.add(callback);
    };
    canvas.removeEventListener = (type, callback) => {
      if (type === "mouseleave") listeners.delete(callback);
    };
    const first = new OverlayService(viewer);
    const second = new OverlayService(viewer);
    expect(listeners.size).toBe(2);
    first.destroy();
    first.destroy();
    expect(listeners.size).toBe(1);
    second.destroy();
    expect(listeners.size).toBe(0);
  });
  it("运行时失败Image回退时保持隐藏，修图后恢复，源图片与show契约不改写", () => {
    const { viewer, preRender } = fixture(Cesium.SceneMode.SCENE2D);
    const ordering = createOverlayOrdering(viewer, { mode: "strict-2d" });
    const entity = icon("failed-image");
    const sourceShow = new Cesium.ConstantProperty(true);
    entity.billboard!.show = sourceShow;
    const detach = ordering.attachOrderedEntity(entity);
    preRender.raiseEvent();
    const failed = Object.assign(new HTMLImageElement(), {
      complete: true,
      naturalWidth: 0,
      src: "broken.png",
    });
    const imageProperty = new Cesium.ConstantProperty(failed);
    entity.billboard!.image = imageProperty;
    preRender.raiseEvent();
    expect(ordering.getStatus().reason).toBe("unsupported");
    expect(entity.billboard!.image).toBe(imageProperty);
    expect(entity.billboard!.show!.getValue(viewer.clock.currentTime)).toBe(false);
    entity.billboard!.image = new Cesium.ConstantProperty("repaired.png");
    preRender.raiseEvent();
    expect(ordering.getStatus().effective).toBe("strict-2d");
    detach();
    expect(entity.billboard!.show).toBe(sourceShow);
    ordering.destroy();
  });
  it("旧适配器与libs入口透传显式配置，addIcon继续返回原Entity", () => {
    const { viewer, entities } = fixture();
    const controller = createOverlayOrdering(viewer);
    [OverlayServiceAdapter, CesiumOverlayService].forEach((Adapter) => {
      const adapter = new Adapter(viewer, { ordering: {}, enableHoverHandler: false });
      const entity: Cesium.Entity = adapter.addIcon({
        image: "image.png",
        layerOrder: 10,
        interaction: { group: "items" },
      });
      expect(entity).toBeInstanceOf(Cesium.Entity);
      expect(entities.contains(entity)).toBe(true);
      expect(adapter.getCoreService().getOrdering()!.entries[0].entity).toBe(entity);
      adapter.destroy();
      expect(entities.contains(entity)).toBe(false);
    });
    controller.destroy();
  });
  it("OverlayService 用共享点击协调器选择/回调，多个服务不重复命中下方对象", () => {
    const { viewer, entities } = fixture();
    const before = state.handlers.length;
    const controller = createOverlayOrdering(viewer);
    const lower = new OverlayService(viewer, {
      ordering: {},
      enableHoverHandler: false,
      picking: { clickDebounceMs: 0 },
    });
    const upper = new OverlayService(viewer, {
      ordering: {},
      enableHoverHandler: false,
      picking: { clickDebounceMs: 0 },
    });
    const lowClick = vi.fn();
    const highClick = vi.fn();
    lower.addIcon({
      id: "lower",
      image: "image.png",
      layerOrder: 10,
      interaction: { group: "lower" },
      onClick: lowClick,
    });
    const high = upper.addIcon({
      id: "upper",
      image: "image.png",
      layerOrder: 40,
      interaction: { group: "upper", priority: 1 },
      onClick: highClick,
    });
    expect(() => upper.addIcon({
      id: "unsupported",
      image: "image.png",
      layerOrder: 40,
      eyeOffset: new Cesium.Cartesian3(1, 0, 0),
    })).toThrow(OverlayOrderingCapabilityError);
    expect(entities.getById("unsupported")).toBeUndefined();
    expect(state.handlers.length - before).toBe(1);
    state.handlers.at(-1)!.callback!({ position: new Cesium.Cartesian2() });
    expect(highClick).toHaveBeenCalledOnce();
    expect(lowClick).not.toHaveBeenCalled();
    expect(upper.getSelectedOverlayId()).toBe("upper");
    expect(lower.getSelectedOverlayId()).toBeNull();
    upper.setOverlayPickPriority(high.getEntity(), 5);
    expect(upper.getOrdering()!.entries[0].pickPriority).toBe(5);
    upper.removeOverlay("upper");
    expect(upper.getOrdering()!.entries).toHaveLength(0);
    upper.addIcon({
      id: "upper",
      image: "new-image.png",
      layerOrder: 40,
      interaction: { group: "upper", priority: 1 },
      onClick: highClick,
    });
    expect(upper.getOrdering()!.entries).toHaveLength(1);
    state.handlers.at(-1)!.callback!({ position: new Cesium.Cartesian2() });
    expect(highClick).toHaveBeenCalledTimes(2);
    expect(lowClick).not.toHaveBeenCalled();
    upper.destroy();
    expect(entities.values.map(({ id }) =>
      id,
    )).toEqual(["lower"]);
    state.handlers.at(-1)!.callback!({ position: new Cesium.Cartesian2() });
    expect(lowClick).toHaveBeenCalledOnce();
    lower.destroy();
    expect(state.handlers.at(-1)!.destroyed).toBe(false);
    controller.destroy();
    expect(state.handlers.at(-1)!.destroyed).toBe(true);
  });
  it("默认 native；24项不传16限制，稳定排序一次且根对象去重", () => {
    const { viewer, raw, entities } = fixture();
    const session = createOverlayOrdering(viewer);
    const inputs = Array.from({ length: 24 }, (_, index) => {
      const entity = entities.add(icon(String(index)));
      session.attachOrderedEntity(entity, {
        orderIndex: index,
        pickPriority: index % 2 === 0 ? 1 : 0,
        interaction: { group: "items" },
      });
      return entity;
    });
    const backup = entities.add(icon("backup"));
    backup.parent = inputs[0];
    session.attachOrderedEntity(backup, {
      root: inputs[0],
      interaction: { group: "items" },
    });
    const result = session.pickOverlays(new Cesium.Cartesian2());
    expect(result.candidates.map(({ root }) =>
      root.id,
    )).toEqual([...inputs.filter((_, index) =>
      index % 2 === 0,
    ), ...inputs.filter((_, index) =>
      index % 2 === 1,
    )].map(({ id }) =>
      id,
    ));
    expect(result.completeness).toBe("native-limited");
    expect(raw.scene.drillPick.mock.lastCall).toHaveLength(1);
    expect(session.getStatus().effective).toBe("native");
    session.destroy();
    expect(entities.values).toHaveLength(25);
    expect(backup.parent).toBe(inputs[0]);
  });

  it("交互分组独立于显示层级；最高交互优先级独占、选择退出恢复", () => {
    const { viewer, entities } = fixture();
    const session = createOverlayOrdering(viewer);
    const add = (id: string, layerOrder: number, group: string, priority = 0) => {
      const entity = entities.add(layerOrder === 20
        ? new Cesium.Entity({ id, polygon: { hierarchy: [] } }) : icon(id));
      session.attachOrderedEntity(entity, { layerOrder, interaction: { group, priority } });
      return entity;
    };
    add("item", 40, "items");
    const top = add("exclusive", 10, "exclusive", 1);
    add("shape", 20, "shapes");
    const ids = () => session.pickOverlays(new Cesium.Cartesian2()).candidates.map(({ root }) =>
      root.id,
    );
    session.setInteractionGroups(["items", "exclusive"]);
    expect(ids()).toEqual(["exclusive"]);
    top.show = false;
    expect(ids()).toEqual(["item"]);
    session.setInteractionGroups(["shapes"]);
    expect(ids()).toEqual(["shape"]);
    session.setInteractionGroups([]);
    expect(ids()).toEqual([]);
    session.setInteractionGroups(["items", "exclusive"]);
    expect(ids()).toEqual(["item"]);
    session.destroy();
  });

  it("运行时顺序更新、倒序登记保留原索引，拒绝非法更新而保留旧值", () => {
    const { viewer, entities } = fixture();
    const session = createOverlayOrdering(viewer);
    const b = entities.add(icon("b"));
    const a = entities.add(icon("a"));
    session.attachOrderedEntity(b, { orderIndex: 1, interaction: { group: "items" } });
    session.attachOrderedEntity(a, { orderIndex: 0, interaction: { group: "items" } });
    const ids = () => session.pickOverlays(new Cesium.Cartesian2()).candidates.map(({ root }) =>
      root.id,
    );
    expect(ids()).toEqual(["a", "b"]);
    session.setOverlayOrder(b, { pickPriority: 1 });
    expect(ids()).toEqual(["b", "a"]);
    expect(() => session.setOverlayOrder(b, { layerOrder: 20 })).toThrow(OverlayOrderingCapabilityError);
    expect(() => session.setOverlayOrder(b, { orderIndex: NaN })).toThrow();
    expect(ids()).toEqual(["b", "a"]);
    session.destroy();
  });

  it("外部几何保留集合、parent、Property、材质；解绑恢复show并销毁镜像", () => {
    const { viewer, entities, preRender } = fixture(Cesium.SceneMode.SCENE2D);
    const parent = entities.add(new Cesium.Entity());
    const material = new Cesium.ColorMaterialProperty(Cesium.Color.CYAN);
    const positions = new Cesium.CallbackProperty(() => [], false);
    const show = new Cesium.ConstantProperty(true);
    const source = entities.add(new Cesium.Entity({
      parent,
      polyline: { positions, show, material, arcType: Cesium.ArcType.NONE, clampToGround: false },
    }));
    const session = createOverlayOrdering(viewer, { mode: "strict-2d" });
    const detach = session.attachOrderedEntity(source, { layerOrder: 30 });
    preRender.raiseEvent();
    const auxiliary = state.auxiliary.at(-1)!;
    const mirror = auxiliary.entities.values[0];
    expect(source.entityCollection).toBe(entities);
    expect(source.parent).toBe(parent);
    expect(source.show).toBe(true);
    expect(source.polyline!.show!.getValue(viewer.clock.currentTime)).toBe(false);
    expect(mirror.polyline.positions).toBe(positions);
    expect(mirror.polyline.material).toBe(material);
    const graphics = mirror.polyline;
    preRender.raiseEvent();
    expect(mirror.polyline).toBe(graphics);
    const visibilityChanges: boolean[] = [];
    mirror.definitionChanged.addEventListener((_entity: Cesium.Entity, property: string) => {
      if (property === "isShowing") visibilityChanges.push(mirror.isShowing);
    });
    detach();
    detach();
    // 删除前不再额外隐藏，避免 Cesium 贴地批处理中留下已删除实例的 show 更新。
    expect(visibilityChanges).toEqual([]);
    expect(source.polyline!.show).toBe(show);
    expect(entities.contains(source)).toBe(true);
    expect(auxiliary.entities.values).toHaveLength(0);
    session.destroy();
    expect(auxiliary.destroyed).toBe(true);
  });

  it("Graphics.show及Graphics更换保持最新资格，旧解绑句柄不影响重新登记", () => {
    const { viewer, entities, preRender } = fixture(Cesium.SceneMode.SCENE2D);
    const session = createOverlayOrdering(viewer, { mode: "strict-2d" });
    const other = createOverlayOrdering(viewer);
    const source = entities.add(new Cesium.Entity({ polygon: { hierarchy: [] } }));
    const first = source.polygon!;
    const detach = session.attachOrderedEntity(source, { layerOrder: 20 });
    preRender.raiseEvent();
    const visibility = new Cesium.ConstantProperty(false);
    first.show = visibility;
    preRender.raiseEvent();
    const auxiliary = state.auxiliary.at(-1)!;
    expect(auxiliary.entities.values[0].polygon.show).toBe(visibility);
    const second = new Cesium.PolygonGraphics({ hierarchy: [], show: true });
    const secondShow = second.show;
    source.polygon = second;
    preRender.raiseEvent();
    expect(first.show).toBe(visibility);
    detach();
    expect(second.show).toBe(secondShow);
    session.attachOrderedEntity(source, { layerOrder: 20 });
    detach();
    expect(session.entries).toHaveLength(1);
    session.destroy();
    expect(other.entries).toHaveLength(0);
    expect(entities.contains(source)).toBe(true);
    other.destroy();
  });

  it("解绑几何保留其他会话源实体及镜像；暂停复用隐藏镜像", () => {
    const { viewer, entities, preRender, raw } = fixture(Cesium.SceneMode.SCENE2D);
    const first = createOverlayOrdering(viewer, { mode: "strict-2d" });
    const second = createOverlayOrdering(viewer);
    const a = entities.add(new Cesium.Entity({ polygon: { hierarchy: [] } }));
    const b = entities.add(new Cesium.Entity({ polygon: { hierarchy: [] } }));
    const detach = first.attachOrderedEntity(a, { layerOrder: 20 });
    second.attachOrderedEntity(b, { layerOrder: 20 });
    preRender.raiseEvent();
    const initial = state.auxiliary.at(-1)!;
    expect(initial.entities.values).toHaveLength(2);
    const resume = first.suspend();
    expect(initial.destroyed).toBe(false);
    expect(initial.entities.values.every((entity: Cesium.Entity) =>
      !entity.show,
    )).toBe(true);
    resume();
    preRender.raiseEvent();
    expect(initial.entities.values).toHaveLength(2);
    detach();
    expect(initial.destroyed).toBe(false);
    expect(entities.contains(a) && entities.contains(b)).toBe(true);
    expect(second.entries).toHaveLength(1);
    preRender.raiseEvent();
    const rebuilt = state.auxiliary.at(-1)!;
    expect(rebuilt).toBe(initial);
    expect(rebuilt.entities.values).toHaveLength(1);
    expect(b.polygon!.show!.getValue(viewer.clock.currentTime)).toBe(false);
    raw.scene.mode = Cesium.SceneMode.SCENE3D;
    preRender.raiseEvent();
    expect(b.polygon!.show).toBeUndefined();
    expect(rebuilt.destroyed).toBe(false);
    first.destroy();
    second.destroy();
    expect(rebuilt.destroyed).toBe(true);
  });

  it("顺序与交互元数据返回快照，外部修改不绕过校验", () => {
    const { viewer, entities } = fixture();
    const session = createOverlayOrdering(viewer);
    const entity = entities.add(icon("a"));
    session.attachOrderedEntity(entity, { interaction: { group: "items" } });
    const snapshot = session.entries[0];
    snapshot.layerOrder = NaN;
    snapshot.interaction!.group = "changed";
    const picked = session.pickOverlays(new Cesium.Cartesian2());
    expect(picked.candidates[0].layerOrder).toBe(10);
    expect(picked.candidates[0].interaction!.group).toBe("items");
    picked.candidates[0].orderIndex = 100;
    expect(session.entries[0].orderIndex).toBe(0);
    session.destroy();
  });

  it("多服务共享单handler；配置冲突拒绝、权限转移、清理互不影响", () => {
    const { viewer, entities, raw } = fixture();
    const before = state.handlers.length;
    const first = createOverlayOrdering(viewer);
    const second = createOverlayOrdering(viewer);
    expect(state.handlers.length - before).toBe(1);
    expect(() => createOverlayOrdering(viewer, { mode: "strict-2d" })).toThrow("配置冲突");
    expect(() => second.setMode("strict-2d")).toThrow("控制会话");
    const entity = entities.add(icon("a"));
    const detach = first.attachOrderedEntity(entity);
    expect(() => second.attachOrderedEntity(entity)).toThrow("已登记");
    expect(second.setOverlayOrder(entity, { pickPriority: 2 })).toBe(false);
    const listener = vi.fn();
    first.onOverlayClick(listener);
    first.destroy();
    state.handlers.at(-1)!.callback!({ position: {} });
    expect(listener).not.toHaveBeenCalled();
    expect(state.handlers.at(-1)!.destroyed).toBe(false);
    second.setMode("strict-2d");
    expect(second.getStatus().reason).toBe("scene-mode");
    second.destroy();
    detach();
    expect(state.handlers.at(-1)!.destroyed).toBe(true);
    expect(raw.scene.preRender.numberOfListeners).toBe(0);
    const fresh = createOverlayOrdering(viewer);
    expect(fresh.getStatus().requested).toBe("native");
    fresh.destroy();
  });

  it("能力错误/整场回退、运行时能力变更及二维三维状态明确", () => {
    const { viewer, entities, raw, preRender } = fixture(Cesium.SceneMode.SCENE2D);
    const session = createOverlayOrdering(viewer, { mode: "strict-2d" });
    const entity = entities.add(icon("a"));
    entity.label = new Cesium.LabelGraphics({ text: "unsupported" });
    expect(() => session.attachOrderedEntity(entity)).toThrow(OverlayOrderingCapabilityError);
    entity.label = undefined;
    session.attachOrderedEntity(entity);
    entity.billboard!.eyeOffset = new Cesium.ConstantProperty(new Cesium.Cartesian3(1, 0, 0));
    preRender.raiseEvent();
    expect(session.getStatus().reason).toBe("unsupported");
    entity.billboard!.eyeOffset = undefined;
    raw.scene.mode = Cesium.SceneMode.SCENE3D;
    expect(session.getStatus().reason).toBe("scene-mode");
    raw.scene.mode = Cesium.SceneMode.SCENE2D;
    expect(session.getStatus().reason).toBe("active");
    session.destroy();
    const fallback = createOverlayOrdering(viewer, { mode: "strict-2d", unsupported: "native" });
    entity.label = new Cesium.LabelGraphics({ text: "native" });
    fallback.attachOrderedEntity(entity);
    expect(fallback.getStatus().effective).toBe("native");
    expect(entity.billboard!.show).toBeUndefined();
    fallback.destroy();
  });

  it("未显式禁用深度测试的独立Label整场回退，保留属性、归属与共享会话", () => {
    const { viewer, entities, raw, preRender } = fixture(Cesium.SceneMode.SCENE2D);
    const first = createOverlayOrdering(viewer, { mode: "strict-2d", unsupported: "native" });
    const second = createOverlayOrdering(viewer);
    const device = entities.add(icon("device"));
    const parent = entities.add(new Cesium.Entity({ id: "parent" }));
    let text = "设备名称";
    const textProperty = new Cesium.CallbackProperty(() => text, false);
    const position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(116, 39));
    const label = entities.add(new Cesium.Entity({
      id: "device-label",
      parent,
      position,
      label: {
        text: textProperty,
        font: "16px sans-serif",
        outlineWidth: 4,
        pixelOffset: new Cesium.Cartesian2(0, 48),
        showBackground: true,
      },
    }));
    const radar = entities.add(new Cesium.Entity({
      id: "radar-label",
      position: Cesium.Cartesian3.fromDegrees(116.01, 39),
      label: {
        text: "30°",
        font: "14px sans-serif",
        pixelOffset: new Cesium.Cartesian2(18, -12),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 12000),
      },
    }));
    const originalLabel = label.label;
    const detachDevice = first.attachOrderedEntity(device, { interaction: { group: "devices" } });
    preRender.raiseEvent();
    const detachLabel = second.attachOrderedEntity(label, { root: device });
    const detachRadar = second.attachOrderedEntity(radar);
    preRender.raiseEvent();
    expect(first.getStatus().effective).toBe("native");
    expect(first.getStatus().reason).toBe("unsupported");
    expect(device.billboard!.show).toBeUndefined();
    expect(label.label).toBe(originalLabel);
    expect(label.label!.text).toBe(textProperty);
    expect(label.position).toBe(position);
    text = "设备新名称";
    expect(label.label!.text!.getValue(viewer.clock.currentTime)).toBe(text);
    label.show = false;
    label.show = true;
    label.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(117, 40));
    expect(second.pickOverlays(new Cesium.Cartesian2()).candidates.map((entry) => entry.entity.id)).toEqual(["device"]);
    raw.scene.mode = Cesium.SceneMode.SCENE3D;
    expect(first.getStatus().reason).toBe("scene-mode");
    raw.scene.mode = Cesium.SceneMode.SCENE2D;
    expect(first.getStatus().reason).toBe("unsupported");
    detachLabel();
    detachRadar();
    preRender.raiseEvent();
    expect(first.getStatus().effective).toBe("strict-2d");
    expect(entities.contains(label)).toBe(true);
    expect(label.parent).toBe(parent);
    expect(label.label).toBe(originalLabel);
    detachDevice();
    second.destroy();
    first.destroy();
  });

  it("绘制/编辑多暂停令牌与会话销毁正确恢复，不分发同次点击", () => {
    const { viewer } = fixture();
    const first = createOverlayOrdering(viewer, { mode: "strict-2d" });
    const second = createOverlayOrdering(viewer);
    const click = vi.fn();
    first.onOverlayClick(click);
    const endEdit = first.suspend();
    const endDraw = suspendOverlayOrdering(viewer);
    expect(first.getStatus().reason).toBe("suspended");
    state.handlers.at(-1)!.callback!({ position: {} });
    expect(click).not.toHaveBeenCalled();
    first.destroy();
    expect(second.getStatus().reason).toBe("suspended");
    endEdit();
    endDraw();
    endDraw();
    expect(second.getStatus().reason).toBe("scene-mode");
    second.destroy();
  });
});
