import type { IBlackboardRenderer, VisualSnapshot } from '../types';
import {
  clamp,
  lerp,
  drawBlackboardBackdrop,
  drawEventPulses,
  type RenderContext,
  type RenderMotion,
} from './theme';
import { drawPhase1Geometry } from './phases/phase1Geometry';
import { drawPhase2Series } from './phases/phase2Series';
import { drawPhase3FFT } from './phases/phase3FFT';
import { drawPhase4Quadratic } from './phases/phase4Quadratic';
import { drawPhase5Ending } from './phases/phase5Ending';
import {
  drawAmbientChalkDust,
  drawComputingActivity,
  drawFloatingLockedDigits,
  drawUnleashOscilloscope,
  type FloatingLockedDigit,
} from './juice';

/** 初期スナップショット受信前のフォールバック状態（正6角形の静かな黒板） */
const DEFAULT_SNAPSHOT: VisualSnapshot = {
  phase: 1,
  algorithm: 'archimedes',
  mulMethod: 'schoolbook',
  step: 0,
  polygonSides: '6',
  verifiedDigits: 0,
  verifiedPrefix: '3',
  lowerBound: '3.00000000',
  upperBound: '3.46410162',
  errorExponent: -0.3,
  taskProgressRatio: 0,
  effectiveOpsPerSec: 1,
  isUnleashed: false,
  visualSamples: [],
  endingTriggered: false,
  endingProgress: 0,
  lastDigitLockAt: 0,
  lastPhaseShiftAt: 0,
  lastClickAt: 0,
  lastUnleashAt: 0,
};

/**
 * ULTIMEDES — 黒板・精密製図 Canvas 2D レンダラー
 * Phase 1（多角形近似＆無限ズーム）〜 Phase 5（超越数への回帰エンド）までを60fpsで描画する。
 */
