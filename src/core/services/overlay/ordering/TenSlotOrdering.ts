import * as Cesium from "cesium";
import { getOrderingPause } from "./OrderingPause";
import { isOrderingScene2D, watchOrderingSceneMode } from "./OrderingSceneMode";
import type { BaseOverlay, OverlayEntity } from "../../../entities/BaseOverlay";
import { Circle } from "../../../entities/Circle";
import type { Rectangle } from "../../../entities/Rectangle";
import { Polygon } from "../../../entities/Polygon";
import { validateLayerOrder } from "./LayerOrder";
import { ellipseProperties, entityGraphics, iconProperties, labelProperties, pointProperties, polygonProperties, polylineProperties, rectangleProperties, supportsAreaMaterial } from "./LayerGraphics";
import { snapshotCompositeGeometryMembers } from "./CompositeGeometryOrderingSnapshot";
import { SourceInstanceMask } from "./SourceInstanceMask";
import { selectPolygonBackend } from "./OrderedPolygonPrimitives";
import { selectCircleBackend } from "./OrderedCirclePrimitives";
import { TenSlotRenderer, type LayerRaster } from "./TenSlotRenderer";
import { OrderedImageUpdates, type OrderedImageInput } from "./OrderedImageUpdates";
import { compareOverlayOrder, type OrderedEntityOptions, type OrderedOverlay, type OrderedOverlayClick, type OverlayOrder, type OverlayOrderingStatus } from "./types";

interface RecordEntry {
  owner: symbol;
  overlay: BaseOverlay;
  requested: OrderedOverlay;
  active?: OrderedOverlay;
  version: number;
  captured: number;
  rasters: LayerRaster[];
  removers: (() => void)[];
  failure?: string;
  imageRequest?: symbol;
  svgSnapshot?: { restore: () => void; commitImage: () => void };
  restoreLabel?: () => boolean | void;
  restorePolyline?: () => boolean | void;
  restoreComposite?: () => boolean | void;
  refreshAfterRollback?: boolean;
  nativeEditPending?: boolean;
  captureRollback?: () => (restore: () => void) => boolean | void;
  pointSnapshot?: { graphics: Cesium.PointGraphics; values: Cesium.PointGraphics; position: Cesium.PositionProperty | undefined; show: boolean;
    constants: { property: Cesium.ConstantProperty | Cesium.ConstantPositionProperty; value: any; referenceFrame?: Cesium.ReferenceFrame }[];
    restoreState?: (restore: () => void) => void };
}

/** Viewer-wide coordinator; legacy plane sessions keep their own rendering rules. */
class TenSlotOrdering {
  private readonly records = new Map<Cesium.Entity, RecordEntry>();
  private renderer?: TenSlotRenderer;
  private readonly mask = new SourceInstanceMask();
  private readonly owners = new Set<symbol>();
  private readonly removers: (() => void)[];
  private readonly pause: ReturnType<typeof getOrderingPause>;
  private readonly imageUpdates: OrderedImageUpdates;
  private readonly listeners = new Set<(status: OverlayOrderingStatus) => void>();
  private sequence = 0;
  private revision = 0;
  private busy = false;
  private destroyed = false;
  private mode: "native" | "strict-2d" = "strict-2d";
  private groups: readonly string[] | null = null;
  private camera = "";
  private publishedCamera = "";
  private presented = false;
  private lastTime?: Cesium.JulianDate;
  private lastStatus = "";
  private runtimeFailure?: string;
  private committing = false;
  private ready?: { revision: number; prepared: Map<RecordEntry, LayerRaster[]>; replacements: Map<Cesium.Entity, HTMLCanvasElement>;
    points: Map<RecordEntry, NonNullable<RecordEntry["pointSnapshot"]>>;
    svgs: Map<RecordEntry, NonNullable<RecordEntry["svgSnapshot"]>>;
    labels: Map<RecordEntry, () => boolean | void>; lines: Map<RecordEntry, () => boolean | void>;
    composites: Map<RecordEntry, () => boolean | void>;
    captureFailures: Map<RecordEntry, string> };

  constructor(readonly viewer: Cesium.Viewer) {
    this.pause = getOrderingPause(viewer);
    this.imageUpdates = new OrderedImageUpdates(() => {
      this.imageUpdates.ready(this.viewer.clock.currentTime).forEach((_, entity) => {
        const record = this.records.get(entity);
        if (record) this.invalidate(record);
      });
    });
    this.removers = [
      this.pause.listen(paused => {
        if (paused) {
          this.revision++;
          this.mask.restore();
          this.hide();
        }
        this.notify();
        this.request();
      }),
      viewer.scene.preRender.addEventListener(() => this.beforeFrame()),
      viewer.scene.postRender.addEventListener(() => { this.mask.restore(); this.afterFrame(); }),
      watchOrderingSceneMode(viewer.scene, morphing => {
        if (morphing) {
          this.revision++;
          this.mask.restore();
          this.hide();
        }
        this.notify();
        this.request();
      }),
    ];
  }

  join(owner: symbol): void { this.owners.add(owner); }
  private request(): void { if (!this.destroyed && !this.viewer.isDestroyed()) this.viewer.scene.requestRender(); }
  private hide(): void { this.presented = false; this.renderer?.hide(); }
  private invalidate(record?: RecordEntry): void {
    const reset = (entry: RecordEntry) => {
      entry.version++;
      entry.failure = undefined;
      entry.refreshAfterRollback = false;
    };
    if (record) reset(record);
    else this.records.forEach(reset);
    this.runtimeFailure = undefined;
    this.revision++;
    this.request();
  }

