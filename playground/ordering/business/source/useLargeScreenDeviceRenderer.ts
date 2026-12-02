import * as Cesium from "cesium";
import { ref, shallowRef, watch, type Ref } from "vue";
import { createDeviceMapIcon, getDeviceProductIcon, getDeviceStatusIcon } from "./deviceIcon";
import { createDeviceBillboardImageUpdater } from "../imageAdapter";
import {
  resolveLargeScreenDeviceOnlineStatus,
  isLargeScreenCounterDevice,
  resolveLargeScreenDeviceType,
  type LargeScreenDeviceRecord,
} from "./useLargeScreenDeviceData";
import { getCountermeasureRemainingSeconds, isContinuousCountermeasure } from "./countermeasureCountdown";

/**
 * useLargeScreenDeviceRenderer
 *
 * 核心职责：设备在地图上的绘制（icon / label / dashed circle），及图层的整体清理
 *
 * 两种实体类型：
 *   DeviceMarkerEntity   → icon + label（始终成对，id 结构为 { icon, label }）
 *   DeviceRangeEntity    → dashed circle（检测范围圈，独立实体）
 *
 * 显隐过滤逻辑（renderDeviceLayer 内部）：
 *   1. 型号开关为 false 时隐藏该型号设备，未配置的型号默认可见
 *   2. 在线状态过滤：isHidingOfflineDevice（显示离线）= true 时渲染离线设备，
 *      isHidingOnlineDevice（显示在线）= true 时渲染在线设备
 *   3. 范围圈过滤：isHidingRange = true 且 detectionRange > 0 时才画虚线圆
 *
 * 增量同步策略：按 deviceNo 复用图标与标签；位置相对上次绘制移动至少 1 米才更新。
 *   状态图片变化时异步替换纹理，加载期间保留原图；仅移除不再可见的设备。
 *
 * 图层数据结构：
 *   deviceMarkerIds：记录每个设备的 icon/label entity id 及元数据（deviceNo, deviceModel, online 等）
 *   deviceCircleLineMarkerIds：记录每个设备的虚线圆 entity 及元数据
 *
 * icon 图标规则：按归一化后的设备类型和在线状态选择对应资源。
 */

type DeviceMarkerEntity = {
  key: string | number;
  deviceNo: string | number;
  id: { icon?: string | number; label?: string | number };
  status: number;
  deviceModel: string;
  isActive: boolean;
  online?: number;
  longitude: number | string;
  latitude: number | string;
};

type DeviceRangeEntity = {
  key: string | number;
  status: number;
  deviceModel: string;
  id: any;
  detectionRange?: number;
  online?: number;
  longitude: number | string;
  latitude: number | string;
};

type DeviceRangeEffect = {
  signature: string;
  cleanups: Array<() => void>;
};

type UseLargeScreenDeviceRendererOptions = {
  optoelectronicTargets?: Ref<Record<string, { longitude: number; latitude: number }>>;
  viewer: Ref<any>;
  addIcon: (...args: any[]) => any;
  addLabel: (options: any) => any;
  addDashedCircle: (options: any) => any;
  removeIcon: (id: any) => void;
  removeDashedCircle: (viewer: any, entity: any) => void;
  onBeforeClear?: () => void;
};

type RenderDeviceLayerOptions = {
  devices: LargeScreenDeviceRecord[];
  isHidingOfflineDevice: boolean;
  isHidingOnlineDevice: boolean;
  isHidingRange: boolean;
  isShowingCountermeasureArea: boolean;
  isShowingOptoelectronicArea: boolean;
  isShowingRadarArea: boolean;
  countermeasureDeviceVisibility: Record<'countering' | 'online' | 'offline', boolean>;
  isHidingDeviceModel: Record<string, boolean>;
};

