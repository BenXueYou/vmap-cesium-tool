import * as Cesium from 'cesium';
import type { Viewer, Entity, Cartesian3 } from 'cesium';
import { BaseOverlay, type BaseOverlayOptions, type OverlayEntity, type OverlayPosition } from './BaseOverlay';
import { attachInfoWindow } from './InfoWindowLayer';
import { validateLayerOrder } from '../services/overlay/ordering/LayerOrder';

export interface InfoWindowOptions extends BaseOverlayOptions {
  /** 窗口之间的独立显示层级。省略时保留旧窗口顺序。 */
  layerOrder?: number;
  content: string | HTMLElement;
  width?: number;
  height?: number;
  pixelOffset?: Cesium.Cartesian2;
  show?: boolean;
  closable?: boolean;
  onClose?: (entity: Entity) => void;
  backgroundColor?: string;
  color?: string;
  font?: string;
  className?: string;
  style?: Partial<CSSStyleDeclaration>;
  showArrow?: boolean;
  arrowSize?: number;
  positionOffset?:
    | 'top'
    | 'bottom'
    | 'left'
    | 'right'
    | 'top-left'
    | 'top-right'
    | 'bottom-left'
    | 'bottom-right'
    | 'left-top'
    | 'left-bottom'
    | 'right-top'
    | 'right-bottom';
  hideWhenOutOfView?: boolean;
  anchorHeight?: number;
  anchorPixel?: number;
  tailGap?: number;
  updateInterval?: number;
}

interface InternalInfoWindowData {
  domElement: HTMLElement;
  postRenderListener?: Cesium.Event.RemoveCallback;
  layer: ReturnType<typeof attachInfoWindow>;
  arrowEl?: HTMLElement | null;
}

export class InfoWindow extends BaseOverlay {
  private infoOptions: InfoWindowOptions;
  private readonly container: HTMLElement;
  private readonly domListeners = new AbortController();
  private internalData?: InternalInfoWindowData;
  private isCameraMoving = false;
  private cameraMoveStartListener?: Cesium.Event.RemoveCallback;
  private cameraMoveEndListener?: Cesium.Event.RemoveCallback;
  private sourceRemovalListener?: Cesium.Event.RemoveCallback;

  constructor(viewer: Viewer, options: InfoWindowOptions, container?: HTMLElement) {
    super(viewer, options);
    this.container = container || (viewer.container as HTMLElement);
    this.infoOptions = this.mergeOptions(options);

    this.entity.position = new Cesium.ConstantPositionProperty(this.toCartesian3(this.infoOptions.position)!);
    const root = this.entity as OverlayEntity;
    root._overlayType = 'infoWindow';
    delete root._orderingOptions;

    const domElement = this.createDomElement(this.infoOptions, this.entity);
    const layer = attachInfoWindow(this.container, domElement, this.infoOptions.layerOrder);
    this.internalData = {
      domElement,
      layer,
      arrowEl: domElement.querySelector<HTMLElement>('.cesium-info-window-arrow'),
    };

    try {
      this.cameraMoveStartListener = this.viewer.camera.moveStart.addEventListener(() => {
        this.isCameraMoving = true;
      });
      this.cameraMoveEndListener = this.viewer.camera.moveEnd.addEventListener(() => {
        this.isCameraMoving = false;
        this.updateDomPosition(true);
      });

      const interval = this.infoOptions.updateInterval ?? 0;
      let last = 0;
      this.internalData.postRenderListener = this.viewer.scene.postRender.addEventListener(() => {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (!this.isCameraMoving && interval > 0 && now - last < interval) return;
        last = now;
        this.updateDomPosition(true);
      });
      this.sourceRemovalListener = this.viewer.entities.collectionChanged.addEventListener((_collection, _added, removed) => {
        if (removed.includes(this.entity)) this.remove();
      });
      this.updateDomPosition(true);
    } catch (error) {
      this.remove();
      throw error;
    }
  }

