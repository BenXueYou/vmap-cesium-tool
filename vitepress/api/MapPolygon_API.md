# Polygon API

用 `OverlayService` 创建覆盖物，并通过返回的 `Polygon` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## PolygonOptions

- `positions`: OverlayPosition[]（必填）
- `renderMode`: 'auto' | 'entity' | 'primitive'，默认 auto
- `material`: Cesium.MaterialProperty | Color | string，默认 ORANGE(0.5)
- `outline`: boolean，默认 true
- `outlineColor`: Color | string，默认 black
- `outlineWidth`: number，默认 1
- `clampToGround`: boolean，默认 true（粗边框模式下默认贴地）
- `heightReference`: Cesium.HeightReference
- `extrudedHeight`: number
- `clickHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `hoverHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `onClick`: (entity: Entity) => void
- `layerKey`: string（primitive 分层渲染 key）
- `id`: string

> 公共选项及交互资格见 [BaseOverlayOptions](./OverlayService_API.md#baseoverlayoptions)。

## 分层

在 `OverlayService.addPolygon` 的 `PolygonOptions` 中传入 `layerOrder` 即可按对象启用。也可传入同层拾取优先级 `pickPriority`、稳定顺序 `orderIndex` 和交互分组 `interaction`。服务构造时可省略 `ordering`。

填充使用槽位 0，细边框和粗边框均使用槽位 1，命中归到同一个根。`entity` 使用 Entity。`auto` 或 `primitive` 在严格二维中可用地面 Primitive 绘制符合条件的纯色贴地面；薄边框、非贴地、高度偏移、拉伸或受支持的非纯色材质可使用 Entity 继续分层。通过 `status.objects[].backend` 查询请求、选型和当前后端。省略 `layerOrder` 时可继续使用原生 Primitive 批次和 `layerKey`。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setPositions(positions: OverlayPosition[]): void
update(options: Partial<PolygonOptions>): void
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
const polygon = overlays.addPolygon({
  positions: [[116.3, 39.9], [116.5, 39.9], [116.4, 40.1]],
  material: '#ff8800',
  layerOrder: 0,
});

polygon.setPositions([[116.3, 39.9], [116.6, 39.9], [116.4, 40.1]]);
polygon.update({ outlineColor: '#ffffff' });
overlays.setOverlayOrder(polygon.getEntity(), { layerOrder: 2 });
```
