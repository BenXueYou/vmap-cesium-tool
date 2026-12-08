# T06 Label 统一分层

`OverlayService.addLabel` 接受显式 `layerOrder`，包括零和负层，返回原有 `Label` 对象。新 Label 的字形、描边和背景作为一个成员进入每个逻辑层的槽位 0。普通 Rectangle 边框仍用槽位 1。同槽位按 `orderIndex` 和稳定登记顺序绘制。`pickPriority` 只用于拾取，既有交互资格、白名单及回调保持原语义。

分层副本使用 Cesium 原生 `LabelGraphics`、字形布局和距离计算。主场景仅在对应合成快照可用时遮罩原生 Label。合成像素和 alpha 命中一起提交，等待或失败时沿用上次成功提交的快照。失败还恢复可回滚的源属性、位置参考系和实例配置。回滚期间发生选择切换时，按当前选择状态重采样已恢复的样式。

## 属性范围

| 属性 | 支持与验证 |
| --- | --- |
| `text`、`setText`、`getText` | 支持原生布局及多行，验证 `O` 字腔、多行文本、空字符串、软连字符和有背景的空格。仅空白或被 Cesium 过滤的文本且无可绘背景时报告 `empty-label`，没有有效栅格和命中。 |
| `font` | 沿用 Cesium 的字体大小、族、字重、姿态和行高。已验证 Arial、斜体等宽字体、CSS 变量及延迟加载的已声明 FontFace。计算字体使用与 Cesium 同一 body 上下文。Cesium 使用逐字形的 SDF 图集，字体变体和拉伸超出其渲染能力，公开状态给出对应字体原因。已注册字体加载失败或超时报告原因，并保留旧版本。 |
| 字体资源条件 | 自定义字体须在 Label 使用该字体族前注册。浏览器对未声明的字体族使用平台回退。Cesium 图集按字形、字体族、样式、字重及纵向原点缓存，同名字体晚注册或替换、同一 CSS 字体字符串在页面上下文中改变后重新解析未纳入支持范围。原生逐字形布局及控制字符过滤沿用 Cesium。 |
| `fillColor`、`outlineColor`、`outlineWidth`、`style` | 原生属性参与合成。已验黄色填充、绿色描边、仅填充、轮廓宽度变化及点击高亮后的回滚。 |
| `showBackground`、`backgroundColor`、`backgroundPadding` | 已验蓝色背景、有背景空格和直接 Graphics 改内边距。构造选项包含内边距，原实例 `update` 对 `backgroundPadding` 的历史行为保持。 |
| `scale`、`horizontalOrigin`、`verticalOrigin`、`pixelOffset` | 已验缩放、水平左对齐、纵向居中、静态与动态像素偏移。保留原默认原点。其他原点组合由原生副本处理。 |
| `eyeOffset`、`heightReference`、`disableDepthTestDistance` | 沿用原生求值与默认值，条件为二维椭球环境。高度 123→456 米已验，任意视线偏移、贴地及深度条件组合待验证。 |
| 直接 Graphics 距离属性 | `scaleByDistance` 和 `distanceDisplayCondition` 已验画面和命中随距离条件改变。`translucencyByDistance` 和 `pixelOffsetScaleByDistance` 同样由原生副本求值，未单独做像素对比。 |
| `position`、`coordSystem`、`show` | 保留原坐标转换及高度。已验原位置、移动、实例显隐和公开排序会话 Graphics 显隐。其他坐标系及父实体可见性组合待验证。 |
| `id`、`metadata`、`layerKey` | 保留 BaseOverlay 语义，验证实例返回、按 ID 查找及删除。元数据和业务层标识未单独进行浏览器验证。 |
| `selectable`、`onClick`、`clickHighlight`、`selectionHighlight`、`hoverHighlight`、`interaction` | 已验回调根、实际选择、重复点击切换、渲染与交互资格独立，以及高亮失败回滚。原资格组合由公共单测验证。真实 hover 手势待验证。 |
| `layerOrder`、`orderIndex`、`pickPriority` | 已验跨层、零层、负层、非法输入无登记、同槽位反向创建、动态改层、负层新旧共存和拾取优先级。 |
| 其他 Graphics 或成员 | 公共根被附加 Graphics、包含额外成员或移出 EntityCollection 时报告结构化原因。 |

排序会话通过 `getStatus()` 报告准备、生效、回退和分层快照命中保证。公共 `pickOverlays` 同时汇总原生旧候选，整体完整性为 `native-limited`。`CallbackProperty` 在固定逻辑时间取样，外部闭包的副作用不受事务控制。

## 浏览器与工程验证

```powershell
pnpm exec vite --config playground/ordering/svg-integration/vite.config.mjs
node scripts/verify-label-integration.mjs <playwright路径> <Chrome路径> http://127.0.0.1:7896 <TTF字体路径>
pnpm exec vitest run tests/OverlayServiceLayerOrder.test.ts
pnpm build
pnpm exec vue-tsc --noEmit -p playground/ordering/label-integration/tsconfig.json
```

实际页面 PNG 和真实鼠标点击结果记录在下方，同步记录浏览器、源码哈希及状态。验证环境为 Chrome 158、Cesium 1.134.1、640×480、DPR 1、二维默认投影和椭球地形。源实例遍历依赖锁定版本的 EntityCluster 结构，写入使用公开 `Label.show`。 [浏览器结果](evidence/results.json)

未单独验收跨浏览器、DPR、不同投影、多服务场景、旧显式平面混合像素、上下文恢复、生产容量和实际编辑手势。三维、聚类和自定义地形沿用十槽协调器的回退限制。
