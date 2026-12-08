# 侦测大屏业务场景与当前实现

核对日期：2026-12-04  
业务仓库：`C:\WORKCODE\产品底座\产品\vmicro-app-detect-dashboard`  
入口：`src/pages/largeScreen/index.vue`。下文业务源码路径均相对该仓库。  
性质：当前工作区静态调用链盘点，不是运行验收，也不是未来方案。业务仓库只读使用。

## 1. 核对结论

大屏由地图态势、设备运行、实时目标、告警处置、反制、光电、媒体和统计等场景组成。主页面负责将各条链路连接起来，地图展示由业务封装、组件公开接口、直接 Cesium Entity/Primitive 和 DOM 共同实现。

当前业务 package.json 与 node_modules 中 `@xingm/vmap-cesium-toolbar` 都是 **1.1.3**；业务自身版本为 2.7.2，Cesium 为 1.134.1。检查的 vite.config.ts 未见将地图组件替换为本地 1.1.4 源码的别名。组件仓库 1.1.4 的排序试点不能当成当前大屏已接入能力，更不能推定现场部署使用哪个包。

当前不具备全大屏统一的“按传入参数严格分层”实现：区域与范围依赖贴地 zIndex，设备依赖 Billboard/Label 深度属性，无人机额外叠加 DOM 镜像，轨迹直接使用 Entity，AOA 使用普通 Primitive；点击也存在组件回调与独立 handler。

## 2. 场景总表

### 地图与基础态势

| 场景 | 触发与业务结果 | 当前实现 | 主要源码 |
| --- | --- | --- | --- |
| S01 进入大屏 | 初始化地图及工具，展示所选防区态势 | 先取设备型号，nextTick 初始化二维地图；成功回调连接 Socket、装配工具栏、Overlay 和 DrawHelper，加载设备/区域并启动轮询 | `hooks/map/useLargeScreenMapBootstrap.ts`、`@/hooks/map/useMapInit.ts` |
| S02 在线/私有底图 | 使用后端配置的地图服务 | `getMapConfigList` 读取厂商、凭证和离线地址；业务归一厂商并拼装 `baseMap/mapAuth`，调用兼容入口 `initCesium`；默认椭球地形与二维 WebMercator | `@/hooks/map/useMapInit.ts`、`useMapLocalTiles.ts` |
| S03 地点搜索与基础操作 | 搜索地点、定位、缩放、复位、测距/面积和图层控制 | 业务创建 `CesiumMapToolbar`；自行发厂商搜索请求、签名及坐标归一；测量使用工具栏回调；大屏移除工具栏全屏按钮，页头提供全屏 | `@/hooks/map/useMapToolBar.ts`、`header/ScreenHeader.vue` |
| S04 切换防区 | 地图中心、设备、区域和实时订阅切到新防区 | 关闭窗口/抽屉、定位、退订旧防区、清 AOA/实时态/轨迹，刷新设备和区域，再同步订阅；版本号防止部分异步切区流程继续执行 | `hooks/map/useLargeScreenMapScene.ts` |
| S05 更新防区中心 | 右键选点并保存当前防区中心和缩放 | 原生 pointerdown 取地球/椭球点，DOM 临时 pin 与按钮；保存时调用 `updateDefenceZone`，同步防区树、中心状态和复位位置 | `hooks/map/useDefenceZoneCenterPicker.ts` |
| S06 告警区域 | 展示侦测、预警、管控区域 | `getAreaList` → 告警等级启用状态与颜色合并 → 解析 geometryData → 圆/多边形 Entity；当前刷新/显隐重绘会先清旧区域 | `hooks/area/useLargeScreenAreaChain.ts`、`@/hooks/map/overlay/useOverlayAreaLayer.ts` |
| S07 可见性配置 | 控制区域、型号、在线/离线、各范围及 ADS-B | Vue 配置面板写 Store/页面状态，watch 触发区域或设备同步；ADS-B 使用独立可见性控制器 | `components/VisibleConfiguration.vue`、`hooks/map/useLargeScreenMapScene.ts`、`index.vue` |

### 设备与设备效果

