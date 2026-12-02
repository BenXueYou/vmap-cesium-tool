# 严格二维图片替换

日期2026-12-01；接续 [Label专项](./LABEL-SUPPORT.md)、
[第三阶段](./PHASE3.md) 和 [公共API](../../vitepress/api/OverlayOrdering_API.md)。
本记录优先于历史文档中“尚无strict图片替换路径”的结论，旧证据不覆盖。

## 交付与业务边界

组件新增 `ordering.replaceImage(entity, input, { signal })` 和可辨识的
`OrderedImageUpdateError`。严格后端已有独立可靠替换入口，适配夹具能结束更新，
无需等待被隐藏的原生atlas。**原业务代码原样运行仍阻塞，真实业务尚需迁移工厂调用。**
业务仓库只读，没有改请求字段、缓存键、状态枚举、兜底、独立名称或业务实体生命周期。
没有提交、推送、发布、变更依赖/版本或清理前轮成果。

已核对实际调用：
`useLargeScreenDeviceRenderer.ts` 的imageKey变化创建图标，
完成回调先验证缓存对象身份及imageKey，再复制Canvas并调用 `entry.imageUpdater.update(copy)`；
创建实体后保存updater，清空/删除时先dispose。
待替换的是创建 `createDeviceBillboardImageUpdater(viewer, entity)` 的工厂调用；
上述缓存保护、update/dispose位置与参数来源应保留。
可运行示例为 `compatibilityFixtures.ts/adaptedBusinessImageUpdater`，
native分支调用原样忠实 `businessImageUpdater`，strict分支使用新事务。
它订阅effective模式，切换时取消原分支/移除备份，重放最新输入；
先dispose适配器，再detach/删除外部实体。示例不自动接管任何真实业务。

根因已用浏览器原夹具复现：native可结束，strict经过120个真实postRender仍未ready、
pending未应用。Graphics.show=false后原生Billboard不参与正常atlas准备，
因此不能继续将原生ready作为strict后端完成条件。
没有删除原ready判断、写引擎私有ready或用decode代替地图绘制。

## 接口、失败与模式语义

