# T12 Polygon 后端分层验收

`OverlayService.addPolygon` 返回原 `Polygon` 实例。合法 `layerOrder`（包括 0 和负值）直接启用十槽位，无需额外配置。填充使用槽位 0，边框使用槽位 1。严格二维下，填充和边框从同一组源属性绘制，点击和拾取按同一份可见像素归到原根。运行时通过 `setOverlayOrder` 改层级、拾取优先级和稳定顺序。

| 属性或入口 | 行为与验收 |
| --- | --- |
| `renderMode` | `entity` 由 Entity 绘制。默认 `auto` 及显式 `primitive` 对严格二维纯色贴地和粗边框使用 Cesium GroundPrimitive / GroundPolylinePrimitive。非贴地、高度偏移、拉伸、原生薄边框和受支持的非纯色材质保留 Entity 绘制和槽位。原生模式及严格二维不可用时使用源 Entity。浏览器验证三种请求、后端切换和模式恢复。 |
| `material` | 保留 CSS、Color、ColorMaterialProperty 的颜色和透明度。浏览器验证纯色 alpha 0、0.5、1 与 Checkerboard 的合成和命中。Grid、Stripe 同属 Entity 路径的受支持材质，本票未分别跑浏览器像素。Image 和自定义材质会报告分层能力限制。 |
| `outline`、`outlineColor`、`outlineWidth` | 保留原生样式语义。验证粗边框跨填充、独立透明边框、开关和成员恢复。原生薄边框回到 Entity 路径，效果依 Cesium 原生贴地轮廓和平台线宽能力，本票未单独复验薄边框。 |
| `positions`、`coordSystem`、`setPositions`、`getPositions` | 使用原 WGS84 转换与 Polygon 几何。验证移动后旧位置和新位置的点选关系，以及无效顶点更新保留旧成员。基本几何要求至少三个可转换的有限顶点。Cartesian3 通过编辑相关公共单测覆盖，替代坐标系、孔洞与退化几何未逐一用浏览器验收。 |
| `clampToGround`、`groundHeightEpsilon`、`heightReference`、`extrudedHeight` | 纯色 Primitive 使用原贴地几何。Entity 保留原高度参考、偏移与拉伸规则。浏览器验证默认贴地、8 米地面偏移、关闭贴地后的 100 米粗边框源顶点及实际像素。公共测试验证设置拉伸后的配置和后端状态。其他高度参考及拉伸组合未做浏览器验收。 |
| `id`、`metadata`、`layerKey`、`getEntity`、`getMembers`、`getStyle` | 保留实例和根身份、原生路径的业务元数据与样式读取方式。十槽位协调器独立管理分层资源。省略 `layerOrder` 的 Primitive 沿用 `layerKey` 批次。浏览器验证同一旧批次两个实例命中、移除一个后另一个继续显示及响应。单测验证重复 ID、成员异常和直接销毁。 |
| `layerOrder`、`pickPriority`、`orderIndex`、`interaction` | 浏览器验证 Icon、普通 Rectangle 和 Polygon 在 -1、0、1 层、正反创建顺序的显示、拾取及点击。同层更新 `pickPriority` 只改变点击顺序。验证旧覆盖物位于负层 Polygon 下方、`interaction.priority` 不抢占新候选，以及不具备资格的 Polygon 穿透。非法层值和展开溢出由公共测试覆盖。 |
| `selectable`、`onClick`、`clickHighlight`、`selectionHighlight`、`hoverHighlight` | 沿用 OverlayService 的资格与高亮入口。浏览器点击回调按根去重。相关单测覆盖资格和选中状态下的边框替换。旧 Primitive 原生高亮与分层 Polygon 高亮的全部颜色和手势组合未逐一比较。 |
| `show`、`setVisible`、`isVisible`、`remove`、`destroy` | 浏览器验证显隐、服务及实例移除、准备中移除、幂等清理和同批次成员隔离。共享 Viewer 上注入单个 Polygon 捕获失败，另一服务的 Polygon 样式仍成功提交。 |

分层 Polygon 用源 Entity 保留公共属性和编辑语义，严格二维的 Primitive 绘制复用一个辅助 Viewer，按填充和边框分别捕获。原先可走 Primitive 的分层调用仍以请求值形式返回 `getStyle()`。源根属于 Viewer 实体集合，原生回退也由该 Entity 绘制。省略 `layerOrder` 的旧调用继续使用批次与其原有实例 ID。

`getOrdering()?.getStatus()` 的对象条目提供 `backend.requested`、`selected`、`effective` 和原因码。准备、失败或回退时结合 `phase`、`reasons`、`configured`、`effective` 和 `guarantees` 使用。提交后的分层覆盖物采用 alpha 命中，包含原生候选的 `pickOverlays` 整体报告 `native-limited`。浏览器验证了成员捕获失败、材质限制、发布失败与顺序回滚。

## 复现与证据

```powershell
pnpm exec vite --config playground/ordering/polygon-primitive-parity/vite.config.mjs --port 5178
node scripts/verify-polygon-primitive-parity.mjs <Playwright包路径> <Chromium可执行文件> http://127.0.0.1:5178
```

2026-12-08 在 Chromium 156.0.8078.4、Cesium 1.134.1、640×480、DPR 1 和默认二维椭球场景下通过 89 个场景。记录包含截图、采样坐标及 RGBA、公共拾取、鼠标点击、回调和能力状态。页面异常和销毁后残留画布均为 0。[完整记录](evidence/results.json)

- [同层边框、Icon 与普通 Rectangle](evidence/mixed-primitive-false-0.png) · [反向创建](evidence/mixed-primitive-true-0.png) · [低层遮挡](evidence/mixed-primitive-true--1.png)
- [半透明填充](evidence/alpha-auto.png) · [地面偏移](evidence/height-primitive.png) · [Checkerboard Entity 绘制](evidence/checkerboard-auto.png)
- [共享 Viewer 捕获失败隔离](evidence/failed-capture-shared-viewer.png) · [旧批次移除后同伴仍可用](evidence/legacy-batch-removed-true.png)

工程检查通过全量测试 39 文件、369 项，`pnpm type-check`、`pnpm build`、dist 声明消费者检查和 T11 Ring 的 42 个 Chromium 场景。

其他浏览器、DPR、真实地形、自定义投影、二维到三维变形、真实拖拽或 hover 手势、WebGL 恢复及大批量容量未验证。原生批次重建过程中的逐帧连续性未验收。

[双轴审查及处理](REVIEW.md)
