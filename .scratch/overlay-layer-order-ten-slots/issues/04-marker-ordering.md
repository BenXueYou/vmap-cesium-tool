# 04 — Marker 接入统一分层

Status: resolved

Type: task

**What to build:** Marker 的 Point 在统一逻辑层与槽位模型中显示和命中，调用者不因基础点类型而使用另一套接口。

**Blocked by:** 03 — 打通 Icon 与普通 Rectangle 的公共分层闭环

**来源：** [OverlayService 统一覆盖物分层与十槽位规格](../spec.md)；覆盖 G01、G02、G03、G04、G08、G11、G12、G13、G14。

**验收条件：**

- [x] 明确 Point 的内部槽位映射并实现实际视觉层序，不能继续以现有 Point 黑名单作为不支持依据。
- [x] 验证点尺寸、颜色、描边、位置、显隐及动态变化；保留原坐标、高度与选择高亮语义。
- [x] 通过原 OverlayService 添加入口，不配置 ordering 或渲染平面，仅传合法 layerOrder 即接入；保持原返回类型及返回对象使用方式，覆盖 0、负值与非法输入无残留。
- [x] 通过公共拾取及点击验证根归一化、排序与资格独立、新旧共存和原交互资格保持；新候选不受 interaction.priority 组优先级抢占，pickPriority 不改变显示。
- [x] 位置、样式、几何或内容及顺序更新后显示与命中一致；根与全部成员原子成功或保留旧状态；显隐、删除、直接实例删除与重复清理无残留。
- [x] 真实浏览器保存本类型与 03 已支持类型混合、跨层、同层及交换创建顺序的像素和点击证据；不能仅依赖排序数组。
- [x] 按本类型公开属性逐项记录支持、条件支持及限制与验证结果；准备中、失败、回退及命中完整性经公共状态可识别，不静默忽略属性或降级；运行受影响公共流程测试及必要类型/库构建检查。

## Comments

- 2026-12-07：按用户已确认的 18 张拆分方案发布。状态表示可供代理领取，不表示已实施；有阻塞项的票据须待依赖完成后开始。讨论和实现以组件契约为范围，不预设业务场景。

## Answer

2026-12-07：04完成。仅实施Marker，未启动05—18或关闭父规格。完整属性支持条件、资格、状态、证据与未验证流程见 [04报告](../../../playground/ordering/marker-integration/README.md)、[浏览器结果](../../../playground/ordering/marker-integration/evidence/results.json)、[双轴审查](../../../playground/ordering/marker-integration/REVIEW.md)。

- Marker原公共添加入口仅传合法layerOrder自动接入，含旧显式ordering共存。Point字形（填充与描边）槽位0，复用03单辅助Viewer及Canvas合成，不改原Marker/Entity/PointGraphics/坐标高度/默认值/选择高亮与资格。
- PointPrimitive源显示隔离、Point属性动态失效、原生副本捕获；复用01登记与清理。失败恢复旧顺序、像素、命中和源Property引用/常量值/位置参考系；与原高亮内核协作还原基础样式缓存。
- 浏览器16:22:18（Asia/Shanghai）pass=true，无pageerror，实际页面截图像素、真实鼠标点击、根归一、混合Marker/Icon/Rectangle跨层/同层/反向创建、同层Rectangle边框覆盖、alpha/透明穿透、动态颜色/尺寸/位置/顺序、失败注入、选中失败再取消、新旧点共存、显隐/删除/清空重建通过；最终attached canvas=0。
- 公共单文件27测试通过；最终完整pnpm test：42套件268测试通过，13个既有嵌入playground套件失败。全仓type-check仍993条既有诊断，src和本票目录无诊断，本票范围vue-tsc通过；库构建及dist声明消费者通过。全仓检查未通过，不以构建替代流程验收；日志在本地tracker evidence/04。
- code-review审查基线a9f8a8c，两轴均发现并修复实际问题：常量Property/位置参考系回滚、高亮缓存污染、旧会话Marker分派；最终Standards/Spec未解决均0。

条件与未验证：二维默认投影、平坦椭球、640×480/DPR1、Chrome158/Cesium1.134.1范围已验，源实例发现依赖该Cesium内部容器结构，升级须重验。所有公开属性逐项列于04报告；距离/高度/贴地任意组合、多服务浏览器、旧显式平面混合像素、真实hover/编辑、跨设备/DPR/投影、上下文恢复和容量未验；动态Property为异步快照，不承诺逐帧吞吐。外部闭包自身状态不由组件回滚；非椭球地形/聚类/三维/额外Graphics维持明确回退。InfoWindow新契约留14。

提交仅含04源码、测试、夹具证据报告与票据；既有用户内容保留，不推送、不发布。