| 场景 | 触发与业务结果 | 当前实现 | 主要源码 |
| --- | --- | --- | --- |
| S08 设备点位与名称 | 展示防区设备及在线/离线状态 | API 快照 + 默认 20 秒轮询 + 实时设备事件；Canvas 合成状态底图和产品图；组件 Icon 与独立 Label；缓存复用及位置/图片增量更新 | `hooks/device/useLargeScreenDeviceData.ts`、`useLargeScreenDeviceChain.ts`、`useLargeScreenDeviceRenderer.ts` |
| S09 单设备/重叠设备选择 | 点击一个设备进详情，多个设备先选择 | 独立 LEFT_CLICK → drillPick → 图标/名称 ID 映射到 deviceNo 去重 → 单个详情或多候选窗；候选窗另有业务排序和实时更新 | `hooks/device/useLargeScreenDeviceSelector.ts`、`hooks/infoWindow/useLargeScreenInfoWindowChain.ts` |
| S10 普通设备侦测范围 | 显示设备覆盖半径 | `detectionRange` 直接作为米制半径，按范围开关及设备类别生成虚线圆；不把直径当半径 | `hooks/device/useLargeScreenDeviceRenderer.ts` |
| S11 雷达范围与扫描 | 展示距离圈、角度刻度及工作扫描状态 | 业务直接创建贴地线/面 Entity 和 Label；每 1km 内圈、实际外边界、每 30° 刻度；静态刻度与动态扫描分开缓存；工作事件决定是否扫描 | 同上：`addRadarScan` |
| S12 反制范围与动态波纹 | 离线、在线、反制中有不同范围样式 | 以 `effectiveRange` 为半径；离线灰、在线蓝、执行中橙；贴地填充/边界和执行态扩散波纹；状态变化按签名重建对应效果 | 同上：`addCounterRangeOverlay` |
| S13 光电跟踪扇形 | 已确认追踪时展示朝向目标的扇形 | 设备与 mission 追踪关系生成目标坐标；61 段渐变扇形与边界 Entity；ENU 算方位，RAF 平滑旋转；没有确认目标时隐藏 | `index.vue` 的 `optoelectronicSectorTargets`、设备 renderer 的 `addOptoelectronicDetectionSector` |
| S14 设备实时状态 | 在线/离线、雷达模式、反制和追踪状态及时同步 | 防区 defence-event 进入页面设备分支，按 deviceId 修改缓存并重绘；轮询与实时事件有覆盖保护；雷达模式单独保存，反制名称按秒更新倒计时 | `hooks/realtime/dispatchDefenceZoneEvent.ts`、`hooks/device/useLargeScreenDeviceChain.ts`、`index.vue` |

### 实时目标与地图交互

