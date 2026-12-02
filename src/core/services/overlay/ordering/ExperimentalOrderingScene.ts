import * as Cesium from "cesium";
import { ExperimentalIconPlane } from "./ExperimentalIconPlane";

export interface ExperimentalOrder {
  layerOrder: number;
  pickPriority: number;
  orderIndex: number;
}

export type ExperimentalInteractionTarget = "device" | "aircraft" | "area" | "range" | "trajectory" | "display";
export type ExperimentalInteractionMode = "view" | "select-area" | "select-range" | "select-trajectory";

export interface OrderedExperimentEntry extends ExperimentalOrder {
  entity: Cesium.Entity;
  interactionTarget: ExperimentalInteractionTarget;
}

/** 实验入口，暂不从公共包导出；实体由本实例创建和清理。 */
class ExperimentalOrderingScene {
  readonly entries: OrderedExperimentEntry[] = [];
  private readonly handler: Cesium.ScreenSpaceEventHandler;
  private readonly listeners = new Set<(entries: OrderedExperimentEntry[]) => void>();
  private mode: "native" | "layered" = "native";
  private interactionMode: ExperimentalInteractionMode = "view";
  private upperViewer?: Cesium.Viewer;
  private upperHost?: HTMLDivElement;
  private devices?: ExperimentalIconPlane;
  private aircraft?: ExperimentalIconPlane;
  private readonly billboardShows = new Map<Cesium.BillboardGraphics, Cesium.Property | undefined>();
  private readonly removeRender: () => void;
  private readonly removeMorphStart: () => void;
  private readonly removeMorphComplete: () => void;
  private destroyed = false;
  private layeredActive = false;
  readonly metrics = { frames: 0, lastCompositeMs: 0, maxCompositeMs: 0 };

