import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as Cesium from "cesium";
import { OrderedImageUpdates } from "../src/core/services/overlay/ordering/OrderedImageUpdates";

function setup() {
  class Canvas {
    width = 2;
    height = 2;
    getContext() {
      return {
        drawImage: vi.fn(),
        getImageData: () => ({ data: new Uint8ClampedArray(16) }),
      };
    }
  }
  class Image extends EventTarget {
    complete = false;
    naturalWidth = 2;
    naturalHeight = 2;
    src = "";
  }
  vi.stubGlobal("HTMLCanvasElement", Canvas);
  vi.stubGlobal("HTMLImageElement", Image);
  vi.stubGlobal("Image", Image);
  vi.stubGlobal("document", { createElement: () => new Canvas() });
  const entity = new Cesium.Entity({ billboard: { image: new Canvas() as unknown as HTMLCanvasElement } });
  const property = entity.billboard!.image;
  const time = Cesium.JulianDate.now();
  const request = vi.fn();
  return {
    updates: new OrderedImageUpdates(request),
    entity,
    property,
    time,
    request,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("图片替换事务", () => {
  it("准备不修改源Property，只有绘制提交显式替换为冻结快照", async () => {
    const { updates, entity, property, time, request } = setup();
    const image = new HTMLCanvasElement();
    const promise = updates.request(entity, image, time);
    expect(request).toHaveBeenCalledOnce();
    expect(entity.billboard!.image).toBe(property);
    expect(updates.ready(time).get(entity)).not.toBe(image);
    updates.commit(entity);
    const result = await promise;
    expect(result.phase).toBe("draw-submitted");
    expect(entity.billboard!.image!.getValue(time)).toBe(result.image);
    expect(updates.ready(time).size).toBe(0);
  });

  it("乱序加载最新优先，过期load不能覆盖", async () => {
    const { updates, entity, time } = setup();
    const first = new Image();
    const second = new Image();
    const old = updates.request(entity, first, time).catch((error) => error.code);
    const current = updates.request(entity, second, time);
    first.dispatchEvent(new Event("load"));
    expect(await old).toBe("superseded");
    expect(updates.ready(time).size).toBe(0);
    second.dispatchEvent(new Event("load"));
    updates.commit(entity);
    expect((await current).phase).toBe("draw-submitted");
  });

  it.each(["cancelled", "detached", "draw"] as const)("准备后%s也保留原Property并清理队列", async (code) => {
    const { updates, entity, property, time } = setup();
    const promise = updates.request(entity, new HTMLCanvasElement(), time).catch((error) => error.code);
    updates.cancel(entity, code);
    expect(await promise).toBe(code);
    expect(entity.billboard!.image).toBe(property);
    expect(updates.ready(time).size).toBe(0);
  });

  it("准备完成后AbortSignal仍然可取消", async () => {
    const { updates, entity, property, time } = setup();
    const controller = new AbortController();
    const promise = updates.request(entity, new HTMLCanvasElement(), time, controller.signal).catch((error) => error.code);
    controller.abort();
    expect(await promise).toBe("cancelled");
    expect(entity.billboard!.image).toBe(property);
  });

  it("外部直接更新图片后拒绝覆盖其Property", async () => {
    const { updates, entity, time } = setup();
    const promise = updates.request(entity, new HTMLCanvasElement(), time).catch((error) => error.code);
    const external = new Cesium.ConstantProperty("external");
    entity.billboard!.image = external;
    expect(updates.ready(time).size).toBe(0);
    expect(await promise).toBe("conflict");
    expect(entity.billboard!.image).toBe(external);
  });

  it("网络/解码错误不触及源图片", async () => {
    const { updates, entity, property, time } = setup();
    const image = new Image();
    const promise = updates.request(entity, image, time).catch((error) => error.code);
    image.dispatchEvent(new Event("error"));
    expect(await promise).toBe("prepare");
    expect(entity.billboard!.image).toBe(property);
  });

  it("等待期间复用Image改src明确失败，不提交其他版本", async () => {
    const { updates, entity, property, time } = setup();
    const image = new Image();
    image.src = "old.png";
    const promise = updates.request(entity, image, time).catch((error) => error.code);
    image.src = "new.png";
    image.dispatchEvent(new Event("load"));
    expect(await promise).toBe("prepare");
    expect(entity.billboard!.image).toBe(property);
  });
});