| 场景 | 触发与业务结果 | 当前实现 | 主要源码 |
| --- | --- | --- | --- |
| S15 无人机实时图标与轨迹 | 展示任务最新位置、历史和实时轨迹 | 逐条采样 → 展示清洗/平滑 → 每 100ms 合并提交；按 mission 维护多段轨迹与 UAV 图标；历史异步补入 | `hooks/realtime/useLargeScreenRealtimeDispatcher.ts`、`hooks/trajectory/useLargeScreenTrajectoryChain.ts` |
| S16 飞手/返航点 | 展示飞手位置，缺失时展示返航点 | 遥控器位置优先，groundPosition.homePoint 兜底；按 mission 复用图标，返航点使用不同内部图案；无合法位置则移除 | `utils/resolveGroundMarkerLocation.ts`、`hooks/flyer/useLargeScreenFlyerChain.ts` |
| S17 任务聚焦与定位锁定 | 点击图标/轨迹聚焦，抽屉定位突出对应目标 | 聚焦时其他 mission 的轨迹/无人机/飞手透明度降为 0.15；再次点击取消；抽屉定位还切换锁定 SVG 尺寸并移动相机 | `hooks/trajectory/trajectoryMissionFocus.ts`、轨迹链及 UAV/Flyer 链 |
| S18 无人机/飞手详情 | 地图点击打开任务信息、追踪入口或二维码 | 组件 InfoWindow + 业务 HTML 模板；UAV 回调读取最新业务数据，飞手二维码按坐标缓存；普通窗与外部 ADS-B 窗协调互斥 | `hooks/infoWindow/useLargeScreenInfoWindowChain.ts`、`largeScreenWindowCoordinator.ts` |
| S19 AOA 无定位测向 | 展示无定位目标的设备方位扇形和射线 | 当前活动入口为 realtimeDirection；onlyWithoutTarget=true；普通 Primitive 填充/边界/射线成组准备、统一替换；每秒补绘重试 | `hooks/aoa/realtimeDeviceDirection.ts`、`largeScreenAoaOverlay.ts`、`stableAoaDirectionRenderer.ts` |
| S20 ADS-B 航空目标 | 展示民航实时飞机、航向、详情和离场 | 同一发现/停飞 Topic 中按识别类型 8 分流；按 SN 独立缓存，24px 飞机图标，courseAngle 转旋转；不进普通无人机轨迹链 | `hooks/adsb/adsBAircraft.ts`、`useLargeScreenAdsBAircraftChain.ts` |
| S21 停飞与退出 | 清除对应任务，切区/卸载不恢复旧内容 | 普通目标清 Store、待提交任务、轨迹、UAV、飞手和 AOA 关联；ADS-B 按 SN 处理离场；页面卸载编排定时器、监听、图层、Viewer 与 Socket 清理 | realtime dispatcher、trajectory chain、map bootstrap |

### 告警、控制和业务面板

| 场景 | 触发与业务结果 | 当前实现 | 主要源码 |
| --- | --- | --- | --- |
| S22 实时告警与处置 | 展示告警、声音/闪烁，支持处置与通知 | 告警入聚合态；RealTimeAlert 决定当前告警等级反馈，AlarmManager 匹配配置触发声音和 5 秒闪烁；处置与通知走业务 API | `hooks/alarm/useAlarmManager.ts`、`alarm/RealTimeAlert.vue` 及子弹窗 |
| S23 无人值守标识 | 根据告警配置展示状态 | 必须有区域且等级 1、2、3 均 enabled=true；页面还结合区域数据就绪状态；不代表设备在线或现场值守状态 | `utils/alarmConfig.ts`、`index.vue` |
| S24 单设备反制 | 查询任务、选频段/时长、启动或中止反制 | CounterDeviceModal 查询设备能力、组合和执行任务；启动传 requestId/durationSeconds/devices；中止传 taskId；设备事件反馈实际状态 | `countermeasure/CounterDeviceModal.vue`、`@/api/countermeasure/tasks.ts` |
| S25 批量反制与组合 | 多设备提交、批量停止、保存/管理频段组合 | 独立查询反制设备列表；按产品取能力及组合；启动批量任务；停止前查各设备执行任务 ID；保存组合走业务 API | `countermeasure/BatchCounterModal.vue`、组合子弹窗、`@/api/countermeasure/` |
| S26 光电追踪/抢占 | 从目标发起追踪，或打开已有追踪设备 | 先查询 mission 状态；已有任务则打开对应设备，无条件设备则提示，忙碌设备走抢占，空闲可追踪则发起任务；成功事件再同步设备和目标关系 | `index.vue`、`optoelectronics/GrabTrackingModal.vue`、`@/api/optoelectronics/index.ts` |
| S27 光电视频与 PTZ | 可见光/红外播放、方向/变倍/聚焦/光圈、停止和暂停 | 按设备请求 FLV 通道并归一；独立业务弹窗与 VideoPlayer；命令使用 deviceId/通道及速度；切换命令等待停止并用 generation 防旧结果 | `optoelectronics/OptoelectronicsAction.vue`、`PtzScreenControl.vue` |
| S28 实时视频/图片 | 从任务打开媒体并接收当前目标内容 | 各弹窗独立 SockJS/STOMP；按父页面防区范围订阅 fm-video/fm-picture，按 featureId 过滤；关闭/切换清订阅与连接 | `media/LiveVideoModal.vue`、`LivePictureModal.vue` |
| S29 抽屉/白名单/统计 | 实时任务分类、目标联动、白名单及指标展示 | 抽屉消费 mission 聚合态及统计 API；白名单弹窗校验后提交；左侧及数据统计使用业务 API + ECharts | `drawer/ScreenRightDrawer.vue`、`UavDrawerDevice.vue`、`AddWhiteListModal.vue`、`report/` |
| S30 页头/通知/下载 | 品牌、时间、语言、全屏、消息与下载进度 | Vue 页面能力；通知分页/未读/已读及消息监听；下载使用用户 Topic 和打开面板后的进度查询 | `header/ScreenHeader.vue`、`NoticeCenter.vue`、`DownloadCenter.vue` |