  attach(owner: symbol, overlay: BaseOverlay, configuration: OrderedEntityOptions, captureRollback?: RecordEntry["captureRollback"]): () => void {
    const root = overlay.getEntity();
    if (this.records.has(root)) throw new Error("覆盖物已登记");
    validateLayerOrder(configuration);
    const record: RecordEntry = {
      owner, overlay,
      requested: {
        entity: root, root, layerOrder: configuration.layerOrder!,
        pickPriority: configuration.pickPriority ?? 0, orderIndex: configuration.orderIndex ?? this.sequence++,
        interaction: configuration.interaction && { ...configuration.interaction },
      },
      version: 1, captured: 0, rasters: [], removers: [], captureRollback,
    };
    const bind = () => {
      record.removers.splice(0).forEach(remove => remove());
      overlay.getMembers().forEach(entity => {
        record.removers.push(entity.definitionChanged.addEventListener(() => { if (!this.committing) this.invalidate(record); }));
      });
      if (!this.committing) this.invalidate(record);
    };
    this.records.set(root, record);
    bind();
    const unsubscribe = overlay.onMembersChanged(bind);
    const removeCollectionListener = this.viewer.entities.collectionChanged.addEventListener((_collection, _added, removed) => {
      const affected = removed.includes(root) || ((root as OverlayEntity)._overlayType === "ring"
        && removed.some(entity => overlay.getMembers().includes(entity)));
      if (!affected || this.records.get(root) !== record) return;
      this.imageUpdates.cancel(root, "detached");
      this.invalidate(record);
      this.discardRecordRasters(record);
    });
    return () => {
      if (this.records.get(root) !== record) return;
      this.mask.restore();
      unsubscribe(); removeCollectionListener(); record.removers.forEach(remove => remove());
      this.imageUpdates.cancel(root, "detached");
      this.records.delete(root);
      if (record.failure === "prepare-failed" && this.runtimeFailure?.startsWith("prepare-failed:")
        && ![...this.records.values()].some(entry => entry.failure === "prepare-failed")) {
        this.runtimeFailure = undefined;
      }
      this.revision++;
      this.discardRecordRasters(record);
      this.request();
    };
  }

  private discardRecordRasters(record: RecordEntry): void {
    this.disposeRasters(record.rasters);
    record.rasters = [];
    record.active = undefined;
    if (this.ready) {
      this.ready.prepared.forEach(rasters => this.disposeRasters(rasters));
      this.ready = undefined;
    }
    if (![...this.records.values()].some(({ requested }) => this.viewer.entities.contains(requested.root))) {
      this.releaseRenderer();
    } else {
      try {
        this.renderer?.publish(this.rasters());
      } catch (error) {
        this.hide();
        this.runtimeFailure = `draw-failed:${String(error)}`;
      }
    }
  }

  /** Geometry applied by the native edit kernel is already committed to the source. */
  commitNativeEdit(root: Cesium.Entity): void {
    const record = this.records.get(root);
    if (!record) return;
    const committedOrder = record.active;
    record.nativeEditPending = true;
    record.pointSnapshot = undefined;
    record.restorePolyline = undefined;
    record.restoreComposite = undefined;
    this.invalidate(record);
    this.discardRecordRasters(record);
    record.active = committedOrder;
  }

  private releaseRenderer(): void {
    this.hide();
    this.renderer?.destroy();
    this.renderer = undefined;
    this.publishedCamera = "";
  }

  entries(owner: symbol): OrderedOverlay[] {
    return [...this.records.values()].filter(record => record.owner === owner)
      .flatMap(record => record.overlay.getMembers().map(entity => ({ ...record.requested, entity })));
  }

  hasRoot(entity: Cesium.Entity): boolean { return this.records.has(entity); }
  hasRegistrations(): boolean { return this.records.size > 0; }

  setOrder(owner: symbol, entity: Cesium.Entity, order: Partial<OverlayOrder>): boolean {
    const record = [...this.records.values()].find(record => record.owner === owner
      && (record.requested.root === entity || record.overlay.getMembers().includes(entity)));
    if (!record) return false;
    const next = { ...record.requested };
    for (const key of ["layerOrder", "pickPriority", "orderIndex"] as const) {
      if (order[key] !== undefined) next[key] = order[key]!;
    }
    validateLayerOrder(next);
    record.requested = next;
    record.failure = undefined;
    this.runtimeFailure = undefined;
    // No re-capture for interaction/order metadata. Geometry snapshots stay valid.
    this.revision++; this.request();
    return true;
  }