// 设备渲染层只负责 icon / label / range 的绘制与清理。
export function useLargeScreenDeviceRenderer(
  options: UseLargeScreenDeviceRendererOptions,
) {
  const deviceMarkerIds = ref<DeviceMarkerEntity[]>([]);
  // 保留名称实体，避免轮询时与雷达角度标签一起反复回收、重建字形。
  const deviceLabels = new Map<string, Cesium.Entity>();
  const deviceIcons = new Map<string, {
    entity: Cesium.Entity;
    imageKey: string;
    longitude: number;
    latitude: number;
    imageUpdater: ReturnType<typeof createDeviceBillboardImageUpdater>;
  }>();
  // Cesium 实体保持原始引用，防止响应式代理干扰实体清理和引用比较。
  const deviceCircleLineMarkerIds = shallowRef<DeviceRangeEntity[]>([]);
  // 每台设备的范围、扫描、光电扇形独立持有实体和清理函数。
  const rangeEffects = new Map<string, DeviceRangeEffect>();
  const sectorUpdates = new Set<() => void>();
  watch(() => options.optoelectronicTargets?.value, () => {
    sectorUpdates.forEach((update) => update());
    options.viewer.value?.scene?.requestRender();
  });
  const counterLabelIds = new Set<string>();
  const rendered = new Map<string, {
    icon: any;
    label: any;
    longitude: number;
    latitude: number;
    imageKey: string;
    imageVersion: number;
  }>();
  let rangeSignature = "";
  let countdownTimer: ReturnType<typeof setInterval> | null = null;

  const formatCountdown = (device: LargeScreenDeviceRecord) => {
    if (isContinuousCountermeasure(device.suppressionDuration) ||
      isContinuousCountermeasure(device.countermeasureEndCountdown)) return "持续反制";
    const remaining = getCountermeasureRemainingSeconds(
      device.countermeasureEndCountdown,
      device.countermeasureCountdownReceivedAt,
      Date.now(),
    );
    if (remaining == null) return "反制中";
    return `反制中 ${Math.floor(remaining / 60).toString().padStart(2, "0")}:${(remaining % 60).toString().padStart(2, "0")}`;
  };

  const updateCountdownLabels = (devices: LargeScreenDeviceRecord[]) => {
    const viewer = options.viewer.value;
    if (!viewer?.entities) return;
    for (const device of devices) {
      if (!device.countermeasureExecuting || resolveLargeScreenDeviceOnlineStatus(device) !== 1) continue;
      const marker = deviceMarkerIds.value.find((item) => String(item.deviceNo) === String(device.deviceNo));
      const id = marker?.id.label;
      if (id == null) continue;
      const label = viewer.entities.getById(String(id))?.label;
      if (label) label.text = new Cesium.ConstantProperty(
        `${device.deviceName || device.deviceNo}\n${formatCountdown(device)}`,
      );
    }
    viewer.scene?.requestRender();
  };

  // 范围圈必须在 Cesium 内贴地绘制；DOM 覆盖层会遮住画布内所有轨迹和图标。
  const addCounterRangeOverlay = (
    effect: DeviceRangeEffect,
    longitude: number,
    latitude: number,
    state: "offline" | "online" | "countering",
    device: LargeScreenDeviceRecord,
  ) => {
    const viewer = options.viewer.value;
    const radius = Number(device.effectiveRange);
    if (!viewer?.scene || !Number.isFinite(radius) || radius <= 0) return;
    const color = Cesium.Color.fromCssColorString(
      state === "offline" ? "#A3A3A3" : state === "countering" ? "#EB9C13" : "#0062FF",
    );
    // 告警区域固定在 0 层；反制范围及波纹位于其上，仍保持贴地。
    const zIndex = { offline: 10, online: 20, countering: 30 }[state];
    const entities: Cesium.Entity[] = [];
    entities.push(viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(longitude, latitude),
      ellipse: {
        semiMajorAxis: radius,
        semiMinorAxis: radius,
        material: color.withAlpha(0.4),
        classificationType: Cesium.ClassificationType.TERRAIN,
        zIndex,
      },
    }));
    const center = Cesium.Cartesian3.fromDegrees(longitude, latitude);
    const frame = Cesium.Transforms.eastNorthUpToFixedFrame(center);
    const circlePositions = (distance: number, startAngle = 0, sweepAngle = Math.PI * 2, segments = 128) => {
      return Array.from({ length: segments + 1 }, (_, index) => {
        const angle = startAngle + index / segments * sweepAngle;
        return Cesium.Matrix4.multiplyByPoint(frame,
          new Cesium.Cartesian3(Math.cos(angle) * distance, Math.sin(angle) * distance, 0),
          new Cesium.Cartesian3());
      });
    };
    // 屏幕空间虚线材质在圆周转向处会改变相位，出现长短不一。
    // 改用等角度短圆弧，虚线和空隙各占半个周期，首尾间距也一致。
    const dashCount = state === "countering" ? 1 : 96;
    const angleStep = Math.PI * 2 / dashCount;
    for (let index = 0; index < dashCount; index++) {
      entities.push(viewer.entities.add({
        polyline: {
          positions: state === "countering"
            ? circlePositions(radius)
            : circlePositions(radius, index * angleStep, angleStep / 2, 4),
          clampToGround: true,
          width: state === "countering" ? 2 : 4,
          material: color,
          classificationType: Cesium.ClassificationType.TERRAIN,
          zIndex,
        },
      }));
    }
    const startedAt = performance.now();
    if (state === "countering") {
      for (let index = 0; index < 3; index++) {
        const progress = () => ((performance.now() - startedAt + index * 1200) % 3600) / 3600;
        entities.push(viewer.entities.add({
          polyline: {
            positions: new Cesium.CallbackProperty(() => circlePositions(Math.max(1, radius * progress())), false),
            clampToGround: true,
            width: 12,
            material: new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(() => color.withAlpha(0.7 * (1 - progress())), false)),
            classificationType: Cesium.ClassificationType.TERRAIN,
            zIndex: zIndex + 1,
          },
        }));
      }
    }
    // requestRenderMode 下也持续推进波纹，清理设备时同步停止。
    const requestRender = () => viewer.scene.requestRender();
    if (state === "countering") viewer.scene.postRender.addEventListener(requestRender);
    viewer.scene.requestRender();
    effect.cleanups.push(() => {
      if (state === "countering") viewer.scene.postRender.removeEventListener(requestRender);
      entities.forEach((entity) => viewer.entities.remove(entity));
    });
  };

  const addRadarScan = (
    effect: DeviceRangeEffect,
    longitude: number,
    latitude: number,
    radius: number,
    scanning: boolean,
  ) => {
    const viewer = options.viewer.value;
    if (!viewer?.entities || !viewer.scene) return;
    const center = Cesium.Cartesian3.fromDegrees(longitude, latitude);
    const frame = Cesium.Transforms.eastNorthUpToFixedFrame(center);
    const startedAt = performance.now();
    const color = Cesium.Color.fromCssColorString("#00D6A0");
    const entities: Cesium.Entity[] = [];
    const radarLabelIds: Array<string | number> = [];
    const addRadarLabel = (
      position: Cesium.Cartesian3,
      text: string,
      pixelOffset: Cesium.Cartesian2,
    ) => {
      // 与设备名称使用同一标签入口，不依赖地形贴地回调完成后才显示。
      const cartographic = Cesium.Cartographic.fromCartesian(position);
      const label = options.addLabel({
        position: [
          Cesium.Math.toDegrees(cartographic.longitude),
          Cesium.Math.toDegrees(cartographic.latitude),
          0,
        ],
        text,
        font: "14px sans-serif",
        fillColor: color,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        heightReference: Cesium.HeightReference.NONE,
        pixelOffset,
        showBackground: false,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      if (label?.label) {
        // 封装未透传距离属性，直接设置实体；距离与角度文字同时显隐。
        label.label.distanceDisplayCondition = new Cesium.ConstantProperty(
          new Cesium.DistanceDisplayCondition(0, Math.min(radius, 1000) * 12),
        );
      }
      if (label?.id != null) radarLabelIds.push(label.id);
    };
    // 内圈间距固定为 1 km，另保留实际侦测范围边界，避免重复绘制。
    const ringRadii: number[] = [];
    for (let distance = 1000; distance < radius; distance += 1000) {
      ringRadii.push(distance);
    }
    ringRadii.push(radius);
    // 静态刻度圈与动态扇形分别缓存，启停扫描不会重建刻度圈和文字。
    for (const ringRadius of scanning ? [] : ringRadii) {
      const isOuterRing = ringRadius === radius;
      entities.push(viewer.entities.add({
        polyline: {
          positions: Array.from({ length: 129 }, (_, index) => {
            const angle = index / 128 * Math.PI * 2;
            return Cesium.Matrix4.multiplyByPoint(
              frame,
              new Cesium.Cartesian3(Math.sin(angle) * ringRadius, Math.cos(angle) * ringRadius, 0),
              new Cesium.Cartesian3(),
            );
          }),
          clampToGround: true,
          width: isOuterRing ? 3 : 2,
          material: color.withAlpha(isOuterRing ? 1 : 0.35),
          classificationType: Cesium.ClassificationType.TERRAIN,
          zIndex: 6,
        },
      }));
      // 内圈和最外边框均标注实际距离，放在 60° 与 90° 之间并向下偏移。
      const distanceAngle = Cesium.Math.toRadians(75);
      const distancePosition = Cesium.Matrix4.multiplyByPoint(
        frame,
        new Cesium.Cartesian3(
          Math.sin(distanceAngle) * ringRadius,
          Math.cos(distanceAngle) * ringRadius,
          0,
        ),
        new Cesium.Cartesian3(),
      );
      addRadarLabel(
        distancePosition,
        `${ringRadius / 1000}km`,
        new Cesium.Cartesian2(0, 12),
      );
    }
    // ENU 局部坐标：东为 x、北为 y；方位角从正北起顺时针增加。
    // 优先沿第一条同心圆标注；范围不足 1 km 时沿实际边框标注。
    const angleLabelRadius = ringRadii[0];
    for (let degrees = 0; !scanning && degrees < 360; degrees += 30) {
      const angle = Cesium.Math.toRadians(degrees);
      const edge = Cesium.Matrix4.multiplyByPoint(
        frame,
        new Cesium.Cartesian3(Math.sin(angle) * radius, Math.cos(angle) * radius, 0),
        new Cesium.Cartesian3(),
      );
      const labelPosition = Cesium.Matrix4.multiplyByPoint(
        frame,
        new Cesium.Cartesian3(Math.sin(angle) * angleLabelRadius, Math.cos(angle) * angleLabelRadius, 0),
        new Cesium.Cartesian3(),
      );
      entities.push(viewer.entities.add({
        polyline: {
          positions: [center, edge],
          clampToGround: true,
          width: 2,
          material: color.withAlpha(0.4),
          classificationType: Cesium.ClassificationType.TERRAIN,
          zIndex: 6,
        },
      }));
      // 同时横向、纵向错开，正北和正南的文字也不会压住角度线。
      addRadarLabel(labelPosition, `${degrees}°`, new Cesium.Cartesian2(18, -12));
    }
    // 分层扇形形成扫描拖尾，所有顶点限制在侦测范围内。
    for (let band = 0; scanning && band < 8; band++) {
      entities.push(viewer.entities.add({
        polygon: {
          hierarchy: new Cesium.CallbackProperty(() => {
            const heading = ((performance.now() - startedAt) % 4000) / 4000 * Math.PI * 2;
            const start = heading - (band + 1) * Math.PI / 32;
            const points = [center];
            for (let index = 0; index <= 4; index++) {
              const angle = start + index / 4 * Math.PI / 32;
              points.push(Cesium.Matrix4.multiplyByPoint(
                frame,
                new Cesium.Cartesian3(Math.sin(angle) * radius, Math.cos(angle) * radius, 0),
                new Cesium.Cartesian3(),
              ));
            }
            return new Cesium.PolygonHierarchy(points);
          }, false),
          material: color.withAlpha(0.4 * (1 - band / 8)),
          classificationType: Cesium.ClassificationType.TERRAIN,
          zIndex: 5,
        },
      }));
    }
    const requestRender = () => viewer.scene.requestRender();
    if (scanning) viewer.scene.postRender.addEventListener(requestRender);
    viewer.scene.requestRender();
    effect.cleanups.push(() => {
      if (scanning) viewer.scene.postRender.removeEventListener(requestRender);
      radarLabelIds.forEach((id) => options.removeIcon({ label: id }));
      entities.forEach((entity) => viewer.entities.remove(entity));
    });
  };

  const addOptoelectronicDetectionSector = (
    effect: DeviceRangeEffect,
    deviceId: string | number,
    longitude: number,
    latitude: number,
    radius: number,
  ) => {
    const viewer = options.viewer.value;
    if (!viewer?.entities || !Number.isFinite(radius) || radius <= 0) return;
    // Web Mercator 在极区会压平贴地边线的方向；只跳过扇形，不改变设备及坐标。
    if (
      viewer.scene?.mapProjection instanceof Cesium.WebMercatorProjection &&
      Math.abs(latitude) > Cesium.Math.toDegrees(Cesium.WebMercatorProjection.MaximumLatitude)
    ) {
      console.warn("[设备地图] 光电扇形坐标超出 Web Mercator 支持范围，跳过扇形绘制", {
        deviceId,
        longitude,
        latitude,
        radius,
      });
      return;
    }
    const center = Cesium.Cartesian3.fromDegrees(longitude, latitude);
    const frame = Cesium.Transforms.eastNorthUpToFixedFrame(center);
    const inverseFrame = Cesium.Matrix4.inverseTransformation(frame, new Cesium.Matrix4());
    let bearing = 0;
    let displayedBearing = 0;
    let targetDistance: number | undefined;
    const getTarget = () =>
      options.optoelectronicTargets?.value[String(deviceId)];
    const updateTarget = () => {
      const target = getTarget();
      bearing = 0;
      targetDistance = undefined;
      if (!target) return;
      const targetPosition = Cesium.Cartesian3.fromDegrees(target.longitude, target.latitude);
      const local = Cesium.Matrix4.multiplyByPoint(inverseFrame, targetPosition, new Cesium.Cartesian3());
      // 方位角以正北为 0°，顺时针增加；同位置时保留默认朝北。
      if (Math.hypot(local.x, local.y) > 0.001) {
        bearing = Cesium.Math.toDegrees(Math.atan2(local.x, local.y));
      }
      targetDistance = Cesium.Cartesian3.distance(center, targetPosition);
    };
    updateTarget();
    displayedBearing = bearing;
    // 左右各 15°，半径保持接口范围约束，不随目标距离扩大。
    const pointAt = (degrees: number) => {
      const angle = Cesium.Math.toRadians(degrees + displayedBearing);
      const point = Cesium.Matrix4.multiplyByPoint(
        frame,
        new Cesium.Cartesian3(Math.sin(angle) * radius, Math.cos(angle) * radius, 0),
        new Cesium.Cartesian3(),
      );
      return Cesium.Ellipsoid.WGS84.scaleToGeodeticSurface(point)!;
    };
    const deepColor = Cesium.Color.fromCssColorString("#00D85A").withAlpha(0.72);
    const lightColor = Cesium.Color.fromCssColorString("#8AFFAE").withAlpha(0.24);
    // 使用奇数分片，让正中间落在同一片内部，避免中心轴处的拼接缝。
    const segments = 61;
    const arc = Array.from({ length: segments + 1 }, (_, index) =>
      pointAt(-15 + index * 30 / segments),
    );
    const slices: Cesium.Entity[] = [];
    const trackingConfirmed = () => Boolean(getTarget());
    for (let index = 0; index < segments; index++) {
      const distanceFromCenter = Math.abs((index + 0.5) / segments * 2 - 1);
      // 平滑曲线让中心保持饱满绿色，两侧柔和淡出，避免线性渐变的生硬过渡。
      const fade = distanceFromCenter * distanceFromCenter * (3 - 2 * distanceFromCenter);
      const slice = viewer.entities.add({
        show: trackingConfirmed(),
        polygon: {
          hierarchy: new Cesium.PolygonHierarchy([center, arc[index], arc[index + 1]]),
          outline: false,
          material: Cesium.Color.lerp(deepColor, lightColor, fade, new Cesium.Color()),
          classificationType: Cesium.ClassificationType.TERRAIN,
          zIndex: 5,
        },
      });
      slices.push(slice);
    }
    // 只描绘扇形外轮廓，避免内部切片边界影响渐变的连续观感。
    const boundary = viewer.entities.add({
      show: trackingConfirmed(),
      polyline: {
        positions: [center, ...arc, center],
        clampToGround: true,
        width: 1,
        material: Cesium.Color.fromCssColorString("#58D98A").withAlpha(0.3),
        classificationType: Cesium.ClassificationType.TERRAIN,
        zIndex: 6,
      },
    });
    const drawSector = () => {
      const nextArc = Array.from({ length: segments + 1 }, (_, index) =>
        pointAt(-15 + index * 30 / segments),
      );
      slices.forEach((slice, index) => {
        (slice.polygon!.hierarchy as Cesium.ConstantProperty).setValue(
          new Cesium.PolygonHierarchy([center, nextArc[index], nextArc[index + 1]]),
        );
      });
      (boundary.polyline!.positions as Cesium.ConstantProperty).setValue([center, ...nextArc, center]);
      viewer.scene?.requestRender();
    };
    let animationFrame: number | null = null;
    let lastFrameAt = 0;
    const shortestAngle = (from: number, to: number) =>
      ((to - from + 540) % 360 + 360) % 360 - 180;
    const animate = (time: number) => {
      animationFrame = null;
      const elapsed = time - lastFrameAt;
      // 最多 30 次/秒更新几何；使用时间相关插值，帧率变化时转向速度保持一致。
      if (elapsed < 1000 / 30) {
        animationFrame = requestAnimationFrame(animate);
        return;
      }
      lastFrameAt = time;
      const delta = shortestAngle(displayedBearing, bearing);
      displayedBearing += delta * (1 - Math.exp(-Math.min(elapsed, 100) / 180));
      const finished = Math.abs(shortestAngle(displayedBearing, bearing)) < 0.05;
      if (finished) displayedBearing = bearing;
      drawSector();
      if (!finished) animationFrame = requestAnimationFrame(animate);
    };
    const updateSector = () => {
      updateTarget();
      const visible = trackingConfirmed();
      slices.forEach((slice) => { slice.show = visible; });
      boundary.show = visible;
      boundary.properties = new Cesium.PropertyBag({ targetDistance, bearing });
      // 新推送只更新目标角度，延续当前显示角度，不重启动画或跳回起点。
      if (animationFrame == null && Math.abs(shortestAngle(displayedBearing, bearing)) >= 0.05) {
        lastFrameAt = performance.now();
        animationFrame = requestAnimationFrame(animate);
      }
    };
    effect.cleanups.push(() => {
      if (animationFrame != null) cancelAnimationFrame(animationFrame);
      animationFrame = null;
      sectorUpdates.delete(updateSector);
      slices.forEach((slice) => viewer.entities.remove(slice));
      viewer.entities.remove(boundary);
    });
    sectorUpdates.add(updateSector);
    updateSector();
    viewer.scene?.requestRender();
  };

  // gd 图片源为 114×144，和雷达/干扰设备资源同一套画布比例；统一按
  // 40×49 显示，避免地图缩放时光电图标单独变大或变形。
  const deviceIconSize = { width: 40, height: 49 } as const;

  // 清波前回调（由外层注入，触发告警模块清波逻辑）
  const clearDeviceWave = () => {
    options.onBeforeClear?.();
  };

  const clearRanges = () => {
    rangeEffects.forEach((effect) => {
      effect.cleanups.forEach((cleanup) => cleanup());
    });
    rangeEffects.clear();
    sectorUpdates.clear();
    deviceCircleLineMarkerIds.value = [];
  };

  // 防区切换或卸载时全量清空；普通刷新通过设备 ID 增量更新。
  const clearRenderedDevices = () => {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = null;
    counterLabelIds.clear();
    clearRanges();
    deviceIcons.forEach(({ entity, imageUpdater }) => {
      imageUpdater.dispose();
      options.removeIcon({ icon: entity.id });
    });
    deviceIcons.clear();
    deviceLabels.forEach((label) => options.removeIcon({ label: label.id }));
    deviceLabels.clear();
    deviceMarkerIds.value = [];
    clearDeviceWave();
  };

  /**
   * 增量更新设备图层，保留现有实体及未变化的范围动画。
   * 过滤顺序：型号可见 → 上下线状态（1=在线，2=离线）→ 经纬度有效性 → 检测范围圈
   * 每个设备同时注册 iconEntity 和 labelEntity，id 合并为 { icon, label } 结构
   */
  const renderDeviceLayer = ({
    devices,
    isHidingOfflineDevice,
    isHidingOnlineDevice,
    isHidingRange,
    isShowingCountermeasureArea,
    isShowingOptoelectronicArea,
    isShowingRadarArea,
    countermeasureDeviceVisibility,
    isHidingDeviceModel,
  }: RenderDeviceLayerOptions) => {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = null;
    counterLabelIds.clear();
    const previousMarkers = new Map(
      deviceMarkerIds.value.map((marker) => [String(marker.deviceNo), marker]),
    );
    const nextMarkers: DeviceMarkerEntity[] = [];
    const visibleEffects = new Set<string>();
    const syncRangeEffect = (
      deviceKey: string,
      kind: string,
      parameters: unknown[],
      create: (effect: DeviceRangeEffect) => void,
    ) => {
      if (!options.viewer.value?.entities) return;
      const key = JSON.stringify([deviceKey, kind]);
      visibleEffects.add(key);
      const signature = JSON.stringify(parameters);
      const previous = rangeEffects.get(key);
      if (previous?.signature === signature) return;
      previous?.cleanups.forEach((cleanup) => cleanup());
      const effect: DeviceRangeEffect = { signature, cleanups: [] };
      rangeEffects.set(key, effect);
      create(effect);
    };
    const visibleLabelKeys = new Set<string>();

    devices.forEach((item) => {
      const deviceType = resolveLargeScreenDeviceType(item);
      const isCounterDevice = isLargeScreenCounterDevice(item);
      const modelVisible = isHidingDeviceModel[item.deviceModel?.trim()] !== false;
      if (!modelVisible) {
        return;
      }
      let longitude = Number(item.longitude);
      let latitude = Number(item.latitude);
      if (
        item.longitude == null ||
        item.latitude == null ||
        !Number.isFinite(longitude) ||
        !Number.isFinite(latitude) ||
        longitude === 0 ||
        latitude === 0 ||
        Math.abs(longitude) > 180 ||
        Math.abs(latitude) > 90
      ) {
        console.warn(
          `[设备地图] ${item.deviceName ?? item.deviceNo} 缺少有效经纬度，无法绘制地图图标`,
          { longitude: item.longitude, latitude: item.latitude },
        );
        return;
      }

      const onlineStatus = resolveLargeScreenDeviceOnlineStatus(item);
      const isOffline = onlineStatus === 0;
      const isCountering =
        isCounterDevice &&
        !isOffline && !!item.countermeasureExecuting;
      const shouldRenderOffline = isOffline && (isCounterDevice
        ? countermeasureDeviceVisibility.offline : isHidingOfflineDevice);
      const shouldRenderOnline = onlineStatus === 1 && (isCounterDevice
        ? countermeasureDeviceVisibility[isCountering ? "countering" : "online"] : isHidingOnlineDevice);
      if (!shouldRenderOffline && !shouldRenderOnline) {
        return;
      }

      const labelKey = String(item.deviceId ?? item.id ?? item.deviceNo);
      let cachedIcon = deviceIcons.get(labelKey);
      const imageKey = JSON.stringify([getDeviceStatusIcon(item), getDeviceProductIcon(item)]);
      if (!cachedIcon || cachedIcon.imageKey !== imageKey) {
        let entry = cachedIcon;
        const icon = createDeviceMapIcon(item, () => {
          // 旧图片加载晚于新状态或设备删除时，不允许回写。
          if (!entry || deviceIcons.get(labelKey) !== entry || entry.imageKey !== imageKey) return;
          const iconEntity = entry.entity;
          if (!iconEntity.billboard) return;
          // Cesium 按图片对象缓存纹理，加载完成后用新画布刷新合成图。
          const copy = document.createElement("canvas");
          copy.width = icon.width; copy.height = icon.height;
          copy.getContext("2d")?.drawImage(icon, 0, 0);
          entry.imageUpdater.update(copy);
          options.viewer.value?.scene?.requestRender();
        });
        if (cachedIcon) {
          // 加载期间保留上一张完整图片。
          cachedIcon.imageKey = imageKey;
        } else {
          const entity = options.addIcon({
            position: [longitude, latitude, 0],
            image: icon,
            size: deviceIconSize,
          });
          if (entity) {
            cachedIcon = {
              entity, imageKey, longitude, latitude,
              imageUpdater: createDeviceBillboardImageUpdater(options.viewer.value, entity),
            };
            deviceIcons.set(labelKey, cachedIcon);
          }
        }
        entry = cachedIcon;
      }
      const iconEntity = cachedIcon?.entity;
      if (cachedIcon && (cachedIcon.longitude !== longitude || cachedIcon.latitude !== latitude)) {
        cachedIcon.entity.position = new Cesium.ConstantPositionProperty(
          Cesium.Cartesian3.fromDegrees(longitude, latitude),
        );
        cachedIcon.longitude = longitude;
        cachedIcon.latitude = latitude;
      }
      // label 绘制：白色描边黑底，偏移到图标下方显示设备名称
      visibleLabelKeys.add(labelKey);
      const labelText = isCountering
        ? `${item.deviceName || item.deviceNo}\n${formatCountdown(item)}`
        : String(item.deviceName ?? item.deviceNo ?? "");
      let label = deviceLabels.get(labelKey);
      if (label) {
        label.position = new Cesium.ConstantPositionProperty(
          Cesium.Cartesian3.fromDegrees(longitude, latitude),
        );
        if (label.label && label.label.text?.getValue(Cesium.JulianDate.now()) !== labelText) {
          label.label.text = new Cesium.ConstantProperty(labelText);
        }
      } else {
        label = options.addLabel({
          position: [longitude, latitude, 0],
          text: labelText,
          font: "16px sans-serif",
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 4,
          pixelOffset: new Cesium.Cartesian2(0, 48),
          showBackground: true,
          backgroundColor: "rgba(0,0,0,0.4)",
        });
        if (label) deviceLabels.set(labelKey, label);
      }

      // JAM 设备在线和离线均按 effectiveRange 半径显示反制范围。
      // 所有侦测设备统一将 detectionRange 直接作为米制半径。
      const detectionRadius = Number(item.detectionRange);
      const showDetectionRange =
        isHidingRange &&
        !isCounterDevice &&
        (deviceType !== "photoelectric" || isShowingOptoelectronicArea) &&
        (deviceType !== "radar" || isShowingRadarArea) &&
        Number.isFinite(detectionRadius) &&
        detectionRadius > 0;
      if (isCounterDevice && isShowingCountermeasureArea) {
        const state = isOffline ? "offline" : isCountering ? "countering" : "online";
        syncRangeEffect(labelKey, "counter", [longitude, latitude, Number(item.effectiveRange), state], (effect) => {
          addCounterRangeOverlay(
            effect,
            longitude,
            latitude,
            state,
            item,
          );
        });
      }
      if (showDetectionRange && deviceType === "photoelectric") {
        syncRangeEffect(labelKey, "sector", [longitude, latitude, detectionRadius], (effect) => {
          addOptoelectronicDetectionSector(
            effect,
            item.deviceId ?? item.id ?? item.deviceNo,
            longitude,
            latitude,
            detectionRadius,
          );
        });
      }
      if (showDetectionRange && deviceType === "radar" && onlineStatus === 1) {
        const geometry = [longitude, latitude, detectionRadius];
        syncRangeEffect(labelKey, "radar-range", geometry, (effect) => {
          addRadarScan(effect, longitude, latitude, detectionRadius, false);
        });
        const scanning = ["RADAR_MECHANICAL_SCAN", "RADAR_PHASE_SCAN"].includes(
          item.radarDeviceStatus?.radarWorkingMode ?? "",
        );
        if (scanning) {
          syncRangeEffect(labelKey, "radar-scan", geometry, (effect) => {
            addRadarScan(effect, longitude, latitude, detectionRadius, true);
          });
        }
      }
      if (showDetectionRange && deviceType !== "radar") {
        syncRangeEffect(labelKey, "detection-circle", [longitude, latitude, detectionRadius], (effect) => {
          const viewer = options.viewer.value;
          const lineId = options.addDashedCircle({
            viewer,
            center: [longitude, latitude, 0],
            radius: detectionRadius,
            color: "#ff0000",
            width: 3,
            dashLength: 15,
          });

          if (!lineId) return;
          deviceCircleLineMarkerIds.value = [...deviceCircleLineMarkerIds.value, {
            key: item.deviceNo,
            status: onlineStatus,
            deviceModel: item.deviceModel,
            id: lineId,
            detectionRange: item.detectionRange,
            online: onlineStatus,
            longitude,
            latitude,
          }];
          effect.cleanups.push(() => {
            options.removeDashedCircle(viewer, lineId);
            deviceCircleLineMarkerIds.value = deviceCircleLineMarkerIds.value.filter(
              (circle) => circle.id !== lineId,
            );
          });
        });
      }

      nextMarkers.push({
        key: item.deviceNo,
        deviceNo: item.deviceNo,
        id: { icon: iconEntity?.id, label: label?.id },
        status: onlineStatus,
        deviceModel: item.deviceModel,
        isActive: previousMarkers.get(String(item.deviceNo))?.isActive ?? false,
        online: onlineStatus,
        longitude,
        latitude,
      });
      if (isCountering && label?.id != null && label.show !== false) counterLabelIds.add(String(label.id));
    });
    deviceIcons.forEach(({ entity, imageUpdater }, key) => {
      if (visibleLabelKeys.has(key)) return;
      imageUpdater.dispose();
      options.removeIcon({ icon: entity.id });
      deviceIcons.delete(key);
    });
    deviceMarkerIds.value = nextMarkers;
    rangeEffects.forEach((effect, key) => {
      if (visibleEffects.has(key)) return;
      effect.cleanups.forEach((cleanup) => cleanup());
      rangeEffects.delete(key);
    });
    deviceLabels.forEach((label, key) => {
      if (visibleLabelKeys.has(key)) return;
      options.removeIcon({ label: label.id });
      deviceLabels.delete(key);
    });
    options.viewer.value?.scene?.requestRender();
    if (counterLabelIds.size) {
      countdownTimer = setInterval(() => updateCountdownLabels(devices), 1000);
    }
  };

  const hasRenderedDeviceMarker = (deviceNo: string | number) =>
    deviceMarkerIds.value.some(
      (item) => String(item.deviceNo) === String(deviceNo),
    );

  return {
    deviceMarkerIds,
    deviceCircleLineMarkerIds,
    renderDeviceLayer,
    clearRenderedDevices,
    hasRenderedDeviceMarker,
  };
}
