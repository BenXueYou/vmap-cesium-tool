# T08 — Polygon Entity 共享槽位

`OverlayService.addPolygon` 在实际采用 Entity 后端时，仅传合法 `layerOrder` 即接入既有十槽协调器。返回原 `Polygon`，继续使用 `update`、`setPositions`、`setVisible`、`remove`、`getEntity` 和服务顺序入口。零和负层有效；校验在创建源 Entity 和粗边框前执行。旧显式排序会话中的新 Entity Polygon 也进入十槽路径。

Polygon 的填充使用槽位 **0**，原生细描边和已有粗边框 Polyline 成员都使用槽位 **1**。同层所有对象共享这些槽位；同槽位按 `orderIndex` 与稳定登记顺序绘制，`pickPriority` 仅决定交互顺序。不承诺同层复合对象整体覆盖另一对象。填充与边框的 alpha 命中共同归一化、去重到原根 Entity。

渲染复用单辅助 Viewer、固定逻辑时间、黑白帧透明度恢复及 Canvas/命中同步发布。副本克隆原 PolygonGraphics 和边框 PolylineGraphics，不替换源 Property、材质或坐标，不增加高度偏置。几何、材质内部常量、边框 Graphics 替换、成员启停及层迁移失败时，恢复最近提交的源引用、值、实例配置、成员身份、高亮缓存、像素和命中。外部 CallbackProperty 闭包自身状态不能回滚。

## 公开属性与条件

| 属性/入口 | 支持、限制及验证 |
| --- | --- |
| `positions`、`setPositions`、`getPositions` | 保留原坐标转换和构造/更新的高度处理。填充原来使用 surfacePositions（高度 0），粗边框使用原基准高度/epsilon；本票不改写这些既有语义。已验顶点移动、闭合边框更新、快速连续更新、失败回滚和旧位置无候选。 |
| 直接 `PolygonGraphics.hierarchy` | 保留原 hierarchy Property 和孔洞。已验真实孔洞穿透、CallbackProperty 同时更新几何和材质、嵌套 Cartesian 原地变化失败恢复。`PolygonOptions.positions` 本来没有孔洞字段，未新增字段；原 `setPositions` 仍按原语义重建外环。 |
| `material` | Color/string/ColorMaterialProperty 及同步的 Grid、Stripe、Checkerboard 材质保留原生属性。Color alpha 0/0.5/1、动态颜色和失败恢复有真实像素/点击；Grid 引用由公共测试验证，其他图案参数未逐项浏览器验收。 |
| 图片/自定义 MaterialProperty | 尚无本类型的资源就绪和可回滚适配。初次创建通过公共状态报告 `unsupported-material:polygon.material`，保留原生材质；已生效对象更新为此类材质时保留旧源、画面和命中，并报告原因。未将这些属性宣称为已支持分层。 |
| `outline` | 默认 true 不变。新契约 Entity Polygon 的 false 同步移除粗边框成员，true 按线宽恢复成员；旧调用行为保留。已验开关、成员登记和失败恢复。直接修改源原生 outline Property 只修改该原生描边，粗边框仍是单独成员；需要整体开关时使用原 `update`。 |
| `outlineColor` | 保留原默认来源：原生边框缺省由 Cesium 决定，粗边框缺省 ORANGE；update 原生解析 fallback BLACK、粗边框 ORANGE。已验黄色/青色共享边框、高亮及失败恢复，不统一或更改原默认值。 |
| `outlineWidth` | 原生细边框保持原生栅格化，宽边框使用既有 Polyline。新契约 update 跨过 1 时同步增删成员。已验 1/10/14、替换、失败后原成员身份和线宽。原生 1 像素边框含抗锯齿覆盖，验证其颜色贡献而非要求纯色像素。 |
| `clampToGround` | 默认 true 不变。贴地与非贴地均有混合类型、正反创建、共享槽位和点击证据。沿用既有更新条件：`update` 伴随 positions 时刷新几何/边框贴地，单独更改该配置不重算已有几何；`setPositions` 使用已保存配置。 |
| `groundHeightEpsilon` | 保留原构造/几何更新规则，仅原配置决定偏移，不用于层序。单独 update 该配置不重算旧几何。任意地形和 epsilon 组合未逐项像素验收。 |
| `heightReference` | 构造按原选项生效；原 update 没有单独应用此选项，本票不改变该历史契约。需要直接改变现有 Cesium 高度引用时可使用原 `getEntity().polygon` Property。公共测试验证构造引用，浏览器验证直接设置 NONE。 |
| `extrudedHeight`、直接 height/perPositionHeight | 保留原生高度和拉伸。已验 height=15、extrudedHeight=30、heightReference=NONE，二维原生模式与排序模式的无遮挡位置像素相同。拉伸面保留 Cesium 光照，不强制恢复为纯色。任意高度/贴地/拉伸组合未全部验证。 |
| `renderMode` | 不更改既有后端选择。`entity` 和 auto 实际落在 Entity 时适用本票；Primitive/auto 一致性留 T12。实际采用 Primitive 时不能宣称本票的分层保证；本票没有为通过验收而强制切换后端。原运行时 update 不切换后端。 |
| `show`、`setVisible` | 根和已有成员共同显隐；已验像素/候选同步、恢复、直接实例重复删除、服务删除、准备中删除和清理重建。 |
| `id`、`metadata`、`layerKey`、`coordSystem` | 保留 BaseOverlay 的来源和默认值，无业务字段映射变更。ID/原对象检索和删除已验；浏览器使用 WGS84，其他坐标系及任意元数据未重验。 |
| `selectable`、`onClick`、`clickHighlight` | 新旧资格逐项对照，不因 layerOrder 增加资格。真实鼠标验证根去重、公共候选/回调一致和新旧共存。原缺省值和判定条件保留。 |
| `selectionHighlight`、`hoverHighlight` | 继续使用唯一 OverlayService 高亮/编辑内核。已验选择、选中时细/粗边框替换和启停、新成员加入现有高亮及取消目标列表、更新失败及取消后的原基础样式；真实 hover 与完整编辑手势留后续整合验收。 |
| `layerOrder`、`pickPriority`、`orderIndex`、`interaction` | 0/负层、非法输入无残留、跨层/同层/反向创建、整体成功/失败迁移均有公共测试或真实证据。同层 pickPriority 只改拾取、不改像素；interaction.priority 不抢占新候选。组过滤和 enabled 资格沿用协调器。 |
| 直接 PolygonGraphics 其他属性 | 克隆并跟踪 show/hierarchy/height/heightReference/extrudedHeight/extrudedHeightReference/stRotation/granularity/fill/material/outline/outlineColor/outlineWidth/perPositionHeight/closeTop/closeBottom/arcType/shadows/distanceDisplayCondition/classificationType/zIndex/textureCoordinates。动态属性按固定逻辑时间取样。任意距离、分类、阴影和纹理坐标组合未逐项像素验收；二维椭球下的原生条件仍适用。 |
| 额外 Graphics/未知成员/外部移除成员 | 明确报告 `extra-graphics` / `extra-members` / `member-removed`，不静默吞掉未适配组成部分。外部移除根时报告 `source-removed` 并取消其候选，整体删除使用原 Polygon/服务删除入口。 |

