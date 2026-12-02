import {
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as Cesium from "cesium";
import { OrderedIconPlane } from "../src/core/services/overlay/ordering/OrderedIconPlane";
import type { OrderedOverlay } from "../src/core/services/overlay/ordering/types";
import { preparedImageAlpha } from "../src/core/services/overlay/ordering/OrderedImageUpdates";

vi.mock("cesium", async (original) => ({
  ...await original<typeof Cesium>(),
  SceneTransforms: { worldToWindowCoordinates: () => ({ x: 50, y: 50 }) },
}));

function fixture() {
  const reads = vi.fn();
  class Canvas {
    width = 2;
    height = 2;
    style = {};
    remove = vi.fn();
    replaceWith = vi.fn();
    context = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      restore: vi.fn(),
      putImageData: vi.fn(),
      getImageData: () => {
        reads();
        return { data: new Uint8ClampedArray([255, 255, 255, 0, ...Array(12).fill(255)]) };
      },
    };
    getContext() { return this.context; }
  }
  class Image {
    width = 2;
    height = 2;
    naturalWidth = 2;
    naturalHeight = 2;
    complete = true;
    src = "a.png";
    currentSrc = "";
    events = new Map<string, () => void>();
    addEventListener(name: string, callback: () => void) { this.events.set(name, callback); }
    removeEventListener(name: string) { this.events.delete(name); }
  }
  const canvases: Canvas[] = [];
  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = new Canvas();
      canvases.push(canvas);
      return canvas;
    },
  });
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("HTMLCanvasElement", Canvas);
  vi.stubGlobal("HTMLImageElement", Image);
  const image = new Canvas();
  const entity = new Cesium.Entity({
    position: Cesium.Cartesian3.ZERO,
    billboard: {
      image: new Cesium.ConstantProperty(image),
      width: 20,
      height: 20,
    },
  });
  const entry: OrderedOverlay = {
    entity,
    root: entity,
    layerOrder: 10,
    pickPriority: 0,
    orderIndex: 0,
  };
  const viewer = {
    clock: { currentTime: Cesium.JulianDate.now() },
    scene: { canvas: { clientWidth: 100, clientHeight: 100 } },
  } as unknown as Cesium.Viewer;
  const request = vi.fn();
  const report = vi.fn();
  const plane = new OrderedIconPlane({ append: vi.fn() } as unknown as HTMLElement, 1, request, report);
  return {
    plane,
    viewer,
    entry,
    reads,
    request,
    report,
    Image,
    canvases,
  };
}

