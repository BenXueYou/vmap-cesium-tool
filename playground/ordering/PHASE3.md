# 第三阶段：兼容与性能验收

日期：2026-12-01，Asia/Shanghai。代码基点 `ec5486f71a52007381579b78eb703296415e8048`，
叠加开始前未提交的第二阶段及白模成果。本阶段不发布、不升级版本或依赖，业务仓库只读。
不能用 HEAD 单独复现本工作区；测量源码指纹见 `evidence/phase3-*-manifest.json`。

**断线恢复续验：下文保留首次交付的历史状态；最新结论以文末“恢复后的验收”段为准。**
续验使用可见的应用内浏览器，组件源码与首次交付指纹相同；不覆盖旧证据。

## 可复现入口

已有服务：`pnpm dev --host 127.0.0.1`。

- 产品操作验证：`http://127.0.0.1:7890/playground/ordering.html`。
- 开发性能验收：`http://127.0.0.1:7890/playground/ordering/benchmark.html`。
- 开发兼容验收：`http://127.0.0.1:7890/playground/ordering/compatibility.html`。

性能入口填写代码标记，点击“运行性能矩阵”，保持前台，可随时“停止测量”。
每组独立创建 Viewer；当前默认预热3秒、采样8秒，支持1～120秒采样与停止。
导出的 JSON 保留每次 rAF 间隔、主场景 postRender 间隔、局部 CPU、拾取、长任务、
错误、资源及清理情况。取消、隐藏、渲染停止及 console.error 组不能作为正常通过。
首轮共用 Viewer 的探索已暴露原生 atlas 错误污染后续组的问题，故单独保留为失败探索。
**首次历史轮次发现浏览器当前窗口标签不是验收页，部分采样存在约1秒调度。
工具返回visibility=visible不能证明前台未节流。全部帧率数据只作探索记录，
不能据此验收目标容量；恢复后的可见前台原始数据与结论见文末。**

```powershell
node playground/ordering/summarize.mjs playground/ordering/evidence/phase3-baseline-raw.json playground/ordering/evidence/phase3-baseline-summary.md
node playground/ordering/summarize.mjs playground/ordering/evidence/phase3-white-fastpath-raw.json playground/ordering/evidence/phase3-white-fastpath-summary.md
node playground/ordering/summarize.mjs playground/ordering/evidence/phase3-reuse-refresh-background-raw.json playground/ordering/evidence/phase3-reuse-refresh-background-summary.md
```

两种后端使用相同设备尺寸、坐标分布、每秒全量新 Canvas 与状态刷新、动态位置、
相机路径及全部区域/范围/白色中心虚线 GLSL 轨迹/飞机/飞手。
100/500/1000 台分散设备各包含 static/camera/position/refresh，以及屏外静态；
24/100/500 台完全同坐标静态压力。设备使用真实120×147合成图，显示60×73.5。
**性能场景不含独立名称 Label**；Label 是单独检查的严格分层阻塞，未用合成名称冒充。
几何数量固定为一个区域、三个范围和一条动态轨迹，并非1000套范围/雷达/轨迹。

## 测量口径

- rAF 中位/p95/p99：完整应用帧调度间隔，包括更新、拾取、浏览器调度和停顿。
  不是 GPU 时间，不据此声称 GPU 完成或60fps。
- render CPU：验收监听的 preRender 到 postRender；该监听晚于分层 prepare，
  也不包括 Cesium 此前数据源更新。不能代替全帧成本。
- 图标 CPU：`OrderedIconPlane.draw` 每个平面每次调用，含投影、缓存检查与 Canvas 合成。
  每帧有两个图标平面，分位数不是两平面总成本。
- 每250ms一次拾取，包含真实 Canvas alpha 或原生 drillPick；拾取本身会影响帧时间。
  原生大量重叠 drillPick 的低样本量是阻塞成本的结果，不能隐藏。
- 回读：仅该组图像 `getImageData` 调用，区分预热及正式采样。
  静态热缓存应为0次；全量刷新每张独立 Canvas 必须重新读 alpha。
- 长任务由支持时的 PerformanceObserver 采集；资源含源 Entity/登记、DOM Canvas、
  场景事件监听。DOM Canvas 不包含离屏纹理缓存；没有把 DOM 数量当作总画布或显存。
  WeakMap/引擎 atlas/浏览器 GC 的显存回收时点尚无可靠测量。
- 同机器仍可能受系统负载、后台浏览器与远程显示影响；短采样不足以代表长稳态。
  原始数据保留长帧，没有裁掉大于1秒的停顿。

