/**
 * 覆盖物服务模块入口
 * 
 * @packageDocumentation
 */

// 导出覆盖物服务
export { OverlayService } from './OverlayService';
export * from './ordering';
export type {
  OverlayEditHandleOptions,
  OverlayEditOptions,
  OverlayServiceOptions,
  OverlayPickingOptions,
  OverlaySelectionChangeEvent,
  OverlaySelectionChangeReason,
} from './OverlayService';

export {
  resolveOverlayPickCandidates,
} from './OverlayPickResolver';
export type {
  OverlayPickCandidate,
  OverlayPickReason,
  OverlayPickResolverOptions,
  OverlayPickRoot,
} from './OverlayPickResolver';
