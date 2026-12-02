# 独立 Label 受限二维支持

后续严格图片替换实现与验收见 [IMAGE-UPDATES.md](./IMAGE-UPDATES.md)；
以下图片ready阻塞是Label专项时的历史结论，原流程仍阻塞，新增适配路径已实现。

日期：2026-12-01。本记录接续 [属性核对](./LABEL-2026-12-01.md)，
优先于其中“尚无实现/浏览器不可用”的历史结论。
[第三阶段](./PHASE3.md) 的原始兼容和性能记录保留，不回写历史统计。

## 结果与边界

设备独立名称与雷达距离/角度刻度的限定属性已有组件实现，
源 Entity、LabelGraphics、Property、图标/名称分开缓存的接口与所有权不变。
文字按调用方配置进入 billboard 平面，与图标共享排序和透明像素拾取；
同一 Entity 含 Billboard 和 Label 时先画图标再画文字；
独立名称与图标同 root 且顺序元数据相等时，名称画在自身图标上方，候选按 root 去重。
没有将设备名称合成进产品图标，没有抬高坐标或修改业务仓库。
源 Graphics.show 接管和恢复机制沿用现有管理器，Entity.show、parent、集合归属不迁移。

这不是 Cesium SDF 字形的像素复刻：Canvas 的抗锯齿、描边边缘、字距/行框与原生可有差异，
原生对照截图保留；依赖完全一致的原生文字效果时使用整场 native。
业务尚未实际接入，不宣称完整雷达、业务请求链路或生产容量通过。
原私有 collection.ready 备份流程和全量换图性能阻塞均未解除。

| 能力 | 支持和限制 |
| --- | --- |
| text / 动态文本 | 每帧求值；多行名称/倒计时、直接替换 ConstantProperty、CallbackProperty；持续动画仍须驱动帧 |
| font | 明确限定业务的 `14px sans-serif` 与 `16px sans-serif`；其他字体报错或整场回退 |
| 填充、描边 | fillColor、outlineColor、outlineWidth、FILL/OUTLINE/FILL_AND_OUTLINE，Canvas 光栅化 |
| 背景 | showBackground、backgroundColor、backgroundPadding |
| 原点、偏移、缩放 | 水平原点与 TOP/CENTER/BOTTOM、pixelOffset、scale；BASELINE 不支持 |
| 距离 | distanceDisplayCondition；二维遵循当前 Cesium 的半视锥宽度距离定义 |
| 高度和深度 | 保留源 position；heightReference 必须 NONE，eyeOffset 必须零，disableDepthTestDistance 必须显式 Infinity |
| byDistance | scaleByDistance、translucencyByDistance、pixelOffsetScaleByDistance 明确不支持 |
| 平面 | 仅 billboard 平面；同一 Entity 携带几何和 Label 不支持，独立实体可分别登记业务指定平面 |
| 三维/变形/编辑暂停 | 恢复源 Graphics.show、采用原生绘制；二维恢复时重新接管 |
| 错误 | 登记/显式更新用 capability error；运行时不支持属性/绘制错误整场回退并报告状态；修正后恢复 |

字形、背景和 alpha 按文本/样式/字体完成事件/DPR 缓存；
位置、显隐、距离、偏移、缩放不重建字形。每个当前 Label 复用一个离屏 Canvas 和 RGBA 缓存，
解绑释放引用，最后一个会话销毁移除字体监听。
单快照最多8192边长和16777216像素，超限会报告绘制错误并整场回退；
不会静默缩小字号或丢弃文本。
不增加 WebGL 场景或屏幕 Canvas；该夹具仍为三个 WebGL 上下文、两个屏幕平面 Canvas。
离屏缓存不在 DOM canvas 数量中，未测 GPU 显存或浏览器进程内存。

## 启动与操作

沿用本机已有7890服务，不重复启动；服务不存在时在组件仓库执行
`pnpm dev --host 127.0.0.1`，访问 `/playground/ordering/label.html`。
该页面是开发验收页，内部状态和统计只在此显示。

