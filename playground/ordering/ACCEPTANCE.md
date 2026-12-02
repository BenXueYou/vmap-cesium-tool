# 二维分层接口交付与验证

图片替换最新专项见 [IMAGE-UPDATES.md](./IMAGE-UPDATES.md)：
新增显式strict事务与native ready适配夹具，业务尚未实际迁移；本页旧证据保留。

后续独立Label受限二维支持与专项复验见 [LABEL-SUPPORT.md](./LABEL-SUPPORT.md)；
本文件的独立Label不支持结论属于第二阶段历史。

本文件保留第二阶段验收历史。2026-12-01第三阶段兼容矩阵、规模测量与接入阻塞
见 [PHASE3.md](./PHASE3.md)。历史“尚未执行”不代表第三阶段最终状态；
第二阶段测试及截图不能代替本轮复测。
恢复续验已完成最终源码45项兼容检查、可见前台36组和6组30秒图片路径对照、
真实24台重叠/飞机独占/透明角/InfoWindow/清空重建；回归为200项。
独立Label、私有ready备份与全量换图压力仍阻止完整业务严格接入，不能把“不支持”记为通过。

日期：2026-12-01。仅修改组件源码、playground、测试和文档。
不修改业务仓库，不发布，不更改版本或依赖。

## 可用范围

公共入口 `createOverlayOrdering`，以及 `OverlayServiceOptions.ordering`。
详见 [API](../../vitepress/api/OverlayOrdering_API.md) 和 [接口决策](./INTERFACE.md)。

- 可选 native/strict-2d；同 Viewer 共享管理器、一个点击协调器、按令牌隔离所有权。
- 稳定顺序元数据、运行时更新、通用交互分组/独占、根对象去重和完整性声明。
- 外部 Entity 登记/解绑不迁移集合、不删除源实体、不改变 parent/entity.show。
- 图标快照和 alpha 缓存，支持 revision、异步换图、同一 Image 换 src、默认选中/hover 乘色。
- 分离几何平面以保留 GLSL/MaterialProperty、CallbackProperty、实际高度及贴地 zIndex。
- 绘制/编辑暂停令牌、二维/三维回退、requestRender 唤醒和资源清理。
- 两个旧适配器入口透传显式配置，addIcon 等仍返回原 Entity。

这是受限、可选的正式接口，不是性能合格证明，也没有作为默认渲染后端启用。
同一 geometry 平面的视觉顺序仍是原生 pass/zIndex；
Primitive 根、独立 Label、模型、真实地形等显式不支持，不能静默宣称层级已正确。
示例最多使用三个 WebGL 上下文及两个屏幕 Canvas，规模性能尚未验收。

## 实际改动

| 文件 | 职责 |
| --- | --- |
| `src/core/services/overlay/ordering/types.ts` | 公共配置、顺序、交互、状态、完整性及能力错误 |
| `ordering/OverlayOrdering.ts` | 共享管理器、源属性接管、几何镜像、所有权、拾取和点击协调器 |
| `ordering/OrderedIconPlane.ts` | 投影、图片失效、Color/alpha 快照和点击命中 |
| `ordering/index.ts`、overlay/services/src入口 | 公共导出链 |
| `src/core/entities/BaseOverlay.ts` | 可选顺序和通用交互元数据 |
| `src/core/services/overlay/OverlayService.ts` | 自动登记、运行时顺序、原选择/hover接入、实际删除和编辑清理路径 |
| `src/core/services/draw/DrawService.ts` | 绘制阶段暂停令牌，保留原工厂和注册表 |
| `src/adapters/OverlayServiceAdapter.ts` | 透传 ordering；返回契约不变 |
| `playground/ordering/OrderingApp.vue`、`fixtures.ts` | 使用公共接口；区域由独立 OverlayService 管理，其余源实体显式登记 |
| `tests/OverlayOrdering.test.ts`、`OrderedIconPlane.test.ts` | 12项接口/所有权/兼容回归，3项图片缓存回归 |
| `tests/fixtures/orderingConsumer.ts` | 仅依赖 dist/index 公共声明的消费者类型验证 |
| `vitepress/api/OverlayOrdering_API.md`、`OverlayService_API.md` | 接口、能力边界、启动与业务接入 |
| `ordering/evidence/formal-*` | 本轮真实 Chrome 证据 |

