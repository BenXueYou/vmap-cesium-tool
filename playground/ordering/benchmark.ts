import * as Cesium from "cesium";
import cesiumPackage from "cesium/package.json";
import {
  createOverlayOrdering,
  OverlayService,
  type OverlayOrderingSession,
} from "../../src/index";
import { OrderedIconPlane } from "../../src/core/services/overlay/ordering/OrderedIconPlane";
import { buildScenario, deviceIconImage, deviceImagesReady } from "./fixtures";

export interface BenchmarkCase {
  count: number;
  distribution: "spread" | "overlap" | "offscreen";
  activity: "static" | "camera" | "position" | "refresh";
  mode: "native" | "strict-2d";
}

export function quantiles(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (ratio: number) => sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)] ?? null;
  return {
    samples: values.length,
    median: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: sorted.at(-1) ?? null,
  };
}

/** 开发验收专用：插桩只在此入口生效，结束后恢复原方法。 */
export class OrderingBenchmark {
  readonly viewer: Cesium.Viewer;
  private session?: OverlayOrderingSession;
  private overlays?: OverlayService;
  private entities: Cesium.Entity[] = [];
  private cancelled = false;

  constructor(host: HTMLElement) {
    this.viewer = new Cesium.Viewer(host, {
      baseLayer: false,
      baseLayerPicker: false,
      geocoder: false,
      animation: false,
      timeline: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      sceneMode: Cesium.SceneMode.SCENE2D,
    });
    this.viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#233950");
    this.viewer.imageryLayers.addImageryProvider(new Cesium.GridImageryProvider({
      cells: 16,
      color: Cesium.Color.SLATEGRAY,
      glowWidth: 0,
      backgroundColor: Cesium.Color.fromCssColorString("#233950"),
    }));
    this.resetCamera();
  }

  private resetCamera(): void {
    this.viewer.camera.setView({
      destination: Cesium.Rectangle.fromDegrees(116.378, 39.893, 116.402, 39.907),
    });
  }

  resources() {
    const scene = this.viewer.scene;
    return {
      entities: this.viewer.entities.values.length,
      registrations: this.session?.entries.length ?? 0,
      canvases: this.viewer.container.querySelectorAll("canvas").length,
      preRenderListeners: scene.preRender.numberOfListeners,
      postRenderListeners: scene.postRender.numberOfListeners,
      morphStartListeners: scene.morphStart.numberOfListeners,
      morphCompleteListeners: scene.morphComplete.numberOfListeners,
      entityListeners: this.entities.reduce((sum, entity) => sum + entity.definitionChanged.numberOfListeners, 0),
    };
  }

  clear(): void {
    this.session?.destroy();
    this.overlays?.destroy();
    this.session = undefined;
    this.overlays = undefined;
    this.viewer.entities.removeAll();
    this.entities = [];
  }

  /** Entity可视化器在后续帧释放贴地属性监听，分开记录即时与稳定清理状态。 */
  async settleCleanup(): Promise<boolean> {
    for (let index = 0; index < 2; index++) {
      const rendered = await new Promise<boolean>((resolve) => {
        const timeout = window.setTimeout(() => { remove(); resolve(false); }, 2000);
        const remove = this.viewer.scene.postRender.addEventListener(() => {
          clearTimeout(timeout);
          remove();
          resolve(true);
        });
        this.viewer.scene.requestRender();
      });
      if (!rendered) return false;
    }
    return true;
  }

  async setup(config: BenchmarkCase): Promise<void> {
    this.clear();
    this.resetCamera();
    await deviceImagesReady;
    this.session = createOverlayOrdering(this.viewer, { mode: config.mode });
    this.overlays = new OverlayService(this.viewer, { ordering: {}, enableHoverHandler: false });
    this.session.setInteractionGroups(["device", "aircraft"]);
    const scenario = buildScenario(this.session, this.viewer, this.overlays, false, config.count);
    this.entities = scenario.entities.filter((entity) =>
      entity.id.startsWith("device-"),
    );
    this.entities.forEach((entity, index) => {
      entity.billboard!.image = new Cesium.ConstantProperty(deviceIconImage(index % 2 === 0));
      entity.billboard!.width = new Cesium.ConstantProperty(60);
      entity.billboard!.height = new Cesium.ConstantProperty(73.5);
      entity.position = new Cesium.ConstantPositionProperty(this.position(config, index, 0));
    });
    this.viewer.scene.requestRender();
  }

