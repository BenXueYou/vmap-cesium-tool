import * as Cesium from "cesium";
import {
  createOverlayOrdering,
  OverlayService,
  type OrderedImageInput,
  type OverlayOrderingSession,
} from "../../src/index";
import { adaptedBusinessImageUpdater } from "./compatibilityFixtures";
import { quantiles } from "./benchmark";
import { OrderedIconPlane } from "../../src/core/services/overlay/ordering/OrderedIconPlane";

export function imageFrames(viewer: Cesium.Viewer, count = 3): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => { remove(); reject(new Error("等待真实绘制帧超时")); }, 10000);
    const remove = viewer.scene.postRender.addEventListener(() => {
      if (--count > 0) { viewer.scene.requestRender(); return; }
      clearTimeout(timeout);
      remove();
      resolve();
    });
    viewer.scene.requestRender();
  });
}

export function solidImage(color: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 40;
  canvas.height = 40;
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, 40, 40);
  context.clearRect(0, 0, 10, 10);
  return canvas;
}

/** 可在已有验收页运行；所有断言使用真实 postRender，像素取自实际屏幕平面。 */
export async function imageUpdateChecks(viewer: Cesium.Viewer) {
  const results: { name: string; pass: boolean; evidence: unknown }[] = [];
  const check = (name: string, pass: boolean, evidence: unknown = {}) => {
    results.push({ name, pass, evidence });
    if (!pass) throw new Error(name);
  };
  const baseline = {
    entities: viewer.entities.values.length,
    pre: viewer.scene.preRender.numberOfListeners,
    post: viewer.scene.postRender.numberOfListeners,
    canvases: viewer.container.querySelectorAll("canvas").length,
  };
  let ordering = createOverlayOrdering(viewer, { mode: "strict-2d" });
  const second = createOverlayOrdering(viewer);
  const entity = viewer.entities.add({
    position: Cesium.Cartesian3.fromDegrees(116.39, 39.9),
    billboard: {
      image: solidImage("#ff0000"),
      width: 40,
      height: 40,
      disableDepthTestDistance: Infinity,
    },
  });
  const originalParent = entity.parent;
  const collection = entity.entityCollection;
  let detach = ordering.attachOrderedEntity(entity, { interaction: { group: "device" } });
  const point = () => Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, entity.position!.getValue(viewer.clock.currentTime)!)!;
  const plane = () => Array.from(viewer.container.querySelectorAll("canvas")).find((canvas) =>
    canvas.style.pointerEvents === "none",
  )!;
  const pixel = () => {
    const position = point();
    return Array.from(plane().getContext("2d")!.getImageData(
      Math.round(position.x * devicePixelRatio), Math.round(position.y * devicePixelRatio), 1, 1,
    ).data);
  };
  const red = () => pixel()[0] > 240 && pixel()[1] < 10;
  const green = () => pixel()[1] > 240 && pixel()[0] < 10;
  const errorCode = (promise: Promise<unknown>) => promise.then(() => "unexpected-success", (error) => error.code);
  const replace = async (image: OrderedImageInput) => {
    const pending = ordering.replaceImage(entity, image);
    await imageFrames(viewer);
    return pending;
  };
  try {
    viewer.scene.requestRenderMode = true;
    viewer.scene.maximumRenderTimeChange = Infinity;
    await imageFrames(viewer);
    check("旧图初始像素和透明拾取", red()
      && ordering.pickOverlays(point()).candidates.length === 1
      && ordering.pickOverlays(new Cesium.Cartesian2(point().x - 17, point().y - 17)).candidates.length === 0, pixel());
    const property = entity.billboard!.image;
    const promise = ordering.replaceImage(entity, solidImage("#00ff00"));
    check("已准备尚未绘制时保留旧Property与旧像素", entity.billboard!.image === property && red(), pixel());
    const samples: number[][] = [];
    const offSample = viewer.scene.postRender.addEventListener(() => samples.push(pixel()));
    await imageFrames(viewer, 8);
    offSample();
    const committed = await promise;
    check("绘制提交后新图像素/命中同步且逐帧无空白", committed.phase === "draw-submitted"
      && green() && samples.every((value) => value[3] === 255 && (value[0] > 240 || value[1] > 240))
      && ordering.pickOverlays(point()).candidates.length === 1, { samples });
    ordering.invalidateImage(entity);
    await imageFrames(viewer);
    check("提交快照后invalidate不清空源Canvas", green()
      && committed.image.getContext("2d")!.getImageData(20, 20, 1, 1).data[1] === 255);
    entity.billboard!.color = new Cesium.ConstantProperty(Cesium.Color.TRANSPARENT);
    await replace(solidImage("#ff0000"));
    check("事务乘色透明时显示和命中一致", pixel()[3] === 0 && ordering.pickOverlays(point()).candidates.length === 0);
    entity.billboard!.color = new Cesium.ConstantProperty(Cesium.Color.WHITE);
    await imageFrames(viewer);
    check("乘色恢复不清空事务源快照", red() && ordering.pickOverlays(point()).candidates.length === 1);
    const canvas = solidImage("#ff0000");
    const queued = ordering.replaceImage(entity, canvas);
    canvas.getContext("2d")!.clearRect(0, 0, 40, 40);
    await imageFrames(viewer);
    await queued;
    check("原地Canvas后续变更不污染请求快照", red(), pixel());
    entity.billboard!.image = new Cesium.ConstantProperty(canvas);
    ordering.invalidateImage(entity);
    await imageFrames(viewer);
    check("显式原地失效继续生效", ordering.pickOverlays(point()).candidates.length === 0);
    canvas.getContext("2d")!.fillStyle = "#ff0000";
    canvas.getContext("2d")!.fillRect(0, 0, 40, 40);
    ordering.invalidateImage(entity);
    await imageFrames(viewer);
    check("Canvas恢复后显式失效显示", red());
    const url = solidImage("#00ff00").toDataURL();
    await replace(url);
    check("string图片实际绘制", green(), pixel());
    const image = new Image();
    image.src = solidImage("#ff0000").toDataURL();
    await replace(image);
    check("HTMLImageElement实际绘制", red(), pixel());
    const slowProperty = entity.billboard!.image;
    let loaded = false;
    const loadingPixels: number[][] = [];
    const loading = ordering.replaceImage(entity, "/playground/ordering/assets/online.png?image-update-slow");
    void loading.then(() => { loaded = true; });
    while (!loaded) {
      if (entity.billboard!.image === slowProperty) loadingPixels.push(pixel());
      await imageFrames(viewer, 1);
    }
    check("网络加载期旧图逐帧可见", loadingPixels.length > 0 && loadingPixels.every((value) =>
      value[0] > 240 && value[1] < 10 && value[3] === 255,
    ), { loadingPixels });
    await replace(solidImage("#ff0000"));
    const failed = errorCode(ordering.replaceImage(entity, "/ordering-image-not-found.png"));
    await imageFrames(viewer, 15);
    check("网络失败保留旧图及strict", await failed === "prepare" && red()
      && ordering.getStatus().effective === "strict-2d", pixel());
    const decode = errorCode(ordering.replaceImage(entity, "data:image/png;base64,invalid"));
    await imageFrames(viewer);
    check("解码失败保留旧图", await decode === "prepare" && red(), pixel());
    const polluted = new Image();
    // 跨源且不设置crossOrigin，真实浏览器产生污染Canvas；不伪造SecurityError。
    polluted.src = `${location.protocol}//localhost:${location.port}/playground/ordering/assets/online.png`;
    await new Promise<void>((resolve, reject) => {
      polluted.onload = () => resolve();
      polluted.onerror = () => reject(new Error("污染夹具图片未加载"));
    });
    const pollution = errorCode(ordering.replaceImage(entity, polluted));
    check("真实跨源污染失败保留旧图及点击", await pollution === "prepare" && red()
      && ordering.pickOverlays(point()).candidates.length === 1, pixel());
    const originalDraw = CanvasRenderingContext2D.prototype.drawImage;
    const drawFailure = errorCode(ordering.replaceImage(entity, solidImage("#00ff00")));
    CanvasRenderingContext2D.prototype.drawImage = function (image: CanvasImageSource, ...args: number[]) {
      // 只注入事务离屏屏幕绘制错误；图片准备已完成。
      if (this.canvas.width === plane().width && this.canvas !== plane()) throw new Error("验收注入绘制失败");
      return originalDraw.call(this, image, ...args as [number, number, number, number, number, number, number, number]);
    };
    try { await imageFrames(viewer, 1); } finally { CanvasRenderingContext2D.prototype.drawImage = originalDraw; }
    check("离屏绘制失败保留旧屏幕/点击且明确拒绝", await drawFailure === "draw" && red()
      && ordering.pickOverlays(point()).candidates.length === 1, pixel());
    const old = errorCode(ordering.replaceImage(entity, solidImage("#00ff00")));
    const latest = ordering.replaceImage(entity, solidImage("#ff0000"));
    await imageFrames(viewer);
    await latest;
    check("连续更新最新优先", await old === "superseded" && red());
    const olderURL = errorCode(ordering.replaceImage(entity, "/playground/ordering/assets/offline.png?image-update-older"));
    const newerURL = ordering.replaceImage(entity, "/playground/ordering/assets/online.png?image-update-newer");
    await imageFrames(viewer, 45);
    await newerURL;
    const newestProperty = entity.billboard!.image;
    await imageFrames(viewer, 30);
    check("真实网络异步乱序过期响应不能覆盖新请求", await olderURL === "superseded"
      && newestProperty === entity.billboard!.image);
    await replace(solidImage("#ff0000"));
    const aborted = new AbortController();
    const cancel = errorCode(ordering.replaceImage(entity, solidImage("#00ff00"), { signal: aborted.signal }));
    aborted.abort();
    await imageFrames(viewer);
    check("取消准备好的请求保留旧图", await cancel === "cancelled" && red());
    for (const transition of ["native", "3d", "suspend"] as const) {
      const waiting = ordering.replaceImage(entity, `/playground/ordering/assets/online.png?image-update-transition=${transition}`);
      const beforeTransition = entity.billboard!.image;
      let settled = false;
      void waiting.then(() => { settled = true; });
      let resume: (() => void) | undefined;
      if (transition === "native") ordering.setMode("native");
      else if (transition === "3d") viewer.scene.morphTo3D(0);
      else resume = ordering.suspend();
      await imageFrames(viewer, 12);
      check(`${transition}期间不提前提交`, !settled && entity.billboard!.image === beforeTransition);
      if (transition === "native") ordering.setMode("strict-2d");
      else if (transition === "3d") viewer.scene.morphTo2D(0);
      else resume!();
      await imageFrames(viewer, 8);
      await waiting;
      check(`${transition}返回strict后实际提交`, settled && entity.billboard!.image !== beforeTransition
        && ordering.pickOverlays(point()).candidates.length === 1, pixel());
      await replace(solidImage("#ff0000"));
    }
    const conflict = errorCode(ordering.replaceImage(entity, solidImage("#00ff00")));
    entity.billboard!.image = new Cesium.ConstantProperty(solidImage("#ff0000"));
    await imageFrames(viewer);
    check("外部直接改图不会被待处理请求覆盖", await conflict === "conflict" && red());
    const updater = adaptedBusinessImageUpdater(viewer, entity, ordering);
    updater.update(solidImage("#00ff00"));
    await imageFrames(viewer, 8);
    check("忠实业务适配strict收敛且无备份", updater.state().result === "draw-submitted"
      && viewer.entities.values.length === baseline.entities + 1 && green(), updater.state());
    ordering.setMode("native");
    updater.update(solidImage("#ff0000"));
    await imageFrames(viewer, 120);
    check("适配native保留ready流程且移除备份", !updater.state().native?.fallback, updater.state());
    updater.update(solidImage("#00ff00"));
    ordering.setMode("strict-2d");
    await imageFrames(viewer, 12);
    check("native未ready即转strict重放最新请求", updater.state().result === "draw-submitted"
      && viewer.entities.values.length === baseline.entities + 1 && green(), updater.state());
    updater.dispose();
    const pending = errorCode(ordering.replaceImage(entity, solidImage("#ff0000")));
    detach();
    check("解绑取消请求且保留外部所有权", await pending === "detached"
      && entity.entityCollection === collection && entity.parent === originalParent && viewer.entities.contains(entity));
    detach = second.attachOrderedEntity(entity, { interaction: { group: "device" } });
    await imageFrames(viewer);
    const shared = second.replaceImage(entity, solidImage("#ff0000"));
    ordering.destroy();
    await imageFrames(viewer);
    await shared;
    check("两服务共享时销毁首会话不取消另一所有者", red() && second.entries.length === 1);
    const clearing = errorCode(second.replaceImage(entity, solidImage("#00ff00")));
    second.clear();
    check("clear取消排队并清理登记", await clearing === "detached" && second.entries.length === 0);
    second.destroy();
    ordering = createOverlayOrdering(viewer, { mode: "strict-2d" });
    ordering.attachOrderedEntity(entity);
    await imageFrames(viewer);
    const destroying = errorCode(ordering.replaceImage(entity, solidImage("#00ff00")));
    ordering.destroy();
    check("重建后destroy取消请求", await destroying === "detached");
    const firstService = new OverlayService(viewer, { ordering: { mode: "strict-2d" }, enableHoverHandler: false });
    const secondService = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
    try {
      secondService.attachOrderedEntity(entity, { interaction: { group: "device" } });
      await imageFrames(viewer);
      const serviceUpdate = secondService.getOrdering()!.replaceImage(entity, solidImage("#00ff00"));
      firstService.destroy();
      await imageFrames(viewer);
      await serviceUpdate;
      check("两套实际OverlayService图片所有权及首服务销毁", green()
        && secondService.getOrdering()!.pickOverlays(point()).candidates.length === 1);
    } finally {
      firstService.destroy();
      secondService.destroy();
    }
  } finally {
    ordering.destroy();
    second.destroy();
    viewer.entities.remove(entity);
    viewer.scene.requestRenderMode = false;
    await imageFrames(viewer);
  }
  const after = {
    entities: viewer.entities.values.length,
    pre: viewer.scene.preRender.numberOfListeners,
    post: viewer.scene.postRender.numberOfListeners,
    canvases: viewer.container.querySelectorAll("canvas").length,
  };
  check("清理回到Entity/画布/监听基线", JSON.stringify(after) === JSON.stringify(baseline), { baseline, after });
  return { date: "2026-12-01", dpr: devicePixelRatio, results, baseline, after };
}

