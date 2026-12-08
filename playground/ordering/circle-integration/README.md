# T09 — Circle Entity 共享填充与边框槽位

`OverlayService.addCircle` 实际采用 Entity 后端时，仅传合法 `layerOrder` 即自动进入既有十槽协调器，返回原 `Circle`。零和负层有效；非法层序在根与填充成员创建前拒绝。旧显式排序会话可与新对象共存。未改写 auto/Primitive 后端选择；其一致性仍属 T13。

细圆使用原根 Ellipse 的填充 **0**、原生描边 **1**。粗圆保留原根 Polygon 环（**1**）和独立 Ellipse 填充（**0**），保留原半径减线宽的内圆及米制边框语义。所有同层对象共享槽位，较高逻辑层的全部组成部分高于较低对象。组件继续使用统一排序核心、单辅助 Viewer、根/成员登记、源实例遮罩及唯一编辑/高亮内核；不增加高度偏移来排序。

成员、几何、材质及顺序更新通过既有栅格事务共同发布像素和命中。同步成员创建或几何重建异常保留原报错并恢复调用前完整状态；准备/绘制失败恢复最近已提交的源 Graphics/Property 引用、常量及嵌套材质值、配置、成员身份和高亮缓存。外部 CallbackProperty 闭包状态不能由组件回滚。细粗切换及边框启停保持根身份，选中时新增填充和替换根图形仍使用既有高亮内核，取消后恢复基础样式。

## 公开属性与条件

| 属性/入口 | 支持、条件、限制及验证 |
| --- | --- |
| `position`、`setPosition` | 保留原坐标转换和高度规则。已验贴地/非贴地中心移动，旧位置不再命中、新位置像素与真实点击一致。粗圆原根没有位置 Property，原 `getPosition()` 可返回 null；本票不改变这一既有查询限制，当前几何通过原成员位置可观察。WGS84 已验，其他坐标系未重新验收。 |
| `radius`、`getRadius`、`setRadius` | 原米制半径和内径 `max(0, radius-outlineWidth)` 不变。新分层对象的局部更新使用当前完整配置，避免只传半径/中心/材质时错误重建及丢失成员。已验 70→90、公开 getter、粗圆成员身份稳定与失败恢复。零/负/极小半径的全部 Cesium 条件未验。 |
| `outline` | 默认 true 保留。新分层 Entity 圆 false 时使用原完整椭圆且关闭边框，true 按已保存线宽恢复环成员；已验成员启停、选中开关、取消后的基础色。旧调用原行为保留。 |
| `outlineWidth` | 默认 1 保留。≤1 使用原生 Ellipse 描边；>1 使用原环形 Polygon 和原内圆，宽度仍为米，不替换为屏幕 Polyline。已验 1/8/10/12、同层共享描边、细粗切换、失败回滚及选中成员替换。原生细边框有抗锯齿，检查边框颜色贡献而非要求整个边缘为纯色。 |
| `outlineColor` | 保留原 BLACK 默认和原解析规则。黄色/青色共享槽位、动态高亮、取消与失败恢复已验；不更改缺省取值来源。 |
| `material` | 保留原 Color、字符串及 MaterialProperty。Color alpha 0/0.5/1 已逐点对照原生画面，并检查公共候选及真实点击；动态 CallbackProperty 材质与位置使用同一逻辑时间。同步 Grid/Stripe/Checkerboard 保留引用与参数，但全部图案参数未逐项像素验收。 |
| 图片/自定义 MaterialProperty | 暂无 Circle 的资源准备和回滚适配。公共状态报告 `unsupported-material:circle.material`；已生效对象此类更新保留旧样式、像素及命中。未宣称支持这类材质的分层。 |
| `clampToGround` | 默认 true 保留。贴地与非贴地的同层、跨层、正反创建、更新及原生样式对照已验。原单独 update 此配置不会立即重算全部已有几何；伴随中心/半径更新或重建才按原规则生效。未用此选项绕过层序。 |
| `groundHeightEpsilon` | 默认 0，按原规则仅贴地时使用。原构造或几何更新条件保留；任意地形/epsilon 组合未逐项验收。 |
| `heightReference` | 原细圆与粗圆各自的构造/几何更新规则保留。运行时单独 update 不重建原有 Graphics；需要在原 Cesium Property 上直接修改时仍可使用 `getEntity`/`getMembers`。任意高度引用与真实地形组合未验。 |
| `extrudedHeight` | 原构造配置保留，原局部 update 未单独应用该字段，重建时使用当前保存配置。未新增拉伸默认值或修改原环/内圆高度关系；全部拉伸组合未作浏览器验收。 |
| 细圆/粗圆高度 | 细圆沿用原地表位置加 height；粗圆沿用贴地 epsilon 或原输入高度+0.1。这是原几何规则，不随 layerOrder 改变。非贴地移动后成员高度 123.1 已验；原生与排序画面逐点一致，保留 Cesium 光照。 |
| `segments` | 兼容选项原本不控制 Entity 几何；本票保留原生成算法。显式传入时以 `unsupported-property:circle.segments` 报告回退，避免接受后宣称该属性已生效。公共测试已验。Primitive 行为留 T13。 |
| `renderMode` | 默认 auto 与既有选择条件不变。`entity` 或 auto 实际落到 Entity 的对象适用本票；实际 Primitive 继续明确不保证本票的分层能力，未强行转为 Entity。原运行时 update 不切换后端。 |
| `show`、`setVisible` | 新分层对象同步根和当前填充成员，重建使用当前可见性。像素/候选隐藏与恢复、直接实例重复删除、服务删除、准备中删除、原生源移除状态已验。 |
| `id`、`metadata`、`layerKey`、`coordSystem` | 保留 BaseOverlay 的字段来源及默认值；没有业务字段或标识映射更改。原对象检索和删除已验；任意元数据、其他坐标系未重验。 |
| `selectable`、`onClick`、`clickHighlight` | layerOrder 不赋予额外交互资格。公共测试逐项对照新旧对象资格；真实点击验证根去重、回调和公共候选一致、组优先级不抢占、新旧共存。默认值与判定来源保留。 |
| `selectionHighlight`、`hoverHighlight` | 继续沿用唯一 OverlayService 内核。已验选中时细粗切换、边框开关、失败回滚及取消后的基础样式。完整编辑手势和真实 hover 整合仍留后续票据；Circle/Mark 编辑相关原有测试通过。 |
| `layerOrder`、`pickPriority`、`orderIndex`、`interaction` | 0/负层、非法值无残留、跨层/同层/正反创建、完整迁层及失败保留旧状态已验。pickPriority 只改交互，不改同层像素；interaction.priority 不抢占有效新候选。旧资格及旧对象规则保持。 |
| 直接 Ellipse/Polygon Graphics | 保留原对象和 Property，按原生语义克隆。Ellipse 的 show/半轴/height/heightReference/extrudedHeight/extrudedHeightReference/rotation/stRotation/granularity/fill/material/outline/outlineColor/outlineWidth/numberOfVerticalLines/shadows/distanceDisplayCondition/classificationType/zIndex 均纳入跟踪；Polygon 沿用 T08 属性快照。任意阴影/分类/距离组合未逐项像素验收。 |
| 额外 Graphics/未知成员/移除成员 | 明确报告 `extra-graphics` / `extra-members` / `member-removed`；外部移除根报告 `source-removed` 并取消其候选。推荐整体删除仍使用原实例/服务入口。 |

