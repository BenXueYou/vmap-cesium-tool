import * as Cesium from 'cesium';
import type { Viewer, Entity } from 'cesium';
import { coordinateService } from '../mapProviders/coordinates/CoordinateService';
import type { CoordSystem } from '../mapProviders/coordinates/types';
import type { OrderedEntityOptions } from '../services/overlay/ordering/types';
import { validateLayerOrder } from '../services/overlay/ordering/LayerOrder';

/**
 * 覆盖物位置类型
 */
export type OverlayPosition = Cesium.Cartesian3 | [number, number] | [number, number, number];

/**
 * 基础覆盖物配置选项
 */
export interface BaseOverlayOptions {
  /** 唯一标识符（可选，不传则自动生成） */
  id?: string;
  /** 位置（笛卡尔坐标或经纬度数组） */
  position?: OverlayPosition;
  /** 是否显示（默认 true） */
  show?: boolean;
  /** 点击回调函数 */
  onClick?: (entity: Entity) => void;
  /** 点击高亮配置 */
  clickHighlight?: boolean | OverlayClickHighlightOptions;
  /** 选中高亮配置 */
  selectionHighlight?: boolean | OverlayClickHighlightOptions;
  /** Hover 高亮配置 */
  hoverHighlight?: boolean | OverlayHoverHighlightOptions;
  /** 是否允许参与 pointer / API 选中 */
  selectable?: boolean;
  /** 屏幕拾取业务优先级，数值越大越优先（默认 0） */
  pickPriority?: number;
  /** 显式启用该对象的二维逻辑层契约；零和负层有效，省略时保持旧行为。 */
  layerOrder?: number;
  /** 同优先级原始输入顺序；省略时采用登记顺序。 */
  orderIndex?: number;
  /** 通用交互资格，独立于显示层级。 */
  interaction?: OrderedEntityOptions["interaction"];
  /** 自定义元数据 */
  metadata?: Record<string, any>;
  /** 兼容旧版图层分组键 */
  layerKey?: string;
  /** 当前入参坐标系，默认 WGS84 */
  coordSystem?: CoordSystem;
}

/** 点击高亮配置 */
export interface OverlayClickHighlightOptions {
  /** 高亮主颜色（默认 yellow） */
  color?: Cesium.Color | string;
  /** 面填充透明度（默认 0.35） */
  fillAlpha?: number;
}

/** Hover 高亮配置（与 clickHighlight 使用同样的参数结构） */
export type OverlayHoverHighlightOptions = OverlayClickHighlightOptions;

/**
 * 覆盖物扩展实体类型
 * 用于在 Cesium.Entity 上挂载覆盖物相关的元数据
 */
export interface OverlayEntity extends Entity {
  /** 覆盖物点击回调 */
  _onClick?: (entity: Entity) => void;
  /** 点击高亮配置 */
  _clickHighlight?: boolean | OverlayClickHighlightOptions;
  /** 选中高亮配置 */
  _selectionHighlight?: boolean | OverlayClickHighlightOptions;
  /** Hover 高亮配置 */
  _hoverHighlight?: boolean | OverlayHoverHighlightOptions;
  /** 是否允许参与 pointer / API 选中 */
  _selectable?: boolean;
  /** 基于 legacy click 行为推导出的可选中提示 */
  _selectableInferred?: boolean;
  /** 屏幕拾取业务优先级 */
  _pickPriority?: number;
  _orderingOptions?: OrderedEntityOptions;
  /** 高亮联动的实体集合 */
  _highlightEntities?: Entity[];
  /** 当前是否处于高亮状态 */
  _isHighlighted?: boolean;
  /** 当前高亮原因（click/hover） */
  _highlightState?: { click?: boolean; hover?: boolean };
  /** 覆盖物类型标识 */
  _overlayType?: string;
  /** 信息窗口根 DOM */
  _infoWindow?: HTMLElement;
  /** 复合图形的内层实体或边框实体 */
  _borderEntity?: Entity;
  _innerEntity?: Entity;
  /** 贴地标志 */
  _clampToGround?: boolean;
  /** 基准高度（米） */
  _baseHeight?: number;
  /** 绘制类型标识（如果是由 DrawService 创建） */
  _drawType?: string;
  /** 绘制配置 */
  _drawOptions?: any;
  /** 地面位置缓存 */
  _groundPosition?: Cesium.Cartesian3;
  _groundPositions?: Cesium.Cartesian3[];
  /** 标签实体列表 */
  _labelEntities?: Entity[];
  /** 关联的覆盖物 ID */
  _overlayId?: string;
  /** 旧版圆环/粗边框标记 */
  _isRing?: boolean;
  _ringThickness?: number;
  _primitiveLayerKey?: string;
}

