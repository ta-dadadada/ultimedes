import { describe, it, expect } from 'vitest';
import { BASE, montMul, multiplyCpuNtt, PRIME0, PRIME1 } from './nttMath';

function toBigInt(limbs: Uint32Array): bigint {
  let acc = 0n;
  const base = BigInt(BASE);
  for (let i = limbs.length - 1; i >= 0; i--) {
    acc = acc * base + BigInt(limbs[i]);
  }
  return acc;
}

function fromDecimalString(s: string): Uint32Array {
  const chunks: number[] = [];
  for (let i = s.length; i > 0; i -= 4) {
    const start = Math.max(0, i - 4);
    chunks.push(Number(s.slice(start, i)));
  }
  return new Uint32Array(chunks);
}

describe('gpu/nttMath (2-prime Montgomery NTT)', () => {
  it('montMul が p0 / p1 で BigInt の剰余乗算と完全一致する', () => {
    for (const prime of [PRIME0, PRIME1]) {
      const pairs = [
        [0, 0],
        [1, 1],
        [123456789, 987654321 % prime.p],
        [prime.p - 1, prime.p - 1],
        [prime.p - 2, 42424242],
      ];
      for (const [a, b] of pairs) {
        const aMont = montMul(a, prime.r2, prime.p, prime.pInv);
        const res = montMul(aMont, b, prime.p, prime.pInv);
        const expected = Number((BigInt(a) * BigInt(b)) % BigInt(prime.p));
        expect(res).toBe(expected);
      }
    }
  });

  it('2素数 CRT NTT 乗算が大きな多倍長整数の BigInt 積と完全一致する', () => {
    const aStr = '9876543210'.repeat(40) + '12345';
    const bStr = '3141592653'.repeat(37) + '89793';
    const a = fromDecimalString(aStr);
    const b = fromDecimalString(bStr);

    const prod = multiplyCpuNtt(a, b);
    expect(toBigInt(prod)).toBe(BigInt(aStr) * BigInt(bStr));
  });

  it('最大係数 9999 の連続乗算でも CRT がオーバーフローせず厳密一致する', () => {
    const a = new Uint32Array(128).fill(9999);
    const b = new Uint32Array(128).fill(9999);
    const prod = multiplyCpuNtt(a, b);
    expect(toBigInt(prod)).toBe(toBigInt(a) * toBigInt(b));
  });
});
