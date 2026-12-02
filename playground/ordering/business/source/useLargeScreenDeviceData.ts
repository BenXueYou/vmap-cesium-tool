


/**
 * useLargeScreenDeviceData
 *
 * 核心职责：设备数据层的拉取、缓存和查询
 *
 * 数据来源：getUavList API，参数为当前选中的防区 ID（defenceZoneIds）
 * 缓存策略：以 selectedDefenceZoneId 为变化驱动——切换防区时重新拉取，不做多防区缓存
 *
 * 导出接口：
 *   devicesDataList    → 设备列表（响应式），用于渲染层和点击处理器
 *   loadDevicesData    → 拉取设备快照，不修改缓存
 *   clearDevicesData   → 清空缓存（切换防区前调用）
 *   getDeviceByNo      → 按 deviceNo 精确查询设备（用于告警波圈等外部查询场景）
 */

export type LargeScreenDeviceRecord = {
  id?: string | number;
  deviceNo: string | number;
  deviceName?: string;
  registrationId?: string | number;
  status: number;
  deviceModel: string;
  /** 0：固定设备，1：移动设备。 */
  deploymentType?: number | string;
  /** 归一化后的地图设备类型（photoelectric / radar / jam 等）。 */
  deviceType?: string;
  categoryCode?: string;
  detectionRange?: number;
  effectiveRange?: number | string | null;
  longitude: number | string;
  latitude: number | string;
  altitude?: number | string;
  online?: number;
  radarDeviceStatus?: {
    radarWorkingMode?: string | null;
    [key: string]: any;
  };
  /** 反制状态：0-执行中，1-成功，2-失败。 */
  countermeasureStatus?: number | string | null;
  countermeasureEndCountdown?: number | string | null;
  countermeasureCountdownReceivedAt?: number;
  onlineTime?: number | string;
  lastOnlineTime?: number | string;
  lastOfflineTime?: number | string;
  [key: string]: any;
};

/** 反制设备统一按后端类别识别，不使用型号或 deviceType 兜底。 */
export const isLargeScreenCounterDevice = (device: Record<string, any>) =>
  String(device.categoryCode ?? '').trim().toUpperCase() === 'JAM';

/**
 * 地图图标和点击处理共用的设备类型归一化。
 * 设备类别仅以后端 categoryCode 标识，不使用 deviceType 或型号兜底。
 */
export const resolveLargeScreenDeviceType = (device: Record<string, any>) => {
  const categoryCode = String(device.categoryCode ?? '').trim().toUpperCase();

  if (categoryCode === 'EOD') return 'photoelectric';
  if (categoryCode === 'JAM') return 'jam';
  if (categoryCode === 'RAD') return 'radar';
  return undefined;
};

// 统一设备在线状态：后端约定 online/status = 1 表示在线，2 表示离线。
// 为兼容异常空值，解析时只有数值 1 视为在线，其余值统一按离线处理。
export const resolveLargeScreenDeviceOnlineStatus = (
  device: Pick<LargeScreenDeviceRecord, "online" | "status"> | Record<string, any>,
) => {
  const candidate = device.online ?? device.status ?? 0;
  return Number(candidate) === 1 ? 1 : 0;
};

