/**
 * useOverlayPolylineLayer
 *
 * 轨迹线层：负责折线数据清洗、轨迹线创建、增量更新和缓存复用。
 *
 * 坐标异常和高度缺失在业务轨迹链路写入前处理，本层保持点序与末点坐标不变。
 *
 * 轨迹线更新机制：
 *   addLine 返回 { updateFn, appendFn, entityId }，实时点走 appendFn 只转换新增点
 *   由于 CallbackProperty 每次渲染帧都会重新调用 positionsRef.value，线条实时刷新，无需重建 entity。
 *
 * lineEntities 缓存 Map：
 *   - key: lineId（格式：line_${Date.now()}_${随机字符串}）
 *   - value: { entity, positionsRef }
 *   切换防区时 clearLineEntities() 清空此 Map，runtime.clearTrackedEntities() 兜底清理 Cesium entities。
 *
 * updatePolylinePositions 两层兼容：
 *   1. 优先走 lineEntities 缓存更新 positionsRef.value（推荐路径）
 *   2. 找不到时降级走旧版 viewer.entities.getById + ConstantProperty 直接改 polyline
 */

import * as Cesium from "cesium";
import { logTrajectoryDebug } from "../runtimeTypes";
import type { OverlayRuntime } from "../runtimeTypes";
import { normalizeTrajectoryTexture, type TrajectoryTexture } from "./trajectoryTexture";
import { TrajectoryTextureMaterialProperty } from "./trajectoryTextureMaterial";

type LineStyle = {
  color: string | Cesium.Color;
  texture?: TrajectoryTexture;
};

const createLineMaterial = ({ color, texture }: LineStyle) => {
  const value = typeof color === "string" ? Cesium.Color.fromCssColorString(color) : color;
  if (texture === undefined) return new Cesium.ColorMaterialProperty(value);
  return new TrajectoryTextureMaterialProperty(value, texture);
};

