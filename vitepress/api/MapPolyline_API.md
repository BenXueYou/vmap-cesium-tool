# Polyline API

用 `OverlayService` 创建覆盖物，并通过返回的 `Polyline` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## PolylineOptions

- `positions`: OverlayPosition[]（必填）
- `width`: number，默认 2
- `material`: Cesium.MaterialProperty | Color | string，默认 yellow
- `clampToGround`: boolean，默认 false
- `clickHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `hoverHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `onClick`: (entity: Entity) => void
- `id`: string

> 公共选项及交互资格见 [BaseOverlayOptions](./OverlayService_API.md#baseoverlayoptions)。

## 分层

在 `OverlayService.addPolyline` 的 `PolylineOptions` 中传入 `layerOrder` 即可按对象启用。也可传入同层拾取优先级 `pickPriority`、稳定顺序 `orderIndex` 和交互分组 `interaction`。服务构造时可省略 `ordering`。

整条线及其材质效果使用槽位 0。支持贴地和非贴地折线的分层，样式能力以材质和状态为准。例如图片或自定义材质会报告限制。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setPositions(positions: OverlayPosition[]): void
update(options: Partial<PolylineOptions>): void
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
const polyline = overlays.addPolyline({
  positions: [[116.3974, 39.9093], [116.42, 39.92]],
  width: 3,
  layerOrder: 0,
});

polyline.setPositions([[116.3974, 39.9093], [116.44, 39.92]]);
polyline.update({ width: 5 });
overlays.setOverlayOrder(polyline.getEntity(), { layerOrder: 2 });
```
