import * as Cesium from "cesium";
import { getOrderingPause } from "./OrderingPause";
import { isOrderingScene2D, watchOrderingSceneMode } from "./OrderingSceneMode";
import { findTenSlotOrdering } from "./TenSlotOrdering";
import { destroyAuxiliaryViewer } from "./auxiliaryViewer";
import { OrderedIconPlane } from "./OrderedIconPlane";
import { OrderedGeometryComposite } from "./OrderedGeometryComposite";
import { retainGeographicOverlayHost } from "./GeographicOverlayHost";
import { OrderedImageUpdates, type OrderedImageInput } from "./OrderedImageUpdates";
import {
  compareOverlayOrder,
  OverlayOrderingCapabilityError,
  resolveOrderedInteraction,
  type OrderedEntityOptions,
  type OrderedOverlay,
  type OrderedOverlayClick,
  type OrderedOverlayPick,
  type OverlayOrder,
  type OverlayOrderingOptions,
  type OverlayOrderingStatus,
} from "./types";

const geometryKeys = ["polygon", "ellipse", "rectangle", "polyline"] as const;
type GraphicsKey = typeof geometryKeys[number] | "billboard" | "label";
type Graphics = NonNullable<Cesium.Entity[GraphicsKey]>;
function failedImage(entity: Cesium.Entity, time: Cesium.JulianDate): boolean {
  const image = entity.billboard?.image?.getValue(time);
  return image instanceof HTMLImageElement && image.complete && !!image.src && !image.naturalWidth;
}
interface VisibilityState {
  source: Graphics;
  show: Cesium.Property | undefined;
  hidden: Cesium.Property;
  removeVisibility?: () => void;
}
interface Registration {
  entry: OrderedOverlay;
  owner: symbol;
  revision: number;
  dirty: boolean;
  removeChange: () => void;
  graphics: Map<GraphicsKey, VisibilityState>;
  mirror?: Cesium.Entity;
  mirrorLayer?: number;
}
interface Plane {
  kind: "billboard" | "geometry";
  host?: HTMLDivElement;
  viewer?: Cesium.Viewer;
  icons?: OrderedIconPlane;
  output?: HTMLCanvasElement;
}

function normalizeOptions(options: OverlayOrderingOptions = {}) {
  const layers = options.layers ?? [
    { layerOrder: 10, kind: "billboard" as const },
    { layerOrder: 20, kind: "geometry" as const },
    { layerOrder: 30, kind: "geometry" as const },
    { layerOrder: 40, kind: "billboard" as const },
  ];
  if (!layers.length || layers.some((layer) =>
    !Number.isFinite(layer.layerOrder) || !["billboard", "geometry"].includes(layer.kind),
  ) || new Set(layers.map((layer) =>
    layer.layerOrder,
  )).size !== layers.length) throw new Error("分层平面必须具有唯一的有限 layerOrder");
  return {
    mode: options.mode ?? "native",
    unsupported: options.unsupported ?? "error",
    layers: layers.map((layer) =>
      ({ ...layer }),
    ).sort((a, b) => a.layerOrder - b.layerOrder),
  };
}

/** Viewer 级实现；会话通过所有权令牌访问，源实体永不跨集合迁移。 */
class OverlayOrderingManager {
  readonly registrations = new Map<Cesium.Entity, Registration>();
  readonly owners: symbol[] = [];
  readonly options: ReturnType<typeof normalizeOptions>;
  private readonly planes = new Map<number, Plane>();
  private readonly listeners = new Map<symbol, Set<(event: OrderedOverlayClick) => void>>();
  private readonly statusListeners = new Set<(status: OverlayOrderingStatus) => void>();
  private readonly pause: ReturnType<typeof getOrderingPause>;
  private readonly removers: (() => void)[] = [];
  private readonly handler: Cesium.ScreenSpaceEventHandler;
  private groups: readonly string[] | null = null;
  private runtimeIssues = new Set<string>();
  private active = false;
  private destroyed = false;
  private syncing = false;
  private sequence = 0;
  private imageRevision = 0;
  private lastStatus = "";
  private nextRenderQueued = false;
  private geometryComposite?: OrderedGeometryComposite;
  private geographicHost?: ReturnType<typeof retainGeographicOverlayHost>;
  private planeHost?: HTMLDivElement;
  private readonly imageUpdates = new OrderedImageUpdates(() => this.requestRender());