`getOrdering().getStatus()` 提供 configured/effective、preparing/active/fallback、原因及 hitCompleteness。准备/绘制失败分别报告 `prepare-failed` / `draw-failed`，保留旧生效顺序；未知材质与 segments 有单独原因。新对象的已提交 alpha 命中为 complete；公共混合列表仍可能保守报告 native-limited。三维、暂停、相机准备、聚类及非椭球地形不宣称完整保证。

## 验收与复现

```powershell
pnpm exec vite --config playground/ordering/svg-integration/vite.config.mjs
node scripts/verify-circle-integration.mjs <playwright路径> <Chrome路径> http://127.0.0.1:7896
pnpm exec vitest run tests/OverlayServiceLayerOrder.test.ts
pnpm build
pnpm exec vue-tsc --noEmit -p playground/ordering/circle-integration/tsconfig.json
```

[浏览器结果](evidence/results.json)和同目录 PNG 使用真实 Chrome 页面截图、真实鼠标点击，记录运行环境与所加载源码 SHA256。环境为 Chrome158/Cesium1.134.1、640×480/DPR1、默认二维投影与椭球。63 个场景通过，pageerror=0，销毁后附着 canvas=0。共享槽位图像同时展示 A 边框穿过 B 填充、B 边框穿过 A 填充；含正反创建和跨圆整体迁层。细粗圆 alpha 0/0.5/1 的像素与原生模式对照通过。原生非贴地/动态材质保留 Cesium 光照，颜色不强制为纯色；色相判定只用于确认遮挡者，样式保持由原生逐点对照证明。

Polygon、Polyline、Marker、SVG、Label 的完整浏览器回归通过，机器结果在 [regressions](evidence/regressions/)。公共单文件 105 项、7 个相关公共/编辑测试文件 131 项通过；完整套件 42 文件/346 项通过，13 个既有嵌入 playground 套件加载失败。全仓类型仍有 993 条既有诊断，src 和本票夹具无新增诊断。库构建、范围类型及生成 dist 声明消费者通过。检查日志位于本地 `.scratch/overlay-layer-order-ten-slots/evidence/09-*.txt`。全仓检查没有通过。

未验证：其他投影/DPR/浏览器、多服务浏览器、旧显式几何平面组合像素、任意高度/距离/分类/真实地形组合、真实 hover/完整编辑手势、外部闭包状态回滚、上下文恢复及容量。Circle Primitive/auto 一致性属于 T13；本票不关闭父规格或其他票据。T08 曾记录一次未稳定复现的 alpha 命中异常，本次 Polygon 全矩阵回归通过不构成该未知根因已修复的证明。

审查基线为 `7aafca0`，初始实现 `c464255`。独立双轴审查发现同步成员创建/几何重建异常的 P2，已通过公共测试先红后绿和真实浏览器普通/选中状态各两类失败注入修复；取消选择后基础样式恢复。相关审查记录见 [REVIEW.md](REVIEW.md)。

最终 Circle 浏览器结束于 2026-12-08 13:37:44（Asia/Shanghai），63 场景通过，pageerror=0、销毁后 canvas=0。修复后五类完整浏览器回归再次通过。两轴独立复审确认剩余确定问题均为 0。实现提交 `c464255`，同步异常与命名修复提交 `0f50819`；最终交付记录为本分支紧随其后的 T09 提交，未推送或发布。
