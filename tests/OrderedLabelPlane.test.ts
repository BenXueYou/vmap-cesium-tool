import {
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as Cesium from "cesium";
import { OrderedIconPlane } from "../src/core/services/overlay/ordering/OrderedIconPlane";
import type { OrderedOverlay } from "../src/core/services/overlay/ordering/types";

vi.mock("cesium", async (original) => ({
  ...await original<typeof Cesium>(),
  SceneTransforms: { worldToWindowCoordinates: () => ({ x: 100, y: 100 }) },
}));

function fixture() {
  const reads = vi.fn();
  const fills = vi.fn();
  const strokes = vi.fn();
  const fonts = new EventTarget();
  class Canvas {
    width = 1;
    height = 1;
    style = {};
    remove = vi.fn();
    getContext() {
      return {
        font: "16px sans-serif",
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        fillRect: vi.fn(),
        fillText: fills,
        strokeText: strokes,
        measureText: (text: string) => ({
          width: text.length * 8,
          actualBoundingBoxLeft: 0,
          actualBoundingBoxRight: text.length * 8,
          actualBoundingBoxAscent: 12,
          actualBoundingBoxDescent: 4,
        }),
        getImageData: () => {
          reads();
          return { data: new Uint8ClampedArray(this.width * this.height * 4).fill(255) };
        },
      };
    }
  }
  vi.stubGlobal("HTMLCanvasElement", Canvas);
  vi.stubGlobal("HTMLImageElement", class {});
  vi.stubGlobal("document", { createElement: () => new Canvas(), fonts });
  vi.stubGlobal("window", { devicePixelRatio: 2 });
  const entity = new Cesium.Entity({
    position: Cesium.Cartesian3.ZERO,
    label: {
      text: "设备\n00:30",
      font: "16px sans-serif",
      style: Cesium.LabelStyle.FILL_AND_OUTLINE,
      horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
      disableDepthTestDistance: Infinity,
      distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 12000),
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
    camera: { frustum: { left: -1000, right: 1000 } },
    scene: { canvas: { clientWidth: 200, clientHeight: 200 } },
  } as unknown as Cesium.Viewer;
  const request = vi.fn();
  const plane = new OrderedIconPlane({ append: vi.fn() } as unknown as HTMLElement, 1, request, vi.fn());
  return { plane, viewer, entry, reads, fills, strokes, fonts, request };
}

describe("独立文字的绘制与命中", () => {
  it("多行字形按样式缓存，位置/偏移/缩放不回读；文本/颜色与字体完成事件失效", () => {
    const { plane, viewer, entry, reads, fills, strokes, fonts, request } = fixture();
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(fills).toHaveBeenCalledTimes(2);
    expect(strokes).toHaveBeenCalledTimes(2);
    expect(plane.pick(new Cesium.Cartesian2(100, 100))).toEqual([entry]);
    entry.entity.position = new Cesium.ConstantPositionProperty(new Cesium.Cartesian3(1, 2, 3));
    entry.entity.label!.scale = new Cesium.ConstantProperty(2);
    entry.entity.label!.pixelOffset = new Cesium.ConstantProperty(new Cesium.Cartesian2(20, 0));
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(1);
    let text = "Callback";
    entry.entity.label!.text = new Cesium.CallbackProperty(() => text, false);
    plane.draw(viewer, [entry], () => 0);
    text = "Callback 2";
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(3);
    entry.entity.label!.fillColor = new Cesium.ConstantProperty(Cesium.Color.RED);
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(4);
    fonts.dispatchEvent(new Event("loadingdone"));
    expect(request).toHaveBeenCalledOnce();
    plane.draw(viewer, [entry], () => 0);
    expect(reads).toHaveBeenCalledTimes(5);
    plane.release(entry.entity);
    expect(plane.pick(new Cesium.Cartesian2(120, 100))).toEqual([]);
    plane.destroy();
    fonts.dispatchEvent(new Event("loadingdone"));
    expect(request).toHaveBeenCalledOnce();
  });

  it("距离裁剪采用半视锥宽度，隐藏和不可用实体既不绘制也不命中", () => {
    const { plane, viewer, entry, reads } = fixture();
    plane.draw(viewer, [entry], () => 0);
    const frustum = viewer.camera.frustum as Cesium.OrthographicOffCenterFrustum;
    frustum.left = -13000;
    frustum.right = 13000;
    plane.draw(viewer, [entry], () => 0);
    expect(plane.pick(new Cesium.Cartesian2(100, 100))).toEqual([]);
    expect(reads).toHaveBeenCalledOnce();
    frustum.left = -1000;
    frustum.right = 1000;
    plane.draw(viewer, [entry], () => 0, () => false);
    expect(plane.pick(new Cesium.Cartesian2(100, 100))).toEqual([]);
    entry.entity.show = false;
    plane.draw(viewer, [entry], () => 0);
    expect(plane.pick(new Cesium.Cartesian2(100, 100))).toEqual([]);
    entry.entity.show = true;
    plane.draw(viewer, [entry], () => 0);
    expect(plane.pick(new Cesium.Cartesian2(100, 100))).toEqual([entry]);
    expect(reads).toHaveBeenCalledOnce();
    plane.destroy();
  });
});