## 3. 实际数据链路

### 3.1 地图装配与服务

`useMapInit` 读取地图配置，业务侧保留厂商名称归一、凭证兼容和私有瓦片处理，然后通过旧 `initCesium` 接入。主配置为 SCENE2D、椭球地形、WebMercator、requestRenderMode=true。后续扫描/动画会主动请求帧，因此“开启按需渲染”不等于大屏一直停帧。

`useOverlayHelper` 为子层共享 `createOverlayRuntime`，实例化 `CesiumOverlayService`；runtime 登记实体、归一坐标、请求渲染并清理托管及附属对象。

厂商搜索仍由业务 `useMapToolBar` 维护请求、签名与 GCJ02/BD09 → WGS84 转换，失败返回空列表。它不是前一份组件方案中建议的统一 mapService 搜索入口。

### 3.2 实时通信

每个防区当前订阅 **四个**主题：

| Topic 后缀 | 当前用途 |
| --- | --- |
| uav-found-notice | 一条消息归一后产生 uav 与 flyer 事件；额外将原消息交给轨迹采样 |
| drone-stop-flying | 普通任务停飞；ADS-B 分支按 SN 离场 |
| drone-alarm | 普通目标告警聚合与告警响应 |
| defence-event | DEVICE_EVENT → 设备状态；AOA_EVENT → 测向链路 |

普通目标走 mission Store；ADS-B 在 dispatcher 提前分流。设备事件在主页面单独处理，再交设备链及反制面板。媒体弹窗还拥有独立连接，不能把页面全部通信称为单一 Socket。

### 3.3 设备快照、事件与展示

设备列表调用 `getUavList({ defenceZoneIds: [当前防区] })`，不是自动对整棵子防区逐项请求。实时订阅则可覆盖当前及子防区；这两个范围的差异是当前实现事实。

- 类别只按 categoryCode：EOD → photoelectric、JAM → jam、RAD → radar。
- 在线候选为 online ?? status ?? 0，只有 Number(candidate)===1 判在线。
- 数据归一已有自己的 deviceId/deviceNo/registrationId 兜底；这是当前业务行为，迁移时按原分支保留，不扩展到其他链路。
- renderer 图标与名称缓存键为 deviceId ?? id ?? deviceNo；点击映射/去重使用 deviceNo。缓存身份与选择身份不同。
- 图标尺寸为 40×49，BOTTOM 原点；名称独立 Label，16px sans-serif、黑色描边和半透明背景，当前偏移为 (0,24)。
- 位置按经纬度数值变化更新，不是注释中所说“至少移动 1 米”。
- 图片变化时保留旧纹理：创建 clone 备份实体，从 entityCollection.owner.clustering._billboardCollection 查底层 Billboard.ready，postRender 中等待后替换和清备份。这条路径依赖 Cesium 私有集合。
- 请求上下文防止旧防区设备响应提交；近期在线/设备事件与快照合并，避免轮询直接覆盖实时状态；雷达模式另有持续缓存。

### 3.4 重叠设备与候选窗

设备选择 handler 先 drillPick 收集命中图标/名称，以 deviceNo 去重；还保留 `[data-counter-device-no]` DOM 包围盒补充命中分支。当前 renderer 未见该 DOM 分支对应的常规设备创建路径，不将其推定为所有设备的展示机制。

选择器固定打开时的候选成员，持续读取这些 deviceNo 对应的最新设备数据，再排序：