  constructor(readonly viewer: Cesium.Viewer, options?: OverlayOrderingOptions) {
    this.options = normalizeOptions(options);
    this.pause = getOrderingPause(viewer);
    this.removers.push(
      this.pause.listen(paused => {
        if (paused) this.restore();
        this.notify();
        this.requestRender();
      }),
      viewer.scene.preRender.addEventListener(() => this.prepare()),
      viewer.scene.postRender.addEventListener(() => this.render()),
      watchOrderingSceneMode(viewer.scene, morphing => {
        if (morphing) this.restore();
        this.notify();
        this.requestRender();
      }),
    );
    this.handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    this.handler.setInputAction((event: { position: Cesium.Cartesian2 }) => {
      if (this.pause.paused) return;
      const result = { ...this.pick(event.position), position: event.position };
      this.listeners.forEach((listeners) =>
        listeners.forEach((listener) =>
          listener({
            ...result,
            candidates: result.candidates.map((entry) =>
              ({ ...entry, interaction: entry.interaction && { ...entry.interaction } }),
            ),
          }),
        ),
      );
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  }

  requestRender = (): void => {
    if (!this.destroyed && !this.viewer.isDestroyed()) this.viewer.scene.requestRender();
  };

  private requestNextRender(): void {
    if (this.nextRenderQueued || this.destroyed) return;
    this.nextRenderQueued = true;
    queueMicrotask(() => {
      this.nextRenderQueued = false;
      this.requestRender();
    });
  }

  private issues(entry: OrderedOverlay): string[] {
    const entity = entry.entity;
    const layer = this.options.layers.find((item) =>
      item.layerOrder === entry.layerOrder,
    );
    const issues: string[] = [];
    if (this.viewer.terrainProvider && !(this.viewer.terrainProvider instanceof Cesium.EllipsoidTerrainProvider)) {
      issues.push(`${entity.id}：辅助场景仅支持椭球地形`);
    }
    if (!layer) issues.push(`${entity.id}：未配置平面 ${entry.layerOrder}`);
    const unsupported = ["point", "model", "path", "box", "corridor", "cylinder", "ellipsoid", "plane", "polylineVolume", "wall", "tileset", "particleSystem"];
    unsupported.forEach((key) => {
      if ((entity as unknown as Record<string, unknown>)[key]) issues.push(`${entity.id}：${key}`);
    });
    if (layer?.kind === "billboard" && ((!entity.billboard && !entity.label) || geometryKeys.some((key) =>
      !!entity[key],
    ))) issues.push(`${entity.id}：图标平面仅接受 Billboard/Label`);
    if (layer?.kind === "geometry" && (entity.billboard || entity.label || !geometryKeys.some((key) =>
      !!entity[key],
    ))) issues.push(`${entity.id}：几何平面仅接受 polygon/ellipse/rectangle/polyline`);
    const label = entity.label;
    if (label) {
      const time = this.viewer.clock.currentTime;
      const font = label.font?.getValue(time) ?? "30px sans-serif";
      if (font !== "14px sans-serif" && font !== "16px sans-serif") issues.push(`${entity.id}：Label.font 仅支持14px/16px sans-serif`);
      (["scaleByDistance", "translucencyByDistance", "pixelOffsetScaleByDistance"] as const).forEach((key) => {
        if (label[key] !== undefined) issues.push(`${entity.id}：Label.${key}`);
      });
      if (label.heightReference && label.heightReference.getValue(time) !== Cesium.HeightReference.NONE) issues.push(`${entity.id}：Label.heightReference`);
      if (label.eyeOffset && !Cesium.Cartesian3.equals(label.eyeOffset.getValue(time), Cesium.Cartesian3.ZERO)) issues.push(`${entity.id}：Label.eyeOffset`);
      if (label.verticalOrigin?.getValue(time) === Cesium.VerticalOrigin.BASELINE) issues.push(`${entity.id}：Label.BASELINE`);
      if (label.disableDepthTestDistance?.getValue(time) !== Number.POSITIVE_INFINITY) issues.push(`${entity.id}：Label.disableDepthTestDistance 必须显式为 Infinity`);
    }
    const billboard = entity.billboard;
    if (billboard) {
      const rejected = ["imageSubRegion", "distanceDisplayCondition", "scaleByDistance", "translucencyByDistance", "pixelOffsetScaleByDistance"];
      rejected.forEach((key) => {
        if ((billboard as unknown as Record<string, unknown>)[key] !== undefined) issues.push(`${entity.id}：Billboard.${key}`);
      });
      const time = this.viewer.clock.currentTime;
      if (billboard.heightReference && billboard.heightReference.getValue(time) !== Cesium.HeightReference.NONE) issues.push(`${entity.id}：Billboard.heightReference`);
      if (billboard.sizeInMeters?.getValue(time)) issues.push(`${entity.id}：Billboard.sizeInMeters`);
      (["eyeOffset", "alignedAxis"] as const).forEach((key) => {
        if (billboard[key] && !Cesium.Cartesian3.equals(billboard[key]!.getValue(time), Cesium.Cartesian3.ZERO)) issues.push(`${entity.id}：Billboard.${key}`);
      });
      if (billboard.verticalOrigin?.getValue(this.viewer.clock.currentTime) === Cesium.VerticalOrigin.BASELINE) {
        issues.push(`${entity.id}：Billboard.BASELINE`);
      }
      const image = billboard.image?.getValue(this.viewer.clock.currentTime);
      if (typeof image !== "string" && !(image instanceof HTMLCanvasElement) && !(image instanceof HTMLImageElement)) {
        issues.push(`${entity.id}：图片类型`);
      }
      if (image instanceof HTMLImageElement && image.complete && image.src && !image.naturalWidth) {
        issues.push(`${entity.id}：图片加载失败，无有效像素`);
      }
    }
    return issues;
  }

  status(): OverlayOrderingStatus {
    const issues = [...this.registrations.values()].flatMap(({ entry }) =>
      this.issues(entry),
    ).concat([...this.runtimeIssues]);
    const reason = this.pause.paused ? "suspended"
      : this.options.mode === "native" ? "requested"
        : !isOrderingScene2D(this.viewer.scene) ? "scene-mode"
          : issues.length ? "unsupported" : "active";
    return {
      requested: this.options.mode,
      effective: reason === "active" ? "strict-2d" : "native",
      reason,
      issues,
    };
  }

  private notify(): void {
    const status = this.status();
    const key = JSON.stringify(status);
    if (this.lastStatus === key) return;
    this.lastStatus = key;
    this.statusListeners.forEach(listener => {
      try { listener(status); }
      catch (error) { console.warn("[OverlayOrdering] status listener failed:", error); }
    });
  }

  attach(owner: symbol, entity: Cesium.Entity, options: OrderedEntityOptions): () => void {
    if (this.registrations.has(entity)) throw new Error(`实体已登记：${entity.id}`);
    const entry: OrderedOverlay = {
      entity,
      root: options.root ?? entity,
      layerOrder: options.layerOrder ?? 10,
      pickPriority: options.pickPriority ?? 0,
      orderIndex: options.orderIndex ?? this.sequence++,
      interaction: options.interaction && { ...options.interaction },
    };
    this.validateOrder(entry);
    const issues = this.issues(entry);
    if (this.options.unsupported === "error" && issues.length) throw new OverlayOrderingCapabilityError(issues);
    const registration: Registration = {
      entry,
      owner,
      revision: ++this.imageRevision,
      dirty: true,
      graphics: new Map(),
      removeChange: entity.definitionChanged.addEventListener(() => {
        if (!this.syncing) {
          registration.dirty = true;
          this.runtimeIssues.clear();
          this.requestRender();
        }
      }),
    };
    this.registrations.set(entity, registration);
    this.requestRender();
    return () => {
      if (this.registrations.get(entity) !== registration) return;
      this.restoreRegistration(registration);
      this.imageUpdates.cancel(entity, "detached");
      this.planes.get(registration.entry.layerOrder)?.icons?.release(entity);
      registration.removeChange();
      this.registrations.delete(entity);
      this.releaseUnusedPlane(registration.entry.layerOrder);
      this.runtimeIssues.clear();
      this.requestRender();
    };
  }

  private validateOrder(order: OverlayOrder): void {
    if (![order.layerOrder, order.pickPriority, order.orderIndex].every(Number.isFinite)) {
      throw new Error("顺序元数据必须为有限数值");
    }
  }

  private observeVisibility(registration: Registration, saved: VisibilityState): void {
    saved.removeVisibility?.();
    saved.removeVisibility = saved.show?.definitionChanged.addEventListener(() => {
      registration.dirty = true;
      this.requestRender();
    });
  }

  setOrder(owner: symbol, entity: Cesium.Entity, order: Partial<OverlayOrder>): boolean {
    const registration = this.registrations.get(entity);
    if (!registration || registration.owner !== owner) return false;
    const next = { ...registration.entry, ...order };
    this.validateOrder(next);
    const issues = this.issues(next);
    if (issues.length && this.options.unsupported === "error") throw new OverlayOrderingCapabilityError(issues);
    const previousLayer = registration.entry.layerOrder;
    if (next.layerOrder !== previousLayer) {
      this.planes.get(previousLayer)?.icons?.release(entity);
    }
    this.restoreRegistration(registration);
    registration.dirty = true;
    Object.assign(registration.entry, order);
    if (next.layerOrder !== previousLayer) this.releaseUnusedPlane(previousLayer);
    this.requestRender();
    return true;
  }

  private plane(layerOrder: number): Plane {
    const existing = this.planes.get(layerOrder);
    if (existing?.viewer || existing?.icons) return existing;
    existing?.host?.remove();
    const index = this.options.layers.findIndex((layer) =>
      layer.layerOrder === layerOrder,
    );
    const kind = this.options.layers[index].kind;
    if (!this.planeHost) {
      this.geographicHost = retainGeographicOverlayHost(this.viewer.container as HTMLElement);
      this.planeHost = document.createElement("div");
      // Confine arbitrary legacy plane indices below the ten-slot composite.
      Object.assign(this.planeHost.style, { position: "absolute", inset: "0", zIndex: "0", pointerEvents: "none" });
      this.geographicHost.element.append(this.planeHost);
    }
    const host = this.planeHost;
    const plane: Plane = { kind };
    // 提前登记，初始化抛错时也能在最后一个会话退出时清理已创建的节点。
    this.planes.set(layerOrder, plane);
    if (kind === "billboard") {
      plane.icons = new OrderedIconPlane(host, index + 1, this.requestRender, (message) => {
        this.runtimeIssues.add(message);
        this.requestRender();
      });
    } else {
      plane.host = document.createElement("div");
      Object.assign(plane.host.style, {
        position: "absolute",
        inset: "0",
        pointerEvents: "none",
        zIndex: String(index + 1),
      });
      host.append(plane.host);
      try {
        plane.viewer = new Cesium.Viewer(plane.host, {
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
          contextOptions: { webgl: { alpha: false } },
        });
      } catch (error) {
        this.destroyPlane(layerOrder, plane);
        throw error;
      }
      const scene = plane.viewer.scene;
      const requestUpperRender = scene.requestRender.bind(scene);
      // 辅助场景的异步几何/纹理完成也唤醒主场景的 requestRender 模式。
      scene.requestRender = () => { requestUpperRender(); this.requestRender(); };
      // 使用原生不透明地球的分类管线；透明度由两帧参照恢复，避免 OIT/分类重复预乘。
      scene.backgroundColor = Cesium.Color.BLACK;
      scene.globe.baseColor = Cesium.Color.BLACK;
      scene.globe.translucency.enabled = false;
      scene.globe.showGroundAtmosphere = false;
      if (scene.fog) scene.fog.enabled = false;
      plane.viewer.clock.shouldAnimate = false;
      scene.canvas.style.visibility = "hidden";
      plane.output = document.createElement("canvas");
      Object.assign(plane.output.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      });
      plane.host.append(plane.output);
      if (scene.sun) scene.sun.show = false;
      if (scene.moon) scene.moon.show = false;
      scene.screenSpaceCameraController.enableInputs = false;
    }
    return plane;
  }

  private releaseUnusedPlane(layerOrder: number): void {
    const plane = this.planes.get(layerOrder);
    if (!plane || [...this.registrations.values()].some(({ entry }) => entry.layerOrder === layerOrder)) return;
    this.destroyPlane(layerOrder, plane);
  }

  private destroyPlane(layerOrder: number, plane: Plane): void {
    this.planes.delete(layerOrder);
    plane.icons?.destroy();
    if (plane.viewer) destroyAuxiliaryViewer(plane.viewer);
    if (plane.output) plane.output.width = plane.output.height = 0;
    plane.host?.remove();
    if (plane.kind === "geometry" && ![...this.planes.values()].some(other => other.kind === "geometry")) {
      this.geometryComposite?.destroy();
      this.geometryComposite = undefined;
    }
    if (!this.planes.size) {
      this.planeHost?.remove();
      this.planeHost = undefined;
      this.geographicHost?.release();
      this.geographicHost = undefined;
    }
  }

  private restoreRegistration(registration: Registration, removeMirror = true, guardInvalidImage = false): void {
    this.syncing = true;
    try {
      registration.graphics.forEach(({ source, show, hidden, removeVisibility }, key) => {
        // 无像素Image直接交给原生atlas会终止渲染；保留接管记录，修图后再恢复。
        if (guardInvalidImage && key === "billboard" && failedImage(registration.entry.entity, this.viewer.clock.currentTime)) return;
        removeVisibility?.();
        if (source.show === hidden) {
          source.show = show;
          this.requestNextRender();
        }
        registration.graphics.delete(key);
      });
      if (registration.mirror) {
        const upper = this.planes.get(registration.mirrorLayer!)?.viewer;
        if (removeMirror) {
          // 直接移除镜像。先改 Entity.show 再删除会让 Cesium 1.134 的贴地折线
          // showsUpdated 留下已移除的实例，后续批处理读取 instance.id 时崩溃。
          upper?.entities.remove(registration.mirror);
          registration.mirror = undefined;
        } else registration.mirror.show = false;
        upper?.dataSourceDisplay?.update(this.viewer.clock.currentTime);
      }
    } finally {
      this.syncing = false;
    }
  }

  private restore(): void {
    this.registrations.forEach((registration) =>
      this.restoreRegistration(registration, false, true),
    );
    this.planes.forEach((plane) => {
      plane.icons?.clear();
      if (plane.host) plane.host.style.display = "none";
    });
    this.active = false;
  }

  private prepare(): void {
    if (this.destroyed) return;
    const status = this.status();
    if (status.effective !== "strict-2d") {
      if (this.active || [...this.registrations.values()].some((registration) =>
        registration.graphics.size > 0,
      )) this.restore();
      this.notify();
      return;
    }
    this.syncing = true;
    try {
      this.registrations.forEach((registration) => {
        const { entity, layerOrder } = registration.entry;
        const plane = this.plane(layerOrder);
        if (plane.host) plane.host.style.display = "";
        if (plane.viewer && !registration.mirror) {
          registration.mirror = plane.viewer.entities.add(new Cesium.Entity());
          registration.mirrorLayer = layerOrder;
        }
        const mirror = registration.mirror;
        if (mirror) {
          mirror.show = entity.isShowing;
          mirror.position = entity.position;
          mirror.orientation = entity.orientation;
          mirror.availability = entity.availability;
        }
        (["billboard", "label", ...geometryKeys] as GraphicsKey[]).forEach((key) => {
          const source = entity[key];
          if (!source) {
            const previous = registration.graphics.get(key);
            previous?.removeVisibility?.();
            if (previous && previous.source.show === previous.hidden) previous.source.show = previous.show;
            registration.graphics.delete(key);
            if (mirror && key !== "billboard" && key !== "label") mirror[key] = undefined;
            return;
          }
          let saved = registration.graphics.get(key);
          if (saved?.source !== source) {
            saved?.removeVisibility?.();
            if (saved && saved.source.show === saved.hidden) saved.source.show = saved.show;
            saved = {
              source,
              show: source.show,
              hidden: new Cesium.ConstantProperty(false),
            };
            registration.graphics.set(key, saved);
            this.observeVisibility(registration, saved);
            source.show = saved.hidden;
            this.requestNextRender();
            registration.dirty = true;
          } else if (source.show !== saved.hidden) {
            saved.show = source.show;
            this.observeVisibility(registration, saved);
            source.show = saved.hidden;
            this.requestNextRender();
            registration.dirty = true;
          }
          if (mirror && key !== "billboard" && key !== "label" && (registration.dirty || !mirror[key])) {
            // clone 保留 Property/MaterialProperty 引用，不复制业务坐标或改材质。
            const graphics = source.clone(mirror[key] as never) as Cesium.PolygonGraphics & Cesium.EllipseGraphics
              & Cesium.RectangleGraphics & Cesium.PolylineGraphics;
            graphics.show = saved.show;
            mirror[key] = graphics;
          }
        });
        registration.dirty = false;
      });
      this.active = true;
    } catch (error) {
      this.runtimeIssues.add(`渲染初始化失败：${String(error)}`);
      this.restore();
    } finally {
      this.syncing = false;
    }
    this.notify();
  }

  private render(): void {
    if (!this.active || this.destroyed) return;
    try {
      this.renderPlanes();
    } catch (error) {
      this.runtimeIssues.add(`渲染失败：${String(error)}`);
    }
    if (this.runtimeIssues.size) {
      this.restore();
      this.notify();
      this.requestRender();
    }
  }

  private renderPlanes(): void {
    const replacements = this.imageUpdates.ready(this.viewer.clock.currentTime);
    const entries = [...this.registrations.values()].map(({ entry }) =>
      entry,
    ).sort((left, right) =>
      compareOverlayOrder(left, right)
      || (left.root === right.root ? Number(!!right.entity.label) - Number(!!left.entity.label) : 0),
    );
    this.planes.forEach((plane, layerOrder) => {
      const planeEntries = entries.filter((entry) =>
        entry.layerOrder === layerOrder,
      );
      const upper = plane.viewer;
      if (upper) {
        if (!planeEntries.length) {
          plane.host!.style.display = "none";
          return;
        }
        upper.resize();
        // 暂停后未使用的平面及隐藏容器没有像素，不能交给纹理上传或 drawImage。
        if (!upper.canvas.width || !upper.canvas.height) return;
        const camera = this.viewer.camera;
        Cesium.Cartesian3.clone(camera.position, upper.camera.position);
        Cesium.Cartesian3.clone(camera.direction, upper.camera.direction);
        Cesium.Cartesian3.clone(camera.up, upper.camera.up);
        Cesium.Cartesian3.clone(camera.right, upper.camera.right);
        upper.camera.frustum = camera.frustum.clone();
        upper.clock.currentTime = Cesium.JulianDate.clone(this.viewer.clock.currentTime);
        this.geometryComposite ??= new OrderedGeometryComposite();
        upper.scene.backgroundColor = Cesium.Color.BLACK;
        upper.scene.globe.baseColor = Cesium.Color.BLACK;
        upper.render();
        // 异步几何尚未准备好时保留上一张完整输出，不合成半准备的参照帧。
        if (!upper.dataSourceDisplay.ready) return;
        this.geometryComposite.capture(upper.canvas, 0);
        upper.scene.backgroundColor = Cesium.Color.WHITE;
        upper.scene.globe.baseColor = Cesium.Color.WHITE;
        upper.clock.currentTime = Cesium.JulianDate.clone(this.viewer.clock.currentTime);
        upper.render();
        if (!upper.dataSourceDisplay.ready) return;
        this.geometryComposite.capture(upper.canvas, 1);
        this.geometryComposite.draw(plane.output!);
      }
      const revision = (entity: Cesium.Entity) => this.registrations.get(entity)!.revision;
      const visible = (entity: Cesium.Entity, key: "billboard" | "label") =>
        this.registrations.get(entity)?.graphics.get(key)?.show?.getValue(this.viewer.clock.currentTime) !== false;
      const pending = new Map(planeEntries.filter(({ entity }) =>
        replacements.has(entity),
      ).map(({ entity }) =>
        [entity, replacements.get(entity)!] as const,
      ));
      if (plane.icons && pending.size) {
        try {
          plane.icons.drawReplacement(this.viewer, planeEntries, revision, visible, pending).forEach((entity) =>
            this.imageUpdates.commit(entity),
          );
        } catch {
          pending.forEach((_, entity) => this.imageUpdates.cancel(entity, "draw"));
        }
      } else plane.icons?.draw(this.viewer, planeEntries, revision, visible);
    });
  }

  replaceImage(owner: symbol, entity: Cesium.Entity, image: OrderedImageInput, signal?: AbortSignal) {
    const registration = this.registrations.get(entity);
    if (!registration || registration.owner !== owner) throw new Error("只能替换本会话已登记实体的图片");
    if (this.status().effective !== "strict-2d") throw new Error("replaceImage 仅在 strict-2d 生效时开始；native 使用原生图片流程");
    return this.imageUpdates.request(entity, image, this.viewer.clock.currentTime, signal);
  }

  pick(position: Cesium.Cartesian2): OrderedOverlayPick {
    const hits = new Set<Cesium.Entity>();
    let native = false;
    const read = (viewer: Cesium.Viewer) => {
      native = true;
      try {
        return viewer.scene.drillPick(position) as { id?: Cesium.Entity }[];
      } catch {
        return [];
      }
    };
    if (this.active) {
      this.planes.forEach((plane, layerOrder) => {
        plane.icons?.pick(position).forEach(({ entity }) =>
          hits.add(entity),
        );
        const hasInteractiveGeometry = [...this.registrations.values()].some(({ entry }) =>
          entry.layerOrder === layerOrder && !!entry.interaction && entry.interaction.enabled !== false
          && (this.groups === null || this.groups.includes(entry.interaction.group)),
        );
        if (plane.viewer && hasInteractiveGeometry) {
          const picked = new Set(read(plane.viewer).map(({ id }) =>
            id,
          ));
          this.registrations.forEach(({ entry, mirror }) => {
            if (mirror && picked.has(mirror)) hits.add(entry.entity);
          });
        }
      });
    } else {
      read(this.viewer).forEach(({ id }) => { if (id) hits.add(id); });
    }
    const entries = [...this.registrations.values()].map(({ entry }) =>
      entry,
    ).filter(({ entity, root }) =>
      hits.has(entity) && entity.isShowing && root.isShowing
      && entity.isAvailable(this.viewer.clock.currentTime),
    ).sort(compareOverlayOrder);
    return {
      candidates: this.pause.paused ? [] : resolveOrderedInteraction(entries, this.groups).map((entry) =>
        ({ ...entry, interaction: entry.interaction && { ...entry.interaction } }),
      ),
      completeness: native ? "native-limited" : "complete",
      status: this.status(),
    };
  }

  setMode(owner: symbol, mode: "native" | "strict-2d"): void {
    this.assertController(owner);
    if (mode === "strict-2d" && this.options.unsupported === "error") {
      const issues = this.status().issues;
      if (issues.length) throw new OverlayOrderingCapabilityError(issues);
    }
    this.options.mode = mode;
    this.prepare();
    this.requestRender();
  }

  setGroups(owner: symbol, groups: readonly string[] | null): void {
    this.assertController(owner);
    this.groups = groups && [...groups];
    this.requestRender();
  }

  private assertController(owner: symbol): void {
    if (this.owners[0] !== owner) throw new Error("只有当前控制会话可修改 Viewer 级配置");
  }

  onClick(owner: symbol, listener: (event: OrderedOverlayClick) => void): () => void {
    let listeners = this.listeners.get(owner);
    if (!listeners) this.listeners.set(owner, listeners = new Set());
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  onStatus(listener: (status: OverlayOrderingStatus) => void): () => void {
    this.statusListeners.add(listener);
    try { listener(this.status()); }
    catch (error) { this.statusListeners.delete(listener); throw error; }
    return () => { this.statusListeners.delete(listener); };
  }

  invalidate(owner: symbol, entity: Cesium.Entity): void {
    const registration = this.registrations.get(entity);
    if (!registration || registration.owner !== owner) return;
    registration.revision = ++this.imageRevision;
    this.runtimeIssues.clear();
    this.requestRender();
  }

  updateVisibility(owner: symbol, entity: Cesium.Entity, show: Cesium.Property | undefined): void {
    const registration = this.registrations.get(entity);
    if (!registration || registration.owner !== owner) return;
    registration.graphics.forEach((saved) => {
      saved.show = show;
      this.observeVisibility(registration, saved);
    });
    registration.dirty = true;
    if (!registration.graphics.size) {
      (["billboard", "label", ...geometryKeys] as GraphicsKey[]).forEach((key) => {
        const graphics = entity[key];
        if (graphics) graphics.show = show;
      });
    }
    this.requestRender();
  }

  release(owner: symbol): void {
    this.listeners.delete(owner);
    this.owners.splice(this.owners.indexOf(owner), 1);
    if (this.owners.length) return;
    this.destroyed = true;
    this.restore();
    this.removers.forEach((remove) =>
      remove(),
    );
    this.handler.destroy();
    this.planes.forEach((_plane, layerOrder) => this.releaseUnusedPlane(layerOrder));
    this.statusListeners.clear();
    managers.delete(this.viewer);
  }
}

const managers = new WeakMap<Cesium.Viewer, OverlayOrderingManager>();

export function findLegacyOrdering(viewer: Cesium.Viewer) { return managers.get(viewer); }

/** 编辑/绘制工具独立持有 Viewer 级暂停令牌，后加入的排序会话也遵循暂停状态。 */
export function suspendOverlayOrdering(viewer: Cesium.Viewer): () => void {
  return getOrderingPause(viewer).suspend();
}

/** 创建独立所有权会话；无配置时加入同 Viewer 的现有配置。 */
export function createOverlayOrdering(viewer: Cesium.Viewer, options?: OverlayOrderingOptions) {
  let manager = managers.get(viewer);
  if (manager && options && Object.keys(options).length
    && JSON.stringify(normalizeOptions(options)) !== JSON.stringify(manager.options)) {
    throw new Error("同 Viewer 分层配置冲突；请复用已有控制会话");
  }
  if (!manager) {
    manager = new OverlayOrderingManager(viewer, options);
    managers.set(viewer, manager);
  }
  const shared = manager;
  const owner = Symbol();
  shared.owners.push(owner);
  const cleanups = new Set<() => void>();
  const attachments = new Map<Cesium.Entity, () => void>();
  let disposed = false;
  const assertAlive = () => { if (disposed) throw new Error("分层会话已销毁"); };
  const track = (remove: () => void) => {
    cleanups.add(remove);
    return () => { cleanups.delete(remove); remove(); };
  };
  return {
    get entries(): OrderedOverlay[] {
      return [...shared.registrations.values()].filter((item) =>
        item.owner === owner,
      ).map(({ entry }) =>
        ({ ...entry, interaction: entry.interaction && { ...entry.interaction } }),
      );
    },
    getStatus: () => shared.status(),
    attachOrderedEntity(entity: Cesium.Entity, configuration: OrderedEntityOptions = {}) {
      assertAlive();
      const layers = findTenSlotOrdering(viewer);
      if (layers?.hasRoot(configuration.root ?? entity) || layers?.hasRoot(entity)) {
        throw new Error(`实体已登记：${entity.id}`);
      }
      const remove = shared.attach(owner, entity, configuration);
      const root = configuration.root ?? entity;
      const collections = new Set([entity.entityCollection ?? viewer.entities, root.entityCollection ?? viewer.entities]);
      const unsubscribes = [...collections].map(collection => collection.collectionChanged?.addEventListener((_collection, _added, removed) => {
        if (removed.includes(entity) || removed.includes(root)) detach();
      }));
      const detach = () => {
        if (attachments.get(entity) !== detach) return;
        attachments.delete(entity);
        unsubscribes.forEach(unsubscribe => unsubscribe?.());
        remove();
      };
      attachments.set(entity, detach);
      return detach;
    },
    setOverlayOrder(entity: Cesium.Entity, order: Partial<OverlayOrder>) {
      assertAlive();
      return shared.setOrder(owner, entity, order);
    },
    invalidateImage(entity: Cesium.Entity) { assertAlive(); shared.invalidate(owner, entity); },
    /** 显式替换源 image Property；完成表示严格屏幕绘制已提交，不表示 GPU 完成。 */
    replaceImage(entity: Cesium.Entity, image: OrderedImageInput, options?: { signal?: AbortSignal }) {
      assertAlive();
      return shared.replaceImage(owner, entity, image, options?.signal);
    },
    updateSourceVisibility(entity: Cesium.Entity, show: Cesium.Property | undefined) {
      assertAlive();
      shared.updateVisibility(owner, entity, show);
    },
    setMode(mode: "native" | "strict-2d") { assertAlive(); shared.setMode(owner, mode); },
    setInteractionGroups(groups: readonly string[] | null) { assertAlive(); shared.setGroups(owner, groups); },
    pickOverlays(position: Cesium.Cartesian2) { assertAlive(); return shared.pick(position); },
    onOverlayClick(listener: (event: OrderedOverlayClick) => void) {
      assertAlive();
      // 全局结果只计算一次；跨会话根归属由接入方明确处理。
      return track(shared.onClick(owner, listener));
    },
    onStatusChange(listener: (status: OverlayOrderingStatus) => void) {
      assertAlive();
      return track(shared.onStatus(listener));
    },
    suspend() { assertAlive(); return track(suspendOverlayOrdering(viewer)); },
    clear() {
      attachments.forEach((detach) =>
        detach(),
      );
      attachments.clear();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      attachments.forEach((detach) =>
        detach(),
      );
      attachments.clear();
      cleanups.forEach((remove) =>
        remove(),
      );
      cleanups.clear();
      shared.release(owner);
    },
  };
}

export type OverlayOrderingSession = ReturnType<typeof createOverlayOrdering>;
