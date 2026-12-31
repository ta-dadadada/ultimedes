import type { VisualSnapshot } from '../types';

/**
 * ULTIMEDES — 黒板・精密製図ビジュアル共通テーマ＆描画ヘルパー
 */

export const PALETTE = {
  boardDeep: '#0d1217',
  boardBase: '#12171c',
  boardCenter: '#182028',
  gridMinor: 'rgba(240, 238, 230, 0.04)',
  gridMajor: 'rgba(240, 238, 230, 0.085)',
  axisLine: 'rgba(240, 238, 230, 0.16)',
  registerMark: 'rgba(240, 238, 230, 0.34)',

  chalk: '#f0eee6',
  chalkSoft: 'rgba(240, 238, 230, 0.72)',
  chalkMuted: '#98a4b0',
  chalkDim: '#5d6a76',

  gold: '#e5c07b',
  goldGlow: 'rgba(229, 192, 123, 0.35)',
  goldSoft: 'rgba(229, 192, 123, 0.14)',

  cyan: '#7ec8e3',
  cyanGlow: 'rgba(126, 200, 227, 0.3)',
  cyanSoft: 'rgba(126, 200, 227, 0.14)',

  coral: '#e07a5f',
  coralGlow: 'rgba(224, 122, 95, 0.3)',
  coralSoft: 'rgba(224, 122, 95, 0.12)',

  sage: '#81b29a',
  sageSoft: 'rgba(129, 178, 154, 0.14)',
} as const;

export const FONTS = {
  serif: '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", Georgia, serif',
  mono: 'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace',
  sans: '"Hiragino Kaku Gothic ProN", "Yu Gothic", -apple-system, sans-serif',
} as const;

/** フレーム間を滑らかに補間するための内部アニメーション状態 */
export interface RenderMotion {
  /** 経過秒数（連続アニメーション用） */
  time: number;
  /** 前フレームからの差分秒数 */
  dt: number;
  /** 滑らかに追従する進捗率 0..1 */
  smoothProgress: number;
  /** Phase 1 の無限ズーム遷移度 0(全体円) .. 1(円弧ミクロ拡大) */
  zoomBlend: number;
  /** 滑らかに追従する log10(ズーム倍率) */
  smoothZoomLog10: number;
  /** Phase 1 -> 2 の「円がほどける」演出進捗 0..1 */
  unfoldProgress: number;
  /** Phase 3 FFT 回転位相 */
  fftAngle: number;
  /** Phase 4 確定桁の滝スクロールオフセット */
  cascadeOffset: number;
  /** 前回描画したフェーズ */
  prevPhase: number;
  /** フェーズ遷移の演出タイマー（秒） */
  phaseElapsed: number;
}

export interface RenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  now: number;
  snapshot: VisualSnapshot;
  motion: RenderMotion;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

export function easeInOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

/** 大きな倍率・数値を製図ラベル向けに整形（例: 12,800 / 1.4×10^12） */
export function formatZoomLabel(log10Zoom: number): string {
  if (log10Zoom < 0.15) return '×1.0';
  if (log10Zoom < 5) {
    const val = Math.pow(10, log10Zoom);
    if (val < 10) return `×${val.toFixed(1)}`;
    return `×${Math.round(val).toLocaleString('en-US')}`;
  }
  const exp = Math.floor(log10Zoom);
  const mantissa = Math.pow(10, log10Zoom - exp);
  return `×${mantissa.toFixed(1)}e${exp}`;
}

/** 決定的な疑似乱数（毎フレームちらつかないチョーク粒子や桁ストリーム配置用） */
export function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * 黒板のベース背景・方眼ドラフティンググリッド・四隅レジスターマークを描画する。
 * gridOpacity でエンディング時のフェードアウトを制御可能。
 */