  private issues(record: RecordEntry): string[] {
    const root = record.overlay.getEntity() as OverlayEntity;
    if ((root._overlayType === "icon" || root._overlayType === "svg" || root._overlayType === "rectangle"
      || root._overlayType === "marker" || root._overlayType === "label" || root._overlayType === "polyline" || root._overlayType === "polygon" || root._overlayType === "circle" || root._overlayType === "ring")
      && !this.viewer.entities.contains(root)) return ["source-removed"];
    if (root._overlayType === "circle" && (root.ellipse || root.polygon)) {
      const reasons = [...(record.overlay as Circle).getOrderingLimitations()];
      const thick = !!root.polygon;
      for (const member of record.overlay.getMembers()) {
        const key = member === root && thick ? "polygon" : "ellipse";
        if (member !== root && (member !== root._innerEntity || !thick)) reasons.push("extra-members");
        if (!this.viewer.entities.contains(member)) reasons.push("member-removed");
        if (!member[key] || entityGraphics.some(name => name !== key && member[name])) reasons.push("extra-graphics");
        const material = member[key]?.material;
        if (material && !(material instanceof Cesium.ColorMaterialProperty || material instanceof Cesium.GridMaterialProperty
          || material instanceof Cesium.StripeMaterialProperty || material instanceof Cesium.CheckerboardMaterialProperty)) {
          reasons.push("unsupported-material:circle.material");
        }
      }
      if (thick && !record.overlay.getMembers().includes(root._innerEntity!)) reasons.push("extra-members");
      return reasons;
    }
    if (root._overlayType === "polygon" && root.polygon) {
      const reasons: string[] = [];
      if (entityGraphics.some(key => key !== "polygon" && root[key])) reasons.push("extra-graphics");
      for (const member of record.overlay.getMembers()) {
        if (member === root) continue;
        if (member !== root._borderEntity || !member.polyline) reasons.push("extra-members");
        else {
          if (!this.viewer.entities.contains(member)) reasons.push("member-removed");
          if (entityGraphics.some(key => key !== "polyline" && member[key])) reasons.push("extra-graphics");
          if (member.polyline.material && !(member.polyline.material instanceof Cesium.ColorMaterialProperty)) reasons.push("unsupported-material:polygon.border");
        }
      }
      const material = root.polygon.material;
      if (material && !(material instanceof Cesium.ColorMaterialProperty || material instanceof Cesium.GridMaterialProperty
        || material instanceof Cesium.StripeMaterialProperty || material instanceof Cesium.CheckerboardMaterialProperty)) {
        reasons.push("unsupported-material:polygon.material");
      }
      return reasons;
    }
    if (root._overlayType === "ring") {
      const reasons: string[] = [];
      for (const member of record.overlay.getMembers()) {
        if (!this.viewer.entities.contains(member)) reasons.push("member-removed");
        if (!member.polyline || entityGraphics.some(key => key !== "polyline" && member[key])) reasons.push("extra-graphics");
        for (const key of ["material", "depthFailMaterial"] as const) {
          const material = member.polyline?.[key];
          if (material && !(material instanceof Cesium.PolylineGlowMaterialProperty
            || material instanceof Cesium.ColorMaterialProperty || material instanceof Cesium.StripeMaterialProperty
            || material instanceof Cesium.PolylineDashMaterialProperty)) reasons.push(`unsupported-material:ring.${key}`);
        }
      }
      return [...new Set(reasons)];
    }
    if (root._overlayType === "polyline" && root.polyline) {
      if (record.overlay.getMembers().length !== 1) return ["extra-members"];
      const reasons = entityGraphics.some(key => key !== "polyline" && root[key]) ? ["extra-graphics"] : [];
      for (const key of ["material", "depthFailMaterial"] as const) {
        const material = root.polyline[key];
        // Image/custom materials need their own resource-ready and rollback adapter.
        if (material && !(material instanceof Cesium.ColorMaterialProperty
          || material instanceof Cesium.PolylineArrowMaterialProperty || material instanceof Cesium.PolylineDashMaterialProperty
          || material instanceof Cesium.PolylineGlowMaterialProperty || material instanceof Cesium.PolylineOutlineMaterialProperty)) {
          reasons.push(`unsupported-material:polyline.${key}`);
        }
      }
      return reasons;
    }
    if (root._overlayType === "label" && root.label) {
      if (record.overlay.getMembers().length !== 1) return ["extra-members"];
      return entityGraphics.some(key => key !== "label" && root[key]) ? ["extra-graphics"] : [];
    }
    if (root._overlayType === "marker" && root.point) {
      return entityGraphics.some(key => key !== "point" && root[key]) ? ["extra-graphics"] : [];
    }
    if ((root._overlayType === "icon" || root._overlayType === "svg") && root.billboard) {
      const reasons: string[] = [];
      // Extra graphics injected on the public Entity are never silently hidden.
      if (entityGraphics.some(key => key !== "billboard" && root[key])) reasons.push("extra-graphics");
      for (const property of ["imageSubRegion", "alignedAxis", "distanceDisplayCondition", "scaleByDistance",
        "translucencyByDistance", "pixelOffsetScaleByDistance", "sizeInMeters", "splitDirection"] as const) {
        if (root.billboard[property] !== undefined) reasons.push(`unsupported-property:billboard.${property}`);
      }
      return reasons;
    }
    if (root._overlayType === "rectangle" && (root.rectangle || root.polygon)) {
      const reasons = [...(record.overlay as Rectangle).getOrderingLimitations()];
      const thick = !!root.polygon;
      const members = record.overlay.getMembers();
      if (members.length !== (thick ? 2 : 1)) reasons.push("extra-members");
      for (const member of members) {
        const key = member === root && thick ? "polygon" : "rectangle";
        if (!this.viewer.entities.contains(member)) reasons.push("member-removed");
        const graphics = member[key];
        if (!graphics || entityGraphics.some(name => name !== key && member[name])) {
          reasons.push("extra-graphics");
          continue;
        }
        for (const property of ["distanceDisplayCondition", "classificationType", "shadows"] as const) {
          if (graphics[property] !== undefined) reasons.push(`unsupported-property:rectangle.${property}`);
        }
        if (member !== root && member.rectangle?.rotation !== undefined) {
          reasons.push("unsupported-property:rectangle.rotation");
        }
        if (!supportsAreaMaterial(graphics.material) && !reasons.includes("unsupported-material:rectangle.material")) {
          reasons.push("unsupported-material:rectangle.material");
        }
      }
      return reasons;
    }
    return ["type-not-integrated"];
  }

  private canRender(): boolean {
    return this.mode === "strict-2d" && !this.pause.paused
      && isOrderingScene2D(this.viewer.scene)
      && !this.viewer.dataSourceDisplay?.defaultDataSource.clustering.enabled
      && (!this.viewer.terrainProvider || this.viewer.terrainProvider instanceof Cesium.EllipsoidTerrainProvider);
  }

