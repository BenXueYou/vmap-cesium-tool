import {
  describe,
  expect,
  it,
} from "vitest";
import { OrderedIconPlane } from "../src/core/services/overlay/ordering/OrderedIconPlane";
import { BaselineIconPlane } from "../playground/ordering/baselineIconPlane";
import { installTextureBenchmark } from "../playground/ordering/textureBenchmark";

describe("开发基准图片路径隔离", () => {
  it("基线只替换图片路径，绘制/拾取保持同一实现，结束恢复原方法", () => {
    const texture = Object.getOwnPropertyDescriptor(OrderedIconPlane.prototype, "texture")!;
    const draw = OrderedIconPlane.prototype.draw;
    const pick = OrderedIconPlane.prototype.pick;
    const restore = installTextureBenchmark("baseline");
    try {
      expect(Object.getOwnPropertyDescriptor(OrderedIconPlane.prototype, "texture")!.value)
        .toBe(Object.getOwnPropertyDescriptor(BaselineIconPlane.prototype, "texture")!.value);
      expect(OrderedIconPlane.prototype.draw).toBe(draw);
      expect(OrderedIconPlane.prototype.pick).toBe(pick);
    } finally {
      restore();
    }
    expect(Object.getOwnPropertyDescriptor(OrderedIconPlane.prototype, "texture")).toEqual(texture);
  });

  it("当前实现对照不修改原型；异常路径也可在finally恢复", () => {
    const texture = Object.getOwnPropertyDescriptor(OrderedIconPlane.prototype, "texture")!;
    installTextureBenchmark("current")();
    expect(Object.getOwnPropertyDescriptor(OrderedIconPlane.prototype, "texture")).toEqual(texture);
    const restore = installTextureBenchmark("baseline");
    expect(() => {
      try { throw new Error("模拟采样失败"); }
      finally { restore(); }
    }).toThrow("模拟采样失败");
    expect(Object.getOwnPropertyDescriptor(OrderedIconPlane.prototype, "texture")).toEqual(texture);
  });
});
