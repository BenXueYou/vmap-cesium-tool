# T07 Polyline 统一分层

`OverlayService.addPolyline` 仅传合法 `layerOrder` 即接入统一十槽协调器，包括 0、负值和旧显式排序会话共存。返回原 `Polyline`，继续使用 `update`、`setPositions`、`setVisible`、`remove`、`getEntity` 及服务顺序入口。

整条原生线，包括 Dash、Arrow、Outline 或 Glow 材质效果，共用逻辑层的槽位 **0**。普通 Rectangle 边框在槽位 1。同槽位按 `orderIndex` 和稳定登记顺序绘制；`pickPriority` 只参与同层拾取。同层后绘制的线可能覆盖其他槽位 0 对象，而较小 `orderIndex` 的对象仍先响应。新对象继续保留原交互资格，不受 `interaction.priority` 组抢占。

复用已有单辅助 Viewer、固定时间取样、黑白帧恢复透明度与 Canvas 发布事务。副本克隆原 `PolylineGraphics`，不替换源 Entity、Graphics、Property、MaterialProperty 或集合，不通过高度制造顺序。已提交画面和 alpha 命中一起切换；新几何准备期间继续使用旧栅格。准备或发布失败恢复最近提交的源属性引用、常量值、材质内部 Property、show、实例配置和高亮缓存。外部闭包自身状态不能由组件回滚。

主场景遮罩支持 PolylineCollection、普通 Primitive 和 GroundPolylinePrimitive。写入使用公开 `show` 或实例 show 属性；遍历 Cesium 自有容器仍依赖 1.134.1 的集合结构，升级需重验。遮罩在帧后和清理时恢复，原编辑内核及编辑暂停机制继续复用。

## 公开属性与条件

| 属性/入口 | 支持、条件及验证 |
| --- | --- |
| `positions`、`setPositions`、`getPositions` | 保留原坐标转换、顶点和高度。已验构造 123 米、更新/移动 456 米、连续更新最终 789 米、动态 CallbackProperty 顶点与材质随时间共同更新，旧位置无旧线和旧候选。没有额外高度偏置。 |
| `width` | 保留默认 2；已验 20→4、更新失败恢复 20，以及原地 ConstantProperty 改值回滚。渲染宽度遵循 Cesium 原生线宽与抗锯齿。 |
| `material` | 支持 Color、PolylineArrow、PolylineDash、PolylineGlow、PolylineOutline 材质的原生副本。Dash/Outline/Glow 有真实像素与原生对照；Arrow 由同一原生路径处理，未单独做箭头像素验收。材质参数与透明度不改写。 |
| 图片和自定义 MaterialProperty | 当前缺少资源就绪和可回滚状态适配，初次创建明确回退，原因 `unsupported-material:polyline.material` 或 `unsupported-material:polyline.depthFailMaterial`。已生效线更新为此类材质时保留旧线、旧源和命中，并报告原因。未声称图片/自定义材质排序已支持。 |
| `color` | 沿用兼容字段：构造时 `material ?? color`，update 同时传两者时 material 优先；已验黄色、绿色、蓝色及材质替换。缺省仍为黄色。 |
| 透明度 | Color alpha 0/0.5/1 已验；0 穿透，0.5 像素与 source-over 数值核对，透明度和命中同步。材质效果边缘 alpha 保留。 |
| `clampToGround` | 默认 false 不变。贴地与非贴地均覆盖双向层序、反向创建、点击及清理；限定二维椭球环境。 |
| `groundHeightEpsilon` | 保留历史语义：构造仅创建原始 positions；update 传 positions 或 setPositions 时，clampToGround 为 true 且 epsilon>0 才把源顶点高度设为 epsilon。只改 epsilon 或 clamp 不重新计算旧顶点。已验 update 与 setPositions 的 7 米源高度；这是既有选项，不参与分层实现。 |
| `coordSystem` | 保留 BaseOverlay 原坐标转换来源与默认 WGS84。本轮浏览器使用 WGS84，其他坐标系未单独重验。 |
| `show`、`setVisible` | 已验隐藏与恢复、像素和候选同步。直接移除源 Entity 报告 `source-removed`；直接实例删除及重复清理无残留。 |
| `id`、`metadata`、`layerKey` | 保留 BaseOverlay 语义和 ID/对象使用方式；查找、删除已验，元数据及业务层键未单独浏览器验收。 |
| `selectable`、`onClick`、`clickHighlight` | 公共测试覆盖原资格组合；真实鼠标验证根归一化、回调、新旧共存、展示对象穿透。layerOrder 不自动赋予资格。 |
| `selectionHighlight`、`hoverHighlight` | 沿用唯一 OverlayService 高亮和编辑内核。选择高亮与失败回滚已验；真实 hover 手势未单独验收。 |
| `layerOrder`、`pickPriority`、`orderIndex`、`interaction` | 0/负层、非法输入无登记、跨层/同层/反向创建、成功/失败改层、显示和拾取独立、组优先级不抢占均有公共测试或真实浏览器证据。 |
| 直接 Graphics 属性 | 克隆并跟踪 `show/positions/width/granularity/material/depthFailMaterial/arcType/clampToGround/shadows/distanceDisplayCondition/classificationType/zIndex`。距离、弧线细分和动态 Property 使用同一固定逻辑时间取样；未逐组合做浏览器验收。阴影、深度失败材质和分类遵循二维椭球原生条件，不承诺 3D Tiles/真实地形效果。 |
| 额外 Graphics/成员 | 报告 `extra-graphics` 或 `extra-members`，不静默隐藏。 |

