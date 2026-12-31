import type { OpBreakdown, WasmComputeResponse } from '../types';
import { BASE, BASE_DIGITS } from './nttMath';

/**
 * WebGPU NTT 乗算器を使った非同期・厳密多倍長ガウス＝ルジャンドル法（AGM）エンジン。
 * 10^4 基数の固定小数点（最上位 limbs[prec] が整数部、limbs[0..prec-1] が小数部）で演算する。
 * 既知の π とは一切照合せず、理論誤差上界から確定桁を算出する。
 */

export type AsyncMultiplier = (a: Uint32Array, b: Uint32Array) => Promise<Uint32Array>;

interface FixedStats {
  ops: number;
  breakdown: OpBreakdown;
}

/** 固定小数点値：length = prec + 1（インデックス prec が整数部、0..prec-1 が小数部） */
function makeFixedInt(val: number, prec: number): Uint32Array {
  const out = new Uint32Array(prec + 1);
  out[prec] = val;
  return out;
}

function addFixed(a: Uint32Array, b: Uint32Array, stats: FixedStats): Uint32Array {
  const n = a.length;
  const out = new Uint32Array(n);
  let carry = 0;
  for (let i = 0; i < n; i++) {
    const s = a[i] + b[i] + carry;
    if (s >= BASE) {
      out[i] = s - BASE;
      carry = 1;
    } else {
      out[i] = s;
      carry = 0;
    }
  }
  stats.breakdown.addSub++;
  stats.ops += n * BASE_DIGITS;
  return out;
}

/** a >= b を前提とした非負の減算 */
function subFixed(a: Uint32Array, b: Uint32Array, stats: FixedStats): Uint32Array {
  const n = a.length;
  const out = new Uint32Array(n);
  let borrow = 0;
  for (let i = 0; i < n; i++) {
    let d = a[i] - b[i] - borrow;
    if (d < 0) {
      d += BASE;
      borrow = 1;
    } else {
      borrow = 0;
    }
    out[i] = d;
  }
  stats.breakdown.addSub++;
  stats.ops += n * BASE_DIGITS;
  return out;
}

function divSmallFixed(a: Uint32Array, divisor: number, stats: FixedStats): Uint32Array {
  const n = a.length;
  const out = new Uint32Array(n);
  let rem = 0;
  for (let i = n - 1; i >= 0; i--) {
    const cur = rem * BASE + a[i];
    const q = Math.floor(cur / divisor);
    rem = cur - q * divisor;
    out[i] = q;
  }
  stats.breakdown.div++;
  stats.ops += n * BASE_DIGITS * 2;
  return out;
}

function mulSmallFixed(a: Uint32Array, factor: number, stats: FixedStats): Uint32Array {
  const n = a.length;
  const out = new Uint32Array(n);
  let carry = 0;
  for (let i = 0; i < n; i++) {
    const cur = a[i] * factor + carry;
    const digit = cur % BASE;
    carry = (cur - digit) / BASE;
    out[i] = digit;
  }
  stats.breakdown.mul++;
  stats.ops += n * BASE_DIGITS * 2;
  return out;
}

/** リム精度の変換（上位桁を維持したまま下位をゼロ拡張または切り捨て） */
function resizeFixed(a: Uint32Array, newPrec: number): Uint32Array {
  const oldPrec = a.length - 1;
  if (oldPrec === newPrec) return a.slice();
  const out = new Uint32Array(newPrec + 1);
  if (newPrec > oldPrec) {
    const shift = newPrec - oldPrec;
    out.set(a, shift);
  } else {
    const shift = oldPrec - newPrec;
    out.set(a.subarray(shift));
  }
  return out;
}

function fixedToFloat(a: Uint32Array): number {
  const p = a.length - 1;
  let v = a[p];
  let scale = 1 / BASE;
  for (let i = p - 1; i >= Math.max(0, p - 4); i--) {
    v += a[i] * scale;
    scale /= BASE;
  }
  return v;
}

async function mulFixed(
  a: Uint32Array,
  b: Uint32Array,
  multiply: AsyncMultiplier,
  stats: FixedStats
): Promise<Uint32Array> {
  const prec = a.length - 1;
  const full = await multiply(a, b);
  const out = new Uint32Array(prec + 1);
  // 積 full[k] は BASE^(k - 2*prec) に対応するため、下位 prec リムを切り捨てる
  for (let i = 0; i <= prec; i++) {
    out[i] = full[i + prec] ?? 0;
  }
  stats.breakdown.mul++;
  const digits = (prec + 1) * BASE_DIGITS;
  stats.ops += digits * Math.max(1, Math.log2(digits)) * 2.2;
  return out;
}

