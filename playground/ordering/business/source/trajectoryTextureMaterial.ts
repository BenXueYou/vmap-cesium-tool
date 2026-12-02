import * as Cesium from "cesium";
import type { TrajectoryTexture } from "./trajectoryTexture";

const materialType = "TrajectoryWhiteCenter";
const source = `
uniform vec4 color;
uniform float dashLength;
uniform float dashPattern;
uniform float innerRatio;
in float v_polylineAngle;

czm_material czm_getMaterial(czm_materialInput materialInput)
{
    czm_material material = czm_getDefaultMaterial(materialInput);
    float c = cos(v_polylineAngle);
    float s = sin(v_polylineAngle);
    vec2 position = mat2(c, s, -s, c) * gl_FragCoord.xy;
    float phase = fract(position.x / (dashLength * czm_pixelRatio));
    float bitIndex = floor(phase * 16.0);
    float mark = mod(floor(dashPattern / pow(2.0, bitIndex)), 2.0);
    float distanceToCenter = abs(materialInput.st.t - 0.5);
    float edge = max(fwidth(materialInput.st.t), 0.001);
    float center = 1.0 - smoothstep(innerRatio * 0.5 - edge, innerRatio * 0.5 + edge, distanceToCenter);
    vec4 resultColor = vec4(mix(color.rgb, vec3(1.0), center * mark), color.a);
    resultColor = czm_gammaCorrect(resultColor);
    material.emission = resultColor.rgb;
    material.alpha = resultColor.a;
    return material;
}
`;

let registered = false;
const registerMaterial = () => {
  if (registered) return;
  // Fabric 构造器注册类型，随后 Entity 可通过 Material.fromType 创建材质。
  const template = new Cesium.Material({
    fabric: {
      type: materialType,
      uniforms: {
        color: Cesium.Color.WHITE,
        dashLength: 48,
        dashPattern: 65535,
        innerRatio: 0.4,
      },
      source,
    },
  });
  template.destroy();
  registered = true;
};

// 一个实体同时绘制连续彩色底线与白色中心纹理，避免重合实体的深度冲突。
export class TrajectoryTextureMaterialProperty {
  readonly isConstant = true;
  readonly definitionChanged = new Cesium.Event();

  constructor(
    private readonly color: Cesium.Color,
    private readonly texture: TrajectoryTexture,
  ) {
    registerMaterial();
  }

  getType(_time?: Cesium.JulianDate) {
    return materialType;
  }

  getValue(_time?: Cesium.JulianDate, result: Record<string, any> = {}) {
    result.color = Cesium.Color.clone(this.color, result.color);
    result.dashLength = this.texture === 2 ? 16 : 48;
    result.dashPattern = this.texture === 0 ? 65535 : this.texture === 3 ? 0xff18 : 0xff00;
    result.innerRatio = 0.4;
    return result;
  }

  equals(other?: Cesium.MaterialProperty): boolean {
    return other === this || (
      other instanceof TrajectoryTextureMaterialProperty &&
      this.texture === other.texture &&
      Cesium.Color.equals(this.color, other.color)
    );
  }
}
