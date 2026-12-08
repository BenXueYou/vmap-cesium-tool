/**
 * 从黑、白不透明参照帧恢复预乘颜色及覆盖 alpha。
 *
 * Cesium 1.134 的透明地球分类和 OIT 输出不能直接用于透明画布。
 * 参照帧保留原生贴地、材质和混合；B = C*a，W = C*a + (1-a)。
 * 一个分层管理器共享一个 GPU 合成器，不为每个对象增加上下文。
 */
export class OrderedGeometryComposite {
  private readonly canvas = document.createElement("canvas");
  private readonly gl: WebGLRenderingContext;
  private readonly program: WebGLProgram;
  private readonly buffer: WebGLBuffer;
  private readonly textures: WebGLTexture[];

  constructor() {
    const gl = this.canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!gl) throw new Error("透明几何合成器无法创建 WebGL 上下文");
    this.gl = gl;
    const shaders: WebGLShader[] = [];
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(`透明几何合成 shader 编译失败：${gl.getShaderInfoLog(shader)}`);
      }
      return shader;
    };
    const program = gl.createProgram()!;
    this.program = program;
    this.buffer = gl.createBuffer()!;
    this.textures = [gl.createTexture()!, gl.createTexture()!];
    try {
      gl.attachShader(program, compile(gl.VERTEX_SHADER, `
        attribute vec2 position;
        varying vec2 uv;
        void main() { uv = position * 0.5 + 0.5; gl_Position = vec4(position, 0.0, 1.0); }
      `));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `
        precision highp float;
        uniform sampler2D blackFrame;
        uniform sampler2D whiteFrame;
        varying vec2 uv;
        void main() {
          vec3 black = texture2D(blackFrame, uv).rgb;
          vec3 white = texture2D(whiteFrame, uv).rgb;
          float transmission = clamp(dot(white - black, vec3(1.0 / 3.0)), 0.0, 1.0);
          float alpha = 1.0 - transmission;
          gl_FragColor = vec4(min(black, vec3(alpha)), alpha);
        }
      `));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(`透明几何合成 shader 链接失败：${gl.getProgramInfoLog(program)}`);
      }
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, "position");
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1i(gl.getUniformLocation(program, "blackFrame"), 0);
      gl.uniform1i(gl.getUniformLocation(program, "whiteFrame"), 1);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      this.textures.forEach((texture, index) => {
        gl.activeTexture(gl.TEXTURE0 + index);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      });
    } catch (error) {
      this.destroy();
      throw error;
    } finally {
      shaders.forEach((shader) =>
        gl.deleteShader(shader),
      );
    }
  }

  capture(source: HTMLCanvasElement, index: 0 | 1): void {
    const gl = this.gl;
    if (gl.isContextLost()) throw new Error("透明几何合成器 WebGL 上下文丢失");
    if (this.canvas.width !== source.width || this.canvas.height !== source.height) {
      this.canvas.width = source.width;
      this.canvas.height = source.height;
    }
    gl.activeTexture(gl.TEXTURE0 + index);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[index]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  draw(output: HTMLCanvasElement): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const context = output.getContext("2d");
    if (!context) throw new Error("透明几何输出画布不可用");
    if (output.width !== this.canvas.width) output.width = this.canvas.width;
    if (output.height !== this.canvas.height) output.height = this.canvas.height;
    context.clearRect(0, 0, output.width, output.height);
    context.drawImage(this.canvas, 0, 0);
  }

  destroy(): void {
    const gl = this.gl;
    this.textures.forEach((texture) => gl.deleteTexture(texture));
    gl.deleteBuffer(this.buffer);
    gl.deleteProgram(this.program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.canvas.width = this.canvas.height = 0;
  }
}
