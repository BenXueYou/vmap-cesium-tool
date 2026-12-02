import {
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Viewer } from "cesium";
import {
  compareExperimentalOrder,
  createExperimentalOrderingSession,
  resolveExperimentalInteraction,
  type ExperimentalInteractionTarget,
  type OrderedExperimentEntry,
} from "../src/core/services/overlay/ordering/ExperimentalOrderingScene";

const handlers = vi.hoisted(() => ({
  created: 0,
  destroyed: 0,
  click: undefined as undefined | ((event: { position: object }) => void),
}));

vi.mock("cesium", () => ({
  ScreenSpaceEventType: { LEFT_CLICK: 1 },
  SceneMode: { SCENE2D: 2 },
  ScreenSpaceEventHandler: class {
    constructor() { handlers.created++; }
    setInputAction(callback: typeof handlers.click) { handlers.click = callback; }
    destroy() { handlers.destroyed++; }
  },
}));

function createViewer() {
  const values: Record<string, unknown>[] = [];
  const removers: ReturnType<typeof vi.fn>[] = [];
  const event = () => ({
    addEventListener: vi.fn(() => {
      const remove = vi.fn();
      removers.push(remove);
      return remove;
    }),
  });
  const drillPick = vi.fn(() => values.map((id) =>
    ({ id }),
  ));
  const viewer = {
    entities: {
      add: (options: Record<string, unknown>) => {
        const entity = { ...options, isShowing: true };
        values.push(entity);
        return entity;
      },
      remove: (entity: Record<string, unknown>) => {
        const index = values.indexOf(entity);
        if (index < 0) return false;
        values.splice(index, 1);
        return true;
      },
    },
    scene: {
      mode: 3,
      canvas: {},
      postRender: event(),
      morphStart: event(),
      morphComplete: event(),
      requestRender: vi.fn(),
      drillPick,
    },
  };
  return {
    viewer: viewer as unknown as Viewer,
    values,
    removers,
    drillPick,
  };
}

