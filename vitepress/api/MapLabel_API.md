# Label API

用 `OverlayService` 创建覆盖物，并通过返回的 `Label` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## LabelOptions

- `position`: OverlayPosition（必填）
- `text`: string（必填）
- `font`: string，默认 `14px sans-serif`
- `fillColor`: Color | string，默认 white
- `outlineColor`: Color | string，默认 black
- `outlineWidth`: number，默认 2
- `style`: Cesium.LabelStyle，默认 FILL_AND_OUTLINE
- `pixelOffset`: Cesium.Cartesian2
- `eyeOffset`: Cesium.Cartesian3
- `horizontalOrigin`: Cesium.HorizontalOrigin，默认 CENTER
- `verticalOrigin`: Cesium.VerticalOrigin，默认 BOTTOM
- `heightReference`: Cesium.HeightReference，默认 NONE
- `scale`: number，默认 1.0
- `showBackground`: boolean，默认 false
- `backgroundColor`: Color | string
- `backgroundPadding`: Cesium.Cartesian2
- `disableDepthTestDistance`: number，默认 Infinity
- `clickHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `hoverHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `onClick`: (entity: Entity) => void
- `id`: string

> 公共选项及交互资格见 [BaseOverlayOptions](./OverlayService_API.md#baseoverlayoptions)。

## 分层

在 `OverlayService.addLabel` 的 `LabelOptions` 中传入 `layerOrder` 即可按对象启用。也可传入同层拾取优先级 `pickPriority`、稳定顺序 `orderIndex` 和交互分组 `interaction`。服务构造时可省略 `ordering`。

字形、描边和背景一起使用槽位 0。文本为空时，对象状态可报告 `empty-label`。使用自定义字体时先完成字体注册，再创建或更新标签。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setPosition(position: OverlayPosition): void
setText(text: string): void
update(options: Partial<LabelOptions>): void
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
const label = overlays.addLabel({
  position: [116.3974, 39.9093],
  text: '北京',
  layerOrder: 0,
});

label.setText('北京市');
label.update({ font: '16px sans-serif' });
overlays.setOverlayOrder(label.getEntity(), { layerOrder: 2 });
```
