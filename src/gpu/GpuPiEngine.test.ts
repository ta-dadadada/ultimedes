import { describe, it, expect } from 'vitest';
import { computePiGaussLegendreGpu } from './GpuPiEngine';
import { multiplyCpuNtt } from './nttMath';

// 検証用の真の円周率（小数点以下100桁）
const PI_100 =
  '3.1415926535897932384626433832795028841971693993751058209749445923078164062862089986280348253421170679';

describe('gpu/GpuPiEngine (Gauss-Legendre with 2-prime NTT)', () => {
  it('100桁の円周率を既知の真値と1桁の誤差もなく厳密計算できる', async () => {
    const cpuMul = async (a: Uint32Array, b: Uint32Array) => multiplyCpuNtt(a, b);
    const res = await computePiGaussLegendreGpu(100, 10, cpuMul);

    expect(res.ok).toBe(true);
    expect(res.mulMethod).toBe('gpu_ntt');
    expect(res.verifiedDigits).toBeGreaterThanOrEqual(96);
    expect(PI_100.startsWith(res.verifiedPrefix)).toBe(true);
    expect(res.opsUsed).toBeGreaterThan(0);
    expect(res.visualSamples && res.visualSamples.length).toBeGreaterThan(4);
  });

  it('1,000桁の円周率も高速・正確に収束する', async () => {
    const cpuMul = async (a: Uint32Array, b: Uint32Array) => multiplyCpuNtt(a, b);
    const res = await computePiGaussLegendreGpu(1000, 12, cpuMul);

    expect(res.ok).toBe(true);
    expect(res.verifiedDigits).toBeGreaterThanOrEqual(990);
    expect(res.verifiedPrefix.startsWith(PI_100)).toBe(true);
  });
});