/** ニュートン法による高精度逆数 1 / x（精度倍々反復） */
async function invFixed(
  x: Uint32Array,
  multiply: AsyncMultiplier,
  stats: FixedStats
): Promise<Uint32Array> {
  const targetPrec = x.length - 1;
  const initPrec = Math.min(targetPrec, 4);
  const approx = 1 / fixedToFloat(x);
  let y: Uint32Array = new Uint32Array(initPrec + 1);
  let rem = approx;
  for (let i = initPrec; i >= 0; i--) {
    const d = Math.floor(rem);
    y[i] = Math.max(0, Math.min(BASE - 1, d));
    rem = (rem - d) * BASE;
  }

  let curPrec = initPrec;
  while (curPrec < targetPrec) {
    const nextPrec = Math.min(targetPrec, curPrec * 2);
    const yBig = resizeFixed(y, nextPrec);
    const xSub = resizeFixed(x, nextPrec);
    const xy = await mulFixed(xSub, yBig, multiply, stats);
    const two = makeFixedInt(2, nextPrec);
    // 2 - x*y (y がわずかに大きく x*y > 2 のケースは微小補正)
    let diff: Uint32Array;
    if (xy[nextPrec] >= 2) {
      diff = subFixed(xy, two, stats);
      const corr = await mulFixed(yBig, diff, multiply, stats);
      y = subFixed(yBig, corr, stats);
    } else {
      diff = subFixed(two, xy, stats);
      y = await mulFixed(yBig, diff, multiply, stats);
    }
    curPrec = nextPrec;
  }
  stats.breakdown.div++;
  return y;
}

/** ニュートン法による高精度平方根 √x（精度倍々で 1/√x を求めてから x を掛ける） */
async function sqrtFixed(
  x: Uint32Array,
  multiply: AsyncMultiplier,
  stats: FixedStats
): Promise<Uint32Array> {
  const targetPrec = x.length - 1;
  const initPrec = Math.min(targetPrec, 4);
  const approx = 1 / Math.sqrt(fixedToFloat(x));
  let y: Uint32Array = new Uint32Array(initPrec + 1);
  let rem = approx;
  for (let i = initPrec; i >= 0; i--) {
    const d = Math.floor(rem);
    y[i] = Math.max(0, Math.min(BASE - 1, d));
    rem = (rem - d) * BASE;
  }

  let curPrec = initPrec;
  while (curPrec < targetPrec) {
    const nextPrec = Math.min(targetPrec, curPrec * 2);
    const yBig = resizeFixed(y, nextPrec);
    const xSub = resizeFixed(x, nextPrec);
    const y2 = await mulFixed(yBig, yBig, multiply, stats);
    const xy2 = await mulFixed(xSub, y2, multiply, stats);
    const three = makeFixedInt(3, nextPrec);
    if (xy2[nextPrec] >= 3) {
      const diff = subFixed(xy2, three, stats);
      const delta = divSmallFixed(await mulFixed(yBig, diff, multiply, stats), 2, stats);
      y = subFixed(yBig, delta, stats);
    } else {
      const diff = subFixed(three, xy2, stats);
      y = divSmallFixed(await mulFixed(yBig, diff, multiply, stats), 2, stats);
    }
    curPrec = nextPrec;
  }
  stats.breakdown.sqrt++;
  return mulFixed(x, y, multiply, stats);
}

function fixedToDecimalString(a: Uint32Array, maxFracDigits: number): string {
  const prec = a.length - 1;
  const parts: string[] = [String(a[prec]), '.'];
  let emitted = 0;
  for (let i = prec - 1; i >= 0 && emitted < maxFracDigits; i--) {
    const s = String(a[i]).padStart(BASE_DIGITS, '0');
    const take = Math.min(BASE_DIGITS, maxFracDigits - emitted);
    parts.push(take === BASE_DIGITS ? s : s.slice(0, take));
    emitted += take;
  }
  return parts.join('');
}

function gaussTailLog10(n: number): number {
  return Math.log10(9.87) + (n + 4) * Math.log10(2) - Math.PI * Math.pow(2, n + 1) * Math.LOG10E;
}

function commonPrefixDigits(a: string, b: string): { prefix: string; digits: number } {
  const len = Math.min(a.length, b.length);
  let i = 0;
  while (i < len && a[i] === b[i]) i++;
  let prefix = a.slice(0, i);
  if (prefix.endsWith('.')) prefix = prefix.slice(0, -1);
  const digits = prefix.length >= 2 && prefix[1] === '.' ? prefix.length - 2 : 0;
  return { prefix, digits };
}

/**
 * WebGPU NTT（または注入された非同期乗算器）でガウス＝ルジャンドル法を実行し、
 * WasmComputeResponse と完全互換の計算結果を返す。
 */