1. 在线在离线之前。
2. 同为在线：有效 lastOnlineTime 从早到晚。
3. 同为离线：有效 lastOnlineTime 从晚到早。
4. 无有效上线时间的在同状态末尾；时间相同按打开时成员顺序。

点击卡片通过 data-device-no 找回最新设备，不依赖当前 DOM 数组索引。数据变化会更新卡片并保留横向滚动位置，选择器解绑时停止 watch/定时补绑和 DOM 监听。

这个排序是业务候选展示规则，不能当成地图像素层级保证。

### 3.5 无人机、轨迹与飞手

实时分发对每条原始定位先 ingest；100ms 调度只合并地图提交，不丢弃中间定位样本。渲染时重新读取 mission 快照，让飞手、图标和轨迹消费对应任务状态。

轨迹由 processor 和 smoothing 独立维护展示数据，当前配置启用坐标/时间校验、重复及乱序处理、水平/高度异常候选、自适应速度门限和平滑。默认每 mission 全部分段合计最多 600 点，中断阈值 90 秒。参数是当前展示配置，不代表协议或业务命令阈值。

每个有效段对应一条 Entity Polyline，positions 使用 CallbackProperty，支持追加、批量追加、裁剪和样式更新。调用 addLine 的高度偏移当前为 0；底层将渲染高度限制为非负。颜色与纹理来自标准数据，经业务自定义 GLSL 材质展示。

历史 `getDetectionRecords({ missionId })` 在已有有效实时位置后异步请求；核对任务对象身份，过滤为早于首个可靠实时样本的历史，独立清洗、独立成段后拼接，不强接历史/实时边界。

UAV 使用已提交展示位置绘制，而点击数据保留业务原始坐标。图标通过组件创建后，还叠加 `uavIconScreenLayer` DOM img，postRender 按世界坐标投影定位，以覆盖 Canvas 轨迹；保留 Billboard 用于拾取。DOM ripple 承担告警扩散动画。

飞手使用 resolveGroundMarkerLocation：合法 remote 经纬度优先，其次 groundPosition.homePoint；高度取相应 remoteHeight/home.height，无效时为 0。并非旧文档描述的“飞手高度回退 UAV 高度”。现有图标 updateIcon 成功时复用，也非注释所称每次删除重建。

### 3.6 AOA 活动路径

主页面虽然仍构造普通 Entity renderer 的 aoaOverlay，但当前 AOA 事件交给 `realtimeDirection.handleAoaEvent`，其使用 stable Primitive renderer。盘点区分“对象被构造”与“实际收到绘制事件”。

活动配置为 persistentByDevice=true、onlyWithoutTarget=true：地图仅保留无定位目标的测向。已取得目标坐标或 PAIR_UPDATE 给出合法配对坐标时，相关方向被清理并返回；主坐标用于卡片方位/距离计算，不据此给已定位 UAV 新画方向图形。

无定位观测使用设备坐标及 azimuth，绘制总张角 10° 的扇形和 1km 示意射线；默认 #FFA500，匹配目标颜色可覆盖。填充 alpha 0.22，边界 alpha 0.85。通用 overlay 中保留其他模式和距离规则，不应误认这些分支都在大屏当前活动配置中生效。

stable renderer 使用三个普通 Cesium.Primitive，分别承担填充、边界、射线，asynchronous=false、allowPicking=false、高度 0。候选先隐藏，全部 ready 才统一显示并替换；准备失败保留旧组；清理取消候选；每秒 sync 允许补绘重试。

因此 AOA 当前是展示穿透场景，不是可点击区域，也不能因为业务知道设备关系就自动推导组件组合层级。

### 3.7 反制、光电与媒体

单设备反制从 Number(deviceData.deviceId) 构造设备参数；在线、任务状态、频段和时长通过检查后，启动提交 `{ requestId, durationSeconds, devices: [{deviceId,bands}] }`。bands 是能力转换后的 centerFrequency/startFrequency/endFrequency，不只是展示文本或 index。停止提交执行任务 ID。防区由 X-Defence-Zone-Ids 头传递。

