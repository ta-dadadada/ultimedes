import {
  buildTwiddleTable,
  crtCombineBase10000,
  modPow32,
  multiplyCpuNtt,
  PRIME0,
  PRIME1,
  type NttPrime,
} from './nttMath';

/**
 * WebGPU Compute Shader (WGSL) による厳密 2素数 Montgomery NTT 乗算エンジン。
 * 外部 @webgpu/types に依存せず strict TypeScript でビルドできるよう最小型を内包する。
 */

interface MinimalGpuAdapterInfo {
  vendor?: string;
  architecture?: string;
  device?: string;
  description?: string;
}

interface MinimalGpuAdapter {
  info?: MinimalGpuAdapterInfo;
  limits: { maxStorageBufferBindingSize: number; maxBufferSize: number };
  requestDevice(desc?: { requiredLimits?: Record<string, number> }): Promise<MinimalGpuDevice>;
}

interface MinimalGpuBuffer {
  mapAsync(mode: number): Promise<void>;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}

interface MinimalGpuPassEncoder {
  setPipeline(pipeline: unknown): void;
  setBindGroup(index: number, bindGroup: unknown): void;
  dispatchWorkgroups(x: number, y?: number, z?: number): void;
  end(): void;
}

interface MinimalGpuCommandEncoder {
  beginComputePass(): MinimalGpuPassEncoder;
  copyBufferToBuffer(src: MinimalGpuBuffer, srcOffset: number, dst: MinimalGpuBuffer, dstOffset: number, size: number): void;
  finish(): unknown;
}

interface MinimalGpuDevice {
  createShaderModule(desc: { code: string }): unknown;
  createBindGroupLayout(desc: {
    entries: Array<{
      binding: number;
      visibility: number;
      buffer: { type: 'uniform' | 'storage' | 'read-only-storage' };
    }>;
  }): unknown;
  createPipelineLayout(desc: { bindGroupLayouts: unknown[] }): unknown;
  createComputePipeline(desc: { layout: unknown; compute: { module: unknown; entryPoint: string } }): unknown;
  createBuffer(desc: { size: number; usage: number }): MinimalGpuBuffer;
  createBindGroup(desc: {
    layout: unknown;
    entries: Array<{ binding: number; resource: { buffer: MinimalGpuBuffer } }>;
  }): unknown;
  createCommandEncoder(): MinimalGpuCommandEncoder;
  pushErrorScope(filter: 'validation' | 'out-of-memory' | 'internal'): void;
  popErrorScope(): Promise<{ message: string } | null>;
  queue: {
    writeBuffer(buffer: MinimalGpuBuffer, offset: number, data: ArrayBufferView): void;
    submit(commands: unknown[]): void;
  };
  destroy(): void;
}

interface MinimalNavigatorGpu {
  requestAdapter(options?: { powerPreference?: 'high-performance' | 'low-power' }): Promise<MinimalGpuAdapter | null>;
}

const GPU_BUF_MAP_READ = 0x0001;
const GPU_BUF_COPY_SRC = 0x0004;
const GPU_BUF_COPY_DST = 0x0008;
const GPU_BUF_UNIFORM = 0x0040;
const GPU_BUF_STORAGE = 0x0080;
const GPU_MAP_READ = 0x0001;
const GPU_SHADER_COMPUTE = 0x0004;

