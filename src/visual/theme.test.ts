import { describe, it, expect } from 'vitest';
import { clamp, easeInOutCubic, easeOutCubic, formatZoomLabel, hash01 } from './theme';

describe('visual/theme helpers', () => {
  it('formatZoomLabel が倍率に応じた製図表記を返す', () => {
    expect(formatZoomLabel(0)).toBe('×1.0');
    expect(formatZoomLabel(1)).toBe('×10');
    expect(formatZoomLabel(4)).toBe('×10,000');
    expect(formatZoomLabel(12)).toBe('×1.0e12');
  });

  it('clamp とイージング関数が [0, 1] 境界を守る', () => {
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(5, 0, 1)).toBe(1);
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 6);
  });

  it('hash01 が決定的に [0, 1) の値を返す', () => {
    const a = hash01(42);
    const b = hash01(42);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
  });
});
