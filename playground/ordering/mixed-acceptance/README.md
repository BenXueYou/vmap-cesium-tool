# 覆盖物混合层序验收与容量测量

T17 使用 `OverlayService` 和公开排序会话。浏览器先分别绘制两个对象，从实际截图选取重叠颜色样点，再比较正反逻辑层序和共享槽位。每次读取候选后使用 Playwright 真鼠标单击，比较服务事件及根回调。Cesium 相机、窗口 DOM 矩形和浏览器资源计数用于提供环境输入及观察清理。

## 复现

```powershell
npx vite --config playground/ordering/circle-primitive-parity/vite.config.mjs --port 7901 --strictPort
node scripts/verify-mixed-acceptance.mjs <Playwright包路径> <Chrome路径> http://127.0.0.1:7901 mixed
node scripts/verify-mixed-acceptance.mjs <Playwright包路径> <Chrome路径> http://127.0.0.1:7901 capacity
```

运行器的第四个参数为场景组，可在 `mixed` 后用第五个参数匹配部分配对名称。原始记录位于 [配对与事件](evidence/mixed.json)、[容量](evidence/capacity.json) 和 [本次复跑](evidence/rechecks/)。同类配对及 Label/Polygon 保存跨层与共享槽位 PNG。此前失败的基线与最终结果见 [基线失败记录](evidence/baseline-failures.json)。

## 复跑结果

混合验收 79 个场景、959 条观测，容量 23 条记录。均无失败断言或页面异常。以下专项复跑使用同一分支，括号为记录或场景数。

- [T15 共享 Viewer（46）](evidence/rechecks/shared-viewer.json) · [T16 编辑与场景切换（91）](evidence/rechecks/editing-scene-modes.json) · [T14 InfoWindow（56）](evidence/rechecks/info-window-layer.json)
- [T12 Polygon（89）](evidence/rechecks/polygon-primitive-parity.json) · [T13 Circle（100）](evidence/rechecks/circle-primitive-parity.json) · [T11 Ring（42）](evidence/rechecks/ring-integration.json)

全量 Vitest 39 个文件、397 项通过。类型检查、库构建、dist 声明消费者和 Git 差异检查通过。

## G01–G15 结论

| 缺口 | 本次结论 | 证据和边界 |
| --- | --- | --- |
| G01 创建入口 | 通过 | 九类地理图形及窗口均显式赋层自动接入。比较原返回类、实例、服务登记和根。 |
| G02 槽位模型 | 通过，视觉范围见右栏 | 二维填充、边框及 Ring 内线按槽位采样。纯解析测试覆盖第十槽位封顶及安全整数边界。公开图形无法构造十一级，封顶的浏览器像素未执行。 |
| G03 跨类型顺序 | 通过，限采样配置 | 全部 36 组异类及 9 组同类，在负层、零层、双向跨层和同层比较。反向创建追加到同类及复合形状配对。Ring 发光主线采用 Ring 独立复跑的采样范围。 |
| G04 Marker | 通过，扩展属性有条件 | 点尺寸、纯色、显隐、位置与根点击。距离缩放、深度及高度组合未执行。 |
| G05 后端一致 | 通过 | 后端复跑见本次复跑目录。Polygon 和 Circle 的 Entity、Primitive、auto 在原场景验证选型、颜色、候选、回退及恢复。 |
| G06 复合成员 | 通过 | Polygon、Circle、Rectangle、Ring 的根去重和成员变化。粗边框矩形和圆外部删根后无原填充残留。成员新增回调中移除根有专项回归。 |
| G07 字段及旧模式 | 通过 | 配对检查三元顺序、组优先级及同层稳定性。T15 复跑旧 strict-2d 会话共存，保留旧监听。旧组独占由公共排序单测验证。 |
| G08 拾取和默认点击 | 采样通过 | 比较候选、多个服务事件和实际回调。综合 `completeness` 仍为 `native-limited`，独立十槽位保证实测为 `complete`。真实 hover 与所有高亮组合未执行。 |
| G09 新旧共存 | 通过 | 负层半透明 Icon 位于旧矩形上方，透明孔洞穿透到旧根。近邻分层与旧会话复跑 T15。九类所有新旧笛卡尔积未执行。 |
| G10 窗口 | 通过 | 九类地理图形逐一在窗口命中区下方存在有效候选，实际点击只触发窗口。T14 复验同层置顶、新旧窗口及事件边界。外部删根后地理点击恢复。 |
| G11 属性 | 已完成矩阵 | [公开属性、条件与限制](PROPERTIES.md)。 |
| G12 动态及失败 | 通过，限已跑项 | 位置、图片、文字、矩形几何和环线成员变化。Polygon、Circle、Ring、共享 Viewer 的失败回滚复跑。 |
| G13 生效状态 | 通过 | 初始准备、空文字、外部源移除、3D、暂停、恢复和 WebGL 初始化失败均核对结构化状态。 |
| G14 生命周期 | 通过，限已跑项 | 两个服务共享 Viewer，覆盖九类地理图形和窗口的移除与重建。T16 实际手势、绘制、兼容入口及编辑暂停复跑。无编辑入口的类型使用公共暂停令牌并覆盖维度切换。 |
| G15 容量与回退 | 已测量 | 见下方容量统计。144 个对象的就绪等待结果与拒绝辅助 WebGL 后的回退分别记录。 |