1. 默认24台设备完全同坐标，每台图标与名称分别为 Entity；半径1公里范围和13个独立刻度共存。
2. 点击图标及名称，均应返回在线奇数优先、离线偶数随后，各自按输入序的24个根。
3. “更新名称和位置”替换位置并使用 CallbackProperty 多行名称；“隐藏文字/显示文字”只改变源实体显隐。
4. “原生对照/开启分层”检查效果差异；“缩小地图”观察刻度在12000距离外隐藏。
5. “切换二维三维”往返；“飞机移至设备”中心仅飞机、透明角穿透到24设备。
6. “清空/重建”检查源实体移除和恢复；“运行自动回归”检查属性、所有权、共享会话及资源。
7. “测量有无文字成本”比较同场景隐藏/显示Label；禁止在测量时改代码或切后台。

## 真实浏览器与自动验证

可见应用内浏览器，Chrome158、Cesium1.134.1、Windows、AMD Radeon780M、DPR1。
主视口1280×720，容器缩放复验900×700；工具改变宽高不算DPR>1验证。
`evidence/label-browser-delivery-2026-12-01.json`：17/17自动检查通过，
包含独立文字strict状态、24根排序/去重、Callback/位置/scale/pixelOffset、
Entity及Graphics显隐、超出字体子集整场回退及恢复、按需绘制、
解绑源集合/parent/Graphics、第二会话释放、二维三维往返、清理。
这是浏览器真实绘制帧内的属性/状态检查，不能代替每一项像素断言。
清理实测实体70→0、登记68→0、DOM Canvas5→1、preRender监听1→0；
postRender2等为主Viewer基线，不能宣称所有引擎监听为零。

人工截图与鼠标操作：

- `label-strict-final-2026-12-01.png`：名称、距离/角度与范围/轨迹/飞机共存。
- `label-native-initial-2026-12-01.png`：原生文字对照；此图早于专项范围圈补充，字形代码一致。
- `label-updated-initial-2026-12-01.png`：名称/位置改变；后续只有测量器、字体范围检查与范围圈补充。
- `label-click24-initial-2026-12-01.txt`：图标真实点击24项，随后同一画面名称点击仍为同24项。
- `label-decoration-initial-2026-12-01.txt`：距离刻度真实点击无候选。
- `label-aircraft-initial-2026-12-01.png`、`label-transparent-initial-2026-12-01.txt`：飞机中心独占、透明角24设备。
- `label-zoomout-initial-2026-12-01.png`：缩小后雷达刻度隐藏，名称仍显示。
- `label-resize-final-2026-12-01.png`、`label-hidden-final-2026-12-01.png`：900×700重投影及源Label隐藏。
- `label-3d-final-2026-12-01.png`、`label-return2d-final-2026-12-01.png`：三维原生与返回二维；
  变形会改变相机范围，刻度仍受距离条件约束，不承诺往返保持相机缩放。

`initial` 是本轮早期证据，不覆盖第三阶段旧证据；
`label-browser-final` 较早版本的 resources.registrations 误用基准对象而显示0，
最终实际登记口径以 `label-browser-resources-final` 为准。

首轮 `label-cost-final-2026-12-01.json`
实际采样为0，是测量器按需绘制驱动不足的无效结果，不能作为通过；
保留该原始记录，后续改用 rAF 持续 requestRender。
`label-hidden-cost-final` 实际在采样结束后截图，文字已显示，不作为隐藏证据。

最终鼠标点击以 `label-click24-delivery`、`label-click-name-delivery`、
`label-aircraft-delivery`、`label-transparent-delivery`、`label-decoration-delivery` 为准，
分别为24图标、24名称、飞机独占、透明角24项、刻度不抢点。
多行名称以 `label-multiline-layout-final-2026-12-01.png` 为准；
`label-updated-final` 记录了同根名称先画被自身图标遮住第一行的中途问题，
已修正顺序并新增同根绘制次序测试，未用修改源文字偏移或高度规避。
`label-updated-native-final` 是相同偏移和字体的原生对照，Canvas字形仍非逐像素一致。

原有无独立Label的产品样例复验：InfoWindow按钮“确认选择设备1”实际响应，
区域独占1项、轨迹独占1项、范围按3/2/1三项、退出恢复24设备。
证据 `label-existing-info/area/trajectory/range-final-2026-12-01.txt`。
其中模拟checkbox的Playwright role查询未匹配实际DOM，随后使用真实可访问节点点击验证，
没有改产品控件或跳过操作。

