# T10 粗边框 Rectangle 分层

`OverlayService.addRectangle(options)` 返回原 `Rectangle`，显式传入合法 `layerOrder` 即接入。普通 Rectangle 的原生填充和轮廓分别在槽位 0、1。粗边框在槽位 0 捕获内部 Rectangle 填充，在槽位 1 捕获根实体的带孔 Polygon 边框。组件维护成员及根关系。分层由屏幕合成决定。非贴地粗边框仍沿用原几何的 `height + 0.1 m`，原贴地规则也继续生效。

## 公开属性与条件

| 属性或入口 | 支持范围与验证 |
| --- | --- |
| `id`、`getEntity`、`getMembers` | 复用原实例和根 Entity。样式切换更新成员，失败恢复已提交的成员实例。非法层级在创建前拒绝。 |
| `coordinates`、`setCoordinates`、`getCoordinates` | 保留 Cesium Rectangle 范围。更新粗边框时重算内框和外环。浏览器验证旧位置留空及新位置命中。普通 Graphics 的静态直接坐标更新可跨样式保留。开启粗边框时若只有动态坐标属性，需同时提供新范围，否则同步报错保留原图。跨日期变更线、极区及退化范围未逐项验收。 |
| `outline`、`outlineWidth`、`outlineColor` | 默认显示轮廓，宽度默认 1。启用分层时，宽度大于 1 且轮廓启用采用米制内缩环，保留原内缩上限。关闭轮廓恢复完整范围填充。改回细边框时使用 Cesium 原生线宽，受引擎及平台限制。浏览器验证粗细和开关切换、宽度及颜色更新。 |
| `material` | 原默认蓝色半透明，支持颜色、CSS 色值、Color/Grid/Stripe/Checkerboard MaterialProperty。浏览器验证颜色、alpha 0/0.5/1 和透传；图案材质参数组合未逐一验收。图片及自定义材质报告 `unsupported-material:rectangle.material`。通过 `update` 更新的基础材质随选择及样式切换保留。直接改 Graphics 材质后跨样式保留的已验证范围为未高亮对象。 |
| `clampToGround`、`groundHeightEpsilon`、`height`、`heightReference` | 默认贴地；贴地时使用非负 epsilon，高度由原规则解析。粗边框贴地时显式参考与原规则冲突会报告 `unsupported-property:rectangle.heightReference`。非贴地高度更新验证两个成员采用同一基准；直接设置的普通 Graphics 高度及参考可随粗细样式切换保留。真实地形不具备统一分层保证。 |
| `extrudedHeight` | 作用于 Rectangle 填充。粗边框保留原不拉伸的环。非贴地更新同时检查源高度与拉伸属性，并采样画面和命中。 |
| `renderMode` | 兼容 `auto`、`entity` 的原 Entity 实现。显式 `primitive` 报告限制，原生回退仍使用该类型原有实现。按需渲染模式中的运行时更新已验证回滚。 |
| Graphics `rotation` | 普通矩形保留公开 `getEntity().rectangle.rotation`，实测旋转后像素及点击范围。粗边框的公共选项没有旋转能力。非零或动态 `rotation` 切换粗边框会同步报错并保留已生效状态；给内填充单独设置旋转会报告限制。 |
| Graphics 的额外属性 | 普通 Rectangle 保留原生 `show`、`fill`、`stRotation`、`granularity`、`extrudedHeightReference`；`zIndex` 仍受公开逻辑层优先的约束。直接写入的高级 Graphics 属性以当前 Graphics 为作用范围，样式切换只延续可映射的坐标、材质、高度及拉伸数据。额外 Graphics、距离显示条件、分类、阴影会报告限制。 |
| `show`、`setVisible`、`isVisible`、`remove`/`destroy` | 实测整组显示和拾取、直接实例删除、服务删除、准备中删除、重复清理、Viewer 销毁。 |
| `layerOrder`、`pickPriority`、`orderIndex`、`interaction` | 统一使用 `setOverlayOrder` 更新分层和拾取顺序。验证零、负层、非法值、组优先级、同层优先级只改点击。 |
| `onClick`、`selectable`、`clickHighlight`、`selectionHighlight`、`hoverHighlight` | 延用根交互资格及唯一高亮与编辑内核。验证真实点击返回原根、穿透及不重复回调；验证选中后替换成员、失败、取消选择。真实 hover 和完整编辑手势未验收。 |
| `position`、`coordSystem`、`metadata`、`layerKey` | 沿用 Rectangle 对继承选项的既有语义。几何使用 Cesium `coordinates`，这些选项不驱动矩形几何或统一分层。 |
| `getStyle` | 保留原返回方式：普通矩形提供当前 RectangleGraphics 样式，粗边框返回空对象。 |

准备时可见 `preparing`；提交成功后为 `active`，并提供完整拾取标志。失败及能力回退为 `fallback`，详情包含 `prepare-failed`、`draw-failed` 或结构化属性理由。事务失败时保留最后一次生效的整组画面及候选，旧 `effective` 顺序仍可查询。回退状态的公开命中保证为 `native-limited`。外部 Entity 移除和非支持环境按原生限制处理。

## 浏览器验收

```powershell
pnpm exec vite --config playground/ordering/svg-integration/vite.config.mjs
node scripts/verify-rectangle-integration.mjs <playwright路径> <Chrome路径> http://127.0.0.1:7896
```

[机器结果](evidence/results.json) 逐场景保存源状态、像素坐标及 RGBA、公共拾取结果和真实鼠标选中的根。 [同层共享](evidence/shared-false.png)、[交换创建顺序](evidence/shared-true.png)、[矩形整体移到较高层](evidence/shared-true-other-1.png)、[混合 Icon 和普通 Rectangle](evidence/mixed-true-false-0.png)、[半透明叠加](evidence/alpha-0.5.png) 和 [失败保留成员](evidence/failed-members.png) 可直接对照。

最终运行于 2026-12-08 14:31:31（Asia/Shanghai），Cesium 1.134.1、Chromium 156.0.8078.4、640×480、DPR 1、默认二维投影和椭球。48 个场景通过，页面脚本异常 0，销毁后画布 0。其他浏览器、投影和 DPR、多服务混用、旧显式几何平面的混合像素、真实地形与任意高度组合、扩展 Graphics 全组合、完整编辑手势、上下文恢复和容量尚未逐一验证。T08 所记未稳定复现的 alpha 问题的根因仍待确认。

## 工程检查与审查

公共分层测试 124 项通过。相关公开流程与编辑回归共 9 个文件、145 项通过。完整测试套件中 42 个文件、365 项通过，13 个嵌入 playground 测试套件仍加载失败，失败列表与 T09 一致。全仓类型检查的 993 条诊断与 T09 逐条相同。库构建、范围类型检查和生成声明的消费者检查均通过。

最终浏览器回归覆盖 T03 Icon/普通 Rectangle、T04 Marker、T05 SVG、T06 Label、T07 Polyline、T08 Polygon 和 T09 Circle，七套均通过。

[前置类型浏览器回归](evidence/regressions/) · [双轴审查](REVIEW.md)