机器：AMD Ryzen 7 8745H，约28.8GiB内存，AMD Radeon 780M，
驱动32.0.11030.1；系统另有 GameViewer 虚拟显示适配器。
Chrome/158，Windows 10兼容UA，ANGLE D3D11，视口1920×855、DPR1；
Cesium1.134.1 / engine21.0.1。实际浏览器环境以每份 JSON 为准。

## 兼容矩阵与状态语义

`pass` 表示本轮实际执行并满足限定断言；`unsupported` 表示确认拒绝/整场回退，
不表示业务功能已经支持；`blocked` 为真实流程无法安全继续；`fail` 为行为不满足断言。
“未执行”与以上状态区分。最终实测明细写入同目录证据，不以历史第二阶段截图代替。

兼容入口保留真实独立 Label，不删除名称来伪造通过；
`compatibilityFixtures.ts` 的 ready updater 保留业务原算法，包括私有 collection、
备份 parent、等待备份 ready 后改原图、等待原图 ready 后删备份。
测试只在本地运行，不引用业务生产接口。

## 只读业务核对

`vmicro-app-detect-dashboard`：

- `useOverlayIconLayer.ts`：旧 Entity 返回值、直接属性修改与 Label 入口。
- `uavIconScreenLayer.ts`：只有无人机 DOM 镜像；接入统一分层需撤除重复镜像与独立点击。
- `deviceIcon.ts`：120×147状态底图、默认产品54px居中y=57；非默认产品72px、
  图片失败后默认图兜底。本轮夹具使用已保存的默认静态资源，未验服务端鉴权/CORS产品图。
- `deviceBillboardImage.ts`：私有 atlas ready 与 fallback.parent；不能用 Image.decode
  充当原生 GPU 纹理已绘制信号。
- `useLargeScreenDeviceRenderer.ts`：图标/名称独立缓存、范围0/10/20/30、
  96段短圆弧、反制3波纹、雷达8段拖尾及距离角度 Label。
- `useOverlayPolylineLayer.ts`、`trajectoryTextureMaterial.ts`：CallbackProperty、
  ArcType.NONE、非贴地及白中心GLSL继续由Cesium求值/绘制。
- `useLargeScreenDeviceSelector.ts`：独立 LEFT_CLICK、deviceNo 去重、DOM范围补拾取。

组件没有写入在线枚举。设备优先级解释继续由夹具/业务负责；
业务约定 `candidate = device.online ?? device.status ?? 0`，仅 `Number(candidate) === 1` 在线。
未修改业务缓存键、字段映射、兜底、请求、提交条件或参数来源。
详情/反制/光电请求链路未执行，后续必须以 id/deviceId/deviceNo/registrationId 各不相同数据逐字段比对。

## 本轮进行记录

1. 首次探索：共用 Viewer，原生批量换图出现 TextureAtlas 越界，随后渲染停止。
   证据 `phase3-exploration-*`；不是有效最终基准。
2. 已把基准修正为每组独立 Viewer，采集 console.error/渲染循环状态，重跑基线。
3. 新增回归先红：登记前已失败 Image 未报告；外部 Entity 解绑没有释放纹理快照。
   命令 `pnpm exec vitest run tests/OrderedIconPlane.test.ts`，3通过2失败。
   最小修复及后续绿灯结果以最终验收段为准。

## 组件修复与优化

| 文件/职责 | 变更 | 证据与限制 |
| --- | --- | --- |
| `OrderedIconPlane.ts` 图片缓存 | 完成但无像素的Image明确报告，覆盖error早于登记 | 新增回归先红后绿 |
| 同上 | 默认白色乘色跳过恒等逐像素循环及putImageData；彩色/透明乘色保留 | 白色/透明/alpha回归 |
| 同上 | 每Entity复用自己的离屏快照/context，复制前clearRect，不跨设备共享 | 复用回归先红（多创建Canvas）后绿；最终浏览器透明换图仍待补测 |
| 同上及 `OverlayOrdering.ts` | 解绑/跨图标平面时释放原平面快照和投影 | 外部Entity仍保留集合、parent和原Property |
| `OverlayOrdering.ts` 错误回退 | 运行时无像素Image回退时继续隐藏该图标，防原生atlas零尺寸终止渲染；修图后恢复 | 真实浏览器失败场景已复现并修复；解绑恢复原show/image契约 |
| `OverlayService.ts` 生命周期 | mouseleave保存具名回调，对称移除，重复销毁幂等 | 真实浏览器原残留3→0；自动多服务回归 |

