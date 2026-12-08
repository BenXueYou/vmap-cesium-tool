# T07 双轴审查

基线 `9b8cb2c`（T06），实现 `58317c5`，审查修复与补充验收 `9ad9b49`。使用 code-review 技能分别启动只读 Standards 与 Spec 审查，命令 `git diff 9b8cb2c...HEAD`；第二轮核对 `git diff 58317c5...9ad9b49` 和整体变化。工作区用户既存的 OverlayOrdering、其测试、Vite 配置及诊断文件不属于本票 diff。

## Standards

未发现硬性标准违反。保留原 Polyline 默认值、材质/坐标语义、公共返回对象和唯一编辑内核，未混入用户既存改动。

非阻断判断项：可能的 Duplicated Code。`snapshotPolyline` 与 `snapshotLabel` 共享“克隆 Graphics、保存常量值、调用实例回滚、还原引用/show”的框架。线有材质内部 Property 和顶点数组快照差异，Label 有位置参考系和字体差异；本票不为少量框架重复扩大重构。将来适配更多类型时可考虑窄的快照辅助函数。

复核：新增动态取样仅冻结辅助副本，未更改源 Property；销毁判断兼容布尔 getter 与方法，并避免恢复已销毁实例；状态保护及真实浏览器证据符合仓库要求。无新增硬性违反。

Standards：硬性违反 0，非阻断维护建议 1，阻断项 0。

## Spec

首轮 P2：Polyline 对象级状态在停止分层渲染后仍报告旧层序有效。原 `status()` 只对 Label 检查渲染环境和相机快照，Polyline 在暂停、三维或 native 模式下可能继续暴露 effective。违反票据“准备中、失败、回退及命中完整性经公共状态可识别”和父规格“区分配置已接收、视觉分层实际生效、资源准备中和回退状态”。

修复：将 Polyline 纳入快照有效性保护；公共状态测试先红后绿。真实浏览器覆盖 native/strict-2d、暂停/重复恢复、三维/二维、相机准备期间对象 effective 撤销及恢复后的像素/真实点击。原 P2 已解决。

补充动态 CallbackProperty 顶点和材质、连续更新、准备中删除时发现 `Polyline.isDestroyed` 是布尔 getter，按方法调用会使渲染循环抛错；现已修复，浏览器无 pageerror。辅助几何在固定时间取样，源 Property 保留。复核 67 项公共测试通过，未发现残留阻断问题或范围扩张。

Spec：首轮 1 项 P2，已修复；未解决 0 项。

两轴分别保留结论：Standards 阻断 0（维护建议 1），Spec 未解决 0。
