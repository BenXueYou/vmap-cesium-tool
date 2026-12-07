# 05：SVG 公共分层与图片更新

2026-12-07，仅实施05，复用03/04十槽协调器、单辅助Viewer、alpha快照和生命周期登记。实体仍在 `src/core/entities`，协调及回滚在 `services/overlay/ordering`，公共接口测试在tests，浏览器夹具与证据在本目录。基线 b2c8a3e，前置 a9f8a8c/b2c8a3e 已核实；用户既有OverlayOrdering/配置等修改未加入提交。

## 实现

原 `OverlayService.addSvg` 返回原SVG实例。仅显式传合法layerOrder即可接入，零和负值有效，旧显式ordering存在时也走新协调器。SVG Billboard整体在槽位0；Rectangle边框槽位1，同槽位按orderIndex及登记顺序显示，pickPriority仅影响交互。

SVG沿用原setSvg/update/setPosition签名及取值语义。原方法仍同步修改源属性，分层画面和alpha命中在异步快照成功后一起提交；失败恢复最近成功版本的Graphics、Property引用、常量值、位置参考系、show及update的配置缓存，保留旧画面/命中/顺序。原setSvg不更新getSvg缓存的历史语义保留，没有顺手改变。直接Entity属性更新也被监测；CallbackProperty外部闭包的内部状态不能撤销。

公开 `getOrdering().replaceImage` 复用原图片事务：先加载、解码和读取alpha，再整体绘制提交；成功后快照保留实际提交的Property引用，失败保留旧图。每对象symbol区分在途请求，过期Promise不覆盖新状态；删除、外部源Entity移除和销毁取消请求。实例内容连续更新由协调器revision隔离，过期快照不发布。

`getStatus()` 报preparing/active/fallback、configured/effective、prepare-failed/draw-failed/source-removed及unsupported-property原因。显式图片加载期间为preparing，失败可见；已提交旧图继续可拾取。混合公共列表对原生旧对象仍保守为native-limited。新对象不增加selectable资格，原onClick/clickHighlight推导、hover资格、enabled和组白名单保持；interaction.priority不抢占新候选。

## 复现与证据

```powershell
pnpm exec vite --config playground/ordering/svg-integration/vite.config.mjs
node scripts/verify-svg-integration.mjs "C:/Users/pengxueyou/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright" "C:/Program Files/Google/Chrome/Application/chrome.exe"
pnpm exec vitest run tests/OverlayServiceLayerOrder.test.ts
pnpm exec vue-tsc --noEmit -p playground/ordering/svg-integration/tsconfig.json
```

[机器结果](evidence/results.json)记录源码哈希、状态、候选、回调和截图像素。环境：Chrome158、Cesium1.134.1、640×480/DPR1、二维默认投影、平坦椭球。截图为实际页面PNG，以独立颜色期望校验，鼠标通过Playwright真实点击。

| 流程 | 验证 |
| --- | --- |
| 混合层/交换创建 | SVG在上/在下/同层，混合Icon、Rectangle、Marker，两种创建顺序；黄色SVG、透明洞中的青色Marker及真实点击通过 |
| 共享槽位 | Rectangle边框高于槽位0；两种创建顺序边界像素(0,255,64)，按0.75coverage预期校验 |
| 排序/资格 | pickPriority不改黄色像素；跨层、同层、组priority、不可选择穿透；0/负层/非法范围/资格缺省/组过滤公共测试通过 |
| 新旧共存 | 负层新SVG高于旧Icon，正反创建；透明洞穿透旧Icon，实际点击通过 |
| 更新 | setSvg、内容/尺寸/旋转/缩放/像素偏移/颜色组合、位置456米、显隐、直接实例删除；动态color Property引用保持；像素/候选与点击通过 |
| 失败/竞争 | 初始无效SVG、内容失败、合成失败、顺序失败、选中期间失败后清除、成功replace后再次失败恢复实际Property；连续setSvg及延迟replace被新请求取代；失败保留旧图和候选 |
| 生命周期 | 延迟请求后实例删除、外部Entity移除、服务销毁；Promise detached、迟到加载不恢复对象；重复清理，最终attached canvas=0 |

## 公开属性支持与限制

| 属性 | 支持和验证范围 |
| --- | --- |
| svg、width、height、scale、rotation、pixelOffset、color | 支持；真实SVG透明洞、黄色/紫色、尺寸64→40、scale1.5、旋转π/2、偏移5px、着色、动态color与失败回滚已验 |
| position、coordSystem | 保留原坐标转换与高度，123→456米移动已验；Cartesian3及其他坐标系由原公共实现处理，未逐坐标系像素验收 |
| eyeOffset、horizontalOrigin、verticalOrigin | 原生副本克隆，条件支持；CENTER纵向原点已验，默认BOTTOM不变；任意视线偏移及原点组合未逐项像素验收 |
| heightReference、disableDepthTestDistance | 默认NONE/Infinity保持，原生副本求值；任意高度/贴地/深度组合未逐项验收；非椭球地形回退 |
| show、setVisible、update(show) | 支持，隐藏/恢复/删除已验，公共源与命中同步；父Entity显隐组合未专项浏览器验收 |
| id、metadata、layerKey | 原BaseOverlay语义保持；原返回对象/ID查找/删除已验，元数据和layerKey未单独浏览器验收 |
| selectable、onClick、clickHighlight、selectionHighlight、hoverHighlight | 保留资格，真实点击/回调及选择失败恢复已验；缺省组合公共单测覆盖；实际hover和编辑手势未验 |
| layerOrder、pickPriority、orderIndex、interaction | 支持；安全整数校验、非法无残留、0/负层、动态迁移/回滚、组过滤和资格独立已验 |
| 直接Billboard额外属性 | imageSubRegion/alignedAxis/distanceDisplayCondition/scaleByDistance/translucencyByDistance/pixelOffsetScaleByDistance/sizeInMeters/splitDirection明确fallback，不静默丢弃；额外Graphics亦fallback |
| 动态Property/availability | 固定逻辑时间异步快照，color已验；外部闭包不可回滚，未承诺逐帧动画吞吐 |

图片大小限制沿用03：边长8192、总像素16777216，跨域图片须可读取。SVG字符串按浏览器SVG图像解码规则处理，未扩大脚本或外部资源能力。

未验证：多服务真实浏览器、旧显式几何平面与SVG画布组合像素、跨设备/DPR/投影、上下文恢复、任意高度/距离/原点组合、生产容量、实际hover与编辑。三维/变形/聚类/非椭球地形按公共原因回退；没有将这些限制标为完整支持。父规格及06—18未关闭。

工程检查与两轴审查见[REVIEW.md](REVIEW.md)，命令日志在 `.scratch/overlay-layer-order-ten-slots/evidence/05/`。
