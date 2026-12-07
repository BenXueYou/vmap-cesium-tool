# 05 双轴审查与检查

固定基线 b2c8a3ea49e364d8e133e9edf0b0c8010c4a93ec。按implement/code-review技能分别委派Standards和Spec独立代理，审查首个实施提交1c9145b及后续修复增量。

## Standards

初审P2：成功replace后回滚使用另建的Property，未恢复实际提交引用。修复为commit后同步实际image Property，并补replacementRollback像素/引用回归。

复审P2：当前Property原地setValue时，常量值快照仍是旧Property。修复为commitImage同步实际常量引用和值，补replacementRollback(true)检查sameImage、sameValue和旧紫色像素。重复常量快照代码是非阻断重构建议，避免扩大05重构范围，本票未抽取Marker路径。

最终Standards复审：未解决问题0。实际提交的image Property引用及常量值已覆盖，后续原地setValue失败恢复正确值；新增回归对应路径。重复代码保留为非阻断维护建议，无新增硬规范违反。

## Spec

初审两项P2：外部移除源Entity时延迟替换不结束；动态顺序与失败回滚缺少SVG证据。已修复collectionChanged取消detached并失效在途捕获；补真实浏览器外部移除、成功迁移、顺序发布失败及真实鼠标点击。

最终Spec复审：未解决发现0。源Entity外部移除立即结束在途替换；延迟完成后的状态与像素已有证据。动态顺序迁移、真实点击及发布失败回滚已有独立验证。成功替换后再失败保持实际Property引用。逐属性报告明确支持条件、回退及未验证范围，未发现范围蔓延。

## 工程检查

- 公共分层单文件40测试通过，相关分层/选择46测试通过。
- 最终完整pnpm test：42文件/281测试通过、13个嵌入playground套件失败，属于前置03/04已记录的node:test收集、缺依赖及项目自身问题；全仓测试未通过。
- 全仓type-check：993条既存诊断，src/和svg-integration无诊断；全仓类型检查未通过。
- SVG范围vue-tsc、库构建、生成dist声明的strict/noEmit消费者通过；tsc使用仓库已有typescript@5.8.2，不增加依赖。
- 真实浏览器最终pass=true、无pageerror、attached canvas=0；截图/来源哈希/像素/点击/状态/失败回滚见evidence/results.json。
- 用户既存.gitignore、OverlayOrdering.ts、OverlayOrdering.test.ts、vite.config.js及未跟踪内容未混入提交，未推送/发布。

未验证流程见README逐属性和限制表；没有以单测或构建替代像素及真实点击。