没有修改业务在线枚举、坐标/高度、源材质、Layer顺序或候选数量。
未通过改变图片数量、屏蔽特效或少绘对象换取数字。

## 首次交付兼容矩阵（历史）

已完成的浏览器版本为白色快路径及失败图片/生命周期修复后、离屏快照复用前。
`phase3-compatibility-final.json`：40项，24通过、15明确不支持、1接入阻塞、0行为失败。
“final”表示当时那一轮完成，**不表示后续源码已全部浏览器复测**；
最终快照复用有自动回归，新增缩放/上下文分配检查尚未运行。

| 对象/流程 | 本轮状态 | 可复查范围 |
| --- | --- | --- |
| 真实120×147状态底图+默认产品Canvas | 通过 | string/Image/Canvas三输入均真实命中 |
| 原地Canvas清空/重绘、invalidate | 通过 | 透明清空穿透，重绘恢复；热缓存30帧+24拾取0回读 |
| 异步Image替换 | 通过 | 原Entity不变；最终复用版本仍需再验无闪 |
| 独立设备名称Label | 明确不支持 | error拒绝；native整场回退且名称保留，有截图 |
| 非零eyeOffset/alignedAxis、贴地、sizeInMeters、BASELINE、subRegion及4类distance选项 | 明确不支持 | 各自真实状态回退，不仅文档声明 |
| Point/Model | 明确不支持 | 状态检查；Model未加载网络模型 |
| 真实Circle Primitive根 | 明确不支持 | outlineWidth=4确实触发primitive，整场回退；早期夹具缺outlineWidth误走Entity已纠正并保留失败记录 |
| 动态轨迹CallbackProperty、ArcType.NONE、非贴地、白中心虚线GLSL | 通过限定样例 | 性能矩阵共存、真实画面；没有任意材质转换 |
| 半透明区域、范围0/10/20/30、96短圆弧、3波纹 | 通过源契约/实际画面 | 296个范围相关Entity；同平面仍原生pass/zIndex，不是通用任意几何排序承诺 |
| 雷达8段动态扇形 | 通过限定子集 | 保留源Property/贴地分类；完整雷达Label仍阻塞 |
| 原业务私有ready备份/native | 通过 | 120个真实postRender帧内应用图片并清备份 |
| 原业务私有ready备份/strict-2d | **接入阻塞** | 120帧后fallback与original都未ready、pending仍true，新图未应用 |
| 父子复合根、外部Entity解绑 | 通过 | 根去重、parent/源集合保留，解绑幂等 |
| 24和1000台同坐标 | 通过拾取限定断言 | 无挪动坐标，完整候选，在线偶索引在前，各组输入序 |
| 多Overlay、独立Draw+Mark同时暂停/释放 | 通过 | 一个工具结束不覆盖另一个令牌；最后结束恢复 |
| 旧默认模式 | 已实例化，历史回归通过 | 新增显式默认ordering断言已编写但本轮未再跑浏览器 |
| 显示/清空/销毁/重建 | 部分通过 | 多轮矩阵逐组销毁、登记/实体归零；旧交互样例复核；新增显隐专项未执行 |
| 二维→三维→二维、requestRenderMode | 通过限定场景 | 回退/恢复及真实命中；新增更强位置命中断言未再执行 |
| 飞机/飞手、24项点击、透明角、InfoWindow | 通过真实操作 | 中心仅飞机，角落24设备；确认按钮反馈“已选择设备1”；证据 `phase3-click-info.txt` |
| 失败Image回退及修复恢复 | 通过 | 修复前原生atlas零尺寸停止；修复后整轮继续并修图恢复 |
| 容器缩放 | 未完成 | 浏览器viewport override未改变实际1920×855；新增容器1280×720检查尚未执行 |
| DPR>1 | 未执行 | 快捷键未使DPR改变；工具仅提供宽高，没有DPR能力 |
| 上下文/离屏画布精确存活数 | 未执行 | 已记录DOM画布/事件；新增上下文分配计数尚未执行；没有强制GC或显存活跃数 |
| 真实地形/3DTiles、上下文丢失、移动端/其他浏览器、长稳态 | 未执行 | 当前椭球/Chrome本地夹具，不扩大结论 |
| 真实产品鉴权/CORS、详情/反制/光电请求参数链路 | 未执行 | 业务只读；后续不同标识字段逐值比对 |

截图 `phase3-ranges-radar.jpg` 显示范围/波纹/轨迹/飞机/飞手与24台重叠设备；
`phase3-independent-label-native.jpg` 保留独立名称并整场native回退。
这些截图来自白色快路径阶段，不能当作最终复用版图片无闪验收。

