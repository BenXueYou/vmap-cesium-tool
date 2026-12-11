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

核心服务返回 [各添加方法对应的覆盖物实例](./OverlayService_API.md#创建方法)。兼容入口 `CesiumOverlayService` 返回根 `Entity`，通过 `getCoreService().setOverlayOrder(entity, order)` 更新，显隐和删除仍可使用兼容入口的原方法。

| 字段 | 二维分层规则 |
| --- | --- |
| `layerOrder` | 数值较大的层在上，也是交互第一排序条件。支持零和负值。值、十倍展开以及加最大槽位偏移后的结果须为安全整数。 |
| `pickPriority` | 同层交互第二排序条件，有限数值，越大越优先，默认 0。显示顺序独立于此字段。 |
| `orderIndex` | 有限数值。同层且同拾取优先级时，数值较小的候选优先。省略时采用稳定登记顺序。 |

每个逻辑层的覆盖物共享槽位 0–9。同一层的面填充共享槽位 0，全部边框在其上方共享槽位 1。圆环主线和内线分别使用槽位 1 和 2，点、图标、文字及独立线使用槽位 0。同槽位按稳定索引从小到大绘制，后绘制的成员在上。第十级及之后的组成部分仍绘制在槽位 9。较高逻辑层的全部成员在较低逻辑层的全部成员上方。

### 点击与共存

- `layerOrder` 只启用分层。点击仍依各添加入口既有的 `selectable`、回调以及交互启用条件。地理覆盖物可通过 `interaction.enabled: false` 排除，也可使用 `getOrdering()?.setInteractionGroups(groups)` 按 `interaction.group` 筛选。传空数组排除全部分层候选，传 `null` 取消组名筛选。分层候选按表中的三字段排序。
- 命中的填充、边框等成员先归到同一个根，再参与候选排序。有效的分层候选先于旧候选。默认点击消费 `pickOverlays(screenPosition).candidates` 的第一项，`onOverlayClick` 可读取同一份顺序。不可交互、隐藏或透明像素可穿透。
- 省略 `layerOrder` 的地理覆盖物沿用原显示与交互规则，仍可作为基础内容。就绪的分层地理覆盖物即使使用负值也显示在基础内容上方。旧会话保留其分组独占和排序规则。
- InfoWindow 始终浮在本服务体系的地理覆盖物上方。窗口之间显式分层的窗口在旧窗口上方，层值越大越靠上。新窗口同层时初始后创建者在前，点击在该层内置顶，`pickPriority` 不变。旧窗口仍可在旧窗口之间点击置顶，新窗口保持在上方。窗口实际接收点击的区域阻止同次点击传到地理覆盖物和地图，区域外仍走地图拾取。核心实例可用 `getWindowOrderingStatus()` 查询窗口状态。

### 更新和状态

使用 `setOverlayOrder(root, { layerOrder, pickPriority, orderIndex })` 更新已分层覆盖物。三个字段可分别传入，`root` 可以是根 `Entity` 或当前服务登记的字符串 ID。返回 `true` 表示服务已接受更新。需要准备资源时，显示与命中在提交后一起切换，失败保留先前已提交的结果。更新地理覆盖物的层序请使用此方法；窗口也可以调用 `InfoWindow.update({ layerOrder })`。

用 `getOrdering()?.getStatus()` 查询当前状态，或用 `getOrdering()?.onStatusChange(listener)` 订阅并保存返回的取消订阅函数。首次订阅会收到当前状态。

| 状态字段 | 读取方式 |
| --- | --- |
| `requested`、`effective` | 分别表示请求和当前生效的模式，值为 `native` 或 `strict-2d`。 |
| `phase` | `configured` 表示会话已配置且当前无登记对象；`preparing` 表示正在准备；`active` 表示已生效；`fallback` 表示当前使用原生显示。 |
| `reason`、`issues` | 判断状态原因与能力问题。例如编辑暂停为 `suspended`，维度切换为 `scene-mode`，资源或属性不受支持为 `unsupported`。 |
| `guarantees` | 用 `crossLayer`、`sharedSlots` 判断当前视觉保证。会话快照就绪时，`hitCompleteness` 可为 `complete`。服务的混合查询仍返回 `native-limited`，原生拾取可能遗漏遮挡候选。 |
| `objects` | 按根 ID 查询对象的 `configured`、`effective` 和 `reasons`。Polygon 和 Circle 还可读取 `backend`。准备时 `effective` 可能仍是上一版顺序。 |
| `resources`、`legacy` | `resources` 记录辅助 Viewer 数和捕获次数。服务同时拥有旧会话时，`legacy` 提供该会话状态。 |

同一 Viewer 上的服务共享地理分层及候选顺序；点击第一候选的根回调由所属服务触发。删除对象或销毁服务会清理其登记与资源。外部从集合移除根 Entity 时，也会释放该对象的分层资源。

### 图标和 SVG 换图

常规更新可调用 `Icon.setImage(image)` 或 `SVG.setSvg(svg)`，并通过状态观察准备和回退。需要等待指定图片提交或取消请求时，用 `getOrdering()?.replaceImage(root, image, { signal })`。分层 Icon 和 SVG 的根 Billboard 均可使用此接口。SVG 源字符串请交给 `setSvg`；`replaceImage` 的字符串参数应为可加载的图片 URL，例如 SVG data URL。

```ts
const icon = overlays.addIcon({
  position: [116.39, 39.9],
  image: "/icons/pin.png",
  layerOrder: 1,
});
const ordering = overlays.getOrdering()!;
const result = await ordering.replaceImage(icon.getEntity(), "/icons/active.png");
// result.phase === "draw-submitted"
```

成功时返回 `OrderedImageCommit`，其中 `image` 为已提交的 Canvas，`phase` 为 `draw-submitted`。显示和透明命中同步切换；失败保留已提交的图片和命中。处理异步拒绝时可读取 `OrderedImageUpdateError.code`，取值为 `prepare`、`draw`、`cancelled`、`superseded`、`detached`、`conflict`。同一对象的新请求取代旧请求。传入非当前会话拥有的分层实体会同步抛错。

### 编辑、绘制与场景切换

在 `OverlayService` 上开始编辑或通过 Draw、Mark 开始绘制时，共享 Viewer 的排序暂停。状态为
`phase: "fallback"`、`reason: "suspended"`，源覆盖物、绘制预览和编辑句柄交给 Cesium 原生显示与交互。此时排序候选为空，
`guarantees` 中的跨层与共享槽位保证均为 false，命中完整性为 `native-limited`。
直到该 Viewer 的最后一个暂停令牌释放，排序才可恢复。

编辑中的几何变化仍即时生效并触发现有 `change` 回调。`stopOverlayEdit()`、双击或关闭编辑模式
结束会话，并按原有语义触发 `end`，保留已经应用的几何变化。恢复期间，发生几何变化的对象
使用当前源几何完成准备，并同步提交像素和根拾取。若重新捕获失败，源几何继续以原生方式显示。

开始维度切换时即发布 `scene-mode` 回退，三维期间延续该状态。回到二维后可先观察到
`preparing`，在渲染准备完成后，`active` 表示跨层、共享槽位和完整命中保证恢复。
维度切换期间若仍有编辑或绘制会话持有暂停令牌，`reason` 优先显示 `suspended`。

自定义工具可使用 `suspendOverlayOrdering(viewer)`，在 `finally` 调用返回的释放函数。共享 Viewer 的其他暂停令牌仍然有效。

### 分层条件与限制

地理覆盖物分层需要二维场景、椭球地形和可用的辅助 WebGL 上下文。接入时通过 `getOrdering()?.getStatus()` 读取状态。用 `guarantees.crossLayer` 和 `guarantees.sharedSlots` 判断跨层顺序及同层内部绘制顺序是否生效。遇到 `fallback` 时，查看 `reason`、`issues` 和相关对象的 `reasons`。InfoWindow 通过 `getWindowOrderingStatus()` 独立查询。

- Polygon 与 Circle 的 `renderMode` 可传 `entity`、`primitive` 或 `auto`。符合条件的贴地纯色填充可用 Primitive。材质、样式或高度条件可能使其使用 Entity。通过 `status.objects[].backend` 查看实际后端和选型原因。
- 分层 Circle 的显式 `segments` 会报告 `unsupported-property:circle.segments`。分层 Rectangle 的 `renderMode: 'primitive'` 会报告 `unsupported-property:rectangle.renderMode`。
- 分层 Polyline 的图片与自定义材质，以及 Polygon、Circle 的图片与自定义填充，均不受支持。Icon 和 SVG 的图片资源需能被浏览器加载、解码并绘制到可读取的 Canvas。

大量添加覆盖物或频繁更新图片、文字、几何时，在目标设备和实际数据量下验证分层就绪时间及内容更新表现。

## 兼容平面会话

已有的 `createOverlayOrdering(viewer, options)` 会话仍可用 `attachOrderedEntity` 手动登记外部 Entity。多个会话共用同一 Viewer 时需使用一致的配置，解绑函数只清理登记。`OverlayServiceOptions.ordering` 只用于配置这类会话。

- 平面之间按 `layerOrder` 叠放。同一 `geometry` 平面保留 Cesium 原生绘制顺序，查询结果可能为 `native-limited`。
- 手动登记时通过 `interaction` 声明点击资格，旧会话仍按 `interaction.priority` 处理最高优先级命中组。
- 并用按覆盖物启用的分层时，从 `getOrdering()?.getStatus().legacy` 读取服务所拥有的兼容会话状态。独立会话可直接调用自身的 `getStatus()`。