describe("实验分层会话", () => {
  it("查看资格独立于显示层级，区域、范围、轨迹不挡设备，飞机独占响应", () => {
    const entry = (interactionTarget: ExperimentalInteractionTarget, layerOrder: number) => ({
      interactionTarget,
      entity: { id: interactionTarget },
      layerOrder,
      pickPriority: 0,
      orderIndex: 0,
    } as OrderedExperimentEntry);
    const device = entry("device", 40);
    const plane = entry("aircraft", 10);
    const shapes = [entry("area", 20), entry("range", 20), entry("trajectory", 30)];
    expect(resolveExperimentalInteraction([...shapes, device], "view")).toEqual([device]);
    expect(resolveExperimentalInteraction([device, ...shapes, plane], "view")).toEqual([plane]);
    expect(resolveExperimentalInteraction([...shapes, device, plane], "select-area")).toEqual([shapes[0]]);
    expect(resolveExperimentalInteraction([...shapes, device], "select-range")).toEqual([shapes[1]]);
    expect(resolveExperimentalInteraction([...shapes, device], "select-trajectory")).toEqual([shapes[2]]);
    expect(resolveExperimentalInteraction(shapes, "view")).toEqual([]);
  });

  it("选择模式进入、退出及原生/分层请求不改变交互资格；隐藏与空白不误选", () => {
    const fixture = createViewer();
    const session = createExperimentalOrderingSession(fixture.viewer);
    const device = session.add({ id: "device" }, {
      layerOrder: 10,
      pickPriority: 1,
      orderIndex: 0,
    }, "device");
    const area = session.add({ id: "area" }, {
      layerOrder: 20,
      pickPriority: 0,
      orderIndex: 0,
    }, "area");
    const click = vi.fn();
    session.onClick(click);
    const pick = () => {
      handlers.click!({ position: {} });
      return click.mock.lastCall![0].map((entry: OrderedExperimentEntry) =>
        entry.entity.id,
      );
    };
    expect(pick()).toEqual(["device"]);
    session.setInteractionMode("select-area");
    expect(pick()).toEqual(["area"]);
    session.setMode("layered"); // 三维中保持原生渲染，沿用相同交互规则。
    expect(pick()).toEqual(["area"]);
    session.setMode("native");
    session.setInteractionMode("view");
    expect(pick()).toEqual(["device"]);
    Object.assign(device, { isShowing: false });
    expect(pick()).toEqual([]);
    Object.assign(device, { isShowing: true });
    fixture.drillPick.mockReturnValue([{ id: area as unknown as Record<string, unknown> }]);
    expect(pick()).toEqual([]);
    session.setInteractionMode("select-area");
    expect(pick()).toEqual(["area"]);
    session.clear();
    fixture.drillPick.mockReturnValue([]);
    expect(pick()).toEqual([]);
    session.destroy();
    const recreated = createExperimentalOrderingSession(fixture.viewer);
    recreated.add({ id: "area" }, {
      layerOrder: 20,
      pickPriority: 0,
      orderIndex: 0,
    }, "area");
    const afterRecreate = vi.fn();
    recreated.onClick(afterRecreate);
    fixture.drillPick.mockImplementation(() => fixture.values.map((id) =>
      ({ id }),
    ));
    handlers.click!({ position: {} });
    expect(afterRecreate).toHaveBeenCalledWith([]);
    recreated.destroy();
  });

  it("排序独立于创建顺序，先业务层、再状态优先级、最后输入索引", () => {
    const input = [
      { layerOrder: 10, pickPriority: 0, orderIndex: 1 },
      { layerOrder: 10, pickPriority: 1, orderIndex: 2 },
      { layerOrder: 40, pickPriority: 0, orderIndex: 3 },
      { layerOrder: 10, pickPriority: 1, orderIndex: 0 },
    ];
    expect([...input].reverse().sort(compareExperimentalOrder)).toEqual([
      input[2], input[3], input[1], input[0],
    ]);
  });

  it("同 Viewer 共享一次点击，只派发最高交互目标；销毁会话不会移除其他调用方对象", () => {
    const fixture = createViewer();
    const createdBefore = handlers.created;
    const destroyedBefore = handlers.destroyed;
    const devices = createExperimentalOrderingSession(fixture.viewer);
    const aircraft = createExperimentalOrderingSession(fixture.viewer);
    const deviceClick = vi.fn();
    const aircraftClick = vi.fn();
    const device = devices.add({ id: "device" }, {
      layerOrder: 10,
      pickPriority: 1,
      orderIndex: 0,
    }, "device");
    const plane = aircraft.add({ id: "aircraft" }, {
      layerOrder: 40,
      pickPriority: 0,
      orderIndex: 0,
    }, "aircraft");
    devices.onClick(deviceClick);
    aircraft.onClick(aircraftClick);
    handlers.click!({ position: {} });
    expect(handlers.created - createdBefore).toBe(1);
    expect(deviceClick).not.toHaveBeenCalled();
    expect(aircraftClick.mock.calls[0][0][0].entity).toBe(plane);
    expect(fixture.drillPick.mock.calls[0]).toHaveLength(1);
    aircraft.destroy();
    expect(fixture.values).toEqual([device]);
    expect(handlers.destroyed).toBe(destroyedBefore);
    handlers.click!({ position: {} });
    expect(deviceClick.mock.calls[0][0][0].entity).toBe(device);
    devices.destroy();
    devices.destroy();
    expect(fixture.values).toEqual([]);
    expect(handlers.destroyed - destroyedBefore).toBe(1);
    fixture.removers.forEach((remove) => expect(remove).toHaveBeenCalledTimes(1));
    expect(() => devices.add({}, {
      layerOrder: 10,
      pickPriority: 0,
      orderIndex: 0,
    })).toThrow("分层会话已销毁");
  });

  it("同 Viewer 选择模式统一分发，仅目标所属会话响应，退出后恢复设备", () => {
    const fixture = createViewer();
    const devices = createExperimentalOrderingSession(fixture.viewer);
    const areas = createExperimentalOrderingSession(fixture.viewer);
    devices.add({ id: "device" }, {
      layerOrder: 10,
      pickPriority: 1,
      orderIndex: 0,
    }, "device");
    areas.add({ id: "area" }, {
      layerOrder: 20,
      pickPriority: 0,
      orderIndex: 0,
    }, "area");
    const deviceClick = vi.fn();
    const areaClick = vi.fn();
    devices.onClick(deviceClick);
    areas.onClick(areaClick);
    areas.setInteractionMode("select-area");
    handlers.click!({ position: {} });
    expect(deviceClick).not.toHaveBeenCalled();
    expect(areaClick).toHaveBeenCalledTimes(1);
    devices.setInteractionMode("view");
    handlers.click!({ position: {} });
    expect(deviceClick).toHaveBeenCalledTimes(1);
    expect(areaClick).toHaveBeenCalledTimes(1);
    areas.destroy();
    areas.setInteractionMode("select-area");
    handlers.click!({ position: {} });
    expect(deviceClick).toHaveBeenCalledTimes(2);
    devices.destroy();
  });

  it("状态变更沿用同一 Entity，完整保留超过 16 个候选和原输入顺序", () => {
    const fixture = createViewer();
    const session = createExperimentalOrderingSession(fixture.viewer);
    const entities = Array.from({ length: 24 }, (_, index) =>
      session.add({ id: String(index) }, {
        layerOrder: 10,
        pickPriority: index % 2,
        orderIndex: index,
      }, "device"),
    );
    const click = vi.fn();
    session.onClick(click);
    session.setOrder(entities[0], { pickPriority: 1 });
    handlers.click!({ position: {} });
    expect(click.mock.calls[0][0]).toHaveLength(24);
    expect(click.mock.calls[0][0].slice(0, 4).map((entry: { entity: object }) =>
      entry.entity,
    )).toEqual([entities[0], entities[1], entities[3], entities[5]]);
    session.clear();
    expect(fixture.values).toEqual([]);
    handlers.click!({ position: {} });
    expect(click.mock.lastCall![0]).toEqual([]);
    session.destroy();
  });
});
