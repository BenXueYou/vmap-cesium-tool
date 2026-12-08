# 二维地图分层

> 2026-12-08 清理：已删除本会话的最小样例入口 `playground/ordering.html`、
> `main.ts`、`OrderingApp.vue`，以及最初的 native/layered 截图、候选记录和 click-* 证据副本。
> 下文涉及该入口的操作及已删除证据仅为历史记录，不能继续运行或用于当前验收。
> 被基准、兼容性和 Label 样例共同引用的 `fixtures.ts`、`assets/` 保留；
> 本次未操作后续业务试点、专项样例及其证据。

2026-12-02新增独立[真实地图业务试点](./business/README.md)，
产品入口`/playground/ordering/business.html`，
开发验收入口追加`?acceptance=1`。
本轮真实底图、业务交互/参数、生命周期修复及性能结论见
[业务试点验收](./business/ACCEPTANCE.md)。原最小样例及历史专项全部保留。

严格二维图片替换及业务ready适配的最新实现、迁移契约、成本和验收见
[IMAGE-UPDATES.md](./IMAGE-UPDATES.md)。业务仍需接入适配器，原私有ready流程不能直接使用；
Label受限支持和历史容量限制继续有效。入口仍为 `label.html` 的图片专项按钮。

独立Label后续受限支持与专项入口 `/playground/ordering/label.html`，
见 [LABEL-SUPPORT.md](./LABEL-SUPPORT.md)。
以下第三阶段统计保留历史口径；未将Label支持等同于私有ready流程或完整业务可接入。

第三阶段兼容/性能入口、原始数据、修复和接入结论见 [PHASE3.md](./PHASE3.md)。
开发验收入口为 `/playground/ordering/benchmark.html` 与
`/playground/ordering/compatibility.html`；原产品操作样例继续使用本页下方入口。
恢复后的兼容实测为45项：29通过、15明确不支持、1接入阻塞。
可见前台36组原始数据与汇总在 `evidence/phase3-resumed-final-*`；
其中native 1000全量换图触发纹理图集尺寸上限，已标失败。
基准支持图片路径成对比较与自定义预热/采样时长；默认3秒/8秒。
容量和独立Label/私有ready备份阻塞不能仅凭测试或静态帧率判定通过，详见PHASE3文末。

当前入口已接入公共 `createOverlayOrdering` 和 `OverlayService.ordering`。
接口与能力边界见 [API文档](../../vitepress/api/OverlayOrdering_API.md)，
实现决策见 [INTERFACE.md](./INTERFACE.md)，本轮验证见 [ACCEPTANCE.md](./ACCEPTANCE.md)。
按钮“24台设备重叠”仍将24个对象全部放在 `[116.39,39.9]`，点击图标查看全部候选。
新增“编辑区域”“解绑飞机/登记飞机”“按需绘制”操作，分别验证编辑恢复、外部实体生命周期和显式绘制。

**以下保留前置实验的历史证据，不能作为当前正式接口的实现描述。**
实验代码继续保留为未公开的正确性参照；当前源码不通过实验会话实现正式入口。

## 前置实验历史记录

记录日期：2026-12-01。源码与浏览器主要验证于 2026-11-30，断线恢复后完成交付复核。

## 启动

在组件项目根目录执行 `pnpm dev --host 127.0.0.1`，打开
`http://127.0.0.1:7890/playground/ordering.html`。端口占用时使用 Vite 输出的实际端口。
不依赖地图服务密钥、业务接口或互联网底图；网格瓦片由 GridImageryProvider 本地生成。
默认关闭分层，以便直接对照原生表现。

推荐操作顺序：

1. 默认场景观察青色轨迹穿过飞机、飞手；点击“倒序重建”，观察设备4离线出现在前面。
2. 点击“开启分层”，观察飞机/飞手在轨迹上方；区域、范围及轨迹覆盖设备，底图在最下方。
3. 保持区域、范围及轨迹显示，在地图中心的蓝色设备产品图或穿过设备的轨迹上点击，候选为设备1、3、2、4。
4. “切换设备状态”将设备1改为离线，顶层显示设备3；再次点击，候选为设备3、1、2、4。
5. 重建恢复状态；“更新设备名称”原地修改同一 Canvas，地图文字随之改变。
   “加载设备图片”异步解码新图片后替换同一 Entity 的 image；状态变化、重建或清理会使过期结果失效。