// WGSL Compute Shader：u32 のみで 64bit Montgomery 乗算＆Cooley-Tukey Radix-2 NTT を厳密実行
const NTT_WGSL = /* wgsl */ `
struct Params {
  n: u32,
  log2n: u32,
  p: u32,
  pInv: u32,
  r2: u32,
  halfLen: u32,
  stride: u32,
  scale: u32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> dataA: array<u32>;
@group(0) @binding(2) var<storage, read> dataB: array<u32>;
@group(0) @binding(3) var<storage, read> twiddles: array<u32>;

fn mul32x32(a: u32, b: u32) -> vec2<u32> {
  let a0 = a & 0xffffu;
  let a1 = a >> 16u;
  let b0 = b & 0xffffu;
  let b1 = b >> 16u;
  let p00 = a0 * b0;
  let p01 = a0 * b1;
  let p10 = a1 * b0;
  let p11 = a1 * b1;
  let mid = (p00 >> 16u) + (p01 & 0xffffu) + (p10 & 0xffffu);
  let lo = (p00 & 0xffffu) | ((mid & 0xffffu) << 16u);
  let hi = p11 + (p01 >> 16u) + (p10 >> 16u) + (mid >> 16u);
  return vec2<u32>(lo, hi);
}

fn montMul(a: u32, b: u32, p: u32, pInv: u32) -> u32 {
  let t = mul32x32(a, b);
  let m = t.x * pInv;
  let mp = mul32x32(m, p);
  let sumLo = t.x + mp.x;
  let carry = select(0u, 1u, sumLo < t.x);
  let u = t.y + mp.y + carry;
  return select(u, u - p, u >= p);
}

fn bitReverse(x: u32, bits: u32) -> u32 {
  var v = x;
  var r = 0u;
  for (var i = 0u; i < bits; i = i + 1u) {
    r = (r << 1u) | (v & 1u);
    v = v >> 1u;
  }
  return r;
}

// 入力配列(dataB)をビット反転＋Montgomery表現へ変換して dataA に格納
@compute @workgroup_size(256)
fn bitrev_to_mont(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.n) { return; }
  let rev = bitReverse(i, params.log2n);
  dataA[i] = montMul(dataB[rev], params.r2, params.p, params.pInv);
}

// ビット反転のみ（すでに Montgomery 表現または通常表現の dataB -> dataA）
@compute @workgroup_size(256)
fn bitrev_only(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.n) { return; }
  let rev = bitReverse(i, params.log2n);
  dataA[i] = dataB[rev];
}

// Cooley-Tukey Radix-2 バタフライ 1ステージ（n/2 スレッド並列）
@compute @workgroup_size(256)
fn ntt_stage(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let halfN = params.n >> 1u;
  if (idx >= halfN) { return; }
  let halfLen = params.halfLen;
  let block = idx / halfLen;
  let j = idx - block * halfLen;
  let i0 = block * (halfLen << 1u) + j;
  let i1 = i0 + halfLen;

  let p = params.p;
  let u = dataA[i0];
  let w = twiddles[j * params.stride];
  let v = montMul(dataA[i1], w, p, params.pInv);

  let s = u + v;
  dataA[i0] = select(s, s - p, s >= p);
  dataA[i1] = select(u + p - v, u - v, u >= v);
}

// 周波数領域での点ごと Montgomery 乗算 (dataA[i] *= dataB[i])
@compute @workgroup_size(256)
fn pointwise_mul(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.n) { return; }
  dataA[i] = montMul(dataA[i], dataB[i], params.p, params.pInv);
}

// 逆 NTT 後のスケーリング (1/n) ＋ 通常表現への戻し
@compute @workgroup_size(256)
fn scale_from_mont(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.n) { return; }
  dataA[i] = montMul(dataA[i], params.scale, params.p, params.pInv);
}
`;

export interface WebGpuProbeResult {
  available: boolean;
  label: string;
}

/** ブラウザが WebGPU Compute に対応しているか検出し、GPU 名を返す */
export async function probeWebGpu(): Promise<WebGpuProbeResult> {
  const gpu = (typeof navigator !== 'undefined' ? (navigator as unknown as { gpu?: MinimalNavigatorGpu }).gpu : undefined);
  if (!gpu) {
    return { available: false, label: 'WebGPU 非対応ブラウザ' };
  }
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      return { available: false, label: 'WebGPU アダプタ未検出' };
    }
    const info = adapter.info;
    const parts = [info?.description, info?.device, info?.vendor, info?.architecture].filter(Boolean);
    const label = parts.length > 0 ? parts[0]! : 'WebGPU GPU';
    return { available: true, label };
  } catch {
    return { available: false, label: 'WebGPU 初期化不可' };
  }
}

/**
 * WebGPU Compute Shader を使った 2素数厳密 NTT 多倍長乗算器。
 * 係数長 >= 1024（約4,000桁以上）で GPU Compute Shader をディスパッチし、
 * それ未満の微小サイズは転送オーバーヘッドを避けて同一厳密ロジックの CPU NTT を使う。
 */
export class WebGpuNttMultiplier {
  private device: MinimalGpuDevice | null = null;
  private label = 'WebGPU';
  private bindGroupLayout: unknown = null;
  private pipelines: Record<string, unknown> = {};
  private twiddleCache = new Map<string, MinimalGpuBuffer>();
  private gpuDispatches = 0;