## 性能证据、改善与限制

| 数据 | 用途/有效性 |
| --- | --- |
| `phase3-exploration-raw.truncated.txt` | 初轮共Viewer失败探索，导出被截断；仅诊断片段，不能统计复算 |
| `phase3-exploration-console.json`、render-stopped截图 | 真实TextureAtlas越界及后续停止渲染证据；未声称引擎根因已修复 |
| `phase3-baseline-raw.json` | 独立Viewer36组、207381字符完整可解析；前台未证明，帧时间不作容量验收 |
| `phase3-baseline-refresh-raw.json` | 独立刷新3组对照，完整可解析；相同前台限制 |
| `phase3-white-fastpath-raw.json` | 白色快路径36组，完整可解析；后半部分约1秒调度，不能直接与基线帧率比较 |
| `phase3-reuse-refresh-background-raw.json` | 复用版刷新3组；明确后台调度限制，最终完整矩阵未执行 |
| `phase3-baseline-*-*.ts.txt` / `phase3-white-fastpath-*.ts.txt` | 对应阶段源码快照，补足HEAD包含不了的未提交成果 |

局部图标draw p95（每平面每次调用，包含少数全量刷新峰值；样本数很低）：

| 每秒全量新Canvas | 基线独立3组 | 白色快路径36组中的刷新 | 最终复用3组 |
| --- | --- | --- | --- |
| 100台 | 279.60ms | 182.20ms | 91.10ms |
| 500台 | 1536.30ms | 1225.70ms | 496.00ms |
| 1000台 | 3138.30ms | 1717.20ms | 991.20ms |

这些局部CPU说明消除冗余改写和context反复分配有价值，**不是GPU/FPS提升比例证明**。
所有图像变化仍回读alpha；最终500台刷新采样期2500次、1000台3000次，
没有少画对象。静态热缓存回读为0。
同一HTMLCanvas原地变更仍须invalidate，异步未解码仍返回旧快照。

全矩阵中strict使用3个WebGL场景+2个屏幕Canvas，总DOM Canvas为5；
清理后回到1个主Canvas，源Entity/登记/preRender监听归零，postRender回到2。
某轮morphComplete由0变1，尚未定位归属，监听清理不能全部标为通过；
兼容整轮before/after该项一致。需要后续前台复测并逐个定位新增监听。
原生鼠标监听残留已由专门回归确认并修复。
离屏Canvas回收由WeakMap/显式release和浏览器GC决定，本轮未提供显存释放时间保证。

**容量建议：暂不提供“100/500/1000台达标”的硬阈值。**
本机每秒全量新图片即使100台仍有约91ms局部峰值，500/1000台风险更高；
不建议把这类更新负载直接作为实时生产方案。尽量按真实状态/图片变化更新是后续接入策略，
不能因此改掉本轮压力基准。应先在目标机器保持验收页可见前台，确认无节流，
完整矩阵至少延长至每组30～60秒，并按真实业务图片变化率/特效数量追加场景。

## 本轮交付结论与待续

**第三阶段尚未全部验收完成，完整业务严格分层不具备直接最小替换条件。**
可复现夹具、回归、修复和原始探索数据已落地；未将明确不支持算成业务兼容。

最小后续：

1. 为独立设备名称与雷达刻度Label实现保留原特性的后端适配，或明确接受整场native，
   不能删Label或合成文字冒充原链路。
2. strict图片更新与原生私有ready备份分支分离；保留Entity、图片来源及业务过期响应检查，
   验证快速状态往返、复合根、像素无闪及回退后原生ready。当前组件不自动改业务流程。
3. 可见前台完成最终复用版36组、缩放和分配统计、真实点击画面一致性复测，
   确认DPR>1、长稳态与目标硬件/真实特效规模后再给容量。
4. 业务试接入时撤除重复无人机DOM镜像与独立设备handler，再验统一点击；
   id/deviceId/deviceNo/registrationId各异的请求链路仍需逐值验收。

继续浏览器验证时，工具在选择原生Chrome窗口步骤以“无法确认当前URL访问范围”停止。
未继续绕过，也未声称后续前台测量完成。浏览器工作需要恢复可用控制后继续。

## 最终本地校验

