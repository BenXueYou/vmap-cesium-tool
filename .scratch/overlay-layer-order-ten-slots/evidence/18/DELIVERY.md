# T18 兼容入口与组件交付核验

基线为 `develop/2.3.0` 的 `5d2c21b`。核心 `OverlayService` 和包顶层 `CesiumOverlayService` 共用原分层与编辑实现。核心入口返回原覆盖物实例，适配入口返回同一个根 `Entity`，运行时顺序更新走 `getCoreService()`。本票保留原适配实现，源码只更新公开类型注释，公共文档和构建产物消费者覆盖两个入口。

[分层与拾取 API](../../../../vitepress/api/OverlayOrdering_API.md) · [公开属性与容量](../../../../vitepress/api/OverlayOrderingEvidence.md) · [T18 浏览器原始记录](results.json) · [T17 混合验收](../../../../playground/ordering/mixed-acceptance/README.md) · [T17 属性矩阵](../../../../playground/ordering/mixed-acceptance/PROPERTIES.md) · [T17 双轴审查](../../../../playground/ordering/mixed-acceptance/REVIEW.md)

## G01–G16

| 缺口 | 实现与证据 | 剩余边界 |
| --- | --- | --- |
| G01 创建入口 | T18 实际构建产物的核心和兼容入口各跑十个添加方法。服务省略 `ordering`，排序选项仅提供 `layerOrder`。20 项均核对原对象、有效层、默认优先级以及省略索引后的状态。 | InfoWindow 读取独立窗口状态。 |
| G02 十槽位 | 地理层共享十槽，偏移 9 封顶。层值与展开校验由 `OverlayServiceLayerOrder.test.ts` 覆盖，类型映射由 T11–T17 组合核验。 | 窗口采用独立 DOM 层，现有类型均在声明的槽位内。 |
| G03 视觉顺序 | T17 的 45 组同类及异类配对比较双向跨层及共享槽位像素。T18 观察兼容入口的新旧地理重叠和窗口像素。 | 各类型发光部分的交叉像素未逐项执行。 |
| G04 Marker | T17 点色、尺寸、位置更新、显示和命中，T18 省略排序配置的零层点和旧点的交互对照。 | 描边、距离、高度与遮挡属性组合见矩阵。 |
| G05 Primitive | T17 复跑 Polygon 89 项、Circle 100 项专项，覆盖 Entity、Primitive、auto、实际后端和回退。 | 图案、高度、拉伸等完整组合未执行。 |
| G06 复合成员 | T17 按根去重、动态成员、外部移除与重入清理。 | 观测覆盖 Polygon、Circle、Rectangle、Ring 的已列场景。 |
| G07 字段和模式 | T17 比较三字段、组优先级、同层稳定顺序以及旧平面会话；单测验证旧组独占。T18 核对省略优先级和索引。 | 分层优先级与同层视觉顺序分别观察，旧会话有独立规则。 |
| G08 拾取和默认点击 | T17 对比候选和真实回调，覆盖资格配置和根去重。T18 核验透明孔洞及混合命中首项，综合完整性为 `native-limited`。 | 实际 hover 与全部高亮组合未执行，原生几何遮挡候选可能遗漏。 |
| G09 新旧共存 | T18 旧点单独使用保留原生用法；负层 Icon 在上，透明像素下钻，删除后恢复原根点击。T17 对照旧会话。 | 九类新旧组合全集未执行，外部渲染及业务监听不属于自动协调范围。 |
| G10 InfoWindow | T17 逐类叠窗，复跑 T14 同层置顶、新旧窗口及事件边界。T18 旧窗口遮在新地理层上方，同时拦截同次地图点击，隐藏后恢复。 | 键盘、触摸及复杂 CSS 未逐项执行。 |
| G11 属性 | 属性矩阵逐项记录适用条件、观测与限制，公开文档从同一表生成。 | 矩阵分别列出未执行的属性组合。 |
| G12 原子更新 | T17 覆盖复合成员和捕获失败。T18 通过原 Entity 改层，非法顺序更新后像素和候选维持上一版。 | 高频资源更新存在异步准备，见容量记录。 |
| G13 状态 | T17 覆盖准备、暂停、空文字、源移除、三维、辅助 WebGL 失败及恢复。T18 在有效状态后核验像素。 | 综合原生候选完整性受引擎限制；三维不提供严格屏幕层序。 |
| G14 生命周期与编辑 | T17 复跑共享 Viewer 46 项、手势与绘制及维度 91 项；T18 验证兼容入口显隐、删除以及销毁后无剩余 Entity。 | 未执行主上下文最终回收时间及全部真实地形和相机组合。 |
| G15 资源 | T17 8 档。108 对象 / 108 层 31.28 秒就绪，144 / 144 在等待窗内仍准备。资源峰值 2 Viewer / 3 附着 Canvas / 2 活动 WebGL，释放后 1 / 1 / 1。12 Hz 内容采样 0 次捕获，停止后 597 ms 恢复。 | 生产硬件、其他 DPR、驱动主动丢失上下文和 144 档最终就绪时间未执行。此处为实测边界。 |
| G16 交付 | 包导出声明通过严格消费者编译，实际 JS 在 Chrome 158.0.8127.89 运行 20 个入口及 8 个像素和真实点击场景。核心、兼容、选择指南与属性文档已同步。 | 本地验证版本见下文，未验证已安装发布包或外部业务流程。 |