  constructor(readonly viewer: Cesium.Viewer) {
    this.removeRender = viewer.scene.postRender.addEventListener(() => this.renderLayers());
    this.removeMorphStart = viewer.scene.morphStart.addEventListener(() => this.restoreNative());
    this.removeMorphComplete = viewer.scene.morphComplete.addEventListener(() => this.prepareLayers());
    this.handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    this.handler.setInputAction((event: { position: Cesium.Cartesian2 }) => {
      const hits = this.pick(event.position);
      const top = resolveExperimentalInteraction(hits, this.interactionMode);
      this.listeners.forEach((listener) => listener(top));
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  }

  add(
    options: Cesium.Entity.ConstructorOptions,
    order: ExperimentalOrder,
    interactionTarget: ExperimentalInteractionTarget,
  ): Cesium.Entity {
    if (![10, 20, 30, 40].includes(order.layerOrder)) throw new Error("实验仅支持 10/20/30/40 四层");
    const entity = this.viewer.entities.add(options);
    this.entries.push({ entity, ...order, interactionTarget });
    this.prepareLayers();
    return entity;
  }

  setMode(mode: "native" | "layered"): void {
    this.mode = mode;
    this.prepareLayers();
    this.viewer.scene.requestRender();
  }

  setInteractionMode(mode: ExperimentalInteractionMode): void {
    this.interactionMode = mode;
  }

  private prepareLayers(): boolean {
    const active = this.mode === "layered" && this.viewer.scene.mode === Cesium.SceneMode.SCENE2D;
    if (!active) {
      if (this.layeredActive) this.restoreNative();
      return false;
    }
    this.createLayers();
    this.layeredActive = true;
    this.upperHost!.style.display = "";
    this.entries.forEach(({ entity, layerOrder }) => {
      if (layerOrder === 20 || layerOrder === 30) {
        if (this.viewer.entities.remove(entity)) this.upperViewer!.entities.add(entity);
      } else if (entity.billboard && !this.billboardShows.has(entity.billboard)) {
        this.billboardShows.set(entity.billboard, entity.billboard.show);
        entity.billboard.show = new Cesium.ConstantProperty(false);
      }
    });
    return true;
  }

  private createLayers(): void {
    if (this.upperViewer) return;
    const host = this.viewer.container as HTMLElement;
    this.devices = new ExperimentalIconPlane(host, 1);
    this.upperHost = document.createElement("div");
    Object.assign(this.upperHost.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      zIndex: "2",
    });
    host.append(this.upperHost);
    this.upperViewer = new Cesium.Viewer(this.upperHost, {
      baseLayer: false,
      skyBox: false,
      skyAtmosphere: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      animation: false,
      timeline: false,
      infoBox: false,
      selectionIndicator: false,
      sceneMode: Cesium.SceneMode.SCENE2D,
      mapProjection: this.viewer.scene.mapProjection,
      useDefaultRenderLoop: false,
      contextOptions: { webgl: { alpha: true } },
    });
    this.upperViewer.scene.backgroundColor = Cesium.Color.TRANSPARENT;
    // 贴地监控范围需要椭球参与分类；透明地球保留分类通道。
    this.upperViewer.scene.globe.baseColor = Cesium.Color.TRANSPARENT;
    this.upperViewer.scene.globe.translucency.enabled = true;
    this.upperViewer.scene.globe.translucency.frontFaceAlpha = 0;
    this.upperViewer.scene.globe.translucency.backFaceAlpha = 0;
    if (this.upperViewer.scene.sun) this.upperViewer.scene.sun.show = false;
    if (this.upperViewer.scene.moon) this.upperViewer.scene.moon.show = false;
    this.upperViewer.scene.screenSpaceCameraController.enableInputs = false;
    this.aircraft = new ExperimentalIconPlane(host, 3);
  }

  private restoreNative(): void {
    this.entries.forEach(({ entity }) => {
      if (this.upperViewer?.entities.contains(entity)) {
        this.upperViewer.entities.remove(entity);
        this.viewer.entities.add(entity);
      }
    });
    this.billboardShows.forEach((show, billboard) => { billboard.show = show; });
    this.billboardShows.clear();
    this.devices?.clear();
    this.aircraft?.clear();
    if (this.upperHost) this.upperHost.style.display = "none";
    this.layeredActive = false;
  }

  private renderLayers(): void {
    if (this.destroyed) return;
    if (!this.prepareLayers()) return;
    const start = performance.now();
    const upper = this.upperViewer!;
    upper.resize();
    const camera = this.viewer.camera;
    Cesium.Cartesian3.clone(camera.position, upper.camera.position);
    Cesium.Cartesian3.clone(camera.direction, upper.camera.direction);
    Cesium.Cartesian3.clone(camera.up, upper.camera.up);
    Cesium.Cartesian3.clone(camera.right, upper.camera.right);
    upper.camera.frustum = camera.frustum.clone();
    upper.clock.currentTime = Cesium.JulianDate.clone(this.viewer.clock.currentTime);
    upper.render();
    const ordered = [...this.entries].sort(compareExperimentalOrder).filter((entry) =>
      this.billboardShows.get(entry.entity.billboard!)?.getValue(this.viewer.clock.currentTime) !== false,
    );
    this.devices!.draw(this.viewer, ordered.filter((entry) =>
      entry.layerOrder === 10,
    ));
    this.aircraft!.draw(this.viewer, ordered.filter((entry) =>
      entry.layerOrder === 40,
    ));
    this.metrics.frames++;
    this.metrics.lastCompositeMs = performance.now() - start;
    this.metrics.maxCompositeMs = Math.max(this.metrics.maxCompositeMs, this.metrics.lastCompositeMs);
  }

  setOrder(entity: Cesium.Entity, order: Partial<ExperimentalOrder>): void {
    const entry = this.entries.find((item) =>
      item.entity === entity,
    );
    if (!entry) return;
    if (order.layerOrder !== undefined && ![10, 20, 30, 40].includes(order.layerOrder)) {
      throw new Error("实验仅支持 10/20/30/40 四层");
    }
    if (order.layerOrder !== undefined && order.layerOrder !== entry.layerOrder) this.restoreNative();
    Object.assign(entry, order);
    this.prepareLayers();
    this.viewer.scene.requestRender();
  }

  onClick(listener: (entries: OrderedExperimentEntry[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  pick(position: Cesium.Cartesian2): OrderedExperimentEntry[] {
    if (this.layeredActive) {
      const native = this.upperViewer!.scene.drillPick(position) as { id?: Cesium.Entity }[];
      const ids = new Set(native.map((item) =>
        item.id,
      ));
      const shapes = this.entries.filter((entry) =>
        ids.has(entry.entity) && entry.entity.isShowing,
      ).sort(compareExperimentalOrder);
      return [
        ...this.aircraft!.pick(position),
        ...shapes,
        ...this.devices!.pick(position),
      ].filter((entry) =>
        this.entries.includes(entry) && entry.entity.isShowing,
      );
    }
    // 不传固定 limit，验证大于 16 个重叠设备的完整候选。
    const picked = this.viewer.scene.drillPick(position) as { id?: Cesium.Entity }[];
    const ids = new Set(picked.map((item) =>
      item.id,
    ));
    return this.entries.filter((entry) =>
      entry.entity.isShowing && ids.has(entry.entity),
    ).sort(compareExperimentalOrder);
  }

  clear(): void {
    this.restoreNative();
    this.entries.forEach((entry) => this.viewer.entities.remove(entry.entity));
    this.entries.length = 0;
  }

  remove(entity: Cesium.Entity): void {
    const index = this.entries.findIndex((entry) =>
      entry.entity === entity,
    );
    if (index < 0) return;
    if (entity.billboard && this.billboardShows.has(entity.billboard)) {
      entity.billboard.show = this.billboardShows.get(entity.billboard);
      this.billboardShows.delete(entity.billboard);
    }
    this.viewer.entities.remove(entity);
    this.upperViewer?.entities.remove(entity);
    this.entries.splice(index, 1);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.removeRender();
    this.removeMorphStart();
    this.removeMorphComplete();
    this.clear();
    this.handler.destroy();
    this.listeners.clear();
    this.upperViewer?.destroy();
    this.upperHost?.remove();
    this.devices?.destroy();
    this.aircraft?.destroy();
  }
}

const sharedScenes = new WeakMap<Cesium.Viewer, {
  scene: ExperimentalOrderingScene;
  owners: number;
}>();

/** 同 Viewer 的调用方共享渲染与点击处理；各自只清理自己创建的实体。 */
export function createExperimentalOrderingSession(viewer: Cesium.Viewer) {
  let shared = sharedScenes.get(viewer);
  if (!shared) {
    shared = { scene: new ExperimentalOrderingScene(viewer), owners: 0 };
    sharedScenes.set(viewer, shared);
  }
  shared.owners++;
  const scene = shared.scene;
  const owned = new Set<Cesium.Entity>();
  const unsubscribers = new Set<() => void>();
  let disposed = false;
  return {
    get entries() {
      return scene.entries.filter((entry) =>
        owned.has(entry.entity),
      );
    },
    metrics: scene.metrics,
    add(
      options: Cesium.Entity.ConstructorOptions,
      order: ExperimentalOrder,
      interactionTarget: ExperimentalInteractionTarget = "display",
    ) {
      if (disposed) throw new Error("分层会话已销毁");
      const entity = scene.add(options, order, interactionTarget);
      owned.add(entity);
      return entity;
    },
    setOrder(entity: Cesium.Entity, order: Partial<ExperimentalOrder>) {
      if (owned.has(entity)) scene.setOrder(entity, order);
    },
    setMode(mode: "native" | "layered") {
      if (!disposed) scene.setMode(mode);
    },
    setInteractionMode(mode: ExperimentalInteractionMode) {
      if (!disposed) scene.setInteractionMode(mode);
    },
    onClick(listener: (entries: OrderedExperimentEntry[]) => void) {
      if (disposed) throw new Error("分层会话已销毁");
      const unsubscribe = scene.onClick((entries) => {
        const local = entries.filter((entry) =>
          owned.has(entry.entity),
        );
        if (local.length || !entries.length) listener(local);
      });
      unsubscribers.add(unsubscribe);
      return () => {
        unsubscribers.delete(unsubscribe);
        unsubscribe();
      };
    },
    clear() {
      owned.forEach((entity) => scene.remove(entity));
      owned.clear();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      unsubscribers.clear();
      owned.forEach((entity) => scene.remove(entity));
      owned.clear();
      if (--shared.owners === 0) {
        scene.destroy();
        sharedScenes.delete(viewer);
      }
    },
  };
}

export type ExperimentalOrderingSession = ReturnType<typeof createExperimentalOrderingSession>;

export function compareExperimentalOrder(
  left: ExperimentalOrder,
  right: ExperimentalOrder,
): number {
  return right.layerOrder - left.layerOrder
    || right.pickPriority - left.pickPriority
    || left.orderIndex - right.orderIndex;
}

/** 交互资格独立于显示层级；选择工具独占对应对象，查看时图形允许穿透。 */
export function resolveExperimentalInteraction(
  hits: OrderedExperimentEntry[],
  mode: ExperimentalInteractionMode,
): OrderedExperimentEntry[] {
  if (mode !== "view") return hits.filter((entry) =>
    `select-${entry.interactionTarget}` === mode,
  ).sort(compareExperimentalOrder);
  const aircraft = hits.filter((entry) =>
    entry.interactionTarget === "aircraft",
  );
  if (aircraft.length) return aircraft.sort(compareExperimentalOrder);
  return hits.filter((entry) =>
    entry.interactionTarget === "device",
  ).sort(compareExperimentalOrder);
}