  status(): OverlayOrderingStatus {
    const sameOrder = (record: RecordEntry) => record.active
      && record.active.layerOrder === record.requested.layerOrder
      && record.active.pickPriority === record.requested.pickPriority
      && record.active.orderIndex === record.requested.orderIndex;
    const objects = [...this.records.values()].map(record => {
      const reasons = this.issues(record);
      const hasIssue = reasons.length > 0;
      const empty = record.rasters.some(raster => raster.reason === "empty-label");
      if (record.failure) reasons.push(record.failure);
      if (record.version === record.captured && empty) reasons.push("empty-label");
      const active = record.active;
      const effective = active && !empty && !hasIssue && this.canRender() && this.presented
        ? { layerOrder: active.layerOrder, pickPriority: active.pickPriority, orderIndex: active.orderIndex }
        : undefined;
      const time = this.viewer.clock.currentTime;
      const backend = record.overlay instanceof Polygon && record.requested.root.polygon
        ? selectPolygonBackend(record.overlay, time)
        : record.overlay instanceof Circle && (record.requested.root.polygon || record.requested.root.ellipse)
          ? selectCircleBackend(record.overlay, time) : undefined;
      if (backend && !hasIssue) {
        backend.effective = effective ? record.rasters[0]?.backend : "entity";
        if (backend.selected === "primitive" && !this.canRender()) backend.reasons = [...backend.reasons, "native-scene"];
      }
      return {
        id: record.requested.root.id,
        phase: reasons.length || !this.canRender() ? "fallback"
          : this.presented && !record.imageRequest && sameOrder(record) && record.captured === record.version ? "active" : "preparing",
        configured: { layerOrder: record.requested.layerOrder, pickPriority: record.requested.pickPriority, orderIndex: record.requested.orderIndex },
        effective,
        reasons,
        ...(backend && { backend }),
      };
    });
    const environmentReasons = [
      ...(this.viewer.terrainProvider && !(this.viewer.terrainProvider instanceof Cesium.EllipsoidTerrainProvider) ? ["terrain-not-supported"] : []),
      ...(this.viewer.dataSourceDisplay?.defaultDataSource.clustering.enabled ? ["source-clustering-unsupported"] : []),
    ];
    const unsupported = objects.some(object => object.reasons.length) || !!this.runtimeFailure || !!environmentReasons.length;
    const configured = !objects.length && !this.pause.paused && this.mode === "strict-2d";
    const active = this.canRender() && this.presented && !unsupported && this.publishedCamera === this.camera
      && objects.every(object => object.phase === "active");
    const reason = this.pause.paused ? "suspended"
      : this.mode === "native" ? "requested"
        : !isOrderingScene2D(this.viewer.scene) ? "scene-mode"
          : unsupported ? "unsupported" : active ? "active" : "preparing";
    return {
      requested: this.mode, effective: active ? "strict-2d" : "native", reason,
      issues: objects.flatMap(object => object.reasons.map(reason => `${object.id}:${reason}`))
        .concat(this.runtimeFailure ? [this.runtimeFailure] : [], environmentReasons),
      phase: configured ? "configured" : active ? "active" : this.canRender() && !unsupported ? "preparing" : "fallback",
      guarantees: { crossLayer: active, sharedSlots: active, hitCompleteness: active ? "complete" : "native-limited" },
      objects, resources: { auxiliaryViewers: this.renderer ? 1 : 0, captures: this.renderer?.captures ?? 0 },
    };
  }

  private notify(): void {
    const status = this.status(), key = JSON.stringify(status);
    if (key === this.lastStatus) return;
    this.lastStatus = key;
    this.listeners.forEach(listener => {
      try { listener(status); }
      catch (error) { console.warn("[OverlayOrdering] status listener failed:", error); }
    });
  }

  private rasters(): LayerRaster[] {
    const time = this.viewer.clock.currentTime;
    return [...this.records.values()].filter(record => !this.issues(record).length
      && record.requested.root.isShowing && record.requested.root.isAvailable(time))
      .flatMap(record => record.rasters);
  }
  private disposeRasters(rasters: readonly LayerRaster[]): void {
    rasters.forEach(({ image }) => { image.width = image.height = 0; });
  }
  private rollback(record: RecordEntry, reason: string): void {
    const alreadyRefreshing = record.refreshAfterRollback;
    record.refreshAfterRollback = false;
    record.failure = reason;
    this.revision++;
    const restoreGraphics: (() => boolean | void) | undefined = record.svgSnapshot?.restore ?? record.restoreLabel ?? record.restorePolyline ?? record.restoreComposite;
    if (restoreGraphics) {
      this.committing = true;
      try {
        if (restoreGraphics() && !alreadyRefreshing) record.refreshAfterRollback = true;
      }
      finally { this.committing = false; }
    }
    if (record.active) {
      record.requested = { ...record.active };
      (record.requested.root as OverlayEntity)._pickPriority = record.active.pickPriority;
    }
    // Marker style/position changes use the original public object. Restore its
    // committed properties as well as its pixels if preparing/publishing fails.
    const snapshot = record.pointSnapshot;
    if (snapshot) {
      this.committing = true;
      try {
        const restore = () => {
          const root = record.requested.root;
          snapshot.constants.forEach(({ property, value, referenceFrame }) => {
            if (property instanceof Cesium.ConstantPositionProperty) property.setValue(value, referenceFrame);
            else property.setValue(value);
          });
          root.point = snapshot.graphics;
          pointProperties.forEach(key => { snapshot.graphics[key] = snapshot.values[key]; });
          root.position = snapshot.position;
          root.show = snapshot.show;
        };
        if (snapshot.restoreState) snapshot.restoreState(restore);
        else restore();
      } finally { this.committing = false; }
    }
  }

