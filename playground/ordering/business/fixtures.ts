import product from "./assets/default.png";
import type { LargeScreenDeviceRecord } from "./source/useLargeScreenDeviceData";

export const center = [116.391156, 39.907896] as const;
export const mission = {
  missionId: "pilot-mission-701",
  missionType: 1,
  longitude: center[0] + 0.004,
  latitude: center[1] + 0.002,
  altitude: 120,
};

/** 固定脱敏数据；四种标识故意互不相同，原数组顺序不随创建方向改变。 */
export function createDevices(count = 8, overlap = false): LargeScreenDeviceRecord[] {
  const columns = count > 24 ? 10 : 4;
  const rows = Math.ceil(count / columns);
  return Array.from({ length: count }, (_, index) => ({
    id: 1001 + index,
    deviceId: 2001 + index,
    deviceNo: `SN-${3001 + index}`,
    registrationId: `REG-${4001 + index}`,
    deviceName: `${["雷达", "离线反制", "光电", "反制"][index % 4]}${index + 1}`,
    categoryCode: ["RAD", "JAM", "EOD", "JAM"][index % 4],
    deviceModel: `MODEL-${index % 4}`,
    defenceZoneId: "pilot-zone-501",
    online: index % 2 === 0 ? 1 : 0,
    status: index % 2 === 0 ? 1 : 2,
    longitude: overlap ? center[0] : center[0] + (index % columns - (columns - 1) / 2) * 0.0025,
    latitude: overlap ? center[1] : center[1] + (Math.floor(index / columns) - (rows - 1) / 2) * 0.0025,
    altitude: 0,
    detectionRange: index === 0 ? 900 : index === 2 ? 650 : 0,
    effectiveRange: index === 1 ? 500 : index === 3 ? 450 : 0,
    productIconUrl: product,
    radarDeviceStatus: { radarWorkingMode: "RADAR_MECHANICAL_SCAN" },
    optoelectronicDeviceStatus: { trackingStatus: 1 },
    countermeasureExecuting: false,
    frequencyBands: [{ index: 7, display: "2.4GHz" }],
  }));
}

export type MockAction = "detail" | "counter" | "tracking";

/** 参数来源逐字段对应业务调用；只返回记录，绝不发送控制请求。 */
export function buildMockOperation(action: MockAction, device: LargeScreenDeviceRecord) {
  if (action === "detail") {
    if (device.categoryCode === "EOD") return {
      route: "/b-detect/optoelectronic/task/details",
      params: { deviceId: device.deviceId },
    };
    return {
      target: device.categoryCode === "JAM" ? "counter-device-modal" : "device-info-window",
      deviceData: { ...device },
    };
  }
  if (action === "tracking") {
    if (device.deviceId == null || !mission.missionId || mission.missionType == null || !device.defenceZoneId)
      throw new Error("缺少追踪所需的设备、目标或防区");
    return {
      route: "/b-detect/optoelectronic/task/seize",
      data: {
        deviceId: device.deviceId,
        missionId: mission.missionId,
        missionType: mission.missionType,
      },
      headers: { "X-Defence-Zone-Ids": device.defenceZoneId },
    };
  }
  const duration = 5;
  const selectedFrequencies = ["2.4GHz"];
  const deviceId = Number(device.deviceId);
  if (device.online !== 1 || device.countermeasureExecuting || !selectedFrequencies.length ||
    !Number.isSafeInteger(duration) || duration < -1 || !Number.isSafeInteger(deviceId) || deviceId <= 0)
    throw new Error("设备状态或反制参数不满足提交条件");
  return {
    route: "/b-detect/countermeasure/tasks/start",
    data: {
      deviceIds: [deviceId],
      frequencyBands: selectedFrequencies.map((display) => {
        const protocolBand = device.frequencyBands.find((band: { display: string }) =>
          band.display === display,
        );
        return {
          display,
          ...(protocolBand?.index != null ? { index: protocolBand.index } : {}),
        };
      }),
      emissionDuration: duration,
    },
    headers: { "X-Defence-Zone-Ids": device.defenceZoneId },
  };
}