export class BlackboardRenderer implements IBlackboardRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private rafId: number | null = null;
  private width = 640;
  private height = 400;
  private dpr = 1;
  private snapshot: VisualSnapshot = DEFAULT_SNAPSHOT;
  private lastFrameTime = 0;
  private floatingDigits: FloatingLockedDigit[] = [];
  private digitSeedCounter = 1;

  private motion: RenderMotion = {
    time: 0,
    dt: 1 / 60,
    smoothProgress: 0,
    zoomBlend: 0,
    smoothZoomLog10: 0,
    unfoldProgress: 1,
    fftAngle: 0,
    cascadeOffset: 0,
    prevPhase: 1,
    phaseElapsed: 0,
  };

  mount(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    }
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.dpr = clamp(dpr || 1, 1, 3);
    if (this.canvas) {
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
    }
  }

  updateSnapshot(snapshot: VisualSnapshot): void {
    // Phase 1 -> 2 への転換を検知したら「円が数直線へほどける」演出を最初から再生する
    if (snapshot.phase === 2 && this.snapshot.phase === 1) {
      this.motion.unfoldProgress = 0;
    }
    if (snapshot.phase !== this.snapshot.phase) {
      this.motion.prevPhase = this.snapshot.phase;
      this.motion.phaseElapsed = 0;
    }

    // 新たに確定桁が増えた（または桁ロックイベントが発火した）ら昇華エフェクトを追加
    const prevDigits = this.snapshot.verifiedDigits;
    if (
      snapshot.verifiedDigits > prevDigits ||
      (snapshot.lastDigitLockAt > 0 && snapshot.lastDigitLockAt !== this.snapshot.lastDigitLockAt)
    ) {
      const clean = (snapshot.verifiedPrefix || '').replace('.', '');
      const delta = Math.max(1, Math.min(4, snapshot.verifiedDigits - prevDigits));
      const now = performance.now();
      for (let i = 0; i < delta; i++) {
        const ch = clean.length > 0 ? clean[Math.max(0, clean.length - delta + i)] : 'π';
        this.floatingDigits.push({
          digit: ch,
          bornAt: now + i * 70,
          seed: this.digitSeedCounter++,
        });
      }
      // 古い演出エントリを掃除して上限を保つ
      if (this.floatingDigits.length > 18) {
        this.floatingDigits = this.floatingDigits.slice(-18);
      }
    }

    this.snapshot = snapshot;
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    const loop = (now: number) => {
      const dt = clamp((now - this.lastFrameTime) / 1000, 0.001, 0.05);
      this.lastFrameTime = now;
      this.stepMotion(dt);
      this.draw(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  dispose(): void {
    this.stop();
    this.canvas = null;
    this.ctx = null;
  }

  /** 各フェーズ用の連続モーション値をフレーム単位で滑らかに更新 */
  private stepMotion(dt: number): void {
    const m = this.motion;
    const s = this.snapshot;

    m.dt = dt;
    m.time += dt;
    m.phaseElapsed += dt;

    // ステップ進捗：次ステップへの折り返し時は逆流させず即リセット
    const targetProg = clamp(s.taskProgressRatio, 0, 1);
    if (targetProg + 0.35 < m.smoothProgress) {
      m.smoothProgress = targetProg;
    } else {
      m.smoothProgress = lerp(m.smoothProgress, targetProg, 1 - Math.exp(-14 * dt));
    }

    // Phase 1：正96角形（step >= 4）以降で自動的に円弧ミクロ拡大へズームイン
    const shouldZoom = s.phase === 1 && s.algorithm === 'archimedes' && s.step >= 4;
    const targetZoomBlend = shouldZoom ? 1 : 0;
    m.zoomBlend = lerp(m.zoomBlend, targetZoomBlend, 1 - Math.exp(-3.2 * dt));

    // 対数ズーム倍率：分割回数 k に応じて 10倍 -> 10^4倍 -> 10^12倍... へ滑らかに上昇
    const targetZoomLog10 = shouldZoom ? Math.max(0.7, (s.step - 3) * Math.log10(2) * 1.45 + 0.6) : 0;
    m.smoothZoomLog10 = lerp(m.smoothZoomLog10, targetZoomLog10, 1 - Math.exp(-4.5 * dt));

    // Phase 2：「円が数直線にほどける」遷移アニメーション（約1.3秒）
    if (m.unfoldProgress < 1) {
      m.unfoldProgress = clamp(m.unfoldProgress + dt / 1.3, 0, 1);
    }

    // Phase 3：FFT光の環の回転角（スループットの対数で優雅に加速）
    const speedFactor = 0.6 + clamp(Math.log10(Math.max(1, s.effectiveOpsPerSec)) * 0.14, 0, 1.8);
    m.fftAngle += dt * speedFactor;

    // Phase 4：確定桁の滝スクロール
    m.cascadeOffset += dt * (s.isUnleashed ? 68 : 28);
  }

  private draw(now: number): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const s = this.snapshot;
    // Phase 5 は「限界突破（エンドレス実測計算）」のため、終幕演出は endingTriggered (観賞モード) 時のみ描画する
    const isEnding = s.endingTriggered;
    const gridOpacity = isEnding ? clamp(1 - s.endingProgress * 1.65, 0, 1) : 1;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. 共通の黒板背景と製図方眼
    drawBlackboardBackdrop(ctx, this.width, this.height, gridOpacity, s.isUnleashed && !isEnding);

    const rc: RenderContext = {
      ctx,
      width: this.width,
      height: this.height,
      now,
      snapshot: s,
      motion: this.motion,
    };

    // 1.5 静謐なチョークダスト粒子（エンディング終盤は静かに薄れる）
    drawAmbientChalkDust(rc, isEnding ? clamp(1 - s.endingProgress * 0.7, 0.2, 1) : 1);

    // 2. フェーズ別のメイン描画
    if (isEnding) {
      drawPhase5Ending(rc);
    } else if (
      s.phase >= 4 ||
      s.algorithm === 'chudnovsky' ||
      s.algorithm === 'gauss_legendre'
    ) {
      drawPhase4Quadratic(rc);
    } else if (
      s.phase === 3 ||
      (s.phase >= 2 && (s.mulMethod === 'karatsuba' || s.mulMethod === 'fft'))
    ) {
      drawPhase3FFT(rc);
    } else if (s.phase === 2 || s.algorithm !== 'archimedes') {
      drawPhase2Series(rc);
    } else {
      drawPhase1Geometry(rc);
    }

    // 3. クリック・桁ロック・フェーズ転換・UNLEASHのパルス演出＆計算中ライブ演出
    if (!isEnding || s.endingProgress < 0.35) {
      drawEventPulses(rc);
      drawFloatingLockedDigits(rc, this.floatingDigits);
      drawUnleashOscilloscope(rc);
      drawComputingActivity(rc);
    }

    // 期限切れの昇華桁エントリを間引く
    if (this.floatingDigits.length > 0) {
      this.floatingDigits = this.floatingDigits.filter((d) => now - d.bornAt < 1600);
    }

    ctx.restore();
  }
}
