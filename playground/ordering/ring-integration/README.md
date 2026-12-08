# T11 Ring 分层验收

`OverlayService.addRing(options)` 返回原 `Ring` 实例。传入合法的 `layerOrder` 即启用二维十槽位分层，零和负值有效。运行时通过 `setOverlayOrder` 更新整组层序。未传 `layerOrder` 的调用继续使用原生路径。

| 组成 | 逻辑层内槽位 | 绘制语义 |
| --- | --- | --- |
| 发光主线 | 1 | 共用填充槽位 0 上方的边界槽位。使用原生 PolylineGlow 材质，线宽默认 8 像素。 |
| 可选内线 | 2 | 与主线走同一条圆周，宽度为 `max(1, width - 2)`。保留实线或虚线在发光主线之上的顺序。 |
| 圆环中心 | 无 | Ring 无填充。两条线共用一个圆心、一个半径和一个根 Entity。 |

每个逻辑层仍有 10 个槽位。高层填充可以盖过低层的两条线。同层中，`pickPriority` 只改变拾取和点击。两个成员同时覆盖一个像素时，只返回一个 Ring 根。

## 公开属性和操作

| 属性或入口 | 支持范围与验证 |
| --- | --- |
| `position`、`coordSystem`、`setPosition`、`getPosition` | 使用原坐标转换，默认 WGS84。经纬度数组可带高度，也接受 Cartesian3。返回圆心经纬度。浏览器验证移动后的旧点穿透和新点命中。Cartesian3 和其他坐标系未单独浏览器验收。 |
| `radius`、`segments`、`setRadius`、`getRadius` | 半径单位为米，两条线使用同一条闭合圆周。默认 128 段。验证 128→64 段与 65→80 米。分层 Ring 要求有限圆心和高度、正有限半径、至少 3 个安全整数段。同步校验失败保留已生效状态。 |
| `width`、`showInnerLine` | 主线默认 8 像素，内线默认启用。分层 Ring 要求正有限线宽。验证 18/16 像素、宽度更新、绘制和候选以及增删内线失败时恢复旧成员。依旧使用 Cesium 的像素线宽。 |
| `color`、`glowPower` | Cyan 和 0.25 为默认值，发光强度保持 0–1 钳制。保留 Cesium Color、CSS 颜色与 alpha。浏览器验证发光半透明和独立改发光强度后的取值。 |
| `lineColor`、`lineStyle`、`lineMaterialMode` | 依旧默认白色实线，虚线默认 Stripe，也支持 Dash。浏览器验证三种材质与切换。Color alpha 0、0.5、1 分别验证穿透、合成和覆盖。 |
| `stripeRepeat`、`dashLength`、`dashPattern`、`gapColor` | 默认分别为 32、16、Cesium 的 dashPattern 和透明。分层 Ring 的 `update` 支持单独更新这些参数。浏览器验证 Stripe repeat 13、Dash length 18/pattern 43690 及两种材质的透明空隙。其他图案、间隙颜色组合未逐项验收。 |
| `clampToGround`、`groundHeightEpsilon` | 贴地为默认。贴地源顶点使用非负 epsilon，实际显示遵循 Cesium 贴地规则。非贴地源顶点采用圆心高度。验证贴地 3/8 米与非贴地 234 米、切换、回滚及像素拾取。高度用于原几何，合成决定层序。真实地形报告能力回退。 |
| `lineWidth`、`glowWidth`、`speed` | 核心 Ring 的历史保留字段，构造和更新均不参与绘制。使用 `width` 控制主线及派生内线宽度。 |
| `id`、`metadata`、`layerKey`、`getEntity`、`getMembers` | 沿用 BaseOverlay 的 ID 和兼容字段语义。会话不读取元数据或业务层键。服务查找和点击始终返回原根。内线启闭时更新成员，失败时恢复旧实例。 |
| `layerOrder`、`pickPriority`、`orderIndex`、`interaction` | 通过 `setOverlayOrder` 更新顺序。新候选保留 `interaction.enabled` 及组过滤，按层级、拾取优先级、稳定顺序比较。实测零层、负层、正反创建、运行时换层、`pickPriority` 只改点击、新旧共存、`interaction.priority` 不抢占。数字校验覆盖小数、非有限值与展开溢出。 |
| `onClick`、`selectable`、`clickHighlight`、`selectionHighlight`、`hoverHighlight` | 沿用根资格和服务高亮规则。公共测试覆盖缺省、显式可选/不可选、回调和仅配置高亮。真实点击验证回调收到原根、候选去重和资格穿透。高亮配置的所有组合和完整真实 hover 手势未验收。 |
| `show`、`setVisible`、`isVisible`、`remove`、`destroy` | 分层 Ring 的内线随根显隐。浏览器验证服务删除、实例删除、准备中删除、外部删根、重复清理及 Viewer 销毁。直接外部删除内线可通过 `member-removed` 识别。 |
| 公开 Entity 的 PolylineGraphics | 复用 Cesium 线的几何和材质。内线动态 `show` 已按时钟变化验证像素与点击。额外 Graphics、图片及自定义材质报告能力限制。直接 Graphics 的其他动态属性、阴影、分类、时间可用性组合和自定义回调闭包未逐一验收。 |