6. 点击“24台设备”，保持区域与轨迹显示并点击设备，显示全部24项，奇数在线在前、偶数离线在后。
7. “飞机移至设备”，点击粉色飞机中心，候选仅有飞机；飞机周围的透明像素允许命中下面实际显示的对象。
8. 点击候选卡片打开组件现有 InfoWindow，再点击“确认选择…”；窗口按钮应可操作。
9. 切换二维/三维，三维恢复原生绘制，回二维重新启用分层。三维不保证严格屏幕层级。
10. 切换显隐、清空、重建；清空后点击原位置返回“此处没有对象”。
11. 点击“选择区域”，点击设备同一点只返回绘制区域；点击“退出选择”，再次点击恢复设备候选。
    “选择监控范围”“选择轨迹”分别只选择对应图形；选择模式点击目标之外的空白不会选设备。
12. “设备移至范围”把设备移到监控范围中心；查看模式点击仍返回设备，
    范围选择模式返回监控范围3、2、1；重建恢复位置。
13. 点击“移除场景”，点击原位置不再触发候选；点击“重建”创建新的会话并恢复正常点击。

查看模式下区域、范围和轨迹仅展示，允许点击穿透；它们仍按原确认的视觉层级覆盖设备。
选择模式独占对应类型的交互，明确退出后才恢复设备/飞机查看。模式切换清空旧候选并关闭信息窗口；
重建恢复查看模式。此处只演示选择，不包含编辑操作，也不修改正式 DrawService 的默认行为。

## 目录与实际改动

| 文件 | 职责 |
| --- | --- |
| `src/core/services/overlay/ordering/ExperimentalOrderingScene.ts` | 同 Viewer 管理器、会话所有权、模式、排序、统一拾取与单次点击分发 |
| `src/core/services/overlay/ordering/ExperimentalIconPlane.ts` | 图标投影、屏幕绘制、透明像素命中；显示/命中复用同一投影和纹理 |
| `src/core/entities/Icon.ts`、实体入口、`src/index.ts` | 扩展 IconImage 为 string / HTMLCanvasElement / HTMLImageElement；保留 Entity 返回值 |
| `playground/ordering.html`、`ordering/main.ts` | 独立入口，不修改已有 App.vue、白模样例或 Vite 配置 |
| `ordering/OrderingApp.vue` | 场景控制、状态语义、候选展示、现有 InfoWindow 调用 |
| `ordering/fixtures.ts`、`assets/` | 设备合成图片、区域/范围、动态轨迹和飞机/飞手夹具 |
| `tests/ExperimentalOrderingSession.test.ts` | 排序、24项、跨会话点击与清理回归 |
| `ordering/evidence/` | 浏览器截图与实际可访问树证据 |

组件分层、渲染、拾取代码均在组件源码内。样例只传场景配置与状态优先级。
已有业务仓库仅只读核对；未修改业务文件、版本号、依赖和发布配置，未发布包。
本任务开始时已有的 App.vue、vite.config.js、白模相关未跟踪内容保持原有工作区状态，
不纳入本任务的交付范围。

## 原生方案验证与失败边界

实时安装版本：组件1.1.3，Cesium 1.134.1，`@cesium/engine` 21.0.1。

- 同位置设备使用原生 Entity Billboard，`disableDepthTestDistance = Infinity`。
  正序时设备1在线在前，倒序时设备4离线在前；业务 pickPriority 不会改变显示。
  创建顺序不能解决状态切换、输入顺序和重建后的一致性。
- `PolylineCollection.js` 的 `useDepthTest = frameState.morphTime !== 0.0`：
  二维非贴地折线关闭深度测试。真实画面中，白色中心虚线压过飞机、飞手和设备。
  将全部对象反向创建仍然如此；只调整 Billboard 深度选项没有统一跨类型顺序。
- `BillboardCollection.js` 自己管理 opaque/translucent 渲染状态和 pass；
  Polygon/Circle 的 PrimitiveLayerStack 各自管理集合，无法替代统一跨类型层级。
- EntityCollection 没有 `lowerToBottom`。贴地 zIndex 只解决适用的贴地对象内部关系，
  不能排序 Billboard 与非贴地 Polyline。本实验保留范围10/20/30，不改实际坐标或高度。
