# 二维覆盖物分层与拾取

## 按覆盖物启用

创建二维 Viewer 后，给任一覆盖物的添加选项传入 `layerOrder` 即可启用分层。十个添加方法均支持这一用法，服务构造时可省略 `ordering`。

```ts
import { OverlayService } from "@xingm/vmap-cesium-toolbar";

const overlays = new OverlayService(viewer);
const marker = overlays.addMarker({
  position: [116.39, 39.9],
  layerOrder: 0,
  selectable: true,
});
overlays.setOverlayOrder(marker.getEntity(), { layerOrder: 2 });
const status = overlays.getOrdering()?.getStatus();
```

核心服务继续返回原覆盖物实例。兼容入口 `CesiumOverlayService` 继续返回原 `Entity`，通过 `getCoreService().setOverlayOrder(entity, order)` 更新，显隐和删除仍可使用兼容入口的原方法。

| 字段 | 二维分层规则 |
| --- | --- |
| `layerOrder` | 数值较大的层在上，也是交互第一排序条件。支持零和负值。值、十倍展开以及加最大槽位偏移后的结果须为安全整数。 |
| `pickPriority` | 同层交互第二排序条件，有限数值，越大越优先，默认 0。显示顺序独立于此字段。 |
| `orderIndex` | 同层且同拾取优先级时，数值较小的候选优先。省略时采用稳定登记顺序。 |

每个逻辑层的覆盖物共享槽位 0–9。同一层的面填充共享槽位 0，全部边框在其上方共享槽位 1。圆环主线和内线分别使用槽位 1 和 2，点、图标、文字及独立线使用槽位 0。同槽位使用稳定绘制顺序。第十级及之后的组成部分仍绘制在槽位 9。较高逻辑层的全部成员在较低逻辑层的全部成员上方。

### 点击与共存

- `layerOrder` 只启用分层。点击仍依各添加入口既有的 `selectable`、回调以及交互启用条件。可用分组筛选资格，分层候选的顺序由表中的三字段决定。
- 命中的填充、边框等成员先归到同一个根，再参与候选排序。有效的分层候选先于旧候选。默认点击消费 `pickOverlays(screenPosition).candidates` 的第一项，`onOverlayClick` 可读取同一份顺序。不可交互、隐藏或透明像素可穿透。
- 省略 `layerOrder` 的地理覆盖物沿用原显示与交互规则，仍可作为基础内容。就绪的分层地理覆盖物即使使用负值也显示在基础内容上方。旧会话保留其分组独占和排序规则。
- InfoWindow 始终浮在本服务体系的地理覆盖物上方。窗口之间显式分层的窗口在旧窗口上方，层值越大越靠上。新窗口同层时初始后创建者在前，点击在该层内置顶，`pickPriority` 不变。窗口实际接收点击的区域阻止同次点击传到地理覆盖物和地图，区域外仍走地图拾取。核心实例可用 `getWindowOrderingStatus()` 查询窗口状态。

### 更新和状态

使用 `setOverlayOrder(root, { layerOrder, pickPriority })` 更新整组成员。服务先校验并准备，再同步切换显示顺序与命中顺序。失败保留先前已提交的顺序。需要更换图片时使用覆盖物的更新接口或排序会话的图片事务，并等待准备结果。

从 `getOrdering()?.getStatus()` 读取 `phase`、`reason`、`guarantees` 和各对象的 `configured`、`effective`、`reasons`。准备中可暂时显示原生内容。二维就绪后以 `guarantees.crossLayer` 和 `guarantees.sharedSlots` 判断视觉保证；旧会话状态可在 `legacy` 下独立查询。三维、场景变形、编辑或绘制暂停以及不支持的资源会使地理覆盖物退出严格排序，返回二维且资源准备完毕后恢复。十槽位快照就绪时可报告 `hitCompleteness: "complete"`；混合服务的 `pickOverlays().completeness` 仍为 `native-limited`，Cesium 原生命中可能遗漏遮挡候选。

