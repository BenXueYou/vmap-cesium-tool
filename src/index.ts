/**
 * VMap Cesium Tool 主入口文件 (新架构)
 * 
 * 基于 core/components/services 架构重构后的新入口点。
 * 提供模块化的 API，同时通过适配器保持向后兼容。
 */

import { createMapPlugin } from './core/MapPlugin';
import type { MapContainer, ToolbarConfig } from './core/types';
import { initStyleSystem } from './styles';

// ==================== 核心模块 ====================
export { MapPlugin, createMapPlugin } from './core/MapPlugin';

/**
 * @deprecated 使用 MapPluginOptions 代替
 */
export type {
  MapContainer,
  ToolbarConfig,
  ButtonConfig,
  CustomButtonConfig,
  ToolbarButtonOrder,
  SearchCallback,
  SearchResult,
  MapSearchResult,
  MeasurementCallback,
  ZoomCallback,
  MapType,
  MapToolsConfig,
  ComponentStyleConfig,
  StyleConfig,
  LayersPanelStyleConfig,
  SearchPanelStyleConfig,
  ToolbarSearchMenuOptions,
  ToolbarMeasureMenuOptions,
  ToolbarLayersMenuOptions,
  NoFlyZonePluginOptions,
  // 新增：分层配置类型
  MapPluginOptions,
  CameraConfig,
  LayersConfig,
  TDTLayerConfig,
  GaodeLayerConfig,
  TencentLayerConfig,
  GoogleLayerConfig,
  BaiduLayerConfig,
  ArcGISLayerConfig,
  OSMLayerConfig,
  CustomLayerConfig,
  CapabilityStatus,
  MapServiceConfig,
  MapServiceProvider,
  MapServiceValidationCode,
  MapServiceValidationOptions,
  MapServiceValidationResult,
  MapServiceUpdateResult,
  ProviderType,
  BaseMapConfig,
  BaseMapProviderId,
  MapAuthConfig,
  OnlineMapServiceConfig,
  OnlineMapServiceProvider,
  PrivateMapServiceConfig,
  ProviderSearchOptions,
  CreditsOptions,
  BaseMapRectangle,
  OfflineCameraBoundsConfig,
  CoordSystem,
  CoordinateAwareInput,
  CoordinateAwareOutput,
} from './core/types';

// ==================== 实体模块 ====================
export {
  BaseOverlay,
  Marker,
  Label,
  Icon,
  SVG,
  InfoWindow,
  Polyline,
  Polygon,
  Rectangle,
  Circle,
  Ring,
} from './core/entities';
export type {
  OverlayPosition,
  BaseOverlayOptions,
  OverlayClickHighlightOptions,
  OverlayHoverHighlightOptions,
  OverlayEntity,
  MarkerOptions,
  LabelOptions,
  IconOptions,
  IconImage,
  SvgOptions,
  InfoWindowOptions,
  PolylineOptions,
  PolygonOptions,
  RectangleOptions,
  CircleOptions,
  RingOptions,
} from './core/entities';

// ==================== 服务模块 ====================
export {
  OverlayService,
  resolveOverlayPickCandidates,
  DrawService,
  ToolbarService,
  createToolbarService,
  DEFAULT_MEASURE_ITEMS,
} from './core/services';
export type {
  OverlayEditHandleOptions,
  OverlayEditOptions,
  OverlayServiceOptions,
  OverlayPickingOptions,
  OverlaySelectionChangeEvent,
  OverlaySelectionChangeReason,
  OverlayPickCandidate,
  OverlayPickReason,
  OverlayPickResolverOptions,
  OverlayPickRoot,
  DrawMode,
  DrawOptions,
  DrawResult,
  DrawServiceOptions,
  MeasurementFillStyle,
  MeasurementLabelOffset,
  MeasurementStrokeStyle,
  MeasurementSummaryLabelStyle,
  MeasurementTheme,
  MeasurementVertexStyle,
  MarkCallbacks,
  MarkDrawOptions,
  MarkDrawResult,
  MarkDrawType,
  MarkEditOptions,
  MarkExportItem,
  MarkServiceOptions,
  MarkWorkAreaKind,
  MarkWorkAreaType,
  ToolbarServiceOptions,
  ToolbarCallbacks,
  MeasureMenuItem,
} from './core/services';
export { MarkService, MarkToolbar } from './core/services';
export {
  createOverlayOrdering,
  suspendOverlayOrdering,
  compareOverlayOrder,
  OverlayOrderingCapabilityError,
} from './core/services';
export type {
  OverlayOrder,
  OrderedEntityOptions,
  OrderedOverlay,
  NativeOverlayPick,
  OrderedOverlayPick,
  OrderedOverlayClick,
  OverlayOrderingOptions,
  OverlayOrderingStatus,
  OverlayOrderingSession,
  OrderedImageInput,
  OrderedImageErrorCode,
  OrderedImageCommit,
} from './core/services';
export { OrderedImageUpdateError } from './core/services';

