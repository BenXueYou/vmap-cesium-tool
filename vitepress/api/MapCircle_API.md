# Circle API

用 `OverlayService` 创建覆盖物，并通过返回的 `Circle` 实例更新。兼容入口 `CesiumOverlayService` 返回根 `Entity`。

## CircleOptions

- `position`: OverlayPosition（必填）
- `radius`: number（必填，米）
- `renderMode`: 'auto' | 'entity' | 'primitive'，默认 auto
- `material`: Cesium.MaterialProperty | Color | string，默认 BLUE(0.5)
- `outline`: boolean
- `outlineColor`: Color | string，默认 black
- `outlineWidth`: number
- `segments`: number（粗边框模式分段数，默认 256）
- `clampToGround`: boolean，默认 true（粗边框模式下默认贴地）
- `heightReference`: Cesium.HeightReference
- `extrudedHeight`: number
- `heightEpsilon`: number（粗边框模式高度容差）
- `clickHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `hoverHighlight`: boolean | { color?: Color | string; fillAlpha?: number }，默认 false
- `onClick`: (entity: Entity) => void
- `layerKey`: string（primitive 分层渲染 key）
- `id`: string

## 分层

在 `OverlayService.addCircle` 的 `CircleOptions` 中传入 `layerOrder` 即可按对象启用。也可传入同层拾取优先级 `pickPriority`、稳定顺序 `orderIndex` 和交互分组 `interaction`。服务构造时可省略 `ordering`。

填充使用槽位 0，边框使用槽位 1，命中归到同一个根。`entity` 使用 Entity。`auto` 或 `primitive` 在严格二维中可用地面 Primitive 绘制符合条件的无显式高度的纯色贴地圆。原生薄边框、非贴地、显式高度、拉伸或受支持的非纯色材质可使用 Entity 继续分层。通过 `status.objects[].backend` 查询选型；分层时显式 `segments` 会报告 `unsupported-property:circle.segments`。省略 `layerOrder` 的原生 Primitive 批次继续应用 `segments`。

[排序字段、状态与更新](./OverlayOrdering_API.md)

## 实例方法

```ts
setPosition(position: OverlayPosition): void
setRadius(radius: number): void
update(options: Partial<CircleOptions>): void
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
const circle = overlays.addCircle({
  position: [116.3974, 39.9093],
  radius: 800,
  layerOrder: 0,
});

circle.setRadius(1000);
circle.update({ outlineColor: '#ffffff' });
overlays.setOverlayOrder(circle.getEntity(), { layerOrder: 2 });
```