  private beforeFrame(): void {
    this.mask.restore();
    if (!this.canRender()) { this.hide(); this.notify(); return; }
    this.records.forEach(record => {
      if (!(record.restorePolyline || record.restoreComposite) || record.version === record.captured || record.failure) return;
      const rectangle = (record.requested.root as OverlayEntity)._overlayType === "rectangle";
      const unsupported = this.issues(record).find(reason => reason.startsWith("unsupported-material:")
        || reason === "unsupported-property:circle.segments"
        || rectangle && (reason === "unsupported-property:rectangle.renderMode" || reason === "unsupported-property:rectangle.heightReference"));
      if (unsupported) this.rollback(record, unsupported);
    });
    const camera = JSON.stringify([
      this.viewer.camera.position, this.viewer.camera.direction, this.viewer.camera.up, this.viewer.camera.right,
      // Picking and rendering populate mutable caches on the Cesium frustum.
      // Only the projection itself determines whether our screen rasters moved.
      this.viewer.camera.frustum.projectionMatrix, this.viewer.canvas.width, this.viewer.canvas.height,
    ]);
    if (camera !== this.camera) { this.camera = camera; this.invalidate(); }
    if (this.ready) {
      const ready = this.ready;
      this.ready = undefined;
      const current = this.imageUpdates.ready(this.viewer.clock.currentTime);
      const imagesValid = [...ready.replacements].every(([entity, image]) => current.get(entity) === image);
      if (ready.revision === this.revision && imagesValid) {
        try {
          const candidate = [...this.records.values()].filter(record => !this.issues(record).length
            && record.requested.root.isShowing && record.requested.root.isAvailable(this.viewer.clock.currentTime))
            .flatMap(record => ready.prepared.get(record) ?? record.rasters);
          this.renderer!.publish(candidate);
          this.publishedCamera = this.camera;
          ready.prepared.forEach((rasters, record) => {
            this.disposeRasters(record.rasters); record.rasters = rasters;
            record.captured = record.version; record.active = { ...record.requested };
            record.refreshAfterRollback = false;
            record.nativeEditPending = false;
            if (ready.points.has(record)) record.pointSnapshot = ready.points.get(record);
            if (ready.svgs.has(record)) record.svgSnapshot = ready.svgs.get(record);
            if (ready.labels.has(record)) record.restoreLabel = ready.labels.get(record);
            if (ready.lines.has(record)) record.restorePolyline = ready.lines.get(record);
            if (ready.composites.has(record)) record.restoreComposite = ready.composites.get(record);
          });
          this.committing = true;
          try {
            ready.prepared.forEach((_rasters, record) => {
              const root = record.requested.root;
              if (ready.replacements.has(root)) this.imageUpdates.commit(root);
            });
          }
          finally { this.committing = false; }
          ready.svgs.forEach(snapshot => snapshot.commitImage());
          ready.captureFailures.forEach((reason, record) => {
            this.rollback(record, reason);
            this.imageUpdates.cancel(record.requested.root, "draw");
          });
          if (ready.captureFailures.size && this.records.size === ready.captureFailures.size
            && [...this.records.values()].every(record => !record.rasters.length)) this.releaseRenderer();
        } catch (error) {
          ready.prepared.forEach((rasters, record) => {
            this.disposeRasters(rasters); this.rollback(record, "draw-failed");
          });
          ready.replacements.forEach((_, entity) => this.imageUpdates.cancel(entity, "draw"));
          ready.captureFailures.forEach((reason, record) => this.rollback(record, reason));
          this.runtimeFailure = `draw-failed:${String(error)}`;
        }
      } else ready.prepared.forEach(rasters => this.disposeRasters(rasters));
    }
    if (this.publishedCamera !== this.camera || [...this.records.values()].some(record => record.nativeEditPending)) {
      this.hide();
      this.notify();
      return;
    }
    // Metadata/order changes reuse snapshots, but publish before committing pick
    // metadata so Canvas failure retains the complete previous order.
    const metadata = [...this.records.values()].filter(record => record.active && record.captured === record.version
      && (record.active.layerOrder !== record.requested.layerOrder || record.active.pickPriority !== record.requested.pickPriority
        || record.active.orderIndex !== record.requested.orderIndex));
    try {
      const candidate = this.rasters().map(raster => {
        const record = this.records.get(raster.entry.root);
        return record && metadata.includes(record) ? { ...raster, entry: { ...record.requested } } : raster;
      });
      this.renderer?.publish(candidate);
      this.renderer?.show();
      this.presented = !!this.renderer;
      metadata.forEach(record => {
        record.active = { ...record.requested };
        record.rasters.forEach(raster => { raster.entry = { ...record.active! }; });
      });
    } catch (error) {
      // A pending Point mutation may still be using its old raster here.
      // It belongs to the failed transaction even before re-capture completes.
      const affected = new Set([...metadata, ...[...this.records.values()].filter(record =>
        (record.pointSnapshot || record.svgSnapshot || record.restoreLabel || record.restorePolyline || record.restoreComposite) && record.version !== record.captured)]);
      affected.forEach(record => this.rollback(record, "draw-failed"));
      this.runtimeFailure = `draw-failed:${String(error)}`;
    }
    const sources = new Set([...this.records.values()].filter(record => this.presented && !this.issues(record).length && record.active && record.rasters.length)
      .flatMap(record => [...record.overlay.getMembers()]));
    this.mask.apply(this.viewer.scene, sources);
    this.notify();
  }

