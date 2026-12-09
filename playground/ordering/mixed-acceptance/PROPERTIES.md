# 公开属性验收矩阵

状态列使用 **通过**、**条件支持**、**明确限制**、**失败**、**未执行**。条件支持表示代码有对应路径，实测仅覆盖列出的输入。以下依据 T17 浏览器结果、T17 对既有脚本的复跑以及明确点名的单测。其他历史记录用于解释契约和定位限制。

<!-- #region overlay-properties -->
| 类型 | 公开属性与操作 | 结论与证据 |
| --- | --- | --- |
| 全部 | `id`、`getId`、`getEntity`、`getOverlay`、`layerOrder`、`setOverlayOrder` | **通过**。九类地理图形加窗口均返回原类实例和根，九类覆盖 −1、0、换层、显隐和删除。安全整数边界、非整数、非有限数和十倍展开溢出由 `OverlayServiceLayerOrder.test.ts` 核验。窗口保持独立排序状态。 |
| 全部 | `pickPriority`、`orderIndex`、`interaction.group`、`interaction.priority`、`interaction.enabled` | **通过**。配对覆盖跨层优先、同层优先、显式索引，以及组优先级不能抢占新候选。T15 复跑覆盖旧排序会话及监听器继续工作。单测覆盖缺省登记顺序和 `interaction.enabled`。窗口按 DOM 命中。 |
| 全部 | `show`、`setVisible`、`isVisible`、`remove`、`destroy` | **通过**。配对显隐及服务与实例删除，分类型外部根移除，混合共享 Viewer 多轮销毁和重建。非复合类型在外部删根后可能仍由服务登记，状态为 `source-removed`，服务删除或销毁可完成注销。 |
| 全部 | `selectable`、`onClick`、`clickHighlight`、`selectionHighlight`、`hoverHighlight` | **条件支持**。已分层及旧 Marker 的资格对照覆盖缺省、显式 true/false 和回调组合。各类候选与真实根回调一致。分层 Ring 内线禁用高亮由配对复验。已复跑选择与高亮单测，真实 hover 属性组合未执行。 |
| 全部 | `metadata`、`layerKey`、`coordSystem` | **条件支持**。沿用原配置语义。WGS84 浏览器通过，其他坐标系和业务元数据读写未逐项浏览器验收。Polygon、Circle 的旧 Primitive 批次路径由对应脚本复跑。 |
| Marker | `position`、`pixelSize`、`color`、`outlineColor`、`outlineWidth` | **条件支持**。点字形槽位 0。T17 采样纯色 100px 点和位置更新前后。描边宽度及配色组合未逐项复跑。 |
| Marker | `heightReference`、`scaleByDistance`、`disableDepthTestDistance` | **条件支持**。原生 PointGraphics 一起捕获，按当前相机取样，距离、高度、遮挡组合未执行。 |
| Icon | `image`、`setImage`、`position`、`width`、`height` | **条件支持**。槽位 0。实测 Canvas、可加载 URL、图片解码及捕获失败、透明孔洞、半透明、运行时替换。CORS、图片解码和同一事务提交是前提。尺寸上限每边 8192、总面积 16777216 像素，来自实现检查，边界图片未实测。 |
| SVG | `svg`、`setSvg`、`position`、`width`、`height` | **条件支持**。槽位 0。T17 采样 96×96 内联 SVG；受影响单测覆盖替换。外链、字体嵌套、滤镜组合未执行，资源仍受浏览器解码和 Canvas 可读性约束。 |
| Icon、SVG | `scale`、`rotation`、`pixelOffset`、`eyeOffset`、`horizontalOrigin`、`verticalOrigin`、`heightReference`、`disableDepthTestDistance`、`color` | **条件支持**。保留 Billboard 公开变换，配对用居中原点。其余变换和偏移组合未逐项复跑。通过公开 Entity 添加 `imageSubRegion`、`alignedAxis`、`distanceDisplayCondition`、`scaleByDistance`、`translucencyByDistance`、`pixelOffsetScaleByDistance`、`sizeInMeters`、`splitDirection` 会报告 **明确限制**。 |
| Label | `text`、`setText`、`font`、`fillColor`、`outlineColor`、`outlineWidth`、`style`、`showBackground`、`backgroundColor`、`backgroundPadding`、`scale` | **条件支持**。槽位 0。实测 24px sans-serif、纯色背景、空文本 `empty-label`，以及容量中的连续文本变化。异步字体须提前注册且能加载。stretch 和 variant caps 有结构化限制。复杂字形、描边布局、字体晚注册未逐项复跑。 |
| Label | `position`、`pixelOffset`、`eyeOffset`、`horizontalOrigin`、`verticalOrigin`、`heightReference`、`disableDepthTestDistance` | **条件支持**。实测默认投影经纬度和居中；其他原点、深度及距离属性交叉组合未执行。 |
| Polyline | `positions`、`width`、`material`、`color`、`clampToGround`、`groundHeightEpsilon` | **条件支持**。槽位 0。T17 复跑纯色非贴地线，T16 路径验证顶点手势、更新和恢复。颜色、Arrow、Dash、Glow、Outline 路径可用，图案、贴地及高程组合未逐项复跑。图片和自定义材质 **明确限制**。 |
| Polygon | `positions`、`material`、`outline`、`outlineColor`、`outlineWidth`、`clampToGround`、`groundHeightEpsilon`、`heightReference`、`extrudedHeight`、`renderMode` | **条件支持**。填充 0、边框 1。T12 脚本复跑纯色与透明度、粗边框、动态成员、位置、贴地、偏移和实际后端。颜色贴地符合条件时 Primitive，图案或高度等情况使用 Entity 并报告原因。Grid、Stripe 的全部组合及拉伸像素未执行。图片和自定义填充 **明确限制**。 |
| Rectangle | `coordinates`、`material`、`outline`、`outlineColor`、`outlineWidth`、`clampToGround`、`groundHeightEpsilon`、`height`、`heightReference`、`extrudedHeight`、`renderMode` | **条件支持**。填充 0、边框 1。T17 覆盖粗边框与普通形态切换、换层、移动、外部删根。材质、拉伸与高度的全部组合未执行。显式 `primitive`、不兼容旋转、已有距离条件/分类/阴影、自定义材质报告 **明确限制**。 |
| Circle | `position`、`radius`、`material`、`outline`、`outlineColor`、`outlineWidth`、`clampToGround`、`groundHeightEpsilon`、`heightReference`、`extrudedHeight`、`renderMode` | **条件支持**。填充 0、边框 1。T13 脚本复跑模式、透明度、尺寸、位置、材质、高度和成员变更。贴地纯色且满足条件时用 Primitive。拉伸、薄边框、高度或图案等可转入 Entity 并报告原因。拉伸像素组合未执行。图片和自定义材质 **明确限制**。 |
| Circle | `segments` | **明确限制**。仅旧批次参数。分层路径通过 `unsupported-property:circle.segments` 表达，失败回滚由 Circle 脚本复跑。 |
| Ring | `position`、`radius`、`segments`、`color`、`showInnerLine`、`lineColor`、`lineStyle`、`lineMaterialMode`、`stripeRepeat`、`dashLength`、`dashPattern`、`gapColor`、`width`、`glowPower`、`clampToGround`、`groundHeightEpsilon` | **条件支持**。主线 1、内线 2。Ring 脚本复跑 Glow、实线、Stripe/Dash、alpha、数量及贴地更新。T17 配对采样不透明内线，发光主线只按 Ring 复跑中的组合验证。所有类型的 Glow 部分像素交叉未逐项执行。 |
| Ring | `lineWidth`、`glowWidth`、`speed` | **明确限制**。历史保留字段，当前渲染使用 `width` 和 `glowPower`。 |
| InfoWindow | `content`、`setContent`、`onClick`、`closable`、`onClose`、`width`、`height`、`backgroundColor`、`color`、`font`、`className`、`style`、`showArrow`、`arrowSize` | **条件支持**。独立 DOM 层。T17 实点九类地理图形重叠区，T14 重跑内容、事件隔离、样式、关闭、同层置顶及新旧窗口。复杂 CSS、键盘、触摸及所有箭头尺寸未执行。 |
| InfoWindow | `position`、`pixelOffset`、`positionOffset`、`hideWhenOutOfView`、`anchorHeight`、`anchorPixel`、`tailGap`、`updateInterval` | **条件支持**。验证移位和偏移、窗口与地理拾取边界、二维返回后重现。三维中位置依当前相机投影，全部朝向、避让、节流组合未执行。 |
<!-- #endregion overlay-properties -->

全局条件为二维、支持的椭球地形、可获取辅助 Canvas/WebGL 及可用资源。三维、变形、编辑暂停期间读取公开能力状态。新分层快照报告自己的命中保证，`OverlayService.pickOverlays().completeness` 的综合结果仍采用 `native-limited`，也包含原生候选可能受限的情形。浏览器和单测证据入口见 [验收说明](README.md)。
