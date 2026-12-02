import onlineIcon from "../assets/online.png";
import offlineIcon from "../assets/offline.png";
import counterIcon from "../assets/counter.png";
import defaultIcon from "../assets/card-fill.svg";
import photoelectricOnlineIcon from "../assets/guangdian.png";
import { isLargeScreenCounterDevice, resolveLargeScreenDeviceType } from "./useLargeScreenDeviceData";

/** 所有设备共用产品图片和独立状态底图，离线优先。 */
export const getDeviceProductIcon = (device: Record<string, any>) => {
  const url = String(device.productIconUrl ?? "").trim();
  if (!url) return defaultIcon;
  // 服务端根路径属于宿主站点，不能按微前端子应用资源目录拼接。
  return typeof window === "undefined" ? url : new URL(url, window.location.origin + "/").href;
};
export const getDeviceStatusIcon = (device: Record<string, any>) => {
  if (Number(device.online ?? device.status) !== 1) return offlineIcon;
  if (resolveLargeScreenDeviceType(device) === "radar") {
    return ["RADAR_MECHANICAL_SCAN", "RADAR_PHASE_SCAN"].includes(
      device.radarDeviceStatus?.radarWorkingMode ?? "",
    ) ? photoelectricOnlineIcon : onlineIcon;
  }
  // 光电设备仅在在线且处于侦测状态时使用专属背景。
  if (
    resolveLargeScreenDeviceType(device) === "photoelectric" &&
    Number(device.optoelectronicDeviceStatus?.trackingStatus) === 1
  ) {
    return photoelectricOnlineIcon;
  }
  const status = device.countermeasureDeviceStatus?.countermeasureStatus ?? device.countermeasureStatus;
  return isLargeScreenCounterDevice(device) &&
    (device.countermeasureExecuting ?? (status != null && Number(status) === 0))
    ? counterIcon : onlineIcon;
};
export { defaultIcon as defaultDeviceIcon };

/** 两层图片合成地图 billboard，保留原实体的定位、点击和清理逻辑。 */
export function createDeviceMapIcon(device: Record<string, any>, onLoad: () => void) {
  const canvas = document.createElement("canvas");
  canvas.width = 120;
  canvas.height = 147;
  const context = canvas.getContext("2d")!;
  const state = new Image();
  const product = new Image();
  product.crossOrigin = "anonymous";
  let isDefault = getDeviceProductIcon(device) === defaultIcon;
  let productFailed = false;
  const draw = () => {
    if (!state.complete || !state.naturalWidth) return;
    if (!productFailed && (!product.complete || !product.naturalWidth)) return;
    context.clearRect(0, 0, 120, 147);
    if (state.complete && state.naturalWidth) context.drawImage(state, 0, 0, 120, 147);
    if (product.complete && product.naturalWidth) {
      const size = isDefault ? 54 : 72;
      const scale = Math.min(size / product.naturalWidth, size / product.naturalHeight);
      const width = product.naturalWidth * scale;
      const height = product.naturalHeight * scale;
      context.drawImage(product, (120 - width) / 2, 57 - height / 2, width, height);
    }
    onLoad();
  };
  state.onload = product.onload = draw;
  product.onerror = () => {
    isDefault = true;
    if (product.src !== new URL(defaultIcon, location.href).href) {
      product.src = defaultIcon;
    } else {
      productFailed = true;
      draw();
    }
  };
  state.src = getDeviceStatusIcon(device);
  product.src = getDeviceProductIcon(device);
  return canvas;
}
