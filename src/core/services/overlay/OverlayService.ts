import * as Cesium from 'cesium';
import type { Viewer, Entity } from 'cesium';
import { Marker, type MarkerOptions } from '../../entities/Marker';
import { Label, type LabelOptions } from '../../entities/Label';
import { Icon, type IconOptions } from '../../entities/Icon';
import { SVG, type SvgOptions } from '../../entities/SVG';
import { InfoWindow, type InfoWindowOptions } from '../../entities/InfoWindow';
import { Polyline, type PolylineOptions } from '../../entities/Polyline';
import { Polygon, type PolygonOptions } from '../../entities/Polygon';
import { Rectangle, type RectangleOptions } from '../../entities/Rectangle';
import { Circle, type CircleOptions } from '../../entities/Circle';
import { Ring, type RingOptions } from '../../entities/Ring';
import type { OverlayClickHighlightOptions, OverlayEntity } from '../../entities/BaseOverlay';
import { i18n } from '../../../i18n';
import { resolveOverlayPickCandidates } from './OverlayPickResolver';
import { createTenSlotOrdering, findTenSlotOrdering, type TenSlotOrderingSession } from './ordering/TenSlotOrdering';
import { validateLayerOrder } from './ordering/LayerOrder';
import { PickGovernor, type PickGovernorOptions } from '../../../utils/PickGovernor';
import { isClosedPolygonSelfIntersecting } from '../../../utils/selfIntersection';
import { DrawHintController } from '../draw/labels/drawHint';
import { resolveLabelStyle, resolveMeasurementTheme } from '../draw/measurementThemeResolver';
import type { ResolvedMeasurementLabelStyle } from '../draw/types/drawTypes';
import {
  createOverlayOrdering,
  suspendOverlayOrdering,
  type OrderedEntityOptions,
  type OrderedOverlayClick,
  type OrderedOverlayPick,
  type OverlayOrder,
  type OverlayOrderingOptions,
  type OverlayOrderingSession,
} from './ordering';
import { findLegacyOrdering } from './ordering/OverlayOrdering';
import { getOrderingPause } from './ordering/OrderingPause';

type OverlayInstance = Marker | Label | Icon | SVG | InfoWindow | Polyline | Polygon | Rectangle | Circle | Ring;

interface OverlayGraphicsSnapshot {
  point?: {
    color?: Cesium.Color;
    outlineColor?: Cesium.Color;
    pixelSize?: number;
  };
  label?: {
    fillColor?: Cesium.Color;
    outlineColor?: Cesium.Color;
    scale?: number;
  };
  billboard?: {
    color?: Cesium.Color;
    scale?: number;
  };
  polyline?: {
    width?: number;
    material?: any;
  };
  polygon?: {
    material?: any;
    outlineColor?: Cesium.Color;
  };
  rectangle?: {
    material?: any;
    outlineColor?: Cesium.Color;
  };
  ellipse?: {
    material?: any;
    outlineColor?: Cesium.Color;
  };
}

type HighlightSnapshotSection = keyof OverlayGraphicsSnapshot;
type HighlightSnapshotKey<TSection extends HighlightSnapshotSection> = keyof NonNullable<OverlayGraphicsSnapshot[TSection]>;

const DEFAULT_HOVER_HIGHLIGHT_COLOR = '#FFFF00';
const DEFAULT_SELECTION_HIGHLIGHT_COLOR = '#00E5FF';

/**
 * 覆盖物服务选项
 */
export interface OverlayServiceOptions {
  /** 旧排序会话配置；新对象显式 layerOrder 无需配置此项。 */
  ordering?: OverlayOrderingOptions;
  /** 是否启用 hover 处理器（默认 true） */
  enableHoverHandler?: boolean;
  /** 点击防抖/节流间隔（毫秒，默认 250） */
  clickPickMinIntervalMs?: number;
  /** 拾取交互的集中配置，旧的平铺选项仍可继续使用。 */
  picking?: OverlayPickingOptions;
  /** 覆盖物编辑变化回调 */
  onOverlayEditChange?: (entity: Entity) => void;
  /** 覆盖物编辑结束回调 */
  onOverlayEditEnd?: (entity: Entity | null) => void;
}

export interface OverlayEditHandleOptions {
  enable?: boolean;
  color?: Cesium.Color | string;
  outlineColor?: Cesium.Color | string;
  outlineWidth?: number;
  pixelSize?: number;
}

export interface OverlayEditOptions {
  vertex?: OverlayEditHandleOptions | boolean;
  mid?: OverlayEditHandleOptions | boolean;
  move?: OverlayEditHandleOptions | boolean;
  rotate?: OverlayEditHandleOptions | boolean;
  scale?: OverlayEditHandleOptions | boolean;
  onChange?: (entity: Entity) => void;
  onEnd?: (entity: Entity | null) => void;
  onOverlayEditChange?: (entity: Entity) => void;
  onOverlayEditEnd?: (entity: Entity | null) => void;
}

/**
 * 覆盖物拾取配置。
 *
 * `enabled` 是 hover 和点击指针交互的总开关；`hover` 和 `selection`
 * 分别控制两类指针交互。尺寸和数量配置会直接约束每次 drill picking
 * 的工作量。
 */
export interface OverlayPickingOptions {
  enabled?: boolean;
  hover?: boolean;
  selection?: boolean;
  pickWidth?: number;
  pickHeight?: number;
  drillLimit?: number;
  clickDebounceMs?: number;
  governorProfiles?: PickGovernorOptions['profiles'];
}

export type OverlaySelectionChangeReason =
  | 'pointer-select'
  | 'pointer-toggle-off'
  | 'empty-click'
  | 'api-select'
  | 'api-clear'
  | 'hidden'
  | 'removed'
  | 'disabled'
  | 'edit-start';

export interface OverlaySelectionChangeEvent {
  current: OverlayEntity | null;
  previous: OverlayEntity | null;
  currentId: string | null;
  previousId: string | null;
  reason: OverlaySelectionChangeReason;
}

type OverlaySelectionChangeListener = (event: OverlaySelectionChangeEvent) => void;

interface ResolvedOverlayPickingOptions {
  enabled: boolean;
  hover: boolean;
  selection: boolean;
  pickWidth: number;
  pickHeight: number;
  drillLimit: number;
  clickDebounceMs: number;
}

type OverlayEditKind = 'point' | 'polyline' | 'polygon' | 'rectangle' | 'circle';
type OverlayEditHandleRole = 'point' | 'vertex' | 'mid' | 'move' | 'rotate' | 'scale' | 'center' | 'radius';

interface OverlayEditHandleMeta {
  role: OverlayEditHandleRole;
  index?: number;
}

interface OverlayEditHandleStyle {
  color: Cesium.Color;
  outlineColor: Cesium.Color;
  outlineWidth: number;
  pixelSize: number;
}

interface OverlayEditCameraState {
  enableInputs: boolean;
  enableTranslate: boolean;
  enableRotate: boolean;
  enableTilt: boolean;
  enableLook: boolean;
}

interface OverlayEditState {
  entity: OverlayEntity;
  kind: OverlayEditKind;
  handles: Entity[];
  handler: Cesium.ScreenSpaceEventHandler;
  activeHandleIndex: number | null;
  controlPoints: Cesium.Cartesian3[];
  radiusMeters?: number;
  transformStartPositions: Cesium.Cartesian3[] | null;
  transformStartCenter: Cesium.Cartesian3 | null;
  transformStartAngle: number;
  transformStartDistance: number;
  isDragging: boolean;
  cameraState: OverlayEditCameraState | null;
  previousCursor: string;
  options: OverlayEditOptions;
  removeTargetListener?: () => void;
  releaseOrdering?: () => void;
  geometryChanged?: boolean;
}

const OVERLAY_EDIT_HANDLE_META_KEY = '__vmapOverlayEditHandleMeta';
const OVERLAY_EDIT_HANDLE_ROLES: Array<keyof Pick<OverlayEditOptions, 'vertex' | 'mid' | 'move' | 'rotate' | 'scale'>> = [
  'vertex',
  'mid',
  'move',
  'rotate',
  'scale',
];

type OverlayEditHandleConfig = OverlayEditHandleOptions | boolean | undefined;

function mergeOverlayEditHandleConfig(
  base: OverlayEditHandleConfig,
  override: OverlayEditHandleConfig,
): OverlayEditHandleConfig {
  if (override === undefined) {
    return base;
  }

  if (override === false) {
    return false;
  }

  if (override === true) {
    if (base && typeof base === 'object') {
      return { ...base, enable: true };
    }
    return { enable: true };
  }

  if (base === undefined || base === false) {
    return { ...override };
  }

  if (base === true) {
    return { enable: true, ...override };
  }

  return { ...base, ...override };
}

export function mergeOverlayEditOptions(
  base: OverlayEditOptions = {},
  override: OverlayEditOptions = {},
): OverlayEditOptions {
  const merged: OverlayEditOptions = {
    ...base,
    ...override,
  };

  OVERLAY_EDIT_HANDLE_ROLES.forEach((role) => {
    merged[role] = mergeOverlayEditHandleConfig(base[role], override[role]) as OverlayEditOptions[typeof role];
  });

  return merged;
}

/**
 * 覆盖物服务类
 * 
 * 统一管理所有覆盖物的创建、更新和删除。
 * 基于新的实体类架构，提供便捷的服务层 API。
 * 
 * @example
 * ```typescript
 * const overlayService = new OverlayService(viewer);
 * 
 * // 添加标记
 * const marker = overlayService.addMarker({
 *   position: [120.1, 30.2],
 *   pixelSize: 12,
 *   color: '#FF0000'
 * });
 * 
 * // 添加多边形
 * const polygon = overlayService.addPolygon({
 *   positions: [[120.1, 30.2], [120.2, 30.3], [120.3, 30.25]],
 *   material: 'rgba(255, 0, 0, 0.3)'
 * });
 * 
 * // 根据 ID 获取覆盖物
 * const m = overlayService.getOverlay(marker.getId());
 * 
 * // 删除覆盖物
 * overlayService.removeOverlay(marker.getId());
 * ```
 */
export class OverlayService {
  private static readonly viewerInteractions = new WeakMap<Viewer, {
    services: Set<OverlayService>;
    handler: Cesium.ScreenSpaceEventHandler;
  }>();
  private static nextId = 1;
  private viewer: Viewer;
  private overlays: Map<string, OverlayInstance> = new Map();
  private entityOverlayMap: Map<Entity, OverlayInstance> = new Map();
  private readonly pickIdOverlayMap = new Map<string, Set<OverlayInstance>>();
  private readonly membershipBindings = new Map<OverlayInstance, {
    id: string;
    members: readonly Entity[];
    unsubscribe: () => void;
    detachers: Map<Entity, () => void>;
    pickIds: readonly string[];
  }>();
  private options: Required<Omit<OverlayServiceOptions, 'ordering'>>;
  private ordering?: OverlayOrderingSession;
  private layerOrdering?: TenSlotOrderingSession;
  private layerView?: OverlayOrderingSession;
  private readonly layerDetachers = new Map<string, () => void>();
  private readonly layerClickListeners = new Set<(event: OrderedOverlayClick) => void>();
  private readonly orderedDetachers = new Map<string, () => void>();
  private releaseOrderingDraw?: () => void;
  private readonly picking: ResolvedOverlayPickingOptions;
  private readonly pickGovernor: PickGovernor;
  private hoverEnabled: boolean;
  private selectionEnabled: boolean;
  private readonly creationOrderById = new Map<string, number>();
  private nextCreationOrder = 1;
  private hoverHandler: Cesium.ScreenSpaceEventHandler | null = null;
  private removeCanvasPointerLeaveListener: (() => void) | null = null;
  private clickHighlightTargets: Entity[] = [];
  private hoverHighlightTargets: Entity[] = [];
  private selectedOverlayId: string | null = null;
  private readonly selectionListeners = new Set<OverlaySelectionChangeListener>();
  private lastClickPickAt = 0;
  private pendingHoverRaf: number | null = null;
  private pendingHoverPosition: Cesium.Cartesian2 | null = null;
  private lastHoverPosition: Cesium.Cartesian2 | null = null;
  private readonly highlightCache = new WeakMap<Entity, OverlayGraphicsSnapshot>();
  private trackedGraphicsProperties?: WeakMap<object, Set<string>>;
  private styleMutationTrackingSuspendedCount = 0;
  private drawInteractionActive = false;
  private destroyed = false;
  private cameraHoverSuspended = false;
  private removeCameraMoveStartListener: (() => void) | null = null;
  private removeCameraMoveEndListener: (() => void) | null = null;
  private overlayEditEnabled = false;
  private overlayEditOptions: OverlayEditOptions = {};
  private overlayEditState: OverlayEditState | null = null;
  private polygonSelfIntersectionHintController: DrawHintController | null = null;
  private polygonSelfIntersectionHintEntity: Entity | null = null;

  // 各种覆盖物工厂实例
  private markerFactory: MarkerFactory;
  private labelFactory: LabelFactory;
  private iconFactory: IconFactory;
  private svgFactory: SVGFactory;
  private infoWindowFactory: InfoWindowFactory;
  private polylineFactory: PolylineFactory;
  private polygonFactory: PolygonFactory;
  private rectangleFactory: RectangleFactory;
  private circleFactory: CircleFactory;
  private ringFactory: RingFactory;

  constructor(viewer: Viewer, options: OverlayServiceOptions = {}) {
    this.viewer = viewer;
    this.options = {
      enableHoverHandler: options.enableHoverHandler ?? true,
      clickPickMinIntervalMs: options.clickPickMinIntervalMs ?? 250,
      picking: options.picking ?? {},
      onOverlayEditChange: options.onOverlayEditChange ?? (() => undefined),
      onOverlayEditEnd: options.onOverlayEditEnd ?? (() => undefined),
    };
    const grouped = options.picking ?? {};
    this.picking = {
      enabled: grouped.enabled ?? true,
      hover: grouped.hover ?? options.enableHoverHandler ?? true,
      selection: grouped.selection ?? true,
      pickWidth: this.normalizePositiveInteger(grouped.pickWidth, 3),
      pickHeight: this.normalizePositiveInteger(grouped.pickHeight, 3),
      drillLimit: this.normalizePositiveInteger(grouped.drillLimit, 16),
      clickDebounceMs: this.normalizeNonNegativeNumber(
        grouped.clickDebounceMs,
        options.clickPickMinIntervalMs ?? 250,
      ),
    };
    this.pickGovernor = new PickGovernor({ profiles: grouped.governorProfiles });
    this.hoverEnabled = this.picking.enabled && this.picking.hover;
    this.selectionEnabled = true;

    // 初始化各个工厂
    this.markerFactory = new MarkerFactory(viewer, this);
    this.labelFactory = new LabelFactory(viewer, this);
    this.iconFactory = new IconFactory(viewer, this);
    this.svgFactory = new SVGFactory(viewer, this);
    this.infoWindowFactory = new InfoWindowFactory(viewer, this);
    this.polylineFactory = new PolylineFactory(viewer, this);
    this.polygonFactory = new PolygonFactory(viewer, this);
    this.rectangleFactory = new RectangleFactory(viewer, this);
    this.circleFactory = new CircleFactory(viewer, this);
    this.ringFactory = new RingFactory(viewer, this);

    // 安装事件处理器
    if (options.ordering) {
      this.ordering = createOverlayOrdering(viewer, options.ordering);
    }
    if (this.hoverEnabled) {
      this.setupHoverHandler();
    }
    this.setupClickHandler();
    this.setupCameraHoverLifecycle();
  }

  /**
   * 生成唯一 ID
   */
  generateId(prefix: string = 'overlay'): string {
    return `${prefix}_${OverlayService.nextId++}_${Date.now()}`;
  }

