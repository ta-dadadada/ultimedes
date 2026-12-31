/**
 * ULTIMEDES — WebGPU 用 2素数 Montgomery NTT ＆ 10^4 基数多倍長算術コア
 *
 * WGSL には u64 がないため、32bit 素数 p0 = 998244353, p1 = 469762049 による
 * 2素数 CRT（中国剰余定理）＋ Montgomery 乗算で完全厳密な多倍長乗算を実現する。
 * p0 * p1 ≈ 4.689 * 10^17 であり、10^4 詰め（1係数4桁）で最大 200万桁以上の乗算が
 * 誤差ゼロかつ JS number の 53bit 厳密整数範囲（< 9 * 10^15）内で復元できる。
 */

export const BASE = 10000;
export const BASE_DIGITS = 4;

export interface NttPrime {
  readonly p: number;
  readonly g: number;
  /** -p^{-1} mod 2^32 (Montgomery REDC 定数) */
  readonly pInv: number;
  /** 2^64 mod p (通常値 -> Montgomery 表現変換用 R^2 mod p) */
  readonly r2: number;
  /** 2^32 mod p (Montgomery 表現の 1) */
  readonly oneMont: number;
}

/** 32bit 符号なし乗算 (a * b) -> [lo, hi]（WGSL の mul32x32 と完全同一ロジック） */
export function mul32x32(a: number, b: number): [number, number] {
  const ua = a >>> 0;
  const ub = b >>> 0;
  const a0 = ua & 0xffff;
  const a1 = ua >>> 16;
  const b0 = ub & 0xffff;
  const b1 = ub >>> 16;
  const p00 = Math.imul(a0, b0) >>> 0;
  const p01 = Math.imul(a0, b1) >>> 0;
  const p10 = Math.imul(a1, b0) >>> 0;
  const p11 = Math.imul(a1, b1) >>> 0;
  const mid = (p00 >>> 16) + (p01 & 0xffff) + (p10 & 0xffff);
  const lo = ((p00 & 0xffff) | ((mid & 0xffff) << 16)) >>> 0;
  const hi = (p11 + (p01 >>> 16) + (p10 >>> 16) + (mid >>> 16)) >>> 0;
  return [lo, hi];
}

/** Montgomery 乗算: a * b * R^{-1} mod p（WGSL シェーダと完全同一アルゴリズム） */
export function montMul(a: number, b: number, p: number, pInv: number): number {
  const [tLo, tHi] = mul32x32(a, b);
  const m = Math.imul(tLo, pInv) >>> 0;
  const [mpLo, mpHi] = mul32x32(m, p);
  const sumLo = (tLo + mpLo) >>> 0;
  const carry = sumLo < tLo ? 1 : 0;
  const u = (tHi + mpHi + carry) >>> 0;
  return u >= p ? (u - p) >>> 0 : u;
}

