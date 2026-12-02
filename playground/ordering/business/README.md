# 真实地图业务分层试点

日期：2026-12-02。组件仓库内的独立 playground 业务模拟；
业务仓库仅只读取样，没有业务接入、后端控制、依赖变更、发布或提交推送。
最小复现、Label、图片事务和性能旧入口全部保留。

## 启动与操作

组件仓库根目录运行 `pnpm dev --host 127.0.0.1`。

- 产品操作入口：`http://127.0.0.1:7890/playground/ordering/business.html`
- 开发验收入口：`http://127.0.0.1:7890/playground/ordering/business.html?acceptance=1`
- 端口发生变化时使用 Vite 输出的端口。浏览器自动化脚本当前固定使用7890。
- 原最小样例仍在 `/playground/ordering.html`。

先观察“分散设备”，再选择“24台同坐标重叠”并点击图标。
24台全部位于同一坐标，12在线、12离线，不是24个分散图标。
候选列表按在线优先、同状态原输入序显示；点击列表打开可操作的信息窗口。
“倒序创建重叠设备”应得到相同候选顺序。
“切换状态与反制演练”会改变首台设备状态并推进第四台设备的本地反制状态。
“飞机覆盖设备”只改变演练航迹位置，保留飞机120米高度。
飞机中心单击只响应飞机，SVG透明部分允许穿透。

查看模式中区域、范围和轨迹穿透；对应选择模式只响应相应图形，“退出选择”恢复查看。
“开始动态更新”按1秒节奏更新位置、名称及轨迹；刷新使用原缓存和原Entity。
“模拟延迟更新”使用80/450ms本地响应演示过期保护。
“原地更新产品图”操作同一Canvas并调用公共`invalidateImage`。
显隐设备触发原业务过滤及缓存移除，重新显示会创建新实体；
“清理场景”停止推送并清除对象，选择场景可重建。
二维/三维、分层开关、按需绘制和飞机登记均可操作。

所有详情、反制、光电按钮都标明“演练”，仅记录本地对象与参数。
原始参数在开发验收入口“查看本地操作参数”查看，未发送业务API请求。

## 地图与坐标

复用`playground/useMapInit.ts`和`mapServiceConfig.ts`的现有天地图配置，
使用现有凭证，不拷贝凭证进夹具/日志/文档。关闭工具栏、业务覆盖物服务和禁飞区自动加载，
再显式建立本试点自己的公共分层会话与两套OverlayService。

与业务`useMapInit.ts`一致使用二维WebMercator投影、椭球地形；
经纬度通过Cesium `fromDegrees`按WGS84定位。
夹具中心沿用playground的北京位置 `[116.391156,39.907896]`，
设备高度0、飞机120米；不提升设备或范围高度伪造层序。
这不是业务当前后端防区坐标的拷贝，固定数据和场景位置均为脱敏演练。

真实浏览器成功收到天地图影像JPG与注记PNG，画面与原始响应摘要见验收证据。
网络状态依赖当前服务；请求失败会提示刷新重试或“离线演练”。
离线模式移除影像，仅保留深色椭球及同一业务夹具，不添加网格，也不作为真实底图通过证据。
夹具资产已本地保存，离线不需要业务后端。

## 目录与数据流

| 位置 | 职责 |
| --- | --- |
| `BusinessApp.vue` / `main.ts` / `../business.html` | 独立产品页面、启动和操作状态 |
| `pilot.ts` | 装配公共会话、业务快照、统一候选到窗口链路和清理 |
| `fixtures.ts` | 脱敏数据与本地操作参数构建 |
| `imageAdapter.ts` | 图片工厂适配，复用上一轮`adaptedBusinessImageUpdater` |
| `runtimeTypes.ts` | 原业务折线层所需的最小运行时类型与关闭的调试入口 |
| `source/` | 固定业务算法快照，不依赖业务仓库运行或构建 |
| `assets/` | 实际业务状态背景、默认产品图片和fallback SVG |
| `browserChecks.mjs` / `runBrowser.mjs` | 真实浏览器回归、资源/所有权/点击测量 |
| `evidence/` / `ACCEPTANCE.md` | 原始证据、工程指标与能力结论 |

业务参考仓库：
`C:/WORKCODE/产品底座/产品/vmicro-app-detect-dashboard`。
`source-manifest.json`记录取样位置及原文件SHA256。
快照内只做本地导入、updater工厂替换、必要类型及格式调整。
`useLargeScreenDeviceData.ts`只摘取类型和纯规则，移除后端API与数据加载hook。
`aircraftIcons.ts`摘取实际飞机/飞手SVG生成器和Data URL转换。
产品图片使用该仓库的`default.png`作为固定产品图，同时保留默认SVG fallback。
没有运行真实服务端产品图片和真实后台数据源。

数据流：
固定设备数组/本地增量 → 原`renderDeviceLayer` →
原`deviceId ?? id ?? deviceNo`缓存键、imageKey身份保护 →
公共OverlayService建立原图标/Label →
公共`attachOrderedEntity`登记逻辑根及原输入索引 →
公共统一点击结果 → 同一数组的候选卡片和同索引回调 →
组件InfoWindow → 本地mock适配。
组件内部不识别在线枚举或设备业务类别。

