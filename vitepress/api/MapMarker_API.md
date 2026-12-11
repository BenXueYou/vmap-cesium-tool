# Marker API

用 `OverlayService` 创建覆盖物，并通过返回的 `Marker` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## MarkerOptions

- `position`: OverlayPosition（必填）
- `pixelSize`: number，默认 10
- `color`: Cesium.Color | string，默认 red
- `outlineColor`: Cesium.Color | string，默认 white
- `outlineWidth`: number，默认 2
- `heightReference`: Cesium.HeightReference，默认 NONE
- `scaleByDistance`: Cesium.NearFarScalar
- `disableDepthTestDistance`: number，默认 Infinity
- `clickHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `hoverHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `onClick`: (entity: Entity) => void
- `id`: string

> 公共选项及交互资格见 [BaseOverlayOptions](./OverlayService_API.md#baseoverlayoptions)。

## 分层

在 `OverlayService.addMarker` 的 `MarkerOptions` 中传入 `layerOrder` 即可按对象启用。也可传入同层拾取优先级 `pickPriority`、稳定顺序 `orderIndex` 和交互分组 `interaction`。服务构造时可省略 `ordering`。

点标记的填充和描边一起使用槽位 0。修改位置、像素尺寸和颜色后，可通过分层状态查询新画面是否就绪。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setPosition(position: OverlayPosition): void
update(options: Partial<MarkerOptions>): void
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
const marker = overlays.addMarker({
  position: [116.3974, 39.9093],
  pixelSize: 10,
  layerOrder: 0,
});

marker.setPosition([116.40, 39.91]);
marker.update({ pixelSize: 14, color: '#e53935' });
overlays.setOverlayOrder(marker.getEntity(), { layerOrder: 2 });
```
