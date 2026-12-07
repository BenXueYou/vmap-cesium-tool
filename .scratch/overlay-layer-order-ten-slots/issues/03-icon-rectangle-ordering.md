# 03 — 打通 Icon 与普通 Rectangle 的公共分层闭环

Status: resolved

Type: task

**What to build:** 调用者通过原有添加入口，仅传合法 layerOrder 即让 Icon 与普通 Rectangle 自动参与统一显示、拾取及更新，得到可查询的真实能力状态；作为后续类型复用的首个完整闭环。

**Blocked by:** 01 — 统一覆盖物根与成员登记（前置重构）；02 — 验证跨类型十槽位渲染的最小可行方案

**来源：** [OverlayService 统一覆盖物分层与十槽位规格](../spec.md)；覆盖 G01、G02、G03、G06、G07、G08、G09、G11、G12、G13。

**验收条件：**

- [x] 创建 OverlayService 不传 ordering，添加对象仅传 layerOrder（含 0、负值）仍自动接入；无需配置渲染平面、子实体或内部槽位，pickPriority、orderIndex 可省略，返回类型与使用方式保持原样。
- [x] 集中校验 layerOrder 安全整数、十倍展开及加偏移 9 的安全范围；layerOrder 拒绝小数、NaN、Infinity 和溢出，pickPriority 接受有限数（含小数）且缺省 0；不静默舍入或夹紧，不留下半创建对象。
- [x] 每逻辑层共享偏移 0 至 9，Rectangle 填充 0、边框 1；内部第十级及之后钳制到 9，不丢成员或越层。同槽位视觉顺序稳定，pickPriority 不参与绘制排序。
- [x] 真实浏览器像素验证 Icon 与普通 Rectangle 的双向跨层覆盖、同层共享填充及边框、透明半透明和创建顺序交换；复用 02 方案但以本票公共入口结果为准。
- [x] 统一实际命中、根归一化、根去重及资格过滤；有效新候选按 layerOrder 降序、pickPriority 降序、orderIndex 升序，省略 orderIndex 时使用稳定登记顺序；列表、默认点击及回调消费同一候选结果，连续拾取稳定。
- [x] 核实并记录现有 selectable、点击回调、interaction.enabled、组过滤及 hover 各入口的资格映射；传入 layerOrder 不改变原资格和默认值。对已具资格新对象，interaction.priority 不抢占、不独占排除候选，同层也不能绕过 pickPriority、orderIndex。
- [x] 新地理覆盖物（含负层）高于旧地理覆盖物；有效新候选在前，无有效新候选时回到旧交互。旧对象不隐式归为层 0，旧对象及旧会话之间仍保留原 pickPriority 显示行为及交互组规则；透明像素、隐藏、不可用、展示穿透保持。InfoWindow 例外由 14 完成。
- [x] 通过原顺序更新入口完成根及成员整体迁移；先校验、准备、切换，失败保留完整旧状态，显示与拾取版本一致；修改 pickPriority 不改变新对象视觉顺序。
- [x] 通过公共状态区分配置接收、资源准备、实际生效及回退，分别说明跨层、槽位及命中完整性；错误或限制含结构化原因，未知或未接入类型不得被声称已支持。
- [x] 验证位置、图片及矩形几何/材质更新、显隐、删除、销毁与重建；复用既有图片事务和清理能力。逐项记录本票类型的公开属性支持、条件与限制。
- [x] 内部封顶若无法从已有类型构造十一级，用最小内部纯解析测试证明数值规则，不增产品测试参数，不代替公共视觉验收；相关公共行为测试、类型检查和库构建通过。

## Comments

- 2026-12-07：按用户已确认的 18 张拆分方案发布。状态表示可供代理领取，不表示已实施；有阻塞项的票据须待依赖完成后开始。讨论和实现以组件契约为范围，不预设业务场景。

## Answer