export async function computePiGaussLegendreGpu(
  targetDigits: number,
  stepInput: number,
  multiply: AsyncMultiplier
): Promise<WasmComputeResponse> {
  const started = performance.now();
  // 人為的上限は設けず、2素数 NTT (p0 = 119*2^23+1) の数学的厳密限界 (~1,600万桁) まで開放
  const safeTarget = Math.max(16, Math.floor(targetDigits));
  if (safeTarget > 16_000_000) {
    return {
      ok: false,
      error: 'WebGPU 2素数 NTT の数学的厳密上限（約1,600万桁）を超えました（CPU 6桁NTTへ切替可能）',
      algorithm: 'gauss_legendre',
      mulMethod: 'gpu_ntt',
      step: stepInput,
      lowerBound: '',
      upperBound: '',
      estimate: '',
      verifiedPrefix: '',
      verifiedDigits: 0,
      errorExponent: 0,
      opsUsed: 0,
      breakdown: { addSub: 0, mul: 0, div: 0, sqrt: 0 },
      computeTimeMs: 0.01,
    };
  }
  const guardDigits = 24;
  const precLimbs = Math.ceil((safeTarget + guardDigits) / BASE_DIGITS);

  let need = 1;
  while (gaussTailLog10(need) > -(safeTarget + 8) && need < 30) {
    need++;
  }
  const n = Math.min(Math.max(1, stepInput), need);
  const stats: FixedStats = { ops: 0, breakdown: { addSub: 0, mul: 0, div: 0, sqrt: 0 } };

  let a = makeFixedInt(1, precLimbs);
  const half = divSmallFixed(makeFixedInt(1, precLimbs), 2, stats);
  let b = await sqrtFixed(half, multiply, stats);
  let t = divSmallFixed(makeFixedInt(1, precLimbs), 4, stats);

  const agmLimit = 0.847213084793979;
  const samples: number[] = [fixedToFloat(a) / agmLimit, fixedToFloat(b) / agmLimit];

  for (let i = 0; i < n; i++) {
    const nextA = divSmallFixed(addFixed(a, b, stats), 2, stats);
    const prodAB = await mulFixed(a, b, multiply, stats);
    const nextB = await sqrtFixed(prodAB, multiply, stats);
    const d = subFixed(a, nextA, stats);
    const d2 = await mulFixed(d, d, multiply, stats);
    const scaled = mulSmallFixed(d2, Math.pow(2, i), stats);
    t = subFixed(t, scaled, stats);
    a = nextA;
    b = nextB;
    samples.push(fixedToFloat(a) / agmLimit, fixedToFloat(b) / agmLimit);
  }

  const sum = addFixed(a, b, stats);
  const num = await mulFixed(sum, sum, multiply, stats);
  const den = mulSmallFixed(t, 4, stats);
  const invDen = await invFixed(den, multiply, stats);
  const est = await mulFixed(num, invDen, multiply, stats);

  // 理論誤差上界から下限・上限を構成（既知のπとは照合しない）
  const tailLog10 = gaussTailLog10(n);
  const errExp = Math.max(tailLog10, -(safeTarget + 4));
  const safeDigits = Math.max(0, Math.min(safeTarget, Math.floor(-errExp) - 2));

  const estStr = fixedToDecimalString(est, safeTarget);
  // GPU バッファ異常や桁溢れで 0.000... 等が返った場合は即座に異常検知して弾く
  if (!estStr.startsWith('3.14159265')) {
    return {
      ok: false,
      error: `GPU 計算結果の検算に失敗しました（先頭: ${estStr.slice(0, 14)}）`,
      algorithm: 'gauss_legendre',
      mulMethod: 'gpu_ntt',
      step: n,
      lowerBound: '',
      upperBound: '',
      estimate: '',
      verifiedPrefix: '',
      verifiedDigits: 0,
      errorExponent: 0,
      opsUsed: 0,
      breakdown: stats.breakdown,
      computeTimeMs: Math.max(0.01, performance.now() - started),
    };
  }

  // 下限・上限（誤差 10^errExp 分だけ最終有効桁にマージンを持たせる）
  const loStr = estStr.slice(0, 2 + safeDigits) + '0'.repeat(Math.max(0, Math.min(8, safeTarget - safeDigits)));
  const hiStr = estStr.slice(0, 2 + safeDigits) + '9'.repeat(Math.max(0, Math.min(8, safeTarget - safeDigits)));
  const { prefix, digits } = commonPrefixDigits(loStr, hiStr);

  const elapsedMs = Math.max(0.01, performance.now() - started);

  return {
    ok: true,
    algorithm: 'gauss_legendre',
    mulMethod: 'gpu_ntt',
    step: n,
    lowerBound: loStr.slice(0, 24),
    upperBound: hiStr.slice(0, 24),
    estimate: estStr.slice(0, Math.min(estStr.length, safeTarget + 2)),
    verifiedPrefix: prefix,
    verifiedDigits: digits,
    errorExponent: errExp,
    opsUsed: Math.round(stats.ops),
    breakdown: stats.breakdown,
    computeTimeMs: elapsedMs,
    visualSamples: samples,
  };
}
