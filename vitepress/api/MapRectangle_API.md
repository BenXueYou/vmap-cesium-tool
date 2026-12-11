# Rectangle API

用 `OverlayService` 创建覆盖物，并通过返回的 `Rectangle` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## RectangleOptions

- `coordinates`: Cesium.Rectangle（必填）
- `renderMode`: 'auto' | 'entity' | 'primitive'，默认 auto
- `material`: Cesium.MaterialProperty | Color | string，默认 BLUE(0.5)
- `outline`: boolean，默认 true
- `outlineColor`: Color | string，默认 black
- `outlineWidth`: number，默认 1
- `clampToGround`: boolean，默认 true（粗边框模式下默认贴地）
- `height`: number（clampToGround=false 时基准高度）
- `heightReference`: Cesium.HeightReference
- `extrudedHeight`: number
- `heightEpsilon`: number（高度容差，避免共面深度冲突）
- `clickHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `hoverHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `onClick`: (entity: Entity) => void
- `id`: string

## 分层

在 `OverlayService.addRectangle` 的 `RectangleOptions` 中传入 `layerOrder` 即可按对象启用。也可传入同层拾取优先级 `pickPriority`、稳定顺序 `orderIndex` 和交互分组 `interaction`。服务构造时可省略 `ordering`。

普通和粗边框矩形共用同一接口。填充使用槽位 0，边框使用槽位 1，命中归到同一个根。可用 `update` 调整 `outline` 和 `outlineWidth`。从普通矩形切换为粗边框时，若当前非零或动态旋转无法延续，更新会同步抛错并保留原状态。分层 Rectangle 对显式 `renderMode: 'primitive'` 报告 `unsupported-property:rectangle.renderMode`。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setCoordinates(coordinates: Cesium.Rectangle): void
update(options: Partial<RectangleOptions>): void
getEntity(): Entity
getId(): string
setVisible(show: boolean): void
remove(): void
```

由服务创建的覆盖物可使用 `overlays.removeOverlay(instance.getId())` 删除，由服务同时清理覆盖物登记。

## 示例

```ts
import { Rectangle as CesiumRectangle } from 'cesium';
import { OverlayService } from '@xingm/vmap-cesium-toolbar';

const overlays = new OverlayService(viewer);
const rectangle = overlays.addRectangle({
  coordinates: CesiumRectangle.fromDegrees(116.3, 39.9, 116.6, 40.1),
  outlineWidth: 8,
  layerOrder: 0,
});

rectangle.setCoordinates(CesiumRectangle.fromDegrees(116.3, 39.9, 116.7, 40.1));
rectangle.update({ outlineWidth: 1 });
overlays.setOverlayOrder(rectangle.getEntity(), { layerOrder: 2 });
```