| 命令 | 状态 | 范围/限制 |
| --- | --- | --- |
| `pnpm test` | 通过 | 35文件198项；最终源码，包含新增缓存/错误恢复/多服务监听回归 |
| `pnpm type-check` | 通过 | src及playground，含新增未执行的浏览器缩放/分配场景 |
| `pnpm build` | 通过 | 最终库及合并声明；没有发布 |
| 已安装TypeScript消费者命令 | 通过 | `tests/fixtures/orderingConsumer.ts`、dist公共声明；命令见下 |
| `pnpm docs:build` | 通过 | 最终API文档；组件运行结论以本记录为准 |
| `git diff --check` | 通过 | 仅原有App.vue行尾提示；另对新增/未跟踪触及文件独立检查空白 |
| 原始JSON解析与汇总脚本 | 通过 | 完整基线/白色快路径/复用3组可复算；初轮截断诊断片段单独标名 |
| lint/format | 未执行 | package.json无脚本；未安装工具或改工程配置 |
| `pnpm dist`、`pnpm build:plugin` | 未执行 | 应用/插件发布流程无改动，不执行发布准备 |
| 最终浏览器复测 | 未完成 | 具体执行版本及未运行项见兼容矩阵；控制因URL范围验证停止 |

```powershell
node node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/lib/tsc.js --noEmit --strict --skipLibCheck --target esnext --module esnext --moduleResolution bundler --lib "esnext,dom" tests/fixtures/orderingConsumer.ts
```

前端编码规范试点交付反馈：

- 规则版本：0.0.1；触发：自动（Vue3/TypeScript）。
- 应用规则：ACTIVE MUST FCS-007、011、013、019、021～027、030、036；
  GUIDANCE FCS-014。无新增依赖/全局状态库，028/029/032无新增事项。
- 检查范围：新增开发验收Vue页面、测量/兼容夹具、触及的缓存/排序/服务与测试；
  只约束触及区域，未格式化原有App.vue或白模代码。
- FCS-036：新按钮有可见名称；代码标记/测量范围有label，原始数据textarea有aria-label，
  结果aria-live；Chrome真实树验证旧版40项入口及性能控件。新增容器检查没有新控件，
  最终新增场景状态尚未浏览器复核。
- 校验结果与未执行原因：见上表，不能用构建通过替代业务请求链路或未完成的浏览器验收。
- 冲突：无；存量规范债务：既有App.vue行尾提醒，仅记录。
- PENDING：命名/块顺序等沿用现有习惯，未提升为强制；无须本轮澄清。
- 其他应用技能：vue、diagnosing-bugs、computer-use；浏览器失败未绕过。

开始前已有修改完整保留；App.vue与vite.config.js的本轮前后SHA256一致。
未修改业务仓库、版本、依赖、锁文件或发布配置。未执行提交、推送或发布。

## 恢复后的验收（2026-12-01）

用户在传输断开后要求继续推进。已核对git状态、服务7890及源码指纹，
App.vue、vite.config.js、三个本轮相关组件源码均与首次交付记录相同。
既有结果没有丢失，也没有重置或清理其他工作区成果。
本次继续自动应用前端编码规范0.0.1、vue及diagnosing-bugs。

### 最终源码兼容复测

可见应用内浏览器，Chrome158内核、Radeon780M/ANGLE D3D11、
1280×720、DPR1。完整记录 `evidence/phase3-resumed-compatibility.json`：
45项，29通过、15明确不支持、1接入阻塞、0行为失败。
该轮使用最终离屏快照复用版，不再沿用中间版本的浏览器结论。

新增补齐：

- 旧默认服务不启用ordering；外部Entity显隐及按需绘制后的新位置真实命中。
- 容器缩放1280×720后，画布尺寸、投影和拾取一致。
- 观察到2121个不同2D context及2个辅助WebGL2 context分配；
  这是一整轮的累计分配数，不是存活数或显存。清理后DOM画布1个。
- 同Canvas透明清空/重绘、异步Image、错误图片恢复均在最终复用版真实运行。
- 源Entity/登记/自有preRender/事件监听清理回到基线，before/after记录一致。
- 范围/雷达最终画面 `phase3-resumed-ranges.jpg`。

独立Label仍明确不支持；私有ready备份仍在strict下阻塞，新图未提交。
没有删除Label或改变业务备份流程掩盖问题。