  private position(config: BenchmarkCase, index: number, phase: number): Cesium.Cartesian3 {
    if (config.distribution === "overlap") return Cesium.Cartesian3.fromDegrees(116.39, 39.9);
    const columns = Math.ceil(Math.sqrt(config.count));
    const longitude = 116.381 + (index % columns) / columns * 0.018;
    const latitude = 39.895 + Math.floor(index / columns) / columns * 0.01;
    return Cesium.Cartesian3.fromDegrees(
      longitude + (config.distribution === "offscreen" ? 10 : 0) + phase,
      latitude,
    );
  }

  cancel(): void { this.cancelled = true; }

  async sample(config: BenchmarkCase, warmupMs = 2000, sampleMs = 5000) {
    this.cancelled = false;
    await this.setup(config);
    const frames: number[] = [];
    const renderIntervals: number[] = [];
    const renderCpu: number[] = [];
    const drawCpu: number[] = [];
    const refreshDrawCpu: number[] = [];
    const picks: number[] = [];
    const longTasks: { start: number; duration: number }[] = [];
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
      originalError.apply(console, args);
    };
    const originalDraw = OrderedIconPlane.prototype.draw;
    const originalRead = CanvasRenderingContext2D.prototype.getImageData;
    const originalContext = HTMLCanvasElement.prototype.getContext;
    const observedContexts = new WeakSet<object>();
    const contextAllocations: Record<string, number> = {};
    const measuredContextAllocations: Record<string, number> = {};
    let reads = 0;
    let measuredReads = 0;
    let measuring = false;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      configuration?: object,
    ) {
      const context = (originalContext as (type: string, configuration?: object) => RenderingContext | null)
        .call(this, type, configuration);
      if (context && !observedContexts.has(context)) {
        observedContexts.add(context);
        contextAllocations[type] = (contextAllocations[type] ?? 0) + 1;
        if (measuring) measuredContextAllocations[type] = (measuredContextAllocations[type] ?? 0) + 1;
      }
      return context;
    } as typeof originalContext;
    OrderedIconPlane.prototype.draw = function (...args) {
      const start = performance.now();
      const readsBefore = reads;
      try { return originalDraw.apply(this, args); }
      finally {
        if (measuring) {
          const duration = performance.now() - start;
          drawCpu.push(duration);
          if (reads > readsBefore) refreshDrawCpu.push(duration);
        }
      }
    };
    CanvasRenderingContext2D.prototype.getImageData = function (...args: Parameters<typeof originalRead>) {
      reads++;
      if (measuring) measuredReads++;
      return originalRead.apply(this, args);
    };
    const start = performance.now();
    const measurementStart = start + warmupMs;
    const end = measurementStart + sampleMs;
    let previousRaf = 0;
    let previousRender = 0;
    let renderStart = 0;
    let tick = 0;
    let refreshAt = 0;
    let pickAt = 0;
    let hidden = document.hidden;
    let unfocused = !document.hasFocus();
    const visibilityEvents: { elapsedMs: number; hidden: boolean; focused: boolean }[] = [];
    const visibility = () => {
      visibilityEvents.push({
        elapsedMs: performance.now() - start,
        hidden: document.hidden,
        focused: document.hasFocus(),
      });
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", visibility);
    window.addEventListener("blur", visibility);
    const observer = PerformanceObserver.supportedEntryTypes.includes("longtask")
      ? new PerformanceObserver((list) => {
        list.getEntries().forEach((entry) => {
          if (entry.startTime >= measurementStart && entry.startTime < end) {
            longTasks.push({ start: entry.startTime, duration: entry.duration });
          }
        });
      }) : undefined;
    observer?.observe({ type: "longtask" });
    const removePre = this.viewer.scene.preRender.addEventListener(() => { renderStart = performance.now(); });
    const removePost = this.viewer.scene.postRender.addEventListener(() => {
      const now = performance.now();
      if (measuring) {
        if (previousRender) renderIntervals.push(now - previousRender);
        renderCpu.push(now - renderStart);
      }
      previousRender = now;
    });
    try {
      await new Promise<void>((resolve) => {
        const frame = (now: number) => {
          if (this.cancelled || now >= end) { resolve(); return; }
          measuring = now >= measurementStart;
          hidden ||= document.hidden;
          unfocused ||= !document.hasFocus();
          if (measuring && previousRaf >= measurementStart) frames.push(now - previousRaf);
          previousRaf = now;
          tick++;
          if (config.activity === "camera") {
            // 固定参数的往返平移与缩放，两种后端使用相同路径。
            this.viewer.camera.moveRight(Math.sin(tick / 20) * 4);
            this.viewer.camera.zoomIn(Math.sin(tick / 30) * 3);
          }
          if (config.activity === "position") {
            this.entities.forEach((entity, index) => {
              entity.position = new Cesium.ConstantPositionProperty(this.position(config, index, Math.sin(tick / 30) * 0.0002));
            });
          }
          if (config.activity === "refresh" && now - refreshAt >= 1000) {
            refreshAt = now;
            this.entities.forEach((entity, index) => {
              const online = (index + Math.floor(now / 1000)) % 2 === 0;
              entity.billboard!.image = new Cesium.ConstantProperty(deviceIconImage(online));
              this.session!.setOverlayOrder(entity, { pickPriority: online ? 1 : 0 });
              this.session!.invalidateImage(entity);
            });
          }
          if (measuring && now - pickAt >= 250) {
            pickAt = now;
            const point = Cesium.SceneTransforms.worldToWindowCoordinates(
              this.viewer.scene,
              this.entities[0].position!.getValue(this.viewer.clock.currentTime)!,
            );
            const pickStart = performance.now();
            if (point) this.session!.pickOverlays(point);
            picks.push(performance.now() - pickStart);
          }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      return {
        config,
        warmupMs,
        sampleMs,
        actualElapsedMs: performance.now() - start,
        cancelled: this.cancelled,
        hidden,
        unfocused,
        visibilityEvents,
        errors,
        renderLoopRunning: this.viewer.useDefaultRenderLoop,
        status: this.session!.getStatus(),
        summary: {
          rafIntervalMs: quantiles(frames),
          renderIntervalMs: quantiles(renderIntervals),
          renderCpuMs: quantiles(renderCpu),
          iconPlaneDrawCpuMs: quantiles(drawCpu),
          imageRefreshDrawCpuMs: quantiles(refreshDrawCpu),
          pickCpuMs: quantiles(picks),
          framesOver33ms: frames.filter((value) => value > 33.34).length,
          framesOver50ms: frames.filter((value) => value > 50).length,
          reads,
          measuredReads,
          contextAllocations,
          measuredContextAllocations,
          longTaskCount: longTasks.length,
        },
        raw: {
          frames,
          renderIntervals,
          renderCpu,
          drawCpu,
          refreshDrawCpu,
          picks,
          longTasks,
        },
        resources: this.resources(),
      };
    } finally {
      removePre();
      removePost();
      observer?.disconnect();
      OrderedIconPlane.prototype.draw = originalDraw;
      CanvasRenderingContext2D.prototype.getImageData = originalRead;
      HTMLCanvasElement.prototype.getContext = originalContext;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", visibility);
      window.removeEventListener("blur", visibility);
      console.error = originalError;
    }
  }

  environment() {
    const context = this.viewer.scene.canvas.getContext("webgl2");
    const debug = context?.getExtension("WEBGL_debug_renderer_info");
    return {
      recordedAt: new Date().toISOString(),
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency,
      viewport: [innerWidth, innerHeight],
      mapViewport: [this.viewer.scene.canvas.clientWidth, this.viewer.scene.canvas.clientHeight],
      dpr: devicePixelRatio,
      cesium: cesiumPackage.version,
      renderer: debug && context?.getParameter(debug.UNMASKED_RENDERER_WEBGL),
      visibility: document.visibilityState,
      focused: document.hasFocus(),
      measurement: "rAF/postRender CPU时间；不包含GPU完成时间。图标无独立Label，Label另作兼容阻塞验收。",
    };
  }

  destroy(): void {
    this.cancel();
    this.clear();
    this.viewer.destroy();
  }
}

export function benchmarkCases(): BenchmarkCase[] {
  const cases: BenchmarkCase[] = [];
  for (const mode of ["native", "strict-2d"] as const) {
    for (const count of [100, 500, 1000]) {
      for (const activity of ["static", "camera", "position", "refresh"] as const) {
        cases.push({ count, distribution: "spread", activity, mode });
      }
      cases.push({ count, distribution: "offscreen", activity: "static", mode });
    }
    for (const count of [24, 100, 500]) {
      cases.push({ count, distribution: "overlap", activity: "static", mode });
    }
  }
  return cases;
}
