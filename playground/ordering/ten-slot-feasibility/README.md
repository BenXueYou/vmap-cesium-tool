# 02：跨类型十槽位最小渲染验证

结论日期：2026-12-07。仅实施票据 02；不修改生产覆盖物、排序核心或父规格。

**结论：静态二维最小像素契约可行；生产容量与完整公共接口闭环尚未验证。** 一个主 Viewer 加一个复用的辅助 Viewer，按逻辑层、共享槽位和槽内稳定顺序逐成员捕获，再合成完整画面。图标与普通带边框 Rectangle 双向跨层、同层所有边框高于所有填充、交换创建顺序、透明/半透明，以及内部槽位封顶的浏览器检查通过。直接透明捕获和启用 OIT 的参照恢复均失败，失败证据保留。

这不是 03 的功能实现或生产性能验收。没有修改父规格中的 G02/G03/G15 状态，也没有把其他类型、交互、属性或动态更新从需求中移除。

## 复现

在仓库根目录启动专用服务（关闭 HMR，避免并行修改触发测量中途重载）：

```powershell
pnpm exec vite --config playground/ordering/ten-slot-feasibility/vite.config.mjs
```

打开 `http://127.0.0.1:7893/playground/ordering/ten-slot-feasibility/index.html`。默认展示半透明红矩形、绿色一像素边框，上方图标从左至右为不透明蓝、半透明蓝、透明区域。不依赖业务仓库、地图服务、网络图片或历史实验数据。

自动执行像素、资源、帧耗时与清理检查：

```powershell
node scripts/verify-ten-slot-feasibility.mjs "<已安装的 playwright 模块绝对路径>" "<浏览器可执行文件绝对路径>"
pnpm exec vitest run tests/TenSlotFeasibility.test.ts
pnpm exec vue-tsc --noEmit -p playground/ordering/ten-slot-feasibility/tsconfig.json
```

本机参数分别为 `C:/Users/pengxueyou/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright` 和 `C:/Program Files/Google/Chrome/Application/chrome.exe`。脚本不安装依赖。结果与 PNG 写到本目录 `evidence/`，异常退出码为 1。`results.json.pass` 表示候选最小方案检查完成；两个替代分支各有独立 `pass: false`，不能把总运行成功解释为它们通过。

## 实验边界与方法

- 创建通过真实 `OverlayService.addRectangle/addIcon`，销毁通过服务公共接口。服务没有启用生产 `ordering`，逻辑层与成员槽位只由本票 `TenSlotExperiment` 管理，独立于票据 01 的成员重构。没有读取 `_innerEntity`、内部集合顺序或私有 Cesium 命令。
- Rectangle 输入 A 范围为 `[119.9992,29.9994,120.0005,30.0006]`，B 为 `[119.9997,29.9991,120.0010,30.0009]`。使用默认贴地设置、原坐标和默认高度；图标为 `[120,30,0]`。相机范围为 `[119.998,29.9985,120.002,30.0015]`。
- 普通矩形实验适配为两个公开组件输出：填充关闭 outline；边框使用相同坐标、材质，公开 `RectangleGraphics.fill=false`，outlineWidth=1。填充槽位 0，边框槽位 1，图标在其逻辑层槽位 0。没有提高几何高度、重定义原组件样式或调用生产排序成员接口。生产如何保留单一根与 Property、MaterialProperty、生命周期，由 03 接入 01 的成员模型后实现。
- 相同槽位内也逐成员绘制，避免让 Cesium 的不透明深度/OIT替代稳定顺序。`layer*10+min(slot,9)` 只决定捕获次序，**通过条件来自实际画布像素**。不是每对象一个 Viewer，也不是每层十 Viewer。
- 辅助场景关闭 OIT、HDR、FXAA 与大气。每成员在不透明黑/白背景各 render 一次，读回像素：`B=C*a`、`W=C*a+(1-a)`，由 `W-B` 恢复 alpha，再恢复非预乘 RGB，交给 Canvas2D source-over。透明地球直出作为失败对照。没有复用工作区中未提交的 `OrderedGeometryComposite.ts`。
- 图标的暂时隐藏使用辅助副本的公开 billboard.scale=0，选中捕获时恢复本夹具原值 1。直接切 Entity.show 会让 BillboardVisualizer 释放纹理项，下一次捕获可能为空。这只是本票固定样式副本的可见性策略；03 必须保留任意源 scale/Property，不能照搬常数覆盖源实体。
- 每成员准备期间连续实际渲染并等待 `dataSourceDisplay.update` 就绪；检查每个预期非透明成员实际有超过 20 个非透明像素，防止空画面通过。图标纹理仍以像素断言为最终证据。
- 使用固定时间不变的输入材质、图片与坐标；本实验未实现自动动画循环或事件驱动失效。`measure(camera)` 在每次重绘前改变主相机，再同步副本相机。完整输出在全部成员捕获完成后一次提交。