| 对象/流程 | 最终状态 | 实际验证/限制 |
| --- | --- | --- |
| string/Image/Canvas真实合成图、同Canvas失效、异步替换 | 通过 | 原Entity保留；不等于原私有ready备份无闪验收 |
| 热缓存、失败图片回退与恢复 | 通过 | 30帧+24拾取无回读；失败显式整场回退，修正后恢复 |
| 独立名称Label及雷达刻度Label | 明确不支持 | 独立Label的error拒绝/native整场回退；未删Label |
| Billboard非零eyeOffset/alignedAxis、贴地、米制尺寸、BASELINE、subRegion、distance四类 | 明确不支持 | 10类实际登记后显式状态回退 |
| Point/Model、真实Circle Primitive根 | 明确不支持 | 实际能力检查；未加载网络Model |
| 原生私有ready备份 | 通过/native；阻塞/strict | 各120真实帧；strict新图未提交 |
| 外部归属/解绑、复合根、多Overlay/Draw/Mark | 通过 | 原集合/parent保留；多工具令牌；清理回基线 |
| 旧默认服务 | 通过 | ordering未启用，保留旧行为 |
| 24/1000同坐标候选 | 通过限定断言 | 完整数目及优先级/输入序，没有挪坐标 |
| 范围0/10/20/30、短弧/波纹、雷达扇形、GLSL动态轨迹 | 通过限定夹具 | 保留源Property、ArcType、高度、材质；完整雷达Label仍阻塞 |
| 外部显隐、requestRenderMode位置更新 | 通过 | 新位置实际命中，隐藏不命中/恢复命中 |
| 2D→3D→2D、容器缩放1280×720 | 通过限定夹具 | 显式回退/恢复、投影与拾取一致 |
| 自有监听/登记/实体、DOM画布 | 通过限定清理 | 一主Canvas；context累计分配另记，精确存活数/显存未测 |
| 飞机/飞手、透明角、InfoWindow、清理重建 | 通过真实操作 | 最新实际操作证据见文末 |
| DPR>1、上下文丢失、真实地形/3DTiles、其他浏览器/移动端 | 未执行 | 目前工具仅有宽高，实际DPR1；无相关环境或场景 |
| 真实鉴权/CORS图片、请求标识链路、小时级稳态 | 未执行 | 业务只读；本轮最长单组30秒 |

### 同环境成对基准

新增开发入口控件：图片路径current/baseline/paired，预热/采样秒数，
可选完整36组或分层静态/刷新关键组；停止按钮继续可取消。
默认预热3秒、采样8秒，可将采样设为30秒作关键压力复测。

`baselineIconPlane.ts` 从首次优化前源码快照派生，仅调整类型导入与类名。
`textureBenchmark.ts` 只在开发页、单组采样期间替换图片texture方法，
finally恢复；绘制、拾取、排序、源Entity、材质、几何和数量保持相同。
这用于隔离图片路径优化，**不是整库旧版本回退**。新增两项自动回归验证替换范围及异常恢复。
新统计增加图片实际重建帧的draw耗时，避免高频热缓存帧把刷新尖峰掩盖在总体p95之外。
另记录焦点/可见性变化及不同context累计分配。

首轮6组成对短测 `phase3-resumed-paired-smoke.json`：可见且多数全程聚焦，
100台场景rAF中位16.7ms；500台current组曾短暂失焦，单独保留此事实。
这消除了旧轮固定约1秒调度的主要疑点，但不消除应用自身全量换图长帧。
100/500/1000台均未减少对象；500/1000台高频全量换图仍明显阻塞。

### 监听清理定位

原来的morphComplete即时清理数1，在真实再绘制两帧后归零，六组成对记录均如此。
本地Cesium `DataSources/TerrainOffsetProperty.js` 构造订阅morphComplete，
destroy移除；本次现象与Entity可视化器延后释放一致。
因此分开保留immediateCleanup、cleanupSettled及cleanup，不能把即时值1直接说成永久泄漏。
如果渲染停止，等待两帧最多2秒/帧后返回false，记录未稳定，避免挂住整个验收。

### 可见前台完整36组

原始数据 `evidence/phase3-resumed-final-raw.json`（36组、完整JSON），
可复算表 `evidence/phase3-resumed-final-summary.md`。预热3秒、每组采样8秒。
实际记录视口 **654×893、DPR1**，与前述1280×720短对照分别保存；
不能跨视口直接计算优化比例。环境为同机Chrome158/Radeon780M，16逻辑线程。
全部组记录hidden=false、unfocused=false，清理等待成功；
每组最终源Entity/登记0、DOM画布1、自有preRender0、morphComplete0。
未测显存与离屏对象精确存活数，也未强制GC。