/**
 * 覆盖物基类
 * 所有具体覆盖物类（Marker, Polygon, Circle 等）的父类
 * 
 * @example
 * ```typescript
 * const marker = new Marker(viewer, {
 *   position: [120.1, 30.2],
 *   onClick: (entity) => console.log('clicked', entity)
 * });
 * ```
 */
export abstract class BaseOverlay {
  /** Cesium Viewer 实例 */
  protected viewer: Viewer;
  
  /** Cesium Entity 实例 */
  protected entity: Entity;
  
  /** 覆盖物配置选项 */
  protected options: BaseOverlayOptions;
  
  /** 是否已销毁 */
  protected destroyed = false;

  private readonly membershipListeners = new Set<() => void>();
  private stopWatchingSourceRemoval?: Cesium.Event.RemoveCallback;

  /** 当前组成实体；根实体保持为 getEntity() 返回的原对象。 */
  getMembers(): readonly Entity[] {
    return this.destroyed ? [] : [this.entity];
  }

  /** 保留既有字符串拾取别名，由覆盖物统一描述，服务不推断后端命名。 */
  getPickIds(registrationId = this.getId()): readonly string[] {
    if (this.destroyed) return [];
    const id = registrationId;
    return [id, `${id}__fill`, `${id}__border`, `${id}__outer`];
  }

  /** 供服务跟踪成员新增、替换和移除，无需调用者登记内部实体。 */
  onMembersChanged(listener: () => void): () => void {
    this.membershipListeners.add(listener);
    return () => { this.membershipListeners.delete(listener); };
  }

  protected notifyMembersChanged(): void {
    this.membershipListeners.forEach((listener) => listener());
  }

  protected watchSourceRemoval(shouldRemove = () => true): void {
    this.stopWatchingSourceRemoval = this.viewer.entities.collectionChanged.addEventListener((_collection, _added, removed) => {
      if (removed.includes(this.entity) && shouldRemove()) this.remove();
    });
  }

  protected finishRemoval(): void {
    this.destroyed = true;
    try {
      this.notifyMembersChanged();
    } finally {
      this.membershipListeners.clear();
    }
  }

  /**
   * Viewer 是否仍可访问
   */
  protected isViewerAvailable(): boolean {
    try {
      return !!this.viewer && (typeof this.viewer.isDestroyed !== 'function' || !this.viewer.isDestroyed());
    } catch {
      return false;
    }
  }

