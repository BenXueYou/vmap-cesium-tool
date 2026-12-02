import * as Cesium from "cesium";
import type { OverlayOrder, OverlayOrderingSession, OverlayService } from "../../src/index";
import onlineUrl from "./assets/online.png";
import offlineUrl from "./assets/offline.png";
import productUrl from "./assets/card-fill.svg";

export const center = [116.39, 39.9] as const;
const statusOnline = new Image();
const statusOffline = new Image();
const product = new Image();
statusOnline.src = onlineUrl;
statusOffline.src = offlineUrl;
product.src = productUrl;
export const deviceImagesReady = Promise.all([
  statusOnline.decode(), statusOffline.decode(), product.decode(),
]);

/** 合成图标和名称，覆盖业务的 Canvas 输入与透明像素。 */
export function deviceImage(name: string, online: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 96;
  const context = canvas.getContext("2d")!;
  // 与业务 createDeviceMapIcon 一致：120×147 状态底图，默认产品图 54 像素居中于 y=57。
  context.drawImage(deviceIconImage(online), 50, 0, 60, 73.5);
  context.fillStyle = "#101e35";
  context.fillRect(6, 69, 148, 25);
  context.fillStyle = "#ffffff";
  context.font = "16px sans-serif";
  context.textAlign = "center";
  context.fillText(`${name} ${online ? "在线" : "离线"}`, 80, 88);
  return canvas;
}

/** 业务尺寸的状态底图与产品图；名称仍由独立 Label 验证。 */
export function deviceIconImage(online: boolean): HTMLCanvasElement {
  const icon = document.createElement("canvas");
  icon.width = 120;
  icon.height = 147;
  const iconContext = icon.getContext("2d")!;
  iconContext.drawImage(online ? statusOnline : statusOffline, 0, 0, 120, 147);
  const scale = Math.min(54 / product.naturalWidth, 54 / product.naturalHeight);
  const width = product.naturalWidth * scale;
  const height = product.naturalHeight * scale;
  iconContext.drawImage(product, (120 - width) / 2, 57 - height / 2, width, height);
  return icon;
}

