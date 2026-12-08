# 二维严格分层透明合成修复

日期：2026-12-03。修复对象：组件源码和本地 playground 联调入口。未发布 npm 包、部署或发送设备控制命令。

## 已定位的根因

原分层辅助 Viewer 开启 WebGL alpha，并通过 `globe.translucency` 把地球前后表面设为全透明，以保留贴地几何。但这条渲染链路的输出不适合作为浏览器直接叠加的透明画布。

本轮在 Cesium 1.134.1 / engine 21.0.1 的真实 WebGL 帧中定位到：

1. 贴地填充的分类帧缓冲颜色正确，为预乘 RGBA `[153,61,0,153]`，对应材质 `#ff6600 / alpha=0.6`。
2. `GlobeTranslucencyState.getTranslucentShaderProgram` 把分类颜色合成到透明地球输出，配合普通 `ALPHA_BLEND`，该路径不能直接保持透明辅助画布的预乘输出。实际关闭 OIT 后，填充仍变为 `[92,37,0,153]`，RGB 被重复乘以 0.6。
3. `CompositeOITFS` 按不透明最终背景的使用场景合成，含 `(1-transparent.a)*transparent + transparent.a*opaque`，且 `opaque != czm_backgroundColor` 时会强制最终 alpha=1。透明背景下，实际填充最终变为 `[92,37,0,61]`，不透明边框最终 alpha=0。该输出交给浏览器合成，导致发亮、发黄、泛白。

早期诊断记录仅在运行时修改 `scene._useOIT`，不能证明已关闭 OIT：`View` 在构造时创建 OIT，`Scene` 后续根据已存在的 `view.oit` 决定使用它。本轮在 Viewer 构造时设置 `orderIndependentTranslucency:false` 才验证了关闭后的真实结果。没有保留任何私有状态或 WebGL 绘制函数的诊断拦截。

最小失败回归已实际执行：`node scripts/ordering-alpha.browser.mjs <Playwright路径> <浏览器路径>`。修复前同一中心像素原生 `[206,119,52,255]`、严格分层 `[193,147,99,255]`，断言失败；相同背景和材质下修复后两者均为 `[206,119,52,255]`。

## 修复实现与边界

- 辅助 Viewer 使用原生不透明地球分类渲染，保留源几何、材质、坐标、高度和贴地方式；不修改 Cesium 私有 shader 或绘制命令。
- 在同一个业务时间下，分别以黑、白底绘制相同几何。按 `B=C×a`、`W=C×a+(1-a)` 恢复预乘颜色与覆盖 alpha；GPU 合成后输出透明 Canvas，由原业务平面 z-index 叠加。几何尚未 ready 时保留上一张完整输出。
- 每个 Viewer 级分层管理器共享一个合成 WebGL 上下文和两张参照纹理，每个几何平面多一个二维输出 Canvas。资源数不随对象数量增加；销毁时删除纹理、程序和上下文。
- 没有几何登记或容器为零尺寸时跳过采集，避免暂停恢复后对零尺寸画布调用 `drawImage`。合成器创建失败遵循已有整场 native 回退与状态报告。
- 公共 API、同平面原生排序、AOA 能力限制、地图服务、业务参数和标识映射保持原状。本修复不补齐混合同层整体排序，也没有调整圆环分段数或米制厚度。
- 黑白参照恢复要求输出在背景上满足普通 alpha 合成。已验证下表中的贴地圆环、填充、轨迹及交叠；未验证 HDR/色调映射、任意自定义 shader 中的逐帧随机或背景采样效果、地形/3D Tiles。现有接口对非椭球地形仍按原策略拒绝或回退。

## 验证

| 验证 | 实际结果 |
| --- | --- |
| 透明度 0 / 0.2 / 0.6 / 1，灰/深色/白/黑背景，半径更新 | 全画面颜色通道最大差异 1，超过容差 3 的分量为 0；填充输出 alpha 与材质一致 |
| 两个交叠圆、800×600 → 1200×800 窗口变化 | 全画面最大差异 1；同平面明确使用相同 zIndex 作为原生参照 |
| 半透明几何跨设备平面调整 | 几何在上时 `[128,128,127,255]`，在下时设备 `[0,0,255,255]` |
| 暂停/恢复、二维/三维往返、解绑销毁 | 恢复 strict-2d，源可见性恢复；最终地图 Canvas 为 0 |
| 合成器 WebGL 创建失败 | 状态明确为 native/unsupported，源可见性恢复，销毁无残留 Canvas |
| 分层、图标、Label、图片事务、圆编辑契约 | 6 文件 39 项通过；另一次包含实验会话的 4 文件 25 项通过，两轮有重叠，不相加 |
| 组件库构建 | 通过，声明文件生成通过 |
| 全仓库 vue-tsc | 失败：现有重复 Vue/Vite 声明、playground 业务别名/类型等错误；本次新增合成模块与像素夹具无报错。不声称全库类型通过 |
| 真实大屏初始化与三圆专项 | 实际 `/largeScreen/index`、加载组件源码；三处圆心像素与原生差异至多 1；真实路由卸载后无残留 Canvas |
| 完整设备业务回归 | 未通过：第一次停在 24 台同坐标候选拾取等待；第二次设备列表 GET 超时/中止。无本次渲染未捕获异常，但不能据此判定设备选择、反制或光电提交通过 |