批量反制独立取设备和产品能力，当前时长初值为 30 秒，预设包含 5/10/20/30/-1；自定义范围另有校验。它不是旧组件试点中的固定“5 秒、单频段”模拟。启动用 start-batch，停止先查询各设备执行任务再提交 taskIds。设备事件决定执行反馈、图标/范围状态和倒计时。

光电任务先查询 mission 的追踪状态，再决定打开已有设备、提示无可用设备、弹抢占选择或启动。任务调用保留 deviceId、missionId、missionType 的各自来源。视频按设备查询 FLV 通道，PTZ 对方向、变倍、聚焦、光圈分别调用业务接口；切换、释放、隐藏和离开页面涉及停止命令及录制退出处理。

FM 视频/图片与光电设备直播是两类场景：前者由任务 featureId 过滤 Topic 内容，后者按光电设备和通道请求流地址，不应合并为一种“地图视频能力”。

## 4. 当前渲染与交互分工

| 对象 | 实际绘制路径 | 当前顺序/交互控制 |
| --- | --- | --- |
| 底图 | initCesium + 厂商/私有 imagery | 主 Viewer |
| 区域填充和边界 | 组件 `renderMode: entity`，业务设置附属图形 | zIndex=0；关闭地形深度测试 |
| 普通检测范围 | 组件虚线圆等实体 | 业务样式、贴地几何顺序 |
| 反制范围/波纹 | 业务直接 ellipse/polyline Entity | 状态 zIndex 10/20/30，波纹等还有局部顺序 |
| 雷达刻度/扫描 | 业务直接 Entity、组件 Label | 局部 zIndex、距离显隐；扫描 postRender 请求帧 |
| 光电扇形 | 业务直接多段 polygon/polyline | 局部 zIndex 5/6，RAF 更新 |
| 设备图标和名称 | 组件 Icon + Label、业务原地更新 | 离线 disableDepthTestDistance=0，在线 Infinity；两者共用深度属性 |
| 轨迹 | 业务直接 Entity Polyline + 自定义材质 | 原生绘制；独立 mission focus handler |
| 当前 UAV | 组件 Billboard + DOM 镜像/ripple | DOM 覆盖 Canvas，组件回调处理点击 |
| 飞手/返航点 | 组件 Billboard | 原生深度属性及业务锁定/透明度 |
| AOA | 业务普通 Primitive | 不参与拾取；成组 ready 和替换 |
| ADS-B | 组件 Billboard + InfoWindow | 独立控制器按 SN 管理；不创建航迹 |
| 中心点选取 | 原生 DOM pin/popup | pointerdown 与 postRender；独立停止传播 |
| 详情/选择窗 | 组件 InfoWindow + 业务 HTML/监听 | 窗口协调器与业务事件 |
| 告警/反制/光电等面板 | Vue/Teleport/VideoPlayer | 页面级状态和业务 API |

当前业务没有调用 createOverlayOrdering/attachOrderedEntity 来建立全局严格排序会话。部分 zIndex、深度和 DOM 叠加旨在解决局部遮挡，不能据此得出任意跨类型严格层级的结论。

## 5. 生命周期和核验边界

切防区有 zoneChangeVersion、设备刷新 context、区域 requestVersion；轨迹历史通过 mission state 对象身份拦截旧响应；AOA 候选另有取消及归属检查。这些机制分散在各业务链路，不能由其中一处存在就推定全部异步流程都受统一控制。

普通停飞经 dispatcher 删除待提交任务、清轨迹与关联图标；AOA 按 feature/mission 关联清理。ADS-B 当前明确支持 SN 离场和可见性切换；本轮未找到对其缓存公开的 clearAll 接口或防区切换显式清空调用，切区后旧缓存是否恢复需要单独运行验证，不能宣称已验证隔离。

map bootstrap 卸载编排清轨迹/AOA、停设备轮询、清设备，随后 cleanup、DrawHelper/Overlay 销毁并断开 Socket。各子模块还自行清理事件与定时器。本轮只核对存在的清理调用，不声明释放顺序、重复销毁和长期内存已经通过浏览器验收。

