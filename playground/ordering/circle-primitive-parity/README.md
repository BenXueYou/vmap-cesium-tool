# T13 Circle 后端分层验收

`OverlayService.addCircle` 返回原 `Circle` 实例。传入合法 `layerOrder` 直接启用分层。圆形填充和边框分别使用共享槽位 0 和 1，点中任一成员都返回原根。镜像渲染复用 Viewer 级辅助场景。每个圆独立准备栅格，成功发布时同步替换显示和命中。

| 公开属性或入口 | 支持和验证范围 |
| --- | --- |
| `renderMode` | Entity 显式请求走 Entity。默认 auto 和显式 primitive 对无显式高度的纯色贴地圆选择 GroundPrimitive，例如默认贴地的米制粗边框。保留原椭圆显式零高路径、薄边框、非贴地、高度偏移、拉伸和受支持的图案材质时选择 Entity。公共测试与 Chromium 验证选型、运行时切换、原生回退和恢复。 |
| `position`、`radius`、`coordSystem`、`getPosition`、`getRadius`、`setPosition`、`setRadius` | 保留原坐标转换和以米计的半径。分层圆要求有限中心和正的有限半径。浏览器验证中心移动和半径变化、原根与拾取同步。坐标系转换和 Cartesian3 编辑走既有路径。 |
| `material` | 支持 CSS 颜色、Color、ColorMaterialProperty 及透明度。Grid、Stripe、Checkerboard 由 Entity 绘制。浏览器覆盖 alpha 0、0.5、1 及 Checkerboard，公共测试覆盖不支持的材质及回退。Image 和自定义材质报告能力限制。 |
| `outline`、`outlineColor`、`outlineWidth` | 大于 1 的粗边框按原米制厚度，等于或超过半径时绘制实心边框。验证边框独立透明、显隐开关、宽度更新、成员增删失败、薄边框回退。原生薄边框的实际线宽取决于 Cesium 和平台。 |
| `clampToGround`、`groundHeightEpsilon`、`heightReference`、`extrudedHeight` | 沿用贴地及高度参考。厚圆的拉伸沿用内圆填充拉伸语义，边框为原高度的环。覆盖默认贴地、相对地面 8 米、非贴地 100 米中心和 0.1 米粗边框高度偏移。测试保留高度参考并检查拉伸的选型原因。 |
| `segments` | 兼容旧 Primitive 批次的圆周分段数。分层的 Entity 源几何采用 Cesium 细分。显式传入 `segments` 的分层创建会报告 `unsupported-property:circle.segments`，已有活动圆请求该更新时保留上一次已提交状态。公共测试和浏览器复核原因及更新回滚。 |
| `id`、`metadata`、`layerKey`、`getEntity`、`getMembers` | 原实例和根身份保留，重复 ID 拒绝且成员无残留。分层成员由 Viewer 级协调器管理，`layerKey` 仍用于未分层 Primitive 批次。浏览器验证同一旧批次两个圆的根 ID，以及更新或删除一个后同伴的像素和真实点击。元数据使用 BaseOverlay 的原读写入口。 |
| `layerOrder`、`pickPriority`、`orderIndex`、`interaction` | Icon、普通 Rectangle 和 Circle 混合，覆盖 -1、0、1 层及正反创建。验证较高逻辑层、共享槽位、稳定拾取、同层交互优先级和旧覆盖物共存。公共测试覆盖非法层与十倍展开溢出。 |
| `selectable`、`onClick`、`clickHighlight`、`selectionHighlight`、`hoverHighlight` | 使用 OverlayService 原资格和高亮规则。浏览器校验拾取列表、真实点击事件和根回调一致，未取得交互资格的圆穿透。公共单测验证选中状态及成员替换，旧 Primitive 批次继续走原高亮路径。 |
| `show`、`setVisible`、`isVisible`、`remove`、`destroy` | 浏览器覆盖显隐、服务删除、实例直接或重复删除、准备中删除，以及共享 Viewer 单圆捕获故障。公开状态和原始成员身份一起核验。 |

`getOrdering()?.getStatus()` 的 `backend.requested`、`selected`、`effective` 分别表示调用者请求、当前配置选型和绘制生效后端，`backend.reasons` 记录选型原因。对象状态 `phase` 和 `reasons` 表示准备、失败或回退。`guarantees` 反映场景当前能力。合并原生候选的 `pickOverlays` 总体报告 `native-limited`。

## 复现

```powershell
pnpm exec vite --config playground/ordering/circle-primitive-parity/vite.config.mjs --port 7898
node scripts/verify-circle-primitive-parity.mjs <Playwright包路径> <Chromium可执行文件>
```

Chromium 156.0.8078.4 通过 100 个场景和 148 个采样点。使用 Cesium 1.134.1 默认二维椭球、640×480、DPR 1。页面异常和销毁后残留画布均为 0。[逐点 RGBA、公共拾取、点击回调和能力状态](evidence/results.json)

- [Primitive 同层共享边框](evidence/mixed-primitive-false-0.png) · [反向创建](evidence/mixed-primitive-true-0.png) · [低层遮挡](evidence/mixed-primitive-true--1.png)
- [auto 半透明合成](evidence/alpha-auto.png) · [地面偏移](evidence/height-primitive.png) · [图案材质回退 Entity](evidence/checkerboard-auto.png)
- [共享 Viewer 的捕获失败隔离](evidence/failed-capture-shared-viewer.png) · [旧批次独立实例更新](evidence/legacy-batch-updated-true.png) · [旧批次删除后同伴继续显示](evidence/legacy-batch-removed-true.png)

工程检查通过全量测试 39 文件、378 项，`pnpm type-check`、`pnpm build`、dist 声明消费者检查及共享渲染路径的 Polygon 89 个 Chromium 场景。

其他投影、DPR、浏览器、真实地形、变形、完整拖拽和 hover 手势、自定义材质细节、WebGL 恢复和大量实例下的性能未做浏览器验收。旧批次验证覆盖重建完成后的像素和命中。原生批次重建的逐帧连续性、各种高度参考和拉伸组合、Grid、Stripe 及原生薄边框的实际像素未逐项验收。

[双轴审查](REVIEW.md)
