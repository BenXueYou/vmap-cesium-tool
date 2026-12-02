# 真实地图业务试点验收

**最新状态：已按用户附件调整，5项层序检查及31项浏览器流程通过。**
当前配置、证据和成本见[附件调整复验](./REQUIREMENTS-ADJUSTED-2026-12-02.md)。
[此前附件验收](./REQUIREMENTS-ACCEPTANCE-2026-12-02.md)保留为调整前失败记录。
下文为此前试点目标及旧配置的历史验证，不代表新配置性能。

日期2026-12-02；本轮模拟不代表真实业务端到端或后端控制验收。
本记录优先描述本轮组合场景，历史专项结论仍保留。

## 结论

当前具备进入**小场景、显式工厂与统一点击适配的受控真实业务最小接入**的前置条件。
真实业务接入本轮未执行。接入仍需独立授权与目标硬件/规模/验收阈值，
并先收敛独立LEFT_CLICK及DOM镜像、迁移图片updater工厂。
100台短样本与本轮固定业务UI不能作为全量上线或真实控制批准。
旧私有ready路径仍阻塞；复杂字体/真实地形等能力边界未解除。

## 已执行的业务流程

`evidence/browser-results.json`：31项检查全部通过。
`evidence/browser-final.log`：摘要、环境和性能分位数。

- 真正天地图影像与注记请求成功，实际地理画面见`real-map-spread.png`；
  使用现有配置，无新密钥，无网格替代。JSON仅保存host/status/content-type，不保存凭证URL。
- 原算法设备合成图、独立名称、雷达刻度与扫描、反制短圆弧与波纹、光电渐变扇形、
  真实GLSL和飞机/飞手SVG共同运行，effective=strict-2d且issues为空。
- 24同坐标/12在线12离线、倒序创建、状态变化候选顺序、Entity复用、
  原地Canvas失效、名称/轨迹增量、80/450ms乱序、移除重建。
- 真实鼠标点击在线优先完整24候选；卡片同索引回调；
  飞机覆盖设备只返回飞机、真实SVG透明像素处返回24设备。
- 查看穿透；区域、范围、轨迹选择各自独占，退出恢复查看。
- 可操作InfoWindow按钮构造光电详情/追踪及反制mock参数。
  选择对象四个标识不同；数值和来源均符合已核对业务分支；
  浏览器监测`/b-detect/`网络请求为0。
- native/strict、2D→3D→2D、按需绘制刷新、显隐、外部飞机解绑及恢复。
- 图片事务提交、连续两请求最新优先；新适配原业务渲染工厂后正常结束。
- 原updater在strict已接管图标后121个postRender仍保留旧图及1个备份；
  同一原updater在native完成并删除备份。阻塞对照通过不表示旧路径兼容。
- 销毁后entities0、Canvas1、preRender0、postRender2，精确恢复创建会话前Viewer基线。
  引擎基线含2个postRender监听，不能称全零。
- 浏览器没有未处理异常，主场景与辅助场景没有停止渲染。

`evidence/ownership.json`：另测外部CustomDataSource集合、parent、
BillboardGraphics、image Property和position原身份在attach/解绑后保持；
两套额外OverlayService共享同Viewer，销毁第一套后第二套图片事务仍提交，
Entity仍在源集合、主会话strict仍有效。全部销毁后再恢复Viewer基线。

`evidence/fallback.json`：另外拦截天地图请求使其不可达，
页面显示服务请求失败；点击“离线演练”后影像层为0，
同坐标24台仍可真实鼠标选择。`offline-fallback.png`只证明离线回退可操作，
不计入真实底图通过证据。

`real-map-overlap24.png`为同坐标场景，候选列表位于滚动面板下部；
数量和顺序以JSON中实际鼠标回调为证，不以截图中可见图标数量推测。
`real-map-infowindow.png`显示真实DOM演练按钮；`real-map-100.png`显示中等规模。

## 组合故障及修复

本轮实际组合回归暴露解绑时Cesium贴地折线批处理崩溃。
最小可重复入口是`runBrowser.mjs ... lifecycle`：
分散→24重叠→倒序重建→状态切换。
错误为`StaticGroundPolylinePerMaterialBatch.updateShows`读取不存在的`instance.id`，
栈经过`OverlayOrderingManager.restoreRegistration`。
原始失败栈在`lifecycle-before-fix.json`，修复后在`lifecycle-results.json`。

确认原因：镜像删除前修改Entity.show触发isShowing通知，
Cesium 1.134贴地批处理将其排入showsUpdated；
随后删除geometry但引擎仍保留该show更新，批处理读取已删除实例。
组件仅调整`restoreRegistration`：解绑直接移除镜像，暂停仍隐藏并保留镜像。
没有更改业务坐标、材质、Property或集合归属，也没有修改Cesium私有字段。
`tests/OverlayOrdering.test.ts`新增同一生命周期断言，修复前红、修复后绿。
真实组合31项及所有权检查也验证该路径。

首次透明像素实际鼠标验证曾被刚打开的InfoWindow DOM挡住，
API拾取通过但鼠标返回旧候选；修正验收步骤为先关闭窗口，并选择图标范围内透明像素。
这没有更改拾取逻辑。探索数据独立保留，不当作最终通过证据。

## 性能与实际点击延迟

