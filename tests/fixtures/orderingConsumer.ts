// 仅使用构建产物的公共声明，验证消费者不依赖源码路径。
import type * as Cesium from "cesium";
import {
  createOverlayOrdering,
  CesiumOverlayService,
  OverlayService,
  type OrderedOverlayPick,
  type OverlayOrderingOptions,
  type OrderedImageInput,
  type OrderedImageCommit,
  OrderedImageUpdateError,
} from "../../dist/index";

export function checkOrderingConsumer(viewer: Cesium.Viewer, image: HTMLCanvasElement) {
  const options: OverlayOrderingOptions = { mode: "strict-2d", unsupported: "error" };
  const controller = createOverlayOrdering(viewer, options);
  const service = new OverlayService(viewer, { ordering: {} });
  const polygon = service.addPolygon({
    positions: [[120, 30], [121, 30], [121, 31]],
    renderMode: "primitive", layerOrder: 0, outlineWidth: 8,
  });
  const polygonBackend = service.getOrdering()?.getStatus().objects?.find(object => object.id === polygon.id)?.backend;
  const selected: "entity" | "primitive" | undefined = polygonBackend?.selected;
  const circle = service.addCircle({
    position: [120, 30, 20], radius: 100, renderMode: "auto", layerOrder: -1, outlineWidth: 8,
  });
  circle.setRadius(120);
  const circleBackend = service.getOrdering()?.getStatus().objects?.find(object => object.id === circle.id)?.backend;
  const circleEffective: "entity" | "primitive" | undefined = circleBackend?.effective;
  const legacy = new CesiumOverlayService(viewer, { ordering: {} });
  const original: Cesium.Entity = legacy.addIcon({
    image,
    layerOrder: 10,
    orderIndex: 0,
    interaction: { group: "items" },
  });
  legacy.getCoreService().setOverlayOrder(original, { pickPriority: 1 });
  const result: OrderedOverlayPick = service.pickOverlays({ x: 1, y: 1 } as Cesium.Cartesian2);
  const replace = (entity: Cesium.Entity, source: OrderedImageInput): Promise<OrderedImageCommit> =>
    controller.replaceImage(entity, source, { signal: new AbortController().signal }).catch((error: unknown) => {
      if (error instanceof OrderedImageUpdateError) console.info(error.code);
      throw error;
    });
  return {
    controller,
    service,
    legacy,
    original,
    result,
    selected,
    circleEffective,
    replace,
  };
}