  /**
   * 构造函数
   * @param viewer - Cesium Viewer 实例
   * @param options - 基础配置选项
   */
  constructor(viewer: Viewer, options: BaseOverlayOptions = {}) {
    if (options.layerOrder !== undefined) validateLayerOrder(options);
    this.viewer = viewer;
    this.options = {
      show: true,
      ...options,
    };
    
    // 创建基础 Entity
    this.entity = new Cesium.Entity({
      id: options.id || this.generateId(),
      show: options.show !== false,
    });
    
    // 设置点击回调
    if (options.onClick) {
      (this.entity as OverlayEntity)._onClick = options.onClick;
    }
    
    // 设置高亮配置
    if (options.clickHighlight !== undefined) {
      (this.entity as OverlayEntity)._clickHighlight = options.clickHighlight;
    }
    if (options.selectionHighlight !== undefined) {
      (this.entity as OverlayEntity)._selectionHighlight = options.selectionHighlight;
    }
    if (options.hoverHighlight !== undefined) {
      (this.entity as OverlayEntity)._hoverHighlight = options.hoverHighlight;
    }
    if (options.selectable !== undefined) {
      (this.entity as OverlayEntity)._selectable = !!options.selectable;
    }
    (this.entity as OverlayEntity)._selectableInferred =
      options.onClick !== undefined || options.clickHighlight !== undefined;
    (this.entity as OverlayEntity)._pickPriority = Number.isFinite(options.pickPriority)
      ? options.pickPriority
      : 0;
    if (options.layerOrder !== undefined) {
      (this.entity as OverlayEntity)._orderingOptions = {
        layerOrder: options.layerOrder,
        pickPriority: options.pickPriority,
        orderIndex: options.orderIndex,
        interaction: options.interaction,
      };
    }
  }

  /**
   * 生成唯一 ID
   */
  protected generateId(prefix: string = 'overlay'): string {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 将位置转换为 Cartesian3 坐标
   */
  protected toCartesian3(position?: OverlayPosition): Cesium.Cartesian3 | undefined {
    if (!position) return undefined;
    
    if (position instanceof Cesium.Cartesian3) {
      return position.clone();
    }
    
    if (Array.isArray(position)) {
      const [lng, lat, height = 0] = position;
      const point = coordinateService.toWGS84({
        longitude: lng,
        latitude: lat,
        height,
      }, this.options.coordSystem || 'WGS84');
      return Cesium.Cartesian3.fromDegrees(point.longitude, point.latitude, point.height ?? height);
    }
    
    return undefined;
  }

  /**
   * 将 Cartesian3 坐标转换为经纬度
   */
  protected toLngLat(cartesian: Cesium.Cartesian3): [number, number] {
    const cartographic = Cesium.Cartographic.fromCartesian(cartesian);
    const point = coordinateService.fromWGS84({
      longitude: Cesium.Math.toDegrees(cartographic.longitude),
      latitude: Cesium.Math.toDegrees(cartographic.latitude),
      height: cartographic.height,
    }, this.options.coordSystem || 'WGS84');
    return [
      point.longitude,
      point.latitude,
    ];
  }

  /**
   * 获取 Entity 实例
   */
  getEntity(): Entity {
    return this.entity;
  }

  /**
   * 获取覆盖物 ID
   */
  getId(): string {
    return this.entity.id || '';
  }

  /**
   * 兼容 0.x：外部常直接把覆盖物实例当作 Entity 用，读取 `id`。
   */
  get id(): string {
    return this.getId();
  }

  /**
   * 设置是否显示
   */
  setVisible(show: boolean): void {
    if (!this.destroyed) {
      this.entity.show = show;
    }
  }

  /**
   * 获取是否显示
   */
  isVisible(): boolean {
    return this.entity.show;
  }

  /**
   * 更新配置
   * @param options - 新的配置选项
   */
  abstract update(options: Partial<BaseOverlayOptions & any>): void;

  /**
   * 从场景中移除覆盖物
   */
  remove(): void {
    if (this.destroyed) return;
    this.stopWatchingSourceRemoval?.();
    this.stopWatchingSourceRemoval = undefined;
    
    try {
      if (!this.isViewerAvailable()) {
        this.finishRemoval();
        return;
      }
      // 从 Viewer 中移除 Entity
      if (this.entity && this.viewer.entities.contains(this.entity)) {
        this.viewer.entities.remove(this.entity);
      }
    } catch (e) {
      console.warn('[BaseOverlay] remove failed:', e);
    }
    
    this.finishRemoval();
  }

  /**
   * 销毁覆盖物（别名，与 remove 相同）
   */
  destroy(): void {
    this.remove();
  }

  /**
   * 检查是否已销毁
   */
  isDestroyed(): boolean {
    return this.destroyed;
  }
}