// 轨迹线层负责折线数据清洗、轨迹线创建、增量更新和缓存复用。
export function useOverlayPolylineLayer(runtime: OverlayRuntime) {
  // 清洗只在数据变更时执行，避免 CallbackProperty 在每个渲染帧重复扫描整条轨迹。
  const preparePositions = (positions: Cesium.Cartesian3[]) => {
    // 不改变点序和末点坐标，保证 positions 与 rawPoints 一一对应，
    // 同时避免平滑/跳点过滤造成图标与轨迹末端偏离。
    return positions;
  };

  const getRenderHeight = (height: any, heightOffset = 0) => {
    const heightNum = Number(height ?? 0);
    if (!Number.isFinite(heightNum)) return Math.max(0, heightOffset);
    return Math.max(0, heightNum + heightOffset);
  };

  // 按 lineId 缓存轨迹线实体和 positionsRef，避免每次都删线重建。
  const lineEntities = new Map<
    string,
    { entity: Cesium.Entity; positionsRef: { value: Cesium.Cartesian3[] }; rawPoints: number[][]; heightOffset: number }
  >();

  /**
   * 创建轨迹线实体，线条压在最底部（lowerToBottom）给图标留层级。
   * @returns { updateFn, entityId } — updateFn 用于后续增量追加轨迹点，无需重建线条
   */
  const addLine = (
    points: any[],
    color: string | Cesium.Color,
    heightOffset = 0,
    style: { width?: number; lowerToBottom?: boolean; texture?: TrajectoryTexture } = {},
  ) => {
    if (!runtime.viewer.value) return null;

    const positions = runtime.normalizePositions(points);
    if (!positions || positions.length < 2) return null;

    const cartesianPositions = positions.map((point: any) =>
      Cesium.Cartesian3.fromDegrees(point[0], point[1], getRenderHeight(point[2], heightOffset)),
    );
    const positionsRef = { value: preparePositions(cartesianPositions) };
    const positionsCallback = new Cesium.CallbackProperty(
      () => positionsRef.value,
      false,
    );
    let lastColor = color;
    let opacity = 1;
    let lastTexture = normalizeTrajectoryTexture(style.texture);
    const material = createLineMaterial({ color, texture: lastTexture });
    const lineId = `line_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    const entity = runtime.viewer.value.entities.add({
      id: lineId,
      polyline: {
        positions: positionsCallback,
        width: style.width ?? 5,
        arcType: Cesium.ArcType.NONE,
        clampToGround: false,
        material,
        // 保留正常深度遮挡，让连接处的图标覆盖轨迹，避免遮挡失败后再次补画线条。
        granularity: 999999,
        classificationType: Cesium.ClassificationType.BOTH,
      },
    });

    lineEntities.set(lineId, {
      entity,
      positionsRef,
      rawPoints: positions.map((point: any) => [Number(point[0]), Number(point[1]), Number(point[2] ?? 0)]),
      heightOffset,
    });
    runtime.trackEntity(entity);
    logTrajectoryDebug("overlay-created", () => ({
      entityId: lineId,
      normalizedPoints: positions,
      heightOffset,
      cartesianPositions,
    }));
    if (style.lowerToBottom !== false) {
      try {
        // 轨迹线始终压在最底部，给无人机/设备图标留出更高层级。
        (runtime.viewer.value.entities as any).lowerToBottom(entity);
      } catch {
        // 实体顺序调整失败时静默降级，仍保留线条功能。
      }
    }

    const updateFn = (newPoints: any[]) => {
      const entry = lineEntities.get(lineId);
      if (!entry) return;

      const newPositions = runtime.normalizePositions(newPoints);
      if (!newPositions || newPositions.length < 2) return;

      entry.rawPoints = newPositions.map((point: any) => [Number(point[0]), Number(point[1]), Number(point[2] ?? 0)]);
      entry.positionsRef.value = preparePositions(entry.rawPoints.map((point) => Cesium.Cartesian3.fromDegrees(point[0], point[1], getRenderHeight(point[2], entry.heightOffset))));
      logTrajectoryDebug("overlay-replaced", () => ({
        entityId: lineId,
        rawPoints: entry.rawPoints,
        heightOffset: entry.heightOffset,
        positionCount: entry.positionsRef.value.length,
      }));
      runtime.requestRender();
    };

    const appendBatchFn = (points: any[]) => {
      const entry = lineEntities.get(lineId);
      if (!entry) return false;
      let appended = false;
      for (const point of points) {
        if (!Array.isArray(point) || point.length < 2) continue;
        const lon = Number(point[0]);
        const lat = Number(point[1]);
        const height = Number(point[2] ?? 0);
        if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(height)) continue;
        entry.rawPoints.push([lon, lat, height]);
        entry.positionsRef.value.push(Cesium.Cartesian3.fromDegrees(lon, lat, getRenderHeight(height, entry.heightOffset)));
        appended = true;
      }
      if (entry.rawPoints.length > 600) {
        entry.rawPoints.splice(0, entry.rawPoints.length - 600);
        entry.positionsRef.value.splice(0, entry.positionsRef.value.length - 600);
      }
      logTrajectoryDebug("overlay-appended", () => ({
        entityId: lineId,
        appendedPoints: points,
        pointCount: entry.rawPoints.length,
        positionCount: entry.positionsRef.value.length,
      }));
      if (appended) runtime.requestRender();
      return appended;
    };

    const appendFn = (point: any[]) => {
      const previous = lineEntities.get(lineId)?.rawPoints.at(-1);
      if (previous && previous.every((value, axis) => value === Number(point?.[axis] ?? 0))) return false;
      return appendBatchFn([point]);
    };
    const trimStartFn = (count: number) => {
      const entry = lineEntities.get(lineId);
      if (!entry || !Number.isFinite(count) || count <= 0) return;
      const removed = Math.min(Math.floor(count), entry.rawPoints.length);
      entry.rawPoints.splice(0, removed);
      entry.positionsRef.value.splice(0, removed);
      if (removed) runtime.requestRender();
    };
    const setStyleFn = ({ color: nextColor, texture }: LineStyle) => {
      const nextTexture = normalizeTrajectoryTexture(texture);
      if (nextColor === lastColor && nextTexture === lastTexture) return;
      const entry = lineEntities.get(lineId);
      if (!entry?.entity.polyline) return;
      const base = typeof nextColor === "string" ? Cesium.Color.fromCssColorString(nextColor) : nextColor;
      const nextMaterial = createLineMaterial({ color: base.withAlpha(base.alpha * opacity), texture: nextTexture });
      entry.entity.polyline.material = nextMaterial;
      lastColor = nextColor;
      lastTexture = nextTexture;
      runtime.requestRender();
    };
    // 兼容其他调用方：仅更新颜色时保留当前纹理。
    const setColorFn = (nextColor: string | Cesium.Color) =>
      setStyleFn({ color: nextColor, texture: lastTexture });
    const setOpacityFn = (next: number) => {
      if (opacity === next || !entity.polyline) return;
      opacity = next;
      const base = typeof lastColor === "string" ? Cesium.Color.fromCssColorString(lastColor) : lastColor;
      entity.polyline.material = createLineMaterial({ color: base.withAlpha(base.alpha * opacity), texture: lastTexture });
      runtime.requestRender();
    };
    return {
      updateFn,
      appendFn,
      appendBatchFn,
      trimStartFn,
      setColorFn,
      setStyleFn,
      setOpacityFn,
      entityId: lineId,
    };
  };

  /**
   * 增量更新轨迹线（推荐路径：走缓存 Map 直接写 positionsRef；
   * 降级路径：找不到时用旧版 ConstantProperty 直接改 polyline）。
   * @returns 是否更新成功
   */
  const updatePolylinePositions = (id: string, points: any[]) => {
    const entry = lineEntities.get(id);
    if (entry) {
      entry.rawPoints = runtime.normalizePositions(points).map((point: any) =>
        [Number(point[0]), Number(point[1]), Number(point[2] ?? 0)],
      );
      const nextPositions = entry.rawPoints.map((point) =>
        Cesium.Cartesian3.fromDegrees(point[0], point[1], getRenderHeight(point[2], entry.heightOffset)),
      );
      entry.positionsRef.value = preparePositions(nextPositions);
      runtime.requestRender();
      return true;
    }

    if (!runtime.viewer.value || !id) return false;
    const entity = runtime.viewer.value.entities.getById(id) as any;
    if (!entity?.polyline) return false;

    try {
      const flat: number[] = [];
      for (const point of points ?? []) {
        if (!Array.isArray(point) || (point.length !== 2 && point.length !== 3)) continue;
        const lon = Number(point[0]);
        const lat = Number(point[1]);
        const height = getRenderHeight(point.length === 3 ? point[2] : 0);
        if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(height)) {
          continue;
        }
        flat.push(lon, lat, height);
      }

      entity.polyline.positions = new Cesium.ConstantProperty(
        Cesium.Cartesian3.fromDegreesArrayHeights(flat),
      );
      runtime.requestRender();
      return true;
    } catch (error) {
      console.warn("updatePolylinePositions failed:", error);
      return false;
    }
  };

  // 轨迹线删除时同步清理 lineEntities 缓存（Cesium 实体由 runtime.clearTrackedEntities 兜底清理）。
  const deleteLineEntity = (id: string | number) => {
    return lineEntities.delete(String(id));
  };

  // 页面或防区整体清空时，统一重置轨迹线缓存表。
  const clearLineEntities = () => {
    lineEntities.clear();
  };

  return {
    lineEntities,
    addLine,
    updatePolylinePositions,
    deleteLineEntity,
    clearLineEntities,
  };
}