`getOrdering().getStatus()` 提供 `preparing`、`active`、`fallback`、配置与有效顺序、失败原因和命中完整性。浏览器验证切换原生模式并恢复严格二维。对于已生效对象，准备或发布失败时恢复旧像素、候选、成员身份、配置与顺序。严格二维的已提交对象使用完整 alpha 命中，`pickOverlays` 汇总原生候选，整体保守返回 `native-limited`。

## 复现与证据

```powershell
pnpm exec vite --config playground/ordering/ring-integration/vite.config.mjs
node scripts/verify-ring-integration.mjs <playwright路径> <Chrome路径> http://127.0.0.1:7896
```

2026-12-08 在 Chromium 156.0.8078.4、Cesium 1.134.1、640×480、DPR 1、默认二维投影和椭球环境通过 42 个场景。页面异常和销毁后附着的画布均为 0。每个场景保存截图、像素坐标及 RGBA、公共命中或真实鼠标点击和回调。[完整记录](evidence/results.json)

- [同层 Ring、Icon、Rectangle](evidence/mixed-true-false-0.png) · [反向创建](evidence/mixed-true-true-0.png) · [Ring 的低层遮挡](evidence/order-lowered.png) · [Ring 整组升层](evidence/order-raised.png)
- [半透明内线](evidence/alpha-0.5.png) · [贴地 Dash 空隙](evidence/material-dash-true.png) · [成员删除失败后保留旧图](evidence/failed-remove-inner.png) · [外部删根后无残留](evidence/removed-external.png)

旧的显式渲染平面仅验证会话共存和资格。其他浏览器、设备像素比、投影、真实地形、跨维度变形、编辑手势、共享 Viewer 上的多服务组合、WebGL 恢复及容量未验证。旧 `MapRing` API 页面关于兼容线宽字段的描述与核心实际不同，这里以 `OverlayService.addRing` 的实现为准。

## 工程检查

- 在最新分支基线 `c20218f` 上进行最终隔离验证。全量测试 39 个文件、363 项通过。全仓类型检查、库构建和使用 dist 声明的消费者检查通过。历史 T10 日志有 13 个嵌入 playground 套件加载失败和 993 条类型诊断，最终基线未复现。
- 在 T10 基线的隔离工作树上复跑 Icon/普通 Rectangle、粗边框 Rectangle、Circle、Marker、SVG、Label、Polygon 和 Polyline 浏览器夹具，8 套通过。期间当前分支清理了这些历史夹具，T11 的复现命令使用独立配置。
- [双轴审查及处理](REVIEW.md) · [前置浏览器回归摘要](evidence/browser-regressions.txt)
