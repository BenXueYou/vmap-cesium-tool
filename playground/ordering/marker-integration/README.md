# 04：Marker 公共分层接入

2026-12-07，仅完成票据04。前置01—03状态及提交 cb23fe4 / a22a73e / a9f8a8c 已核对；父规格和05—18未修改。复用03的单辅助Viewer、十槽位合成、alpha命中和01生命周期登记，没有另建Point排序入口。目录职责保持：实体仍在entities，协调/副本捕获/渲染实例隔离在overlay/ordering，公共流程测试在tests，浏览器夹具和证据在本目录。

## 复现

```powershell
pnpm exec vite --config playground/ordering/marker-integration/vite.config.mjs
node scripts/verify-marker-integration.mjs "C:/Users/pengxueyou/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright" "C:/Program Files/Google/Chrome/Application/chrome.exe"
pnpm exec vitest run tests/OverlayServiceLayerOrder.test.ts
pnpm exec vue-tsc --noEmit -p playground/ordering/marker-integration/tsconfig.json
```

[机器结果](evidence/results.json)记录环境、实际加载源码哈希、公共状态、候选、回调、屏幕PNG读取的像素与失败回滚结果。Chrome158、Cesium1.134.1、640×480、DPR1、二维默认投影、平坦椭球。PNG为实际页面截图；像素期望为独立source-over数值，不是排序数组或Canvas存在性断言。

## 实现与公共能力

Marker通过原 `OverlayService.addMarker` 返回原Marker实例。仅提供合法layerOrder即可自动接入，不需要ordering。Point填充和描边作为一个Cesium屏幕字形放在**槽位0**；同层Rectangle边框仍在槽位1，高于所有槽位0字形。同槽位视觉按orderIndex及稳定登记顺序，pickPriority不参与显示。未拆开Point填充/描边以免改变原生点的尺寸、抗锯齿和描边语义。

源Entity、PointGraphics、Property和集合保持原样；副本使用clone，同一逻辑时间捕获。主场景通过公开PointPrimitive.show逐帧隔离并恢复原生实例；EntityCluster的点集合发现与03一样依赖Cesium1.134.1内部容器结构，不使用私有绘制命令，升级须重验。没有改坐标、高度、默认值、可点击条件或高亮实现。

准备/合成成功后整体提交像素、有效顺序和命中。Point样式/位置准备或合成失败时恢复最近提交的源Graphics属性、位置Property和show，以及旧画面/命中/有效顺序；保留原Graphics对象。回滚使在途准备失效，避免迟到的新快照覆盖旧版本。有效顺序更新或后续源更新可以重试。

`getOrdering().getStatus()`：创建及更新准备中为preparing，完成为active；失败有draw-failed/prepare-failed原因、configured/effective以及分项保证；额外Graphics为extra-graphics，外部集合移除为source-removed。新对象已提交快照的状态hitCompleteness为complete；混合公共拾取的completeness继续保守为native-limited，不宣称旧对象原生命中完整。

点击资格沿用原逻辑：显式selectable优先，否则按提供onClick或clickHighlight的既有规则推导（包括显式clickHighlight:false）；layerOrder不增加资格。hover仍取hoverHighlight。interaction.enabled及组白名单保持；新候选不受组priority抢占。新候选按layerOrder降序、pickPriority降序、orderIndex升序返回根，旧候选随后，旧对象不赋层0。

## 验证

| 流程 | 证据与结论 |
| --- | --- |
| 跨层/同层、正反创建 | [Marker在上](evidence/mixed-2-false-false.png)、[在下](evidence/mixed--1-false-true.png)、[同层](evidence/mixed-0-true-false.png)；混合Marker/Icon/Rectangle，像素、候选、真实鼠标点击、根去重、选择结果及onClick通过 |
| 共享槽位 | [Rectangle边框高于Marker](evidence/shared-border-false.png)，交换创建顺序通过；中心边框0.75coverage合成期望(64,255,0)，不以排序数组代替 |
| 半透明、描边、穿透 | [半透明](evidence/alpha-half.png)中心(128,128,128)，描边青色；全透明Point无候选，显式不可交互穿透；避免原生重复合成 |
| pickPriority独立 | 同层修改后候选从Rectangle/Icon/Marker变为Marker/Rectangle/Icon，屏幕仍为黄色Marker；跨层低pickPriority Marker优先，不受组priority抢占 |
| 源与高度 | idle中root/Graphics/position引用相同、definitionChanged=0；[120,30,123]源高度123米；单元测试覆盖默认10px/2px/NONE、颜色尺寸局部更新不替换位置Property |
| 更新/命中 | [样式](evidence/style-magenta.png)、[移动](evidence/position-moved.png)、[隐藏](evidence/hidden.png)、[实例删除](evidence/instance-removed.png)；移动后旧点无Marker候选，新点实际点击选中Marker；隐藏后新点无候选；重新显示及重复删除通过 |
| 动态Property | [CallbackProperty颜色](evidence/dynamic-magenta.png)按逻辑时间改变，原Property保持；尺寸/描边/位置修改亦重捕获 |
| 原子失败 | [顺序失败](evidence/failed-order.png)、[样式位置失败](evidence/failed-style.png)；Canvas边界注入异常，旧像素/候选/顺序及源Graphics、color、position引用恢复，公共状态fallback，随后重试恢复active |
| 原有选择高亮 | [高亮](evidence/highlight.png)仍用0.95alpha与原尺寸+2；[取消](evidence/highlight-restored.png)恢复原黄色，使用公开selectionHighlight和selectOverlay/clearSelection |
| 新旧共存 | [负层新Marker高于旧Marker](evidence/legacy-false.png)，正反创建均通过，旧点pickPriority9999无法抢占；候选包含原根且没有伪造旧层 |
| 生命周期 | 每轮公共removeAllOverlays后重复创建；直接实例remove和重复remove；最终service重复destroy、Viewer销毁后attached canvas=0 |
| 参数/资格/状态 | 公共测试覆盖0、负值、非法layer无登记残留、非法更新保持旧层、默认资格与旧对象一致、interaction.enabled/group过滤、外部移除和extra-graphics原因 |

