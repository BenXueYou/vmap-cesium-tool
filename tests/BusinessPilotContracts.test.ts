import { describe, expect, it } from "vitest";
import { buildMockOperation, createDevices } from "../playground/ordering/business/fixtures";
import {
  isLargeScreenCounterDevice,
  resolveLargeScreenDeviceOnlineStatus,
  resolveLargeScreenDeviceType,
} from "../playground/ordering/business/source/useLargeScreenDeviceData";

describe("真实业务试点参数来源", () => {
  it("24台同坐标、12在线12离线，四种标识各不相同", () => {
    const devices = createDevices(24, true);
    expect(new Set(devices.map((device) =>
      `${device.longitude},${device.latitude}`,
    )).size).toBe(1);
    expect(devices.filter((device) =>
      resolveLargeScreenDeviceOnlineStatus(device) === 1,
    )).toHaveLength(12);
    for (const device of devices) {
      expect(new Set([device.id, device.deviceId, device.deviceNo, device.registrationId]).size).toBe(4);
    }
  });
  it.each([
    [{ online: 0, status: 1 }, 0],
    [{ online: null, status: 1 }, 1],
    [{ online: "1", status: 0 }, 1],
    [{ online: 2, status: 1 }, 0],
    [{ online: undefined, status: undefined }, 0],
    [{ online: true, status: 0 }, 1],
    [{ online: "", status: 1 }, 0],
  ])("保留online ?? status ?? 0及Number(candidate)===1：%j", (input, expected) => {
    expect(resolveLargeScreenDeviceOnlineStatus(input)).toBe(expected);
  });
  it("类型只来自categoryCode，不增加deviceType或型号兜底", () => {
    expect(isLargeScreenCounterDevice({ categoryCode: " jam " })).toBe(true);
    expect(resolveLargeScreenDeviceType({ categoryCode: "EOD" })).toBe("photoelectric");
    expect(resolveLargeScreenDeviceType({ deviceType: "radar", deviceModel: "RAD" })).toBeUndefined();
  });
  it("光电详情及追踪保留deviceId原值，防区只进入请求头", () => {
    const device = { ...createDevices()[2], deviceId: "02003" };
    expect(buildMockOperation("detail", device)).toEqual({
      route: "/b-detect/optoelectronic/task/details",
      params: { deviceId: "02003" },
    });
    expect(buildMockOperation("tracking", device)).toEqual({
      route: "/b-detect/optoelectronic/task/seize",
      data: {
        deviceId: "02003",
        missionId: "pilot-mission-701",
        missionType: 1,
      },
      headers: { "X-Defence-Zone-Ids": "pilot-zone-501" },
    });
  });
  it("反制只Number(deviceId)，不读取id/deviceNo/registrationId", () => {
    const device = { ...createDevices()[3], online: 1 };
    expect(buildMockOperation("counter", device)).toEqual({
      route: "/b-detect/countermeasure/tasks/start",
      data: {
        deviceIds: [2004],
        frequencyBands: [{ display: "2.4GHz", index: 7 }],
        emissionDuration: 5,
      },
      headers: { "X-Defence-Zone-Ids": "pilot-zone-501" },
    });
    expect(() => buildMockOperation("counter", { ...device, deviceId: undefined })).toThrow();
    expect(() => buildMockOperation("counter", { ...device, online: 0 })).toThrow();
    expect(() => buildMockOperation("counter", { ...device, countermeasureExecuting: true })).toThrow();
  });
  it("普通设备详情保留整个选择对象，不构造虚构详情请求", () => {
    const device = createDevices()[0];
    const result = buildMockOperation("detail", device);
    expect(result).toEqual({ target: "device-info-window", deviceData: device });
  });
});