  /**
   * 注册覆盖物
   */
  registerOverlay(id: string, overlay: OverlayInstance): void {
    if (this.overlays.has(id)) {
      throw new Error(`[OverlayService] duplicate overlay id: ${id}`);
    }

    this.overlays.set(id, overlay);
    if (!this.creationOrderById.has(id)) {
      this.creationOrderById.set(id, this.nextCreationOrder++);
    }
    const rootEntity = overlay.getEntity() as OverlayEntity;
    if (!Number.isFinite(rootEntity._pickPriority)) {
      rootEntity._pickPriority = 0;
    }
    try {
      const configuration = rootEntity._orderingOptions;
      if (configuration && (!this.ordering || rootEntity._overlayType === 'icon' || rootEntity._overlayType === 'rectangle'
        || rootEntity._overlayType === 'marker' || rootEntity._overlayType === 'svg' || rootEntity._overlayType === 'label'
        || rootEntity._overlayType === 'polyline' || rootEntity._overlayType === 'polygon' || rootEntity._overlayType === 'circle' || rootEntity._overlayType === 'ring')) {
        validateLayerOrder(configuration);
        this.layerOrdering ??= createTenSlotOrdering(this.viewer);
        this.layerDetachers.set(id, this.layerOrdering.attachOverlay(overlay, configuration, () => {
          if (overlay instanceof Polygon || overlay instanceof Circle || overlay instanceof Rectangle || overlay instanceof Ring) {
            return this.captureCompositeGeometryOrderingRollback(overlay);
          }
          const restoreSvg = overlay instanceof SVG ? overlay.captureOrderingRollback() : undefined;
          const restoreLabel = overlay instanceof Label ? overlay.captureOrderingRollback() : undefined;
          const restorePolyline = overlay instanceof Polyline ? overlay.captureOrderingRollback() : undefined;
          const root = overlay.getEntity();
          const tracksHighlight = !!(restoreLabel || restorePolyline);
          const committedHighlight = tracksHighlight ? this.resolveActiveHighlightOptions(root as OverlayEntity) : null;
          const snapshot = this.highlightCache.get(root);
          const point = snapshot?.point && { ...snapshot.point,
            color: snapshot.point.color && Cesium.Color.clone(snapshot.point.color),
            outlineColor: snapshot.point.outlineColor && Cesium.Color.clone(snapshot.point.outlineColor) };
          const billboard = snapshot?.billboard && { ...snapshot.billboard,
            color: snapshot.billboard.color && Cesium.Color.clone(snapshot.billboard.color) };
          const label = snapshot?.label && { ...snapshot.label,
            fillColor: snapshot.label.fillColor && Cesium.Color.clone(snapshot.label.fillColor),
            outlineColor: snapshot.label.outlineColor && Cesium.Color.clone(snapshot.label.outlineColor) };
          const polyline = snapshot?.polyline && { ...snapshot.polyline };
          return restore => this.withStyleMutationTrackingSuspended(() => {
            restore();
            restoreSvg?.();
            restoreLabel?.();
            restorePolyline?.();
            if (snapshot) this.highlightCache.set(root, { ...snapshot, point, billboard, label, polyline });
            if (tracksHighlight) {
              if (!snapshot) this.highlightCache.delete(root);
              const entity = root as OverlayEntity;
              const currentHighlight = this.resolveActiveHighlightOptions(entity);
              if (JSON.stringify(currentHighlight) !== JSON.stringify(committedHighlight)) {
                if (currentHighlight) this.applyEntityHighlight(entity, currentHighlight);
                else this.restoreEntityStyle(entity);
                return true;
              }
            }
          });
        }));
      }
      this.bindOverlayEntities(id, overlay);
    } catch (error) {
      this.unregisterOverlay(id);
      overlay.remove();
      throw error;
    }
  }

  private captureCompositeGeometryOrderingRollback(overlay: Polygon | Circle | Rectangle | Ring): (restore: () => void) => boolean {
    const restoreOptions = overlay.captureOrderingRollback();
    const members = overlay.getMembers().map(member => {
      const entity = member as OverlayEntity;
      const snapshot = this.highlightCache.get(entity);
      return { entity, highlight: this.resolveActiveHighlightOptions(entity), snapshot: snapshot && { ...snapshot,
        polygon: snapshot.polygon && { ...snapshot.polygon,
          outlineColor: snapshot.polygon.outlineColor && Cesium.Color.clone(snapshot.polygon.outlineColor) },
        polyline: snapshot.polyline && { ...snapshot.polyline },
        ellipse: snapshot.ellipse && { ...snapshot.ellipse },
        rectangle: snapshot.rectangle && { ...snapshot.rectangle,
          outlineColor: snapshot.rectangle.outlineColor && Cesium.Color.clone(snapshot.rectangle.outlineColor) } } };
    });
    return restore => this.withStyleMutationTrackingSuspended(() => {
      const replacedRectangle = overlay instanceof Rectangle ? overlay.getEntity().rectangle : undefined;
      restore();
      if (replacedRectangle?.definitionChanged.numberOfListeners === 0 && replacedRectangle !== overlay.getEntity().rectangle) {
        Object.assign(replacedRectangle, { material: undefined });
      }
      restoreOptions();
      let refresh = false;
      members.forEach(({ entity, snapshot, highlight }) => {
        if (snapshot) this.highlightCache.set(entity, { ...snapshot,
          polygon: snapshot.polygon && { ...snapshot.polygon }, polyline: snapshot.polyline && { ...snapshot.polyline },
          ellipse: snapshot.ellipse && { ...snapshot.ellipse }, rectangle: snapshot.rectangle && { ...snapshot.rectangle } });
        else this.highlightCache.delete(entity);
        const current = this.resolveActiveHighlightOptions(entity);
        if (JSON.stringify(current) === JSON.stringify(highlight)) return;
        if (current) this.applyEntityHighlight(entity, current);
        else this.restoreEntityStyle(entity);
        refresh = true;
      });
      return refresh;
    });
  }

  /**
   * 注销覆盖物
   */
  unregisterOverlay(id: string): void {
    this.layerDetachers?.get(id)?.();
    this.layerDetachers?.delete(id);
    this.orderedDetachers?.get(id)?.();
    this.orderedDetachers?.delete(id);
    const overlay = this.overlays.get(id);
    if (overlay) {
      this.unbindOverlayEntities(overlay);
    }
    this.overlays.delete(id);
    this.creationOrderById.delete(id);
    if (overlay && this.overlayEditState?.entity === overlay.getEntity()) {
      this.stopOverlayEdit();
    }
  }

  /**
   * 根据 ID 获取覆盖物
   */
  getOverlay(id: string): OverlayInstance | undefined {
    return this.overlays.get(id);
  }

  /**
   * 获取所有覆盖物 ID
   */
  getAllOverlayIds(): string[] {
    return Array.from(this.overlays.keys());
  }

  /**
   * 获取当前选中的覆盖物根实体。
   */
  getSelectedOverlay(): OverlayEntity | null {
    if (!this.selectedOverlayId) {
      return null;
    }

    return this.getOverlay(this.selectedOverlayId)?.getEntity() as OverlayEntity | null;
  }

  /**
   * 获取当前选中的覆盖物 ID。
   */
  getSelectedOverlayId(): string | null {
    return this.selectedOverlayId;
  }

  /**
   * 订阅选中态变化。
   */
  onSelectionChange(listener: OverlaySelectionChangeListener): () => void {
    this.selectionListeners.add(listener);
    return () => {
      this.selectionListeners.delete(listener);
    };
  }

  /**
   * 通过实体或 ID 选中覆盖物。
   */
  selectOverlay(entityOrId: OverlayEntity | Entity | string): boolean {
    if (this.overlayEditState) {
      this.stopOverlayEdit();
    }

    const entity = this.resolveSelectionEntity(entityOrId);
    if (!entity) {
      return false;
    }

    if (this.selectedOverlayId === String(entity.id)) {
      return true;
    }

    this.commitSelection(entity, 'api-select');
    return true;
  }

  /**
   * 清空当前选中态。
   */
  clearSelection(): boolean {
    if (this.overlayEditState) {
      this.stopOverlayEdit();
    }

    if (!this.selectedOverlayId) {
      return false;
    }

    this.commitSelection(null, 'api-clear');
    return true;
  }

  /**
   * 设置覆盖物是否允许参与 pointer / API 选中。
   */
  setOverlaySelectable(entityOrId: OverlayEntity | Entity | string, selectable: boolean): boolean {
    const entity = this.resolveOverlayEntity(entityOrId);
    if (!entity || typeof entity.id !== 'string') {
      return false;
    }

    const overlay = this.overlays.get(String(entity.id));
    if (!overlay) {
      return false;
    }

    const root = overlay.getEntity() as OverlayEntity;
    root._selectable = !!selectable;

    if (!selectable && this.selectedOverlayId === String(root.id) && !this.isSelectionOwnedByEditTarget(root)) {
      this.commitSelection(null, 'disabled');
    }

    return true;
  }

  /**
   * 动态开启/关闭 pointer selection。
   */
  setSelectionEnabled(enabled: boolean): void {
    this.selectionEnabled = !!enabled;
  }

  /**
   * 获取当前 pointer selection 开关状态。
   */
  isSelectionEnabled(): boolean {
    return this.selectionEnabled;
  }

  /**
   * 运行时更新覆盖物的拾取优先级。
   */
  setOverlayPickPriority(entityOrId: OverlayEntity | Entity | string, pickPriority: number): boolean {
    if (!Number.isFinite(pickPriority)) {
      return false;
    }

    const entity = this.resolveOverlayEntity(entityOrId);
    if (!entity || typeof entity.id !== 'string') {
      return false;
    }

    const overlay = this.overlays.get(String(entity.id));
    if (!overlay) {
      return false;
    }

    const root = overlay.getEntity() as OverlayEntity;
    if (root._pickPriority === pickPriority) {
      return true;
    }

    if (overlay instanceof InfoWindow || this.ordering || this.layerOrdering?.entries.some(entry => entry.root === root)) {
      this.setOverlayOrder(root, { pickPriority });
    }
    root._pickPriority = pickPriority;
    if (this.isHoverInteractionAvailable()) {
      this.refreshHover();
    }

    return true;
  }

  /** 外部实体仅登记，解绑不删除实体、不改变原集合和 parent。 */
  attachOrderedEntity(entity: Entity, options: OrderedEntityOptions = {}): () => void {
    return this.requireOrdering().attachOrderedEntity(entity, options);
  }

  setOverlayOrder(entityOrId: Entity | string, order: Partial<OverlayOrder>): boolean {
    const entity = typeof entityOrId === 'string'
      ? this.overlays.get(entityOrId)?.getEntity() : entityOrId;
    if (!entity) return false;
    const overlay = this.overlays.get(entity.id);
    if (overlay instanceof InfoWindow && overlay.getEntity() === entity) {
      overlay.update(order);
      return true;
    }
    if (this.layerOrdering?.setOverlayOrder(entity, order)) {
      if (order.pickPriority !== undefined) (entity as OverlayEntity)._pickPriority = order.pickPriority;
      return true;
    }
    const ordering = this.requireOrdering();
    const entries = ordering.entries.filter((entry) =>
      entry.root === entity || entry.entity === entity,
    );
    let updated = false;
    entries.forEach((entry) => {
      updated = ordering.setOverlayOrder(entry.entity, order) || updated;
    });
    if (updated && order.pickPriority !== undefined) (entity as OverlayEntity)._pickPriority = order.pickPriority;
    return updated;
  }

  pickOverlays(position: Cesium.Cartesian2) {
    const layers = findTenSlotOrdering(this.viewer);
    if (!layers?.hasRegistrations() && this.ordering) return this.ordering.pickOverlays(position);
    if (!layers) return this.requireOrdering().pickOverlays(position);
    const result = this.pickLayerOverlays(layers, position, 'click');
    return { ...result, status: this.withOwnedLegacyStatus(result.status) };
  }

  private withOwnedLegacyStatus(status: OrderedOverlayPick['status']) {
    return this.ordering ? { ...status, legacy: this.ordering.getStatus() } : status;
  }

  onOverlayClick(listener: (event: OrderedOverlayClick) => void): () => void {
    this.layerClickListeners.add(listener);
    return () => { this.layerClickListeners.delete(listener); };
  }

  /** 控制器配置、图片失效与能力状态入口。 */
  getOrdering(): OverlayOrderingSession | undefined {
    if (this.layerOrdering) {
      if (this.layerView) return this.layerView;
      const layers = this.layerOrdering;
      const legacy = this.ordering;
      const ownsLayer = (entity: Entity) => layers.entries.some(entry => entry.root === entity || entry.entity === entity);
      const getStatus = () => ({ ...layers.getStatus(), ...(legacy ? { legacy: legacy.getStatus() } : {}) });
      const assertAlive = () => {
        if (this.layerOrdering !== layers) throw new Error('分层会话已销毁');
      };
      const observers = new Set<() => void>();
      const track = (remove: () => void) => {
        observers.add(remove);
        return () => { if (observers.delete(remove)) remove(); };
      };
      this.layerView = {
        get entries() { return [...(legacy?.entries ?? []), ...layers.entries]; },
        getStatus,
        attachOrderedEntity: (entity, options) => { assertAlive(); return this.requireOrdering().attachOrderedEntity(entity, options); },
        setOverlayOrder: (entity, order) => { assertAlive(); return this.setOverlayOrder(entity, order); },
        invalidateImage: entity => {
          assertAlive();
          if (ownsLayer(entity)) layers.invalidateImage(entity);
          else legacy?.invalidateImage(entity);
        },
        replaceImage: (entity, image, options) => {
          assertAlive();
          return ownsLayer(entity) ? layers.replaceImage(entity, image, options)
            : this.requireOrdering().replaceImage(entity, image, options);
        },
        updateSourceVisibility: (entity, show) => {
          assertAlive();
          if (ownsLayer(entity)) {
            const graphics = entity.billboard ?? entity.rectangle ?? entity.label;
            if (graphics) graphics.show = show;
          } else legacy?.updateSourceVisibility(entity, show);
        },
        setMode: mode => { assertAlive(); legacy?.setMode(mode); layers.setMode(mode); },
        setInteractionGroups: groups => { assertAlive(); legacy?.setInteractionGroups(groups); layers.setInteractionGroups(groups); },
        pickOverlays: position => { assertAlive(); return this.pickOverlays(position); },
        onOverlayClick: listener => {
          assertAlive();
          return track(this.onOverlayClick(event => listener(event)));
        },
        onStatusChange: listener => {
          assertAlive();
          let previous = '';
          const notify = () => {
            const status = getStatus();
            const key = JSON.stringify(status);
            if (key === previous) return;
            previous = key;
            listener(status);
          };
          const removeLayer = layers.onStatusChange(notify);
          const removeLegacy = legacy?.onStatusChange(notify);
          return track(() => { removeLayer(); removeLegacy?.(); });
        },
        suspend: () => layers.suspend(),
        clear: () => {
          assertAlive();
          this.layerDetachers.forEach(detach => detach());
          this.layerDetachers.clear();
          legacy?.clear();
        },
        destroy: () => {
          if (this.layerOrdering !== layers) return;
          this.layerView = undefined;
          this.layerOrdering = undefined;
          this.ordering = undefined;
          observers.forEach(remove => remove());
          observers.clear();
          layers.destroy();
          this.layerDetachers.clear();
          legacy?.destroy();
        },
      };
      return this.layerView;
    }
    return this.ordering;
  }

  private requireOrdering(): OverlayOrderingSession {
    if (!this.ordering) throw new Error('请通过 OverlayServiceOptions.ordering 显式启用分层接口');
    return this.ordering;
  }

  private suspendOrdering(): () => void {
    return suspendOverlayOrdering(this.viewer);
  }

  /**
   * 基于最近一次有效鼠标位置立即重算 hover。
   */
  refreshHover(): boolean {
    if (!this.isHoverInteractionAvailable()) {
      return false;
    }

    const pickPosition = this.getLatestHoverPosition();
    if (!pickPosition) {
      return false;
    }

    this.cancelPendingHoverFrame();
    this.pendingHoverPosition = null;
    return this.updateHoverAtPosition(pickPosition, false);
  }

  /**
   * 添加 Marker
   */
  addMarker(options: MarkerOptions): Marker {
    return this.markerFactory.create(options);
  }

  /**
   * 添加 Label
   */
  addLabel(options: LabelOptions): Label {
    return this.labelFactory.create(options);
  }

  /**
   * 添加 Icon
   */
  addIcon(options: IconOptions): Icon {
    return this.iconFactory.create(options);
  }

  /**
   * 添加 SVG
   */
  addSvg(options: SvgOptions): SVG {
    return this.svgFactory.create(options);
  }

  /**
   * 添加 InfoWindow
   */
  addInfoWindow(options: InfoWindowOptions): InfoWindow {
    return this.infoWindowFactory.create(options);
  }

  /**
   * 添加 Polyline
   */
  addPolyline(options: PolylineOptions): Polyline {
    return this.polylineFactory.create(options);
  }

  /**
   * 添加 Polygon
   */
  addPolygon(options: PolygonOptions): Polygon {
    return this.polygonFactory.create(options);
  }

  /**
   * 添加 Rectangle
   */
  addRectangle(options: RectangleOptions): Rectangle {
    return this.rectangleFactory.create(options);
  }

  /**
   * 添加 Circle
   */
  addCircle(options: CircleOptions): Circle {
    return this.circleFactory.create(options);
  }

  /**
   * 添加 Ring
   */
  addRing(options: RingOptions): Ring {
    return this.ringFactory.create(options);
  }

  /**
   * 根据 ID 删除覆盖物
   */
  removeOverlay(id: string): boolean {
    const overlay = this.overlays.get(id);
    if (!overlay) return false;

    this.clearSelectionForOverlay(id, 'removed');
    this.clearOverlayHighlightState(overlay);
    this.layerDetachers?.get(id)?.();
    this.layerDetachers?.delete(id);
    this.orderedDetachers?.get(id)?.();
    this.orderedDetachers?.delete(id);
    this.unbindOverlayEntities(overlay);
    overlay.remove();
    this.overlays.delete(id);
    this.creationOrderById.delete(id);
    if (this.overlayEditState?.entity === overlay.getEntity()) {
      this.stopOverlayEdit();
    }
    return true;
  }

  /**
   * 删除所有覆盖物
   */
  removeAllOverlays(): void {
    const ids = this.getAllOverlayIds();
    ids.forEach(id => this.removeOverlay(id));
  }

  /**
   * 设置覆盖物可见性
   */
  setOverlayVisible(id: string, visible: boolean): boolean {
    const overlay = this.overlays.get(id);
    if (!overlay) return false;

    if ('setVisible' in overlay && typeof overlay.setVisible === 'function') {
      overlay.setVisible(visible);
    } else if (visible && 'show' in overlay && typeof (overlay as InfoWindow).show === 'function') {
      (overlay as InfoWindow).show();
    } else if (!visible && 'hide' in overlay && typeof (overlay as InfoWindow).hide === 'function') {
      (overlay as InfoWindow).hide();
    }

    if (!visible) {
      this.clearSelectionForOverlay(id, 'hidden');
      this.clearOverlayHighlightState(overlay);
    }

    return true;
  }

