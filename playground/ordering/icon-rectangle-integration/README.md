# 03：Icon / 普通 Rectangle 公共入口验收

本目录使用真实 OverlayService，不传 `ordering`；对象只提供 `layerOrder`。02 的隔离成员实验保留不变，本目录的 `final/public-results.json` 才是 03 的公共接入结果。日期：2026-12-07。

## 复现与证据

```powershell
pnpm exec vite --config playground/ordering/icon-rectangle-integration/vite.config.mjs
node scripts/verify-icon-rectangle-integration.mjs "C:/Users/pengxueyou/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright" "C:/Program Files/Google/Chrome/Application/chrome.exe"
pnpm exec vitest run tests/OverlayServiceLayerOrder.test.ts
pnpm exec vue-tsc --noEmit -p playground/ordering/icon-rectangle-integration/tsconfig.json
```

打开 `/playground/ordering/icon-rectangle-integration/index.html`。浏览器脚本不安装依赖；实际页面截图以独立 PNG 解码读取像素，不以内部集合或输出 Canvas 的存在替代验收。

本机环境为 Windows、Chrome 158、Cesium 1.134.1、640×480、DPR1、平坦椭球、二维默认投影。见 [机器结果](evidence/final/public-results.json)。`pass:true` 表示脚本列出的检查通过，不代表所有公开属性或其他环境通过。

| 公共行为 | 验证结果 |
| --- | --- |
| Icon 高于/低于 Rectangle、正反创建顺序 | 页面截图像素与独立 source-over 数值通过；[图标在上](evidence/final/above-forward-screen.png)、[图标在下](evidence/final/below-forward-screen.png) |
| 同层全部边框高于全部填充 | 正反创建通过；边缘用 0.75 coverage 的 source-over oracle，包含抗锯齿；[正向](evidence/final/shared-false-screen.png)、[反向](evidence/final/shared-true-screen.png) |
| 填充 alpha=0/0.2/0.5/1，图标透明/半透明/不透明 | 页面像素及透明区域候选通过；[0](evidence/final/alpha-0-screen.png)、[0.2](evidence/final/alpha-0.2-screen.png)、[1](evidence/final/alpha-1-screen.png) |
| 层、pickPriority、interaction.priority | 实际鼠标点击与列表一致，跨层优先，组 priority 不抢占；同层修改 pickPriority 改候选、不改图像 |
| 新旧共存 | 负层图标高于旧矩形，透明处旧矩形可命中；旧候选没有虚构 layerOrder；[像素](evidence/final/legacy.png) |
| 更新与事务 | 图片替换只增加一次图标捕获；空图片拒绝、捕获中取消、注入 Canvas 绘制失败均保留旧源/像素/命中，失败 Promise 结束 |
| 源图形隔离 | idle 中 Entity、坐标 Property、MaterialProperty、图片 Property、parent 与集合保持，未发出源定义变化 |
| 动态属性 | CallbackProperty 颜色随固定逻辑时间变化，原 Property 保持，图标单独重捕获 |
| 生命周期 | 坐标、材质、位置更新，显隐、实例删除、服务清空重建与销毁；最终 attached canvas=0 |
| 相机与回退 | 相机变化立刻隐藏旧快照并恢复原生，状态 preparing，完成后 active；新增未支持属性有结构化原因，原生命中与实际点击继续有效 |
| 静态失效策略 | 300ms idle 捕获计数不变；不是每帧重捕获全部静态成员 |

`source-isolation.html` / `verify-source-isolation.mjs` 为研发比较夹具，采用旧对象且不启用新层序，比较保留源时的重复合成、Graphics.show 替换、Entity/集合临时隐藏及渲染实例抑制。其 `results.json` 包含旧实现点击不满足新契约的负对照，不是生产验收通过标记。02 静态实验仍是单独的前置证据。

## 接入和状态

源对象继续留在原 Viewer/EntityCollection。01 的 `getMembers()`、根与生命周期订阅用于登记和清理。普通 Rectangle 在辅助副本拆分填充 0、边框 1；Icon 在槽位 0。十槽位解析集中校验安全整数和 `layer*10+9`，内部溢出钳制9的纯测试只证明数值，不冒充十一成员视觉验收。源坐标和高度不变。

每 Viewer 共用一个辅助 Viewer，关闭辅助 OIT，以同一逻辑时间黑白捕获恢复 alpha。裁剪后的像素及 alpha 缓存按对象更新；元数据更新只重新合成。完整帧在 preRender 提交时同步切换有效顺序与命中。准备中保留旧有效版本；相机变化因旧屏幕快照位置已无效，暂时恢复原生显示和受限命中。

主场景通过 Billboard.show 和 GeometryInstance.show 属性抑制相同源根的渲染实例，每帧后恢复。**实例发现依赖 Cesium 1.134.1 的 EntityCluster / OrderedGroundPrimitiveCollection 集合结构**；不修改源 Property，不接触私有绘制命令。升级 Cesium 必须重验。开启 clustering 明确回退，不能以聚类图标冒充已隔离。