整套兼容矩阵 `label-compatibility-final-2026-12-01.json` 共45项：
31 pass、13 unsupported、1 blocked；不支持和阻塞不算通过。
独立Label两项通过；私有ready备份在strict下仍阻塞，native对照通过。
该矩阵运行于最后同根绘制次序修正前；修正后专项17项、鼠标点击和完整205项测试通过。
最终新增源码和夹具的SHA256见 `evidence/label-manifest-2026-12-01.json`。

## 成本对照与命令

最终 `evidence/label-cost-delivery-2026-12-01.json`，1280×720/DPR1、
可见且有焦点、24图标+37独立Label+相同几何。两组顺序执行，
每组预热30绘制帧后采样5秒（300帧），只切换Label Entity.show。
原始数据保留每次平面draw（600次）和每帧所有平面draw之和（300次），
不是把单平面耗时误称整场绘制CPU；frameInterval是整帧间隔，不包含GPU完成测量。
隐藏组仍保留Label登记管理开销，不能等同于完全无Label实现。

| 热缓存条件 | 屏幕平面每帧draw CPU中位/p95/max ms | 整帧间隔中位/p95/max ms |
| --- | --- | --- |
| 隐藏37个Label | 0.4 / 0.6 / 0.9 | 16.7 / 17.6 / 19.2 |
| 显示37个Label | 0.6 / 0.9 / 1.1 | 16.7 / 17.6 / 19.0 |

两组DOM Canvas均5、登记69。早期 `label-cost-diagnostic` 与后台构建有重叠，
仅作诊断；最终采样在构建/测试结束后独立执行。
该短时间单场景数据不证明容量、长时性能、字形更新负载或统计显著差异，
不撤销第三阶段100/500/1000全量换图长帧结论。
首次字体/多行创建与冷缓存成本未单独量化。

| 校验 | 结果 |
| --- | --- |
| `pnpm test` | 通过，37文件205项，`label-test-delivery-2026-12-01.log` |
| `pnpm type-check` | 通过，`label-typecheck-verified-2026-12-01.log` |
| `pnpm build` | 通过，193模块及合并声明，`label-build-delivery-2026-12-01.log` |
| `pnpm docs:build` | 通过；最终日志见 `label-docsbuild-delivery-2026-12-01.log` |
| 公共dist声明消费者 | 通过；`label-consumer-delivery-2026-12-01.log` |
| `git diff --check` | 通过；既有App.vue行尾提醒不整改 |

声明消费者沿用 `PHASE3.md` 中已安装TypeScript5.9.3的完整命令。
中途类型检查曾指出视锥right/left可为空，已增加明确守卫，最终类型/构建通过；
早期build虽exit0但打印类型错误的日志不作为最终通过证据。

## 未执行与接入限制

真实DPR>1、其他浏览器/移动端、复杂字体/排版、真实地形/3DTiles、多世界、
上下文丢失、长时内存、任意文字规模性能未验。
业务仍只读，不执行详情、反制、光电请求；id/deviceId/deviceNo/registrationId等
参数来源及映射未改，业务请求链路未验。
不把Canvas解码或字形支持当作私有atlas ready备份已兼容。
没有改业务在线枚举、缓存键、取值兜底或范围0/10/20/30含义。

## 前端编码规范试点交付反馈

- 规则版本0.0.1；自动触发。沿用 frontend-coding-standards，专项Vue页面采用vue技能。
- ACTIVE MUST：FCS-007/011/013/019/021–027/030/036；GUIDANCE FCS-014；
  028/029/032无依赖或全局状态新增事项。
- FCS-036：专项页所有按钮均使用实际中文操作文字；动态按钮名称随显隐/分层动作变化；
  原始数据textarea关联可见label，状态aria-live；实际可访问树可见名称、禁用态已核对。
  兼容预览改名按钮有可见中文名称。未开展全站控件审计。
- 命令结果见上表；lint/format未执行：没有相关现行脚本/配置，未安装工具或改工程配置。
- `pnpm dist`、`build:plugin`未执行：无应用或插件发布范围。
- 冲突无；未触及存量债务仅保留，App.vue行尾提示未做整改。
- PENDING命名/块顺序等不提升强制，无必须澄清项。未提交、推送、发布或改依赖/版本。