export function aircraftImage(pilot: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 72;
  canvas.height = 72;
  const context = canvas.getContext("2d")!;
  context.fillStyle = pilot ? "#ffcb51" : "#fd699c";
  context.beginPath();
  context.arc(36, 36, 29, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#11203b";
  context.font = "bold 32px sans-serif";
  context.textAlign = "center";
  context.fillText(pilot ? "人" : "✈", 36, 47);
  return canvas;
}

// 保留业务白色中心虚线 GLSL 的计算，不把轨迹转换成 Canvas 路径。
const materialType = "OrderingWhiteCenter";
new Cesium.Material({
  fabric: {
    type: materialType,
    uniforms: {
      color: Cesium.Color.CYAN,
      dashLength: 24,
      dashPattern: 65280,
      innerRatio: 0.4,
    },
    source: `
      in float v_polylineAngle;
      czm_material czm_getMaterial(czm_materialInput inputValue) {
        czm_material material = czm_getDefaultMaterial(inputValue);
        float c = cos(v_polylineAngle);
        float s = sin(v_polylineAngle);
        vec2 position = mat2(c, s, -s, c) * gl_FragCoord.xy;
        float phase = fract(position.x / (dashLength * czm_pixelRatio));
        float mark = mod(floor(dashPattern / pow(2.0, floor(phase * 16.0))), 2.0);
        float edge = max(fwidth(inputValue.st.t), 0.001);
        float center = 1.0 - smoothstep(innerRatio * 0.5 - edge,
          innerRatio * 0.5 + edge, abs(inputValue.st.t - 0.5));
        material.emission = czm_gammaCorrect(vec4(mix(color.rgb, vec3(1.0), center * mark), color.a)).rgb;
        material.alpha = color.a;
        return material;
      }
    `,
  },
}).destroy();

class TextureMaterial implements Cesium.MaterialProperty {
  readonly isConstant = true;
  readonly definitionChanged = new Cesium.Event();
  getType(): string { return materialType; }
  getValue(): object {
    return {
      color: Cesium.Color.CYAN,
      dashLength: 24,
      dashPattern: 65280,
      innerRatio: 0.4,
    };
  }
  equals(other?: Cesium.MaterialProperty): boolean { return other === this; }
}

export function buildScenario(
  scene: OverlayOrderingSession,
  viewer: Cesium.Viewer,
  overlays: OverlayService,
  reverse: boolean,
  count = 4,
) {
  scene.clear();
  const pending: {
    options: Cesium.Entity.ConstructorOptions;
    order: OverlayOrder;
    target: string;
  }[] = [];
  const add = (
    options: Cesium.Entity.ConstructorOptions,
    order: OverlayOrder,
    target: string,
  ) => {
    pending.push({ options, order, target });
  };
  const devices = Array.from({ length: count }, (_, index) => ({
    index,
    online: index % 2 === 0,
    id: `device-${index + 1}`,
  }));
  devices.forEach((device) => {
    add({
      id: device.id,
      name: `设备${device.index + 1}`,
      position: Cesium.Cartesian3.fromDegrees(...center),
      billboard: {
        image: deviceImage(`设备${device.index + 1}`, device.online),
        width: 120,
        height: 72,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        disableDepthTestDistance: Infinity,
      },
    }, {
      layerOrder: 10,
      pickPriority: device.online ? 1 : 0,
      orderIndex: device.index,
    }, "device");
  });
  add({
    id: "area",
    name: "绘制区域",
    polygon: {
      hierarchy: Cesium.Cartesian3.fromDegreesArray([
        116.384, 39.897, 116.396, 39.897, 116.396, 39.903, 116.384, 39.903,
      ]),
      material: Cesium.Color.ORANGE.withAlpha(0.45),
      height: 0,
    },
  }, { layerOrder: 20, pickPriority: 0, orderIndex: 0 }, "area");
  [10, 20, 30].forEach((zIndex, index) => {
    add({
      id: `range-${zIndex}`,
      name: `监控范围${index + 1}`,
      position: Cesium.Cartesian3.fromDegrees(116.397, 39.9),
      ellipse: {
        semiMajorAxis: 170 + index * 70,
        semiMinorAxis: 170 + index * 70,
        material: Cesium.Color.BLUE.withAlpha(0.12),
        zIndex,
      },
    }, { layerOrder: 20, pickPriority: zIndex, orderIndex: index + 1 }, "range");
  });
  add({
    id: "trajectory",
    name: "飞行轨迹",
    polyline: {
      positions: new Cesium.CallbackProperty(() =>
        Cesium.Cartesian3.fromDegreesArray([116.382, 39.9, 116.398, 39.9]),
      false),
      width: 16,
      material: new TextureMaterial(),
      arcType: Cesium.ArcType.NONE,
      clampToGround: false,
    },
  }, { layerOrder: 30, pickPriority: 0, orderIndex: 0 }, "trajectory");
  [false, true].forEach((pilot, index) => {
    add({
      id: pilot ? "pilot" : "aircraft",
      name: pilot ? "飞手" : "飞机",
      position: Cesium.Cartesian3.fromDegrees(116.387 + index * 0.006, 39.9),
      billboard: {
        image: aircraftImage(pilot),
        width: 54,
        height: 54,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        disableDepthTestDistance: Infinity,
      },
    }, { layerOrder: 40, pickPriority: 0, orderIndex: index }, "aircraft");
  });
  if (reverse) pending.reverse();
  const detachers = new Map<string, () => void>();
  const entities = pending.map(({ options, order, target }) => {
    if (options.id === "area") {
      const area = overlays.addPolygon({
        id: "area",
        positions: [
          [116.384, 39.897], [116.396, 39.897], [116.396, 39.903], [116.384, 39.903],
        ],
        material: Cesium.Color.ORANGE.withAlpha(0.45),
        clampToGround: false,
        renderMode: "entity",
        outline: false,
        ...order,
        interaction: { group: target },
      }).getEntity();
      area.name = "绘制区域";
      return area;
    }
    const entity = viewer.entities.add(options);
    const detach = scene.attachOrderedEntity(entity, {
      ...order,
      interaction: { group: target, priority: target === "aircraft" ? 1 : 0 },
    });
    detachers.set(entity.id, detach);
    return entity;
  });
  return { entities, detachers };
}