T18 浏览器环境为 Windows、640×480、DPR 1、无头 Chrome + SwiftShader、Cesium 1.134.1，默认二维投影、椭球、无影像、关闭 OIT。T17 的 79 场景、959 条记录和 8 档容量引用基线保留的原始结果。本票复跑构建后的入口组合和代表性像素场景，未重新测量 T17 容量。

## 命令与结果

| 命令 | 结果 |
| --- | --- |
| `pnpm test tests/OverlayServiceLayerOrder.test.ts` | 1 文件、170 项通过。 |
| `pnpm test` | 39 文件、397 项通过。 |
| `pnpm type-check` | 通过。 |
| `pnpm build` | Vite 7.1.9 构建成功，生成 JS、声明等库文件。 |
| `pnpm docs:build` | VitePress 1.6.4 构建成功，产出的属性与容量页包含两张验收表。 |
| `git diff --check` | T18 差异通过。 |

```powershell
node node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target esnext --module esnext --moduleResolution bundler tests/fixtures/layerOrderConsumer.ts tests/fixtures/orderingConsumer.ts tests/fixtures/layer-order-delivery/main.ts
# 通过，基于 package.json exports 的声明入口和原旧会话声明夹具

pnpm exec vite --config playground/ordering/circle-primitive-parity/vite.config.mjs --port 7902 --strictPort
node scripts/verify-layer-order-delivery.mjs <Playwright包路径> <Chrome可执行文件> http://127.0.0.1:7902 .scratch/overlay-layer-order-ten-slots/evidence/18
# 通过，20 个入口检查、8 组像素与点击、0 页面异常
```

实际本地构建为 `@xingm/vmap-cesium-toolbar@1.1.4`，Node 24.15.0、消费者 TypeScript 5.9.3。产物仅用于验收。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `dist/index.es.js` | 1,542,260 | `A31EBE5983482306AE26F10ABB84968F7E525C9F9201DAFC8CDE285549935EEC` |
| `dist/index.d.ts` | 150,747 | `C79F6CE74D7E9DCD089DC8592172A18D2EE1ED933AAF5266CE5CA489794B6443` |

## 双轴审查

使用 `git diff 5d2c21b...HEAD` 审查首个 T18 提交 `98ee672`。两位审查者分别核对规范和规格。

### Standards

- 公共页面删除内部业务迁移、实验过程和工作区路径，保留图片更新、适用条件与回退的操作说明。
- 非法层值的浏览器回归匹配实际校验错误，再验证上一版像素和候选。

### Spec

- 兼容页改用包顶层导出的 `LegacyCesiumOverlayServiceOptions`，明确继承关系。
- 将十槽位的编辑、绘制和维度状态归入按对象分层，旧平面图片事务与错误策略归入旧会话。
- 补齐新候选免于组独占、旧窗口只在旧窗口间点击置顶，以及同槽位索引在绘制和交互中的顺序。
- 清理既有产品示例中的私有迁移点与工作区历史。

规范 2 项、规格 4 项均已处理。规范轴最重要的是移除内部实施文案，规格轴最重要的是区分两套状态与兼容入口的公开契约。处理后再次通过文档构建与 20 个入口、8 组像素和点击复跑。