  /**
   * 显式切换覆盖物高亮状态。
   */
  toggleOverlayHighlight(entityOrId: OverlayEntity | Entity | string, reason: 'click' | 'hover' = 'click'): boolean {
    const entity = this.resolveOverlayEntity(entityOrId);
    if (!entity) {
      return false;
    }

    return this.setOverlayHighlight(entity, !this.isHighlightActive(entity, reason), reason);
  }

  /**
   * 显式设置覆盖物高亮状态。
   */
  setOverlayHighlight(
    entityOrId: OverlayEntity | Entity | string,
    enabled: boolean,
    reason: 'click' | 'hover' = 'click',
  ): boolean {
    const entity = this.resolveOverlayEntity(entityOrId);
    if (!entity) {
      return false;
    }

    const targets = this.getHighlightTargets(entity, reason);
    const currentTargets = reason === 'click' ? this.clickHighlightTargets : this.hoverHighlightTargets;

    if (currentTargets.length > 0) {
      this.setHighlightTargets(currentTargets, reason, false);
    }

    if (reason === 'click') {
      this.clickHighlightTargets = enabled ? targets : [];
    } else {
      this.hoverHighlightTargets = enabled ? targets : [];
    }

    if (enabled) {
      this.setHighlightTargets(targets, reason, true);
    }

    return true;
  }

  /**
   * 动态开启/关闭 hover 高亮处理器。
   * 兼容旧版 overlayService 的运行时切换行为。
   */
  setHoverEnabled(enabled: boolean): void {
    const next = !!enabled;
    this.hoverEnabled = this.picking.enabled && this.picking.hover && next;

    if (!next) {
      this.cancelPendingHoverFrame();
      this.setHighlightTargets(this.hoverHighlightTargets, 'hover', false);
      this.hoverHighlightTargets = [];
      return;
    }

    if (this.hoverEnabled && this.hoverHandler === null) {
      this.setupHoverHandler();
    }

    this.resumeHoverAfterInteractionPause();
  }

  /**
   * 获取当前 hover 高亮开关状态。
   */
  isHoverEnabled(): boolean {
    return this.hoverEnabled;
  }

  /**
   * 标记绘制交互是否进行中。
   * 绘制进行时暂停 hover 与 pointer selection，结束后按最近位置恢复 hover。
   */
  setDrawInteractionActive(active: boolean): void {
    if (this.destroyed) return;
    const next = !!active;
    if (this.drawInteractionActive === next) {
      return;
    }

    this.drawInteractionActive = next;
    if (next) {
      const release = this.suspendOrdering();
      if (!this.drawInteractionActive || this.releaseOrderingDraw) {
        release();
        return;
      }
      this.releaseOrderingDraw = release;
      this.cancelPendingHoverFrame();
      this.clearHoverTargets();
      return;
    }

    const release = this.releaseOrderingDraw;
    this.releaseOrderingDraw = undefined;
    release?.();
    this.resumeHoverAfterInteractionPause();
  }

  setOverlayEditMode(enabled: boolean, overlayEditOptions?: OverlayEditOptions): void {
    if (this.destroyed) return;
    this.overlayEditEnabled = !!enabled;
    if (overlayEditOptions) {
      this.overlayEditOptions = mergeOverlayEditOptions(this.overlayEditOptions, overlayEditOptions);
    }

    if (!this.overlayEditEnabled) {
      this.stopOverlayEdit();
    }
  }

  getOverlayEditModeEnabled(): boolean {
    return this.overlayEditEnabled;
  }

  startOverlayEdit(entityOrId: OverlayEntity | Entity | string | number, overlayEditOptions?: OverlayEditOptions): boolean {
    if (this.destroyed) return false;
    const target = this.resolveEditableOverlay(entityOrId);
    if (!target) {
      return false;
    }

    const kind = this.detectEditableKind(target);
    if (!kind) {
      return false;
    }

    this.stopOverlayEdit();
    if (this.destroyed || this.overlayEditState) return false;
    this.clearPolygonNoIntersectionHint();
    const mergedEditOptions = mergeOverlayEditOptions(this.overlayEditOptions, overlayEditOptions || {});

    const controlPoints = this.resolveEditableControlPoints(target, kind);
    if (controlPoints.length === 0) {
      this.overlayEditEnabled = false;
      return false;
    }

    const state: OverlayEditState = {
      entity: target,
      kind,
      handles: [],
      handler: new Cesium.ScreenSpaceEventHandler(this.viewer.scene.canvas),
      activeHandleIndex: null,
      controlPoints: controlPoints.map((point) => point.clone()),
      radiusMeters: kind === 'circle' ? this.resolveCircleRadius(target, controlPoints) : undefined,
      transformStartPositions: null,
      transformStartCenter: null,
      transformStartAngle: 0,
      transformStartDistance: 1,
      isDragging: false,
      cameraState: null,
      previousCursor: this.viewer.scene.canvas.style.cursor || '',
      options: mergedEditOptions,
    };

    this.overlayEditEnabled = true;
    this.overlayEditState = state;
    const { handler } = state;
    try {
      state.removeTargetListener = this.viewer.entities.collectionChanged?.addEventListener((_collection, _added, removed) => {
        if (removed.includes(target)) {
          this.clearSelectionForOverlay(String(target.id), 'removed');
          if (this.overlayEditState === state) {
            try { this.stopOverlayEdit(); }
            catch (error) { console.warn('[OverlayService] edit end after target removal failed:', error); }
          }
        }
      });
      const releaseOrdering = this.suspendOrdering();
      if (this.overlayEditState !== state) {
        releaseOrdering();
        return false;
      }
      state.releaseOrdering = releaseOrdering;
      this.createEditHandles(state);
    } catch (error) {
      this.disposeOverlayEdit(state);
      this.resumeHoverAfterInteractionPause();
      throw error;
    }

    handler.setInputAction((click: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      const pickedEntity = this.pickEditHandle(click.position);
      if (!pickedEntity) {
        return;
      }

      const meta = this.getEditHandleMeta(pickedEntity);
      if (
        meta?.role === 'mid'
        && (state.kind === 'polyline' || state.kind === 'polygon')
        && typeof meta.index === 'number'
      ) {
        const insertIndex = meta.index + 1;
        const insertPosition = this.resolveEditHandlePosition(state, pickedEntity, click.position);
        if (!insertPosition) {
          return;
        }

        const nextControlPoints = state.controlPoints.map((point) => point.clone());
        nextControlPoints.splice(insertIndex, 0, insertPosition.clone());
        if (state.kind === 'polygon') {
          if (!this.tryApplyPolygonControlPoints(state, nextControlPoints, insertPosition)) {
            return;
          }
        } else {
          state.controlPoints = nextControlPoints;
          this.applyPositionsForEditableKind(state);
        }
        this.rebuildEditHandles(state);
        this.emitOverlayEditChange(state);
        if (this.overlayEditState !== state) return;
        state.activeHandleIndex = insertIndex;
        state.isDragging = true;
        state.cameraState = this.suspendCameraControls();
        this.viewer.scene.canvas.style.cursor = 'grabbing';
        this.viewer.scene.requestRender();
        return;
      }

      const index = state.handles.findIndex((handle) => handle === pickedEntity);
      if (index >= 0) {
        state.activeHandleIndex = index;
        state.isDragging = true;
        state.cameraState = this.suspendCameraControls();
        this.viewer.scene.canvas.style.cursor = 'grabbing';

        if (state.kind === 'polyline' && (meta?.role === 'rotate' || meta?.role === 'scale')) {
          this.beginPolylineTransformDrag(state, pickedEntity, click.position);
        } else {
          this.clearPolylineTransformState(state);
        }
      }
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);

    handler.setInputAction((movement: Cesium.ScreenSpaceEventHandler.MotionEvent) => {
      if (state.activeHandleIndex === null) {
        return;
      }

      const position = this.pickEditPosition(movement.endPosition);
      if (!position) {
        return;
      }

      const applied = this.applyDragForHandle(state, state.activeHandleIndex, position);
      if (!applied) {
        return;
      }
      state.geometryChanged = true;
      this.syncEditHandles(state);
      this.emitOverlayEditChange(state);
      this.viewer.scene.requestRender();
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    handler.setInputAction(() => {
      this.releaseEditDrag(state);
      this.clearPolylineTransformState(state);
      state.activeHandleIndex = null;
    }, Cesium.ScreenSpaceEventType.LEFT_UP);

    handler.setInputAction((click: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      if (state.kind !== 'polyline' && state.kind !== 'polygon') {
        return;
      }

      const pickedEntity = this.pickEditHandle(click.position);
      const meta = this.getEditHandleMeta(pickedEntity);
      if (meta?.role !== 'vertex' || typeof meta.index !== 'number') {
        return;
      }

      const minPoints = state.kind === 'polygon' ? 3 : 2;
      if (state.controlPoints.length <= minPoints || meta.index < 0 || meta.index >= state.controlPoints.length) {
        return;
      }

      state.controlPoints.splice(meta.index, 1);
      this.applyPositionsForEditableKind(state);
      this.clearPolygonNoIntersectionHint();
      this.rebuildEditHandles(state);
      this.emitOverlayEditChange(state);
      this.viewer.scene.requestRender();
    }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);

    handler.setInputAction(() => {
      this.stopOverlayEdit();
    }, Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);

    this.activateSelectionForOverlayEdit(target);
    return this.overlayEditState === state;
  }

  stopOverlayEdit(): Entity | null {
    const state = this.overlayEditState;
    if (!state) {
      return null;
    }

    const entity = state.entity;
    const editOptions = state.options;
    this.disposeOverlayEdit(state);
    this.emitOverlayEditEnd(entity, editOptions);
    this.resumeHoverAfterInteractionPause();
    this.viewer.scene.requestRender();
    return entity;
  }

  private disposeOverlayEdit(state: OverlayEditState): void {
    this.overlayEditState = null;
    this.overlayEditEnabled = false;
    state.removeTargetListener?.();
    try {
      this.releaseEditDrag(state);
      state.handler.destroy();
      state.handles.forEach(handle => this.viewer.entities.remove(handle));
      this.clearPolygonNoIntersectionHint();
    } finally {
      try {
        if (state.geometryChanged) findTenSlotOrdering(this.viewer)?.commitNativeEdit(state.entity);
      } finally {
        state.releaseOrdering?.();
      }
    }
  }

  private resolveSelectionEntity(entityOrId: OverlayEntity | Entity | string): OverlayEntity | null {
    const entity = this.resolveOverlayEntity(entityOrId);
    if (!entity || entity.show === false || typeof entity.id !== 'string') {
      return null;
    }

    const overlay = this.overlays.get(entity.id);
    if (!overlay) {
      return null;
    }

    const root = overlay.getEntity() as OverlayEntity;
    if (!this.isOverlaySelectable(root)) {
      return null;
    }

    return root;
  }

  private commitSelection(next: OverlayEntity | null, reason: OverlaySelectionChangeReason): void {
    const previous = this.getSelectedOverlay();
    const previousId = previous?.id ? String(previous.id) : null;
    const currentId = next?.id ? String(next.id) : null;

    if (previousId === currentId) {
      return;
    }

    if (this.clickHighlightTargets.length > 0) {
      this.setHighlightTargets(this.clickHighlightTargets, 'click', false);
    }
    this.clickHighlightTargets = [];
    this.selectedOverlayId = currentId;

    if (next) {
      const targets = this.getHighlightTargets(next, 'click');
      this.clickHighlightTargets = targets;
      if (targets.length > 0) {
        this.setHighlightTargets(targets, 'click', true);
      }
    }

    this.emitSelectionChange({
      current: next,
      previous,
      currentId,
      previousId,
      reason,
    });
  }

  private clearSelectionForOverlay(
    id: string,
    reason: Extract<OverlaySelectionChangeReason, 'hidden' | 'removed'>,
  ): void {
    if (this.selectedOverlayId !== id) {
      return;
    }

    this.commitSelection(null, reason);
  }

  private emitSelectionChange(event: OverlaySelectionChangeEvent): void {
    this.selectionListeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        console.warn('[OverlayService] selection listener failed:', error);
      }
    });
  }

  private invokeOverlayClickCallback(entity: OverlayEntity): void {
    if (!entity._onClick) {
      return;
    }

    try {
      entity._onClick(entity);
    } catch (error) {
      console.warn('[OverlayService] overlay click callback failed:', error);
    }
  }

  private handlePointerSelectionClick(overlayEntity: OverlayEntity | null): void {
    if (overlayEntity && !this.isOverlaySelectable(overlayEntity)) {
      overlayEntity = null;
    }

    if (!overlayEntity) {
      if (this.selectedOverlayId) {
        this.commitSelection(null, 'empty-click');
      } else if (this.clickHighlightTargets.length > 0) {
        this.setHighlightTargets(this.clickHighlightTargets, 'click', false);
        this.clickHighlightTargets = [];
      }
      return;
    }

    const overlayId = String(overlayEntity.id);
    if (this.selectedOverlayId === overlayId) {
      this.commitSelection(null, 'pointer-toggle-off');
      this.invokeOverlayClickCallback(overlayEntity);
      return;
    }

    this.commitSelection(overlayEntity, 'pointer-select');
    this.invokeOverlayClickCallback(overlayEntity);
  }

  private suspendCameraControls(): OverlayEditCameraState {
    const controller = this.viewer.scene.screenSpaceCameraController;
    const snapshot: OverlayEditCameraState = {
      enableInputs: controller.enableInputs,
      enableTranslate: controller.enableTranslate,
      enableRotate: controller.enableRotate,
      enableTilt: controller.enableTilt,
      enableLook: controller.enableLook,
    };

    controller.enableInputs = false;
    controller.enableTranslate = false;
    controller.enableRotate = false;
    controller.enableTilt = false;
    controller.enableLook = false;

    return snapshot;
  }

  private restoreCameraControls(snapshot: OverlayEditCameraState | null): void {
    if (!snapshot) {
      return;
    }

    const controller = this.viewer.scene.screenSpaceCameraController;
    controller.enableInputs = snapshot.enableInputs;
    controller.enableTranslate = snapshot.enableTranslate;
    controller.enableRotate = snapshot.enableRotate;
    controller.enableTilt = snapshot.enableTilt;
    controller.enableLook = snapshot.enableLook;
  }

  private releaseEditDrag(state: OverlayEditState): void {
    if (!state.isDragging && !state.cameraState) {
      return;
    }

    this.restoreCameraControls(state.cameraState);
    state.cameraState = null;
    state.isDragging = false;
    this.viewer.scene.canvas.style.cursor = state.previousCursor;
  }

  private beginPolylineTransformDrag(
    state: OverlayEditState,
    handle: Entity,
    screenPosition?: Cesium.Cartesian2,
  ): void {
    const center = this.computePolylineCenterCartesian(state.controlPoints);
    const startPosition = this.resolveEditHandlePosition(state, handle, screenPosition) ?? center;
    const info = this.getLocalAngleAndDistance(center, startPosition);

    state.transformStartPositions = state.controlPoints.map((point) => point.clone());
    state.transformStartCenter = center.clone();
    state.transformStartAngle = info.angle;
    state.transformStartDistance = Math.max(1e-6, info.distance);
  }

  private clearPolylineTransformState(state: OverlayEditState): void {
    state.transformStartPositions = null;
    state.transformStartCenter = null;
    state.transformStartAngle = 0;
    state.transformStartDistance = 1;
  }

  private resolveEditableOverlay(entityOrId: OverlayEntity | Entity | string | number): OverlayEntity | null {
    if (typeof entityOrId === 'string' || typeof entityOrId === 'number') {
      const overlay = this.overlays.get(String(entityOrId));
      return overlay?.getEntity() as OverlayEntity | null;
    }

    if (this.entityOverlayMap.has(entityOrId as Entity)) {
      return this.entityOverlayMap.get(entityOrId as Entity)?.getEntity() as OverlayEntity | null;
    }

    return entityOrId as OverlayEntity;
  }

  private detectEditableKind(entity: OverlayEntity): OverlayEditKind | null {
    const overlayType = String((entity as any)._overlayType ?? '');
    if (
      overlayType === 'circle-primitive' ||
      overlayType === 'circle' ||
      entity.ellipse ||
      (entity as any)._outerRadius !== undefined ||
      (entity as any)._centerCartographic !== undefined
    ) return 'circle';
    if (
      overlayType === 'rectangle-primitive' ||
      overlayType === 'rectangle' ||
      entity.rectangle ||
      (entity as any)._outerRectangle !== undefined
    ) return 'rectangle';
    if (overlayType === 'polygon-primitive' || entity.polygon) return 'polygon';
    if (overlayType === 'icon' || overlayType === 'marker' || entity.billboard || entity.point) return 'point';
    if (entity.polyline) return 'polyline';
    return null;
  }

  private resolveEditableControlPoints(entity: OverlayEntity, kind: OverlayEditKind): Cesium.Cartesian3[] {
    if (kind === 'point') {
      const pos = this.getEntityPosition(entity);
      return pos ? [pos] : [];
    }

    if (kind === 'polyline') {
      return this.getPolylinePositions(entity);
    }

    if (kind === 'polygon') {
      return this.getPolygonPositions(entity);
    }

    if (kind === 'rectangle') {
      const rect = this.getRectangleCoordinates(entity);
      return rect ? this.rectangleToPositions(rect, this.getRectangleHeight(entity)) : [];
    }

    if (kind === 'circle') {
      const info = this.getCircleInfo(entity);
      return info ? [info.center, info.radiusHandle] : [];
    }

    return [];
  }

