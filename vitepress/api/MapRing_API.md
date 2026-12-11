# Ring API

用 `OverlayService` 创建覆盖物，并通过返回的 `Ring` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## RingOptions

- `position`: OverlayPosition（必填）
- `radius`: number（必填，米）
- `color`: Color | string（发光颜色）
- `showInnerLine`: boolean，默认 true
- `lineColor`: Color | string
- `lineStyle`: 'solid' | 'dashed'，默认 solid
- `lineMaterialMode`: 'stripe' | 'dash'，默认 stripe
- `stripeRepeat`: number，默认 32
- `dashLength`: number，默认 16
- `dashPattern`: number
- `gapColor`: Color | string
- `width`: number（外层线宽）
- `glowPower`: number（0-1）
- `clampToGround`: boolean，默认 true
- `segments`: number，默认 128
- `onClick`: (entity: Entity) => void
- `clickHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `hoverHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `id`: string

## 分层

在 `OverlayService.addRing` 的 `RingOptions` 中传入 `layerOrder` 即可按对象启用。也可传入同层拾取优先级 `pickPriority`、稳定顺序 `orderIndex` 和交互分组 `interaction`。服务构造时可省略 `ordering`。

发光主线使用槽位 1，内线使用槽位 2，命中归到同一个根。使用 `update` 调整内线开关、实线或虚线样式。当前发光渲染使用 `width` 和 `glowPower`；`lineWidth`、`glowWidth` 和 `speed` 是保留字段。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setPosition(position: OverlayPosition): void
setRadius(radius: number): void
update(options: Partial<RingOptions>): void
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
const ring = overlays.addRing({
  position: [116.3974, 39.9093],
  radius: 1000,
  layerOrder: 0,
});

ring.setRadius(1500);
ring.update({ showInnerLine: true, lineStyle: 'dashed', lineMaterialMode: 'dash' });
overlays.setOverlayOrder(ring.getEntity(), { layerOrder: 2 });
```