## 容量口径

Chrome 158.0.8127.89、ANGLE Vulkan SwiftShader、Cesium 1.134.1、Windows build 26300、Ryzen 7 8745H（16 逻辑线程，约 30.9 GB 内存），无头浏览器 640×480、DPR 1。二维默认投影、椭球、无影像、静止相机、关闭 OIT。每档进入活动后采样 1.8 秒，保留每一帧原始数值。帧耗时按连续 `requestAnimationFrame` 时间差，p50/p95 使用最近秩。主场景 CPU 渲染耗时使用 Cesium preRender 到 postRender，包含同步驱动调用，GPU 执行时间没有单独计时。初次就绪计时包含逐对象 Playwright 调用和捕获，添加结束后最多等待 40 秒。本次每档一次采样。

只更新顺序和优先级的目标频率为 0、2、12 Hz。含内容的场景在同一批更新中还更换 96×96 图片、文字及多边形顶点，记录实际调用次数、捕获次数和停止后恢复耗时。内容变化可能在准备中合并或取消，采样频率不代表有效提交频率。

资源以公开能力状态的辅助 Viewer 数、DOM 附着 Canvas 和浏览器 `getContext` 观察为准。Canvas 累计数包括脱离 DOM 的中间捕获表面，它衡量分配而非内存占用。WebGL 使用弱引用与 `isContextLost()` 计数。清空后复测附着 Canvas、活动上下文及监听器。主 Viewer 销毁后，Chrome 一度仍报告主 WebGL 上下文未丢失但已脱离 DOM。辅助上下文随清空释放。主上下文最终回收时间及 Canvas 内存字节数未执行。

<!-- #region capacity-samples -->
| 对象 / 逻辑层 / 类型 | 初次就绪 | Viewer / 附着 Canvas / 活动 WebGL | 静态帧间隔 p95 | 12 Hz 顺序 p95 | 2 / 12 Hz 内容 p95 |
| --- | ---: | --- | ---: | ---: | ---: |
| 1 / 1 / 1 | 0.58 s | 2 / 3 / 2 | 33.3 ms | 16.8 ms | 未采样 |
| 18 / 1 / 1 | 3.14 s | 2 / 3 / 2 | 16.8 ms | 16.8 ms | 未采样 |
| 18 / 18 / 1 | 2.80 s | 2 / 3 / 2 | 16.7 ms | 16.8 ms | 未采样 |
| 18 / 1 / 3 | 3.80 s | 2 / 3 / 2 | 16.8 ms | 16.8 ms | 100.1 ms / 33.5 ms |
| 18 / 18 / 9 | 5.09 s | 2 / 3 / 2 | 16.8 ms | 33.4 ms | 66.8 ms / 33.4 ms |
| 72 / 36 / 9 | 19.35 s | 2 / 3 / 2 | 16.8 ms | 16.8 ms | 66.8 ms / 33.4 ms |
| 108 / 108 / 9 | 31.28 s | 2 / 3 / 2 | 33.3 ms | 33.3 ms | 83.4 ms / 33.4 ms |
| 144 / 144 / 9 | 40.78 s 仍准备中 | 2 / 3 / 2 | 未采样 | 未采样 | 未采样 |
<!-- #endregion capacity-samples -->

本次跑通的最大一档是 **108 个对象 / 108 层**。**144 个对象 / 144 层**在 40 秒等待窗结束后仍为 `preparing`，跨层和共享槽位保证均为 false。这个窗口用于测量就绪时间。产品目前没有可公开配置的对象数上限或相应超时回退。

最高就绪档的 2 Hz 和 12 Hz 内容采样分别发出 4 / 21 次更新，窗口内完成 8 / 0 次成员捕获。停止更新后分别在 276 / 597 ms 内恢复。帧间隔较短时仍可能未提交新的图片、文字和几何。

18 个 Icon 比较 1 层和 18 层时活动资源数量相同。各档清空后回到 1 Viewer、1 附着 Canvas、1 活动 WebGL，上下文和监听器无逐轮增长。

回退细节见 [容量原始记录](evidence/capacity.json)。`webgl-denied` 注入拒绝新 WebGL 上下文，公共状态为 `fallback / unsupported`，两类视觉保证为 false，命中为 `native-limited`，恢复上下文后重建成功。真实浏览器硬限制、驱动主动丢失上下文及生产硬件容量未执行。

[属性矩阵](PROPERTIES.md) · [双轴审查](REVIEW.md)