开始时已有 App.vue、vite.config.js、白模相关文件、IconImage 扩展及实验成果均保留。
本轮没有修改 App.vue、vite.config.js、Icon.ts、实体 index、实验场景/图标实现及其旧测试。
src/index.ts 在既有 IconImage 导出上追加正式入口。
实验源码继续保留，未作为正式后端的实现或公共入口。

## 自动检查

| 检查 | 最终结果 |
| --- | --- |
| `pnpm test -- OverlayService OverlayOrdering OrderedIconPlane ExperimentalOrdering OverlayPickResolver DrawService MarkService EditingCompatAdapters MeasurementService RectangleVisibility` | 通过，24文件95项 |
| `pnpm test -- tests/OverlayOrdering.test.ts tests/OrderedIconPlane.test.ts` | 最终格式复核后再次通过，15项 |
| `pnpm type-check` | 通过 |
| `pnpm build` | 通过，ES库与合并公共声明生成 |
| `pnpm docs:build` | 通过 |
| 已安装 TypeScript 的单文件消费者检查，见下方命令 | 通过 |
| `git diff --check` | 通过；仅提示开始前已有 App.vue 行尾提醒 |
| 全量测试、`pnpm dist`、`pnpm build:plugin` | 未执行：范围为库接口、相关服务、dev入口及文档，未改完整应用/插件发布流程 |
| lint/format命令 | 未执行：package.json没有对应脚本，未添加扫描器或安装依赖 |

声明消费者的复现命令（本机已安装的 TypeScript 路径，不要求新增依赖）：

```powershell
node node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/lib/tsc.js --noEmit --strict --skipLibCheck --target esnext --module esnext --moduleResolution bundler --lib "esnext,dom" tests/fixtures/orderingConsumer.ts
```

消费者代码验证显式配置、统一拾取类型、运行时顺序和旧 Entity 返回值。
合并的 `dist/index.d.ts` 包含新函数和类型，没有依赖不存在的相对源码声明。
真实浏览器样例通过 src/index 公共导出使用接口；未独立运行打包产物的浏览器页面。

探索检查的实际失败也保留记录：

- 纯 Node 无 DOM 动态导入 dist 失败于既有样式单例的 `document.createElement`；
  这不是本次新增 SSR 支持，本轮未修改该既有机制，不能报告 Node/SSR 可用。
- `pnpm exec tsc` 无直接 bin；`vue-tsc` 单文件参数模式触发安装版本的
  `parseJsonConfigFileContent` 错误。未改依赖，改用已安装 TypeScript 的上述命令通过。
  正常项目命令 `pnpm type-check` 始终以最终成功结果为准。
- 中途暴露的选择测试初始化方式、默认选中乘色、镜像同步及删除登记遗漏均已修正，
  最终95项回归通过，不将中途失败记作最终通过之外的遗留缺陷。

## 真实 Chrome

沿用已运行的 `127.0.0.1:7890` 服务，没有重复启动。
本轮使用 Chrome 扩展控制，视口约1920×910；按钮、地图点击和顶点拖动均为真实 UI 操作，
没有调用内部对象伪造点击。

| 用例 | 本轮结果与证据 |
| --- | --- |
| 开启分层、查看点击 | 飞机/飞手在轨迹之上，区域与范围覆盖设备；设备候选1、3、2、4 |
| 设备状态切换 | 设备1离线，候选3、1、2、4；`formal-browser-2026-12-01.json` |
| 24台完全重叠设备 | 所有设备仍在 `[116.39,39.9]`，完整24项，在线奇数先、离线偶数后，各自按输入索引 |
| 飞机覆盖设备、飞机透明角 | 中心只命中飞机；透明角命中全部24设备；`formal-browser-2026-12-01.json` |
| InfoWindow | 原窗口按钮“确认选择设备1”可操作，反馈“已选择设备1” |
| 原地Canvas/异步新图 | 名称更新与新图片均实际显示；`formal-name.png`、`formal-async.png` |
| 区域、范围、轨迹选择 | 各模式仅返回对应对象；范围3、2、1；退出恢复设备；`formal-final-2026-12-01.json` |
| 独立OverlayService编辑 | 实际将区域左上顶点从约570,260拖至620,300；退出恢复原颜色及分层；`formal-edit-restored.png` |
| 编辑后重建 | 恢复矩形，无旧斜边形状残留；`formal-rebuilt.png` |
| 飞机解绑、重新登记 | 源飞机仍留原场景，解绑时轨迹覆盖它，登记后恢复图标层级；`formal-detach.png` |
| requestRender | 开启按需绘制后执行编辑/退出、Canvas失效、异步换图、重建和拾取，均有实际更新 |
| 二维→三维→二维 | 恢复原生/重新分层；回二维后区域、轨迹与设备可点击 |
| 清空、双会话销毁/倒序重建 | 清空无画面残留/无命中；最后释放后重建恢复1、3、2、4；`formal-clear.png` |

