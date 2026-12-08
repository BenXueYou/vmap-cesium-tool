# T09 双轴代码审查

基线：`7aafca0`（本票开始前 HEAD）。命令：`git diff 7aafca0...HEAD`；实现 `c464255`，修复 `0f50819`。Standards 与 Spec 由独立代理并行审查。既存未提交的 OverlayOrdering、对应测试、Vite、gitignore 和诊断内容未纳入本票提交。

## Standards

未发现已记录规范的硬性违反；职责仍位于原 Circle、OverlayService 和 ordering 模块，复用唯一编辑/高亮内核，未改变字段来源及默认后端。

初审发现确定 P2：细粗重建先清空原 Graphics，若成员创建同步失败，旧完整圆未保留。独立浏览器以已生效细圆、合法 `update({outlineWidth:10})` 及 EntityCollection.add 抛错复现：根只剩 Polygon 环，填充缺失，公共状态 fallback/extra-members，中心 Circle 候选丢失。

另有非阻断 Mysterious Name 建议：共同回滚仍使用 Polygon 命名，容易遗漏 Circle 分支。共同快照文件、函数、回滚入口和记录现已改为 Composite 名称，建议已处理。

复审通过：`0f50819` 恢复旧 Graphics、位置、显隐、配置和成员身份，保留原异常及非分层/Primitive 更新路径。独立重放普通/选中细圆的成员创建失败后，仍为完整 Ellipse、active、reasons=[]，中心首候选为 Circle；取消选择恢复红色基础样式。公共单文件 105 项通过，`git diff --check 7aafca0...HEAD` 通过。

最终：Standards 硬性问题 0、剩余维护建议 0；初审 P2 已修复，剩余确定正确性问题 0。

## Spec

初审发现同一 P2，违反票据“根与全部成员原子成功或保留旧状态”和父规格“校验失败或准备失败保留原完整状态”。独立浏览器以粗圆 `update({position:[],outlineWidth:1})` 复现：抛 DeveloperError 后根无 Graphics、旧填充被移除、状态 fallback/type-not-integrated，旧圆消失。异步准备/绘制回滚无法处理该同步异常。

已用公共测试先红后绿修复，并扩展真实浏览器普通/选中两种状态的合法成员创建失败与非法中心重建，共四类场景。恢复操作跳过未变化 Property 引用，避免被既有高亮跟踪器当作新的基础样式。

复审独立 Chrome 重放上述四类场景：原成员身份、完整截图字节、原生 Graphics 和活动层序均保持一致，原错误继续抛出。选中失败后取消选择恢复黄色边框、红色填充，未污染高亮基础样式缓存。未发现新增范围扩张或其他确定规格缺陷。

最终：Spec 已修复 P2 1 项，剩余确定问题 0。后端一致性、完整编辑手势和其他环境限制仍按 README 保留，不扩大本票验收范围。

最终验证：Circle 真实浏览器 63 场景通过、pageerror=0、销毁后 canvas=0；Polygon/Polyline/Marker/SVG/Label 完整浏览器回归通过。相关 7 文件/131 测试通过；完整套件 42 文件/346 测试通过，13 个既有 playground 套件加载失败。全仓类型仍 993 条既有诊断，src 和本票夹具无诊断；库构建、范围类型及生成声明消费者通过。