`getOrdering().getStatus()` 提供 configured/effective、preparing/active/fallback、跨层/共享槽位保证及 hitCompleteness。准备/绘制失败分别报告 `prepare-failed`/`draw-failed`，保留旧生效顺序；未知材质有单独原因。新对象已提交 alpha 快照的命中为 complete，混合公共列表含原生旧对象时保守返回 native-limited。三维、暂停、相机尚未准备、聚类和非椭球地形不宣称完整保证。

## 验收与复现

```powershell
pnpm exec vite --config playground/ordering/svg-integration/vite.config.mjs
node scripts/verify-polygon-integration.mjs <playwright路径> <Chrome路径> http://127.0.0.1:7896
node scripts/verify-polygon-alpha-stress.mjs <playwright路径> <Chrome路径> http://127.0.0.1:7896
pnpm exec vitest run tests/OverlayServiceLayerOrder.test.ts
pnpm build
pnpm exec vue-tsc --noEmit -p playground/ordering/polygon-integration/tsconfig.json
```

浏览器 PNG 是真实页面截图，点击使用真实鼠标输入；[结果](evidence/results.json)记录公共状态、候选、回调和实际加载源码哈希。环境为 Chrome 158/Cesium 1.134.1、640×480/DPR1、默认二维投影和椭球。共享边框截图直接展示 A 的边框穿过 B 的填充，反向创建仍成立；Icon/普通 Rectangle 混合同时检验填充及边框的跨层顺序。

公共单文件 85 项、相关 6 文件 112 项通过。最终完整 `pnpm test`：42 个根组件文件、326 项通过，13 个既有嵌入 playground 套件失败（12 个不是 Vitest 套件、1 个缺少其本地 Playwright）。全仓类型仍 993 条既有诊断，src 和本票夹具无诊断；库构建、范围类型和生成 dist 声明消费者通过。日志在本地 `.scratch/overlay-layer-order-ten-slots/evidence/08-*-final.txt`。全仓检查没有通过。

未验证：其他投影/DPR/浏览器、多服务浏览器、旧显式几何平面组合像素、任意高度/距离/分类/真实地形组合、外部闭包状态回滚、真实 hover/完整编辑手势、上下文恢复及容量。Primitive 和 auto 后端一致性属于 T12。本票不关闭父规格或其他票据。

最终 Polygon 浏览器于 2026-12-08 11:56:29（Asia/Shanghai）结束，pass=true、pageerror=0、清理后附着 canvas=0。Polyline、Marker、SVG、Label 完整浏览器回归均通过，结果分别在 [Polyline](evidence/regressions/polyline.json)、[Marker](evidence/regressions/marker.json)、[SVG](evidence/regressions/svg.json)、[Label](evidence/regressions/label.json)，对应截图保存在本地 tracker 的 08-*-regression 目录。

扩展验收中曾出现一次 alpha=0 画面穿透但候选仍含 Polygon 的非稳定失败。最小回放、捕获诊断、60 轮透明度循环/180 次真实点击及后续完整正常回放均未复现；未通过修改命中阈值掩盖。已保留独立公共像素/点击压力脚本以便继续复验。最终[压力结果](evidence/alpha-stress.json)于 2026-12-08 11:59:04（Asia/Shanghai）结束，60 轮/180 次真实点击的像素、公共候选和回调均通过，pageerror=0、清理后canvas=0。该单次异常没有已确认根因，仍作为未稳定复现风险记录，不将压力回放通过表述为已修复未知根因。

实现提交 `19b9f21`；独立双轴审查发现的选中成员替换回归由公共测试先红后绿，修复提交 `9d07f22`。完整审查记录见 [REVIEW.md](REVIEW.md)。