API完整示例和错误表见 [图片替换事务](../../vitepress/api/OverlayOrdering_API.md#图片替换事务)。
实现位于模块内部 `src/core/services/overlay/ordering/OrderedImageUpdates.ts`，
不引入全局组件或新依赖。管理器共享队列按Entity与会话所有权调用。

1. 请求时冻结Canvas；string/Image加载成功后冻结，读取alpha并校验尺寸/污染。
2. 准备期间源image Property及屏幕旧图不变。每Entity只保留最新待处理请求，
   superseded/abort/解绑会拒绝旧Promise并删除加载监听；迟到响应无法回写。
3. 活跃strict帧完整画到每平面的离屏屏幕Canvas，再交换DOM屏幕节点和拾取投影。
   成功后显式将源image改成ConstantProperty快照，再resolve `draw-submitted`。
   白色乘色复用准备时的alpha，避免重复复制/回读；其他乘色保持既有独立着色。
4. 网络/解码/污染/尺寸失败为prepare，事务绘制失败为draw；保留旧图和旧点击，
   不把失败静默算作native成功。外部替换Graphics/image Property/求值时conflict拒绝。
5. 开始必须effective strict且本会话拥有登记；错误调用同步抛错。
   已开始请求遇native、3D、变形、编辑暂停会等待strict恢复；
   隐藏/未投影对象等待真实绘制，不设固定帧数或默认超时。
   AbortSignal可终止等待，detach/clear/destroy为detached。

`draw-submitted`只证明屏幕Canvas绘制已成功提交及命中快照同步；
不证明浏览器合成、显示器扫描或GPU完成，不保证屏外像素已经被用户看见。
这一显式API会更换image Property身份，不保留原CallbackProperty；
不改变Entity、parent、集合、show Property。直接赋image与invalidateImage旧入口不自动变为事务。
提交后的Canvas仍可原地修改再invalidate；测试防止复用快照时清空源Canvas。
等待中的HTMLImageElement被改src会prepare拒绝，请用独立Image或URL表达版本。
输入Canvas在请求返回后继续修改不影响排队快照。

低层事务在native期间等待，适配示例则选择取消并走原native备份；
两个入口的契约不同且明确。没有对外提供通用原生atlas ready接口。

## 真实浏览器与回归

沿用 `label.html`，新增“验收图片替换”“测量图片替换成本”“更新设备图片”。
这是专项开发验收页，内部统计不进入产品页面。7890初查无监听，才启动Vite，
未修改App.vue、vite.config.js、白模或实验接口；指纹见专项manifest。
Chrome158/Cesium1.134.1/Windows/AMD780M，1280×720，真实DPR1。

`image-update-browser-delivery-2026-12-01.json` 为优化前后最终专项基准记录；
后续乘色和释放复核以 `image-update-browser-verified-2026-12-01.json` 为准（34项），
另补两套实际OverlayService复核以 `image-update-browser-services-2026-12-01.json` 为准（35项）。
覆盖旧图/新图屏幕像素、透明点击、源Property提交前不变、Canvas冻结/原地失效、
Canvas/Image/string、网络/解码/真实跨源污染/注入绘制失败、最新优先、真实网络乱序、
取消、未ready的native/3D/暂停往返、外部冲突、适配器native备份及strict重放、
解绑、两会话所有权、clear/destroy/重建。
网络夹具使用Playwright route延迟后继续真实请求：slow/transition450ms、older750ms、newer80ms；
加载期逐帧实际屏幕像素均旧红图且alpha255；切换后提交样本均新绿图alpha255，
不是固定帧数被当作成功。跨源污染由localhost图片在127.0.0.1页无crossOrigin产生。
绘制失败注入只作用于离屏屏幕draw，原图与点击保持一致。

清理实际从实体0/preRender0/postRender2/DOM Canvas1恢复同一基线；
引擎postRender2为主Viewer基线，不能称监听全零。
双会话测试使用公开会话；另直接创建两套OverlayService验证第二服务拥有的图片事务，
销毁首服务后仍成功绘制/命中；兼容矩阵继续保留双OverlayService。

截图：

- `image-update-loading-delivery`：真实请求暂停时，旧红图仍显示。
- `image-update-submitted-delivery`：检测屏幕绿像素后截图，新图已实际提交。
- `image-update-updated-final`：24设备产品图更新为离线外观，独立名称、轨迹/区域/刻度保留；
  鼠标点击仍24候选，见 `image-update-click24`。
- `image-update-loading-exploration` 截取晚于加载期，仅保留探索记录，不作为加载期证据。
- initial/final/browser旧记录保留；最终verified与manifest对应，不覆盖旧JSON。

完整兼容 `image-update-compatibility-delivery`：47项，33pass/13unsupported/1blocked。
旧strict私有ready仍blocked；新适配native与strict各pass，不能把旧blocked删掉冒称零阻塞。
原产品操作联合复验 `image-update-union-delivery`：
区域独占1、轨迹独占1、范围3/2/1、查看穿透24（在线奇数优先、同状态输入序）、
飞机中心仅飞机、透明角24，InfoWindow“确认选择设备1”反馈“已选择设备1”。
图层画面保持飞机/飞手>轨迹>区域/范围>设备>瓦片；独立名称没有合入图标。
组件不解释业务online枚举；业务应继续 `online ?? status ?? 0` 且仅Number(candidate)===1在线。
既有Label真实帧17项也重新运行全部通过，见 `image-update-label-regression-2026-12-01.json`。

## 成本、资源与限制

同场24图标/37Label/相同几何，1280×720/DPR1，可见且有焦点，
每组预热30真实帧、采样5秒，每6帧全量换24图，direct/transaction顺序执行。
原始局部CPU、每帧所有屏幕平面draw CPU和整帧间隔均保留于
`image-update-cost-delivery-2026-12-01.json`；后续释放复核见verified记录。
图片准备CPU包含创建24业务Canvas；draw CPU不包含Cesium几何/WebGL/GPU。
batchToObservedCommit包含6帧等待，不是精确事务延迟。

| 路径 | 准备CPU中位/p95 ms | 屏幕draw每帧中位/p95 ms | 整帧间隔中位/p95/max ms |
| --- | --- | --- | --- |
| 直接改图 | 1.9 / 2.5 | 0.8 / 28.3 | 15.6 / 43.8 / 52.1 |
| 事务替换 | 41.4 / 48.4 | 0.8 / 1.4 | 16.3 / 49.0 / 66.0 |

事务把快照/alpha准备移到调用阶段，不能只看draw下降宣称总成本改善。
以上表格使用最终verified记录；两组更新批次数49/42不同，不能用总量比较；每批Canvas分配24 / 约48.02，
事务额外24份快照，首次还有1个屏幕缓冲。
初版重复回读的 `image-update-cost-initial` 事务整帧p95约113ms，
保留诊断数据，最终白色快照复用后以delivery/verified为准。

存活资源设计口径（非GC/进程内存测量）：
每Entity已有一份当前纹理Canvas/alpha，待事务增加一份快照/alpha；
白色提交后即成为源与纹理共同引用，移除准备队列WeakMap项；
有乘色额外着色快照，失败/取消删除待处理引用。
每个发生事务的平面保留1个额外屏幕Canvas以交替绘制，不加DOM画布/Viewer/WebGL context；
销毁主动将两个屏幕buffer尺寸归零并删除节点引用。69实体/69登记/5 DOM Canvas、
pre1/post3测量前后相同；事务没有备份Entity或每请求场景listener。
清理按基线回归验证，未强制GC/测显存/离屏Canvas进程存活数。
调用方源ConstantProperty继续持有最后提交图片，这是外部实体所有权，解绑不清空它。

仍存在全量更新长帧；本轮不重跑100/500/1000容量试验，不撤销PHASE3严重长帧及
native1000 atlas16384上限结论。真实DPR>1、其他浏览器、移动端、上下文丢失、
小时级内存、复杂着色/异常Context、真实业务网络和详情/反制/光电请求未验。
id/deviceId/deviceNo/registrationId值及来源未改，选择到业务提交链路未执行。
模式往返的native几何/atlas本身仍有异步就绪窗口，本接口不承诺所有模式整场无闪烁。

## 检查与规范反馈

最终测试、类型、库构建、dist消费者、文档构建日志使用 `image-update-*-delivery/verified`
命名。中途类型检查曾发现公共导出遗漏和Canvas重载签名，已修复；
早期Label页图片按钮错误使用服务会话而非登记所有者，实际鼠标暴露后改用ordering，
最终按钮更新与24点击通过。早期错误不是最终通过证据。

| 已发现校验 | 状态/范围 |
| --- | --- |
| pnpm test | 通过，38文件216项，image-update-test-delivery日志 |
| pnpm type-check | 通过，src/playground，image-update-typecheck-final日志；最后服务夹具另复核 |
| pnpm build | 通过，194模块/合并声明，image-update-build-delivery日志 |
| dist声明消费者 | 通过，见PHASE3 TypeScript5.9.3完整命令，image-update-consumer-delivery空日志exit0 |
| pnpm docs:build | 通过，image-update-docsbuild-delivery日志 |
| git diff --check | 通过，image-update-diffcheck-delivery日志；前轮App.vue行尾提示不整改 |

前端编码规范试点交付反馈：

- 版本0.0.1；自动触发；同时应用diagnosing-bugs、Vue技能。
- ACTIVE MUST FCS-007/011/013/019/021–027/030/036；GUIDANCE FCS-014。
  028/029/032无依赖/全局状态新增；命名等PENDING未提升强制。
- FCS-036：实际控件“验收图片替换”“测量图片替换成本”“更新设备图片”均可访问；
  textarea关联“验收原始数据”，消息aria-live；初始化和运行时按钮禁用。
  产品“设备1”“确认选择设备1”等沿用真实可访问节点操作；未审计全站。
- lint/format未执行：package.json及仓库无相应现行脚本/配置。
  dist/build:plugin未执行：无应用/插件发布范围；未改配置或安装工具。
- 冲突无；前轮App.vue行尾提示保留，不做存量整改；无必须澄清PENDING项。
