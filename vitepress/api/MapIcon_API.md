# Icon API

用 `OverlayService` 创建覆盖物，并通过返回的 `Icon` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## IconOptions

- `position`: OverlayPosition（必填）
- `image` 为必填项，类型为 `IconImage`，支持图片 URL、data URL、`HTMLCanvasElement` 和 `HTMLImageElement`。
- `width`: number
- `height`: number
- `scale`: number，默认 1.0
- `rotation`: number
- `pixelOffset`: Cesium.Cartesian2
- `eyeOffset`: Cesium.Cartesian3
- `horizontalOrigin`: Cesium.HorizontalOrigin，默认 CENTER
- `verticalOrigin`: Cesium.VerticalOrigin，默认 BOTTOM
- `heightReference`: Cesium.HeightReference，默认 NONE
- `disableDepthTestDistance`: number，默认 Infinity
- `color`: Color | string
- `clickHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `hoverHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `onClick`: (entity: Entity) => void
- `id`: string

> 公共选项及交互资格见 [BaseOverlayOptions](./OverlayService_API.md#baseoverlayoptions)。

## 分层

在 `OverlayService.addIcon` 的 `IconOptions` 中传入 `layerOrder` 即可按对象启用。也可传入同层拾取优先级 `pickPriority`、稳定顺序 `orderIndex` 和交互分组 `interaction`。服务构造时可省略 `ordering`。

图标使用槽位 0，透明像素允许命中下方符合条件的覆盖物。图片需可解码且允许读取像素。需要等待换图提交或取消请求时，可使用[分层换图事务](./OverlayOrdering_API.md#图标和-svg-换图)。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setPosition(position: OverlayPosition): void
setImage(image: IconImage): void
update(options: Partial<IconOptions>): void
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
const icon = overlays.addIcon({
  position: [116.3974, 39.9093],
  image: '/icons/pin.png',
  layerOrder: 0,
});

icon.setImage('/icons/pin-active.png');
icon.update({ scale: 1.2 });
overlays.setOverlayOrder(icon.getEntity(), { layerOrder: 2 });
```
