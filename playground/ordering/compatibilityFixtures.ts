import * as Cesium from "cesium";
import type { OverlayOrderingSession } from "../../src/index";

/** 业务迁移示例：只替换 updater 工厂；原 native ready/parent 流程保留在下方。 */
export function adaptedBusinessImageUpdater(
  viewer: Cesium.Viewer,
  entity: Cesium.Entity,
  ordering: OverlayOrderingSession,
) {
  let native: ReturnType<typeof businessImageUpdater> | undefined;
  let controller: AbortController | undefined;
  let latest: HTMLCanvasElement | undefined;
  let disposed = false;
  let mode = ordering.getStatus().effective;
  let generation = 0;
  let result = "idle";
  const apply = () => {
    controller?.abort();
    const current = ++generation;
    if (disposed || !latest) return;
    if (mode === "native") {
      native ??= businessImageUpdater(viewer, entity);
      native.update(latest);
      result = "native-ready-path";
      return;
    }
    native?.dispose();
    native = undefined;
    controller = new AbortController();
    result = "pending";
    ordering.replaceImage(entity, latest, { signal: controller.signal }).then(() => {
      if (generation === current) result = "draw-submitted";
    }, (error) => {
      if (generation === current) result = `error:${error.code ?? String(error)}`;
    });
  };
  const off = ordering.onStatusChange((status) => {
    if (mode === status.effective) return;
    mode = status.effective;
    apply();
  });
  return {
    update(image: HTMLCanvasElement) { latest = image; apply(); },
    state: () => ({ result, native: native?.state() }),
    dispose() {
      disposed = true;
      generation++;
      off();
      controller?.abort();
      native?.dispose();
      latest = undefined;
    },
  };
}

/** 忠实保留业务 ready/parent 流程，专用于证明接管隐藏后是否仍可收敛。 */
export function businessImageUpdater(viewer: Cesium.Viewer, entity: Cesium.Entity) {
  let fallback: Cesium.Entity | undefined;
  let removeListener: (() => void) | undefined;
  let pendingImage: HTMLCanvasElement | undefined;
  let uploading = false;
  let disposed = false;
  const ready = (target: Cesium.Entity) => {
    const owner = target.entityCollection?.owner as unknown as {
      clustering?: { _billboardCollection?: Cesium.BillboardCollection };
    };
    const collection = owner?.clustering?._billboardCollection;
    if (!collection) return false;
    for (let index = 0; index < collection.length; index++) {
      const billboard = collection.get(index);
      if (billboard.id === target) return billboard.ready;
    }
    return false;
  };
  const clear = () => {
    removeListener?.();
    removeListener = undefined;
    if (fallback) viewer.entities.remove(fallback);
    fallback = undefined;
    pendingImage = undefined;
    uploading = false;
  };
  return {
    update(image: HTMLCanvasElement) {
      if (disposed || !entity.billboard) return;
      if (!entity.billboard.image) {
        entity.billboard.image = new Cesium.ConstantProperty(image);
        viewer.scene.requestRender();
        return;
      }
      pendingImage = image;
      if (!fallback) {
        fallback = viewer.entities.add({
          position: new Cesium.CallbackPositionProperty(
            (time, result) => entity.position?.getValue(time, result),
            false,
          ),
          billboard: entity.billboard.clone(),
        });
        fallback.parent = entity;
        removeListener = viewer.scene.postRender.addEventListener(() => {
          if (disposed || !entity.billboard) { clear(); return; }
          if (!ready(fallback!)) { viewer.scene.requestRender(); return; }
          if (pendingImage) {
            entity.billboard.image = new Cesium.ConstantProperty(pendingImage);
            pendingImage = undefined;
            uploading = true;
          } else if (uploading && ready(entity)) {
            clear();
          }
          viewer.scene.requestRender();
        });
      }
      viewer.scene.requestRender();
    },
    dispose() { disposed = true; clear(); },
    state: () => ({
      fallback: fallback?.id,
      uploading,
      pending: !!pendingImage,
      originalReady: ready(entity),
      fallbackReady: fallback ? ready(fallback) : false,
    }),
  };
}

