# InfoWindow API

用 `OverlayService` 创建覆盖物，并通过返回的 `InfoWindow` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## InfoWindowOptions

- `position`: OverlayPosition（必填）
- `content`: string | HTMLElement（必填）
- `width`: number
- `height`: number
- `pixelOffset`: Cesium.Cartesian2（x 向右，y 向上，单位 CSS 像素）
- `show`: boolean，默认 true
- `onClick`: (entity: Entity) => void
- `id`: string
- `closable`: boolean
- `onClose`: (entity: Entity) => void
- `backgroundColor`: string
- `color`: string
- `font`: string
- `className`: string（自定义 class）
- `style` 的类型为 `Partial<CSSStyleDeclaration>`。
- `showArrow`: boolean，默认 false
- `arrowSize`: number，默认 8
- `positionOffset`: 位置方向，默认 top
- `hideWhenOutOfView`: boolean，默认 true
- `anchorHeight`: number，默认 10
- `anchorPixel`: number
- `tailGap`: number，默认 8
- `updateInterval`: number，默认 0

> 公共选项及交互资格见 [BaseOverlayOptions](./OverlayService_API.md#baseoverlayoptions)。

## 分层

在 `OverlayService.addInfoWindow` 的 `InfoWindowOptions` 中传入 `layerOrder` 即可按对象启用。可使用零与负值。服务构造时可省略 `ordering`。

窗口始终浮在同一 Viewer 的地理覆盖物上方。`layerOrder` 只比较窗口：显式分层的窗口高于旧窗口，含负层；同层初始后创建者在前，点击后在本层内置顶。旧窗口仍可在旧窗口之间点击置顶。`pickPriority` 与 `orderIndex` 可记录，窗口堆叠使用层值和同层置顶顺序。窗口实际接收点击的区域会拦住同次地图和覆盖物点击。

`getWindowOrderingStatus()` 返回 `phase`、`layerOrder`、`pickPriority` 和可选的 `orderIndex`。`phase` 为 `legacy`、`active` 或 `removed`。只创建窗口时可直接从实例读取状态，用 `isVisible()` 单独查询可见性。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setPosition(position: OverlayPosition): void
setContent(content: string | HTMLElement): void
getWindowOrderingStatus(): { phase: 'legacy' | 'active' | 'removed'; layerOrder?: number; pickPriority: number; orderIndex?: number }
update(options: Partial<InfoWindowOptions>): void
getEntity(): Entity
getId(): string
setVisible(show: boolean): void
remove(): void
```

由服务创建的覆盖物可使用 `overlays.removeOverlay(instance.getId())` 删除，由服务同时清理覆盖物登记。

## 示例

```ts
import { OverlayService } from '@xingm/vmap-cesium-toolbar';

const overlays = new OverlayService(viewer);
const win = overlays.addInfoWindow({
  position: [116.3974, 39.9093],
  content: '北京',
  layerOrder: 0,
});

win.setContent('北京市');
win.update({ layerOrder: 2 });
const windowStatus = win.getWindowOrderingStatus();
```