环境：Windows、Chromium156、Cesium1.134.1、
AMD Radeon780M / ANGLE D3D11、视口1440×900、真实DPR1。
可见浏览器独立顺序执行，构建/测试未与帧时间采样并行。
小场景8台，中等场景100台；固定2个动态符号、一条真实GLSL轨迹、
雷达静态刻度与8段扫描、反制范围、光电61段扇形和区域保留。
100台扩大视角以容纳场景，没有删除对象或降低效果。

两组各预热1.5秒，采样5秒，每500ms运行设备缓存同步与追加轨迹点。
原始postRender整帧间隔、每次拾取函数耗时及刷新CPU全部保存。
刷新过程复用图片缓存，不是每500ms全量生成100张新Canvas。
不测GPU完成；postRender间隔不等于GPU耗时，拾取CPU也不等于用户点击延迟。

| 场景 | 帧间隔样本 | 帧间隔中位/p95/max ms | 拾取CPU中位/p95 ms | 刷新CPU中位/p95 ms |
| --- | --- | --- | --- | --- |
| 8台 | 276 | 17.7 / 21.3 / 58.0 | 0.5 / 1.3 | 0.8 / 1.2 |
| 100台 | 265 | 17.7 / 27.5 / 44.7 | 1.0 / 4.4 | 6.6 / 9.8 |

额外`evidence/click-latency.json`使用实际鼠标10次/组，
从页面pointerdown到统一候选回调完成计时，包含事件调度及窗口构建。
8台中位约12.9ms、p95/max247.7ms；100台中位约13.0ms、p95/max15.2ms。
8台首个样本247.7ms明确保留，未剔除或改称纯拾取耗时；
该采样没有专门分离冷启动原因，不能归因于某个内部函数。
每个实际点击均返回至少1个候选。两组样本量均很小，p95即最高样本。

旧PHASE3中100全量新Canvas长帧、500/1000秒级及native1000图集16384限制仍有效。
本轮不重复全量容量测试。真实DPR2/其他显卡/移动端、小时级内存和真实WebSocket网络未验。

## 未支持、未执行与接入阻塞

| 分类 | 内容 |
| --- | --- |
| 未支持 | 任意跨几何严格视觉顺序、真实地形/3DTiles/Model、复杂Label字体及BASELINE/byDistance等，仍按公共API明确回退/拒绝 |
| 未执行 | 真实业务端到端、真实设备命令/后端、权限、弹窗全部表单、锁定与告警SVG变体、飞手二维码、全部payload归一化、真实服务器产品图、Draw/Mark完整组合；不引用历史回归充作本轮E2E |
| 接入阻塞 | 原私有ready工厂原样不能在strict收敛；业务独立选择handler与无人机DOM镜像必须收敛；生产目标规模/硬件/阈值尚未提供 |
| 本机性能局限 | 帧时间和点击有长尾；无充分样本证明生产SLA，不承诺100台全量图片刷新达标 |

业务只读核对中，渲染器注释称按deviceNo缓存及移动1米才更新，
实际源码缓存键为`deviceId ?? id ?? deviceNo`、位置比较为严格数值变化。
本轮沿用实际源码，不依据注释改行为。
原业务设备名称、选择器名称和反制Modal标题的fallback不同，保持相应分支，
不统一为新的兜底规则。
这些差异只记录，不改真实业务。

## 工程验证与规范记录

最终日志位于`evidence/`：

| 校验 | 状态 |
| --- | --- |
| `pnpm test` | 通过，39文件228项，含12项业务契约及镜像删除回归 |
| `pnpm type-check` | 通过，全src/playground；现有脚本不支持更小范围 |
| `pnpm build` | 通过，194模块，合并公共声明 |
| dist声明消费者 | 通过，TypeScript5.9.3，`consumer-final.log`；只导入dist公共声明 |
| `pnpm docs:build` | 通过，`docs-final.log` |
| `git diff --check` | 通过，`diffcheck-final.log`；既有行尾提示不整改 |
| lint/format/Stylelint | 未执行：package.json及实际配置没有相关命令，没有新增工具 |
| `pnpm dist` / `build:plugin` | 未执行：独立开发入口已由实际Vite加载验证，没有应用/插件分发范围 |

前端编码规范试点交付反馈：

- 规则版本0.0.1；自动触发；同时使用Vue与diagnosing-bugs技能。
- 新装配与页面适用ACTIVE MUST FCS-007/011/013/019/021–027/030/036，
  GUIDANCE FCS-014；业务固定快照保留原算法和既有风格，仅做必要导入/类型/格式适配，
  不扩大为业务代码规范化。无新增依赖或全局产品状态。
- FCS-036检查范围：新增页面全部按钮、动态按下状态、场景为空时禁用、
  开发验收textarea可见label、aria-live状态、本地InfoWindow操作按钮，
  真实鼠标操作均可访问。既有InfoWindow的“×”关闭按钮来自组件，未进行全站可访问审计。
- 命令结果及未执行原因见表。无工程配置冲突。
- 存量债务：已有App.vue行尾提示保留；没有格式化或覆盖既有工作区成果。
  固定业务快照内继承的未使用`rendered/rangeSignature`等存量声明及既有格式如实保留，
  不把本次取样扩大为业务实现清理；新装配代码没有新增未使用绑定。
- PENDING命名/SFC顺序等规则不提升为强制，无需要澄清项。