/** 业务雷达8段扫描拖尾，保留 ENU、CallbackProperty、贴地分类与透明度。 */
export function radarBands(viewer: Cesium.Viewer): Cesium.Entity[] {
  const center = Cesium.Cartesian3.fromDegrees(116.397, 39.9);
  const frame = Cesium.Transforms.eastNorthUpToFixedFrame(center);
  const startedAt = performance.now();
  return Array.from({ length: 8 }, (_, band) =>
    viewer.entities.add({
      polygon: {
        hierarchy: new Cesium.CallbackProperty(() => {
          const heading = ((performance.now() - startedAt) % 4000) / 4000 * Math.PI * 2;
          const start = heading - (band + 1) * Math.PI / 32;
          const points = [center];
          for (let index = 0; index <= 4; index++) {
            const angle = start + index / 4 * Math.PI / 32;
            points.push(Cesium.Matrix4.multiplyByPoint(
              frame,
              new Cesium.Cartesian3(Math.sin(angle) * 500, Math.cos(angle) * 500, 0),
              new Cesium.Cartesian3(),
            ));
          }
          return new Cesium.PolygonHierarchy(points);
        }, false),
        material: Cesium.Color.fromCssColorString("#00D6A0").withAlpha(0.4 * (1 - band / 8)),
        classificationType: Cesium.ClassificationType.TERRAIN,
        zIndex: 5,
      },
    }),
  );
}

/** 四层贴地范围、真实短圆弧边界和反制波纹，数量/材质与业务算法一致。 */
export function rangeEffects(viewer: Cesium.Viewer): Cesium.Entity[] {
  const center = Cesium.Cartesian3.fromDegrees(116.397, 39.9);
  const frame = Cesium.Transforms.eastNorthUpToFixedFrame(center);
  const entities: Cesium.Entity[] = [];
  const circle = (radius: number, start = 0, sweep = Math.PI * 2, segments = 128) =>
    Array.from({ length: segments + 1 }, (_, index) => {
      const angle = start + index / segments * sweep;
      return Cesium.Matrix4.multiplyByPoint(frame,
        new Cesium.Cartesian3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0),
        new Cesium.Cartesian3());
    });
  [0, 10, 20, 30].forEach((zIndex, index) => {
    const radius = 220 + index * 100;
    const color = [Cesium.Color.ORANGE, Cesium.Color.GRAY, Cesium.Color.BLUE, Cesium.Color.GOLD][index];
    entities.push(viewer.entities.add({
      name: `范围${zIndex}`,
      position: center,
      ellipse: {
        semiMajorAxis: radius,
        semiMinorAxis: radius,
        material: color.withAlpha(0.4),
        classificationType: Cesium.ClassificationType.TERRAIN,
        zIndex,
      },
    }));
    const dashCount = zIndex === 30 ? 1 : 96;
    const angleStep = Math.PI * 2 / dashCount;
    for (let dash = 0; dash < dashCount; dash++) {
      entities.push(viewer.entities.add({
        polyline: {
          positions: zIndex === 30 ? circle(radius) : circle(radius, dash * angleStep, angleStep / 2, 4),
          clampToGround: true,
          width: zIndex === 30 ? 2 : 4,
          material: color,
          classificationType: Cesium.ClassificationType.TERRAIN,
          zIndex,
        },
      }));
    }
  });
  const start = performance.now();
  for (let index = 0; index < 3; index++) {
    const progress = () => ((performance.now() - start + index * 1200) % 3600) / 3600;
    entities.push(viewer.entities.add({
      polyline: {
        positions: new Cesium.CallbackProperty(() => circle(Math.max(1, 520 * progress())), false),
        clampToGround: true,
        width: 12,
        material: new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(() =>
          Cesium.Color.GOLD.withAlpha(0.7 * (1 - progress())),
        false)),
        classificationType: Cesium.ClassificationType.TERRAIN,
        zIndex: 31,
      },
    }));
  }
  return entities;
}