- 原生模式的实验拾取可以按业务优先级返回飞机，但画面上的轨迹仍在前，证明只改拾取不足。

这些结论针对本仓库安装版本和样例，不声称穷尽 Cesium 的所有底层自定义渲染手段。
更改引擎命令/pass 的方案尚未验证，也未引入依赖私有命令结构的生产实现。

## 实验实现及取舍

从下到上：

1. 原 Viewer：本地底图；
2. 设备 Canvas 层；
3. 透明 Cesium Viewer：区域、监控范围及原始 GLSL 轨迹；
4. 飞机/飞手 Canvas 层；
5. 原组件 DOM InfoWindow。

没有预设共享 Canvas，也没有把任意 MaterialProperty 转为 SVG/Canvas。
轨迹保持 CallbackProperty、ArcType.NONE、clampToGround:false；白色中心虚线使用业务 GLSL
计算方式，仍由 Cesium 渲染。半透明区域/范围也继续使用原生几何。
透明上层保留透明椭球分类通道，以支持贴地范围，不能直接使用 globe:false。

显示排序为 layerOrder降序、pickPriority降序、orderIndex升序。Canvas 反向绘制，使排序首项最终在前。
组件不含在线枚举；样例的在线布尔值映射到0/1优先级。
设备状态底图 online.png、offline.png 及默认产品图 card-fill.svg 从业务仓库复制为静态夹具；
合成时复用业务120×147状态底图、产品图54像素居中于 y=57 的规则，再加入样例名称。
业务中独立 Label、服务端产品图片和全部设备特效尚未接入。

图标只关闭 billboard.show，不关闭 entity.show；位置、可用时间、实体显隐仍可更新。
原 native 图标不再重复绘制/拾取；Canvas alpha 命中与显示共用已投影位置、旋转和纹理。
图形从上层 Cesium drillPick 取得，不传固定16项限制。组件内
`resolveExperimentalInteraction` 先按交互模式筛选资格，再统一选择交互目标、按所属会话回调。
`session.add(options, order, interactionTarget)` 显式传入 device / aircraft（含飞手）/
area / range / trajectory；省略为 display，仅展示。查看模式忽略图形，命中 aircraft 时只派发
飞机/飞手候选，否则派发全部命中的 device 候选；选择模式只派发对应图形，未命中时返回空。
这里的优先目标不由 layerOrder 推断；设备候选继续按传入的优先级和原始输入索引排序。
图标使用屏幕候选，所以24台设备不依赖 Cesium drillPick 的设备数量上限。
信息窗口使用组件原有 InfoWindow，图层 pointer-events:none，窗口仍位于图层之上。

同一 Viewer 通过 WeakMap 共享一个内部管理器和点击 handler，每个 session 仅删除自己创建的对象。
最后一个 session 销毁时移除监听、画布、透明 Viewer。模式是 Viewer 共享设置，
本实验多个 session 最后一次 setMode / setInteractionMode 生效；正式接口需要明确 Viewer 级配置归属。
销毁最后一个 session 后重新创建时恢复 native / view 默认值。
native、三维回退和二维分层共用同一交互解析器；native 仍为实验业务排序，
并非 Cesium 原始拾取优先级，不能据此宣称原生显示顺序已经解决。

本实验会把自己创建的区域/轨迹 Entity 在两个 EntityCollection 之间迁移，
Entity 对象和属性本身保持原引用。**这不是可直接接入业务外部 Entity 的正式实现**：
外部集合所有权、父子关系、聚合、DrawService 注册表及备份纹理仍需适配。
实验入口没有通过公共 index 导出，也未修改 OverlayService 的默认拾取逻辑。
不能同时启用旧服务/业务 LEFT_CLICK 并认为已经解决全站重复分发。

IconImage 的类型扩展独立可用：构造器通过 ConstantProperty 包装真实图片对象；
setImage/update 接受同样类型；getStyle 保留真实 image。
旧 getImage 保留字符串返回契约，不用它提取 Canvas。

## 实际验证证据