`getOrdering().getStatus()` 包含 `phase`（preparing/active/fallback）、配置与有效顺序、对象原因、跨层/槽位/命中保证及捕获计数。旧显式会话状态在 `legacy` 中完整保留，查询和订阅使用相同结构。混合公共拾取的 `completeness` 保守返回 native-limited；状态中的 complete 仅指已提交的新对象 alpha 快照，旧原生遮挡候选仍受 Cesium 限制。

资格映射保持：click 使用显式 selectable，否则沿用 onClick 或 clickHighlight **是否提供**的既有推导；hover 使用 hoverHighlight，不由 layerOrder 赋资格。新对象另外保留 interaction.enabled=false 和当前 group 白名单过滤；interaction 不提供时不额外赋组，也不要求调用者提供。旧会话的组独占规则保留。候选根去重后按层降序、pickPriority降序、orderIndex升序；旧候选随后返回。默认选择、点击回调和公共候选订阅消费该结果。

## 公开属性与边界

| 类型/属性 | 支持条件和本轮证据 |
| --- | --- |
| Icon image、位置、宽高、scale、rotation、pixelOffset、eyeOffset、horizontalOrigin、verticalOrigin、heightReference、disableDepthTestDistance、color、show | 通过 Cesium 辅助 Graphics 克隆与同时间捕获；图片/位置/显隐/宽高/居中原点/颜色已验。其余属性沿用值和 Property，不额外改坐标；尚未逐属性浏览器验收 |
| Icon Canvas/HTMLImage/URL | 先快照、验证尺寸及像素可读性，再等待纹理就绪；限制8192边长及16777216像素；跨域须可读取。Canvas 原地修改须 `invalidateImage`；replaceImage 复用既有快照事务 |
| Rectangle coordinates、material、outline/outlineColor/outlineWidth、clampToGround、groundHeightEpsilon、height/heightReference、extrudedHeight、show | 仅普通 Rectangle；坐标、ColorMaterialProperty、边框、材质及显隐更新已验；高度/拉伸及任意自定义 MaterialProperty 的视觉结果尚未逐项验收，源引用不被替换 |
| 动态 Property/MaterialProperty、availability | 支持属性集检测 isConstant=false，固定同一逻辑时间捕获；本轮只验颜色 CallbackProperty。连续动态负载为异步快照，准备中状态明确，不承诺逐帧动画吞吐 |
| 粗 Rectangle / 其他类型 / 额外 Graphics | 不宣称已接入，结构化 type-not-integrated / extra-graphics，恢复原生；04—18 未实施 |
| Billboard imageSubRegion、alignedAxis、distanceDisplayCondition、距离缩放/透明度、sizeInMeters、splitDirection；Rectangle distanceDisplayCondition/classificationType/shadows | 结构化 unsupported-property，原生回退，不静默丢弃 |
| 三维/变形、非椭球地形、聚类 | 不生效，状态明确；恢复原生。相机移动期间 preparing/native-limited |
| InfoWindow | 未修改窗口实现；合成画布zIndex100低于原窗口1000。新增窗口排序与点击契约留14；本轮未做窗口浏览器回归 |

尚未验证：多服务真实浏览器共存、旧显式几何平面与新输出的组合像素、实际 hover/编辑手势、URL延迟/跨域故障、全部任意材质/高度/贴地组合、跨DPR/设备/投影、上下文丢失恢复及生产容量。多服务候选和编辑旧入口仅由组件回归覆盖；不能当作浏览器结论。

## 工程检查

- 组件根测试显式枚举：42 文件、256 测试通过。
- 完整 `pnpm test`：42 文件通过、256 测试通过；13 个嵌入 playground 套件失败，保持基线问题，不能声明全仓通过。
- `pnpm type-check`：993 条既存诊断，新增诊断已清零；本票范围 vue-tsc 通过。
- `pnpm build` 及生成 dist 的 strict/noEmit 声明消费者通过。消费者命令为 `node node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/bin/tsc --strict --noEmit --skipLibCheck --target esnext --moduleResolution node --module esnext playground/ordering/icon-rectangle-integration/consumer.ts`。
- 本票未添加依赖或改变全仓配置。原始工程日志在本地 tracker `evidence/03/`，不纳入提交。

前端编码规范试点交付反馈：规则版本0.0.1，自动触发；仅两处旧示例候选类型过滤触及Vue前端，应用FCS-007/019/021—027/030；无模板、控件、样式或依赖改动，FCS-036无新增控件。类型/构建/测试结果见上；没有lint/format脚本，未执行；未修改工程配置，无冲突。PENDING规则未依赖，不需澄清；未整改存量规范债务。
