# 01 — 统一覆盖物根与成员登记（前置重构）

Status: resolved

Type: task

**What to build:** 创建、拾取、更新和删除通过统一的根与成员关系管理复合覆盖物，为后续排序提供接入点；本票仅做保持行为的前置重构，不提前改变显示、交互或后端选择。

**Blocked by:** None — can start immediately

**来源：** [OverlayService 统一覆盖物分层与十槽位规格](../spec.md)；覆盖 G06、G08、G14。

**验收条件：**

- [x] 覆盖物实现提供成员关系，服务统一消费；根、填充、边框、内外线等成员的发现不再散落到各调用方，不要求调用者登记私有成员。
- [x] 覆盖现有 Polygon、Circle、Rectangle、Ring 的根与成员登记、成员新增替换及解绑；拾取成员仍返回原根对象，不重复响应。
- [x] 通过原公共入口验证创建、显隐、更新、删除、直接实例删除和重复清理，原返回对象和生命周期保持一致。
- [x] 保留源 Entity、Property、MaterialProperty、集合归属及原父子关系，不靠删除重建或跨集合迁移改变生命周期。
- [x] 旧选择、hover、编辑及现有排序会话的相关回归通过；参数值、默认值、资格条件及后端选择保持原语义。

## Comments

- 2026-12-07：按用户已确认的 18 张拆分方案发布。状态表示可供代理领取，不表示已实施；有阻塞项的票据须待依赖完成后开始。讨论和实现以组件契约为范围，不预设业务场景。
- 2026-12-07：仅完成 01 的行为保持前置重构；未开始 03，未修改父规格、排序核心或 02 原型。实施及验证边界见下文。

## Answer

覆盖物通过 `getMembers()`、`getPickIds(registrationId)` 和成员变更订阅提供关系，服务统一维护实体、字符串拾取别名与已有排序会话登记。四种复合覆盖物均枚举原 Entity；Ring 内线增删、Circle/Rectangle 已有样式更新导致的成员变化会同步登记。新增成员沿用根当前排序参数，旧成员解绑；直接实例 remove/destroy 会注销服务和排序登记，重复清理安全。

服务仍按 registerOverlay 的入参 ID 清理登记；字符串拾取继续优先匹配直接根 ID，保留原 fill/border/outer 兼容结果，并覆盖同名根移除后恢复别名的情况。没有改变交互资格、排序比较、后端选择或业务字段映射。

### 验证

- TDD：公共 OverlayService 测试逐项复现 Ring 动态成员漏登记、排序会话漏新增成员、Polygon/Circle/Rectangle 成员漏登记、服务登记 ID 与 Entity ID 不同的清理问题、字符串别名碰撞问题，再实现并转绿。新增 `tests/OverlayServiceMembership.test.ts` 12 条测试；原选择测试仅补齐测试替身的成员协议。
- 最终组件套件：通过枚举根 `tests/*.test.ts` 文件传给 Vitest，41 文件、241 测试通过（包含并行工作区当时存在的 02 测试，不将其算作本票交付）。
- 全仓 `vitest run`：41 文件、241 测试通过，另 13 套件失败，均位于 `playground/vmicro-app-detect-dashboard`；主要为 node:test 文件被 Vitest 收集导致 No test suite、缺少 playwright，以及 dashboard 自身运行错误。未修改这些文件。直接 `vitest run tests` 也会按路径子串匹配 dashboard 的 `__tests__`，故组件验证使用显式根测试文件列表。
- `vue-tsc --noEmit`：退出码 2，共 993 条错误，全部位于依赖、playground 或 vite-env，`src/` 报错为 0；不宣称全仓类型检查通过。
- `npm run build`：通过，库构建和声明生成成功。
- 声明消费者：`evidence/01/consumer.ts` 使用生成的 dist 声明，经 TypeScript 5.9.3 strict/noEmit/skipLibCheck 检查通过。
- `$code-review` Standards 与 Spec 两轴审查：登记 ID 来源与别名碰撞问题已按公共回归修正；最终两轴均无剩余发现。审查基线为开工 HEAD `0282a8c163ae58cdeaf9495deaae6a7d2e34739d`，仅审查本任务文件。

本地原始命令日志保存在 `../evidence/01/`（type-check.log、build.log、tests-full.log、tests-component.log、consumer.log）；这些日志未纳入提交。

### 保持的既有行为及未验证流程

- 已观察到 Circle/Rectangle 的既有 `_isRing` 状态与 outlineWidth 判断会影响反复粗细切换；Circle Entity 粗边框的 setVisible 也与 Rectangle 实现不同。本票未修复，也未借成员登记修改默认值或重建逻辑。测试覆盖现有可执行的新增、移除路径，及 Ring 反复替换路径。
- 自动化使用真实 Cesium Entity/Property/MaterialProperty/EntityCollection，Viewer 与输入处理器为引擎边界替身；没有运行真实浏览器像素、实际 hover/编辑手势、地形、维度切换或 WebGL Primitive 渲染验收。旧 hover、编辑、排序会话由现有回归套件验证，不能替代浏览器验收。
- 本票不宣称十槽位视觉排序、Primitive 新排序能力或父规格 G06/G08/G14 全部完成。
