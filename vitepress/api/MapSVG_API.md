# SVG API

用 `OverlayService` 创建覆盖物，并通过返回的 `SVG` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## SvgOptions

- `position`: OverlayPosition（必填）
- `svg`: string（必填，SVG 字符串）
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

在 `OverlayService.addSvg` 的 `SvgOptions` 中传入 `layerOrder` 即可按对象启用。也可传入同层拾取优先级 `pickPriority`、稳定顺序 `orderIndex` 和交互分组 `interaction`。服务构造时可省略 `ordering`。

SVG 图标使用槽位 0，透明像素允许向下拾取。使用 `setSvg` 更新 SVG 字符串。需要等待图片提交或取消请求时，可使用[分层换图事务](./OverlayOrdering_API.md#图标和-svg-换图)。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setPosition(position: OverlayPosition): void
setSvg(svg: string): void
update(options: Partial<SvgOptions>): void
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
const svg = overlays.addSvg({
  position: [116.3974, 39.9093],
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="red"/></svg>',
  layerOrder: 0,
});

svg.setSvg('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="blue"/></svg>');
overlays.setOverlayOrder(svg.getEntity(), { layerOrder: 2 });
```