2026-12-07：完成03的 Icon / 普通 Rectangle 公共接入，在下述明确支持条件内验收。未启动04—18，未关闭或改写父规格缺口。完整实现说明、资格映射、逐属性支持/限制及尚未验证流程见 [03报告](../../../playground/ordering/icon-rectangle-integration/README.md)，[最终浏览器结果](../../../playground/ordering/icon-rectangle-integration/evidence/final/public-results.json)，[双轴审查](../../../playground/ordering/icon-rectangle-integration/REVIEW.md)。

- 创建服务无需ordering；显式合法layerOrder（零/负值）自动建立Viewer共享协调器，保留Icon/Rectangle原返回对象。校验在创建Entity前执行，安全整数、十倍加9和有限pickPriority集中校验。内部槽位封顶纯解析测试不新增产品参数。
- 接入01真实根/成员与生命周期。普通Rectangle的辅助副本填充0/边框1，Icon0，同槽位稳定，pickPriority只影响交互。源Entity/Property/MaterialProperty/集合/parent保留，不改坐标高度；普通新契约Rectangle的局部材质更新保持原Graphics和其他Property，旧路径保持。
- 单一复用辅助Viewer、关闭OIT、同一逻辑时间黑白捕获恢复alpha。裁剪快照按失效更新；静态idle捕获数不变，换图片只捕获该图标。新图准备后在preRender整体提交，命中同步；取消、输入失败和注入Canvas失败保留完整旧源、画面与命中，Promise明确结束。
- 公共候选、默认点击和回调统一；新候选按layerOrder/pickPriority/orderIndex，保留selectable等原资格，不受interaction.priority组抢占；旧候选随后且不赋层0。旧显式会话保留，图片/显隐接口按归属分派，状态通过legacy保留。
- 状态提供配置、准备、生效、回退、分项保证与结构化原因。未知类型、额外Graphics、聚类、非椭球地形、三维和未支持属性不宣称生效。相机变化先恢复原生显示和受限拾取，完整新相机快照后恢复新契约。

### 验证

- 公共TDD测试15条；数值、自动接入、候选/资格/旧兼容、清理、状态及源属性保持均通过。单文件/相关回归通过，根组件测试42文件、256测试通过。
- 真实浏览器：Icon双向跨层、正反创建；同层所有边框高于填充；alpha0/0.2/0.5/1；实际截图像素、独立source-over数值和真实鼠标点击通过。透明区域穿透；同层pickPriority不改像素；负层新图标与旧矩形共存；图片事务/取消/绘制失败、动态颜色、位置/材质/几何/显隐/删除/重建、相机及未支持属性回退点击通过。最终2026-12-07 14:28（Asia/Shanghai）结果pass=true，无pageerror，记录43个实际加载源码哈希，销毁后attached canvas=0。
- 本票范围vue-tsc、库构建及生成dist声明消费者通过。完整pnpm test：42套件/256测试通过、13嵌入playground套件失败；全仓type-check：993条既存诊断，新增诊断清零。全仓测试和类型检查没有通过。原始日志位于本地 `../evidence/03/`。
- code-review：Standards最初2项P1和1项P2、Spec两轮共10项及图片就绪缺口均修正；最终两轴未解决项0，详见独立审查记录。

### 条件与未验证流程

本轮生产像素环境是二维默认投影、平坦椭球、640×480/DPR1、Chrome158/Cesium1.134.1。渲染实例发现依赖该Cesium版本内部集合结构，但写入使用公开实例可见属性、不使用私有绘制命令；升级需重验。完整性complete只适用于新对象已提交alpha快照；混合公共列表保守返回native-limited。

公开属性保留与适配集、明确不支持属性见03报告。未逐属性浏览器验证高度/拉伸/任意材质/距离和原点组合；多服务真实浏览器、旧显式几何平面与新画布组合像素、实际hover/编辑手势、URL延迟及跨域故障、跨设备/DPR/投影、上下文恢复和生产容量未验。动态属性采用异步时间快照，不承诺逐帧吞吐。InfoWindow实现未修改，地理画布低于原窗口；本轮未做窗口浏览器回归，新增窗口契约留14。这些未验证范围没有被删除或改写为通过。

提交范围仅本票源码、测试、示例类型适配、验收夹具/证据/报告及本票；用户既存修改保留，不推送、不发布。
