// Ported from object-Object/HexTools (@hextools/renderer, MIT License)
// GLSL 300 es shaders inlined as string constants to avoid bundler ?raw type issues.
import { Mat4 } from 'gl-matrix';

const POSITION_COLOR_VERTEX = `#version 300 es

in vec3 Position;
in vec4 Color;

uniform mat4 ModelViewMat;
uniform mat4 ProjMat;

out vec4 vertexColor;

// Keep in sync with FIXED_POINT in buffer.ts
const float FIXED_POINT = 1024.0;

void main() {
    gl_Position = ProjMat * ModelViewMat * vec4(Position / FIXED_POINT, 1.0);
    vertexColor = Color;
}
`;

const POSITION_COLOR_FRAGMENT = `#version 300 es

precision highp float;

in vec4 vertexColor;

uniform vec4 ColorModulator;

out vec4 fragColor;

void main() {
    vec4 color = vertexColor;
    if (color.a == 0.0) {
        discard;
    }
    fragColor = color * ColorModulator;
}
`;

export interface Shader<UniformsT extends string, AttribsT extends string> {
  program: WebGLProgram;
  uniforms: Record<UniformsT, WebGLUniformLocation>;
  attribs: Record<AttribsT, GLint>;
}

export interface PositionColorShader extends Shader<
  'ModelViewMat' | 'ProjMat' | 'ColorModulator',
  'Position' | 'Color'
> {}

export function loadPositionColorShader(gl: WebGL2RenderingContext): PositionColorShader {
  const program = loadShaderProgram(gl, POSITION_COLOR_VERTEX, POSITION_COLOR_FRAGMENT);
  return {
    program,
    uniforms: {
      ModelViewMat: getUniformLocation(gl, program, 'ModelViewMat'),
      ProjMat: getUniformLocation(gl, program, 'ProjMat'),
      ColorModulator: getUniformLocation(gl, program, 'ColorModulator'),
    },
    attribs: {
      Position: gl.getAttribLocation(program, 'Position'),
      Color: gl.getAttribLocation(program, 'Color'),
    },
  };
}

export function enablePositionColorShader({
  gl,
  shader: { program, uniforms, attribs },
  width,
  height,
}: {
  gl: WebGL2RenderingContext;
  shader: PositionColorShader;
  width: number;
  height: number;
}) {
  gl.useProgram(program);
  gl.uniformMatrix4fv(uniforms.ModelViewMat, false, new Mat4());
  gl.uniformMatrix4fv(uniforms.ProjMat, false, Mat4.orthoNO(new Mat4(), 0, width, height, 0, -100, 100));
  gl.uniform4f(uniforms.ColorModulator, 1, 1, 1, 1);

  const positionSize = 3;
  const positionBytes = positionSize * 4;
  const colorSize = 4;
  const colorBytes = colorSize * 1;
  const stride = positionBytes + colorBytes;

  gl.vertexAttribPointer(attribs.Position, positionSize, gl.INT, false, stride, 0);
  gl.enableVertexAttribArray(attribs.Position);

  gl.vertexAttribPointer(attribs.Color, colorSize, gl.UNSIGNED_BYTE, true, stride, positionBytes);
  gl.enableVertexAttribArray(attribs.Color);

  gl.enable(gl.BLEND);
  gl.blendEquation(gl.FUNC_ADD);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}

function getUniformLocation(gl: WebGL2RenderingContext, program: WebGLProgram, name: string): WebGLUniformLocation {
  const location = gl.getUniformLocation(program, name);
  if (!location) {
    throw new Error(`Failed to get uniform location: ${name} (${gl.getError()})`);
  }
  return location;
}

function loadShaderProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const vertexShader = loadShader(gl, 'vertex', vertex);
  const fragmentShader = loadShader(gl, 'fragment', fragment);

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    throw new Error('Failed to create shader program');
  }
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);

  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Failed to initialize shader program: ${log}`);
  }
  return program;
}

function loadShader(gl: WebGL2RenderingContext, type: 'vertex' | 'fragment', source: string): WebGLShader {
  const shader = gl.createShader(type === 'vertex' ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER);
  if (!shader) throw new Error(`Failed to create ${type} shader`);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Failed to compile ${type} shader: ${log}`);
  }
  return shader;
}