图标原120×147状态底图+产品图Canvas合成、40×49显示、BOTTOM原点保留。
名称使用独立16px sans-serif Label，黑色轮廓4、黑色0.4背景、偏移(0,48)。
雷达保持14px文字、实际米制距离、ENU方位、12个角度刻度、8段扫描拖尾；
反制范围保持96个半周期短圆弧/执行中实线及3个动态波纹；
光电保持61段渐变扇形、原目标方位与半径约束。
范围内部zIndex0/10/20/30及5/6/31效果值不改。
`useOverlayPolylineLayer`保持CallbackProperty、增量点缓存、最多600点及高度规则；
`trajectoryTextureMaterial`保留真实白色中心虚线GLSL，演练采用texture=1。
飞机/飞手使用业务真实SVG，不使用字符圆形替代。

渲染及alpha拾取由组件公共接口负责。
facade仅截获原业务效果创建/删除以登记和解绑公共会话，不实现渲染或拾取后端。
辅助几何平面内部仍为原生pass/zIndex，不能推导任意跨几何严格顺序。

| 业务对象 | 平面 | 交互 |
| --- | --- | --- |
| 告警区域及边界 | -10 | area |
| 监控范围/雷达与光电效果 | 0 | range；刻度文字仅展示 |
| 设备与独立名称 | 10 | device，同root、在线优先及输入序 |
| 飞手 | 20 | aircraft，沿用既有点击规则 |
| 动态GLSL轨迹 | 30 | trajectory |
| 当前飞机 | 40 | aircraft，高交互优先级 |

2026-12-02按用户附件调整：告警区域、范围拆为不同几何平面，
飞手与当前飞机拆为不同图标平面。表中数值仅为相对层序，
在线高于离线仍由设备平面内部排序实现，不修改候选选择规则。
辅助场景由2个增加到3个，加主Viewer共4个WebGL上下文；
图标平面由2个增加到3个，总DOM Canvas由5个增加到7个。
前轮性能样本不代表新配置成本，复验见最新附件调整记录。

三维和变形阶段恢复原生。未知属性使用明确的整场native回退，页面显示能力状态。
不支持的Label属性、Primitive/Model/真实地形等边界继承公共API，详见
`vitepress/api/OverlayOrdering_API.md`和上轮Label/图片专项。
按需绘制时雷达/波纹仍由业务postRender持续请求帧，不能理解为有动画时也会停帧省电。

## 图片路径和后续接入点

原`useLargeScreenDeviceRenderer`的imageKey、缓存对象身份、复制Canvas、
`update/dispose`位置保留；只把updater工厂指向本试点适配器。
strict调用公共`replaceImage`；native继续原ready备份分支，模式切换取消并重放最新输入。
不写私有ready，不以图片decode或固定帧数代替绘制成功。
事务成功以`draw-submitted`为界，不保证显示器扫描或GPU完成。

旧业务updater原样在strict接管后的实际浏览器对照中，121帧后仍保留旧源图片和备份；
native对照完成并清除备份。该阻塞仍须通过工厂迁移解决。

业务独立`useLargeScreenDeviceSelector`的LEFT_CLICK和`uavIconScreenLayer`的DOM镜像
在试点中没有启动。真实接入需将这些调用点收敛到统一入口，
保留deviceNo去重和同数组索引关系；组件不能阻止未接入的任意业务handler。
业务`useOverlayAreaLayer`与选择器/InfoWindowChain仅只读核对，
本试点使用公共区域接口与简化产品窗口重建其必要调用链，没有完整复制业务UI。
没有验证飞手二维码、锁定/告警SVG变体、全部实时payload归一化、
真实权限、弹窗全部表单或后端交互。

## 参数契约边界

每台设备故意使用不同的id=1001起、deviceId=2001起、deviceNo=SN-3001起、
registrationId=REG-4001起。在线规则保持`candidate = online ?? status ?? 0`，
只有`Number(candidate) === 1`在线。

普通设备详情只向信息窗口传递选择对象，反制详情只向Modal传对象；
没有虚构通用设备详情请求。光电详情按实际
`getOptoelectronicTaskDetails(deviceId)`构造参数。
反制固定选择实际频段`{display:"2.4GHz",index:7}`及业务默认5秒，
按`Number(device.deviceId)`构造`deviceIds`，沿用在线/执行态/整数正ID等提交检查。
光电追踪保留`deviceId`原值、missionId、missionType，
防区通过`X-Defence-Zone-Ids`头传递。
浏览器窗口真实点击和12项契约测试共同验证这些来源。

这是固定有效分支的演练，不代表频段选择、权限、用户自定义时长及完整Modal提交条件
已实现或全部验收。没有增加`fileId`映射或新兜底；疑似业务问题独立记录于验收文档。

## 可重复验证

安装依赖保持现状。项目没有Playwright依赖；自动化使用本机已经安装的Playwright与Chromium，
不安装包。先启动7890，再运行：

```powershell
node playground/ordering/business/runBrowser.mjs '<已安装Playwright的绝对路径/package.json>' '<已安装Chromium的绝对路径/chrome.exe>'
```

末尾可加`lifecycle`、`clicks`、`ownership`、`fallback`分别只跑生命周期回归、
实际鼠标延迟、外部集合与多服务所有权、底图不可达回退检查。
当前运行摘要见`evidence/*-final.log`。
该脚本会创建独立可见浏览器，验证后关闭自身浏览器，不操作已有用户浏览器。
自动化路径应按本机已安装位置提供；不依赖固定的个人运行时版本目录。

测试、类型和构建命令及本机结果见[验收记录](./ACCEPTANCE.md)。
