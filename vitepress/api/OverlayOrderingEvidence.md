# 二维分层的公开属性与容量

## 公开属性

混合浏览器验收覆盖九类地理覆盖物的 45 组同类与异类配对，并逐类与 InfoWindow 组合。**条件支持**表示有对应实现，实际验证范围见该项证据。二维视觉保证以 `getOrdering()?.getStatus().guarantees` 为准，窗口可通过 `getWindowOrderingStatus()` 单独查询。

<!--@include: ../../playground/ordering/mixed-acceptance/PROPERTIES.md#overlay-properties-->

## 容量实测

采样使用 Windows build 26300、Ryzen 7 8745H、Chrome 158.0.8127.89、ANGLE Vulkan SwiftShader、Cesium 1.134.1、640×480、DPR 1，默认二维投影、椭球、无影像、静止相机，关闭 OIT。每档一次采样，就绪后取约 1.8 秒的帧间隔，p95 为连续 `requestAnimationFrame` 时间差的最近秩分位，GPU 执行时间未单独计时。

<!--@include: ../../playground/ordering/mixed-acceptance/README.md#capacity-samples-->

108 个对象 / 108 层是本次就绪的最大一档。144 层在测量等待窗结束后仍为 `preparing`，两项视觉保证均为 false。组件没有公开可配置的对象数上限或相应超时回退。

每档清空后回到 1 Viewer、1 个附着 Canvas 和 1 个活动 WebGL 上下文。注入辅助 WebGL 初始化失败时，状态为 `fallback / unsupported`，两项视觉保证均为 false，恢复后重建成功。108 层档的 12 Hz 内容更新在采样窗内完成 0 次成员捕获，停止后 597 ms 恢复。帧间隔测量同时包括等待准备的帧。

生产硬件、其他 DPR 与投影、真实地形的容量、浏览器硬性上下文限制、驱动主动丢失上下文和主 WebGL 最终回收时间均未执行。完整场景记录、属性矩阵维护源及容量原始结果见源码仓库的 `playground/ordering/mixed-acceptance/`。