/** 同场24图标+37文字，由调用页保证几何、相机和文字配置一致。 */
export async function imageUpdateCost(
  viewer: Cesium.Viewer,
  ordering: OverlayOrderingSession,
  devices: Cesium.Entity[],
  makeImage: (index: number) => HTMLCanvasElement,
) {
  const groups = [];
  for (const path of ["direct", "transaction"] as const) {
    await imageFrames(viewer, 30);
    const cpu: number[] = [];
    const draws: number[] = [];
    let frameCPU = 0;
    let depth = 0;
    const originalDraw = OrderedIconPlane.prototype.draw;
    const originalReplacement = OrderedIconPlane.prototype.drawReplacement;
    OrderedIconPlane.prototype.draw = function (...args) {
      const start = performance.now();
      const outer = depth++ === 0;
      try { return originalDraw.apply(this, args); }
      finally {
        depth--;
        if (outer) frameCPU += performance.now() - start;
      }
    };
    OrderedIconPlane.prototype.drawReplacement = function (...args) {
      const start = performance.now();
      depth++;
      try { return originalReplacement.apply(this, args); }
      finally {
        depth--;
        frameCPU += performance.now() - start;
      }
    };
    const intervals: number[] = [];
    const commits: number[] = [];
    let canvasAllocations = 0;
    const createElement = document.createElement;
    document.createElement = function (tag: string, options?: ElementCreationOptions) {
      if (tag.toLowerCase() === "canvas") canvasAllocations++;
      return createElement.call(document, tag, options);
    } as typeof document.createElement;
    let last = performance.now();
    const off = viewer.scene.postRender.addEventListener(() => {
      const now = performance.now();
      intervals.push(now - last);
      draws.push(frameCPU);
      frameCPU = 0;
      last = now;
    });
    const start = performance.now();
    let batches = 0;
    try { while (performance.now() - start < 5000) {
      const begin = performance.now();
      const pending = devices.map((entity, index) => {
        const image = makeImage(index + batches);
        if (path === "transaction") return ordering.replaceImage(entity, image);
        entity.billboard!.image = new Cesium.ConstantProperty(image);
        ordering.invalidateImage(entity);
        return Promise.resolve();
      });
      cpu.push(performance.now() - begin);
      await imageFrames(viewer, 6);
      await Promise.all(pending);
      commits.push(performance.now() - begin);
      batches++;
    } } finally {
      off();
      OrderedIconPlane.prototype.draw = originalDraw;
      OrderedIconPlane.prototype.drawReplacement = originalReplacement;
      document.createElement = createElement;
    }
    groups.push({
      path,
      devices: devices.length,
      batches,
      localPrepareCPU: quantiles(cpu),
      screenDrawPerFrameCPU: quantiles(draws),
      batchToObservedCommit: quantiles(commits),
      frameInterval: quantiles(intervals),
      domCanvases: viewer.container.querySelectorAll("canvas").length,
      canvasAllocations,
      canvasAllocationsPerBatch: canvasAllocations / batches,
      raw: { cpu, draws, intervals, commits },
      visibility: document.visibilityState,
      focus: document.hasFocus(),
    });
  }
  return { date: "2026-12-01", groups, limitation: "小场景5秒顺序采样，非GPU/显存/长时内存测量；observedCommit含6帧等待，不是精确事务延迟" };
}
