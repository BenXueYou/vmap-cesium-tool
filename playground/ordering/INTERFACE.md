# 二维分层接口决策

2026-12-01；本阶段不发布、不改版本和依赖。

正式入口 `createOverlayOrdering(viewer, options)` 返回调用方自己的会话；同 Viewer
共享管理器、点击协调器、配置和渲染平面。第二个会话显式传入不同配置时报错，
不采用最后写入者覆盖；不传配置则加入已有配置。只有控制器会话可以修改 mode 和交互过滤器，
控制器销毁后按创建顺序转移。每个会话仅能更新、解绑自己的登记。

`attachOrderedEntity(entity, options)` 不移动、不删除源 Entity，不改 parent/entity.show。
二维接管 Graphics.show，几何在辅助 Viewer 内建立共享 Property 的镜像；
解绑恢复原 Property，删除镜像。外部 Entity 的集合生命周期仍由调用方负责。
接管期间更换 Graphics.show 会同步最新资格；也可调用 updateSourceVisibility；
其余属性定义变化同步镜像，共享 Property 的动态值继续由 Cesium 求值。
根对象显式 root，复合实体按根去重，禁止同一 Entity 被重复登记。

顺序是 layerOrder 降序、pickPriority 降序、orderIndex 升序，缺省 orderIndex 为登记顺序。
layerOrder 属于显式配置的平面，每个平面只能是 billboard 或 geometry。
billboard 平面保证全部顺序；geometry 平面之间保证屏幕顺序，同一 geometry 平面内部
保留 Cesium pass/zIndex，不能声称任意几何的 orderIndex 可控制视觉。
几何平面每层需要一个透明 Viewer，保留 MaterialProperty、CallbackProperty 和原高度。
这是受限、显式选择的后端，未经规模性能验收，不作为默认启用/发布依据。

交互用通用字符串 group、priority 和 enabled 表达，独立于显示层级。
查看时只启用图标组；高 interaction.priority 组命中后独占，组内返回全部根对象。
选择时控制器设置 groups 过滤器；空组表示全部穿透。业务分类只出现在样例。
pickOverlays 返回 candidates、completeness、status；不限 drillPick 数量，但原生几何拾取
仍不能保证任意重叠半透明对象完整，只有二维缓存图标候选标记 complete。
协调器只能协调接入本接口的监听，无法阻止业务独立 handler。

原调用方不传 ordering，OverlayService 的创建、选择、hover、编辑及适配器返回契约不变。
启用 ordering 的 OverlayService 用共享协调器作选择入口，hover 走相同拾取。
绘制/编辑期间通过 Viewer 级暂停令牌恢复原生、暂停协调器分发；释放后恢复。
DrawService 独立工厂/注册表、MarkService 自有 OverlayService 均不隐式移交所有权，
通过外部登记和暂停令牌接入。

能力检查拒绝未适配的 Graphics 和 Billboard 特性；unsupported:error 抛出能力错误，
unsupported:native 整个 Viewer 回退原生，避免部分对象失序。运行时属性变化也检查，
错误通过 status 暴露并回退，不在 render 回调抛异常。三维/变形明确原生降级。
纹理按图片引用/尺寸/revision 缓存 alpha，Canvas 原地变化必须 invalidateImage；
异步图片解码完成触发 requestRender，保留旧纹理直到新图可用。污染图片报告错误。
requestRender 模式下属性/镜头事件请求绘制；动态 CallbackProperty 动画仍需应用驱动帧。