describe("正式图标缓存", () => {
  it("事务白色快照复用已准备alpha，后续失效不清空源Canvas", () => {
    const { plane, viewer, entry, reads, canvases } = fixture();
    plane.draw(viewer, [entry], () => 0);
    const image = new HTMLCanvasElement();
    const source = image as unknown as { context: { clearRect: ReturnType<typeof vi.fn> } };
    preparedImageAlpha.set(image, new Uint8ClampedArray(16).fill(255));
    plane.drawReplacement(viewer, [entry], () => 0, () => true, new Map([[entry.entity, image]]));
    expect(reads).toHaveBeenCalledOnce();
    entry.entity.billboard!.image = new Cesium.ConstantProperty(image);
    plane.draw(viewer, [entry], () => 1);
    expect(reads).toHaveBeenCalledTimes(2);
    expect(source.context.clearRect).not.toHaveBeenCalled();
    expect(canvases).toHaveLength(4);
    plane.destroy();
  });
  it("替换绘制失败保留旧屏幕及alpha命中，成功后才返回提交实体", () => {
    const { plane, viewer, entry, canvases } = fixture();
    plane.draw(viewer, [entry], () => 0);
    canvases[0].replaceWith.mockImplementationOnce(() => { throw new Error("屏幕提交失败"); });
    const next = new HTMLCanvasElement();
    expect(() => plane.drawReplacement(viewer, [entry], () => 0, () => true, new Map([[entry.entity, next]]))).toThrow();
    expect(plane.pick(new Cesium.Cartesian2(41, 41))).toEqual([]);
    expect(plane.pick(new Cesium.Cartesian2(55, 55))).toEqual([entry]);
    expect(plane.drawReplacement(viewer, [entry], () => 0, () => true, new Map([[entry.entity, next]]))).toEqual([entry.entity]);
    expect(entry.entity.billboard!.image!.getValue(viewer.clock.currentTime)).not.toBe(next);
    plane.destroy();
  });
  it("白色恒等乘色不回写像素，彩色/透明乘色继续回写", () => {
    const { plane, viewer, entry, reads, canvases } = fixture();
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledOnce();
    expect(canvases[1].context.putImageData).not.toHaveBeenCalled();
    expect(plane.pick(new Cesium.Cartesian2(41, 41))).toEqual([]);
    expect(plane.pick(new Cesium.Cartesian2(55, 55))).toEqual([entry]);
    entry.entity.billboard!.color = new Cesium.ConstantProperty(Cesium.Color.TRANSPARENT);
    plane.draw(viewer, [entry], () => 0);
    expect(canvases).toHaveLength(2);
    expect(canvases[1].context.putImageData).toHaveBeenCalledOnce();
    expect(plane.pick(new Cesium.Cartesian2(55, 55))).toEqual([]);
    plane.destroy();
  });
  it("每帧投影和多次alpha拾取不回读，revision和图片引用变化才重建", () => {
    const { plane, viewer, entry, reads } = fixture();
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(plane.pick(new Cesium.Cartesian2(41, 41))).toEqual([]);
    expect(plane.pick(new Cesium.Cartesian2(55, 55))).toEqual([entry]);
    plane.draw(viewer, [entry], () => 0);
    plane.pick(new Cesium.Cartesian2(55, 55));
    expect(reads).toHaveBeenCalledTimes(1);
    plane.draw(viewer, [entry], () => 1);
    expect(reads).toHaveBeenCalledTimes(2);
    entry.entity.billboard!.image = new Cesium.ConstantProperty(new HTMLCanvasElement());
    plane.draw(viewer, [entry], () => 1);
    expect(reads).toHaveBeenCalledTimes(3);
    plane.destroy();
    expect(plane.pick(new Cesium.Cartesian2(55, 55))).toEqual([]);
  });

  it("选中/hover乘色与alpha共用快照，缩放不回读，透明着色不命中", () => {
    const { plane, viewer, entry, reads } = fixture();
    plane.draw(viewer, [entry], () => 0);
    entry.entity.billboard!.scale = new Cesium.ConstantProperty(2);
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(1);
    entry.entity.billboard!.color = new Cesium.ConstantProperty(Cesium.Color.TRANSPARENT);
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(2);
    expect(plane.pick(new Cesium.Cartesian2(55, 55))).toEqual([]);
    plane.destroy();
  });

  it("异步换图保留旧快照、load唤醒requestRender，同一Image换src不失效", () => {
    const { plane, viewer, entry, reads, request, Image } = fixture();
    plane.draw(viewer, [entry], () => 0);
    const next = new Image();
    next.complete = false;
    entry.entity.billboard!.image = new Cesium.ConstantProperty(next);
    plane.draw(viewer, [entry], () => 0);
    plane.draw(viewer, [entry], () => 0);
    expect(next.events.size).toBe(2);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(plane.pick(new Cesium.Cartesian2(55, 55))).toEqual([entry]);
    next.complete = true;
    next.events.get("load")!();
    expect(request).toHaveBeenCalledOnce();
    expect(next.events.size).toBe(0);
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(2);
    next.src = "b.png";
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(3);
    plane.destroy();
  });

  it("登记前已经加载失败的Image也报告，不能永久静默使用旧快照", () => {
    const { plane, viewer, entry, report, Image } = fixture();
    plane.draw(viewer, [entry], () => 0);
    const failed = new Image();
    failed.complete = true;
    failed.naturalWidth = 0;
    failed.naturalHeight = 0;
    failed.src = "broken.png";
    entry.entity.billboard!.image = new Cesium.ConstantProperty(failed);
    plane.draw(viewer, [entry], () => 0);
    expect(report).toHaveBeenCalledWith(expect.stringContaining("图片加载失败"));
    plane.destroy();
  });

  it("解绑释放实体快照，再登记同一外部Entity时重新读取Canvas", () => {
    const { plane, viewer, entry, reads } = fixture();
    plane.draw(viewer, [entry], () => 0);
    plane.release(entry.entity);
    expect(plane.pick(new Cesium.Cartesian2(55, 55))).toEqual([]);
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(2);
    plane.destroy();
  });

  it("连续换图复用离屏canvas/context，每次先清空以免新图透明区残留旧像素", () => {
    const {
      plane,
      viewer,
      entry,
      reads,
      canvases,
    } = fixture();
    plane.draw(viewer, [entry], () => 0);
    const texture = canvases[1];
    const beforeClear = texture.context.clearRect.mock.calls.length;
    entry.entity.billboard!.image = new Cesium.ConstantProperty(new HTMLCanvasElement());
    plane.draw(viewer, [entry], () => 1);
    expect(canvases).toHaveLength(2);
    expect(texture.context.clearRect.mock.calls.length).toBe(beforeClear + 1);
    expect(reads).toHaveBeenCalledTimes(2);
    plane.destroy();
  });
});
