# 二维分层圆形偏色诊断

2026-12-03 后续修复及更细的渲染定位见 [二维严格分层透明合成修复](./ordering-alpha-fix.md)。本页保留早期实验记录；其中运行时设置 `_useOIT=false` 未关闭已创建的 View OIT，不应作为排除 OIT 的证据。

日期：2026-12-03。仅诊断，未修改组件或线上部署。

## 结论

线上同一组 Entity 圆形在 `native` 与 `strict-2d` 间切换，可以稳定复现橙色边框变浅黄色、填充变浅的现象。

已将偏色定位到分层辅助 Viewer 的透明地球渲染输出及浏览器画布合成链路。辅助 Viewer 使用带 alpha 的 WebGL 画布，并启用 `globe.translucency`，前后表面透明度均为 0。不透明橙色边框在该画布的最终帧缓冲中却输出了 alpha=0；默认 `premultipliedAlpha=true` 下，这种 RGB 非零、alpha 为零的像素会向底图叠加颜色，表现为变亮、变黄。

这不是圆形坐标或颜色参数被分层镜像修改：源与镜像的 hierarchy Property、material Property 均为同一引用。具体 Cesium 内部哪个绘制命令导致最终 alpha 错误，尚未继续定位到 shader/混合状态的单一语句，不将其认定为已证实的引擎缺陷。

## 捕捉环境及参数

- 地址：`http://192.168.1.123` 的大屏页面，防区 `wang`。
- Cesium：1.134.1；场景：SCENE2D；分层状态：`strict-2d / active / issues=[]`。
- 一个主 Viewer、三个几何辅助 Viewer、两个图标平面。
- 防区圆形所在几何平面：`layerOrder=-10`。
- 线上调用明确传入 `renderMode: "entity"`、`outlineWidth: 2`。
- 三个圆形外半径分别为 71.91、59.83、50.74 米；内半径分别为 69.91、57.83、48.74 米。
- 圆环是 PolygonHierarchy 带洞多边形，内外各 32 个顶点；内部填充是 EllipseGraphics。
- 圆环 alpha=1，内部填充 alpha=0.6，heightReference=CLAMP_TO_GROUND。
- 橙色边框材质为 `(1,0.6,0,1)`，即 `#FF9900`；对应填充为 `(1,0.4,0,0.6)`。
- 主 Viewer 的 FXAA 开启，辅助 Viewer 的 FXAA 关闭。双方 HDR=false、gamma=2.2。
- 辅助 WebGL context：alpha=true、premultipliedAlpha=true。

完整参数及属性引用一致性见：
`../../.scratch/ordering-circle-render-diagnosis/captured-parameters.json`。

## 实际对照

以橙色圆心附近的同一相机位置进行测试；只改变表内所列状态。像素点 `(1392,440)` 位于不与其他圆形重叠的橙色边框上，`(1300,440)` 位于单层橙色填充内部。

| 状态 | 屏幕边框 RGBA | 屏幕填充 RGBA |
| --- | --- | --- |
| native | 255,153,0,255 | 204,115,50,255 |
| strict-2d | 255,255,130,255 | 189,140,94,255 |
| strict-2d，仅辅助场景开启 FXAA | 255,255,130,255 | 189,140,94,255 |
| strict-2d，仅关闭辅助 globe.translucency | 255,153,0,255 | 153,61,0,255 |
| strict-2d，仅辅助场景关闭 OIT（临时诊断私有开关） | 255,255,130,255 | 189,140,94,255 |
| strict-2d，仅辅助场景关闭地面大气和雾 | 255,255,130,255 | 189,140,94,255 |
| 恢复 strict-2d 原设置 | 255,255,130,255 | 189,140,94,255 |

该对照连续运行两轮，原生/分层边框偏色结果一致。仅修改 FXAA、OIT、大气及雾均不能消除偏色。

在辅助场景 postRender 中直接执行 WebGL `readPixels`，得到：

| 辅助地球透明设置 | 边框帧缓冲 RGBA | 填充帧缓冲 RGBA |
| --- | --- | --- |
| enabled=true，front/back alpha=0 | 255,153,0,0 | 92,37,0,61 |
| enabled=false | 255,153,0,255 | 153,61,0,255 |

边框材质 alpha=1，但第一种设置下最终画布像素 alpha=0。填充的最终 alpha 约为 0.239，与业务材质的 0.6 也不一致。偏差在浏览器合成之前已经存在。

在当前透明画布配置下，浏览器按预乘 alpha 合成：
`输出 RGB = 上层 RGB + 下层 RGB × (1 - 上层 alpha)`。
当边框 alpha=0 时，下层颜色完整保留，并加上边框 RGB，解释了橙色变成浅黄色的现象。

底图存在网络加载失败，因此填充屏幕样本的背景来自本次固定视角的实际底图输出，不能将表内填充屏幕值作为所有地图背景的固定期望；边框材质、辅助帧缓冲和同相机切换结果不依赖业务请求参数发生变化。

## 代码位置

- `src/core/services/overlay/ordering/OverlayOrdering.ts:328`：辅助 Viewer 开启 WebGL alpha。
- `src/core/services/overlay/ordering/OverlayOrdering.ts:334`：透明背景、透明地球底色，以及透明地球前后 alpha=0。
- `src/core/services/overlay/ordering/OverlayOrdering.ts:435` 附近：clone 复用源 Property/MaterialProperty，属性引用一致性已在运行时验证。
- `src/core/entities/Circle.ts:363`：Entity 粗边框圆的分段数为 `Math.max(32, Math.floor(outerRadius / 10))`。

## 截图中的折线感

三个半径均小于 320 米，按当前 Entity 实现都使用 32 段多边形。近距离放大时可见轮廓转折，且该转折在 native 与 strict-2d 两种模式下均存在。

因此圆环细分不足属于独立问题，不能把提高分段数当作偏色问题的修复。边框宽度 2 在粗边框实现中参与内外半径之差，实际是米制圆环厚度，放大后像素宽度随相机变化。

## 修复边界

应修正辅助渲染面的 RGB/alpha 输出及合成约定，保证不透明边框输出 alpha=1，半透明填充输出符合材质与覆盖关系的 alpha。

不能直接把关闭 `globe.translucency.enabled` 当作完整修复：本次实验中边框颜色恢复，但填充输出 alpha=1，原本应透出的底图被遮挡，填充效果仍不等价。

本次没有验证所有层之间的遮挡、其他材质、三维切换、地形、3D Tiles 或完整业务交互，不对这些流程给出修复通过结论。

## 证据与恢复

证据目录：`../../.scratch/ordering-circle-render-diagnosis/`。

- `captured-parameters.json`：运行时参数、镜像引用、屏幕像素及帧缓冲像素。
- `online-code-excerpts.json`：线上圆形创建方式和分层实现片段。
- `probe-render.js`：已捕捉 manager 的诊断浏览器会话中执行的逐项对照脚本；依赖当前会话的 `window.__layerDiag`，不是独立回归测试。
- `probe-0-native.png`、`probe-1-strict-2d.png`：同视角原生与分层对照。

诊断只临时改变当前浏览器会话的模式、相机和辅助渲染设置；没有保存业务配置，没有调用业务写入接口，也没有修改线上部署。

结束时已恢复捕捉前的相机、strict-2d 模式和辅助场景设置，移除 Scene.render / DataSourceDisplay.update 临时捕捉钩子及诊断全局变量；恢复后状态为 `strict-2d / active / issues=[]`。