浏览器为 Windows Chrome，视口约1920×910。截图和可访问树均来自真实浏览器操作：

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| 原生全部对象倒序创建 | 失败：设备4离线在前；轨迹盖住飞机与飞手 | `evidence/native-reversed.jpg` |
| 同场景开启分层 | 样例通过：设备1在线在前、图标盖住轨迹，区域/范围盖设备 | `evidence/layered-reversed.jpg` |
| 4台设备菜单 | 1、3、2、4；设备1离线后变3、1、2、4 | 已执行浏览器操作，记录在会话输出 |
| 24台设备菜单 | 全24项；在线奇数先、离线偶数后，各自保持输入顺序 | `evidence/candidates-24.txt` |
| 飞机与24台设备同位置 | 点击飞机仅产生飞机候选 | `evidence/aircraft-exclusive.txt` |
| Canvas原地变更 | 同一Canvas名称立即改变 | 已执行并截图检查，会话输出 |
| 异步图片替换 | 同一Entity显示“设备图片已加载”图片 | 已执行并截图检查，会话输出 |
| 原有InfoWindow | 打开后“确认选择设备1”可点击，反馈“已选择设备1” | 已执行浏览器操作，会话输出 |
| 倒序重建、显隐、清空 | 图标排序恢复；图形可见时可拾取设备；清空后无命中 | 新回归见下表 |
| 二维→三维→二维 | 原生回退/重新分层可运行 | 已执行并检查画面；不代表三维层级验收 |
| 同Viewer多session | 单handler、最高层分发、按所有权清理、最后销毁监听 | 自动测试通过；多session视觉未执行 |

证据截图曾显示工程耗时栏；最后复核已从页面删除工程耗时展示，只在内部 metrics 保留数据。
截图中的样例颜色图例也已改为“蓝：在线设备”，与真实业务底图一致。
2026-12-01重新启动开发服务后，在最终代码上再次完成倒序创建和分层开关的画面复核，
最新对照见 `evidence/native-final.jpg` 与 `evidence/layered-final.jpg`。

2026-12-01 点击规则修正回归：应用内浏览器控制不可用，本轮使用 Windows Chrome，约1920×910；
通过真实按钮及地图坐标点击，未调用内部对象模拟点击。完整逐项可访问树见
`evidence/click-regression-2026-12-01.json`。其中透明角第一次选在设备透明处，结果为空；
改在飞机透明角、设备实色处后返回全部24设备，记录保留两次实际结果。

| 场景 | 本轮实际结果 |
| --- | --- |
| 区域、轨迹保持显示，点击设备及穿过设备的轨迹 | 1、3、2、4；`evidence/click-view-final.png` |
| 设备移至范围中心，范围和轨迹覆盖设备 | 查看返回4设备；范围选择返回3、2、1，退出恢复设备 |
| 区域选择、退出、轨迹选择 | 同一点分别只选区域/恢复设备/只选轨迹；`evidence/click-select-area.png` |
| 区域外空白，含区域选择模式 | 无对象，不误选设备 |
| 设备1离线、倒序重建 | 3、1、2、4；重建恢复1、3、2、4 |
| 区域轨迹可见的24台设备 | 完整24项；奇数先、偶数后，各自保持原输入顺序 |
| 飞机与24设备重合、飞手、飞机透明角 | 分别仅飞机/仅飞手/全部24设备 |
| 飞机显隐、图形显隐 | 隐藏飞机恢复设备；图形显隐不改变设备候选 |
| InfoWindow | “确认选择设备1”可操作，显示“已选择设备1” |
| 清空、会话销毁、重新创建 | 空命中/不再分发/恢复4候选；单handler计数由自动测试验证 |
| 原生、二维→三维→二维 | 查看和区域选择规则一致；三维不保证严格显示层级 |

切换维度后曾在几何重新就绪前立即点击得到空候选，画面就绪后复核区域命中恢复。
实验尚无图形 ready 状态对外通知；这条边界未在本轮通过渲染重构解决。

## 性能与兼容边界

- 两个 Cesium WebGL 上下文、两个全屏2D画布；GPU/显存成本明显高于单 Viewer。
  画布像素成本随设备像素比平方增长；尚无移动端、低端显卡或上下文丢失验收。
- 原始版本画面采样约1–5ms；加入逐帧纹理透明校验后的实际页面样本，
  11对象约14–20ms，31对象约26–33ms。只是局部合成路径耗时，
  包含上层 render 和CPU绘制/回读，不包含全部主场景、GPU完成时间或完整帧耗时；
  不是FPS基准，也不保证60fps。不能将这个版本作为性能合格的正式实现。