### 属性、后端与实测资源

各类型已观察的属性、条件与限制见[公开属性与容量](./OverlayOrderingEvidence.md)。Polygon 与 Circle 支持 `entity`、`primitive`、`auto`，贴地纯色等符合条件时可用 Primitive，图案、样式或高度条件可能选择 Entity。查询 `status.objects[].backend` 可区分请求、选型、实际后端及原因。Rectangle 的显式 `primitive` 和分层 Circle 的 `segments` 有明确限制。

混合验收覆盖 79 个场景、959 条观测和 8 档容量。跑通的最高档为 108 个对象 / 108 层，在该环境中用时 31.28 秒；144 个对象 / 144 层在 40 秒等待窗结束时仍在准备。环境、逐档数据与测量限制见[公开属性与容量](./OverlayOrderingEvidence.md#容量实测)。

## 旧平面排序会话

以下接口用于已有的 `createOverlayOrdering` 平面会话及手动登记的 Entity。组件添加方法的显式 `layerOrder` 遵循上面的按对象规则。

## 适用能力

- `billboard` 平面内按 `layerOrder` 降序、`pickPriority` 降序、`orderIndex` 升序显示和拾取。
- 不同平面按 `layerOrder` 叠放；每个 `geometry` 平面使用独立透明 Cesium Viewer。
- **同一 geometry 平面内部保留原生 pass/zIndex**，`pickPriority/orderIndex` 只影响候选，
  不能保证任意几何之间的视觉顺序。需要跨类型严格顺序时配置不同平面。
- 几何接受 Entity 的 polygon、ellipse、rectangle、polyline，复用原 Property/MaterialProperty。
  不改高度、CallbackProperty、ArcType、GLSL、贴地 zIndex 或原实体集合归属。
- 图标平面接受独立 Label 或同一 Entity 的 Billboard+Label；两者共享排序，
  同一 Entity 内文字绘制在图标之后；独立名称与图标同root且顺序元数据相等时文字在上。
  Label 保留独立源 Entity/Graphics/Property，
  文字、字体、颜色、描边、背景及 padding、水平原点、TOP/CENTER/BOTTOM、
  pixelOffset、scale、distanceDisplayCondition 按当前帧读取。
  必须显式 `disableDepthTestDistance: Infinity`，heightReference 为 NONE、eyeOffset 为零；
  字体限定为业务已验的 `14px sans-serif` / `16px sans-serif`，其他字体明确报错或整场回退。
  BASELINE、各种 byDistance 与几何同 Entity 的 Label 不支持，报错或整场回退。
  文字通过浏览器 Canvas 测量/光栅化，非 Cesium SDF 像素复刻，描边边缘、字距可能不同。
  当前真实验收覆盖业务的14/16px sans-serif中文名称、多行倒计时及数字/角度。
  不保证任意字体、文字排版和多语言与原生完全一致，依赖原生字形效果时应整场native。
- 仅支持椭球地形。Point、Model、任意 Primitive、粒子及非零 Billboard eyeOffset、
  alignedAxis、贴地 Billboard、distanceDisplayCondition、各种 byDistance、imageSubRegion、
  sizeInMeters、BASELINE 原点均未支持，显式报错或整场回退。
  源码中 Circle/Polygon 的 `*-primitive` 根对象也不属于 Entity 几何支持范围。
  若业务确需现有 Primitive 后端，使用 `unsupported: "native"` 保留原效果并检查状态；
  不可无审核地修改业务 renderMode。
- 图标接受 string、HTMLCanvasElement、HTMLImageElement；支持像素尺寸、scale、rotation、
  pixelOffset、CENTER/TOP/BOTTOM 与水平原点、Color 乘色及显隐。
  显示和命中使用相同图像快照和投影，透明像素向下穿透。
- 三维及变形阶段恢复原生；严格屏幕顺序只在二维生效。

示例默认四平面：10 图标、20 几何、30 几何、40 图标。
几何按需创建辅助 Viewer；示例共三个 WebGL 上下文、两个屏幕 Canvas。
该成本比实验参照更高，优点是轨迹/区域跨平面顺序明确。
当前机器已执行100/500/1000对象、分散/重叠/屏外、运动与刷新帧时间分位数测量，
并不等于这些规模均满足生产要求。低端硬件、移动端、上下文丢失和长时间稳定性未验收。
连续变形、多世界、日期变更线、真实地形/3DTiles和非标准投影未专项验收。
几何解绑删除对应镜像；编辑/维度暂停保留隐藏镜像、同步数据源，恢复时复用。
几何属性改变或跨平面调整后仍需异步就绪。频繁几何增删尚不具备性能验收。

## 创建与所有权

```ts
import {
  createOverlayOrdering,
  OverlayService,
} from "@xingm/vmap-cesium-toolbar";

const ordering = createOverlayOrdering(viewer, {
  mode: "strict-2d", // 默认 native
  unsupported: "error", // 或 native，默认 error
  layers: [
    { layerOrder: 10, kind: "billboard" },
    { layerOrder: 20, kind: "geometry" },
    { layerOrder: 30, kind: "geometry" },
    { layerOrder: 40, kind: "billboard" },
  ],
});
const overlays = new OverlayService(viewer, {
  ordering: {}, // 加入已有 Viewer 配置
});
```

同 Viewer 共享管理器和一个 LEFT_CLICK 协调器。无参数或空配置加入已有配置，
显式不同配置立即报错。首个存活会话是控制器，可修改模式和交互分组；
其销毁后控制权按创建顺序转移。其余会话只管理自己的登记。
`OverlayService` 在只有普通原生覆盖物时沿用原生拾取、默认 16 项上限和原选择入口。
即使 `ordering.mode === "native"`，新接口也使用显式登记元数据排序，不能把它称为纯原生拾取。

```ts
const entity = viewer.entities.add({ /* 原来的 Entity 选项 */ });
const detach = ordering.attachOrderedEntity(entity, {
  layerOrder: 10,
  pickPriority: 1,
  orderIndex: 0,
  interaction: { group: "items", priority: 0 },
});

ordering.setOverlayOrder(entity, { pickPriority: 0 });
detach(); // 幂等；只恢复接管属性和移除镜像，不删除原实体
ordering.clear(); // 解绑本会话所有对象
ordering.destroy(); // 同时移除本会话订阅和暂停令牌，幂等
```

实体、集合、父子关系和业务对象生命周期始终由原调用方负责。
原实体 `show` 不会因分层而改为 false；接管的是 Graphics.show。
直接更换 Graphics、Graphics.show 和其他 Property 会同步；
解绑恢复被接管的原 Property，接管后明确更新的可见性保留最新值。
也可用 `updateSourceVisibility(entity, property)` 同时更新实体上被接管 Graphics 的显示资格。
可主动调用 detach。已登记 Entity 或逻辑根从登记时所在的 EntityCollection 移除时，会话自动解绑。
同一 Entity 不允许重复登记；其他会话不能更新其顺序。
`root` 为显式逻辑根，默认 entity；根和子实体/备份纹理分别登记，候选按根去重。
备份必须使用与原对象一致的顺序及交互元数据。

## 旧会话与服务共用

```ts
const icon = overlays.addIcon({
  position: [116.39, 39.9],
  image: canvas,
  layerOrder: 10,
  pickPriority: 1, // 复用既有字段；组件不解释在线枚举
  orderIndex: inputIndex,
  interaction: { group: "items" },
  onClick: handleClick,
});
overlays.setOverlayOrder(icon.getEntity(), { pickPriority: 0 });
overlays.setOverlayPickPriority(icon.getEntity(), 1); // 同步新顺序
overlays.pickOverlays(position);
overlays.onOverlayClick(handleOrderedClick);
overlays.getOrdering()?.getStatus();
```

服务显式配置 `ordering` 时可以用 `attachOrderedEntity` 将外部 Entity 登记到旧平面会话，解绑保留实体。示例中的图标通过 `addIcon` 启用十槽位，可与该会话共存。

## 旧会话的分组与交互

```ts
ordering.setInteractionGroups(["items", "symbols"]);
// symbols 的 interaction.priority 可大于 items。
// 高交互优先级命中后独占，底下 items 不同时触发。
ordering.setInteractionGroups(["regions"]); // 选择工具只允许区域
ordering.setInteractionGroups([]); // 所有已登记对象穿透
ordering.setInteractionGroups(null); // 允许所有显式具备 interaction 的组
```

`interaction.enabled` 默认 true；**省略整个 interaction 则不可交互**。
组名由调用方定义，不是组件内的设备/飞机枚举。
选择模式退出时重新设置查看分组。显示层级不决定哪些对象拦截点击。
组内候选只排序一次，去重后以同一数组构造卡片和回调。

```ts
const result = ordering.pickOverlays(screenPosition);
// result: { candidates, completeness, status }
// candidate: { entity, root, layerOrder, pickPriority, orderIndex, interaction }
const off = ordering.onOverlayClick((event) => {
  // 同一 Viewer 的监听接收同一全局命中结果，附带 position。
  // 仅需要本服务对象时，按 root 显式筛选，不重新排序。
  showCards(event.candidates);
});
```

二维图标候选使用屏幕快照，无16项上限；当前允许交互的组全为图标时 completeness 为 complete。
有原生几何参与查询、或处于原生回退时为 native-limited。
内部不传固定 drillPick limit，但这不等于引擎能返回任意遮挡/半透明几何的完整列表。
几何创建或维度切换后异步构建期间，可能短暂空命中；
status 表示模式/能力，不是所有几何纹理的 ready 保证。
`entries` 和拾取结果的顺序元数据是快照；更新顺序后重新拾取或读取 entries。

当同一 Viewer 有统一分层覆盖物时，OverlayService 共用一个点击处理器和同一份候选顺序。各服务的
`onOverlayClick` 订阅都能读取该次候选，第一项由其所属服务处理选中与覆盖物自身的点击回调。
仅有旧对象的服务也会参与混合拾取。独立的 `createOverlayOrdering` 会话继续提供旧平面候选及事件。
混合候选的 `status` 描述统一分层。服务拥有旧会话时，`status.legacy` 与 `getStatus().legacy` 也提供旧会话状态。
独立旧会话的状态从该会话查询。
点击防抖和 selectable 继续生效。旧会话保留最高交互组独占。
仅一个服务拥有某根实体，所以不会同时回调图标与底下设备。
应用层可使用统一事件处理列表，再由服务选择单个目标。
**协调器无法阻止未接入的业务独立 ScreenSpaceEventHandler，也不接管 Cesium 默认 selectedEntity 事件。**

## 编辑、绘制与按需绘制

OverlayService 编辑、setDrawInteractionActive 及 DrawService 绘制时自动申请 Viewer 级暂停令牌：
恢复原生显示，协调器暂停派发，原生编辑控制点照常工作，结束后恢复分层。
多个工具的令牌互不覆盖。MarkService 通过自己的 OverlayService/DrawService 复用该机制，
不迁移 Draw 注册表或代替 Mark/Draw 删除实体。自行实现工具时：

```ts
const resume = ordering.suspend();
// 或 suspendOverlayOrdering(viewer)，之后加入的会话也遵循暂停状态
try {
  // 使用现有原生编辑/绘制流程
} finally {
  resume();
}
```

使用服务注册的覆盖物进行选中/高亮/编辑；外部 attach 仅负责排序与拾取，
不会自动加入某个服务的 selection 注册表。Mark/Draw 完成的 Entity 可显式登记，
工具可显式解绑。源 Entity 从集合移除时，会话释放对应的排序资源。
销毁会话会解绑自己的登记并释放自己的暂停令牌。销毁服务还会删除该服务创建的覆盖物。

Camera/Entity 定义变化、图片完成解码及辅助场景的异步 requestRender 会唤醒主场景。
Canvas 原地像素变化必须显式通知：

```ts
context.fillText("新名称", x, y);
ordering.invalidateImage(entity);
```

纹理按引用、src、尺寸、revision、Color 缓存；图片/颜色变化时复制和回读一次，
相机移动/旋转/缩放/拾取不逐帧 getImageData。同一 HTMLImageElement 换 src 会重建；
尚未解码的新图暂用旧快照，load 后请求绘制。Canvas 仍是同一对象时由 revision 确认修改。
异步业务响应是否过期仍由业务检查，样例有 revision 防止旧结果覆盖重建后的对象。
CallbackProperty 的持续动画需要应用继续驱动帧，不能把 requestRender 模式当作动画时钟。

污染图片、加载失败、初始化/渲染错误会通过状态报告并恢复原生；
修正图片后 invalidateImage 或更换属性可重试。不会静默吞掉错误并继续宣称严格分层有效。
该缓存不等同于 Cesium 原生 Billboard atlas 的 ready；
业务现有依赖私有 collection.ready 的备份流程已在忠实夹具中确认阻塞：
严格分层接管后备份的 Graphics.show 为false，120个真实绘制帧后仍不ready，
待提交新图未应用；原生对照可结束。不能直接叠加运行，也不能把decode当成原生上传完成。
本轮独立严格图片路径与保留原生ready分支的显式适配见下文；
原业务必须迁移后才能使用，旧流程本身没有被隐式修改。

## 图片替换事务

`replaceImage` 是新的显式图片写入入口。只在本会话拥有该实体且当前
`getStatus().effective === "strict-2d"` 时开始；错误所有者、未登记、没有生效的strict
同步抛错。准备失败等异步错误拒绝Promise；必须处理拒绝。
旧的直接修改 `image` / `invalidateImage` 契约不变，不会被偷偷转换成事务。

```ts
const abort = new AbortController();
try {
  const result = await ordering.replaceImage(entity, nextImage, { signal: abort.signal });
  // phase === "draw-submitted"：屏幕Canvas已提交，显示与alpha命中使用同一快照。
  // 不表示浏览器合成、显示器扫描或GPU完成。
} catch (error) {
  // OrderedImageUpdateError.code：prepare / draw / cancelled /
  // superseded / detached / conflict。失败保留上一张已提交图片。
}
// 可在加载/准备/等待绘制期间取消。
abort.abort();
```

支持string、HTMLImageElement、HTMLCanvasElement。请求时复制Canvas；异步图片加载后复制，
检查非空、读取alpha，单边最多8192且总像素不超过16777216。准备期间源image Property不变，
原图继续显示。白色乘色复用已准备快照与alpha；其他乘色沿用独立着色快照。
事务帧先完整绘制到离屏屏幕缓冲，成功后交换屏幕Canvas节点及命中投影，
才显式把源 `billboard.image` 写为 `new ConstantProperty(result.image)`。
因此调用此API明确授权更换image Property；CallbackProperty身份不保留，show Property、
Entity、集合、parent和独立Label均不改。返回Canvas需要原地修改时仍须 `invalidateImage(entity)`。

同一Entity最新请求优先，旧请求以 `superseded` 拒绝且过期加载不能回写。
外部更换Billboard、image Property或其当前求值时以 `conflict` 拒绝，不覆盖外部改图。
原地修改输入HTMLImageElement的src期间不得复用该输入发起不同版本请求；使用独立Image或string URL，
Canvas输入则在每次调用时冻结像素。
网络/解码/污染/快照尺寸失败是 `prepare`；事务绘制失败是 `draw`，两者保留旧图与旧alpha，
不因这一失败将全场宣称为native成功。原有非事务直接改图的运行时回退行为仍然保留。

请求开始后若切到native、3D/变形或编辑暂停，事务继续保留旧源图并等待strict绘制恢复，
此时“已准备”不等于“已提交”。隐藏/不可投影对象也等待其实际绘制，不设固定帧数成功或默认超时。
不再需要等待时使用AbortSignal；detach、clear、destroy以 `detached` 拒绝并移除加载监听。
另一个会话销毁不会取消当前所有者的请求；最后会话销毁会释放事务/平面缓冲。
提交只证明Canvas绘制命令已成功发出，屏外裁剪不代表用户已看见像素。

native期间不能新建此事务，也不提供通用原生atlas ready通知。
业务适配时，应在native保留原图片更新器的ready/parent流程，在strict调用本接口；
有效模式改变时取消旧分支并重放最新输入，dispose同时清理分支和状态订阅。
所有updater须先dispose，再detach/删除实体，不能让原生备份与strict事务并行。
业务实际待替换点为 `useLargeScreenDeviceRenderer.ts` 创建 `createDeviceBillboardImageUpdater` 的工厂调用，
既有imageKey/缓存身份校验、copy Canvas、update/dispose调用和独立名称继续保留。
业务仓库本轮只读，尚未实际接入。

专项历史验证包含真实浏览器35项、兼容矩阵47项及同场24图标/37Label图片更新成本；
相关试验记录已清理，不能代替后续业务接入验证。
事务引入一份待处理快照/alpha和每活跃图标平面一个额外屏幕缓冲；
它修复ready等待路径，不解决高频全量换图容量问题。

已经加载失败且无有效像素的 HTMLImageElement 会被能力检查报告。
运行时失败回退时，该无效图标保持隐藏，避免引擎atlas因0尺寸停止渲染；
其他对象恢复原生。修复图片后恢复分层；解绑仍恢复调用方原有show和image Property。

## 状态与错误

```ts
ordering.setMode("strict-2d");
const offStatus = ordering.onStatusChange((status) => {
  // requested/effective: native | strict-2d
  // reason: requested | active | scene-mode | unsupported | suspended | preparing
  // issues: string[]
});
```

### 编辑、绘制与场景切换

在 `OverlayService` 上开始编辑或通过 Draw、Mark 开始绘制时，共享 Viewer 的排序暂停。状态为
`suspended`，源覆盖物、绘制预览和编辑句柄交给 Cesium 原生显示与交互。此时排序候选为空，
`guarantees` 中的跨层与共享槽位保证均为 false，命中完整性为 `native-limited`。
直到该 Viewer 的最后一个暂停令牌释放，排序才可恢复。

编辑中的几何变化仍即时生效并触发现有 `change` 回调。`stopOverlayEdit()`、双击或关闭编辑模式
结束会话，并按原有语义触发 `end`，保留已经应用的几何变化。恢复期间，发生几何变化的对象
使用当前源几何完成准备，并同步提交像素和根拾取。若重新捕获失败，源几何继续以原生方式显示。

开始维度切换时即发布 `scene-mode` 回退，三维期间延续该状态。回到二维后可先观察到
`preparing`，在渲染准备完成后，`active` 表示跨层、共享槽位和完整命中保证恢复。
维度切换期间若仍有编辑或绘制会话持有暂停令牌，状态优先显示 `suspended`。

unsupported:error 在登记/切换/不兼容的顺序更新时抛 OverlayOrderingCapabilityError；
运行时属性改变、异步纹理或渲染错误通过状态报告、整场回退，不在渲染回调抛异常。
unsupported:native 对已知不支持特性允许登记但整场回退；不能局部静默分层。
修正全部能力问题且回到二维后自动恢复。
不启用 ordering 的旧服务与适配器无需修改。