  private mergeOptions(options: InfoWindowOptions): InfoWindowOptions {
    return {
      show: true,
      hideWhenOutOfView: true,
      anchorHeight: 10,
      tailGap: 8,
      updateInterval: 0,
      className: 'cesium-info-window',
      showArrow: false,
      arrowSize: 8,
      positionOffset: 'top',
      backgroundColor: '#ffffff',
      ...options,
      style: options.style ? { ...options.style } : undefined,
    };
  }

  private createDomElement(options: InfoWindowOptions, entity: Entity): HTMLElement {
    const document = this.container.ownerDocument;
    const el = document.createElement('div');
    el.className = options.className ?? 'cesium-info-window';

    Object.assign(el.style, {
      position: 'absolute',
      background: options.backgroundColor ?? '#ffffff',
      color: options.color ?? '',
      font: options.font ?? '',
      borderRadius: '6px',
      padding: '8px 12px',
      pointerEvents: 'auto',
      transform: 'translate(-50%, -100%)',
      maxWidth: '300px',
      wordBreak: 'break-word',
      display: 'none',
    } satisfies Partial<CSSStyleDeclaration>);

    if (options.width) el.style.width = `${options.width}px`;
    if (options.height) el.style.height = `${options.height}px`;
    if (options.style) Object.assign(el.style, options.style);

    if (options.showArrow) {
      const arrow = document.createElement('div');
      arrow.className = 'cesium-info-window-arrow';
      arrow.style.position = 'absolute';
      arrow.style.width = '0';
      arrow.style.height = '0';
      el.appendChild(arrow);
    }

    const contentWrap = document.createElement('div');
    contentWrap.className = 'cesium-info-window-content';
    if (typeof options.content === 'string') {
      contentWrap.innerHTML = options.content;
    } else {
      contentWrap.appendChild(options.content);
    }
    el.appendChild(contentWrap);

    const { signal } = this.domListeners;
    const isCloseClick = (event: MouseEvent) => !!(event.target as Element).closest?.('.cesium-info-window-close');
    el.addEventListener('click', (event) => {
      // Ordered windows still rise when interactive content stops bubbling.
      if (this.infoOptions.layerOrder !== undefined && !isCloseClick(event)) {
        this.internalData?.layer.bringToFront();
      }
    }, { capture: true, signal });
    el.addEventListener('click', (event) => {
      event.stopPropagation();
      if (isCloseClick(event)) return;
      if (this.infoOptions.layerOrder === undefined) this.internalData?.layer.bringToFront();
      options.onClick?.(entity);
    }, { signal });

    if (options.closable) {
      const btn = document.createElement('button');
      btn.className = 'cesium-info-window-close';
      btn.textContent = '×';
      btn.style.cssText = `
        position: absolute; top: 4px; right: 4px;
        background: none; border: none; font-size: 16px; cursor: pointer;
        padding: 0; line-height: 1; color: #999;
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.hide();
        options.onClose?.(entity);
      }, { signal });
      el.appendChild(btn);
    }

    return el;
  }

  private getContainerPixelPosition(worldPos: Cartesian3): { x: number; y: number } | null {
    const scene = this.viewer.scene;
    const screenPos = Cesium.SceneTransforms.worldToWindowCoordinates(scene, worldPos);
    if (!screenPos || !Cesium.defined(screenPos)) return null;
    if (Number.isNaN(screenPos.x) || Number.isNaN(screenPos.y)) return null;
    const containerRect = this.container.getBoundingClientRect();
    return {
      x: screenPos.x - containerRect.left,
      y: screenPos.y - containerRect.top,
    };
  }

  private updateDomPosition(force = false, options = this.infoOptions): void {
    if (!this.internalData) return;

    const { domElement, arrowEl } = this.internalData;
    const worldPos = this.entity.position?.getValue(this.viewer.clock.currentTime) as Cartesian3 | undefined;
    if (!worldPos || this.entity.show === false || options.show === false) {
      domElement.style.display = 'none';
      return;
    }

    if (options.hideWhenOutOfView !== false && !this.isCameraMoving) {
      const cam = this.viewer.camera;
      const toPoint = Cesium.Cartesian3.subtract(worldPos, cam.positionWC, new Cesium.Cartesian3());
      if (Cesium.Cartesian3.dot(toPoint, cam.directionWC) <= 0) {
        domElement.style.display = 'none';
        return;
      }
    }

    const pixelPos = this.getContainerPixelPosition(worldPos);
    if (!pixelPos) {
      domElement.style.display = 'none';
      return;
    }

    let x = pixelPos.x;
    let y = pixelPos.y;
    const tailGap = options.tailGap ?? 8;

    try {
      const basePixel = this.getContainerPixelPosition(worldPos);
      if (typeof options.anchorPixel === 'number' && basePixel) {
        x = basePixel.x;
        y = basePixel.y - options.anchorPixel;
      } else {
        const carto = Cesium.Cartographic.fromCartesian(worldPos);
        const anchorWorld = Cesium.Cartesian3.fromDegrees(
          Cesium.Math.toDegrees(carto.longitude),
          Cesium.Math.toDegrees(carto.latitude),
          carto.height + (options.anchorHeight ?? 10),
        );
        const anchorPixel = this.getContainerPixelPosition(anchorWorld);
        if (anchorPixel) {
          x = anchorPixel.x;
          y = anchorPixel.y;
        }
      }
    } catch {
      // ignore
    }

    if (options.pixelOffset) {
      x += options.pixelOffset.x;
      y -= options.pixelOffset.y;
    }

    const containerRect = this.container.getBoundingClientRect();
    const containerWidth = containerRect.width;
    const containerHeight = containerRect.height;

    domElement.style.visibility = 'hidden';
    domElement.style.display = 'block';
    const rect = domElement.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    domElement.style.visibility = '';
    domElement.style.display = 'none';

    type Side = NonNullable<InfoWindowOptions['positionOffset']>;
    const requestedSide = (options.positionOffset ?? 'top') as Side;
    const anchorX = x;
    const anchorY = y;
    const baseX = pixelPos.x;
    const baseY = pixelPos.y;

    const placeForSide = (side: Side): { x: number; y: number; transform: string } => {
      switch (side) {
        case 'bottom':
          return { x: baseX, y: baseY + tailGap, transform: 'translate(-50%, 0%)' };
        case 'left':
          return { x: baseX - tailGap, y: baseY, transform: 'translate(-100%, -50%)' };
        case 'right':
          return { x: baseX + tailGap, y: baseY, transform: 'translate(0%, -50%)' };
        case 'top-left':
          return { x: baseX - tailGap, y: baseY - tailGap, transform: 'translate(-100%, -100%)' };
        case 'top-right':
          return { x: baseX + tailGap, y: baseY - tailGap, transform: 'translate(0%, -100%)' };
        case 'bottom-left':
          return { x: baseX - tailGap, y: baseY + tailGap, transform: 'translate(-100%, 0%)' };
        case 'bottom-right':
          return { x: baseX + tailGap, y: baseY + tailGap, transform: 'translate(0%, 0%)' };
        case 'left-top':
          return { x: baseX - tailGap, y: baseY - tailGap, transform: 'translate(-100%, 0%)' };
        case 'left-bottom':
          return { x: baseX - tailGap, y: baseY + tailGap, transform: 'translate(-100%, -100%)' };
        case 'right-top':
          return { x: baseX + tailGap, y: baseY - tailGap, transform: 'translate(0%, 0%)' };
        case 'right-bottom':
          return { x: baseX + tailGap, y: baseY + tailGap, transform: 'translate(0%, -100%)' };
        case 'top':
        default:
          return { x: anchorX, y: anchorY - tailGap, transform: 'translate(-50%, -100%)' };
      }
    };

    const boundsFor = (side: Side, px: number, py: number) => {
      switch (side) {
        case 'top': return { left: px - width / 2, right: px + width / 2, top: py - height, bottom: py };
        case 'bottom': return { left: px - width / 2, right: px + width / 2, top: py, bottom: py + height };
        case 'left': return { left: px - width, right: px, top: py - height / 2, bottom: py + height / 2 };
        case 'right': return { left: px, right: px + width, top: py - height / 2, bottom: py + height / 2 };
        case 'top-left': return { left: px - width, right: px, top: py - height, bottom: py };
        case 'top-right': return { left: px, right: px + width, top: py - height, bottom: py };
        case 'bottom-left': return { left: px - width, right: px, top: py, bottom: py + height };
        case 'bottom-right': return { left: px, right: px + width, top: py, bottom: py + height };
        case 'left-top': return { left: px - width, right: px, top: py, bottom: py + height };
        case 'left-bottom': return { left: px - width, right: px, top: py - height, bottom: py };
        case 'right-top': return { left: px, right: px + width, top: py, bottom: py + height };
        case 'right-bottom':
        default:
          return { left: px, right: px + width, top: py - height, bottom: py };
      }
    };

    const margin = 4;
    const overflowScore = (b: { left: number; right: number; top: number; bottom: number }) => (
      Math.max(0, margin - b.left) +
      Math.max(0, b.right - (containerWidth - margin)) +
      Math.max(0, margin - b.top) +
      Math.max(0, b.bottom - (containerHeight - margin))
    );

    const flipVertical = (side: Side): Side => {
      if (side === 'top') return 'bottom';
      if (side === 'bottom') return 'top';
      if (side.startsWith('top-')) return `bottom-${side.slice(4)}` as Side;
      if (side.startsWith('bottom-')) return `top-${side.slice(7)}` as Side;
      if (side.endsWith('-top')) return `${side.slice(0, -4)}-bottom` as Side;
      if (side.endsWith('-bottom')) return `${side.slice(0, -7)}-top` as Side;
      return side;
    };

    const flipHorizontal = (side: Side): Side => {
      if (side === 'left') return 'right';
      if (side === 'right') return 'left';
      if (side.startsWith('left-')) return `right-${side.slice(5)}` as Side;
      if (side.startsWith('right-')) return `left-${side.slice(6)}` as Side;
      if (side.endsWith('-left')) return `${side.slice(0, -5)}-right` as Side;
      if (side.endsWith('-right')) return `${side.slice(0, -6)}-left` as Side;
      return side;
    };

    let side = requestedSide;
    let placement = placeForSide(side);
    let bestScore = overflowScore(boundsFor(side, placement.x, placement.y));
    if (bestScore > 0) {
      const candidates = [
        flipVertical(requestedSide),
        flipHorizontal(requestedSide),
        flipHorizontal(flipVertical(requestedSide)),
        requestedSide,
      ];

      for (const candidate of candidates) {
        const nextPlacement = placeForSide(candidate);
        const score = overflowScore(boundsFor(candidate, nextPlacement.x, nextPlacement.y));
        if (score < bestScore) {
          bestScore = score;
          side = candidate;
          placement = nextPlacement;
        }
      }
    }

    const bounds = boundsFor(side, placement.x, placement.y);
    let dx = 0;
    let dy = 0;
    if (bounds.left < margin) dx += margin - bounds.left;
    if (bounds.right + dx > containerWidth - margin) dx -= (bounds.right + dx) - (containerWidth - margin);
    if (bounds.top < margin) dy += margin - bounds.top;
    if (bounds.bottom + dy > containerHeight - margin) dy -= (bounds.bottom + dy) - (containerHeight - margin);

    let transform = placement.transform;
    if (dx !== 0 || dy !== 0) {
      transform = `${transform} translate(${dx}px, ${dy}px)`;
    }

    domElement.style.left = `${placement.x}px`;
    domElement.style.top = `${placement.y}px`;
    domElement.style.transform = transform;
    domElement.style.display = 'block';

    if (arrowEl && options.showArrow) {
      const color = domElement.style.background || options.backgroundColor || '#ffffff';
      const size = `${options.arrowSize ?? 8}px`;
      const shiftedBounds = {
        left: bounds.left + dx,
        right: bounds.right + dx,
        top: bounds.top + dy,
        bottom: bounds.bottom + dy,
      };
      const clampPercent = (value: number) => Math.max(10, Math.min(90, value));
      const orient = side.startsWith('top') ? 'top'
        : side.startsWith('bottom') ? 'bottom'
        : side.startsWith('left') ? 'left'
        : side.startsWith('right') ? 'right'
        : side.endsWith('-top') ? side.split('-')[0]
        : side.endsWith('-bottom') ? side.split('-')[0]
        : 'top';

      arrowEl.style.borderLeft = '0';
      arrowEl.style.borderRight = '0';
      arrowEl.style.borderTop = '0';
      arrowEl.style.borderBottom = '0';
      arrowEl.style.left = '';
      arrowEl.style.right = '';
      arrowEl.style.top = '';
      arrowEl.style.bottom = '';

      if (orient === 'top' || orient === 'bottom') {
        const alignPercent = clampPercent(((placement.x - shiftedBounds.left) / Math.max(1, width)) * 100);
        if (orient === 'top') {
          arrowEl.style.left = `${alignPercent}%`;
          arrowEl.style.bottom = `-${size}`;
          arrowEl.style.transform = 'translateX(-50%)';
          arrowEl.style.borderLeft = `${size} solid transparent`;
          arrowEl.style.borderRight = `${size} solid transparent`;
          arrowEl.style.borderTop = `${size} solid ${color}`;
        } else {
          arrowEl.style.left = `${alignPercent}%`;
          arrowEl.style.top = `-${size}`;
          arrowEl.style.transform = 'translateX(-50%)';
          arrowEl.style.borderLeft = `${size} solid transparent`;
          arrowEl.style.borderRight = `${size} solid transparent`;
          arrowEl.style.borderBottom = `${size} solid ${color}`;
        }
      } else {
        const alignPercent = clampPercent(((placement.y - shiftedBounds.top) / Math.max(1, height)) * 100);
        if (orient === 'left') {
          arrowEl.style.right = `-${size}`;
          arrowEl.style.top = `${alignPercent}%`;
          arrowEl.style.transform = 'translateY(-50%)';
          arrowEl.style.borderTop = `${size} solid transparent`;
          arrowEl.style.borderBottom = `${size} solid transparent`;
          arrowEl.style.borderLeft = `${size} solid ${color}`;
        } else {
          arrowEl.style.left = `-${size}`;
          arrowEl.style.top = `${alignPercent}%`;
          arrowEl.style.transform = 'translateY(-50%)';
          arrowEl.style.borderTop = `${size} solid transparent`;
          arrowEl.style.borderBottom = `${size} solid transparent`;
          arrowEl.style.borderRight = `${size} solid ${color}`;
        }
      }
    }

    if (force) {
      this.viewer.scene.requestRender?.();
    }
  }

  /** State of the DOM window stack. Visibility is available separately via isVisible(). */
  getWindowOrderingStatus(): { phase: 'legacy' | 'active' | 'removed'; layerOrder?: number; pickPriority: number; orderIndex?: number } {
    const { layerOrder, orderIndex } = this.infoOptions;
    return {
      phase: this.destroyed ? 'removed' : layerOrder === undefined ? 'legacy' : 'active',
      layerOrder,
      pickPriority: (this.entity as OverlayEntity)._pickPriority ?? 0,
      orderIndex,
    };
  }

  update(options: Partial<InfoWindowOptions>): void {
    if (this.destroyed || !this.internalData) return;
    validateLayerOrder(options);
    const { layerOrder: requestedLayer, pickPriority, orderIndex, ...presentation } = options;
    const layerOrder = requestedLayer ?? this.infoOptions.layerOrder;
    const nextOptions = this.mergeOptions({
      ...this.infoOptions, ...presentation, layerOrder, orderIndex: orderIndex ?? this.infoOptions.orderIndex,
      pickPriority: pickPriority ?? this.infoOptions.pickPriority,
    });
    if (Object.keys(presentation).length) this.updatePresentation(presentation, nextOptions, this.internalData);
    if (this.destroyed || !this.internalData) return;
    this.internalData.layer.setLayerOrder(layerOrder);
    this.infoOptions = nextOptions;
    if (pickPriority !== undefined) (this.entity as OverlayEntity)._pickPriority = pickPriority;
  }

  private updatePresentation(options: Partial<InfoWindowOptions>, nextOptions: InfoWindowOptions, data: InternalInfoWindowData): void {
    const { domElement, arrowEl } = data;
    const contentWrap = options.content === undefined ? null : domElement.querySelector('.cesium-info-window-content');
    const oldChildren = contentWrap && Array.from(contentWrap.childNodes);
    const content = typeof options.content === 'string' ? undefined : options.content;
    const contentParent = content?.parentNode;
    const contentNextSibling = content?.nextSibling ?? null;
    const oldStyle = domElement.style.cssText;
    const oldArrowStyle = arrowEl?.style.cssText;
    const oldPosition = this.entity.position;
    const oldShow = this.entity.show;
    const position = this.toCartesian3(options.position);
    let contentReplaced = false;

    try {
      if (options.backgroundColor !== undefined) domElement.style.background = options.backgroundColor;
      if (options.color !== undefined) domElement.style.color = options.color;
      if (options.font !== undefined) domElement.style.font = options.font;
      if (options.width !== undefined) domElement.style.width = `${options.width}px`;
      if (options.height !== undefined) domElement.style.height = `${options.height}px`;
      if (options.style !== undefined) Object.assign(domElement.style, options.style);
      if (position) this.entity.position = new Cesium.ConstantPositionProperty(position);
      if (options.show !== undefined) this.entity.show = options.show;
      if (contentWrap) {
        if (typeof options.content === 'string') {
          contentWrap.innerHTML = options.content;
        } else if (content) {
          contentWrap.replaceChildren(content);
        }
        contentReplaced = true;
      }
      this.updateDomPosition(true, nextOptions);
    } catch (error) {
      if (contentReplaced && contentWrap && oldChildren) contentWrap.replaceChildren(...oldChildren);
      if (content && contentParent && content.parentNode !== contentParent) {
        contentParent.insertBefore(content, contentNextSibling?.parentNode === contentParent ? contentNextSibling : null);
      }
      domElement.style.cssText = oldStyle;
      if (arrowEl && oldArrowStyle !== undefined) arrowEl.style.cssText = oldArrowStyle;
      // Entity setters assign before notifying subscribers, which may themselves throw.
      try { if (this.entity.position !== oldPosition) this.entity.position = oldPosition; } catch { /* restored */ }
      try { if (this.entity.show !== oldShow) this.entity.show = oldShow; } catch { /* restored */ }
      throw error;
    }
  }

  setPosition(position: OverlayPosition): void {
    if (this.destroyed) return;
    const cartesian = this.toCartesian3(position);
    if (!cartesian) return;
    this.entity.position = new Cesium.ConstantPositionProperty(cartesian);
    this.updateDomPosition(true);
  }

  setContent(content: string | HTMLElement): void {
    this.update({ content });
  }

  setVisible(show: boolean): void {
    if (this.destroyed) return;
    this.entity.show = show;
    this.infoOptions.show = show;
    if (this.internalData) {
      if (!show) {
        this.internalData.domElement.style.display = 'none';
      } else {
        this.updateDomPosition(true);
      }
    }
  }

  show(): void {
    this.setVisible(true);
  }

  hide(): void {
    this.setVisible(false);
  }

  remove(): void {
    if (this.destroyed) return;

    this.sourceRemovalListener?.();
    this.sourceRemovalListener = undefined;

    if (this.cameraMoveStartListener) {
      this.cameraMoveStartListener();
      this.cameraMoveStartListener = undefined;
    }
    if (this.cameraMoveEndListener) {
      this.cameraMoveEndListener();
      this.cameraMoveEndListener = undefined;
    }

    const data = this.internalData;
    this.internalData = undefined;
    this.domListeners.abort();
    data?.postRenderListener?.();
    data?.layer.remove();
    super.remove();
  }

  getPosition(): [number, number] | null {
    const pos = this.entity.position?.getValue(Cesium.JulianDate.now());
    return pos ? this.toLngLat(pos) : null;
  }
}