  private afterFrame(): void {
    if (this.destroyed || !this.canRender()) return;
    const time = this.viewer.clock.currentTime;
    if (!this.busy && !this.ready && (!this.lastTime || !Cesium.JulianDate.equals(time, this.lastTime))) {
      // Dynamic properties are evaluated at one frozen logical time per capture.
      this.records.forEach(record => {
        const entity = record.requested.entity;
        const dynamicGraphics = (graphics: Cesium.BillboardGraphics | Cesium.RectangleGraphics | Cesium.PointGraphics | Cesium.LabelGraphics | Cesium.PolylineGraphics | Cesium.PolygonGraphics | Cesium.EllipseGraphics | undefined, keys: readonly string[]) =>
          !!graphics && keys.some(key => (graphics as unknown as Record<string, Cesium.Property | undefined>)[key]?.isConstant === false);
        if (entity.availability || entity.position?.isConstant === false
          || entity.orientation?.isConstant === false || dynamicGraphics(entity.billboard, iconProperties)
          || dynamicGraphics(entity.point, pointProperties)
          || dynamicGraphics(entity.label, labelProperties)
          || dynamicGraphics(entity.polyline, polylineProperties)
          || dynamicGraphics(entity.polygon, polygonProperties)
          || dynamicGraphics(entity.ellipse, ellipseProperties)
          || record.overlay.getMembers().some(member => member.position?.isConstant === false || dynamicGraphics(member.ellipse, ellipseProperties))
          || (((entity as OverlayEntity)._overlayType === "ring" || (entity as OverlayEntity)._overlayType === "circle")
            && record.overlay.getMembers().some(member => member.availability || dynamicGraphics(member.polyline, polylineProperties)))
          || (entity.polygon && record.overlay.getMembers().some(member => dynamicGraphics(member.polyline, polylineProperties)))
          || dynamicGraphics(entity.rectangle, rectangleProperties)) this.invalidate(record);
      });
      this.lastTime = Cesium.JulianDate.clone(time);
    }
    this.notify();
    if (!this.busy && !this.ready) void this.prepare();
  }

  private async prepare(): Promise<void> {
    const pending = [...this.records.values()].filter(record => !this.issues(record).length && (!record.failure || record.refreshAfterRollback)
      && record.version !== record.captured);
    if (!pending.length) return;
    this.busy = true;
    const revision = this.revision, time = Cesium.JulianDate.clone(this.viewer.clock.currentTime);
    const cancelled = () => this.destroyed || this.revision !== revision || !this.canRender();
    const prepared = new Map<RecordEntry, LayerRaster[]>();
    const points = new Map<RecordEntry, NonNullable<RecordEntry["pointSnapshot"]>>();
    const svgs = new Map<RecordEntry, NonNullable<RecordEntry["svgSnapshot"]>>();
    const labels = new Map<RecordEntry, () => boolean | void>();
    const lines = new Map<RecordEntry, () => boolean | void>();
    const composites = new Map<RecordEntry, () => boolean | void>();
    const captureFailures = new Map<RecordEntry, string>();
    try {
      this.renderer ??= new TenSlotRenderer(this.viewer);
      const replacements = this.imageUpdates.ready(time);
      for (const record of pending) {
        if (cancelled()) throw new Error("分层准备已失效");
        const root = record.requested.root;
        const type = (root as OverlayEntity)._overlayType;
        const overlay = record.overlay;
        if ((overlay instanceof Polygon && root.polygon) || (overlay instanceof Circle && (root.ellipse || root.polygon))) {
          try {
            const members = record.overlay.getMembers();
            const restore = snapshotCompositeGeometryMembers(members, time);
            const restoreState = record.captureRollback?.();
            const backend = overlay instanceof Circle ? selectCircleBackend(overlay, time) : selectPolygonBackend(overlay, time);
            prepared.set(record, await this.renderer.capture(record.requested, time, cancelled, undefined, members, backend.selected));
            composites.set(record, () => { if (restoreState) return restoreState(restore); restore(); });
          } catch (error) {
            if (cancelled()) throw error;
            captureFailures.set(record, "prepare-failed");
          }
          continue;
        }
        if (type === "rectangle" || type === "ring") {
          const restore = snapshotCompositeGeometryMembers(record.overlay.getMembers(), time);
          const restoreState = record.captureRollback?.();
          composites.set(record, () => { if (restoreState) return restoreState(restore); restore(); });
        }
        if ((root as OverlayEntity)._overlayType === "polyline" && root.polyline) {
          lines.set(record, this.snapshotPolyline(record, root.polyline, time));
        }
        if ((root as OverlayEntity)._overlayType === "label" && root.label) {
          try {
            const restore = this.snapshotLabel(record, root.label, time);
            prepared.set(record, await this.renderer.capture(record.requested, time, cancelled));
            labels.set(record, restore);
          } catch (error) {
            if (cancelled()) throw error;
            captureFailures.set(record, error instanceof Error && error.message.startsWith("label-font-")
              ? "prepare-failed:" + error.message : "prepare-failed");
          }
          continue;
        }
        if ((root as OverlayEntity)._overlayType === "svg" && root.billboard) {
          const graphics = root.billboard, values = graphics.clone(), position = root.position, show = root.show;
          const replacement = replacements.get(root);
          if (replacement) values.image = new Cesium.ConstantProperty(replacement);
          const constants = [...iconProperties.map(key => graphics[key]), position]
            .filter((property): property is Cesium.ConstantProperty | Cesium.ConstantPositionProperty =>
              property instanceof Cesium.ConstantProperty || property instanceof Cesium.ConstantPositionProperty)
            .map(property => property instanceof Cesium.ConstantPositionProperty
              ? { property, value: property.getValueInReferenceFrame(time, property.referenceFrame), frame: property.referenceFrame }
              : { property, value: property.getValue(time), frame: undefined });
          const restoreState = record.captureRollback?.();
          svgs.set(record, { commitImage: () => {
            values.image = graphics.image;
            if (graphics.image instanceof Cesium.ConstantProperty) {
              constants.push({ property: graphics.image, value: graphics.image.getValue(time), frame: undefined });
            }
          }, restore: () => {
            const restore = () => {
              constants.forEach(({ property, value, frame }) => {
                if (property instanceof Cesium.ConstantPositionProperty) property.setValue(value, frame);
                else property.setValue(value);
              });
              root.billboard = graphics;
              iconProperties.forEach(key => { graphics[key] = values[key]; });
              root.position = position; root.show = show;
            };
            if (restoreState) restoreState(restore); else restore();
          } });
        }
        if ((root as OverlayEntity)._overlayType === "marker" && root.point) {
          const constants = [...pointProperties.map(key => root.point![key]), root.position]
            .filter((property): property is Cesium.ConstantProperty | Cesium.ConstantPositionProperty =>
              property instanceof Cesium.ConstantProperty || property instanceof Cesium.ConstantPositionProperty)
            .map(property => property instanceof Cesium.ConstantPositionProperty
              ? { property, value: property.getValueInReferenceFrame(time, property.referenceFrame), referenceFrame: property.referenceFrame }
              : { property, value: property.getValue(time) });
          points.set(record, { graphics: root.point, values: root.point.clone(), position: root.position, show: root.show, constants,
            restoreState: record.captureRollback?.() });
        }
        try {
          prepared.set(record, await this.renderer.capture(record.requested, time, cancelled, replacements.get(root), record.overlay.getMembers()));
        } catch (error) {
          if (cancelled() || (type !== "icon" && type !== "rectangle")) throw error;
          captureFailures.set(record, "prepare-failed");
        }
      }
      if (cancelled()) throw new Error("分层准备已失效");
      this.ready = { revision, prepared, replacements, points, svgs, labels, lines, composites, captureFailures };
    } catch (error) {
      prepared.forEach(rasters => this.disposeRasters(rasters));
      if (!cancelled()) {
        pending.forEach(record => this.rollback(record, "prepare-failed"));
        this.runtimeFailure = `prepare-failed:${String(error)}`;
        pending.forEach(record => this.imageUpdates.cancel(record.requested.root, "draw"));
        this.notify();
      }
    } finally {
      this.busy = false;
      this.request();
    }
  }