`getOrdering().getStatus()` 区分 preparing、active 和 fallback，给出 configured/effective、结构化原因、跨层/共享槽位保证及命中完整性。准备/发布失败分别报告 `prepare-failed`/`draw-failed`，保留旧生效顺序。新对象已提交 alpha 栅格的命中完整性为 complete；公共 `pickOverlays` 还汇总旧原生候选，整体保守返回 native-limited。已验 native/strict-2d、暂停/重复恢复、二维/三维切换和相机变化时 Polyline 对象不继续声称旧快照有效，恢复后像素与点击重合。聚类和非椭球地形沿用现有明确回退。

## 复现与证据

```powershell
pnpm exec vite --config playground/ordering/svg-integration/vite.config.mjs
node scripts/verify-polyline-integration.mjs <playwright路径> <Chrome路径> http://127.0.0.1:7896
pnpm exec vitest run tests/OverlayServiceLayerOrder.test.ts
pnpm build
pnpm exec vue-tsc --noEmit -p playground/ordering/polyline-integration/tsconfig.json
```

PNG 是实际页面截图，点击使用 Playwright 的真实鼠标输入。结果记录状态、候选根、回调、源码哈希及清理画布数。[机器结果](evidence/results.json)。环境为 Chrome 158、Cesium 1.134.1、640×480/DPR1、默认二维投影与椭球。原生材质对照在主场景和捕获场景都关闭 OIT 的相同条件下进行，逐行对比材质颜色和边缘像素。准备期间实例删除及迟到捕获结果隔离也已验证。

尚未验收：其他投影和 DPR、跨浏览器、多服务浏览器、旧显式几何平面组合像素、外部 CallbackProperty 闭包状态回滚、任意高度/分类/距离/深度组合、上下文恢复、容量及跨类型完整编辑手势。本票保留唯一编辑内核；跨类型完整编辑验收仍属后续票据。

## 工程检查与审查

- 公共单文件 67 项通过；Polyline 编辑、Mark 编辑、兼容适配、高亮和成员生命周期相关 6 文件/88 项通过。未增加第二套编辑实现。
- 最终完整 `pnpm test`：根组件 42 文件/308 项通过，13 个既有嵌入 playground 套件仍加载失败（12 个不是 Vitest 套件、1 个缺少其本地 Playwright 依赖），全仓测试没有通过。
- 全仓 `vue-tsc` 仍为 993 条既有诊断，本票目录和 src 无诊断；范围类型检查、库构建及生成 dist 声明消费者检查通过。原始日志在本地 `.scratch/overlay-layer-order-ten-slots/evidence/07-*.txt`。
- 最终 Polyline 浏览器运行于 2026-12-08 11:03:26（Asia/Shanghai）结束，pass=true、pageerror=0、清理后附着 canvas=0。Marker、SVG、Label 的完整浏览器回归均通过，机器结果分别为 [Marker](evidence/regressions/marker.json)、[SVG](evidence/regressions/svg.json)、[Label](evidence/regressions/label.json)，对应截图保存在本地 tracker evidence 的 `07-*-regression-final` 目录。
- [双轴审查](REVIEW.md)：Standards 无硬性违反（一个非阻断维护建议），Spec 发现的 P2 对象回退状态问题已修复并复验，两轴未解决阻断项均为 0。