- 每帧复制/校验纹理支持Canvas原地修改，但 getImageData 可能导致CPU/GPU同步。
  正式版应增加图片revision/失效通知，缓存alpha mask，只在图片或尺寸变化时重建；
  相机或位置变化只更新投影，关闭不可见图层的绘制，并在目标硬件做帧时间分位数测试。
- 当前仅验证中心原点、普通尺寸/旋转/偏移的Billboard子集；虽然实现了原点计算，
  非中心原点、着色、alignedAxis、eyeOffset、子区域、distanceDisplayCondition、
  scaleByDistance、translucencyByDistance、贴地Billboard尚未完整验证或适配。
- 尚不支持独立 Label、任意 Primitive、粒子、模型、地形遮挡或全部自定义材质。
  上下层场景共享投影、相机向量、视锥和时间，但不代表完整Viewer设置同步。
- 上层区域/范围/轨迹之间仍依赖原生Cesium pass，不能承诺任意图形之间的严格layerOrder。
  本阶段只验证需求中的区域/范围组合与轨迹；范围zIndex内部10/20/30没有修改。
- 对被CORS污染的图片明确不显示也不命中；产品接入需要在加载时报告能力错误，
  不能静默让图片消失。URL尚未就绪时可保留上一帧图片。
- 三维/变形阶段恢复原生，严格屏幕层级不生效。连续变形、国际日期变更线、
  多世界地图、容器缩放和高DPI变更未专项验收。
- 私有collection.ready备份纹理方案没有改动，但其与实验的billboard.show接管、
  备份parent根对象及图片revision如何协作尚未验证，不得宣称刷新无闪烁已兼容业务。

## 下一阶段正式接口建议

建议先正式化能力契约和拾取入口，再评估渲染后端。双Viewer方案保留为正确性参照，
在性能与外部实体所有权问题解决前，不建议作为默认实现发布。

候选接口（设计建议，尚未发布）：

```ts
ordering: {
  mode: "native" | "strict-2d",
  unsupported: "error" | "native",
}

// BaseOverlayOptions可选扩展，未启用ordering的旧调用方保持原行为
layerOrder?: number
pickPriority?: number // 复用已有字段
orderIndex?: number

setOverlayOrder(id, { layerOrder, pickPriority, orderIndex })
attachOrderedEntity(entity, { root, layerOrder, pickPriority, orderIndex }) // 返回解绑函数
pickOverlays(screenPosition) // 与真实显示共用排序/投影，说明是否完整与能力降级
onOverlayClick(event) // 每次物理点击一个协调入口，顶层根对象去重
```

要求：

1. Viewer级共享管理器，服务/Draw/Mark各持有令牌；外部Entity解绑不删除实体，
   不破坏原集合归属。正式attach不能简单复用此实验的集合迁移。
2. 所有不支持特性应在注册/切换时报告能力状态；三维显式native降级，
   不让“strict-2d已开启”被误解为三维也有严格层级。
3. 每次物理点击只由协调器分发；旧OverlayService与业务设备选择器独立handler要收敛，
   否则本实验的单入口保证不能传递给业务。
4. 明确同层可见排序与pickPriority一致；orderIndex在状态、增量更新、异步图片和刷新中保持输入来源，
   候选只排序一次，再给InfoWindowChain生成卡片及相同索引回调。
5. 图片revision与ready备份纹理配合。保留旧图直到新图真实可用，复合根去重；
   原生显示/命中与合成显示/命中不能同时出现。
6. 正式导出须经过 overlay/index → services/index → src/index，
   适配器及CesiumOverlayService继续返回原Entity。
7. 性能门槛应含真实轨迹更新、范围特效、设备图片刷新、100/500/1000设备，
   分别测试静态、拖动、缩放、长时间运行和完整拾取；不能只测排序函数。

## 业务最小接入与契约验收计划

本阶段未执行业务接入，以下仅为下一阶段计划：

- 业务hooks只传层级/顺序与原业务数据；图标、绘制区域、范围和直接add的轨迹注册到组件协调器，
  业务不维护Canvas/屏幕命中。移除无人机单独DOM镜像时同时补上飞手，防止重复显示。
- 在线来源继续 `candidate = device.online ?? device.status ?? 0`，
  只有 `Number(candidate) === 1` 在线；组件不写死状态枚举、不改业务兜底顺序。
