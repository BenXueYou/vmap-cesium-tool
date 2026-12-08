# T14 InfoWindow 窗口层验收

`OverlayService.addInfoWindow` 返回原 `InfoWindow`，`getEntity()` 返回原 Cesium Entity。显式传入合法的 `layerOrder` 即启用窗口排序。窗口有容器级 DOM 堆叠上下文。地理输出在各自的公共容器内保留原生画布、旧渲染平面及十槽位相对顺序，窗口由独立的 DOM 排名控制。应用界面使用其自身的 CSS 堆叠规则。

| 公开属性或入口 | 支持和验证范围 |
| --- | --- |
| `layerOrder`、`setOverlayOrder`、`update` | 支持公开整数范围，包括负值和 0。显式层在旧窗口上方，较大层靠前，同层后创建者初始在前。点击已接收事件的可见区域会提升同层顺序。旧窗口维持原有置顶行为。运行时显式赋层可接入排序，同层顺序沿用创建或最近一次置顶顺序。部分更新省略层级时保留现值。 |
| `pickPriority`、`setOverlayPickPriority`、`orderIndex` | 支持存储和查询排序元数据。浏览器命中与窗口视觉顺序由 DOM 堆叠和实际接收区域决定。检查了新建、点击及修改 `pickPriority` 时的相对显示。 |
| `content`、`setContent`、`onClick`、`closable`、`onClose` | 保留 HTML 字符串和 HTMLElement，DOM 内容先处理自身事件，再按既有冒泡行为触发窗口回调。关闭按钮隐藏窗口并调用 `onClose`。回调收到原 Entity。运行时更新内容保留窗口实体，回调和关闭按钮沿用创建配置。Chromium 实点覆盖内容按钮、主动停止冒泡的内容、关闭按钮和窗口外地理拾取。 |
| `position`、`setPosition`、`getPosition`、`coordSystem`、`pixelOffset`、`positionOffset`、`anchorHeight`、`anchorPixel`、`tailGap`、`hideWhenOutOfView`、`updateInterval` | 保留原坐标转换、投影定位、边界避让及相机更新流程。Chromium 验证经纬度移动、偏移、失败位置回滚。各朝向、出视野、节流参数的组合沿用原实现。 |
| `width`、`height`、`backgroundColor`、`color`、`font`、`style`、`className`、`showArrow`、`arrowSize` | 保留尺寸、背景、字体、样式及创建时的 CSS 类和箭头。层级由窗口容器控制。Chromium 验证了背景更新、CSS `zIndex` 和 `pointerEvents`、不可写 CSS 属性失败后的回滚。 |
| `show`、`setVisible`、`isVisible`、`hide`、`remove`、`destroy` | 覆盖显隐与重新显示、实例直接移除、重复移除和服务销毁。关闭只隐藏窗口。核对服务登记、源实体、DOM 和 Cesium 监听数，保存了对已分离 DOM 触发点击时回调计数为零的结果。 |
| `id`、`getId`、`getEntity`、`getMembers`、`interaction`、`selectable`、`clickHighlight`、`selectionHighlight`、`hoverHighlight`、`metadata`、`layerKey` | 沿用原实体、成员和 BaseOverlay 字段处理。公开 `pickOverlays` 继续查询地理拾取。窗口 DOM 回调保持原有独立路径。浏览器检查实例、实体身份、非法配置和重复 ID，以及纯窗口场景的地理排序登记为空。 |

`InfoWindow.getWindowOrderingStatus()` 同步报告 `legacy`、`active` 或 `removed`，以及当前 `layerOrder`、`pickPriority`、`orderIndex`。旧窗口的层级为 `undefined`。层级验证失败或展示更新抛错后保留上一次成功状态。显隐另外由实例查询，DOM 窗口状态与地理排序会话分别查询。

## 复现

```powershell
pnpm exec vite --config playground/ordering/circle-primitive-parity/vite.config.mjs --port 7898
node scripts/verify-info-window-layer.mjs <Playwright包路径> <Chromium可执行文件>
```

Chromium 156.0.8078.4，Cesium 1.134.1，二维椭球、640×480、DPR 1。56 项验收记录包含 35 个截图采样、16 次真实鼠标事件和 5 项状态或生命周期检查。矩形更新至 `900719925474098` 后同时采样窗口和露出的蓝色矩形。旧 strict-2d 会话使用第 1002 个平面实际绘制蓝色 Billboard，应用按钮使用自己的 CSS 层级。 [逐点 RGBA、点击事件和资源计数](evidence/results.json)

- [同层初始](evidence/same-layer-initial-false.png) · [左窗置顶](evidence/same-layer-a-raised.png) · [右窗置顶](evidence/same-layer-b-raised.png) · [高层仍在上面](evidence/higher-layer-stays-on-top.png)
- [地理覆盖物更新后仍可见](evidence/mixed-geography-still-visible-true.png) · [高索引旧平面位于窗口下](evidence/high-legacy-plane-below-window.png) · [应用按钮在窗口上](evidence/application-ui-above-window.png)
- [更新失败保留外观](evidence/failed-order-keeps-window.png) · [关闭后显示下层](evidence/close-reveals-window.png)

工程检查通过 `OverlayServiceLayerOrder.test.ts` 152 项、`OverlayServiceLifecycle.test.ts` 5 项、`OverlayOrdering.test.ts` 17 项、全量 39 个文件和 378 项，以及 `pnpm type-check`、`pnpm build`、生成的 dist 声明消费者编译和 Git 差异检查。共用地理容器的 Circle 浏览器回归通过 100 个场景。

未单独验收其他浏览器、触摸和键盘、滚轮及 hover、复杂 CSS 与自定义容器、三维投影及模式切换、真实地形、所有箭头朝向或大量窗口的性能。其他地理覆盖物共用同一地理输出上下文，浏览器混叠证据抽取了普通 Rectangle 和旧 Billboard。

[双轴审查](REVIEW.md)
