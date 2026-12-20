// Ported from object-Object/HexTools (@hextools/renderer, MIT License)
// Replaces CJS bytebuffer with a zero-dependency auto-growing Uint8Array + DataView writer.
import { Vec4, type Mat4Like } from 'gl-matrix';

// Keep in sync with FIXED_POINT in shaders.ts
const FIXED_POINT = 1024;
const INITIAL_CAPACITY = 4096;

export class BufferBuilder {
  gl: WebGL2RenderingContext;
  private bytes: Uint8Array;
  private view: DataView;
  private offset = 0;
  mode: GLenum = 0;
  vertices = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.bytes = new Uint8Array(INITIAL_CAPACITY);
    this.view = new DataView(this.bytes.buffer);
  }

  private ensure(extra: number) {
    const needed = this.offset + extra;
    if (needed <= this.bytes.length) return;
    let nextCap = this.bytes.length * 2;
    while (nextCap < needed) nextCap *= 2;
    const nextBytes = new Uint8Array(nextCap);
    nextBytes.set(this.bytes.subarray(0, this.offset));
    this.bytes = nextBytes;
    this.view = new DataView(this.bytes.buffer);
  }

  begin(mode: GLenum): this {
    this.offset = 0;
    this.vertices = 0;
    this.mode = mode;
    return this;
  }

  end(): this {
    if (this.vertices === 0) return this;
    const gl = this.gl;
    gl.bufferData(gl.ARRAY_BUFFER, this.bytes.subarray(0, this.offset), gl.STREAM_DRAW);
    gl.drawArrays(this.mode, 0, this.vertices);
    return this;
  }

  vertex(mat: Mat4Like | null, x: number, y: number, z: number): this {
    this.ensure(12);
    if (mat != null) {
      const vec = new Vec4(x, y, z, 1);
      Vec4.transformMat4(vec, vec, mat);
      this.view.setInt32(this.offset, Math.floor(vec.x * FIXED_POINT), true);
      this.view.setInt32(this.offset + 4, Math.floor(vec.y * FIXED_POINT), true);
      this.view.setInt32(this.offset + 8, Math.floor(vec.z * FIXED_POINT), true);
    } else {
      this.view.setInt32(this.offset, Math.floor(x * FIXED_POINT), true);
      this.view.setInt32(this.offset + 4, Math.floor(y * FIXED_POINT), true);
      this.view.setInt32(this.offset + 8, Math.floor(z * FIXED_POINT), true);
    }
    this.offset += 12;
    this.vertices++;
    return this;
  }

  color(r: number, g: number, b: number, a: number): this {
    this.ensure(4);
    this.view.setUint8(this.offset, Math.floor(r * 255));
    this.view.setUint8(this.offset + 1, Math.floor(g * 255));
    this.view.setUint8(this.offset + 2, Math.floor(b * 255));
    this.view.setUint8(this.offset + 3, Math.floor(a * 255));
    this.offset += 4;
    return this;
  }
}