## 6. 不应误列为当前大屏完整场景的内容

- `hooks/map/useRangingTool.ts` 是旧高德 RangingTool 封装；本轮全 src 检索未见其他引用。当前测量入口在 Cesium 工具栏，不沿用其 DOM zIndex 规则作当前依据。
- DrawHelper 已初始化，但大屏只解构 init/destroy，未调用 addDrawCircle/addDrawPolygon。不能据封装存在就宣称大屏具备区域编辑并保存的完整业务流程。
- 图层创建函数、旧 renderer 和注释存在，不代表当前入口正在使用。
- 未在本轮发现聚合、热力、3DTiles、轨迹回放作为当前主大屏的直接业务调用；不从组件导出能力自动增补为大屏现有需求。
- `circleWaveId` 当前可见分支主要是清理；不能只按注释认定旧侦测波圈仍在持续创建。UAV 告警 ripple、反制波纹、雷达扫描属于不同效果。

## 7. 对组件需求的直接输入

| 大屏场景 | 应由组件承接的通用能力 | 继续由业务保留 |
| --- | --- | --- |
| 地图与搜索 | 地图服务、坐标、定位、服务状态、搜索结果 | 后端配置读取、防区中心保存 |
| 设备与范围 | 图片/文字/几何、增量更新、透明度、参数分层、资源提交 | 类别/在线规则、范围值、候选业务排序 |
| UAV/飞手/ADS-B | 图标位置/旋转/样式、线段追加/裁剪、交互和窗口锚点 | 报文归一、清洗平滑、mission/SN、位置来源及离场规则 |
| AOA | 通用扇形/线面描述、成组准备与替换、取消 | 只画无定位目标、方位/距离、关联及颜色规则 |
| 雷达/反制/光电效果 | 明确受支持的动态材质/动画与调度、分层、销毁 | 工作模式、执行状态、倒计时、追踪关系 |
| 点击和选择 | 统一候选、透明命中、组合去重、模式仲裁 | 设备选择器排序、业务弹窗和控制权限 |
| 切防区/卸载 | 作用域清除、取消、资源所有权、旧提交失效 | 请求/订阅防区范围、任务清理时机 |
| 告警与操作面板 | 仅通用窗口/锚点和图形效果 | 声音策略、告警处置、反制/PTZ 请求、媒体和统计 |

现有业务层直接处理的纹理 ready、附属实体、DOM 镜像和局部遮挡补丁，是新组件需要重点吸收的通用渲染复杂度。业务语义和控制请求不随之迁入组件。

## 8. 源码复核入口

以下为可点击的关键入口；上文其他源码路径可相对业务仓库定位。

- [主页面](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/pages/largeScreen/index.vue)
- [地图初始化](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/hooks/map/useMapInit.ts:365)
- [设备图形同步](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/pages/largeScreen/hooks/device/useLargeScreenDeviceRenderer.ts:583)
- [设备拾取](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/pages/largeScreen/hooks/device/useLargeScreenDeviceSelector.ts)
- [设备候选窗排序](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/pages/largeScreen/hooks/infoWindow/useLargeScreenInfoWindowChain.ts:330)
- [实时事件路由](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/pages/largeScreen/hooks/realtime/useLargeScreenRealtimeDispatcher.ts)
- [轨迹采样和提交](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/pages/largeScreen/hooks/trajectory/useLargeScreenTrajectoryChain.ts)
- [飞手和返航点来源](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/pages/largeScreen/utils/resolveGroundMarkerLocation.ts)
- [AOA 当前入口](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/pages/largeScreen/hooks/aoa/realtimeDeviceDirection.ts)
- [批量反制参数](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/pages/largeScreen/countermeasure/BatchCounterModal.vue:1011)
- [光电请求契约](C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard/src/api/optoelectronics/index.ts)

本轮未修改业务源码、组件运行时代码或现有用户改动，未登录业务页面、连接后端、发起真实控制命令、运行构建/测试或进行视觉性能验收。文档描述的是核对时的本地实现，后续代码更新需重新核对。