`formal-browser-2026-12-01.json` 是早期正式入口交互证据；
`formal-lifecycle-2026-12-01.json` 是早期编辑/解绑记录；
最终服务管理的区域、编辑退出、重建、清空及多服务销毁以
`formal-final-2026-12-01.json` 和 `formal-edit-restored.png` / `formal-rebuilt.png` 为准。
早期 `formal-edit.png` 是外部Entity未纳入服务选中注册表的探索，不作为最终高亮验收。

最终定位并修复 `removeOverlay` 不经过 `unregisterOverlay` 导致旧登记残留的问题。
没有通过修改业务字段、改高度或依赖私有引擎命令绕过它，也没有保留不必要的整层场景重建。

未执行：真实业务请求链路、业务私有ready备份无闪烁、独立Label接入、
真实产品图片/雷达/反制/光电特效、100/500/1000规模与目标硬件性能、
触屏/其他浏览器/高DPI专项、上下文丢失、真实地形/3DTiles及完整三维效果。
浏览器未单独验证多个独立 MarkService/DrawService 的并行画面，相关既有编辑/绘制测试及令牌回归通过。
几何仍有异步就绪窗口，不能将模式状态当作全部几何ready通知。

## 启动与业务建议

```powershell
pnpm dev --host 127.0.0.1
```

打开 `http://127.0.0.1:7890/playground/ordering.html`；已有服务可直接使用。
“24台设备重叠”是完整重叠候选验证，不是分散布局。
“编辑区域”“结束编辑”“解绑飞机”“登记飞机”“按需绘制”均有可见操作名称和状态。

业务仅作只读核对：useOverlayIconLayer 的 Entity 直接更新、无人机 DOM 镜像、
deviceBillboardImage 的私有 collection.ready 备份、设备复用与独立名称、
独立设备 LEFT_CLICK/deviceNo 去重和范围补拾取均已核对实际引用。
最小后续接入步骤及不支持特性处理见 API 文档末尾。
线上规则仍由业务以 `online ?? status ?? 0`、仅 `Number(candidate) === 1` 解释，
组件不包含在线/设备类型业务枚举。
不得在本轮假定 Label、特效及私有ready备份已经兼容，不可直接替换真实业务渲染。

下一阶段仍须使用 id/deviceId/deviceNo/registrationId 各不相同的数据，
核对卡片、详情、反制、光电的参数值和来源；本轮没有修改业务请求、枚举或兜底逻辑。

## 前端编码规范试点交付反馈

- 规则版本：0.0.1。
- 触发：自动（Vue/TypeScript）；同时应用 codebase-design、vue 和浏览器控制相关说明。
- 应用规则：ACTIVE MUST FCS-007、011、013、019、021～027、030、036；
  GUIDANCE FCS-014；没有修改依赖/全局状态库，028/029/032无新增事项。
- 校验结果：相关服务95项、最终新接口15项、type-check、build、docs:build、
  dist声明消费者和空白检查通过；未执行项与探索失败如上表及记录。
- 可访问名称（FCS-036）：操作按钮、候选、InfoWindow确认均有可见中文名称；
  模式/编辑按钮使用aria-pressed，实际可访问树显示选中值；消息继续aria-live。
- 冲突：无。
- 存量规范债务：既有样式单例依赖DOM、已有App.vue行尾提醒仅记录，未扩大整改。
- PENDING：命名、块顺序等未决规则沿用现行习惯，未提升为强制；本次不需要澄清。