| strict当前实现，分散 | rAF中位/p95/p99 ms | 拾取p95 ms | 限制 |
| --- | --- | --- | --- |
| 100静态 | 16.7/16.8/16.8 | 0.4 | 476个完整间隔 |
| 500静态 | 16.7/16.8/33.2 | 1.5 | 有50.1ms长帧 |
| 1000静态 | 16.7/33.4/49.9 | 2.5 | 347个完整间隔，尾部变慢 |
| 1000动态位置 | 33.4/66.8/200.2 | 3.6 | 每帧更新1000位置，27帧>50ms |
| 100每秒全量换图 | 16.7/16.8/100.1 | 0.4 | 重建draw最高160.7ms，7次重建 |
| 500每秒全量换图 | 16.8/817.4/900.9 | 1.2 | 仅43个间隔，尾分位不稳定 |
| 1000每秒全量换图 | 2335.6/2786.1/2786.1 | 2.6 | 仅2个间隔；draw最高2804.3ms |

静态/相机/位置更新/屏外/重叠各组热缓存采样回读均0；
并不表示屏外对象已剔除全部CPU成本，1000屏外仍有投影和缓存检查。
24/100/500同坐标strict静态拾取p95为0.2/0.5/1.6ms；
对应native为40.4/264.6/1006.4ms，均包含完整候选处理，不限制菜单数量。
native在此指**已启用统一ordering管理器的原生绘制后端**，
不是完全未启用ordering的旧服务性能基线；旧默认行为另有兼容断言。

**失败组：native 1000全量换图**。
真实console.error为TextureAtlas请求高度超过maximumTextureSize=16384。
即使useDefaultRenderLoop仍为true，也不能把图片加载失败后的帧数据视为正常通过；
本轮保留原始错误，不改引擎依赖、不减少图像刷新或隐藏该组。
其余35组没有采集到console.error，但不等于性能达标。

复算：

```powershell
node playground/ordering/summarize.mjs playground/ordering/evidence/phase3-resumed-final-raw.json playground/ordering/evidence/phase3-resumed-final-summary.md
```

### 30秒图片路径成对压力复测

原始数据 `evidence/phase3-resumed-paired-30s-raw.json`，
汇总 `evidence/phase3-resumed-paired-30s-summary.md`。
同机同654×893/DPR1，预热3秒、采样30秒，baseline/current相邻执行；
不是同时执行，也不是统计显著性试验。6组均无错误/隐藏，清理均稳定；
500 baseline曾失焦，其数字仅作诊断，不能计算可靠提升比例。

| 全量换图数 | 优化前重建draw中位/max ms (n) | 当前重建draw中位/max ms (n) | 结论 |
| --- | --- | --- | --- |
| 100 | 277.5/847.5 (30) | 112.3/329.3 (29) | 路径耗时降低，仍有明显长帧 |
| 500 | 1512.1/2292.6 (17，曾失焦) | 708.5/1305.6 (28) | 不能精确归因比例；当前仍严重阻塞 |
| 1000 | 2800.7/3908.9 (9) | 1442.9/2574.8 (16) | 样本少，当前仍不适合实时全量换图 |

每次图像回读观察到的不同2D context：baseline约2个、current约1个
（如100台baseline6000/3000，current2900/2900）。
这是快照复用减少额外context分配的证据，不是存活数/显存减少50%的证明。
当前与基线的完成更新次数不同，使用每次回读归一，不用总量直接计算改善。
所有图像仍按原尺寸复制并重建alpha；图片创建CPU在rAF内，独立于上表draw口径。

**容量建议**：本机100～500个缓存图标可作为下一轮限定试点的起始规模，
仍需目标机器与真实变化率验证，不能承诺60fps；
1000个动态位置的p95已明显恶化。每秒全量新图即使100个也不建议直接上线，
500/1000个存在秒级阻塞。状态/图片仅在真实变化时更新可作为未来接入方案，
但本轮未以此减少压力基准负载。多套范围/雷达、DPR>1、小时级稳态和真实业务网络仍未验。

### 最终真实点击与画面

恢复后在1280×720/DPR1真实画面操作，结束后已重置临时viewport：

- 24台相同坐标，实际仅显示顶层设备1，点击(640,345)返回24项，
  在线奇数1～23后离线偶数2～24，各自输入序；`phase3-resumed-click-24.txt`及`phase3-resumed-overlap24.jpg`。
- 飞机移至同点，点击(640,360)仅飞机；透明角(654,340)返回24设备，
  `phase3-resumed-aircraft.txt/.jpg`与`phase3-resumed-transparent.txt`。
- 设备1卡片→InfoWindow“确认选择设备1”→“已选择设备1”，
  `phase3-resumed-info.txt`；不是业务详情/反制/光电请求验收。
- 同Canvas名称修改和异步新图实际显示，`phase3-resumed-image.jpg`。
  该样例的异步解码替换不能冒充原私有ready备份无闪。
