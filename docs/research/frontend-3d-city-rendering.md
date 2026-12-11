# 前端 3D 城市渲染选型：从城市鸟瞰到街面近景

调研日期 2026-12-11。目标是一台浏览器设备能沿同一路径从全城鸟瞰进入街道，在人眼高度看清建筑入口、路缘和材质，掉头或拉远时仍有连续画面。本文的选型和预算建议属于工程判断，性能要以目标设备、网络和城市资产实测为准。

## 选型结论

**对当前 Cesium 项目，首选一个 Cesium Viewer，加载分层的 3D Tiles 城市和经过近景制作的街区资产。** 两个尺度共用相机、深度和地理坐标。城市层提供长期可见的粗几何，重点街区逐级替换为可贴近观察的网格及 PBR 材质。若交付物是一个独立可漫游的虚构街区、且美术需要精确控制阴影、反射和后处理，优先试 Three.js。需要大范围分块时可给 Three.js 接入 3DTilesRendererJS。引入第二个渲染器会增加相机、深度遮挡、坐标与内存同步的工作量。[CesiumJS 的瓦片能力](https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html) · [3DTilesRendererJS 官方实现](https://github.com/NASA-AMMOS/3DTilesRendererJS) · [参考项目的 Three.js 渲染管线][fps-render]

| 交付场景 | 建议框架与内容 | 需要验证的代价 |
| --- | --- | --- |
| 真实城市，与底图、地形、业务标注连续联动 | CesiumJS + 3D Tiles；全域粗模、重点街区精模共享瓦片层级 | 实景网格接缝、高程和贴图质量；同一建筑的粗细代理需有对应关系。[3D Tiles 规范][tiles] |
| 独立街区、室外展厅、游戏式可视化 | Three.js + 分区 GLB；区域扩大后用 3DTilesRendererJS 管理瓦片 | 自建移动控制、参与碰撞的简模、地理与业务拾取适配；合批应限制在可独立裁剪的街区内。[Three.js 分块合并示例](https://threejs.org/manual/en/optimize-lots-of-objects.html) · [3DTilesRendererJS](https://github.com/NASA-AMMOS/3DTilesRendererJS) |
| 全域定位且仅少数地点需要特殊近景效果 | 先在同一 Cesium 场景验证精细 GLB 和标准材质。只有实测出现材质或交互缺口时，再评估独立 Three.js 近景模式 | 独立模式应明确出入口、目标预热和回退画面；若验收要求一次无缝连续俯冲，应优先兑现单渲染器方案。[Cesium Model](https://cesium.com/learn/cesiumjs/ref-doc/Model.html) · [Three.js 后处理实现][fps-render] |

## 参考仓库实际做了什么

核对提交为 [a7e1df3](https://github.com/wquguru/fable52-fps-repro/tree/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961)。应分别看材质展示和最终室内演示，两者依赖版本不同。

| 阅读位置 | 源码观察 | 值得迁移到城市的部分 |
| --- | --- | --- |
| 最终演示 `04-fps` | 使用 Three.js 0.170.0 的 WebGLRenderer、ACES 色调映射。相机远裁面为 90 个场景单位，主要地面尺寸为 26 × 18，场景由代码构造。 | 借鉴街区材质与光照，不从该演示外推全城帧率。[渲染器及相机][fps-base] · [房间范围与地面][fps-floor] |
| 材质展示 `02-materials` 与最终演示 | 独立材质演示固定 Three.js 0.187.0，叠加大尺度遮罩和小尺度细节控制锈蚀、法线和粗糙度。最终演示用程序纹理表现混凝土接缝、污渍等，并给地面积水叠加平面反射。 | 一套可平铺的墙面/路面纹理复用到多栋楼，大尺度脏污打散重复。店招、地标和入口单独制作。[材质演示版本][mat-ver] · [材质着色][mat] · [混凝土与地面积水][fps-material] |
| 几何与画质控制 | 按材质合并静态几何，按档位开关 GTAO、平面反射或降低阴影分辨率，并依据帧耗时调节内部渲染比例。 | 按街段与材质合批；将近景阴影和反射作为可降级效果，保持路缘和建筑外形稳定。[材质合批][fps-batch] · [效果分档][fps-render] · [运行时比例调整][fps-scale] |

该仓库提供的是固定室内场景的实现，发布的统计表记录生成时长、token 和费用。城市流式加载、穿越多个街区的峰值内存与长帧，需要单独验证。[参考仓库统计字段][metrics] · [室内场景源码][fps-floor]

## 怎样兼顾远景和近景

1. **数据按观看距离生产。** 全域先交付道路形态、建筑体量、屋顶色彩和主要地标；街区层增加屋顶构件、建筑退台、窗带和路口；步行区域补做入口凹进、台阶、窗框、阳台、路缘和街具。会改变轮廓或遮挡的部分做几何，砂粒、墙缝和油渍做法线、粗糙度或局部贴花。真城可用实景网格提供大范围色彩和体量，步行区另取立面纹理、地面采集或手工制作。没有街面源数据时，程序材质可提升观感，真实店招、入口形状等仍需采集。以上是资产制作建议，材质渠道和层级依据来自 [glTF 2.0 材质规范](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#materials) · [参考材质着色][mat] · [3D Tiles 层级][tiles]。
2. **将粗细模型做成同一空间层级。** 离线按区块切瓦片，使用可信的包围体、局部坐标变换和以米计的 `geometricError`。同一建筑的不同精度用 `REPLACE`，真正独立的附加物可以用 `ADD`。子块覆盖边界要和父块相合，尤其检查道路与地形高程。推荐粗层保持可画，子块可绘制后再细化。直接叠两个全覆盖城市或按相机高度一刀切换，会引入重面闪烁或加载空洞。选择层级由屏幕空间误差驱动；误差更小通常要求更多细块。[3D Tiles 的几何误差、变换和细化][tiles] · [CesiumJS 对应版本实现][cesium134]
3. **区分预定飞行与自由漫游。** 程序化飞往固定地点时，评估 `preloadFlightDestinations` 加载终点；它针对飞行目的地，自由相机持续移动时要单测。自由漫游优先维持可见粗层，让视野中心先变清晰；核对 `cullRequestsWhileMoving`、`foveatedTimeDelay` 是否导致连续移动后中心或侧向迟迟不清晰。地面远眺可试 `dynamicScreenSpaceError`，再沿同一路线逐项调参。允许普通街段停留在较粗精度，保留重点入口近景的清晰度。[CesiumJS 1.134.1 瓦片参数及语义][cesium134]
4. **把解码和上传也纳入资产预算。** 离线生成层级、纹理 mipmap 与材质图集；用 glTF 的 KTX2/Basis Universal 降低适配 GPU 格式后的纹理驻留开销。按街段共享窗框、路灯、树等重复资产，选择实例化或小范围按材质合批；用同一街区比较请求数、纹理解码/转码、GPU 上传和画质。单个巨型 GLB 会把首批可见内容与全包交付绑在一起；过细切片又放大请求与调度成本。最佳粒度应以首次抵达和折返两段采样结果定。[Khronos KHR_texture_basisu](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_texture_basisu) · [Three.js InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html) · [3D Tiles 空间层级][tiles]
5. **先保运动稳定，再分档增加近景效果。** 基线用 PBR 和烘焙细节，优先保证建筑轮廓和可读材质；在目标 GPU 有余量时，增加有限范围的动态阴影、环境遮蔽和湿地反射。参考实现的反射有独立渲染目标，GTAO 和辉光有额外渲染步骤。离开街面即可减少这些开销；效果开关应有滞回，避免在边界反复切换。降低渲染比例前后需同时检查细节清晰度和瓦片选择变化。[参考画质分档与反射缓冲][fps-render] · [参考运行时分辨率控制][fps-scale]

## 在当前仓库做第一轮验证

[锁文件](../../pnpm-lock.yaml) 将 CesiumJS 固定在 1.134.1。[白模加载逻辑](../../playground/hooks/usePlaygroundWhiteModels.ts) 已有 Viewer、`Cesium3DTileset.fromUrl()`、相机定位、错误和加载进度监听，可以在独立的 playground 场景复用这条接入路径。现有白模每个 tileset 配置 SSE 24、缓存目标 64 MiB、额外余量 32 MiB。精细纹理会改变内存需求，建议拿同一批样本测算后再设预算。当前 `ready` 在加入场景时置位，仅凭它无法判断目标街口是否清晰。[本地三级 LOD 样例](../../public/3d-tiles/tileset-with-discrete-lod/tileset.json) 可先验明父子替换逻辑；城市体验测试需要含真实路口、建筑转角和立面的样块。

**建议样板范围**：先做一片能看到天际线的城区，选其中相邻两个街区，两者共用地形、高程基准和建筑轮廓。挑一个门洞、一块店招、一段路缘作为近景检查点。挑一道跨瓦片边界的连续立面，在正视、侧看和回头时对照，容易发现接缝、材质跳变和重复建筑。若要求复现真实街道，先向数据方索要这三个检查点的街面照片或精模样块，确认细节可辨后再铺开。

近景纹理可先按镜头反推预算。例如在验收截图里，某段 10 米宽的店面横跨 1,000 个绘制像素，正视时约每米 100 像素。若它在整张图集中只占 128 个纹素宽，拉近后招牌就会模糊。应检查这段立面的实际 UV 分配，给招牌独立纹理区域；混凝土等重复表面则可平铺共享材质。这个估算只对应指定机位，斜视、压缩和过滤效果仍要看实机截图。

**建议验收协议**（以下数字均为候选门槛，尚无实测）。在目标浏览器、商定的最低配置机器上，固定视口、实际绘制分辨率、刷新率和网络条件。使用同一条轨迹，从城区全景俯冲到街口，沿街跨瓦片边界、急转 180°、拉回全景，再次进入。增加一次无预设终点的手动漫游，单独覆盖自由相机。冷缓存和热缓存各跑至少三次；建议加一档限速，例如 20 Mbps、往返延迟 80 ms，并在记录中写明限速方式。

| 验收项 | 测量与建议目标 |
| --- | --- |
| 运动连续 | 在 60 Hz、目标 60 fps 的桌面上分段计帧，P95 帧间隔 ≤ 20 ms、P99 ≤ 33.4 ms、单帧 > 100 ms 的次数为 0。冷、热缓存分别判定，保留最差一次。结合 DevTools Frames 中的掉帧和录屏核对。 |
| 内容连续 | 计数空洞、整块消失、双层闪烁；建议均为 0。记下每次突变发生的视点，从冻结帧核对轮廓、几何接缝和纹理变化。 |
| 街景清晰 | 从抵达约定相机位开始计时，到指定店招、门洞侧壁、路缘分别达到参考图细节为止。建议常规网络冷缓存 ≤ 2 s、热缓存 ≤ 0.5 s；弱网另报。全程有粗模但到站后长时间模糊，记为清晰度失败。 |
| 资源稳定 | 记录每个 tileset 的 `loadProgress`（请求中、处理中）、`totalMemoryUsageInBytes`（瓦片内存估算）、网络传输与长帧时间线。循环三次返场后核对峰值、稳定区间和重复下载。估算值只覆盖对应 tileset，全场预算还需计入地形、底图和渲染目标。 |

长帧出现时，先用一次正常采样确定掉帧位置，再用带性能跟踪的复跑定位原因。到站迟迟不清晰且请求堆积，检查瓦片体积、带宽与加载顺序；请求已完成而主线程出现尖峰，检查解码、场景创建及上传时机；原地看同一近景仍慢，逐项关闭阴影、反射或降低绘制分辨率做对照；同一路口反复下载则检查缓存淘汰。各次只改一个变量。[Cesium 瓦片集指标](https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html) · [Chrome DevTools 帧与性能轨迹](https://developer.chrome.com/docs/devtools/performance/reference)

[tiles]: https://github.com/CesiumGS/3d-tiles/blob/main/specification/README.adoc
[cesium134]: https://github.com/CesiumGS/cesium/blob/1.134.1/packages/engine/Source/Scene/Cesium3DTileset.js
[fps-base]: https://github.com/wquguru/fable52-fps-repro/blob/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961/demos/04-fps/index.html#L70-L160
[fps-material]: https://github.com/wquguru/fable52-fps-repro/blob/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961/demos/04-fps/index.html#L165-L220
[fps-floor]: https://github.com/wquguru/fable52-fps-repro/blob/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961/demos/04-fps/index.html#L528-L592
[fps-batch]: https://github.com/wquguru/fable52-fps-repro/blob/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961/demos/04-fps/index.html#L303-L337
[fps-render]: https://github.com/wquguru/fable52-fps-repro/blob/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961/demos/04-fps/index.html#L681-L744
[fps-scale]: https://github.com/wquguru/fable52-fps-repro/blob/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961/demos/04-fps/index.html#L1230-L1241
[mat-ver]: https://github.com/wquguru/fable52-fps-repro/blob/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961/demos/02-materials/index.html#L29
[mat]: https://github.com/wquguru/fable52-fps-repro/blob/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961/demos/02-materials/index.html#L287-L309
[metrics]: https://github.com/wquguru/fable52-fps-repro/blob/a7e1df3ce32eb2bb05e23ae457fe5fe2bffab961/data/metrics.tsv