// ==================== 图层模块 ====================
export { 
  PointClusterLayer,
  setTDTPlugin,
  createTDTImageryConfig,
  createTDTVectorConfig,
  createTDTTerrainConfig,
  createTDT3DImageryConfig,
  createTDT3DTerrainProvider,
  createTDT3DGeoWTFS,
  hasTDT3DExtension,
} from './core/layers';
export { HeatmapLayer } from './adapters/HeatmapLayerAdapter';
export { baseMapRegistry } from './core/mapProviders/registry';
export {
  ProviderSearchError,
  ProviderSearchService,
  createAmapSignature,
  normalizeMapAuth,
} from './core/mapProviders/ProviderSearchService';
export { validateMapService } from './core/mapProviders/validation';
export type {
  ClusterPoint,
  ClusterStyleStep,
  PointClusterLayerOptions,
} from './core/layers';
export type {
  HeatPoint,
  HeatmapAutoUpdateOptions,
  HeatmapGradient,
  HeatmapOptions,
} from './adapters/HeatmapLayerAdapter';

// ==================== 组件模块 ====================
export {
  BaseComponent,
  Toolbar,
  ToolbarButton,
  SearchBox,
  MapConfigHint,
} from './components';

// ==================== 样式模块 ====================
export {
  styleManager,
  initStyleSystem,
  applyTheme,
  getCurrentTheme,
  getAvailableThemes,
} from './styles';

// ==================== 国际化 ====================
export { i18n } from './i18n';
export type { I18nLike } from './i18n';
export { CoordinateService, coordinateService } from './core/mapProviders/coordinates/CoordinateService';

// ==================== 工具函数 ====================
// export * from './utils'; // 暂时注释，等待 utils 模块创建

// ==================== 适配器（向后兼容） ====================
export { DrawHelperAdapter as DrawHelper } from './adapters/DrawHelperAdapter';
export type {
  LegacyDrawCallbacks,
  LegacyDrawOptions,
  LegacyDrawEntity,
} from './adapters/DrawHelperAdapter';

export { OverlayServiceAdapter as CesiumOverlayService } from './adapters/OverlayServiceAdapter';
export type { LegacyCesiumOverlayServiceOptions } from './adapters/OverlayServiceAdapter';

export { ToolbarAdapter as CesiumMapToolbar } from './adapters/ToolbarAdapter';
export type { LegacyCesiumMapToolbarCallbacks } from './adapters/ToolbarAdapter';

export { initCesium } from './adapters/MapLoaderAdapter';
export type { LegacyInitOptions, LegacyInitResult, LegacyMapCenter } from './adapters/MapLoaderAdapter';
export { MapMarkAdapter as CesiumMapMark } from './adapters/MapMarkAdapter';
export type { CesiumMapMarkOptions } from './adapters/MapMarkAdapter';

export {
  DrawHelperAdapter as CompatDrawHelper,
  OverlayServiceAdapter as CompatCesiumOverlayService,
  ToolbarAdapter as CompatCesiumMapToolbar,
  MapMarkAdapter as CompatCesiumMapMark,
} from './adapters';

// ==================== 便捷工厂函数 ====================

/**
 * 快速创建地图插件实例
 */
export function createVMap(
  containerId: MapContainer,
  config?: Parameters<typeof createMapPlugin>[1],
  toolbarConfig?: ToolbarConfig,
) {
  return createMapPlugin(containerId, config, toolbarConfig);
}

/**
 * 快速初始化样式系统
 */
export function initVMapStyles(config?: Parameters<typeof initStyleSystem>[0]) {
  return initStyleSystem(config);
}

// ==================== 版本信息 ====================
export const VERSION = '2.0.0';
export const DESCRIPTION = 'VMap Cesium Tool - 基于 Cesium 和天地图的地图插件工具库 (新架构)';