  private snapshotPolyline(record: RecordEntry, graphics: Cesium.PolylineGraphics, time: Cesium.JulianDate): () => boolean | void {
    const root = record.requested.root, values = graphics.clone(), show = root.show;
    const constants: (() => void)[] = [];
    const remember = (property: unknown) => {
      if (!(property instanceof Cesium.ConstantProperty)) return;
      const value = property.getValue(time);
      // ConstantProperty arrays retain their Cartesian members; freeze those too.
      const frozen = Array.isArray(value) ? value.map(item => item?.clone?.() ?? item) : value;
      constants.push(() => property.setValue(frozen));
    };
    polylineProperties.forEach(key => remember(graphics[key]));
    for (const material of [graphics.material, graphics.depthFailMaterial]) {
      if (!material) continue;
      const references: Record<string, unknown> = {};
      for (const key of ["color", "gapColor", "dashLength", "dashPattern", "glowPower", "taperPower", "outlineColor", "outlineWidth", "image", "repeat", "transparent"]) {
        const properties = material as unknown as Record<string, unknown>;
        if (!(key in material)) continue;
        references[key] = properties[key];
        remember(properties[key]);
      }
      constants.push(() => Object.assign(material, references));
    }
    const restoreState = record.captureRollback?.();
    return () => {
      const restore = () => {
        constants.forEach(restoreValue => restoreValue());
        root.polyline = graphics;
        polylineProperties.forEach(key => { Object.assign(graphics, { [key]: values[key] }); });
        root.show = show;
      };
      if (restoreState) return restoreState(restore);
      restore();
    };
  }

  private snapshotLabel(record: RecordEntry, graphics: Cesium.LabelGraphics, time: Cesium.JulianDate): () => boolean | void {
    const root = record.requested.root;
    const values = graphics.clone(), position = root.position, show = root.show;
    const constants = labelProperties.flatMap(key => {
      const property = graphics[key];
      if (!(property instanceof Cesium.ConstantProperty)) return [];
      const value = property.getValue(time);
      return [() => property.setValue(value)];
    });
    if (position instanceof Cesium.ConstantPositionProperty) {
      const frame = position.referenceFrame;
      const value = position.getValueInReferenceFrame(time, frame);
      constants.push(() => position.setValue(value, frame));
    }
    const restoreState = record.captureRollback?.();
    return () => {
      const restore = () => {
        constants.forEach(restoreValue => restoreValue());
        root.label = graphics;
        labelProperties.forEach(key => { graphics[key] = values[key]; });
        root.position = position;
        root.show = show;
      };
      if (restoreState) return restoreState(restore);
      else restore();
    };
  }

