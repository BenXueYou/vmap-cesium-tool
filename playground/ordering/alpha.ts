import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { Circle } from "../../src/core/entities/Circle";
import { createOverlayOrdering } from "../../src/core/services/overlay/ordering/OverlayOrdering";

// 固定底色和相机，不依赖地图服务，用真实贴地圆捕捉分层泛白。
const viewer = new Cesium.Viewer("map", {
  baseLayer: false, skyBox: false, skyAtmosphere: false,
  baseLayerPicker: false, geocoder: false, homeButton: false,
  sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
  animation: false, timeline: false, infoBox: false, selectionIndicator: false,
  sceneMode: Cesium.SceneMode.SCENE2D,
});
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#859182");
viewer.scene.globe.showGroundAtmosphere = false;
viewer.scene.fog.enabled = false;
viewer.scene.postProcessStages.fxaa.enabled = false;
viewer.camera.setView({ destination: Cesium.Rectangle.fromDegrees(119.999, 29.999, 120.001, 30.001) });
const circle = new Circle(viewer, {
  position: [120, 30], radius: 60, outlineWidth: 2,
  outlineColor: "#ff9900", material: Cesium.Color.fromCssColorString("#ff6600").withAlpha(0.6),
  renderMode: "entity",
});
const ordering = createOverlayOrdering(viewer, {
  mode: "native", layers: [
    { layerOrder: -10, kind: "geometry" },
    { layerOrder: 0, kind: "geometry" },
    { layerOrder: 10, kind: "billboard" },
    { layerOrder: 20, kind: "geometry" },
  ],
});
const root = circle.getEntity();
viewer.entities.add(root);
ordering.attachOrderedEntity(root, { layerOrder: 0, interaction: { group: "areas" } });
const inner = (root as Cesium.Entity & { _innerEntity: Cesium.Entity })._innerEntity;
root.polygon!.zIndex = new Cesium.ConstantProperty(0);
inner.ellipse!.zIndex = new Cesium.ConstantProperty(0);
ordering.attachOrderedEntity(inner, { layerOrder: 0, root, interaction: { group: "areas" } });
const trail = viewer.entities.add({
  polyline: {
    positions: [Cesium.Cartesian3.fromDegrees(119.9992, 29.9995), Cesium.Cartesian3.fromDegrees(119.9992, 30.0005)],
    clampToGround: true, width: 6, material: Cesium.Color.ORANGERED.withAlpha(0.75),
  },
});
ordering.attachOrderedEntity(trail, { layerOrder: 0 });
const snapshot = document.createElement("canvas");
let snapshotRevision = 0;
viewer.scene.postRender.addEventListener(() => {
  snapshot.width = viewer.canvas.width;
  snapshot.height = viewer.canvas.height;
  const context = snapshot.getContext("2d")!;
  // 在同一绘制回调中拷贝，避免 preserveDrawingBuffer=false 的画布已被清空。
  const zIndex = (canvas: HTMLCanvasElement) => {
    let node: HTMLElement | null = canvas;
    while (node && node !== viewer.container) {
      if (node.style.zIndex) return Number(node.style.zIndex);
      node = node.parentElement;
    }
    return 0;
  };
  Array.from(viewer.container.querySelectorAll("canvas")).sort((left, right) => zIndex(left) - zIndex(right)).forEach((canvas) => {
    if (canvas.width && canvas.height && canvas.style.visibility !== "hidden" && !canvas.closest('[style*="display: none"]')) {
      context.drawImage(canvas, 0, 0, snapshot.width, snapshot.height);
    }
  });
  snapshotRevision++;
});
function sample() {
  const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(120, 30))!;
  const context = snapshot.getContext("2d")!;
  return {
    revision: snapshotRevision,
    status: ordering.getStatus(),
    center: [...context.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data],
    image: snapshot.toDataURL(),
  };
}
async function settle() {
  // Entity 切回原生会异步重建贴地批次；等待 ready，不能把未上屏帧当参照。
  await new Promise<void>((resolve, reject) => {
    const start = performance.now();
    const check = () => {
      if (viewer.dataSourceDisplay.update(viewer.clock.currentTime)) resolve();
      else if (performance.now() - start > 10000) reject(new Error("原生几何准备超时"));
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
  await new Promise<void>((resolve) => {
    let count = 8;
    const off = viewer.scene.postRender.addEventListener(() => {
      if (--count === 0) { off(); resolve(); }
    });
    viewer.scene.requestRender();
  });
}
Object.assign(window, {
  alphaRegression: {
    viewer, ordering, circle, inner, sample, trail,
    addOverlap() {
      const overlap = new Circle(viewer, {
        position: [120.0004, 30.0001],
        radius: 45,
        outlineWidth: 2,
        outlineColor: "#18d17e",
        material: Cesium.Color.fromCssColorString("#18d17e").withAlpha(0.35),
        renderMode: "entity",
      });
      const entity = viewer.entities.add(overlap.getEntity());
      const overlapInner = (entity as Cesium.Entity & { _innerEntity: Cesium.Entity })._innerEntity;
      // 同平面沿用原生 zIndex；固定参照顺序，避免异步批次重建顺序干扰颜色断言。
      entity.polygon!.zIndex = new Cesium.ConstantProperty(1);
      overlapInner.ellipse!.zIndex = new Cesium.ConstantProperty(1);
      const detach = ordering.attachOrderedEntity(entity, { layerOrder: 0 });
      const detachInner = ordering.attachOrderedEntity(overlapInner, { layerOrder: 0, root: entity });
      return () => { detach(); detachInner(); overlap.destroy(); };
    },
    async compare(alpha = 0.6, background = "#859182", radius = 60) {
      viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString(background);
      circle.update({
        radius, position: [120, 30], outlineWidth: 2,
        material: Cesium.Color.fromCssColorString("#ff6600").withAlpha(alpha),
      });
      ordering.setMode("native");
      await settle();
      const native = snapshot.getContext("2d")!.getImageData(0, 0, snapshot.width, snapshot.height);
      const original = sample();
      ordering.setMode("strict-2d");
      await settle();
      const strict = snapshot.getContext("2d")!.getImageData(0, 0, snapshot.width, snapshot.height);
      Object.assign(window, { alphaFrames: { native: original.image, strict: snapshot.toDataURL() } });
      let maximum = 0, differences = 0;
      for (let index = 0; index < native.data.length; index++) {
        const difference = Math.abs(native.data[index] - strict.data[index]);
        maximum = Math.max(maximum, difference);
        if (difference > 3) differences++;
      }
      const context = Array.from(viewer.container.querySelectorAll("canvas")).find((canvas) => canvas.style.visibility === "hidden")!
        .getContext("webgl2")!;
      return {
        alpha, background, radius, maximum, differences,
        nativeCenter: original.center, strictCenter: sample().center,
        status: ordering.getStatus(),
        // 从输出画布读取边框和填充 alpha，不把最终不透明底图掩盖的问题漏掉。
        outputAlpha: Array.from(viewer.container.querySelectorAll("canvas")).filter((canvas) => canvas !== viewer.canvas && canvas.style.visibility !== "hidden")
          .map((canvas) => {
            const ctx = canvas.getContext("2d")!;
            const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(120, 30))!;
            return [...ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data];
          }),
        contextAlpha: context.getContextAttributes()?.alpha,
      };
    },
    async layers() {
      const image = document.createElement("canvas");
      image.width = image.height = 32;
      const context = image.getContext("2d")!;
      context.fillStyle = "#0000ff";
      context.fillRect(0, 0, 32, 32);
      const icon = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(120, 30),
        billboard: { image, width: 32, height: 32, disableDepthTestDistance: Infinity },
      });
      const rectangle = viewer.entities.add({
        rectangle: {
          coordinates: Cesium.Rectangle.fromDegrees(119.9999, 29.9999, 120.0001, 30.0001),
          material: Cesium.Color.YELLOW.withAlpha(0.5),
        },
      });
      const offIcon = ordering.attachOrderedEntity(icon, { layerOrder: 10 });
      const offArea = ordering.attachOrderedEntity(rectangle, { layerOrder: 20 });
      // 新平面的异步图元需首次绘制完成，再进入固定帧断言。
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await settle();
      const above = sample().center;
      ordering.setOverlayOrder(rectangle, { layerOrder: -10 });
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await settle();
      const below = sample().center;
      offArea();
      offIcon();
      viewer.entities.remove(rectangle);
      viewer.entities.remove(icon);
      await settle();
      const cleared = sample().center;
      return { above, below, cleared, status: ordering.getStatus() };
    },
    async lifecycle() {
      const point = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, Cesium.Cartesian3.fromDegrees(120, 30))!;
      const picked = ordering.pickOverlays(point).candidates.some((candidate) => candidate.root === root);
      const hidden = circle.getEntity().polygon!.show!.getValue(viewer.clock.currentTime);
      const resume = ordering.suspend();
      await settle();
      const suspended = ordering.getStatus().effective;
      resume();
      await settle();
      const restored = ordering.getStatus().effective;
      const restoredStatus = ordering.getStatus();
      viewer.scene.morphTo3D(0);
      await settle();
      const three = ordering.getStatus().effective;
      viewer.scene.morphTo2D(0);
      await settle();
      const two = ordering.getStatus().effective;
      ordering.destroy();
      const sourceRestored = circle.getEntity().polygon!.show?.getValue(viewer.clock.currentTime) !== false;
      viewer.destroy();
      return { picked, hidden, suspended, restored, three, two, sourceRestored, restoredStatus, canvases: document.querySelectorAll("#map canvas").length };
    },
  },
});