export function modPow32(base: number, exp: number, mod: number): number {
  let result = 1n;
  let b = BigInt(base >>> 0) % BigInt(mod >>> 0);
  let e = BigInt(exp >>> 0);
  const m = BigInt(mod >>> 0);
  while (e > 0n) {
    if ((e & 1n) === 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return Number(result);
}

function buildPrime(p: number, g: number): NttPrime {
  // Newton 法で p * inv ≡ 1 (mod 2^32) を求め、pInv = -inv mod 2^32 とする
  let inv = 1;
  for (let i = 0; i < 5; i++) {
    inv = Math.imul(inv, (2 - Math.imul(p, inv)) >>> 0) >>> 0;
  }
  const pInv = (0 - inv) >>> 0;
  const bigP = BigInt(p);
  const r1 = Number((1n << 32n) % bigP);
  const r2 = Number((1n << 64n) % bigP);
  return { p, g, pInv, r2, oneMont: r1 };
}

export const PRIME0: NttPrime = buildPrime(998244353, 3); // 119 * 2^23 + 1
export const PRIME1: NttPrime = buildPrime(469762049, 3); // 7 * 2^26 + 1

/** p0^{-1} mod p1（Garner 2素数 CRT 復元用） */
export const P0_INV_MOD_P1 = modPow32(PRIME0.p, PRIME1.p - 2, PRIME1.p);

/** 長さ n (2のべき) の NTT 用の回転因子テーブル（Montgomery 表現） */
export function buildTwiddleTable(prime: NttPrime, n: number, inverse: boolean): Uint32Array {
  const { p, g, pInv, r2 } = prime;
  const half = n >>> 1;
  const table = new Uint32Array(half);
  const rootExp = (p - 1) / n;
  let w = modPow32(g, rootExp, p);
  if (inverse) {
    w = modPow32(w, p - 2, p);
  }
  const wMont = montMul(w, r2, p, pInv);
  let cur = prime.oneMont;
  for (let i = 0; i < half; i++) {
    table[i] = cur;
    cur = montMul(cur, wMont, p, pInv);
  }
  return table;
}

/** CPU リファレンス版 Montgomery NTT（小さいサイズの高速フォールバック＆単体テスト用） */
export function nttCpuInPlace(data: Uint32Array, prime: NttPrime, inverse: boolean): void {
  const n = data.length;
  const { p, pInv, r2 } = prime;

  // ビット反転並べ替え
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >>> 1;
    for (; (j & bit) !== 0; bit >>>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tmp = data[i];
      data[i] = data[j];
      data[j] = tmp;
    }
  }

  // 通常値 -> Montgomery 表現
  for (let i = 0; i < n; i++) {
    data[i] = montMul(data[i], r2, p, pInv);
  }

  const twiddles = buildTwiddleTable(prime, n, inverse);

  // 反復 Cooley-Tukey Radix-2 バタフライ
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >>> 1;
    const stride = n / len;
    for (let start = 0; start < n; start += len) {
      for (let j = 0; j < half; j++) {
        const u = data[start + j];
        const v = montMul(data[start + j + half], twiddles[j * stride], p, pInv);
        const s = u + v;
        data[start + j] = s >= p ? s - p : s;
        data[start + j + half] = u >= v ? u - v : u + p - v;
      }
    }
  }

  // 逆変換なら 1/n を掛けて通常表現へ戻す、順変換でも通常表現へ戻す
  const scale = inverse ? modPow32(n, p - 2, p) : 1;
  for (let i = 0; i < n; i++) {
    data[i] = montMul(data[i], scale, p, pInv);
  }
}

/**
 * 2素数 CRT（Garner 法）で (r0 mod p0, r1 mod p1) から 10^4 基数の厳密積を復元する。
 * 最大和 < 5 * 10^13 < 2^53 のため JS number で 1bit の誤差もなく復元できる。
 */
export function crtCombineBase10000(
  r0: Uint32Array,
  r1: Uint32Array,
  outLen: number
): Uint32Array {
  const out = new Uint32Array(outLen);
  const p0 = PRIME0.p;
  const p1 = PRIME1.p;
  const p0InvP1 = P0_INV_MOD_P1;

  let carry = 0;
  for (let i = 0; i < outLen; i++) {
    const a0 = i < r0.length ? r0[i] : 0;
    const a1 = i < r1.length ? r1[i] : 0;
    let diff = a1 - (a0 % p1);
    if (diff < 0) diff += p1;
    // diff < p1 < 5e8, p0InvP1 < 5e8 だが積は最大 2.2e17 > 2^53 のため modMul で厳密に計算
    const k = montMul(
      montMul(diff, PRIME1.r2, p1, PRIME1.pInv),
      p0InvP1,
      p1,
      PRIME1.pInv
    );
    const val = a0 + k * p0 + carry;
    const digit = val % BASE;
    carry = (val - digit) / BASE;
    out[i] = digit;
  }
  return out;
}

/** CPU 版 2素数 NTT 多倍長乗算（テスト・小サイズフォールバック用） */
export function multiplyCpuNtt(a: Uint32Array, b: Uint32Array): Uint32Array {
  const outLen = a.length + b.length;
  let n = 1;
  while (n < outLen) n <<= 1;

  const a0 = new Uint32Array(n);
  const b0 = new Uint32Array(n);
  a0.set(a);
  b0.set(b);
  nttCpuInPlace(a0, PRIME0, false);
  nttCpuInPlace(b0, PRIME0, false);
  for (let i = 0; i < n; i++) {
    a0[i] = montMul(montMul(a0[i], PRIME0.r2, PRIME0.p, PRIME0.pInv), b0[i], PRIME0.p, PRIME0.pInv);
  }
  nttCpuInPlace(a0, PRIME0, true);

  const a1 = new Uint32Array(n);
  const b1 = new Uint32Array(n);
  a1.set(a);
  b1.set(b);
  nttCpuInPlace(a1, PRIME1, false);
  nttCpuInPlace(b1, PRIME1, false);
  for (let i = 0; i < n; i++) {
    a1[i] = montMul(montMul(a1[i], PRIME1.r2, PRIME1.p, PRIME1.pInv), b1[i], PRIME1.p, PRIME1.pInv);
  }
  nttCpuInPlace(a1, PRIME1, true);

  return crtCombineBase10000(a0, a1, outLen);
}