独立浏览器的完整原生/修复像素图和结果：[evidence/ordering-alpha-fix](./evidence/ordering-alpha-fix/)。

真实大屏专项与失败记录位于本地：

- `playground/vmicro-app-detect-dashboard/docs/evidence/ordering-alpha-targeted-2026-12-03/`
- `playground/vmicro-app-detect-dashboard/docs/evidence/ordering-alpha-fix-2026-12-03/`

真实大屏专项为了隔离不可用的底图资源，以固定底色替换当前浏览器的影像层，使用组件公共服务加入三圆，没有保存防区配置；不构成真实卫星底图的完整现场验收。专项初始设备列表尚未返回，随后取得业务覆盖物；设备操作流程未在专项中执行。

## 开销

该修复每个活动几何平面每次请求绘制两遍参照，并完成一次 GPU 合成，不是零成本调整。真实页面专项在同一台 AMD Radeon 780M / Edge 158 / DPR=1 / 1440×900 环境各采样 3 秒，34 个源 Entity、28 条分层登记：

| 模式 | 帧间隔中位数 | P95 | 样本数 |
| --- | ---: | ---: | ---: |
| native | 16.8ms | 18.6ms | 173 |
| 修复后的 strict-2d | 21.2ms | 24.9ms | 141 |

最终源码重跑三圆专项仍为 3/3 通过、无未捕获异常。第二轮原生中位数/P95 为 17.8/19.8ms（167 样本），分层为 17.9/19.5ms（155 样本），分层最大间隔 175.4ms；初轮与重跑结果均以带时间戳的 JSON 保留。短采样波动明显，不从第二轮推断没有开销。

这是短时、无头浏览器的帧间隔探测，不是 GPU 完成时间或生产容量承诺。未验证长时间运行和高频复杂特效场景；依赖墙钟随机或每次取值推进状态的自定义材质不能假定两帧参照等价。

## 本地 playground 使用

`playground/vmicro-app-detect-dashboard/vite.config.ts` 新增显式开发开关 `VITE_VMAP_LOCAL_SOURCE=1`，本地 `.env.local` 已启用，3111 的模块响应已确认解析到当前组件 `src/index.ts`。精确匹配包入口，样式仍使用已有包；Vue/Cesium 在开发时去重。

生产构建忽略该开关，继续使用锁定的 npm 1.1.4；修复尚未发布。删除开关或设为 0 可恢复已安装包的开发联调。

## 复查

先启动组件 Vite，再执行：

```powershell
node scripts/ordering-alpha.browser.mjs '<已安装 Playwright 模块路径>' '<浏览器可执行文件路径>' http://127.0.0.1:7891
node node_modules/vitest/vitest.mjs run tests/OverlayOrdering.test.ts tests/OrderedIconPlane.test.ts tests/OrderedImageUpdates.test.ts tests/OrderedLabelPlane.test.ts tests/OverlayServiceCircleEdit.test.ts tests/MarkServiceCircleEdit.test.ts
```

像素夹具与浏览器脚本为长期回归，已保留。清理一次性业务探针、独立服务脚本和临时编译输出时，自动审批拒绝了删除命令（仅返回 blocked by policy，未提供更具体原因），因此下列临时文件仍保留；独立 3112/7891 验证服务已停止，原 3111 服务保留：

- `.scratch/ordering-alpha-fix/build/index.es.js`、`index.es.js.map`
- `.scratch/ordering-alpha-fix/serve-dashboard.mjs`
- `playground/vmicro-app-detect-dashboard/scripts/.ordering-alpha-browser.mjs`
- `playground/vmicro-app-detect-dashboard/scripts/.ordering-alpha-targeted.mjs`

## 前端编码规范试点交付反馈

- 规则版本：0.0.1。触发：自动，限定本次 playground 开发配置改动。
- 应用规则：ACTIVE MUST FCS-007、019、021–027、030；依赖版本与业务状态无变更。
- 校验结果：实际开发模块解析通过；组件构建、像素回归和上述契约通过；全库类型检查失败，原因如上。
- 格式化：未执行全文件格式化，遵循现有局部风格。ESLint：缺少现有规则配置，未执行写入式 lint；没有修改格式/类型规则配置。
- FCS-036：未新增或修改业务交互控件，无对应可访问名称改动。
- 冲突：无。存量规范债务：全库类型问题与缺失的 lint 配置，仅记录。
- PENDING：未提升未决规则，无需额外确认。