  pick(position: Cesium.Cartesian2, reason: "click" | "hover" = "click"): OrderedOverlay[] {
    if (this.pause.paused) return [];
    const time = this.viewer.clock.currentTime, roots = new Set<Cesium.Entity>();
    if (this.canRender() && this.presented && this.publishedCamera === this.camera) {
      const sx = this.viewer.canvas.width / this.viewer.canvas.clientWidth;
      const sy = this.viewer.canvas.height / this.viewer.canvas.clientHeight;
      this.rasters().forEach(raster => {
        const x = Math.floor(position.x * sx) - raster.x, y = Math.floor(position.y * sy) - raster.y;
        if (x >= 0 && y >= 0 && x < raster.image.width && y < raster.image.height
          && raster.alpha[(y * raster.image.width + x) * 4 + 3] > 0) roots.add(raster.entry.root);
      });
    }
    // Native fallback is explicit; no complete-hit guarantee is inferred from drillPick.
    let native: { id?: Cesium.Entity }[] = [];
    try { native = this.viewer.scene.drillPick(position); } catch { /* engine fallback */ }
    this.records.forEach(record => {
      if ((!this.canRender() || !this.presented || this.issues(record).length || this.publishedCamera !== this.camera || !record.active || !record.rasters.length)
        && native.some(pick => record.overlay.getMembers().includes(pick.id!))) roots.add(record.requested.root);
    });
    return [...this.records.values()].filter(record => {
      const root = record.requested.root as OverlayEntity;
      const interaction = record.requested.interaction;
      return roots.has(root) && root.isShowing && root.isAvailable(time)
        && this.viewer.entities.contains(root)
        && interaction?.enabled !== false
        && (this.groups === null || !!interaction && this.groups.includes(interaction.group))
        && (reason === "hover" ? !!root._hoverHighlight : root._selectable ?? !!root._selectableInferred);
    }).map(record => ({ ...(this.canRender() && this.presented ? record.active ?? record.requested : record.requested) }))
      .sort(compareOverlayOrder);
  }

  session(owner: symbol) {
    this.join(owner);
    const self = this, cleanups = new Set<() => void>();
    let disposed = false;
    const assertAlive = () => { if (disposed) throw new Error("分层会话已销毁"); };
    return {
      get entries() { return self.entries(owner); },
      getStatus: () => self.status(),
      attachOverlay(overlay: BaseOverlay, options: OrderedEntityOptions, captureRollback?: RecordEntry["captureRollback"]) {
        assertAlive();
        const detach = self.attach(owner, overlay, options, captureRollback); cleanups.add(detach);
        return () => { cleanups.delete(detach); detach(); };
      },
      setOverlayOrder: (entity: Cesium.Entity, order: Partial<OverlayOrder>) => self.setOrder(owner, entity, order),
      pickOverlays: (position: Cesium.Cartesian2) => ({
        candidates: self.pick(position), completeness: self.status().guarantees?.hitCompleteness ?? "native-limited", status: self.status(),
      }),
      pick: (position: Cesium.Cartesian2, reason: "click" | "hover") => self.pick(position, reason),
      invalidateImage(entity: Cesium.Entity) { const record = self.records.get(entity); if (record?.owner === owner) self.invalidate(record); },
      replaceImage(entity: Cesium.Entity, image: OrderedImageInput, options?: { signal?: AbortSignal }) {
        const record = self.records.get(entity);
        if (record?.owner !== owner) throw new Error("只能替换本会话实体图片");
        const token = Symbol(); record.imageRequest = token; record.failure = undefined;
        self.notify();
        return self.imageUpdates.request(entity, image, self.viewer.clock.currentTime, options?.signal).then(result => {
          if (record.imageRequest === token) { record.imageRequest = undefined; self.notify(); }
          return result;
        }, error => {
          if (record.imageRequest === token) {
            record.imageRequest = undefined;
            if (error.code === "prepare") record.failure = "prepare-failed";
            self.request(); self.notify();
          }
          throw error;
        });
      },
      setMode(mode: "native" | "strict-2d") {
        if (self.mode === mode) return;
        self.mode = mode;
        if (mode === "native") { self.mask.restore(); self.hide(); }
        self.invalidate();
      },
      setInteractionGroups(groups: readonly string[] | null) { self.groups = groups && [...groups]; self.request(); },
      onStatusChange(listener: (status: OverlayOrderingStatus) => void) {
        assertAlive();
        const remove = () => { self.listeners.delete(listener); };
        cleanups.add(remove);
        self.listeners.add(listener);
        try { listener(self.status()); }
        catch (error) { cleanups.delete(remove); remove(); throw error; }
        return () => { cleanups.delete(remove); remove(); };
      },
      suspend() {
        assertAlive();
        const release = self.pause.suspend();
        cleanups.add(release);
        return () => { cleanups.delete(release); release(); };
      },
      destroy() {
        if (disposed) return;
        disposed = true; cleanups.forEach(remove => remove()); cleanups.clear();
        self.owners.delete(owner);
        if (self.owners.size) return;
        self.destroyed = true; self.revision++; self.mask.restore();
        self.ready?.prepared.forEach(rasters => self.disposeRasters(rasters));
        self.ready = undefined;
        self.removers.forEach(remove => remove()); self.releaseRenderer(); self.listeners.clear();
        coordinators.delete(self.viewer);
      },
    };
  }
}

const coordinators = new WeakMap<Cesium.Viewer, TenSlotOrdering>();
export function findTenSlotOrdering(viewer: Cesium.Viewer) { return coordinators.get(viewer); }
export function createTenSlotOrdering(viewer: Cesium.Viewer) {
  let coordinator = coordinators.get(viewer);
  if (!coordinator) { coordinator = new TenSlotOrdering(viewer); coordinators.set(viewer, coordinator); }
  return coordinator.session(Symbol());
}
export type TenSlotOrderingSession = ReturnType<typeof createTenSlotOrdering>;