## 像素证据

环境：Windows、Headless Chrome 158、Cesium 1.134.1、AMD Radeon 780M / ANGLE D3D11，640×480、DPR=1，WebGL2，preserveDrawingBuffer=true、antialias=false。准确启动时间、上下文属性、实际加载 TS 模块的 SHA-256 均见 [results.json](evidence/results.json)。这是本机本轮结果，不是跨设备容量保证。

主要验收手段：

1. 候选输出整图与**独立手写契约次序**的隔离成员原生捕获结果比较；参照不调用候选 slotKey 或排序器。比较 alpha 与预乘 RGB，每通道容差 3，要求非空画面。
2. 反转参照顺序必须产生可见差异。全透明填充场景的次序无可观察区别，故该场景不强求负对照有差异。
3. 图标三段使用独立 source-over 数值 oracle，允许量化容差 4；另在深色、白、黑三种不透明背景上验证最终合成色。这避免同一 alpha 恢复错误同时污染候选与参照而假通过。
4. `*-reference.png` 为契约参照，基础 PNG 为透明候选输出，`*-backdrop.png` 为候选在 `#203040` 上的浏览器合成图。失败分支也保留相同三种证据。

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| Icon 高于 Rectangle，正/反创建 | 通过 | [正向](evidence/icon-above-forward-backdrop.png)、[反向](evidence/icon-above-reverse-backdrop.png) |
| Icon 低于 Rectangle，正/反创建 | 通过 | [正向](evidence/icon-below-forward-backdrop.png)、[反向](evidence/icon-below-reverse-backdrop.png) |
| 同类几何跨逻辑层，正/反创建 | 通过 | [正向](evidence/geometry-layers-forward-backdrop.png)、[反向](evidence/geometry-layers-reverse-backdrop.png) |
| 同层两个矩形：全部边框高于全部填充 | 通过 | [正向](evidence/shared-borders-forward-backdrop.png)、[反向](evidence/shared-borders-reverse-backdrop.png) |
| 内部 slot=15 钳到 9，仍低于相邻层 | 通过（内部夹具） | [正向](evidence/overflow-forward-backdrop.png)、[反向](evidence/overflow-reverse-backdrop.png) |
| 填充 alpha=0/0.2/0.5/1，图标同时含 alpha=0/0.5/1 | 通过 | [0](evidence/alpha-0-backdrop.png)、[0.2](evidence/alpha-0.2-backdrop.png)、[1](evidence/alpha-1-backdrop.png) |
| 直接透明画布捕获 | **失败** | [实际](evidence/direct-transparent-backdrop.png)、[参照](evidence/direct-transparent-reference.png) |
| 启用 OIT 的黑白参照恢复 | **失败** | [实际](evidence/oit-failure-backdrop.png)、[参照](evidence/oit-failure-reference.png) |

通过场景整图差异像素数为 0，最大通道误差不超过 1。半透明蓝图标在半透明红填充上，独立预期 RGBA 约 `[85,0,170,191]`；直接透明分支实际为 `[42,0,170,192]`，透明图标区域下红填充为 `[128,0,0,128]` 而应为 `[255,0,0,128]`。启用 OIT 后，孤立半透明图标被恢复为 `[0,0,255,85]` 而非约 `[0,0,255,128]`，叠加后为 `[128,0,128,170]`，独立 oracle 将其判为失败，即使其整图参照比较为 0 差异。

内部 slot=15 是实验成员压力输入，不是新增公共测试参数。纯解析单测还覆盖负层、零层、slot=9/10/27 和相邻层，不能替代公共类型的视觉封顶验收。

## 资源与帧耗时

每个逻辑层创建 1 个矩形和 1 个图标（实验 3 个源成员、2 个占用槽位）。每组测量 20 帧，准备与首次合成不计入重绘样本。CPU 为主 render、辅助 render、drawImage、像素读回及恢复合成的总墙钟耗时；没有 GPU timer query，不能称为纯 GPU 时间。帧间隔取 rAF 时间戳，包含前一轮同步阻塞，首个样本可能为空闲间隔。没有声称固定帧率或生产容量阈值。

| 逻辑层 | 模式 | CPU 中位 ms | CPU P95 ms | rAF 间隔中位 ms |
| --- | --- | ---: | ---: | ---: |
| 1 | idle（复用完整输出） | 0.9 | 1.1 | 16.7 |
| 1 | redraw（每帧重绘） | 25.5 | 33.6 | 33.3 |
| 1 | camera（相机每帧移动） | 26.6 | 40.4 | 33.3 |
| 4 | idle | 0.8 | 1.4 | 16.7 |
| 4 | redraw | 103.8 | 121.6 | 100.2 |
| 4 | camera | 103.3 | 119.8 | 100.1 |
| 12 | idle | 0.8 | 1.1 | 16.7 |
| 12 | redraw | 322.5 | 365.0 | 317.1 |
| 12 | camera | 313.1 | 333.2 | 317.0 |

