import * as Cesium from "cesium";
import {
  createOverlayOrdering,
  DrawService,
  MarkService,
  OverlayService,
  type OverlayOrderingSession,
} from "../../src/index";
import {
  adaptedBusinessImageUpdater,
  businessImageUpdater,
  radarBands,
  rangeEffects,
} from "./compatibilityFixtures";
import { deviceIconImage, deviceImagesReady } from "./fixtures";

export interface CompatibilityResult {
  name: string;
  result: "pass" | "fail" | "unsupported" | "blocked";
  evidence: unknown;
}

export async function compatibilityChecks(
  viewer: Cesium.Viewer,
  report: (result: CompatibilityResult) => void,
): Promise<void> {
  await deviceImagesReady;
  let session: OverlayOrderingSession | undefined;
  const originalContext = HTMLCanvasElement.prototype.getContext;
  const observedContexts = new WeakSet<object>();
  const contextCounts: Record<string, number> = {};
  HTMLCanvasElement.prototype.getContext = function (
    this: HTMLCanvasElement,
    type: string,
    configuration?: object,
  ) {
    const context = (originalContext as (type: string, configuration?: object) => RenderingContext | null)
      .call(this, type, configuration);
    if (context && !observedContexts.has(context)) {
      observedContexts.add(context);
      contextCounts[type] = (contextCounts[type] ?? 0) + 1;
    }
    return context;
  } as typeof originalContext;
  const frames = async (count = 4) => {
    for (let index = 0; index < count; index++) {
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          remove();
          reject(new Error("等待真实postRender超时，渲染未完成"));
        }, 5000);
        const remove = viewer.scene.postRender.addEventListener(() => {
          clearTimeout(timeout);
          remove();
          resolve();
        });
        viewer.scene.requestRender();
      });
    }
  };
  const reset = (unsupported: "error" | "native" = "error") => {
    session?.destroy();
    viewer.entities.removeAll();
    session = createOverlayOrdering(viewer, { mode: "strict-2d", unsupported });
    session.setInteractionGroups(["device"]);
    return session;
  };
  const icon = (image: string | HTMLCanvasElement | HTMLImageElement = deviceIconImage(true)) =>
    viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(116.39, 39.9),
      billboard: {
        image: new Cesium.ConstantProperty(image),
        width: 60,
        height: 73.5,
        disableDepthTestDistance: Infinity,
      },
    });
  const options = { layerOrder: 10, interaction: { group: "device" } };
  const point = () => Cesium.SceneTransforms.worldToWindowCoordinates(
    viewer.scene, Cesium.Cartesian3.fromDegrees(116.39, 39.9),
  )!;
  const check = (name: string, condition: boolean, evidence: unknown) =>
    report({ name, result: condition ? "pass" : "fail", evidence });
  try {
    {
      const canvas = viewer.scene.canvas;
      const originalAdd = canvas.addEventListener;
      const originalRemove = canvas.removeEventListener;
      const listeners = new Set<EventListenerOrEventListenerObject>();
      canvas.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, configuration?: boolean | AddEventListenerOptions) => {
        if (type === "mouseleave" && listener) listeners.add(listener);
        originalAdd.call(canvas, type, listener, configuration);
      }) as typeof canvas.addEventListener;
      canvas.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, configuration?: boolean | EventListenerOptions) => {
        if (type === "mouseleave" && listener) listeners.delete(listener);
        originalRemove.call(canvas, type, listener, configuration);
      }) as typeof canvas.removeEventListener;
      try {
        for (let index = 0; index < 3; index++) {
          const service = new OverlayService(viewer);
          service.destroy();
        }
        check("重复OverlayService创建/销毁：mouseleave监听归零", listeners.size === 0, { retained: listeners.size });
      } finally {
        // 验证失败也移除本夹具发现的残留，避免污染后续测试。
        listeners.forEach((listener) => originalRemove.call(canvas, "mouseleave", listener));
        canvas.addEventListener = originalAdd;
        canvas.removeEventListener = originalRemove;
      }
    }
    for (const input of ["Canvas", "HTMLImageElement", "string"]) {
      const ordering = reset();
      const canvas = deviceIconImage(true);
      const image = new Image();
      image.src = canvas.toDataURL();
      await image.decode();
      const entity = icon(input === "Canvas" ? canvas : input === "string" ? image.src : image);
      ordering.attachOrderedEntity(entity, options);
      await frames(20);
      const hits = ordering.pickOverlays(point());
      check(`真实120×147合成图：${input}`, hits.candidates[0]?.entity === entity, {
        status: hits.status, candidates: hits.candidates.length, sourceSize: [canvas.width, canvas.height],
      });
    }
    {
      const ordering = reset();
      const entity = icon();
      ordering.attachOrderedEntity(entity, options);
      await frames();
      const canvas = entity.billboard!.image!.getValue(viewer.clock.currentTime) as HTMLCanvasElement;
      const context = canvas.getContext("2d")!;
      context.clearRect(0, 0, canvas.width, canvas.height);
      ordering.invalidateImage(entity);
      await frames();
      check("同Canvas原地清空+invalidate：透明像素穿透", ordering.pickOverlays(point()).candidates.length === 0, ordering.getStatus());
      context.drawImage(deviceIconImage(false), 0, 0);
      ordering.invalidateImage(entity);
      await frames();
      check("同Canvas原地重绘+invalidate：恢复命中", ordering.pickOverlays(point()).candidates.length === 1, ordering.getStatus());
      const image = new Image();
      image.src = deviceIconImage(true).toDataURL();
      entity.billboard!.image = new Cesium.ConstantProperty(image);
      await image.decode();
      await frames();
      check("异步换图仍保留原Entity", ordering.pickOverlays(point()).candidates[0]?.entity === entity, ordering.getStatus());
    }
    {
      const ordering = reset();
      const entity = icon();
      const root = viewer.entities.add({ name: "复合设备根" });
      entity.parent = root;
      const backup = icon();
      backup.parent = root;
      const detach = ordering.attachOrderedEntity(entity, { ...options, root });
      ordering.attachOrderedEntity(backup, { ...options, root });
      await frames();
      check("父子复合根去重", ordering.pickOverlays(point()).candidates.length === 1, {
        candidates: ordering.pickOverlays(point()).candidates.map((entry) => entry.root.id),
      });
      detach();
      detach();
      check("外部Entity解绑保留集合所有权/父子关系", viewer.entities.contains(entity) && entity.parent === root, {
        isShowing: entity.isShowing, sourceShow: entity.billboard!.show?.getValue(viewer.clock.currentTime),
      });
    }
    for (const unsupported of ["error", "native"] as const) {
      const ordering = reset(unsupported);
      const entity = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(116.39, 39.9),
        label: {
          text: "独立设备名称",
          font: "16px sans-serif",
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 4,
          pixelOffset: new Cesium.Cartesian2(0, 48),
          showBackground: true,
          backgroundColor: Cesium.Color.BLACK.withAlpha(0.4),
          disableDepthTestDistance: Infinity,
        },
      });
      let error = "";
      try { ordering.attachOrderedEntity(entity, options); }
      catch (caught) { error = String(caught); }
      await frames();
      const status = ordering.getStatus();
      report({
        name: `独立Label/${unsupported}`,
        result: !error && status.effective === "strict-2d" ? "pass" : "fail",
        evidence: { error, status, originalRetained: viewer.entities.contains(entity) },
      });
    }
    const rejectedBillboards: [string, Cesium.BillboardGraphics.ConstructorOptions][] = [
      ["eyeOffset", { eyeOffset: new Cesium.Cartesian3(1, 0, 0) }],
      ["alignedAxis", { alignedAxis: Cesium.Cartesian3.UNIT_Z }],
      ["heightReference", { heightReference: Cesium.HeightReference.CLAMP_TO_GROUND }],
      ["sizeInMeters", { sizeInMeters: true }],
      ["BASELINE", { verticalOrigin: Cesium.VerticalOrigin.BASELINE }],
      ["imageSubRegion", { imageSubRegion: new Cesium.BoundingRectangle(0, 0, 10, 10) }],
      ["distanceDisplayCondition", { distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 1000) }],
      ["scaleByDistance", { scaleByDistance: new Cesium.NearFarScalar(1, 1, 1000, 0.5) }],
      ["translucencyByDistance", { translucencyByDistance: new Cesium.NearFarScalar(1, 1, 1000, 0.5) }],
      ["pixelOffsetScaleByDistance", { pixelOffsetScaleByDistance: new Cesium.NearFarScalar(1, 1, 1000, 0.5) }],
    ];
    for (const [feature, properties] of rejectedBillboards) {
      const ordering = reset("native");
      const entity = icon();
      entity.billboard = new Cesium.BillboardGraphics({
        image: deviceIconImage(true),
        ...properties,
      });
      ordering.attachOrderedEntity(entity, options);
      await frames();
      const status = ordering.getStatus();
      report({
        name: `显式不支持：Billboard.${feature}`,
        result: status.effective === "native" && status.issues.length > 0 ? "unsupported" : "fail",
        evidence: status,
      });
    }
    for (const feature of ["point", "model"] as const) {
      const ordering = reset("native");
      const entity = icon();
      if (feature === "point") entity.point = new Cesium.PointGraphics();
      if (feature === "model") entity.model = new Cesium.ModelGraphics({ uri: "unsupported.glb" });
      ordering.attachOrderedEntity(entity, options);
      // model不交给原生异步加载，状态检查后立即解绑，避免无关网络错误。
      const status = ordering.getStatus();
      report({
        name: `显式不支持：${feature}`,
        result: status.effective === "native" && status.issues.length > 0 ? "unsupported" : "fail",
        evidence: status,
      });
    }
    {
      const ordering = reset("native");
      const overlays = new OverlayService(viewer, { enableHoverHandler: false });
      const primitive = overlays.addCircle({
        position: [116.39, 39.9],
        radius: 200,
        outlineWidth: 4,
        renderMode: "primitive",
      });
      ordering.attachOrderedEntity(primitive.getEntity(), { layerOrder: 20 });
      await frames();
      report({
        name: "真实Circle Primitive根：显式整场回退",
        result: ordering.getStatus().reason === "unsupported" ? "unsupported" : "fail",
        evidence: ordering.getStatus(),
      });
      ordering.clear();
      overlays.destroy();
    }
    for (const count of [24, 1000]) {
      const ordering = reset();
      const entities = Array.from({ length: count }, (_, index) => {
        const entity = icon(deviceIconImage(index % 2 === 0));
        ordering.attachOrderedEntity(entity, {
          ...options,
          pickPriority: index % 2 === 0 ? 1 : 0,
          orderIndex: index,
        });
        return entity;
      });
      await frames(15);
      const hits = ordering.pickOverlays(point());
      const expected = [...entities.filter((_, index) =>
        index % 2 === 0,
      ), ...entities.filter((_, index) =>
        index % 2 !== 0,
      )];
      check(`${count}台完全同坐标：全部候选及状态/输入顺序`, hits.candidates.length === count
        && hits.candidates.every((entry, index) => entry.entity === expected[index]), {
        count: hits.candidates.length,
        completeness: hits.completeness,
        firstIndexes: hits.candidates.slice(0, 6).map((entry) =>
          entry.orderIndex,
        ),
        positionsUnchanged: entities.every((entity) =>
          Cesium.Cartesian3.equals(entity.position!.getValue(viewer.clock.currentTime), Cesium.Cartesian3.fromDegrees(116.39, 39.9)),
        ),
      });
    }
    for (const mode of ["native", "strict-2d"] as const) {
      const ordering = reset();
      ordering.setMode(mode);
      const entity = icon();
      ordering.attachOrderedEntity(entity, options);
      await frames(20);
      const updater = businessImageUpdater(viewer, entity);
      const image = deviceIconImage(false);
      updater.update(image);
      await frames(120);
      const state = updater.state();
      const applied = entity.billboard!.image!.getValue(viewer.clock.currentTime) === image;
      report({
        name: `原业务私有ready备份/${mode}`,
        result: applied && !state.fallback ? "pass" : mode === "strict-2d" ? "blocked" : "fail",
        evidence: { frames: 120, applied, state, status: ordering.getStatus() },
      });
      updater.dispose();
    }
    for (const mode of ["native", "strict-2d"] as const) {
      const ordering = reset();
      ordering.setMode(mode);
      const entity = icon();
      ordering.attachOrderedEntity(entity, options);
      await frames(20);
      const before = viewer.entities.values.length;
      const updater = adaptedBusinessImageUpdater(viewer, entity, ordering);
      const image = deviceIconImage(false);
      updater.update(image);
      await frames(120);
      const state = updater.state();
      check(`适配业务图片替换/${mode}`, viewer.entities.values.length === before
        && (mode === "native" ? !state.native?.fallback && entity.billboard!.image!.getValue(viewer.clock.currentTime) === image
          : state.result === "draw-submitted"), { state, status: ordering.getStatus(), entities: before });
      updater.dispose();
    }
    {
      const ordering = reset();
      const native = new OverlayService(viewer, { enableHoverHandler: false });
      check("旧默认OverlayService未启用ordering", native.getOrdering() === undefined, {
        ordering: !!native.getOrdering(),
      });
      const first = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
      const second = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
      const draw = new DrawService(viewer);
      const mark = new MarkService(viewer);
      const entity = icon();
      ordering.attachOrderedEntity(entity, options);
      await frames();
      draw.startDrawingLine();
      mark.drawPolygon();
      check("同Viewer Draw+Mark并行暂停", ordering.getStatus().reason === "suspended", ordering.getStatus());
      draw.cancelDrawing();
      check("Draw结束不会覆盖Mark暂停令牌", ordering.getStatus().reason === "suspended", ordering.getStatus());
      mark.destroy();
      await frames();
      check("最后工具结束恢复strict", ordering.getStatus().effective === "strict-2d", ordering.getStatus());
      draw.destroy();
      first.destroy();
      second.destroy();
      native.destroy();
      check("多Overlay销毁保留外部Entity", viewer.entities.contains(entity), ordering.getStatus());
    }
    {
      const ordering = reset();
      const effects = rangeEffects(viewer);
      effects.forEach((entity) => ordering.attachOrderedEntity(entity, { layerOrder: 20 }));
      await frames(30);
      const values = effects.filter((entity) =>
        !!entity.ellipse,
      ).map((entity) =>
        entity.ellipse!.zIndex!.getValue(viewer.clock.currentTime),
      );
      check("范围0/10/20/30、96短圆弧和3波纹：源契约", values.join(",") === "0,10,20,30"
        && ordering.getStatus().effective === "strict-2d", {
        zIndex: values,
        entities: effects.length,
        dynamicRipples: 3,
        status: ordering.getStatus(),
        warning: "同一geometry平面的视觉顺序仍遵循原生pass/zIndex；不能证明任意几何排序",
      });
    }
    {
      const ordering = reset();
      const entities = radarBands(viewer);
      const properties = entities.map((entity) => entity.polygon!.hierarchy);
      entities.forEach((entity) => ordering.attachOrderedEntity(entity, { layerOrder: 20 }));
      await frames(30);
      check("真实雷达8段动态扇形：保留源Property和贴地分类", entities.every((entity, index) =>
        entity.polygon!.hierarchy === properties[index]
        && entity.polygon!.classificationType!.getValue(viewer.clock.currentTime) === Cesium.ClassificationType.TERRAIN,
      ) && ordering.getStatus().effective === "strict-2d", {
        status: ordering.getStatus(), bands: entities.length,
        warning: "仅实体扫描拖尾；完整雷达距离/角度Label另见专项验收",
      });
      await frames(30);
    }
    {
      const ordering = reset();
      const entity = icon();
      ordering.attachOrderedEntity(entity, options);
      await frames();
      viewer.scene.morphTo3D(0);
      await frames();
      check("三维显式回退", ordering.getStatus().reason === "scene-mode", ordering.getStatus());
      viewer.scene.morphTo2D(0);
      await frames();
      check("回二维恢复并命中", ordering.getStatus().effective === "strict-2d"
        && ordering.pickOverlays(point()).candidates[0]?.entity === entity, ordering.getStatus());
      viewer.scene.requestRenderMode = true;
      viewer.scene.maximumRenderTimeChange = Infinity;
      entity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(116.3901, 39.9));
      await frames();
      const movedPoint = Cesium.SceneTransforms.worldToWindowCoordinates(
        viewer.scene, entity.position!.getValue(viewer.clock.currentTime)!,
      )!;
      check("requestRenderMode直接Entity更新", ordering.getStatus().effective === "strict-2d"
        && ordering.pickOverlays(movedPoint).candidates[0]?.entity === entity, ordering.getStatus());
      viewer.scene.requestRenderMode = false;
      entity.show = false;
      await frames();
      check("外部Entity显隐：隐藏不命中", ordering.pickOverlays(movedPoint).candidates.length === 0, { show: entity.show });
      entity.show = true;
      await frames();
      check("外部Entity显隐：恢复命中", ordering.pickOverlays(movedPoint).candidates[0]?.entity === entity, { show: entity.show });
      const host = viewer.container as HTMLElement;
      const previousWidth = host.style.width;
      const previousHeight = host.style.height;
      try {
        host.style.width = "1280px";
        host.style.height = "720px";
        viewer.resize();
        await frames();
        const resizedPoint = Cesium.SceneTransforms.worldToWindowCoordinates(
          viewer.scene, entity.position!.getValue(viewer.clock.currentTime)!,
        )!;
        const canvases = Array.from(host.querySelectorAll("canvas")).map((canvas) => ({
          width: canvas.width,
          height: canvas.height,
          cssWidth: canvas.clientWidth,
          cssHeight: canvas.clientHeight,
        }));
        check("容器缩放1280×720：画布/投影/拾取一致", viewer.scene.canvas.clientWidth === 1280
          && viewer.scene.canvas.clientHeight === 720 && ordering.pickOverlays(resizedPoint).candidates[0]?.entity === entity,
        { canvases, dpr: devicePixelRatio });
      } finally {
        host.style.width = previousWidth;
        host.style.height = previousHeight;
        viewer.resize();
        await frames();
      }
    }
    {
      const ordering = reset();
      const entity = icon();
      ordering.attachOrderedEntity(entity, options);
      await frames();
      const oldRead = CanvasRenderingContext2D.prototype.getImageData;
      let reads = 0;
      CanvasRenderingContext2D.prototype.getImageData = function (...args: Parameters<typeof oldRead>) {
        reads++;
        return oldRead.apply(this, args);
      };
      try {
        await frames(30);
        for (let index = 0; index < 24; index++) ordering.pickOverlays(point());
        check("热缓存30帧+24次拾取不回读", reads === 0, { reads });
      } finally {
        CanvasRenderingContext2D.prototype.getImageData = oldRead;
      }
      const errorImage = new Image();
      entity.billboard!.image = new Cesium.ConstantProperty(errorImage);
      errorImage.src = "data:image/png;base64,invalid";
      await frames(10);
      report({
        name: "失败图片显式整场回退",
        result: ordering.getStatus().reason === "unsupported" ? "pass" : "fail",
        evidence: ordering.getStatus(),
      });
      entity.billboard!.image = new Cesium.ConstantProperty(deviceIconImage(true));
      ordering.invalidateImage(entity);
      await frames();
      check("失败图片修复恢复", ordering.getStatus().effective === "strict-2d", ordering.getStatus());
    }
  } finally {
    session?.destroy();
    viewer.entities.removeAll();
    viewer.scene.requestRenderMode = false;
    HTMLCanvasElement.prototype.getContext = originalContext;
    report({
      name: "上下文分配与销毁后DOM画布",
      result: viewer.container.querySelectorAll("canvas").length === 1 ? "pass" : "fail",
      evidence: {
        observedDistinctContexts: contextCounts,
        domCanvasesAfterCleanup: viewer.container.querySelectorAll("canvas").length,
        limitation: "记录整个兼容矩阵观察到的不同context分配；不表示存活数/显存，不强制GC",
      },
    });
    // 保留可审阅画面由开发入口自行重建，不保留测试对象或监听。
  }
}