- 区域选择同点仅区域、退出恢复查看、清空后同点无对象、重建恢复，
  `phase3-resumed-area.txt`、`phase3-resumed-clear.txt`、`phase3-resumed-rebuilt.jpg`。

完整恢复轮证据均为2026-12-01，测量实现指纹见`phase3-resumed-manifest.json`。

### 最终接入判定

本轮已完成当前机器可复现的兼容矩阵、前台36组、关键30秒对照及最终交互复测，
没有把明确不支持、失败组与未执行项算成通过。
**完整业务严格分层仍不具备直接最小替换条件**：
独立名称/雷达Label、原私有ready备份、全量换图压力是具体阻塞。
下一步最小工作是为Label提供保留原特性的后端适配或接受显式整场native，
为strict提供独立可靠图片替换路径并保留native备份分支，
再按真实变化率/目标硬件验证；本轮不替业务选择这些取舍。
受限无Label、无私有ready备份的组件样例可供技术试点，
不能据此宣称业务链路、请求字段或生产容量已验收。

### 恢复轮最终校验与规范反馈

| 校验 | 状态 | 本轮实际结果 |
| --- | --- | --- |
| `pnpm test` | 通过 | 36文件200项，包含图片路径对照隔离/异常恢复；日志`phase3-resumed-test.log` |
| `pnpm type-check` | 通过 | src与playground；`phase3-resumed-typecheck.log` |
| `pnpm build` | 通过 | 192模块、库与合并声明；`phase3-resumed-build.log`，没有发布 |
| 公共声明消费者命令（见前文完整命令） | 通过 | 重新构建后的dist；`phase3-resumed-consumer.log`，exit=0 |
| `pnpm docs:build` | 通过 | 含最新公共API文档；`phase3-resumed-docsbuild.log` |
| JSON解析与汇总 | 通过 | 新36组与30秒6组完整分块保存，全部可解析并生成汇总 |
| `git diff --check`及新增文本空白检查 | 通过 | 无实际空白错误；Git行尾转换提示不改既有文件 |
| lint/format | 未执行 | 项目没有相关脚本/配置，未安装工具或改工程配置 |
| `pnpm dist`、`pnpm build:plugin` | 未执行 | 无应用/插件发布范围，不执行发布准备 |
| 全库规范迁移、DPR>1、业务请求链路 | 未执行 | 不在本轮范围或缺少对应环境；具体限制见矩阵 |

前端编码规范试点交付反馈：

- 规则版本：0.0.1；触发：自动（Vue3前端验收代码）。
- 应用规则：ACTIVE MUST FCS-007/011/013/019/021～027/030/036，
  GUIDANCE FCS-014；028/029/032无新增依赖或全局状态事项。
- 检查范围：BenchmarkApp、测量/图片路径夹具、相关测试及本阶段组件触及区域；
  未扩散格式化App.vue、Vite或白模。
- FCS-036：可见浏览器树检查代码标记、测量范围、图片路径、时长输入的关联label；
  运行/停止/导出按钮有可见名称，运行/完成的禁用状态已实际观察，
  原始数据textarea有aria-label、进度aria-live。产品候选及InfoWindow真实按钮可操作。
  其他未触及页面没有开展全站检查。
- 校验结果：见上表，失败/未执行项不写通过。兼容15项明确不支持、1阻塞，
  性能native1000换图失败，均如实保留。
- 冲突：无。存量规范债务：原有App.vue行尾转换提示，仅记录保留。
- PENDING：命名/块顺序等沿用项目现状，不提升为强制；无本轮必须澄清项。
- 其他技能：vue、diagnosing-bugs、computer-use；恢复时改用可用应用内浏览器，
  没有绕过原Chrome窗口的URL许可验证。

本轮App.vue、vite.config.js SHA256前后一致；组件三处修复源码与首次交付指纹一致。
新测量工具、测试和验收证据保存在工作区，未提交、推送或发布，未修改业务仓库。

后续独立 Label 核对及未完成验收见 `LABEL-2026-12-01.md`；该记录不改变以上最终接入判定。

独立Label后续新增受限二维支持及真实专项复验见 `LABEL-SUPPORT.md`。
第三阶段旧兼容统计和原始数据不覆盖、不回写；私有ready备份及全量换图阻塞仍然存在。

后续图片专项已提供严格后端显式事务与native ready适配夹具，
见 [IMAGE-UPDATES.md](./IMAGE-UPDATES.md)。适配native/strict已通过；
原业务未迁移流程仍blocked，业务仓库仍只读。此后续结论优先于上述“尚无严格替换路径”，
不改变历史容量失败、独立Label边界或业务请求尚未验收的结论。