所有层数下均为 2 Viewer、3 attached canvas（主、辅助、输出）、4 detached renderer canvas（staging、黑、白、恢复），另有 1 张共享的 detached 图标源 Canvas（96×96），总计 8 张。`resources.fixtureCanvases/fixtureCanvasBytesRGBA/totalCanvases` 将源图片与渲染表面分别计数。实际拦截 `getContext` 测得存活 WebGL 上下文为 2，不是凭 DOM 数量推测上下文数。每次重绘辅助 render 数量为 `6*逻辑层数`，20 帧分别为 120/480/1440。空间资源数量不随层数增长；绘制、遍历和读回成本会增长。

640×480 下七个渲染画布的单 RGBA 表面字节合计下界为 8,601,600，另有源图片 36,864 字节，共 8,638,464（约 8.24 MiB），不含 GL 深度附件、纹理图集、浏览器副本、Cesium GPU 缓存、每次读回的三个 ImageData 临时分配与 GC。没有测得完整显存或峰值内存，因此不能把该数字当作内存预算。没有为每成员保留全屏缓存。

清空移除服务覆盖物，销毁依次销毁服务和两 Viewer，对本实验持有的 WebGL 上下文调用公开 `WEBGL_lose_context`，移除节点并将渲染器二维画布尺寸归零。首次销毁后 renderer attached/detached canvas 均为 0，两 Viewer.isDestroyed 均 true，两上下文 lost 均 true；图标源暂留 1 张供紧接着的重建复用。完整重建再验像素通过，最终销毁后将图标源尺寸也归零，`fixtureCanvases=0/totalCanvases=0`，累计创建 4 个上下文、存活 0。OIT 对照页也执行相同清理，结果见 JSON。零存活上下文和零画布不代表已证明驱动立即释放全部显存。

## 给 03 的渲染决策与未解决项

可以复用的**最小机制**：固定数量 Viewer、独立可见成员、关闭辅助 OIT、黑白参照恢复透明度、按共享槽位逐成员合成、整帧提交。主 Viewer 的原生基础内容保持独立。不要复用已失败的直接透明路径，也不要以“参照截图一致”省略独立 alpha oracle。不要把本实验的常数样式和逻辑层夹具直接扩展为生产接口。

03 可据此开展 Icon/普通 Rectangle 的公共闭环，但必须自己证明其公共入口结果；本票并未自动完成 G01/G02/G03/G06/G09/G12/G13。尤其需要：

- 接入源对象及 01 成员模型，保留单一根、原集合、Property、MaterialProperty、显隐与生命周期；在辅助副本进行拆分与可见性控制，恢复原始 scale 等属性，不能修改用户源对象。
- 解决自动失效、相机/尺寸/图片/材质/几何更新、准备中状态、失败回滚、资源所有权和原子提交。黑白两次捕获必须使用同一逻辑时间；本夹具只使用静态数据，尚未验证动画或时变属性。
- 当前同步全屏读回方案的相机重绘随层数显著变慢。GPU 恢复、裁剪、缓存、批次合并或其他优化均是**未验证候选**，不能沿用本票性能数据证明它们有效；改动后须重新跑像素和性能。未经新证据不能承诺任意层数、属性或容量。
- 真实命中、根去重、透明像素穿透、默认点击、同层 pickPriority、旧对象共存和能力状态不在本票实现内，03 仍须按原规格完成。渲染副本的拾取不能直接代替统一根候选。
- 仅测普通 Rectangle 的一像素边框、静态纯色材质和三段 Canvas 图标、二维默认投影/平坦椭球。粗边框、其他自有类型、任意地形/投影、HDR/后处理、三维/变形、跨浏览器/DPR、编辑、多服务、上下文丢失恢复等仍未验证，原需求保留。

如果 03 不能在上述成本和未知项下完成其原验收条件，应继续记录阻塞与失败证据，不应将“静态最小像素可行”升级成“完整方案通过”，也不应改写父规格降低要求。

## 工程检查

单文件测试和本目录范围类型检查通过，库构建通过（[build.log](evidence/build.log)）。最终完整 `pnpm test` 已运行：41 个套件通过、241 个 Vitest 测试通过；另有 13 个 `playground/vmicro-app-detect-dashboard` 套件失败，涉及把 node:test 套件交给 Vitest 扫描、SyntheticModule、缺少 playwright 和嵌入项目文件等问题，完整输出见 [full-test.log](evidence/full-test.log)。不能声明全仓测试通过。

全仓 `pnpm type-check` 失败，完整输出见 [type-check.log](evidence/type-check.log)：993 条诊断，集中于嵌入 playground 项目的依赖/路径和重复声明；没有本票目录诊断。未修改全仓配置或顺手修复这些问题。上述检查针对含并行工作区修改的当前状态，不表示票据 01 已验收。双轴审查结果记录在票据 Answer 中。
