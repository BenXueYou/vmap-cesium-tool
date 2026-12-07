# 04 双轴审查与工程检查

固定基线：a9f8a8c136748b295ab49b0f549167c6fde78528（03）。首轮审查提交bc7c6bf，后续复审包含修复增量。按implement与code-review技能分别委派独立Standards/Spec代理，不合并两轴结论。

## Standards

初审P1：Graphics.clone共享ConstantProperty引用，setValue后旧快照值也改变，原子回滚不完整。修复为另存常量值，保留引用并恢复值；新增真实浏览器失败回归。

复审P1：ConstantPositionProperty.getValue返回FIXED值，回滚若沿用INERTIAL会改变位置。修复为按原referenceFrame捕获并按原frame恢复，浏览器覆盖INERTIAL→FIXED失败恢复。旧显式ordering遗漏Marker分派亦已补公共先红后绿回归。

最终复审原文：未解决发现0。已确认Marker在旧显式ordering会话下进入新适配；常量位置按原参考系捕获、恢复值及referenceFrame；常量属性回滚保留引用；高亮样式恢复暂停跟踪并还原缓存。新增公共与浏览器失败回归覆盖对应路径，最终证据pass=true（2026-12-07 16:22:18，Asia/Shanghai）。未发现新增规范硬违反或需要单列的代码异味。

## Spec

初审P1：选中后回滚高亮像素样式触发基础样式跟踪，clearSelection仍66px紫色而非64px黄色。修复由服务原高亮内核捕获基础样式，恢复时暂停跟踪并还原缓存；公开selectOverlay→样式失败→clearSelection浏览器回归通过。

复审P1：旧options.ordering存在时Marker进入旧Point黑名单。修复分派，公共测试先红后绿；未改变旧对象本身会话规则。

最终复审原文：未解决发现0。已确认Marker纳入旧ordering会话下的新契约分派，公共回归覆盖；高亮失败回滚及常量值/位置参考系回滚均有对应修复与浏览器证据，results.json pass=true。未发现新增范围蔓延。

两轴最终发现：Standards 0，Spec 0；无剩余最严重项。

## 最终检查

- 单文件公共测试27条通过；相关高亮、成员、编辑回归通过。
- 最终完整pnpm test：42文件/268测试通过，13个嵌入playground/vmicro-app-detect-dashboard套件失败，与前置记录同类问题（node:test被收集、缺依赖及项目自身错误）；全仓测试未通过。
- 最终pnpm type-check：993条既有诊断，src/及marker-integration无诊断；全仓类型检查未通过。
- 本票范围vue-tsc、pnpm build、生成dist strict/noEmit声明消费者均通过。
- 浏览器结果pass=true，源哈希/像素/点击/回滚/清理见evidence/results.json；未以构建或单测替代真实浏览器。
- 未增加依赖、未调整全仓配置；保留开工用户.gitignore、OverlayOrdering.ts、OverlayOrdering.test.ts、vite.config.js及未跟踪内容，未混入提交；没有推送或发布。
