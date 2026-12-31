/**
 * ULTIMEDES — 全トラック共通の型契約（Single Source of Truth）
 *
 * Track A (Go Wasm) / Track B (Visual Canvas) / Track C (Game・UI・Audio) は
 * このファイルに定義された契約を基準として独立に開発・結合する。
 */

export type PhaseId = 1 | 2 | 3 | 4 | 5;

export type AlgorithmId =
  | 'archimedes'
  | 'leibniz'
  | 'euler_series'
  | 'machin'
  | 'chudnovsky'
  | 'gauss_legendre';

export type MulMethod = 'schoolbook' | 'karatsuba' | 'fft' | 'gpu_ntt';

/** Go Wasm (wasm/protocol.go) の ComputeRequest と完全一致させること */
export interface WasmComputeRequest {
  algorithm: AlgorithmId;
  mulMethod: MulMethod;
  step: number;
  targetDigits: number;
  batchSize?: number;
}

/** Go Wasm (wasm/protocol.go) の OpBreakdown と完全一致させること */
export interface OpBreakdown {
  addSub: number;
  mul: number;
  div: number;
  sqrt: number;
}

/** Go Wasm (wasm/protocol.go) の ComputeResponse と完全一致させること */
export interface WasmComputeResponse {
  ok: boolean;
  error?: string;
  algorithm: AlgorithmId;
  mulMethod: MulMethod;
  step: number;
  polygonSides?: string;
  lowerBound: string;
  upperBound: string;
  estimate: string;
  verifiedPrefix: string;
  verifiedDigits: number;
  errorExponent: number;
  opsUsed: number;
  breakdown: OpBreakdown;
  computeTimeMs: number;
  visualSamples?: number[];
}

export interface HardwareTier {
  id: string;
  name: string;
  era: string;
  /** 1秒あたりの基本演算上限（1桁加減算換算）。isUnleashed=true時は実CPUベンチマーク優先 */
  opsPerSec: number;
  /** クリック1回あたりの手動演算量 */
  manualOpsPerClick: number;
  /** trueの場合、スロットリングを解除しブラウザ上の実CPU速度をそのまま使用する */
  isUnleashed?: boolean;
  /** 同時稼働させる Go Wasm Web Worker 数（省略時は1） */
  workerCount?: number;
  /** trueの場合、端末の論理コア数（navigator.hardwareConcurrency）まで並列解放する */
  isFullCores?: boolean;
  requiredDigits: number;
  insightCost: number;
  description: string;
}

export interface WorkerSlotStatus {
  index: number;
  busy: boolean;
  targetDigits: number;
  lastMs: number;
  lastOpsPerSec: number;
  estimatedSec?: number;
}

export interface BenchmarkEntry {
  algorithm: AlgorithmId;
  mulMethod: MulMethod;
  verifiedDigits: number;
  opsUsed: number;
  computeTimeMs: number;
  workerIndex: number;
}

export type UpgradeCategory =
  | 'optimization'
  | 'multiplication'
  | 'algorithm'
  | 'ending';

export interface AlgorithmUpgrade {
  id: string;
  name: string;
  category: UpgradeCategory;
  requiredDigits: number;
  insightCost: number;
  description: string;
  /** 乗算方式を切り替えるアップグレードの場合に設定 */
  targetMulMethod?: MulMethod;
  /** 円周率計算アルゴリズムを切り替えるアップグレードの場合に設定 */
  targetAlgorithm?: AlgorithmId;
  /** 特定フェーズへ移行する場合に設定 */
  unlocksPhase?: PhaseId;
  /** 演算コスト係数（例: 0.6 で40%削減） */
  costMultiplier?: number;
}

export interface PhysicalMilestone {
  digits: number;
  title: string;
  description: string;
}

export interface ActiveComputeTask {
  step: number;
  requiredOps: number;
  progressOps: number;
  breakdown: OpBreakdown;
  etaSeconds: number;
  computeTimeMs: number;
  isComputing: boolean;
}

export interface GameState {
  phase: PhaseId;
  algorithm: AlgorithmId;
  mulMethod: MulMethod;
  hardwareId: string;
  isUnleashed: boolean;
  effectiveOpsPerSec: number;
  manualClickOps: number;
  step: number;
  verifiedDigits: number;
  verifiedPrefix: string;
  lowerBound: string;
  upperBound: string;
  estimate: string;
  errorExponent: number;
  polygonSides: string;
  insight: number;
  totalInsightEarned: number;
  unlockedHardwareIds: string[];
  unlockedUpgradeIds: string[];
  reachedMilestones: number[];
  activeTask: ActiveComputeTask;
  visualSamples: number[];
  endingTriggered: boolean;
  /** 0.0 (未開始) -> 1.0 (真円とπ1文字に完全収束) */
  endingProgress: number;
  /** 終幕（真円とπ）を観賞モードで開いているか（計算を止めずにいつでも往復可能） */
  viewingFinale: boolean;
  /** 並列稼働中の Web Worker スロット一覧 */
  activeWorkerCount: number;
  /** 現在のハードウェアで解放済みの最大コア数 */
  maxUnlockedCores: number;
  maxHostCores: number;
  workerSlots: WorkerSlotStatus[];
  /** 実CPU計算の直近ベンチマーク履歴 */
  benchmarks: BenchmarkEntry[];
  /** WebGPU Compute Shader 利用可否・状態 */
  gpuAvailable: boolean;
  gpuLabel: string;
  gpuBusy: boolean;
  gpuDispatches: number;
  elapsedSeconds: number;
  wasmReady: boolean;
  wasmError: string | null;
}

/** Track B (Canvas 2D) が受け取る描画用スナップショット */
export interface VisualSnapshot {
  phase: PhaseId;
  algorithm: AlgorithmId;
  mulMethod: MulMethod;
  step: number;
  polygonSides: string;
  verifiedDigits: number;
  verifiedPrefix: string;
  lowerBound: string;
  upperBound: string;
  errorExponent: number;
  taskProgressRatio: number; // 0..1
  effectiveOpsPerSec: number;
  isUnleashed: boolean;
  visualSamples: number[];
  endingTriggered: boolean;
  endingProgress: number;
  /** イベント発生時刻（performance.now() ms）。発光やリップル演出に使用 */
  lastDigitLockAt: number;
  lastPhaseShiftAt: number;
  lastClickAt: number;
  lastUnleashAt: number;
  /** 計算中ライブアニメーション用の状態（オプショナルで既存コード互換を維持） */
  isComputing?: boolean;
  busyCoreCount?: number;
  computingElapsedSec?: number;
  estimatedStepSec?: number;
}

/** Track B のレンダラー公開インターフェース */
export interface IBlackboardRenderer {
  mount(canvas: HTMLCanvasElement): void;
  resize(width: number, height: number, dpr: number): void;
  updateSnapshot(snapshot: VisualSnapshot): void;
  start(): void;
  stop(): void;
  dispose(): void;
}

export type AudioEvent =
  | 'click'
  | 'step_complete'
  | 'digit_lock'
  | 'upgrade'
  | 'phase_shift'
  | 'unleash'
  | 'milestone'
  | 'ending';

/** Track C の音響エンジン公開インターフェース */
export interface ISoundEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  play(event: AudioEvent, intensity?: number): void;
}