## 逐项公开属性

支持表示已在上述二维环境通过指定流程；条件支持表示值/Property保留并通过原生副本求值，未完成所有组合的像素验收。没有以这些条件覆盖父规格未完成范围。

| 属性 | 支持条件和验证 |
| --- | --- |
| position、coordSystem | 原toCartesian3/坐标转换路径不变；经纬度三元组123米、移动456米及源引用已验；Cartesian3/其他坐标系转换由既有回归覆盖，未逐坐标系浏览器验收 |
| pixelSize、color、outlineColor、outlineWidth | 支持；64→32px、黄→紫、青→绿、8→4px，描边及半透明像素已验；默认10/红/白/2不变 |
| heightReference | 条件支持；默认NONE及123米源高度已验；椭球环境CLAMP/RELATIVE及任意高度组合未逐项像素验收；非椭球地形整体fallback |
| scaleByDistance | 条件支持；NearFarScalar固定0.5缩放的真实尺寸像素已验；跨相机距离插值/组合尚未逐项验收 |
| disableDepthTestDistance | 条件支持；默认Infinity保持，显式0成功捕获且active；不同遮挡物和高度的深度视觉未逐项验收 |
| show、setVisible、update(show) | 支持，源可见性和副本/alpha命中同步；隐藏与恢复已验；父Entity show的值依原生isShowing，尚未浏览器专项验收 |
| id、metadata、layerKey | 沿用原BaseOverlay，不参与新的字段映射；返回实例、ID查询和生命周期已验，metadata/layerKey未另做浏览器专项 |
| onClick、selectable、clickHighlight、selectionHighlight | 保持原资格/选择；真实鼠标回调及公开API高亮恢复已验；各种资格缺省组合公共单测通过 |
| hoverHighlight | 沿用原hover资格和高亮内核；相关旧回归通过，未做实际hover手势验收 |
| layerOrder、pickPriority、orderIndex、interaction | 支持；公共校验/排序/资格与原子顺序更新；0/负值/非法边界、混合层/同层、反向创建、过滤和重试已验 |
| 直接Entity.point的show、translucencyByDistance、distanceDisplayCondition | 条件支持；全部PointGraphics公开属性克隆，并监控动态Property；未逐项浏览器验收这些注入属性，不静默丢弃 |
| 动态PointGraphics属性、position/availability | 条件支持，固定逻辑时间异步快照；颜色CallbackProperty已验，动态位置/availability及所有时变组合未专项验收，不承诺逐帧动画吞吐 |
| 额外Graphics、三维/变形、聚类、非椭球地形 | 不保证统一分层，公共原因和native-limited回退沿用03，额外Graphics本轮专项验证；其他模式由旧回归覆盖，不是本票浏览器验收 |

未验证：多服务真实浏览器、旧显式排序平面与新Point画布组合、实际hover/编辑手势、跨设备/DPR/投影、上下文丢失恢复、任意距离/高度/贴地组合、生产容量。InfoWindow未改动，独立窗口新契约留14；05—18未启动。源动态Property内部自身的原地状态修改无法通过保留Property引用撤回其外部闭包状态；快照失败保留最近已提交画面与命中，调用者自身闭包仍由调用者管理。

常量Property原地setValue失败亦回滚已提交值并保持原引用；ConstantPositionProperty同时保存和恢复referenceFrame，已验INERTIAL改为FIXED后失败。选中期间样式失败与clearSelection的组合已验，恢复64px黄色而非保留66px高亮样式，见[失败后取消选择](evidence/failed-selected-cleared.png)。旧显式ordering存在时Marker分派已有公共回归，仍自动进入新契约。

工程检查和双轴审查见 [REVIEW.md](REVIEW.md)；原始命令日志在本地 `.scratch/overlay-layer-order-ten-slots/evidence/04/`。