  private createEditHandles(state: OverlayEditState): void {
    if (state.kind === 'polyline') {
      return this.createLinearEditHandles(state, false);
    }

    if (state.kind === 'polygon') {
      return this.createLinearEditHandles(state, true);
    }

    if (state.kind === 'rectangle') {
      return this.createRectangleEditHandles(state);
    }

    if (state.kind === 'circle') {
      return this.createCircleEditHandles(state);
    }

    state.controlPoints.forEach((position, index) => {
      const role = this.resolveHandleRole(state.kind, index);
      const style = this.resolveHandleStyle(role, state.options);
      if (!style) {
        return;
      }
      this.createEditHandleEntity(state, `${role}_${index}`, position, style, { role, index });
    });
  }

  private createRectangleEditHandles(state: OverlayEditState): void {
    const vertexStyle = this.resolveHandleStyle('vertex', state.options);
    const moveStyle = this.resolveHandleStyle('move', state.options);

    if (vertexStyle) {
      state.controlPoints.forEach((position, index) => {
        this.createEditHandleEntity(state, `vertex_${index}`, position, vertexStyle, { role: 'vertex', index });
      });
    }

    if (moveStyle) {
      const rect = this.positionsToRectangle(state.controlPoints);
      if (rect) {
        const center = this.rectangleCenterPosition(rect, this.getRectangleHeight(state.entity));
        this.createEditHandleEntity(state, 'move', center, moveStyle, { role: 'move' });
      }
    }
  }

  private createCircleEditHandles(state: OverlayEditState): void {
    const centerStyle = this.resolveHandleStyle('center', state.options);
    const radiusStyle = this.resolveHandleStyle('radius', state.options);

    const center = state.controlPoints[0];
    const radiusHandle = state.controlPoints[1];
    if (centerStyle && center) {
      this.createEditHandleEntity(state, 'center', center, centerStyle, { role: 'center', index: 0 });
    }
    if (radiusStyle && radiusHandle) {
      this.createEditHandleEntity(state, 'radius', radiusHandle, radiusStyle, { role: 'radius', index: 1 });
    }
  }

  private createLinearEditHandles(state: OverlayEditState, closed: boolean): void {
    const vertexStyle = this.resolveHandleStyle('vertex', state.options);
    const midStyle = this.resolveHandleStyle('mid', state.options);
    const rotateStyle = !closed ? this.resolveHandleStyle('rotate', state.options) : null;
    const scaleStyle = !closed ? this.resolveHandleStyle('scale', state.options) : null;

    if (!vertexStyle && !midStyle && !rotateStyle && !scaleStyle) {
      return;
    }

    if (vertexStyle) {
      state.controlPoints.forEach((position, index) => {
        this.createEditHandleEntity(state, `vertex_${index}`, position, vertexStyle, { role: 'vertex', index });
      });
    }

    if (!midStyle) {
      if (!closed) {
        const center = this.computePolylineCenterCartesian(state.controlPoints);
        const handleRadius = this.computePolylineHandleRadius(state.controlPoints, center);
        if (rotateStyle) {
          this.createEditHandleEntity(state, 'rotate', this.offsetByMeters(center, handleRadius, 0), rotateStyle, { role: 'rotate' });
        }
        if (scaleStyle) {
          this.createEditHandleEntity(state, 'scale', this.offsetByMeters(center, handleRadius, 90), scaleStyle, { role: 'scale' });
        }
      }
      return;
    }

    const edgeCount = closed
      ? state.controlPoints.length
      : state.controlPoints.length - 1;
    for (let index = 0; index < edgeCount; index++) {
      const nextIndex = closed
        ? (index + 1) % state.controlPoints.length
        : index + 1;
      const midpoint = Cesium.Cartesian3.midpoint(
        state.controlPoints[index],
        state.controlPoints[nextIndex],
        new Cesium.Cartesian3(),
      );
      this.createEditHandleEntity(state, `mid_${index}`, midpoint, midStyle, { role: 'mid', index });
    }

    if (!closed) {
      const center = this.computePolylineCenterCartesian(state.controlPoints);
      const handleRadius = this.computePolylineHandleRadius(state.controlPoints, center);
      if (rotateStyle) {
        this.createEditHandleEntity(state, 'rotate', this.offsetByMeters(center, handleRadius, 0), rotateStyle, { role: 'rotate' });
      }
      if (scaleStyle) {
        this.createEditHandleEntity(state, 'scale', this.offsetByMeters(center, handleRadius, 90), scaleStyle, { role: 'scale' });
      }
    }
  }

