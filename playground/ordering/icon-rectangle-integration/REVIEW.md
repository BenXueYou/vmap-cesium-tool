# 03 双轴审查

固定点：开工 HEAD `a22a73e7541cb3e7217df80d4d49c4aed65e06f1`。按用户要求在提交前审查暂存快照。主要命令为 `git diff --cached a22a73e -- src/core/entities/BaseOverlay.ts src/core/entities/Rectangle.ts src/core/services/overlay/OverlayService.ts src/core/services/overlay/ordering/LayerOrder.ts src/core/services/overlay/ordering/LayerGraphics.ts src/core/services/overlay/ordering/SourceInstanceMask.ts src/core/services/overlay/ordering/TenSlotOrdering.ts src/core/services/overlay/ordering/TenSlotRenderer.ts src/core/services/overlay/ordering/types.ts tests/OverlayServiceLayerOrder.test.ts playground/ordering/icon-rectangle-integration scripts/verify-icon-rectangle-integration.mjs`；后续复核也包含入口类型、两处示例类型过滤和原排序测试中本票差异。

排除用户既存 `.gitignore`、`OverlayOrdering.ts`、`OverlayOrdering.test.ts` 两行 Viewer 替身增补、`vite.config.js`、`OrderedGeometryComposite.ts` 和其余未跟踪内容。审查依据是用户全局约束、AGENTS、CONTEXT、docs/agents、ADR-0002及03票据/父规格。Standards 与 Spec 由独立子代理并行首审；后续逐轮复核，最终四项 Spec 修复另由 Standards 代理作为独立 Spec 复核。

## Standards

首次：2项P1，后续1项P2。旧对象更新 pickPriority 会因无旧会话抛错；混合 facade 图片/显隐操作错误路由新协调器；旧会话状态被覆盖且查询/订阅不一致。

修复：按登记归属分派，旧 setter 保留路径；新增 NativeOverlayPick 不给旧对象虚构层0；legacy 状态完整嵌套，查询和订阅同结构。公共回归覆盖 setter、原生旧候选、状态一致性。普通 Rectangle 的修复限定显式 layerOrder 的普通属性更新，避免旧实现 boolean/0比较导致局部材质更新清空坐标，旧路径不变。测试同文件只暂存本票差异。

最终复审：未解决0项。没有剩余明确标准违反、ADR冲突或需单列的代码异味。

## Spec

首次：6项（5项P1、1项P2）及图片就绪缺口。包括取消后仍可能提交新画面、绘制失败Promise不结束、混合候选遗漏旧对象、旧候选资格未统一、部分时变属性冻结、地形回退状态不实。

修复：提交前再次核对图片事务identity；失败明确reject；统一旧会话和原生根候选及资格；扫描全部支持属性的isConstant；结构化环境原因；URL/HTMLImage快照和像素可读性验证后等待辅助纹理就绪。真实浏览器验证取消、Canvas失败和CallbackProperty颜色，保留旧源与旧命中。

复审：4项（3项P1、1项P2）。相机拖动期间旧屏幕快照、聚类漏隔离、不完整额外Graphics检查、已生效对象回退后丢失点击。

修复：相机版本变化立刻隐藏旧输出，恢复原生和受限命中，完整新版本提交后恢复；聚类明确回退；覆盖全部17类Entity Graphics；不支持对象进入原生命中。浏览器补验相机preparing→active及未支持属性后的实际鼠标点击。

最终限定复审：未解决0项。README清楚列出未逐属性验证、多服务浏览器、旧平面组合、编辑及生产容量边界；没有将02证据代替03，也未扩大到04—18。审查代理未另跑浏览器，浏览器由实施脚本执行，最终机器结果见 `evidence/final/public-results.json`。

Standards 未解决0，Spec 未解决0。原完整功能以README的条件与未验证范围解释，不把未执行流程报告为通过。