  async init(): Promise<WebGpuProbeResult> {
    if (this.device) return { available: true, label: this.label };
    const gpu = (typeof navigator !== 'undefined' ? (navigator as unknown as { gpu?: MinimalNavigatorGpu }).gpu : undefined);
    if (!gpu) return { available: false, label: 'WebGPU 非対応ブラウザ' };

    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return { available: false, label: 'WebGPU アダプタ未検出' };

    const info = adapter.info;
    this.label = info?.description || info?.device || info?.vendor || 'WebGPU GPU';
    this.device = await adapter.requestDevice();

    // 全エントリーポイントで共通利用する明示的 BindGroupLayout (binding 0..3)
    this.bindGroupLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPU_SHADER_COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPU_SHADER_COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPU_SHADER_COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPU_SHADER_COMPUTE, buffer: { type: 'read-only-storage' } },
      ],
    });
    const pipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.bindGroupLayout],
    });

    const module = this.device.createShaderModule({ code: NTT_WGSL });
    for (const entry of ['bitrev_to_mont', 'bitrev_only', 'ntt_stage', 'pointwise_mul', 'scale_from_mont']) {
      this.pipelines[entry] = this.device.createComputePipeline({
        layout: pipelineLayout,
        compute: { module, entryPoint: entry },
      });
    }
    return { available: true, label: this.label };
  }

  get adapterLabel(): string {
    return this.label;
  }

  get dispatchCount(): number {
    return this.gpuDispatches;
  }

  /** 2つの 10^4 基数リトルエンディアン多倍長整数の厳密積を GPU で計算する */
  async multiply(a: Uint32Array, b: Uint32Array): Promise<Uint32Array> {
    const outLen = a.length + b.length;
    // 転送コストが勝ってしまう微小サイズ（約4,000桁未満）は同一アルゴリズムの CPU 版を使用
    if (!this.device || outLen < 1024) {
      return multiplyCpuNtt(a, b);
    }

    let n = 1;
    let log2n = 0;
    while (n < outLen) {
      n <<= 1;
      log2n++;
    }

    const paddedA = new Uint32Array(n);
    const paddedB = new Uint32Array(n);
    paddedA.set(a);
    paddedB.set(b);

    const isSquare = a === b;
    const [r0, r1] = await Promise.all([
      this.convolveModPrime(paddedA, isSquare ? null : paddedB, n, log2n, PRIME0),
      this.convolveModPrime(paddedA, isSquare ? null : paddedB, n, log2n, PRIME1),
    ]);

    return crtCombineBase10000(r0, r1, outLen);
  }

  private getTwiddleBuffer(prime: NttPrime, n: number, inverse: boolean): MinimalGpuBuffer {
    const key = `${prime.p}_${n}_${inverse ? 1 : 0}`;
    const cached = this.twiddleCache.get(key);
    if (cached) return cached;

    const device = this.device!;
    const table = buildTwiddleTable(prime, n, inverse);
    const buf = device.createBuffer({
      size: Math.max(4, table.byteLength),
      usage: GPU_BUF_STORAGE | GPU_BUF_COPY_DST,
    });
    device.queue.writeBuffer(buf, 0, table);
    this.twiddleCache.set(key, buf);
    return buf;
  }

  /** 1つの素数 mod p での NTT 畳み込み全体を 1回の GPU submit で完結させる */
  private async convolveModPrime(
    a: Uint32Array,
    b: Uint32Array | null,
    n: number,
    log2n: number,
    prime: NttPrime
  ): Promise<Uint32Array> {
    const device = this.device!;
    const bytes = n * 4;
    const wgFull = Math.ceil(n / 256);
    const wgHalf = Math.ceil((n >>> 1) / 256);

    const fwdTwiddle = this.getTwiddleBuffer(prime, n, false);
    const invTwiddle = this.getTwiddleBuffer(prime, n, true);

    const inA = device.createBuffer({ size: bytes, usage: GPU_BUF_STORAGE | GPU_BUF_COPY_DST });
    const bufA = device.createBuffer({ size: bytes, usage: GPU_BUF_STORAGE | GPU_BUF_COPY_SRC });
    // 2乗時の copyBufferToBuffer 先になるため COPY_DST が必須
    const bufTmp = device.createBuffer({
      size: bytes,
      usage: GPU_BUF_STORAGE | GPU_BUF_COPY_SRC | GPU_BUF_COPY_DST,
    });
    const readBuf = device.createBuffer({ size: bytes, usage: GPU_BUF_MAP_READ | GPU_BUF_COPY_DST });
    const inB = b ? device.createBuffer({ size: bytes, usage: GPU_BUF_STORAGE | GPU_BUF_COPY_DST }) : null;
    const bufB = b ? device.createBuffer({ size: bytes, usage: GPU_BUF_STORAGE }) : null;

    device.pushErrorScope('validation');
    device.pushErrorScope('out-of-memory');

    device.queue.writeBuffer(inA, 0, a);
    if (b && inB) device.queue.writeBuffer(inB, 0, b);

    const tempUniforms: MinimalGpuBuffer[] = [];
    const makeParamBuf = (halfLen: number, stride: number, scale: number): MinimalGpuBuffer => {
      const u = device.createBuffer({ size: 32, usage: GPU_BUF_UNIFORM | GPU_BUF_COPY_DST });
      device.queue.writeBuffer(
        u,
        0,
        new Uint32Array([n, log2n, prime.p, prime.pInv, prime.r2, halfLen, stride, scale])
      );
      tempUniforms.push(u);
      return u;
    };

    const encoder = device.createCommandEncoder();
    const runPass = (
      pipeName: string,
      paramBuf: MinimalGpuBuffer,
      b1: MinimalGpuBuffer,
      b2: MinimalGpuBuffer,
      tw: MinimalGpuBuffer,
      wgCount: number
    ) => {
      const pipeline = this.pipelines[pipeName];
      const bg = device.createBindGroup({
        layout: this.bindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: paramBuf } },
          { binding: 1, resource: { buffer: b1 } },
          { binding: 2, resource: { buffer: b2 } },
          { binding: 3, resource: { buffer: tw } },
        ],
      });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(wgCount);
      pass.end();
      this.gpuDispatches++;
    };

    const baseParam = makeParamBuf(1, n >>> 1, 1);

    // 1. A の Forward NTT (inA -> bufA)
    runPass('bitrev_to_mont', baseParam, bufA, inA, fwdTwiddle, wgFull);
    for (let len = 2; len <= n; len <<= 1) {
      const pBuf = makeParamBuf(len >>> 1, n / len, 1);
      runPass('ntt_stage', pBuf, bufA, inA, fwdTwiddle, wgHalf);
    }

    // 2. B の Forward NTT（2乗時は省略して A を再利用！）
    if (b && inB && bufB) {
      runPass('bitrev_to_mont', baseParam, bufB, inB, fwdTwiddle, wgFull);
      for (let len = 2; len <= n; len <<= 1) {
        const pBuf = makeParamBuf(len >>> 1, n / len, 1);
        runPass('ntt_stage', pBuf, bufB, inB, fwdTwiddle, wgHalf);
      }
      runPass('pointwise_mul', baseParam, bufA, bufB, fwdTwiddle, wgFull);
    } else {
      // 2乗: bufA -> bufTmp にコピーしてから bufA *= bufTmp
      encoder.copyBufferToBuffer(bufA, 0, bufTmp, 0, bytes);
      runPass('pointwise_mul', baseParam, bufA, bufTmp, fwdTwiddle, wgFull);
    }

    // 3. Inverse NTT (bufA -> bufTmp でビット反転後、バタフライ)
    runPass('bitrev_only', baseParam, bufTmp, bufA, invTwiddle, wgFull);
    for (let len = 2; len <= n; len <<= 1) {
      const pBuf = makeParamBuf(len >>> 1, n / len, 1);
      runPass('ntt_stage', pBuf, bufTmp, bufA, invTwiddle, wgHalf);
    }

    // 4. 1/n スケーリング＋通常表現への戻し
    const invN = modPow32(n, prime.p - 2, prime.p);
    const scaleParam = makeParamBuf(1, 1, invN);
    runPass('scale_from_mont', scaleParam, bufTmp, bufA, invTwiddle, wgFull);

    encoder.copyBufferToBuffer(bufTmp, 0, readBuf, 0, bytes);
    device.queue.submit([encoder.finish()]);

    const oomErr = await device.popErrorScope();
    const valErr = await device.popErrorScope();
    if (oomErr || valErr) {
      inA.destroy();
      bufA.destroy();
      bufTmp.destroy();
      readBuf.destroy();
      inB?.destroy();
      bufB?.destroy();
      for (const u of tempUniforms) u.destroy();
      throw new Error(`WebGPU error: ${oomErr?.message || valErr?.message}`);
    }

    await readBuf.mapAsync(GPU_MAP_READ);
    const result = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();

    // 一時バッファを即解放して VRAM 圧迫を防止
    inA.destroy();
    bufA.destroy();
    bufTmp.destroy();
    readBuf.destroy();
    inB?.destroy();
    bufB?.destroy();
    for (const u of tempUniforms) u.destroy();

    return result;
  }

  dispose(): void {
    for (const buf of this.twiddleCache.values()) buf.destroy();
    this.twiddleCache.clear();
    this.device?.destroy();
    this.device = null;
  }
}