  private createEditHandleEntity(
    state: OverlayEditState,
    suffix: string,
    position: Cesium.Cartesian3,
    style: OverlayEditHandleStyle,
    meta: OverlayEditHandleMeta,
  ): void {
    const handle = this.viewer.entities.add({
      id: `${String(state.entity.id)}__edit_handle_${suffix}`,
      position: new Cesium.ConstantPositionProperty(position.clone()),
      point: {
        pixelSize: style.pixelSize,
        color: style.color,
        outlineColor: style.outlineColor,
        outlineWidth: style.outlineWidth,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });

    (handle as any)[OVERLAY_EDIT_HANDLE_META_KEY] = meta;
    state.handles.push(handle);
  }

  private resolveHandleStyle(role: OverlayEditHandleRole, options: OverlayEditOptions): OverlayEditHandleStyle | null {
    const handleOptions = this.resolveHandleOptions(role, options);
    if ((role === 'rotate' || role === 'scale') && handleOptions === null) {
      return null;
    }
    if (handleOptions === false) {
      return null;
    }

    const styleOptions = handleOptions && typeof handleOptions === 'object' ? handleOptions : null;
    const fallback = this.getDefaultHandleStyle(role);
    return {
      color: this.resolveHandleColor(styleOptions?.color, fallback.color),
      outlineColor: this.resolveHandleColor(styleOptions?.outlineColor, fallback.outlineColor),
      outlineWidth: typeof styleOptions?.outlineWidth === 'number' ? styleOptions.outlineWidth : fallback.outlineWidth,
      pixelSize: typeof styleOptions?.pixelSize === 'number' ? styleOptions.pixelSize : fallback.pixelSize,
    };
  }

  private resolveHandleOptions(role: OverlayEditHandleRole, options: OverlayEditOptions): OverlayEditHandleOptions | boolean | false | null {
    let config: OverlayEditHandleOptions | boolean | undefined;
    switch (role) {
      case 'point':
      case 'move':
        config = options.move;
        break;
      case 'center':
      case 'vertex':
        config = options.vertex;
        break;
      case 'radius':
      case 'mid':
        config = options.mid;
        break;
      case 'rotate':
        config = options.rotate;
        break;
      case 'scale':
        config = options.scale;
        break;
      default:
        config = options.vertex;
        break;
    }

    if (config === false) {
      return false;
    }

    if (config && typeof config === 'object' && config.enable === false) {
      return false;
    }

    if (config === true) {
      return true;
    }

    return config && typeof config === 'object' ? config : null;
  }

  private getDefaultHandleStyle(role: OverlayEditHandleRole): OverlayEditHandleStyle {
    if (role === 'point' || role === 'move') {
      return {
        color: Cesium.Color.fromCssColorString('#43a047'),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
        pixelSize: 11,
      };
    }

    if (role === 'mid' || role === 'radius') {
      return {
        color: Cesium.Color.fromCssColorString('#ec407a'),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
        pixelSize: 9,
      };
    }

    if (role === 'rotate') {
      return {
        color: Cesium.Color.fromCssColorString('#6d4c41'),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
        pixelSize: 9,
      };
    }

    if (role === 'scale') {
      return {
        color: Cesium.Color.fromCssColorString('#8e24aa'),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
        pixelSize: 9,
      };
    }

    return {
      color: Cesium.Color.fromCssColorString('#1e88e5'),
      outlineColor: Cesium.Color.WHITE,
      outlineWidth: 2,
      pixelSize: 10,
    };
  }

  private resolveHandleRole(kind: OverlayEditKind, index: number): OverlayEditHandleRole {
    if (kind === 'point') {
      return 'point';
    }

    if (kind === 'circle') {
      return index === 0 ? 'center' : 'radius';
    }

    return 'vertex';
  }

  private getEditHandleMeta(handle: Entity | null | undefined): OverlayEditHandleMeta | null {
    return (handle as any)?.[OVERLAY_EDIT_HANDLE_META_KEY] ?? null;
  }

  private rebuildEditHandles(state: OverlayEditState): void {
    state.geometryChanged = true;
    state.handles.forEach((handle) => {
      this.viewer.entities.remove(handle);
    });
    state.handles = [];
    try {
      this.createEditHandles(state);
    } catch (error) {
      try { this.stopOverlayEdit(); }
      catch (cleanupError) { console.warn('[OverlayService] edit end after handle preparation failed:', cleanupError); }
      throw error;
    }
  }

  private resolveEditHandlePosition(
    state: OverlayEditState,
    handle: Entity,
    screenPosition?: Cesium.Cartesian2,
  ): Cesium.Cartesian3 | null {
    if (screenPosition) {
      const pickedPosition = this.pickEditPosition(screenPosition);
      if (pickedPosition) {
        return pickedPosition;
      }
    }

    const value = handle.position?.getValue(Cesium.JulianDate.now());
    if (value) {
      return value.clone();
    }

    const meta = this.getEditHandleMeta(handle);
    if (meta?.role === 'mid' && typeof meta.index === 'number') {
      const start = state.controlPoints[meta.index];
      const endIndex = state.kind === 'polygon'
        ? (meta.index + 1) % state.controlPoints.length
        : meta.index + 1;
      const end = state.controlPoints[endIndex];
      if (start && end) {
        return Cesium.Cartesian3.midpoint(start, end, new Cesium.Cartesian3());
      }
    }

    return null;
  }

  private resolveHandleColor(color: Cesium.Color | string | undefined, fallback: Cesium.Color): Cesium.Color {
    if (color instanceof Cesium.Color) {
      return color;
    }

    if (typeof color === 'string') {
      try {
        return Cesium.Color.fromCssColorString(color);
      } catch {
        return fallback;
      }
    }

    return fallback;
  }

  private pickEditHandle(position: Cesium.Cartesian2): Entity | null {
    const first = this.resolvePickedEditHandle(this.viewer.scene.pick(position));
    if (first) return first;
    // With ordering paused Cesium may return a source marker before its colocated handle.
    try {
      for (const picked of this.viewer.scene.drillPick(position)) {
        const handle = this.resolvePickedEditHandle(picked);
        if (handle) return handle;
      }
    } catch { /* Native picking can be unavailable during scene transitions. */ }
    return null;
  }

  private resolvePickedEditHandle(pickedObject: any): Entity | null {
    const candidate = pickedObject?.id instanceof Cesium.Entity
      ? pickedObject.id
      : pickedObject?.primitive instanceof Cesium.Entity
        ? pickedObject.primitive
        : null;

    if (!candidate) {
      return null;
    }

    return this.overlayEditState?.handles.includes(candidate) ? candidate : null;
  }

  private pickEditPosition(position: Cesium.Cartesian2): Cesium.Cartesian3 | null {
    const ray = this.viewer.camera.getPickRay(position);
    if (ray) {
      const picked = this.viewer.scene.globe.pick(ray, this.viewer.scene);
      if (picked) {
        return picked;
      }
    }

    return this.viewer.camera.pickEllipsoid(position, this.viewer.scene.globe.ellipsoid) ?? null;
  }

  private applyDragForHandle(state: OverlayEditState, handleIndex: number, position: Cesium.Cartesian3): boolean {
    const kind = state.kind;
    if (kind === 'point') {
      state.controlPoints[0] = position.clone();
      this.applyPointPosition(state.entity, position);
      return true;
    }

    if (kind === 'polyline') {
      const meta = this.getEditHandleMeta(state.handles[handleIndex]);
      if (meta?.role === 'rotate' || meta?.role === 'scale') {
        if (!state.transformStartCenter || !state.transformStartPositions) {
          return false;
        }

        const info = this.getLocalAngleAndDistance(state.transformStartCenter, position);
        const angleDelta = info.angle - state.transformStartAngle;
        const scale = Math.max(0.2, Math.min(5, info.distance / state.transformStartDistance));
        state.controlPoints = this.applyRotateScaleToPositions(
          state.transformStartPositions,
          state.transformStartCenter,
          angleDelta,
          scale,
        );
        this.applyPolylinePositions(state.entity, state.controlPoints);
        return true;
      }

      state.controlPoints[handleIndex] = position.clone();
      this.applyPolylinePositions(state.entity, state.controlPoints);
      return true;
    }

    if (kind === 'polygon') {
      const nextControlPoints = state.controlPoints.map((point, index) => (
        index === handleIndex ? position.clone() : point.clone()
      ));
      return this.tryApplyPolygonControlPoints(state, nextControlPoints, position);
    }

    if (kind === 'rectangle') {
      const meta = this.getEditHandleMeta(state.handles[handleIndex]);
      if (meta?.role === 'move') {
        state.controlPoints = this.moveRectangleControlPoints(state.controlPoints, position, this.getRectangleHeight(state.entity));
      } else {
        state.controlPoints = this.updateRectangleControlPoints(state.controlPoints, handleIndex, position);
      }

      const rect = this.positionsToRectangle(state.controlPoints);
      if (rect) {
        this.applyRectangleCoordinates(state.entity, rect);
      }
      return true;
    }

    if (kind === 'circle') {
      const meta = this.getEditHandleMeta(state.handles[handleIndex]);
      if (meta?.role === 'center') {
        const radius = state.radiusMeters ?? this.resolveCircleRadius(state.entity, state.controlPoints);
        state.controlPoints[0] = position.clone();
        const nextRadius = Number.isFinite(radius) ? radius : this.calculateCircleRadiusMeters(position, state.controlPoints[1] ?? position);
        this.applyCircle(state.entity, position, nextRadius);
        state.radiusMeters = nextRadius;
        state.controlPoints[1] = this.circleRadiusHandlePosition(position, nextRadius);
        return true;
      }

      const center = state.controlPoints[0];
      const radius = this.calculateCircleRadiusMeters(center, position);
      state.controlPoints[1] = position.clone();
      state.radiusMeters = radius;
      this.applyCircle(state.entity, center, radius);
      return true;
    }

    return false;
  }

  private applyPositionsForEditableKind(state: OverlayEditState): void {
    if (state.kind === 'polyline') {
      this.applyPolylinePositions(state.entity, state.controlPoints);
      return;
    }

    if (state.kind === 'polygon') {
      this.applyPolygonPositions(state.entity, state.controlPoints);
    }
  }

  private syncEditHandles(state: OverlayEditState): void {
    if (state.kind === 'point') {
      if (state.handles[0]) {
        state.handles[0].position = new Cesium.ConstantPositionProperty(state.controlPoints[0].clone());
      }
      return;
    }

    if (state.kind === 'rectangle') {
      const rect = this.positionsToRectangle(state.controlPoints);
      if (!rect) {
        return;
      }
      const corners = this.rectangleToPositions(rect, this.getRectangleHeight(state.entity));
      const center = this.rectangleCenterPosition(rect, this.getRectangleHeight(state.entity));
      state.handles.forEach((handle) => {
        const meta = this.getEditHandleMeta(handle);
        if (meta?.role === 'vertex' && typeof meta.index === 'number' && corners[meta.index]) {
          handle.position = new Cesium.ConstantPositionProperty(corners[meta.index]);
          return;
        }

        if (meta?.role === 'move') {
          handle.position = new Cesium.ConstantPositionProperty(center);
        }
      });
      return;
    }

    if (state.kind === 'circle') {
      const center = state.controlPoints[0];
      const radius = state.radiusMeters ?? this.resolveCircleRadius(state.entity, state.controlPoints);
      const radiusPosition = Number.isFinite(radius)
        ? this.circleRadiusHandlePosition(center, radius)
        : null;
      state.handles.forEach((handle) => {
        const meta = this.getEditHandleMeta(handle);
        if (meta?.role === 'center') {
          handle.position = new Cesium.ConstantPositionProperty(center.clone());
          return;
        }

        if (meta?.role === 'radius' && radiusPosition) {
          handle.position = new Cesium.ConstantPositionProperty(radiusPosition);
        }
      });
      return;
    }

    if (state.kind === 'polyline') {
      const center = this.computePolylineCenterCartesian(state.controlPoints);
      const handleRadius = this.computePolylineHandleRadius(state.controlPoints, center);
      state.handles.forEach((handle) => {
        const meta = this.getEditHandleMeta(handle);
        if (!meta) {
          return;
        }

        if (meta.role === 'vertex' || meta.role === 'point') {
          const point = typeof meta.index === 'number' ? state.controlPoints[meta.index] : state.controlPoints[0];
          if (point) {
            handle.position = new Cesium.ConstantPositionProperty(point.clone());
          }
          return;
        }

        if (meta.role === 'mid' && typeof meta.index === 'number') {
          const start = state.controlPoints[meta.index];
          const end = state.controlPoints[meta.index + 1];
          if (start && end) {
            handle.position = new Cesium.ConstantPositionProperty(
              Cesium.Cartesian3.midpoint(start, end, new Cesium.Cartesian3()),
            );
          }
          return;
        }

        if (meta.role === 'rotate') {
          handle.position = new Cesium.ConstantPositionProperty(this.offsetByMeters(center, handleRadius, 0));
          return;
        }

        if (meta.role === 'scale') {
          handle.position = new Cesium.ConstantPositionProperty(this.offsetByMeters(center, handleRadius, 90));
        }
      });
      return;
    }

    state.handles.forEach((handle) => {
      const meta = this.getEditHandleMeta(handle);
      if (!meta) {
        return;
      }

      if (meta.role === 'vertex' || meta.role === 'point') {
        const point = typeof meta.index === 'number' ? state.controlPoints[meta.index] : state.controlPoints[0];
        if (point) {
          handle.position = new Cesium.ConstantPositionProperty(point.clone());
        }
        return;
      }

      if (meta.role === 'mid' && typeof meta.index === 'number') {
        const start = state.controlPoints[meta.index];
        const endIndex = state.kind === 'polygon'
          ? (meta.index + 1) % state.controlPoints.length
          : meta.index + 1;
        const end = state.controlPoints[endIndex];
        if (start && end) {
          handle.position = new Cesium.ConstantPositionProperty(
            Cesium.Cartesian3.midpoint(start, end, new Cesium.Cartesian3()),
          );
        }
      }
    });
  }

  private emitOverlayEditChange(state: OverlayEditState): void {
    this.options.onOverlayEditChange?.(state.entity);
    state.options.onOverlayEditChange?.(state.entity);
    state.options.onChange?.(state.entity);
  }

  private emitOverlayEditEnd(entity: OverlayEntity | null, editOptions: OverlayEditOptions): void {
    this.options.onOverlayEditEnd?.(entity);
    editOptions.onOverlayEditEnd?.(entity);
    editOptions.onEnd?.(entity);
  }

  private applyPointPosition(entity: OverlayEntity, position: Cesium.Cartesian3): void {
    const overlay = this.entityOverlayMap.get(entity as Entity);
    if (overlay && typeof (overlay as any).setPosition === 'function') {
      (overlay as any).setPosition(position);
      return;
    }

    entity.position = new Cesium.ConstantPositionProperty(position.clone());
  }

  private applyPolylinePositions(entity: OverlayEntity, positions: Cesium.Cartesian3[]): void {
    const overlay = this.entityOverlayMap.get(entity as Entity);
    if (overlay && typeof (overlay as any).setPositions === 'function') {
      (overlay as any).setPositions(positions.map((point) => point.clone()));
      return;
    }

    if (entity.polyline) {
      entity.polyline.positions = new Cesium.ConstantProperty(positions.map((point) => point.clone()));
    }
  }

  private applyPolygonPositions(entity: OverlayEntity, positions: Cesium.Cartesian3[]): void {
    const overlay = this.entityOverlayMap.get(entity as Entity);
    if (overlay && typeof (overlay as any).setPositions === 'function') {
      (overlay as any).setPositions(positions.map((point) => point.clone()));
      return;
    }

    if (entity.polygon) {
      entity.polygon.hierarchy = new Cesium.ConstantProperty(new Cesium.PolygonHierarchy(positions.map((point) => point.clone())));
    }
  }

  private computePolygonCenterCartesian(positions: Cesium.Cartesian3[]): Cesium.Cartesian3 {
    const centerCarto = this.computePolygonCenterCartographic(positions);
    return Cesium.Cartesian3.fromRadians(centerCarto.longitude, centerCarto.latitude, 0);
  }

  private computePolygonCenterCartographic(positions: Cesium.Cartesian3[]): Cesium.Cartographic {
    let lonSum = 0;
    let latSum = 0;
    let count = 0;

    positions.forEach((point) => {
      const carto = Cesium.Cartographic.fromCartesian(point);
      if (!carto || !Number.isFinite(carto.longitude) || !Number.isFinite(carto.latitude)) {
        return;
      }

      lonSum += carto.longitude;
      latSum += carto.latitude;
      count += 1;
    });

    const divisor = Math.max(1, count);
    return new Cesium.Cartographic(lonSum / divisor, latSum / divisor, 0);
  }

  private computePolylineCenterCartesian(positions: Cesium.Cartesian3[]): Cesium.Cartesian3 {
    return this.computePolygonCenterCartesian(positions);
  }

  private computePolylineHandleRadius(positions: Cesium.Cartesian3[], center: Cesium.Cartesian3): number {
    let maxDistance = 0;
    positions.forEach((point) => {
      const distance = this.computeSurfaceDistanceMeters(center, point);
      if (Number.isFinite(distance) && distance > maxDistance) {
        maxDistance = distance;
      }
    });

    return Math.max(20, Math.min(1000, maxDistance * 0.4));
  }

  private offsetByMeters(center: Cesium.Cartesian3, meters: number, bearingDeg: number): Cesium.Cartesian3 {
    const carto = Cesium.Cartographic.fromCartesian(center);
    if (!carto) {
      return center.clone();
    }

    const earthRadius = 6378137.0;
    const bearing = Cesium.Math.toRadians(bearingDeg);
    const deltaLatitude = (meters * Math.cos(bearing)) / earthRadius;
    const deltaLongitude = (meters * Math.sin(bearing)) / (earthRadius * Math.max(Math.cos(carto.latitude), 1e-6));
    return Cesium.Cartesian3.fromRadians(
      carto.longitude + deltaLongitude,
      carto.latitude + deltaLatitude,
      carto.height ?? 0,
    );
  }

  private computeSurfaceDistanceMeters(a: Cesium.Cartesian3, b: Cesium.Cartesian3): number {
    try {
      const geodesic = new Cesium.EllipsoidGeodesic(
        Cesium.Cartographic.fromCartesian(a),
        Cesium.Cartographic.fromCartesian(b),
      );
      return Number.isFinite(geodesic.surfaceDistance) ? geodesic.surfaceDistance : Cesium.Cartesian3.distance(a, b);
    } catch {
      return Cesium.Cartesian3.distance(a, b);
    }
  }

  private getLocalAngleAndDistance(center: Cesium.Cartesian3, world: Cesium.Cartesian3): { angle: number; distance: number } {
    const enu = Cesium.Transforms.eastNorthUpToFixedFrame(center);
    const inv = Cesium.Matrix4.inverse(enu, new Cesium.Matrix4());
    const local = Cesium.Matrix4.multiplyByPoint(inv, world, new Cesium.Cartesian3());
    return {
      angle: Math.atan2(local.y, local.x),
      distance: Math.sqrt((local.x * local.x) + (local.y * local.y)),
    };
  }

  private applyRotateScaleToPositions(
    positions: Cesium.Cartesian3[],
    center: Cesium.Cartesian3,
    angleDelta: number,
    scale: number,
  ): Cesium.Cartesian3[] {
    const enu = Cesium.Transforms.eastNorthUpToFixedFrame(center);
    const inv = Cesium.Matrix4.inverse(enu, new Cesium.Matrix4());
    const cosA = Math.cos(angleDelta);
    const sinA = Math.sin(angleDelta);

    return positions.map((point) => {
      const local = Cesium.Matrix4.multiplyByPoint(inv, point, new Cesium.Cartesian3());
      const scaledX = local.x * scale;
      const scaledY = local.y * scale;
      const rotatedX = scaledX * cosA - scaledY * sinA;
      const rotatedY = scaledX * sinA + scaledY * cosA;
      return Cesium.Matrix4.multiplyByPoint(
        enu,
        new Cesium.Cartesian3(rotatedX, rotatedY, local.z),
        new Cesium.Cartesian3(),
      );
    });
  }

  private tryApplyPolygonControlPoints(
    state: OverlayEditState,
    nextControlPoints: Cesium.Cartesian3[],
    hintPosition?: Cesium.Cartesian3 | null,
  ): boolean {
    if (this.wouldSelfIntersectPolygon(nextControlPoints)) {
      this.showPolygonNoIntersectionHint(hintPosition ?? nextControlPoints.at(-1) ?? null);
      return false;
    }

    state.controlPoints = nextControlPoints.map((point) => point.clone());
    this.clearPolygonNoIntersectionHint();
    this.applyPolygonPositions(state.entity, state.controlPoints);
    return true;
  }

  private applyRectangleCoordinates(entity: OverlayEntity, rect: Cesium.Rectangle): void {
    const overlay = this.entityOverlayMap.get(entity as Entity);
    if (overlay && typeof (overlay as any).setCoordinates === 'function') {
      (overlay as any).setCoordinates(Cesium.Rectangle.clone(rect));
      return;
    }

    if (entity.rectangle) {
      entity.rectangle.coordinates = new Cesium.ConstantProperty(Cesium.Rectangle.clone(rect));
      return;
    }

    if (entity.polygon) {
      const positions = this.rectangleToPositions(rect, this.getRectangleHeight(entity));
      entity.polygon.hierarchy = new Cesium.ConstantProperty(new Cesium.PolygonHierarchy(positions));
    }
  }

  private applyCircle(entity: OverlayEntity, center: Cesium.Cartesian3, radiusMeters: number): void {
    const overlay = this.entityOverlayMap.get(entity as Entity);
    if (overlay) {
      if (typeof (overlay as any).setPosition === 'function') {
        (overlay as any).setPosition(center.clone());
      } else {
        entity.position = new Cesium.ConstantPositionProperty(center.clone());
      }

      if (typeof (overlay as any).setRadius === 'function') {
        (overlay as any).setRadius(radiusMeters);
        return;
      }
    }

    const centerCarto = Cesium.Cartographic.fromCartesian(center);
    if (!centerCarto) {
      return;
    }

    if (entity.ellipse) {
      entity.position = new Cesium.ConstantPositionProperty(center.clone());
      entity.ellipse.semiMajorAxis = new Cesium.ConstantProperty(radiusMeters);
      entity.ellipse.semiMinorAxis = new Cesium.ConstantProperty(radiusMeters);
      return;
    }

    if ((entity as any)._outerRadius !== undefined) {
      (entity as any)._outerRadius = radiusMeters;
      (entity as any)._centerCartographic = new Cesium.Cartographic(centerCarto.longitude, centerCarto.latitude, centerCarto.height ?? 0);
    }
  }

  private getEntityPosition(entity: OverlayEntity): Cesium.Cartesian3 | null {
    if (entity.position) {
      const value = entity.position.getValue(Cesium.JulianDate.now());
      if (value) {
        return value.clone();
      }
    }

    const primitiveCenter = (entity as any)._centerCartographic;
    if (
      primitiveCenter
      && Number.isFinite(primitiveCenter.longitude)
      && Number.isFinite(primitiveCenter.latitude)
    ) {
      return Cesium.Cartesian3.fromRadians(
        primitiveCenter.longitude,
        primitiveCenter.latitude,
        Number.isFinite(primitiveCenter.height) ? primitiveCenter.height : 0,
      );
    }

    const innerEntityPosition = (entity as any)._innerEntity?.position?.getValue?.(Cesium.JulianDate.now());
    if (innerEntityPosition) {
      return innerEntityPosition.clone();
    }

    return null;
  }

  private getPolylinePositions(entity: OverlayEntity): Cesium.Cartesian3[] {
    if (entity.polyline?.positions) {
      const value = entity.polyline.positions.getValue(Cesium.JulianDate.now());
      if (Array.isArray(value)) {
        return value.map((point) => point.clone());
      }
    }

    return [];
  }

  private getPolygonPositions(entity: OverlayEntity): Cesium.Cartesian3[] {
    if ((entity as any)._overlayType === 'polygon-primitive') {
      const outline = (entity as any)._primitiveOutlinePositions as Cesium.Cartesian3[] | undefined;
      if (Array.isArray(outline) && outline.length > 0) {
        const points = outline.length > 1 && Cesium.Cartesian3.equals(outline[0], outline[outline.length - 1])
          ? outline.slice(0, -1)
          : outline.slice();
        return points.map((point) => point.clone());
      }
    }

    if (entity.polygon?.hierarchy) {
      const value = entity.polygon.hierarchy.getValue(Cesium.JulianDate.now());
      const positions = Array.isArray(value) ? value : value?.positions;
      if (Array.isArray(positions)) {
        return positions.map((point) => point.clone());
      }
    }

    return [];
  }

  private wouldSelfIntersectPolygon(positions: Cesium.Cartesian3[]): boolean {
    return isClosedPolygonSelfIntersecting(positions);
  }

  private getRectangleCoordinates(entity: OverlayEntity): Cesium.Rectangle | null {
    if (entity.rectangle?.coordinates) {
      const rect = entity.rectangle.coordinates.getValue(Cesium.JulianDate.now());
      if (rect) {
        return Cesium.Rectangle.clone(rect);
      }
    }

    if ((entity as any)._outerRectangle) {
      return Cesium.Rectangle.clone((entity as any)._outerRectangle);
    }

    return null;
  }

  private getRectangleHeight(entity: OverlayEntity): number {
    if (entity.rectangle && (entity.rectangle as any).height !== undefined) {
      const height = (entity.rectangle as any).height.getValue?.(Cesium.JulianDate.now());
      return Number.isFinite(height) ? Number(height) : 0;
    }

    return 0;
  }

  private resolveCircleRadius(entity: OverlayEntity, controlPoints: Cesium.Cartesian3[]): number {
    if (controlPoints.length >= 2) {
      return this.calculateCircleRadiusMeters(controlPoints[0], controlPoints[1]);
    }

    if (entity.ellipse?.semiMajorAxis) {
      const radius = entity.ellipse.semiMajorAxis.getValue(Cesium.JulianDate.now());
      if (Number.isFinite(radius)) {
        return Number(radius);
      }
    }

    const root: any = entity as any;
    if (Number.isFinite(root._outerRadius)) {
      return Number(root._outerRadius);
    }

    return 0;
  }

  private getCircleInfo(entity: OverlayEntity): { center: Cesium.Cartesian3; radiusHandle: Cesium.Cartesian3 } | null {
    const center = this.getEntityPosition(entity);
    if (!center) {
      return null;
    }

    const radius = this.resolveCircleRadius(entity, [center]);
    if (!(radius > 0)) {
      return null;
    }

    return {
      center,
      radiusHandle: this.circleRadiusHandlePosition(center, radius),
    };
  }

  private calculateCircleRadiusMeters(center: Cesium.Cartesian3, edge: Cesium.Cartesian3): number {
    const centerCarto = Cesium.Cartographic.fromCartesian(center);
    const edgeCarto = Cesium.Cartographic.fromCartesian(edge);
    if (!centerCarto || !edgeCarto) {
      return 0;
    }

    const earthRadius = 6378137.0;
    const deltaLatitude = edgeCarto.latitude - centerCarto.latitude;
    const deltaLongitude = edgeCarto.longitude - centerCarto.longitude;
    const a = Math.sin(deltaLatitude / 2) * Math.sin(deltaLatitude / 2)
      + Math.cos(centerCarto.latitude) * Math.cos(edgeCarto.latitude)
      * Math.sin(deltaLongitude / 2) * Math.sin(deltaLongitude / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return earthRadius * c;
  }

  private circleRadiusHandlePosition(center: Cesium.Cartesian3, radiusMeters: number): Cesium.Cartesian3 {
    const carto = Cesium.Cartographic.fromCartesian(center);
    if (!carto) {
      return center.clone();
    }

    const R = 6378137.0;
    const dLon = Math.max(0, radiusMeters) / (R * Math.max(Math.cos(carto.latitude), 1e-6));
    return Cesium.Cartesian3.fromRadians(carto.longitude + dLon, carto.latitude, carto.height ?? 0);
  }

  private rectangleToPositions(rect: Cesium.Rectangle, heightMeters: number): Cesium.Cartesian3[] {
    return [
      Cesium.Cartesian3.fromRadians(rect.west, rect.south, heightMeters),
      Cesium.Cartesian3.fromRadians(rect.east, rect.south, heightMeters),
      Cesium.Cartesian3.fromRadians(rect.east, rect.north, heightMeters),
      Cesium.Cartesian3.fromRadians(rect.west, rect.north, heightMeters),
    ];
  }

  private rectangleCenterPosition(rect: Cesium.Rectangle, heightMeters: number): Cesium.Cartesian3 {
    return Cesium.Cartesian3.fromRadians(
      (rect.west + rect.east) / 2,
      (rect.south + rect.north) / 2,
      heightMeters,
    );
  }

  private moveRectangleControlPoints(
    controlPoints: Cesium.Cartesian3[],
    targetCenter: Cesium.Cartesian3,
    currentHeight: number,
  ): Cesium.Cartesian3[] {
    if (controlPoints.length < 4) {
      return controlPoints.map((point) => point.clone());
    }

    const currentRect = this.positionsToRectangle(controlPoints);
    if (!currentRect) {
      return controlPoints.map((point) => point.clone());
    }

    const currentCenter = this.rectangleCenterPosition(currentRect, currentHeight);
    const currentCarto = Cesium.Cartographic.fromCartesian(currentCenter);
    const targetCarto = Cesium.Cartographic.fromCartesian(targetCenter);
    if (!currentCarto || !targetCarto) {
      return controlPoints.map((point) => point.clone());
    }

    const deltaLon = targetCarto.longitude - currentCarto.longitude;
    const deltaLat = targetCarto.latitude - currentCarto.latitude;
    const deltaHeight = (targetCarto.height ?? 0) - (currentCarto.height ?? 0);

    return controlPoints.map((point) => {
      const carto = Cesium.Cartographic.fromCartesian(point);
      if (!carto) {
        return point.clone();
      }
      return Cesium.Cartesian3.fromRadians(
        carto.longitude + deltaLon,
        carto.latitude + deltaLat,
        (carto.height ?? 0) + deltaHeight,
      );
    });
  }

  private updateRectangleControlPoints(
    controlPoints: Cesium.Cartesian3[],
    handleIndex: number,
    position: Cesium.Cartesian3,
  ): Cesium.Cartesian3[] {
    if (controlPoints.length < 4) {
      return controlPoints.map((point, index) => (index === handleIndex ? position.clone() : point.clone()));
    }

    const oppositeIndex = (handleIndex + 2) % 4;
    const opposite = controlPoints[oppositeIndex];
    const draggedCarto = Cesium.Cartographic.fromCartesian(position);
    const oppositeCarto = Cesium.Cartographic.fromCartesian(opposite);
    if (!draggedCarto || !oppositeCarto) {
      return controlPoints.map((point, index) => (index === handleIndex ? position.clone() : point.clone()));
    }

    const west = Math.min(oppositeCarto.longitude, draggedCarto.longitude);
    const east = Math.max(oppositeCarto.longitude, draggedCarto.longitude);
    const south = Math.min(oppositeCarto.latitude, draggedCarto.latitude);
    const north = Math.max(oppositeCarto.latitude, draggedCarto.latitude);
    const height = draggedCarto.height ?? oppositeCarto.height ?? 0;

    return [
      Cesium.Cartesian3.fromRadians(west, south, height),
      Cesium.Cartesian3.fromRadians(east, south, height),
      Cesium.Cartesian3.fromRadians(east, north, height),
      Cesium.Cartesian3.fromRadians(west, north, height),
    ];
  }

  private positionsToRectangle(positions: Cesium.Cartesian3[]): Cesium.Rectangle | null {
    if (positions.length < 2) {
      return null;
    }

    const cartographics = positions
      .map((position) => Cesium.Cartographic.fromCartesian(position))
      .filter((item): item is Cesium.Cartographic => !!item);

    if (cartographics.length < 2) {
      return null;
    }

    const west = Math.min(...cartographics.map((item) => item.longitude));
    const east = Math.max(...cartographics.map((item) => item.longitude));
    const south = Math.min(...cartographics.map((item) => item.latitude));
    const north = Math.max(...cartographics.map((item) => item.latitude));
    return new Cesium.Rectangle(west, south, east, north);
  }

  private getPolygonNoIntersectionHintStyle(): ResolvedMeasurementLabelStyle {
    return {
      ...resolveLabelStyle(resolveMeasurementTheme(), 'hintBubble'),
      textColor: Cesium.Color.RED,
    };
  }

  private getPolygonNoIntersectionHintController(): DrawHintController {
    if (!this.polygonSelfIntersectionHintController) {
      this.polygonSelfIntersectionHintController = new DrawHintController(this.viewer);
    }

    return this.polygonSelfIntersectionHintController;
  }

  private showPolygonNoIntersectionHint(position?: Cesium.Cartesian3 | null): void {
    if (!position) {
      return;
    }

    const text = i18n.t('draw.hint.polygon_no_intersection');
    const style = this.getPolygonNoIntersectionHintStyle();
    const controller = this.getPolygonNoIntersectionHintController();

    if (!this.polygonSelfIntersectionHintEntity) {
      this.polygonSelfIntersectionHintEntity = controller.show(position, text, style);
    } else {
      controller.update(this.polygonSelfIntersectionHintEntity, position, text, style);
    }

    this.viewer.scene.requestRender();
  }

  private clearPolygonNoIntersectionHint(): void {
    if (!this.polygonSelfIntersectionHintEntity) {
      return;
    }

    this.polygonSelfIntersectionHintEntity = this.getPolygonNoIntersectionHintController().remove(
      this.polygonSelfIntersectionHintEntity,
    );
  }

  private normalizePositiveInteger(value: number | undefined, fallback: number): number {
    return Number.isFinite(value) && value! > 0 ? Math.max(1, Math.floor(value!)) : fallback;
  }

  private normalizeNonNegativeNumber(value: number | undefined, fallback: number): number {
    return Number.isFinite(value) && value! >= 0 ? value! : fallback;
  }

  /**
   * 安装 Hover 处理器
   */
  private setupHoverHandler(): void {
    this.hoverHandler = new Cesium.ScreenSpaceEventHandler(this.viewer.scene.canvas);

    this.hoverHandler.setInputAction((movement: Cesium.ScreenSpaceEventHandler.MotionEvent) => {
      if (!movement.endPosition) {
        this.handleCanvasPointerLeave();
        return;
      }

      const nextPosition = this.cloneWindowPosition(movement.endPosition);
      if (!this.isHoverInteractionAvailable()) {
        this.lastHoverPosition = nextPosition;
        this.pendingHoverPosition = null;
        this.clearHoverTargets();
        return;
      }

      this.pendingHoverPosition = nextPosition;
      if (this.pendingHoverRaf !== null) {
        return;
      }

      this.pendingHoverRaf = globalThis.requestAnimationFrame(() => {
        this.pendingHoverRaf = null;

        const pickPosition = this.pendingHoverPosition;
        this.pendingHoverPosition = null;
        if (!this.isHoverInteractionAvailable()) {
          this.clearHoverTargets();
          return;
        }
        if (!pickPosition) {
          this.clearHoverTargets();
          return;
        }
        this.updateHoverAtPosition(pickPosition, true);
      });
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    const onPointerLeave = () => {
      this.handleCanvasPointerLeave();
    };
    this.removeCanvasPointerLeaveListener?.();
    this.viewer.scene.canvas.addEventListener('mouseleave', onPointerLeave);
    this.removeCanvasPointerLeaveListener = () => {
      this.viewer.scene.canvas.removeEventListener('mouseleave', onPointerLeave);
    };
  }

  /**
   * 安装点击处理器
   */
  private setupClickHandler(): void {
    const viewer = this.viewer;
    const shared = OverlayService.viewerInteractions.get(viewer);
    if (shared) {
      shared.services.add(this);
      return;
    }
    const services = new Set([this]);
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    OverlayService.viewerInteractions.set(viewer, { services, handler });
    handler.setInputAction((click: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      if (getOrderingPause(viewer).paused) return;
      const layers = findTenSlotOrdering(viewer);
      if (layers?.hasRegistrations()) {
        const service = services.values().next().value!;
        const result = service.pickLayerOverlays(layers, click.position, 'click');
        const winner = result.candidates[0]?.root as OverlayEntity | undefined;
        for (const service of [...services]) {
          if (!services.has(service)) continue;
          service.emitOrderedClick({ ...result, status: service.withOwnedLegacyStatus(result.status) }, click.position);
          service.selectPointerTarget(() => winner);
        }
      } else {
        for (const service of [...services]) {
          if (services.has(service)) service.handleLegacyPointerClick(click.position);
        }
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  }

  private handleLegacyPointerClick(position: Cesium.Cartesian2): void {
    const result = this.ordering?.pickOverlays(position);
    if (result) this.emitOrderedClick(result, position);
    this.selectPointerTarget(() => result ? result.candidates[0]?.root as OverlayEntity | undefined : this.pickOverlayEntity(position, 'click'));
  }

  private emitOrderedClick(result: ReturnType<OverlayOrderingSession['pickOverlays']>, position: Cesium.Cartesian2): void {
    this.layerClickListeners.forEach(listener => {
      try {
        listener({
          ...result, position, candidates: result.candidates.map(entry => ({
            ...entry, interaction: entry.interaction && { ...entry.interaction },
          })),
        });
      } catch (error) {
        console.warn('[OverlayService] ordering click listener failed:', error);
      }
    });
  }

  private selectPointerTarget(resolveTarget: () => OverlayEntity | null | undefined): void {
    if (!this.isPointerSelectionInteractionAvailable()) return;
    const now = Date.now();
    if (now - this.lastClickPickAt < this.picking.clickDebounceMs) return;
    this.lastClickPickAt = now;
    const winner = resolveTarget();
    this.handlePointerSelectionClick(winner && this.entityOverlayMap.has(winner) ? winner : null);
  }

  private bindOverlayEntities(id: string, overlay: OverlayInstance): void {
    const binding = {
      id,
      members: [] as readonly Entity[],
      unsubscribe: () => {},
      detachers: new Map<Entity, () => void>(),
      pickIds: [] as readonly string[],
    };
    this.membershipBindings.set(overlay, binding);
    this.orderedDetachers?.set(id, () => {
      binding.detachers.forEach((detach) => detach());
      binding.detachers.clear();
    });
    binding.unsubscribe = overlay.onMembersChanged(() => {
      if (overlay.isDestroyed()) {
        this.clearSelectionForOverlay(id, 'removed');
        this.clearOverlayHighlightState(overlay);
        this.unregisterOverlay(id);
      } else {
        this.syncOverlayEntities(overlay);
      }
    });
    this.syncOverlayEntities(overlay);
  }

  private syncOverlayEntities(overlay: OverlayInstance): void {
    const binding = this.membershipBindings.get(overlay)!;
    const rootEntity = overlay.getEntity() as OverlayEntity;
    const entities = overlay.getMembers();
    const addedMembers = entities.filter(entity => entity !== rootEntity && !binding.members.includes(entity));
    const removedMembers = binding.members.filter(entity => !entities.includes(entity));
    const configuration = this.ordering?.entries.find((entry) => entry.entity === rootEntity)
      ?? rootEntity._orderingOptions;
    const addedDetachers = new Map<Entity, () => void>();
    try {
      if (this.ordering && configuration && !this.layerDetachers.has(binding.id)) {
        entities.forEach((entity) => {
          if (!binding.detachers.has(entity)) {
            addedDetachers.set(entity, this.ordering!.attachOrderedEntity(entity, {
              ...configuration, root: rootEntity,
            }));
          }
        });
      }
    } catch (error) {
      addedDetachers.forEach((detach) => detach());
      throw error;
    }
    addedDetachers.forEach((detach, entity) => binding.detachers.set(entity, detach));
    binding.members.forEach((entity) => {
      if (!entities.includes(entity)) {
        binding.detachers.get(entity)?.();
        binding.detachers.delete(entity);
        this.entityOverlayMap.delete(entity);
        delete (entity as OverlayEntity)._overlayId;
      }
    });
    entities.forEach((entity) => {
      this.entityOverlayMap.set(entity, overlay);
      (entity as OverlayEntity)._overlayId = rootEntity.id;
    });
    binding.members = entities;
    this.unbindOverlayPickIds(overlay, binding.pickIds);
    binding.pickIds = overlay.getPickIds(binding.id);
    binding.pickIds.forEach((pickId) => {
      const owners = this.pickIdOverlayMap.get(pickId) ?? new Set<OverlayInstance>();
      owners.add(overlay);
      this.pickIdOverlayMap.set(pickId, owners);
    });
    rootEntity._highlightEntities = [...entities];
    if ((overlay instanceof Circle || overlay instanceof Rectangle) && rootEntity._orderingOptions) {
      const cached = this.highlightCache.get(rootEntity);
      if (cached && ((rootEntity.polygon && !cached.polygon) || (rootEntity.ellipse && !cached.ellipse)
        || (rootEntity.rectangle && !cached.rectangle))) {
        this.highlightCache.delete(rootEntity);
        const highlight = this.resolveActiveHighlightOptions(rootEntity);
        if (highlight) this.applyEntityHighlight(rootEntity, highlight);
      }
    }
    if ((overlay instanceof Polygon || overlay instanceof Circle || overlay instanceof Rectangle || overlay instanceof Ring) && rootEntity._orderingOptions) {
      // A replacement border joins the current state through the same kernel
      // as pointer/API selection, retaining its own unhighlighted style cache.
      this.clickHighlightTargets = this.clickHighlightTargets.filter(entity => !removedMembers.includes(entity));
      this.hoverHighlightTargets = this.hoverHighlightTargets.filter(entity => !removedMembers.includes(entity));
      addedMembers.forEach(entity => {
        const click = !!rootEntity._highlightState?.click;
        const hover = !!rootEntity._highlightState?.hover && !!(entity as OverlayEntity)._hoverHighlight;
        this.setEntityHighlight(entity as OverlayEntity, 'click', click);
        this.setEntityHighlight(entity as OverlayEntity, 'hover', hover);
        if (click) this.clickHighlightTargets.push(entity);
        if (hover) this.hoverHighlightTargets.push(entity);
      });
    }
  }

  private unbindOverlayEntities(overlay: OverlayInstance): void {
    const binding = this.membershipBindings?.get(overlay);
    binding?.unsubscribe();
    if (binding) this.unbindOverlayPickIds(overlay, binding.pickIds);
    binding?.members.forEach((entity) => {
      this.entityOverlayMap.delete(entity);
      delete (entity as OverlayEntity)._overlayId;
    });
    this.membershipBindings?.delete(overlay);
  }

  private unbindOverlayPickIds(overlay: OverlayInstance, pickIds: readonly string[]): void {
    pickIds.forEach((pickId) => {
      const owners = this.pickIdOverlayMap.get(pickId);
      owners?.delete(overlay);
      if (!owners?.size) this.pickIdOverlayMap.delete(pickId);
    });
  }

  private collectOverlayEntities(rootEntity: OverlayEntity): Entity[] {
    const overlay = this.entityOverlayMap.get(rootEntity);
    return [...((overlay && this.membershipBindings?.get(overlay)?.members) ?? [rootEntity])];
  }

  private pickOverlayEntity(
    windowPosition: Cesium.Cartesian2,
    reason: 'click' | 'hover',
  ): OverlayEntity | null {
    if (getOrderingPause(this.viewer).paused) return null;
    const layers = findTenSlotOrdering(this.viewer);
    if (layers?.hasRegistrations()) {
      const first = this.pickLayerOverlays(layers, windowPosition, reason).candidates[0]?.root as OverlayEntity | undefined;
      return first && this.entityOverlayMap.has(first) ? first : null;
    }
    if (this.ordering) {
      const root = this.ordering.pickOverlays(windowPosition).candidates[0]?.root as OverlayEntity | undefined;
      if (!root || !this.entityOverlayMap.has(root)) return null;
      return (reason === 'hover' ? !!root._hoverHighlight : this.isOverlaySelectable(root)) ? root : null;
    }
    const pickedObjects = this.safeDrillPick(windowPosition);
    const candidates = resolveOverlayPickCandidates(pickedObjects, {
      reason,
      resolveRoot: (pickedObject) => this.resolvePickedOverlayRoot(pickedObject),
      isEligible: ({ root }, pickReason) => {
        if (root.show === false) {
          return false;
        }

        if (pickReason === 'hover') {
          return !!root._hoverHighlight;
        }

        return this.isOverlaySelectable(root);
      },
    });

    return candidates[0]?.root ?? null;
  }

  private pickLayerOverlays(layers: NonNullable<ReturnType<typeof findTenSlotOrdering>>,
    position: Cesium.Cartesian2, reason: 'click' | 'hover'): OrderedOverlayPick {
    const legacyOrdering = findLegacyOrdering(this.viewer);
    const status = layers.status();
    if (status.reason === 'suspended') return { candidates: [], completeness: 'native-limited' as const, status };
    const services = OverlayService.viewerInteractions.get(this.viewer)?.services ?? [this];
    const owners = [...services];
    const candidates = layers.pick(position, reason);
    const legacy = legacyOrdering?.pick(position);
    const legacyRegistered = new Set(Array.from(legacyOrdering?.registrations.values() ?? [], ({ entry }) => entry.root));
    const qualifiedLegacy = (legacy?.candidates ?? []).filter(({ root }) => {
      const source = root as OverlayEntity;
      const owner = owners.find(service => service.entityOverlayMap.has(root));
      return source.isShowing && source.isAvailable(this.viewer.clock.currentTime)
        && (reason === 'hover' ? !!source._hoverHighlight : !owner || owner.isOverlaySelectable(source));
    });
    // Use each owner's original pick footprint and limit for its native candidates.
    const picksByFootprint = new Map<string, ReturnType<OverlayService['safeDrillPick']>>();
    const nativePicks = owners.flatMap(service => {
      const { drillLimit, pickWidth, pickHeight } = service.picking;
      const footprint = `${drillLimit}/${pickWidth}/${pickHeight}`;
      const picks = picksByFootprint.get(footprint) ?? service.safeDrillPick(position);
      picksByFootprint.set(footprint, picks);
      return picks.flatMap((picked, rank) => {
        const resolved = service.resolvePickedOverlayRoot(picked);
        return resolved ? [{ resolved, rank }] : [];
      });
    }).sort((left, right) => left.rank - right.rank);
    const native = resolveOverlayPickCandidates(nativePicks, {
      reason,
      resolveRoot: pick => pick.resolved,
      isEligible: ({ root }, reason) => root.isShowing && root.isAvailable(this.viewer.clock.currentTime)
        && (reason === 'hover' ? !!root._hoverHighlight : this.isOverlaySelectable(root)),
    }).filter(candidate => !legacyRegistered.has(candidate.root)).map(candidate => ({
      root: candidate.root, entity: candidate.root,
      pickPriority: candidate.pickPriority, orderIndex: candidate.creationOrder,
    }));
    const previous = [...qualifiedLegacy, ...native];
    return {
      candidates: [...candidates, ...previous.filter(entry => !layers.hasRoot(entry.root))],
      completeness: 'native-limited' as const,
      status,
    };
  }

  private safeDrillPick(windowPosition: Cesium.Cartesian2): any[] {
    try {
      const picks = this.viewer.scene.drillPick(
        windowPosition,
        this.picking.drillLimit,
        this.picking.pickWidth,
        this.picking.pickHeight,
      );
      return Array.isArray(picks) ? picks : [];
    } catch {
      return [];
    }
  }

  private resolvePickedOverlayRoot(pickedObject: any): {
    overlayId: string;
    root: OverlayEntity;
    pickPriority: number;
    creationOrder: number;
  } | null {
    const root = this.resolvePickedOverlayEntity(pickedObject);
    if (!root || typeof root.id !== 'string') {
      return null;
    }

    const overlayId = String(root.id);
    const creationOrder = this.creationOrderById.get(overlayId);
    if (creationOrder === undefined) {
      return null;
    }

    return {
      overlayId,
      root,
      pickPriority: Number.isFinite(root._pickPriority) ? root._pickPriority! : 0,
      creationOrder,
    };
  }

  private resolvePickedOverlayEntity(pickedObject: any): OverlayEntity | null {
    const candidate = pickedObject?.id instanceof Cesium.Entity
      ? pickedObject.id
      : pickedObject?.primitive instanceof Cesium.Entity
        ? pickedObject.primitive
        : null;

    if (candidate) {
      const overlay = this.entityOverlayMap.get(candidate);
      if (!overlay) {
        return null;
      }

      return overlay.getEntity() as OverlayEntity;
    }

    const pickId = pickedObject?.id;
    if (typeof pickId === 'string' || typeof pickId === 'number') {
      const normalized = this.resolveOverlayByPickId(pickId);
      return normalized;
    }

    const primitiveId = pickedObject?.primitive?.id;
    if (typeof primitiveId === 'string' || typeof primitiveId === 'number') {
      return this.resolveOverlayByPickId(primitiveId);
    }

    return null;
  }

  private resolveOverlayByPickId(raw: string | number): OverlayEntity | null {
    const id = String(raw);
    const direct = this.overlays.get(id);
    if (direct) {
      return direct.getEntity() as OverlayEntity;
    }

    const overlay = this.pickIdOverlayMap.get(id)?.values().next().value;
    return overlay?.getEntity() as OverlayEntity ?? null;
  }

  private resolveOverlayEntity(entityOrId: OverlayEntity | Entity | string): OverlayEntity | null {
    if (typeof entityOrId === 'string') {
      return this.getOverlay(entityOrId)?.getEntity() as OverlayEntity | null;
    }

    const mappedOverlay = this.entityOverlayMap.get(entityOrId as Entity);
    if (mappedOverlay) {
      return mappedOverlay.getEntity() as OverlayEntity;
    }

    const overlayId = (entityOrId as OverlayEntity)._overlayId;
    if (typeof overlayId === 'string') {
      const rootOverlay = this.overlays.get(overlayId);
      if (rootOverlay) {
        return rootOverlay.getEntity() as OverlayEntity;
      }
    }

    if (typeof entityOrId.id === 'string') {
      const rootOverlay = this.overlays.get(String(entityOrId.id));
      if (rootOverlay) {
        return rootOverlay.getEntity() as OverlayEntity;
      }
    }

    return entityOrId as OverlayEntity;
  }

  private isOverlaySelectable(entity: OverlayEntity): boolean {
    if (entity._selectable !== undefined) {
      return entity._selectable;
    }

    return !!entity._selectableInferred;
  }

  private isSelectionOwnedByEditTarget(entity: OverlayEntity): boolean {
    return !!this.overlayEditState && String(this.overlayEditState.entity.id) === String(entity.id);
  }

  private isHoverInteractionAvailable(): boolean {
    return this.hoverEnabled && !this.drawInteractionActive && !this.cameraHoverSuspended && !this.overlayEditState;
  }

  private isPointerSelectionInteractionAvailable(): boolean {
    return (
      this.picking.enabled &&
      this.picking.selection &&
      this.selectionEnabled &&
      !this.drawInteractionActive &&
      !this.overlayEditState
    );
  }

  private cancelPendingHoverFrame(): void {
    if (this.pendingHoverRaf !== null) {
      globalThis.cancelAnimationFrame?.(this.pendingHoverRaf);
      this.pendingHoverRaf = null;
    }
  }

  private cloneWindowPosition(position: Cesium.Cartesian2): Cesium.Cartesian2 {
    return {
      x: position.x,
      y: position.y,
    } as Cesium.Cartesian2;
  }

  private getLatestHoverPosition(): Cesium.Cartesian2 | null {
    if (this.pendingHoverPosition) {
      return this.cloneWindowPosition(this.pendingHoverPosition);
    }

    if (this.lastHoverPosition) {
      return this.cloneWindowPosition(this.lastHoverPosition);
    }

    return null;
  }

  private clearHoverTargets(forgetPosition: boolean = false): void {
    this.setHighlightTargets(this.hoverHighlightTargets, 'hover', false);
    this.hoverHighlightTargets = [];

    if (forgetPosition) {
      this.pendingHoverPosition = null;
      this.lastHoverPosition = null;
    }
  }

  private resumeHoverAfterInteractionPause(): void {
    if (!this.isHoverInteractionAvailable()) {
      return;
    }

    this.refreshHover();
  }

  private activateSelectionForOverlayEdit(entity: OverlayEntity): void {
    this.cancelPendingHoverFrame();
    this.clearHoverTargets();
    this.commitSelection(entity, 'edit-start');
  }

  private setupCameraHoverLifecycle(): void {
    const moveStart = (this.viewer.camera?.moveStart as { addEventListener?: (listener: () => void) => (() => void) | void })?.addEventListener;
    if (typeof moveStart === 'function') {
      this.removeCameraMoveStartListener = moveStart.call(this.viewer.camera.moveStart, () => {
        this.handleCameraMoveStart();
      }) ?? null;
    }

    const moveEnd = (this.viewer.camera?.moveEnd as { addEventListener?: (listener: () => void) => (() => void) | void })?.addEventListener;
    if (typeof moveEnd === 'function') {
      this.removeCameraMoveEndListener = moveEnd.call(this.viewer.camera.moveEnd, () => {
        this.handleCameraMoveEnd();
      }) ?? null;
    }
  }

  private handleCameraMoveStart(): void {
    this.cameraHoverSuspended = true;
    this.cancelPendingHoverFrame();
    this.clearHoverTargets();
  }

  private handleCameraMoveEnd(): void {
    if (!this.cameraHoverSuspended) {
      return;
    }

    this.cameraHoverSuspended = false;
    this.resumeHoverAfterInteractionPause();
  }

  private handleCanvasPointerLeave(): void {
    this.cancelPendingHoverFrame();
    this.clearHoverTargets(true);
  }

  private updateHoverAtPosition(
    pickPosition: Cesium.Cartesian2,
    respectGovernor: boolean,
  ): boolean {
    this.lastHoverPosition = this.cloneWindowPosition(pickPosition);

    if (respectGovernor && !this.pickGovernor.shouldPick('hover', pickPosition)) {
      return false;
    }

    const overlayEntity = this.pickOverlayEntity(pickPosition, 'hover');
    if (!overlayEntity) {
      this.clearHoverTargets();
      return true;
    }

    const targets = this.getHighlightTargets(overlayEntity, 'hover');
    const isSameTarget =
      targets.length === this.hoverHighlightTargets.length &&
      targets.every((target, index) => target === this.hoverHighlightTargets[index]);

    if (isSameTarget) {
      return true;
    }

    this.clearHoverTargets();
    this.hoverHighlightTargets = targets;
    this.setHighlightTargets(targets, 'hover', true);
    return true;
  }

  private getHighlightTargets(entity: OverlayEntity, reason: 'click' | 'hover'): Entity[] {
    const targets = entity._highlightEntities?.length ? entity._highlightEntities : [entity];
    if (reason === 'hover') {
      return targets.filter((target) => !!(target as OverlayEntity)._hoverHighlight || target === entity);
    }

    return targets;
  }

  private setHighlightTargets(targets: Entity[], reason: 'click' | 'hover', enabled: boolean): void {
    targets.forEach((target) => {
      this.setEntityHighlight(target as OverlayEntity, reason, enabled);
    });
  }

  private setEntityHighlight(entity: OverlayEntity, reason: 'click' | 'hover', enabled: boolean): void {
    const state = entity._highlightState || {};
    state[reason] = enabled;
    entity._highlightState = state;

    const activeHighlight = this.resolveActiveHighlightOptions(entity);
    if (!activeHighlight) {
      this.restoreEntityStyle(entity);
      entity._isHighlighted = false;
      return;
    }

    this.applyEntityHighlight(entity, activeHighlight);
    entity._isHighlighted = true;
  }

  private isHighlightActive(entity: OverlayEntity, reason: 'click' | 'hover'): boolean {
    return !!entity._highlightState?.[reason];
  }

  private clearOverlayHighlightState(overlay: OverlayInstance): void {
    this.collectOverlayEntities(overlay.getEntity() as OverlayEntity).forEach((entity) => {
      this.restoreEntityStyle(entity as OverlayEntity);
      (entity as OverlayEntity)._highlightState = {};
      (entity as OverlayEntity)._isHighlighted = false;
    });
  }

  private resolveActiveHighlightOptions(entity: OverlayEntity): Required<OverlayClickHighlightOptions> | null {
    const state = entity._highlightState;
    if (!state?.click && !state?.hover) {
      return null;
    }

    const selectionConfig = entity._selectionHighlight ?? entity._clickHighlight;
    if (state?.click) {
      if (selectionConfig !== false) {
        return this.normalizeHighlightOptions(selectionConfig ?? true, 'click');
      }

      if (!state.hover) {
        return null;
      }
    }

    if (state?.hover && entity._hoverHighlight !== false) {
      return this.normalizeHighlightOptions(entity._hoverHighlight ?? true, 'hover');
    }

    return null;
  }

  private normalizeHighlightOptions(
    options: true | OverlayClickHighlightOptions,
    reason: 'click' | 'hover',
  ): Required<OverlayClickHighlightOptions> {
    const defaultColor = reason === 'click'
      ? DEFAULT_SELECTION_HIGHLIGHT_COLOR
      : DEFAULT_HOVER_HIGHLIGHT_COLOR;

    if (options === true) {
      return {
        color: defaultColor,
        fillAlpha: reason === 'click' ? 0.4 : 0.25,
      };
    }

    return {
      color: options.color || defaultColor,
      fillAlpha: options.fillAlpha ?? (reason === 'click' ? 0.4 : 0.25),
    };
  }

  private resolveHighlightColor(color: Cesium.Color | string): Cesium.Color {
    if (color instanceof Cesium.Color) {
      return color;
    }

    const parsed = Cesium.Color.fromCssColorString(color);
    return parsed || Cesium.Color.fromCssColorString(DEFAULT_HOVER_HIGHLIGHT_COLOR) || Cesium.Color.YELLOW;
  }

  private applyEntityHighlight(entity: OverlayEntity, options: Required<OverlayClickHighlightOptions>): void {
    this.withStyleMutationTrackingSuspended(() => {
      if ((entity as any)._overlayType === 'circle-primitive' || (entity as any)._overlayType === 'polygon-primitive') {
        const hlColor = this.resolveHighlightColor(options.color);
        try {
          const overlay = this.entityOverlayMap.get(entity);
          if (overlay && typeof (overlay as any).applyPrimitiveHighlight === 'function') {
            (overlay as any).applyPrimitiveHighlight(entity as Entity, hlColor, options.fillAlpha);
          }
        } catch {
          // ignore
        }
        return;
      }

      const highlightColor = this.resolveHighlightColor(options.color);
      const snapshot = this.captureEntityStyle(entity);

      if (entity.point) {
        entity.point.color = new Cesium.ConstantProperty(highlightColor.withAlpha(0.95));
        entity.point.outlineColor = new Cesium.ConstantProperty(highlightColor.brighten(0.2, new Cesium.Color()));
        const basePixelSize = snapshot.point?.pixelSize ?? 10;
        entity.point.pixelSize = new Cesium.ConstantProperty(basePixelSize + 2);
      }

      if (entity.label) {
        entity.label.fillColor = new Cesium.ConstantProperty(highlightColor);
        entity.label.outlineColor = new Cesium.ConstantProperty(Cesium.Color.WHITE);
        entity.label.scale = new Cesium.ConstantProperty((snapshot.label?.scale ?? 1) * 1.06);
      }

      if (entity.billboard) {
        entity.billboard.color = new Cesium.ConstantProperty(highlightColor);
        entity.billboard.scale = new Cesium.ConstantProperty((snapshot.billboard?.scale ?? 1) * 1.08);
      }

      if (entity.polyline) {
        entity.polyline.material = new Cesium.ColorMaterialProperty(highlightColor.withAlpha(0.95));
        entity.polyline.width = new Cesium.ConstantProperty((snapshot.polyline?.width ?? 2) + 1);
      }

      if (entity.polygon) {
        entity.polygon.material = new Cesium.ColorMaterialProperty(highlightColor.withAlpha(options.fillAlpha));
        entity.polygon.outlineColor = new Cesium.ConstantProperty(highlightColor);
      }

      if (entity.rectangle) {
        entity.rectangle.material = new Cesium.ColorMaterialProperty(highlightColor.withAlpha(options.fillAlpha));
        entity.rectangle.outlineColor = new Cesium.ConstantProperty(highlightColor);
      }

      if (entity.ellipse) {
        entity.ellipse.material = new Cesium.ColorMaterialProperty(highlightColor.withAlpha(options.fillAlpha));
        entity.ellipse.outlineColor = new Cesium.ConstantProperty(highlightColor);
      }
    });
  }

  private restoreEntityStyle(entity: OverlayEntity): void {
    this.withStyleMutationTrackingSuspended(() => {
      if ((entity as any)._overlayType === 'circle-primitive' || (entity as any)._overlayType === 'polygon-primitive') {
        try {
          const overlay = this.entityOverlayMap.get(entity);
          if (overlay && typeof (overlay as any).restorePrimitiveHighlight === 'function') {
            (overlay as any).restorePrimitiveHighlight(entity as Entity);
          }
        } catch {
          // ignore
        }
        this.highlightCache.delete(entity);
        return;
      }

      const snapshot = this.highlightCache.get(entity);
      if (!snapshot) {
        return;
      }

      if (entity.point) {
        if (snapshot.point?.color) {
          entity.point.color = new Cesium.ConstantProperty(snapshot.point.color);
        }
        if (snapshot.point?.outlineColor) {
          entity.point.outlineColor = new Cesium.ConstantProperty(snapshot.point.outlineColor);
        }
        if (snapshot.point?.pixelSize !== undefined) {
          entity.point.pixelSize = new Cesium.ConstantProperty(snapshot.point.pixelSize);
        }
      }

      if (entity.label) {
        if (snapshot.label?.fillColor) {
          entity.label.fillColor = new Cesium.ConstantProperty(snapshot.label.fillColor);
        }
        if (snapshot.label?.outlineColor) {
          entity.label.outlineColor = new Cesium.ConstantProperty(snapshot.label.outlineColor);
        }
        if (snapshot.label?.scale !== undefined) {
          entity.label.scale = new Cesium.ConstantProperty(snapshot.label.scale);
        }
      }

      if (entity.billboard) {
        if (snapshot.billboard?.color) {
          entity.billboard.color = new Cesium.ConstantProperty(snapshot.billboard.color);
        } else if (entity._overlayType === 'svg' && entity._orderingOptions) {
          // An uncoloured SVG uses Cesium's white tint. Restore that original
          // absence after selection, including a failed in-selection update.
          entity.billboard.color = undefined;
        }
        if (snapshot.billboard?.scale !== undefined) {
          entity.billboard.scale = new Cesium.ConstantProperty(snapshot.billboard.scale);
        }
      }

      if (entity.polyline) {
        if (snapshot.polyline?.material !== undefined) {
          entity.polyline.material = snapshot.polyline.material;
        }
        if (snapshot.polyline?.width !== undefined) {
          entity.polyline.width = new Cesium.ConstantProperty(snapshot.polyline.width);
        }
      }

      if (entity.polygon) {
        if (snapshot.polygon?.material !== undefined) {
          entity.polygon.material = snapshot.polygon.material;
        }
        if (snapshot.polygon?.outlineColor) {
          entity.polygon.outlineColor = new Cesium.ConstantProperty(snapshot.polygon.outlineColor);
        }
      }

      if (entity.rectangle) {
        if (snapshot.rectangle?.material !== undefined) {
          entity.rectangle.material = snapshot.rectangle.material;
        }
        if (snapshot.rectangle?.outlineColor) {
          entity.rectangle.outlineColor = new Cesium.ConstantProperty(snapshot.rectangle.outlineColor);
        }
      }

      if (entity.ellipse) {
        if (snapshot.ellipse?.material !== undefined) {
          entity.ellipse.material = snapshot.ellipse.material;
        }
        if (snapshot.ellipse?.outlineColor) {
          entity.ellipse.outlineColor = new Cesium.ConstantProperty(snapshot.ellipse.outlineColor);
        }
      }

      this.highlightCache.delete(entity);
    });
  }

  private captureEntityStyle(entity: OverlayEntity): OverlayGraphicsSnapshot {
    this.ensureEntityStyleTracking(entity);

    const existing = this.highlightCache.get(entity);
    if (existing) {
      return existing;
    }

    const now = Cesium.JulianDate.now();
    const snapshot: OverlayGraphicsSnapshot = {};

    if (entity.point) {
      snapshot.point = {
        color: entity.point.color?.getValue(now),
        outlineColor: entity.point.outlineColor?.getValue(now),
        pixelSize: entity.point.pixelSize?.getValue(now),
      };
    }

    if (entity.label) {
      snapshot.label = {
        fillColor: entity.label.fillColor?.getValue(now),
        outlineColor: entity.label.outlineColor?.getValue(now),
        scale: entity.label.scale?.getValue(now),
      };
    }

    if (entity.billboard) {
      snapshot.billboard = {
        color: entity.billboard.color?.getValue(now),
        scale: entity.billboard.scale?.getValue(now),
      };
    }

    if (entity.polyline) {
      snapshot.polyline = {
        width: entity.polyline.width?.getValue(now),
        material: entity.polyline.material,
      };
    }

    if (entity.polygon) {
      snapshot.polygon = {
        material: entity.polygon.material,
        outlineColor: entity.polygon.outlineColor?.getValue(now),
      };
    }

    if (entity.rectangle) {
      snapshot.rectangle = {
        material: entity.rectangle.material,
        outlineColor: entity.rectangle.outlineColor?.getValue(now),
      };
    }

    if (entity.ellipse) {
      snapshot.ellipse = {
        material: entity.ellipse.material,
        outlineColor: entity.ellipse.outlineColor?.getValue(now),
      };
    }

    this.highlightCache.set(entity, snapshot);
    return snapshot;
  }

  private withStyleMutationTrackingSuspended<T>(action: () => T): T {
    this.styleMutationTrackingSuspendedCount = (this.styleMutationTrackingSuspendedCount ?? 0) + 1;
    try {
      return action();
    } finally {
      this.styleMutationTrackingSuspendedCount -= 1;
    }
  }

  private isStyleMutationTrackingSuspended(): boolean {
    return (this.styleMutationTrackingSuspendedCount ?? 0) > 0;
  }

  private getTrackedGraphicsProperties(): WeakMap<object, Set<string>> {
    if (!this.trackedGraphicsProperties) {
      this.trackedGraphicsProperties = new WeakMap();
    }

    return this.trackedGraphicsProperties;
  }

  private ensureEntityStyleTracking(entity: OverlayEntity): void {
    if (entity.point) {
      this.installTrackedGraphicsProperty(entity, entity.point as unknown as Record<string, unknown>, 'color', () => {
        this.updateHighlightSnapshotValue(entity, 'point', 'color', entity.point?.color?.getValue(Cesium.JulianDate.now()));
      });
      this.installTrackedGraphicsProperty(entity, entity.point as unknown as Record<string, unknown>, 'outlineColor', () => {
        this.updateHighlightSnapshotValue(
          entity,
          'point',
          'outlineColor',
          entity.point?.outlineColor?.getValue(Cesium.JulianDate.now()),
        );
      });
      this.installTrackedGraphicsProperty(entity, entity.point as unknown as Record<string, unknown>, 'pixelSize', () => {
        this.updateHighlightSnapshotValue(entity, 'point', 'pixelSize', entity.point?.pixelSize?.getValue(Cesium.JulianDate.now()));
      });
    }

    if (entity.label) {
      this.installTrackedGraphicsProperty(entity, entity.label as unknown as Record<string, unknown>, 'fillColor', () => {
        this.updateHighlightSnapshotValue(entity, 'label', 'fillColor', entity.label?.fillColor?.getValue(Cesium.JulianDate.now()));
      });
      this.installTrackedGraphicsProperty(entity, entity.label as unknown as Record<string, unknown>, 'outlineColor', () => {
        this.updateHighlightSnapshotValue(
          entity,
          'label',
          'outlineColor',
          entity.label?.outlineColor?.getValue(Cesium.JulianDate.now()),
        );
      });
      this.installTrackedGraphicsProperty(entity, entity.label as unknown as Record<string, unknown>, 'scale', () => {
        this.updateHighlightSnapshotValue(entity, 'label', 'scale', entity.label?.scale?.getValue(Cesium.JulianDate.now()));
      });
    }

    if (entity.billboard) {
      this.installTrackedGraphicsProperty(entity, entity.billboard as unknown as Record<string, unknown>, 'color', () => {
        this.updateHighlightSnapshotValue(
          entity,
          'billboard',
          'color',
          entity.billboard?.color?.getValue(Cesium.JulianDate.now()),
        );
      });
      this.installTrackedGraphicsProperty(entity, entity.billboard as unknown as Record<string, unknown>, 'scale', () => {
        this.updateHighlightSnapshotValue(entity, 'billboard', 'scale', entity.billboard?.scale?.getValue(Cesium.JulianDate.now()));
      });
    }

    if (entity.polyline) {
      this.installTrackedGraphicsProperty(entity, entity.polyline as unknown as Record<string, unknown>, 'width', () => {
        this.updateHighlightSnapshotValue(entity, 'polyline', 'width', entity.polyline?.width?.getValue(Cesium.JulianDate.now()));
      });
      this.installTrackedGraphicsProperty(entity, entity.polyline as unknown as Record<string, unknown>, 'material', () => {
        this.updateHighlightSnapshotValue(entity, 'polyline', 'material', entity.polyline?.material);
      });
    }

    if (entity.polygon) {
      this.installTrackedGraphicsProperty(entity, entity.polygon as unknown as Record<string, unknown>, 'material', () => {
        this.updateHighlightSnapshotValue(entity, 'polygon', 'material', entity.polygon?.material);
      });
      this.installTrackedGraphicsProperty(entity, entity.polygon as unknown as Record<string, unknown>, 'outlineColor', () => {
        this.updateHighlightSnapshotValue(
          entity,
          'polygon',
          'outlineColor',
          entity.polygon?.outlineColor?.getValue(Cesium.JulianDate.now()),
        );
      });
    }

    if (entity.rectangle) {
      this.installTrackedGraphicsProperty(entity, entity.rectangle as unknown as Record<string, unknown>, 'material', () => {
        this.updateHighlightSnapshotValue(entity, 'rectangle', 'material', entity.rectangle?.material);
      });
      this.installTrackedGraphicsProperty(entity, entity.rectangle as unknown as Record<string, unknown>, 'outlineColor', () => {
        this.updateHighlightSnapshotValue(
          entity,
          'rectangle',
          'outlineColor',
          entity.rectangle?.outlineColor?.getValue(Cesium.JulianDate.now()),
        );
      });
    }

    if (entity.ellipse) {
      this.installTrackedGraphicsProperty(entity, entity.ellipse as unknown as Record<string, unknown>, 'material', () => {
        this.updateHighlightSnapshotValue(entity, 'ellipse', 'material', entity.ellipse?.material);
      });
      this.installTrackedGraphicsProperty(entity, entity.ellipse as unknown as Record<string, unknown>, 'outlineColor', () => {
        this.updateHighlightSnapshotValue(
          entity,
          'ellipse',
          'outlineColor',
          entity.ellipse?.outlineColor?.getValue(Cesium.JulianDate.now()),
        );
      });
    }
  }

  private installTrackedGraphicsProperty(
    entity: OverlayEntity,
    graphics: Record<string, unknown>,
    propertyName: string,
    updateSnapshot: () => void,
  ): void {
    const trackedProperties = this.getTrackedGraphicsProperties();
    const existing = trackedProperties.get(graphics) ?? new Set<string>();
    if (existing.has(propertyName)) {
      return;
    }

    const descriptor = this.findPropertyDescriptor(graphics, propertyName);
    let fallbackValue = descriptor?.get ? descriptor.get.call(graphics) : graphics[propertyName];

    Object.defineProperty(graphics, propertyName, {
      configurable: true,
      enumerable: descriptor?.enumerable ?? true,
      get: () => (descriptor?.get ? descriptor.get.call(graphics) : fallbackValue),
      set: (nextValue) => {
        if (descriptor?.set) {
          descriptor.set.call(graphics, nextValue);
        } else {
          fallbackValue = nextValue;
        }

        if (this.isStyleMutationTrackingSuspended() || !this.hasTrackedBaseStyleMutation(entity)
          || (graphics instanceof Cesium.RectangleGraphics && entity.rectangle !== graphics)) {
          return;
        }

        updateSnapshot();
        this.reapplyTrackedHighlightState(entity);
      },
    });

    existing.add(propertyName);
    trackedProperties.set(graphics, existing);
  }

  private findPropertyDescriptor(target: object, propertyName: string): PropertyDescriptor | undefined {
    let current: object | null = target;
    while (current) {
      const descriptor = Object.getOwnPropertyDescriptor(current, propertyName);
      if (descriptor) {
        return descriptor;
      }
      current = Object.getPrototypeOf(current);
    }

    return undefined;
  }

  private hasTrackedBaseStyleMutation(entity: OverlayEntity): boolean {
    return !!entity._highlightState && !!(entity._highlightState.click || entity._highlightState.hover);
  }

  private reapplyTrackedHighlightState(entity: OverlayEntity): void {
    const activeHighlight = this.resolveActiveHighlightOptions(entity);
    if (!activeHighlight) {
      this.restoreEntityStyle(entity);
      entity._isHighlighted = false;
      return;
    }

    this.applyEntityHighlight(entity, activeHighlight);
    entity._isHighlighted = true;
  }

  private updateHighlightSnapshotValue<TSection extends HighlightSnapshotSection>(
    entity: OverlayEntity,
    section: TSection,
    key: HighlightSnapshotKey<TSection>,
    value: NonNullable<OverlayGraphicsSnapshot[TSection]>[HighlightSnapshotKey<TSection>] | undefined,
  ): void {
    const snapshot = this.highlightCache.get(entity) ?? {};
    const sectionSnapshot = {
      ...(snapshot[section] ?? {}),
      [key]: value,
    } as NonNullable<OverlayGraphicsSnapshot[TSection]>;

    snapshot[section] = sectionSnapshot;
    this.highlightCache.set(entity, snapshot);
  }

  /**
   * 销毁服务
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const shared = OverlayService.viewerInteractions.get(this.viewer);
    shared?.services.delete(this);
    if (shared?.services.size === 0) {
      shared.handler.destroy();
      OverlayService.viewerInteractions.delete(this.viewer);
    }
    if (this.overlayEditState) {
      this.disposeOverlayEdit(this.overlayEditState);
    }
    this.overlayEditEnabled = false;
    this.drawInteractionActive = false;
    this.releaseOrderingDraw?.();
    this.releaseOrderingDraw = undefined;
    this.layerView?.destroy();
    this.ordering?.destroy();
    this.ordering = undefined;
    this.layerOrdering?.destroy();
    this.layerOrdering = undefined;
    this.layerDetachers?.clear();
    this.layerClickListeners?.clear();
    this.orderedDetachers?.clear();
    this.clearPolygonNoIntersectionHint();
    this.setHighlightTargets(this.clickHighlightTargets, 'click', false);
    this.setHighlightTargets(this.hoverHighlightTargets, 'hover', false);
    this.clickHighlightTargets = [];
    this.hoverHighlightTargets = [];
    this.selectedOverlayId = null;
    this.selectionListeners.clear();

    if (this.pendingHoverRaf !== null) {
      globalThis.cancelAnimationFrame?.(this.pendingHoverRaf);
      this.pendingHoverRaf = null;
    }

    this.removeCameraMoveStartListener?.();
    this.removeCameraMoveStartListener = null;
    this.removeCameraMoveEndListener?.();
    this.removeCameraMoveEndListener = null;
    this.removeCanvasPointerLeaveListener?.();
    this.removeCanvasPointerLeaveListener = null;

    this.hoverHandler?.destroy();
    this.hoverHandler = null;
    this.overlays.forEach((overlay) => this.unbindOverlayEntities(overlay));
    this.entityOverlayMap.clear();
    try {
      if (typeof this.viewer?.isDestroyed === 'function' && this.viewer.isDestroyed()) {
        this.overlays.clear();
        return;
      }
    } catch {
      this.overlays.clear();
      return;
    }
    this.removeAllOverlays();
  }
}

// ==================== 工厂类定义 ====================

abstract class OverlayFactory<T, O> {
  protected viewer: Viewer;
  protected service: OverlayService;

  constructor(viewer: Viewer, service: OverlayService) {
    this.viewer = viewer;
    this.service = service;
  }

  abstract create(options: O): T;
}

class MarkerFactory extends OverlayFactory<Marker, MarkerOptions> {
  create(options: MarkerOptions): Marker {
    const opts = { ...options, id: options.id || this.service.generateId('marker') };
    const marker = new Marker(this.viewer, opts);
    this.viewer.entities.add(marker.getEntity());
    this.service.registerOverlay(opts.id!, marker);
    return marker;
  }
}

class LabelFactory extends OverlayFactory<Label, LabelOptions> {
  create(options: LabelOptions): Label {
    const opts = { ...options, id: options.id || this.service.generateId('label') };
    const label = new Label(this.viewer, opts);
    this.viewer.entities.add(label.getEntity());
    this.service.registerOverlay(opts.id!, label);
    return label;
  }
}

class IconFactory extends OverlayFactory<Icon, IconOptions> {
  create(options: IconOptions): Icon {
    const opts = { ...options, id: options.id || this.service.generateId('icon') };
    const icon = new Icon(this.viewer, opts);
    try {
      this.viewer.entities.add(icon.getEntity());
      this.service.registerOverlay(opts.id, icon);
      return icon;
    } catch (error) {
      icon.remove();
      throw error;
    }
  }
}

class SVGFactory extends OverlayFactory<SVG, SvgOptions> {
  create(options: SvgOptions): SVG {
    const opts = { ...options, id: options.id || this.service.generateId('svg') };
    const svg = new SVG(this.viewer, opts);
    this.viewer.entities.add(svg.getEntity());
    this.service.registerOverlay(opts.id!, svg);
    return svg;
  }
}

class InfoWindowFactory extends OverlayFactory<InfoWindow, InfoWindowOptions> {
  create(options: InfoWindowOptions): InfoWindow {
    const opts = { ...options, id: options.id || this.service.generateId('infowindow') };
    if (this.service.getOverlay(opts.id) || this.viewer.entities.getById(opts.id)) {
      throw new Error(`[OverlayService] duplicate overlay id: ${opts.id}`);
    }
    const infoWindow = new InfoWindow(this.viewer, opts);
    try {
      this.viewer.entities.add(infoWindow.getEntity());
      this.service.registerOverlay(opts.id, infoWindow);
      return infoWindow;
    } catch (error) {
      infoWindow.remove();
      throw error;
    }
  }
}

class PolylineFactory extends OverlayFactory<Polyline, PolylineOptions> {
  create(options: PolylineOptions): Polyline {
    const opts = { ...options, id: options.id || this.service.generateId('polyline') };
    const polyline = new Polyline(this.viewer, opts);
    this.viewer.entities.add(polyline.getEntity());
    this.service.registerOverlay(opts.id!, polyline);
    return polyline;
  }
}

class PolygonFactory extends OverlayFactory<Polygon, PolygonOptions> {
  create(options: PolygonOptions): Polygon {
    const opts = { ...options, id: options.id || this.service.generateId('polygon') };
    if (this.service.getOverlay(opts.id) || (options.layerOrder !== undefined && this.viewer.entities.getById(opts.id))) {
      throw new Error(`[OverlayService] duplicate overlay id: ${opts.id}`);
    }
    const polygon = new Polygon(this.viewer, opts);
    try {
      if ((polygon.getEntity() as OverlayEntity)._overlayType !== 'polygon-primitive') {
        this.viewer.entities.add(polygon.getEntity());
      }
      this.service.registerOverlay(opts.id, polygon);
      return polygon;
    } catch (error) {
      polygon.remove();
      throw error;
    }
  }
}

class RectangleFactory extends OverlayFactory<Rectangle, RectangleOptions> {
  create(options: RectangleOptions): Rectangle {
    const opts = { ...options, id: options.id || this.service.generateId('rectangle') };
    const rectangle = new Rectangle(this.viewer, opts);
    try {
      this.viewer.entities.add(rectangle.getEntity());
      this.service.registerOverlay(opts.id, rectangle);
      return rectangle;
    } catch (error) {
      rectangle.remove();
      throw error;
    }
  }
}

class CircleFactory extends OverlayFactory<Circle, CircleOptions> {
  create(options: CircleOptions): Circle {
    const opts = { ...options, id: options.id || this.service.generateId('circle') };
    if (this.service.getOverlay(opts.id) || (options.layerOrder !== undefined && this.viewer.entities.getById(opts.id))) {
      throw new Error(`[OverlayService] duplicate overlay id: ${opts.id}`);
    }
    const circle = new Circle(this.viewer, opts);
    try {
      if ((circle.getEntity() as OverlayEntity)._overlayType !== 'circle-primitive') {
        this.viewer.entities.add(circle.getEntity());
      }
      this.service.registerOverlay(opts.id, circle);
      return circle;
    } catch (error) {
      circle.remove();
      throw error;
    }
  }
}

class RingFactory extends OverlayFactory<Ring, RingOptions> {
  create(options: RingOptions): Ring {
    const opts = { ...options, id: options.id || this.service.generateId('ring') };
    const ring = new Ring(this.viewer, opts);
    try {
      this.viewer.entities.add(ring.getEntity());
      this.service.registerOverlay(opts.id!, ring);
    } catch (error) {
      ring.remove();
      throw error;
    }
    return ring;
  }
}