- 保留原坐标/高度、轨迹GLSL、区域及范围zIndex、CallbackProperty及特效规则。
  不用抬高坐标伪造顺序，不把自定义MaterialProperty任意转换成Canvas。
- useLargeScreenDeviceRenderer保持icon和名称缓存；同步状态/图片与setOverlayOrder；
  对deviceBillboardImageUpdater的备份纹理建立相同逻辑根和revision验证。
- useLargeScreenDeviceSelector仅调用组件统一拾取，按deviceNo保持现有去重语义；
  保留必要DOM范围语义但避免独立LEFT_CLICK再次分发。
- 以同一份排好序的候选生成卡片和回调，不分别排序两个数组。
- 验收用例令 `id`、`deviceId`、`deviceNo`、`registrationId` 各不相同。
  记录选择卡片→详情/反制/光电操作的原对象与请求参数，逐字段比对修改前后取值和来源。
  包含online=0而status=1、online缺失、字符串"1"、其他值、异步更新与刷新重建。
  不添加id/fileId等猜测映射。业务请求、校验和提交条件本阶段均未改动。

未执行：业务端到端请求验证、真实服务器产品图、真实雷达/反制/光电特效、
多服务真实画面、旧选择/编辑/高亮与分层同时运行、触屏/其他浏览器、
真实地形/3DTiles、完整三维场景和规模性能验收。

## 校验与前端规范试点反馈

规则版本：0.0.1；触发：自动（Vue/TypeScript改动）；同时使用vue技能。

- 应用ACTIVE MUST：FCS-007、011、013、019、021～027、030、036。
  GUIDANCE：FCS-014；FCS-028/032未涉及依赖或全局状态库新增。
- 本地既有命令：`pnpm type-check`、`pnpm build`、`pnpm test`（Vitest）。
  本仓库package.json没有lint/format脚本，未新增工具/依赖或改检查配置。
- 已执行：`pnpm exec vitest run tests/ExperimentalOrderingSession.test.ts tests/OverlayPickResolver.test.ts tests/OverlayServiceLifecycle.test.ts`
  ——点击修正后3文件16测试通过；覆盖交互资格独立于显示层级、三类选择及退出、
  空白/隐藏、排序、多session所有权/单点击、24项、销毁后重建、旧解析器和生命周期。
- 已执行：`pnpm type-check`通过；`pnpm build`通过（库模式，不等于独立HTML静态发布验证）。
- 未执行：全量测试、docs:build、dist、build:plugin；本次使用相关测试与真实dev入口，
  未改文档站/构建脚本，不把这些命令当视觉验证。
- 可访问名称：本次所有控制按钮、候选卡片、InfoWindow确认按钮都有可见中文文字；
  实际可访问树已验证名称落在按钮上；状态反馈使用aria-live。
- 冲突：无。新增文件按现行职责放置；不执行PENDING规则、不扩大存量格式整改。
- 存量规范债务：已有页面工程状态文案不属于本次触及范围，未顺手更改。
- PENDING：命名、块顺序等未决规则仅参考既有习惯，不提升为强制要求；本次无需澄清。

2026-12-01恢复后重新执行上述相关测试（13项）、type-check、build及git diff --check，全部通过。
git仅提示原有App.vue行尾转换提醒，未执行格式修复。初次类型检查曾发现
HTMLImageElement构造器类型和viewer.container类型不匹配，现已用ConstantProperty及明确HTMLElement修复，
不把中间失败记为最终通过之外的未解决问题。

本轮最终校验：上述相关测试16项、`pnpm type-check`、`pnpm build`、`git diff --check`通过。
构建为库模式，实验入口没有新增公共导出。未执行项及原因沿用上列范围；
本轮未重测名称/异步图片更新，沿用此前证据，不将其列为本轮通过项。
FCS-036 本轮新增的区域/范围/轨迹选择、退出、设备移至范围及移除场景按钮
均有可见中文名称；选择状态使用 aria-pressed，实际可访问树显示切换状态，反馈继续 aria-live。
本轮只修改 ExperimentalOrderingScene.ts、OrderingApp.vue、fixtures.ts、对应测试、
本说明和新增 evidence；ExperimentalIconPlane.ts、正式 DrawService、OverlayService、
业务仓库及原有他人改动未改。