export function drawBlackboardBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  gridOpacity = 1,
  isUnleashed = false
): void {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const maxR = Math.hypot(cx, cy);

  // スレート黒板の微細な放射グラデーション（中央やや明るく、四隅にビネット）
  const bgGrad = ctx.createRadialGradient(cx, cy, maxR * 0.08, cx, cy, maxR * 1.05);
  bgGrad.addColorStop(0, PALETTE.boardCenter);
  bgGrad.addColorStop(0.62, PALETTE.boardBase);
  bgGrad.addColorStop(1, PALETTE.boardDeep);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // UNLEASH時は四隅に微かな真鍮ゴールドのオーラを灯す
  if (isUnleashed && gridOpacity > 0.05) {
    const aura = ctx.createRadialGradient(cx, cy, maxR * 0.25, cx, cy, maxR);
    aura.addColorStop(0, 'rgba(229, 192, 123, 0)');
    aura.addColorStop(1, `rgba(229, 192, 123, ${(0.075 * gridOpacity).toFixed(3)})`);
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, width, height);
  }

  if (gridOpacity <= 0.005) return;

  ctx.save();
  ctx.globalAlpha = clamp(gridOpacity, 0, 1);

  // 細方眼（24px）
  const minor = 24;
  const major = 120;
  const offsetX = (width % minor) * 0.5;
  const offsetY = (height % minor) * 0.5;

  ctx.strokeStyle = PALETTE.gridMinor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = offsetX; x < width; x += minor) {
    const px = Math.round(x) + 0.5;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, height);
  }
  for (let y = offsetY; y < height; y += minor) {
    const py = Math.round(y) + 0.5;
    ctx.moveTo(0, py);
    ctx.lineTo(width, py);
  }
  ctx.stroke();

  // 主方眼（120px）
  const majOffsetX = (width % major) * 0.5;
  const majOffsetY = (height % major) * 0.5;
  ctx.strokeStyle = PALETTE.gridMajor;
  ctx.beginPath();
  for (let x = majOffsetX; x < width; x += major) {
    const px = Math.round(x) + 0.5;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, height);
  }
  for (let y = majOffsetY; y < height; y += major) {
    const py = Math.round(y) + 0.5;
    ctx.moveTo(0, py);
    ctx.lineTo(width, py);
  }
  ctx.stroke();

  // 四隅の製図レジスターマーク
  const pad = 14;
  const mark = 12;
  ctx.strokeStyle = PALETTE.registerMark;
  ctx.lineWidth = 1;
  ctx.beginPath();
  // 左上
  ctx.moveTo(pad, pad + mark);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + mark, pad);
  // 右上
  ctx.moveTo(width - pad - mark, pad);
  ctx.lineTo(width - pad, pad);
  ctx.lineTo(width - pad, pad + mark);
  // 左下
  ctx.moveTo(pad, height - pad - mark);
  ctx.lineTo(pad, height - pad);
  ctx.lineTo(pad + mark, height - pad);
  // 右下
  ctx.moveTo(width - pad - mark, height - pad);
  ctx.lineTo(width - pad, height - pad);
  ctx.lineTo(width - pad, height - pad - mark);
  ctx.stroke();

  ctx.restore();
}

/**
 * イベント発生時刻（クリック・桁ロック・フェーズ転換・UNLEASH）に応じた
 * 繊細なチョーク波紋・発光パルスを描画する。
 */
export function drawEventPulses(rc: RenderContext): void {
  const { ctx, width, height, now, snapshot } = rc;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const baseR = Math.min(width, height) * 0.34;

  // 1. クリック波紋（短く小気味よいチョークの輪）
  if (snapshot.lastClickAt > 0) {
    const age = (now - snapshot.lastClickAt) / 1000;
    if (age >= 0 && age < 0.45) {
      const t = easeOutCubic(age / 0.45);
      ctx.save();
      ctx.strokeStyle = PALETTE.gold;
      ctx.globalAlpha = (1 - t) * 0.45;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * (0.25 + t * 0.45), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2. 桁確定（ロック）の黄金リング発光
  if (snapshot.lastDigitLockAt > 0) {
    const age = (now - snapshot.lastDigitLockAt) / 1000;
    if (age >= 0 && age < 0.95) {
      const t = easeOutCubic(age / 0.95);
      ctx.save();
      ctx.strokeStyle = PALETTE.gold;
      ctx.globalAlpha = (1 - t) * 0.72;
      ctx.lineWidth = 2.6 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * (0.95 + t * 0.38), 0, Math.PI * 2);
      ctx.stroke();

      // 内側の柔らかな黄金フラッシュ
      const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, baseR * 1.1);
      flash.addColorStop(0, `rgba(229, 192, 123, ${((1 - t) * 0.14).toFixed(3)})`);
      flash.addColorStop(1, 'rgba(229, 192, 123, 0)');
      ctx.fillStyle = flash;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  // 3. フェーズ転換時のシアン×ゴールド二重リング
  if (snapshot.lastPhaseShiftAt > 0) {
    const age = (now - snapshot.lastPhaseShiftAt) / 1000;
    if (age >= 0 && age < 1.4) {
      const t = easeOutCubic(age / 1.4);
      const maxR = Math.hypot(cx, cy);
      ctx.save();
      ctx.strokeStyle = PALETTE.cyan;
      ctx.globalAlpha = (1 - t) * 0.55;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * t, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = PALETTE.gold;
      ctx.globalAlpha = (1 - t) * 0.35;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * Math.max(0, t - 0.08), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 4. UNLEASH（2026年ラップトップ・リミッター解除）の衝撃波フラッシュ
  if (snapshot.lastUnleashAt > 0) {
    const age = (now - snapshot.lastUnleashAt) / 1000;
    if (age >= 0 && age < 1.8) {
      const t = easeOutCubic(age / 1.8);
      const maxR = Math.hypot(cx, cy) * 1.15;
      ctx.save();
      // 画面全体の短い黄金閃光
      if (age < 0.45) {
        const flashAlpha = (1 - age / 0.45) * 0.24;
        ctx.fillStyle = `rgba(229, 192, 123, ${flashAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
      // 二重衝撃波
      ctx.strokeStyle = PALETTE.gold;
      ctx.globalAlpha = (1 - t) * 0.85;
      ctx.lineWidth = 3.5 * (1 - t * 0.7);
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * t, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = PALETTE.chalk;
      ctx.globalAlpha = (1 - t) * 0.45;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * clamp(t * 1.18, 0, 1), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/** 左上・右下などに控えめな製図ステータス刻印を描画する */
export function drawCornerStamp(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: CanvasTextAlign = 'left',
  color: string = PALETTE.chalkMuted
): void {
  ctx.save();
  ctx.font = `500 11px ${FONTS.mono}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.fillText(text, x, y);
  ctx.restore();
}
