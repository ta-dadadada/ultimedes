import type {
  ActiveComputeTask,
  AlgorithmId,
  AudioEvent,
  BenchmarkEntry,
  GameState,
  MulMethod,
  PhaseId,
  VisualSnapshot,
  WasmComputeRequest,
  WasmComputeResponse,
} from '../types';
import type { WorkerInMessage, WorkerOutMessage } from '../worker/messages';
import {
  CLEAR_MILESTONE_DIGITS,
  HARDWARE,
  MILESTONES,
  PHASE_LABELS,
  UPGRADES,
} from './catalog';
import { readSave, writeSave, type Checkpoint } from './save';
import { computePiGaussLegendreGpu } from '../gpu/GpuPiEngine';
import { probeWebGpu, WebGpuNttMultiplier } from '../gpu/webgpuNtt';

const emptyTask = (step = 0, progressOps = 0): ActiveComputeTask => ({
  step,
  progressOps,
  requiredOps: 0,
  breakdown: { addSub: 0, mul: 0, div: 0, sqrt: 0 },
  etaSeconds: 0,
  computeTimeMs: 0,
  isComputing: false,
});

const firstStep = (algorithm: AlgorithmId) => (algorithm === 'archimedes' ? 0 : 1);
const DIGITS_PER_POLYGON_STEP = Math.log10(4);
const SERIES_BATCH = {
  archimedes: undefined,
  leibniz: 32,
  euler_series: 32,
  machin: 12,
  chudnovsky: 64,
  gauss_legendre: undefined,
};

function detectHostCores(): number {
  const n = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4;
  return Math.max(1, Math.min(32, Number.isFinite(n) && n > 0 ? Math.floor(n) : 4));
}

/** 級数アルゴリズムの1リクエストあたりのバッチ項数を決定する */
function dynamicBatchSize(
  algorithm: AlgorithmId,
  step: number,
  targetGoalDigits: number
): number | undefined {
  const base = SERIES_BATCH[algorithm];
  if (base === undefined) return undefined;
  const safeStep = Math.max(1, step);
  if (algorithm === 'machin' && targetGoalDigits >= 500) {
    const neededTerms = Math.ceil(targetGoalDigits / Math.log10(25)) + 6;
    return Math.max(base, Math.ceil(neededTerms / safeStep));
  }
  if (algorithm === 'chudnovsky' && targetGoalDigits >= 5_000) {
    const neededTerms = Math.ceil(targetGoalDigits / 14.18) + 4;
    return Math.max(base, Math.ceil(neededTerms / safeStep));
  }
  return base;
}

function targetPrecision(
  algorithm: AlgorithmId,
  step: number,
  verifiedDigits: number,
  capDigits: number,
  batchSize?: number,
  overrideGoal?: number
): number {
  if (overrideGoal !== undefined) {
    return Math.min(capDigits + 16, Math.max(16, overrideGoal + 16));
  }
  const growthLimit = Math.min(capDigits + 16, Math.max(16, verifiedDigits * 2 + 16));
  switch (algorithm) {
    case 'archimedes':
      return Math.min(growthLimit, Math.floor(step * DIGITS_PER_POLYGON_STEP) + 2);
    case 'machin':
      return Math.min(growthLimit, Math.ceil(step * (batchSize ?? SERIES_BATCH.machin) * Math.log10(25)) + 16);
    case 'chudnovsky':
      return Math.min(growthLimit, Math.ceil(step * (batchSize ?? SERIES_BATCH.chudnovsky) * 14.18) + 16);
    case 'gauss_legendre':
      return Math.min(growthLimit, Math.ceil(2 ** step * 1.4) + 8);
    default:
      return growthLimit;
  }
}

function gaussStepForDigits(digits: number): number {
  let n = 1;
  while (n < 30 && Math.ceil(2 ** n * 1.4) < digits + 16) {
    n++;
  }
  return n;
}

const pristine = (): GameState => {
  const maxCores = detectHostCores();
  return {
    phase: 1,
    algorithm: 'archimedes',
    mulMethod: 'schoolbook',
    hardwareId: HARDWARE[0].id,
    isUnleashed: false,
    effectiveOpsPerSec: HARDWARE[0].opsPerSec,
    manualClickOps: HARDWARE[0].manualOpsPerClick,
    step: 0,
    polygonSides: '6',
    lowerBound: '',
    upperBound: '',
    estimate: '',
    errorExponent: 0,
    verifiedDigits: 0,
    verifiedPrefix: '',
    insight: 0,
    totalInsightEarned: 0,
    unlockedHardwareIds: [HARDWARE[0].id],
    unlockedUpgradeIds: [],
    reachedMilestones: [],
    activeTask: emptyTask(),
    visualSamples: [],
    endingTriggered: false,
    endingProgress: 0,
    viewingFinale: false,
    activeWorkerCount: 1,
    maxUnlockedCores: 1,
    maxHostCores: maxCores,
    workerSlots: [{ index: 0, busy: false, targetDigits: 0, lastMs: 0, lastOpsPerSec: 0 }],
    benchmarks: [],
    gpuAvailable: false,
    gpuLabel: 'WebGPU 検出中…',
    gpuBusy: false,
    gpuDispatches: 0,
    elapsedSeconds: 0,
    wasmReady: false,
    wasmError: null,
  };
};

function complexityWeight(mulMethod: MulMethod, digits: number): number {
  const d = Math.max(16, digits);
  const logD = Math.max(1, Math.log2(d));
  switch (mulMethod) {
    case 'schoolbook':
      return d * d;
    case 'karatsuba':
      return Math.pow(d, 1.585) * logD;
    case 'fft':
    case 'gpu_ntt':
      return d * logD * logD;
  }
}

interface WorkerPoolEntry {
  index: number;
  worker: Worker;
  ready: boolean;
  initId: number;
  inFlight: { id: number; request: WasmComputeRequest; plannedDigits: number; estimatedSec: number } | null;
  lastMs: number;
  lastOpsPerSec: number;
}

export interface GameEvent {
  sound?: AudioEvent;
  notice?: string;
}

export class GameController {
  state = pristine();
  muted = false;
  paused = false;
  speed = 1;
  debugSession = false;
  saveError = '';
  lastResult: WasmComputeResponse | null = null;

  private pool: WorkerPoolEntry[] = [];
  private requestId = 0;
  private pending: WasmComputeResponse | null = null;
  private saveElapsed = 0;
  private measuredRate = 0;
  /** WebGPU Compute Shader 乗算器（必要時に遅延初期化） */
  private gpuMultiplier: WebGpuNttMultiplier | null = null;
  private gpuJobToken = 0;
  private gpuEstimatedSec = 0;
  /** 現在の計算バッチ開始時刻（UIとCanvasに経過秒数を表示して安心感を出す） */
  private computingStartedAt = 0;
  /** プレイヤーが手動指定した稼働コア数（null時はハードウェアの推奨初期値を使用） */
  private userSelectedCores: number | null = null;
  /** パイプライン並列時に次に予約する目標桁数 */
  private pipelineCursorDigits = 0;
  /** パイプライン並列時に次に予約するステップ番号 */
  private pipelineCursorStep = 1;
  private pulse = {
    lastDigitLockAt: -Infinity,
    lastPhaseShiftAt: -Infinity,
    lastClickAt: -Infinity,
    lastUnleashAt: -Infinity,
  };

  constructor(private readonly onEvent: (event: GameEvent) => void) {
    try {
      const data = readSave();
      if (data) this.restore(data);
    } catch {
      this.saveError = 'セーブを読み込めませんでした。';
    }
  }

  get hardware() {
    return HARDWARE.find(({ id }) => id === this.state.hardwareId) ?? HARDWARE[0];
  }

  get nextHardware() {
    const currentCap = this.maxUnlockedCores;
    return HARDWARE.find((tier) => {
      if (this.state.unlockedHardwareIds.includes(tier.id)) return false;
      // 端末コア数を超えて実質的にコアが増えない冗長な並列ティアはスキップ
      if (tier.workerCount && tier.workerCount > 1 && currentCap >= this.state.maxHostCores) return false;
      if (tier.isFullCores && currentCap >= this.state.maxHostCores) return false;
      return true;
    });
  }

  get nextUpgrade() {
    return UPGRADES.find(({ id }) => !this.state.unlockedUpgradeIds.includes(id));
  }

  /** 現在のフェーズで目指す実CPU計算の桁数上限（Phase 5 限界突破後は上限なし = Infinity！） */
  get currentDigitCap(): number {
    return this.state.phase >= 5 ? Number.POSITIVE_INFINITY : CLEAR_MILESTONE_DIGITS;
  }

  /** UI の進捗バー用に、現在桁より大きい次のマイルストーン目標値を返す（永遠に更新され続ける） */
  get nextGoalDigits(): number {
    if (this.state.phase < 5) return CLEAR_MILESTONE_DIGITS;
    const d = this.state.verifiedDigits;
    const fixed = [250_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000, 20_000_000, 50_000_000];
    for (const m of fixed) {
      if (d < m) return m;
    }
    const exp = Math.floor(Math.log10(Math.max(10, d)));
    return Math.pow(10, exp + 1);
  }

  /** 現在のハードウェアで解放済みの最大コア数（端末の実コア数で上限クランプ） */
  get maxUnlockedCores(): number {
    const tier = this.hardware;
    if (tier.isFullCores) return this.state.maxHostCores;
    return Math.min(this.state.maxHostCores, Math.max(1, tier.workerCount ?? 1));
  }

  /** 実際に稼働させる並列 Go Wasm Worker 数（プレイヤー手動調整を反映） */
  get desiredWorkerCount(): number {
    const maxCores = this.maxUnlockedCores;
    if (this.userSelectedCores !== null) {
      return Math.max(1, Math.min(maxCores, this.userSelectedCores));
    }
    // 全コア解放直後はいきなり 100% 占有しない安全寄りの初期値から始め、プレイヤーが＋で引き上げられるようにする
    if (this.hardware.isFullCores && maxCores > 4) {
      return Math.max(4, Math.floor(maxCores * 0.6));
    }
    return maxCores;
  }

  /** 解放済みの高速アルゴリズム一覧（自由切替用） */
  get unlockedSwitchableAlgorithms(): AlgorithmId[] {
    const out: AlgorithmId[] = [];
    for (const u of UPGRADES) {
      if (
        u.targetAlgorithm &&
        this.state.unlockedUpgradeIds.includes(u.id) &&
        (u.targetAlgorithm === 'machin' ||
          u.targetAlgorithm === 'chudnovsky' ||
          u.targetAlgorithm === 'gauss_legendre')
      ) {
        out.push(u.targetAlgorithm);
      }
    }
    return out;
  }

  /** 解放済みの乗算方式一覧（自由切替用） */
  get unlockedMulMethods(): MulMethod[] {
    const out: MulMethod[] = ['schoolbook'];
    if (this.state.unlockedUpgradeIds.includes('karatsuba')) out.push('karatsuba');
    if (this.state.unlockedUpgradeIds.includes('fft')) out.push('fft');
    if (this.state.isUnleashed && this.state.gpuAvailable) out.push('gpu_ntt');
    return out;
  }

  get progressRatio(): number {
    const { requiredOps, progressOps } = this.state.activeTask;
    return requiredOps > 0 ? Math.min(1, progressOps / requiredOps) : 0;
  }

  start(): void {
    this.terminatePool();
    this.gpuJobToken++;
    this.state.gpuBusy = false;
    this.state.wasmReady = false;
    this.state.wasmError = null;
    const { step, progressOps } = this.state.activeTask;
    this.clearTask(step);
    this.state.activeTask.progressOps = progressOps;
    this.syncWorkerPool();
    void this.detectGpu();
  }

  private async detectGpu(): Promise<void> {
    const probe = await probeWebGpu();
    this.state.gpuAvailable = probe.available;
    this.state.gpuLabel = probe.label;
    if (!probe.available && this.state.mulMethod === 'gpu_ntt') {
      this.state.mulMethod = 'fft';
    }
  }

  tick(seconds: number): void {
    this.state.elapsedSeconds += seconds;
    this.saveElapsed += seconds;

    if (this.state.viewingFinale) {
      this.state.endingProgress = Math.min(1, this.state.endingProgress + (seconds * this.speed) / 7.5);
    }

    if (!this.state.viewingFinale) {
      if (this.pending && !this.state.isUnleashed) {
        this.advance(this.state.effectiveOpsPerSec * seconds * this.speed);
      } else {
        this.dispatchAvailableWorkers();
      }
    }

    if (this.saveElapsed >= 2) this.save();
  }

  manualCompute(): void {
    const { activeTask, manualClickOps, wasmReady, wasmError, viewingFinale, isUnleashed } = this.state;
    if (viewingFinale || isUnleashed || !wasmReady || wasmError || (!this.pending && !activeTask.isComputing)) return;
    this.pulse.lastClickAt = performance.now();
    this.onEvent({ sound: 'click' });
    this.advance(manualClickOps);
  }

  purchaseHardware(id: string): void {
    const tier = this.nextHardware;
    if (!tier || tier.id !== id || !this.canBuy(tier) || (tier.isUnleashed && this.state.phase < 4)) return;

    const wasUnleashed = this.state.isUnleashed;
    this.state.insight -= tier.insightCost;
    this.state.unlockedHardwareIds.push(id);
    this.state.hardwareId = id;
    this.applyHardware();

    if (tier.isUnleashed) {
      this.pulse.lastUnleashAt = performance.now();
      // 新しい並列ティア購入時は手動固定を一旦リセットして新ティアの推奨コア数へ移行
      this.userSelectedCores = null;
      this.applyHardware();
      const cores = this.desiredWorkerCount;
      const notice = !wasUnleashed
        ? 'UNLEASH ／ この端末の実 CPU 速度を解放しました。'
        : tier.isFullCores
          ? `全コア上限解放 ／ 最大 ${this.maxUnlockedCores} コアまで「− / ＋」で手動調整できます（現在 ${cores} コア）。`
          : `並列コア拡張 ／ ${cores} コア稼働中（負荷が高い場合は「−」で下げられます）。`;
      this.onEvent({ sound: 'unleash', notice });
      this.syncWorkerPool();
      if (this.pending) this.complete(this.pending, 0);
      this.dispatchAvailableWorkers();
    } else {
      this.updateEta();
      this.onEvent({ sound: 'upgrade' });
    }
    this.save();
  }

  purchaseUpgrade(id: string): void {
    const upgrade = this.nextUpgrade;
    if (!upgrade || upgrade.id !== id || !this.canBuy(upgrade)) return;
    if (upgrade.category === 'ending' && !this.state.isUnleashed) return;

    this.state.insight -= upgrade.insightCost;
    if (upgrade.targetAlgorithm || upgrade.targetMulMethod) this.lastResult = null;
    this.state.unlockedUpgradeIds.push(id);

    if (upgrade.category === 'ending') {
      // 「超越数で強制終了」せず、Phase 5 限界突破（上限なしのエンドレス実計算）へ突入！
      this.state.phase = 5;
      this.state.endingTriggered = false;
      this.state.viewingFinale = false;
      this.pulse.lastPhaseShiftAt = performance.now();
      this.pulse.lastUnleashAt = performance.now();
      this.resetPipelineCursors();
      this.onEvent({
        sound: 'unleash',
        notice: 'フェーズ 5 ／ 限界突破！桁数上限が撤廃されました。端末の限界まで挑めます。',
      });
      this.dispatchAvailableWorkers();
      this.save();
      return;
    }

    if (upgrade.targetAlgorithm || upgrade.targetMulMethod) {
      const nextStep = upgrade.targetAlgorithm ? firstStep(upgrade.targetAlgorithm) : this.state.activeTask.step;
      this.clearTask(nextStep);
    }
    if (upgrade.targetAlgorithm) {
      this.state.algorithm = upgrade.targetAlgorithm;
      this.state.step = firstStep(upgrade.targetAlgorithm);
      this.state.activeTask.step = this.state.step;
      this.state.visualSamples = [];
      this.state.lowerBound = '';
      this.state.upperBound = '';
      this.state.estimate = '';
      this.state.errorExponent = 0;
    }
    if (upgrade.targetMulMethod) this.state.mulMethod = upgrade.targetMulMethod;
    if (upgrade.unlocksPhase) {
      this.state.phase = upgrade.unlocksPhase;
      this.pulse.lastPhaseShiftAt = performance.now();
      this.onEvent({ sound: 'phase_shift', notice: `フェーズ ${upgrade.unlocksPhase} ／ ${PHASE_LABELS[upgrade.unlocksPhase]}` });
    } else if (this.pending && !this.state.isUnleashed) {
      this.setTaskCost(this.pending);
      this.advance(0);
    }

    this.resetPipelineCursors();
    if (!upgrade.unlocksPhase) {
      this.onEvent({ sound: 'upgrade' });
    }
    this.dispatchAvailableWorkers();
    this.save();
  }

  /** 解放済みの高速アルゴリズムを自由に切り替える（実CPUベンチマーク比較用） */
  selectAlgorithm(algorithm: AlgorithmId): void {
    if (!this.unlockedSwitchableAlgorithms.includes(algorithm) || this.state.algorithm === algorithm) return;
    // GPU モードは現在ガウス＝ルジャンドル専用のため、他アルゴリズム選択時は FFT へ戻す
    if (this.state.mulMethod === 'gpu_ntt' && algorithm !== 'gauss_legendre') {
      this.state.mulMethod = 'fft';
      this.gpuJobToken++;
      this.state.gpuBusy = false;
    }
    this.state.algorithm = algorithm;
    this.state.step = firstStep(algorithm);
    this.lastResult = null;
    this.clearTask(this.state.step);
    this.resetPipelineCursors();
    this.onEvent({ sound: 'upgrade', notice: `アルゴリズム切替 ／ ${algorithm}` });
    this.dispatchAvailableWorkers();
    this.save();
  }

  /** 解放済みの乗算方式を自由に切り替える（schoolbook / karatsuba / fft / gpu_ntt の速度比較用） */
  selectMulMethod(method: MulMethod): void {
    if (!this.unlockedMulMethods.includes(method) || this.state.mulMethod === method) return;
    this.gpuJobToken++;
    this.state.gpuBusy = false;
    this.state.mulMethod = method;
    if (method === 'gpu_ntt') {
      this.state.algorithm = 'gauss_legendre';
      this.state.step = firstStep('gauss_legendre');
    }
    this.lastResult = null;
    this.clearTask(this.state.activeTask.step);
    this.resetPipelineCursors();
    const label = method === 'gpu_ntt' ? `WebGPU (${this.state.gpuLabel})` : method.toUpperCase();
    this.onEvent({ sound: method === 'gpu_ntt' ? 'unleash' : 'upgrade', notice: `乗算方式切替 ／ ${label}` });
    this.dispatchAvailableWorkers();
    this.save();
  }

  /** プレイヤーが稼働コア数を 1 〜 maxUnlockedCores の間で手動調整する */
  setActiveWorkerCount(count: number): void {
    const clamped = Math.max(1, Math.min(this.maxUnlockedCores, Math.floor(count)));
    if (clamped === this.state.activeWorkerCount && this.userSelectedCores === clamped) return;
    this.userSelectedCores = clamped;
    this.state.activeWorkerCount = clamped;
    this.syncWorkerPool();
    // 縮小時は稼働中コアだけで合算実測速度を再計算
    if (this.state.isUnleashed) {
      const totalRate = this.pool.reduce((sum, s) => sum + s.lastOpsPerSec, 0);
      if (totalRate > 0) {
        this.measuredRate = totalRate;
        this.state.effectiveOpsPerSec = totalRate;
      }
    }
    this.dispatchAvailableWorkers();
  }

  /** 無限計算中にプレイヤーが任意のタイミングで計算を一時停止・再開する */
  togglePaused(next?: boolean): void {
    const target = next ?? !this.paused;
    if (target === this.paused) return;
    this.paused = target;
    if (target) {
      // 一時停止時は進行中の計算を安全に止めて CPU / GPU を休ませる
      this.gpuJobToken++;
      this.state.gpuBusy = false;
      this.terminatePool();
      this.syncWorkerSlotSnapshot();
      this.onEvent({ notice: '計算を一時停止しました（CPU / GPU を解放）' });
    } else {
      this.onEvent({ notice: '計算を再開しました' });
      this.syncWorkerPool();
      this.dispatchAvailableWorkers();
    }
  }

  /** 終幕（真円とπ）をいつでも任意に観賞／計算復帰できるトグル */
  toggleFinaleView(open?: boolean): void {
    const next = open ?? !this.state.viewingFinale;
    this.state.viewingFinale = next;
    this.state.endingTriggered = next;
    if (next) {
      this.state.endingProgress = 0;
      this.onEvent({ sound: 'ending' });
    } else {
      this.dispatchAvailableWorkers();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.save();
  }

  reset(): void {
    this.debugSession = false;
    this.speed = 1;
    this.saveError = '';
    this.resetProgress();
    this.save();
    this.start();
  }

  jumpToPhase(phase: PhaseId): void {
    const prevDigits = this.state.verifiedDigits;
    const prevPrefix = this.state.verifiedPrefix;
    if (!this.debugSession) this.save();
    this.resetProgress();
    this.debugSession = true;
    const unlocked = UPGRADES.slice(0, UPGRADES.findIndex((upgrade) => upgrade.unlocksPhase === phase) + 1);
    for (const upgrade of unlocked) {
      this.state.unlockedUpgradeIds.push(upgrade.id);
      if (upgrade.targetAlgorithm) this.state.algorithm = upgrade.targetAlgorithm;
      if (upgrade.targetMulMethod) this.state.mulMethod = upgrade.targetMulMethod;
    }
    const hardwareIdsByPhase = ['hand', 'eniac', 'early_pc', 'multicore_2000s', 'quad_worker'];
    const targetHardwareId = hardwareIdsByPhase[phase - 1];
    const hardwareIndex = Math.max(0, HARDWARE.findIndex(({ id }) => id === targetHardwareId));
    this.state.unlockedHardwareIds = HARDWARE.slice(0, hardwareIndex + 1).map(({ id }) => id);
    this.state.hardwareId = HARDWARE[hardwareIndex].id;
    this.state.phase = phase;
    this.state.step = firstStep(this.state.algorithm);
    this.state.activeTask = emptyTask(this.state.step);
    this.state.endingTriggered = false;
    this.state.viewingFinale = false;
    if (phase === 5) {
      this.state.verifiedDigits = Math.max(prevDigits, CLEAR_MILESTONE_DIGITS);
      this.state.verifiedPrefix = prevPrefix || '3.1415926535897932384626433832795028841971693993751058209749445923078164062862';
    }
    this.applyHardware();
    this.resetPipelineCursors();
    this.pulse.lastPhaseShiftAt = performance.now();
    this.onEvent({ notice: `デバッグ ／ フェーズ ${phase}` });
    this.start();
  }

  unlockDebugLaptop(): void {
    if (!this.debugSession || this.state.phase < 4 || this.state.isUnleashed) return;
    const tier = this.nextHardware;
    if (!tier?.isUnleashed) return;
    this.state.insight = Math.max(this.state.insight, tier.insightCost);
    this.purchaseHardware(tier.id);
  }

  canBuy(entry: { requiredDigits: number; insightCost: number }): boolean {
    return (
      !this.state.viewingFinale &&
      this.state.insight >= entry.insightCost &&
      (this.debugSession || this.state.verifiedDigits >= entry.requiredDigits)
    );
  }

  /** 現在の非同期計算（Go Wasm または WebGPU）の経過秒数 */
  get computingElapsedSeconds(): number {
    const busy = this.state.activeTask.isComputing || this.state.gpuBusy;
    if (!busy || this.computingStartedAt <= 0) return 0;
    return Math.max(0, (performance.now() - this.computingStartedAt) / 1000);
  }

  /** 現在実行中の計算が完了するまでの予測時間（秒）。予測できない場合や極短時間は 0 */
  get currentEstimatedStepSeconds(): number {
    if (this.state.mulMethod === 'gpu_ntt' && this.state.gpuBusy) {
      return this.gpuEstimatedSec;
    }
    const activeEstimates = this.pool
      .map((entry) => entry.inFlight?.estimatedSec ?? 0)
      .filter((sec) => sec > 0);
    if (activeEstimates.length === 0) return 0;
    // 並列稼働中は次に結果が返ってくる最短コアの予測時間を代表値とする
    return Math.min(...activeEstimates);
  }

  /** 直近の実測ベンチマークと計算量オーダー比から、次の計算の所要時間（秒）を推定する */
  private estimateStepSeconds(algorithm: AlgorithmId, mulMethod: MulMethod, targetDigits: number): number {
    const exactMatch = this.state.benchmarks.find(
      (b) => b.algorithm === algorithm && b.mulMethod === mulMethod && b.verifiedDigits >= 1_000 && b.computeTimeMs > 0
    );
    if (exactMatch) {
      const ratio = complexityWeight(mulMethod, targetDigits) / complexityWeight(mulMethod, exactMatch.verifiedDigits);
      return (exactMatch.computeTimeMs / 1000) * ratio;
    }
    // 同一乗算方式の別アルゴリズム実測があれば緩やかに参考にする
    const sameMul = this.state.benchmarks.find(
      (b) => b.mulMethod === mulMethod && b.verifiedDigits >= 1_000 && b.computeTimeMs > 0
    );
    if (sameMul) {
      const ratio = complexityWeight(mulMethod, targetDigits) / complexityWeight(mulMethod, sameMul.verifiedDigits);
      return (sameMul.computeTimeMs / 1000) * ratio;
    }
    // まだベンチマークが無い巨大計算（10万桁以上）向けの控えめな初期目安
    if (targetDigits >= 100_000) {
      const baseSecAt100k = mulMethod === 'gpu_ntt' ? 1.4 : mulMethod === 'fft' ? 1.8 : 4.5;
      const ratio = complexityWeight(mulMethod, targetDigits) / complexityWeight(mulMethod, 100_000);
      return baseSecAt100k * ratio;
    }
    return 0;
  }

  visualSnapshot(): VisualSnapshot {
    const {
      phase,
      algorithm,
      mulMethod,
      step,
      polygonSides,
      verifiedDigits,
      verifiedPrefix,
      lowerBound,
      upperBound,
      errorExponent,
      visualSamples,
      effectiveOpsPerSec,
      isUnleashed,
      endingTriggered,
      endingProgress,
      activeTask,
      gpuBusy,
      workerSlots,
    } = this.state;
    const busyCores = mulMethod === 'gpu_ntt'
      ? (gpuBusy ? 1 : 0)
      : workerSlots.filter((s) => s.busy).length;
    return {
      phase,
      algorithm,
      mulMethod,
      step,
      polygonSides,
      verifiedDigits,
      verifiedPrefix,
      lowerBound,
      upperBound,
      errorExponent,
      visualSamples,
      effectiveOpsPerSec,
      isUnleashed,
      endingTriggered,
      endingProgress,
      taskProgressRatio: this.progressRatio,
      isComputing: activeTask.isComputing || gpuBusy,
      busyCoreCount: busyCores,
      computingElapsedSec: this.computingElapsedSeconds,
      estimatedStepSec: this.currentEstimatedStepSeconds,
      ...this.pulse,
    };
  }

  polygonDigitsInMinute(): number | null {
    let budget = this.state.effectiveOpsPerSec * 60;
    if (budget <= 0) return null;
    budget -= 55;
    let steps = 0;
    while (budget > 0 && steps < 1_600) {
      const precision = Math.floor((steps + 1) * DIGITS_PER_POLYGON_STEP) + 2;
      budget -= 8 * (precision + 3) ** 2;
      if (budget >= 0) steps++;
    }
    return Math.max(0, Math.floor(steps * DIGITS_PER_POLYGON_STEP));
  }

  save(): void {
    this.saveElapsed = 0;
    if (this.debugSession) return;
    const {
      hardwareId,
      unlockedHardwareIds,
      unlockedUpgradeIds,
      step,
      verifiedDigits,
      verifiedPrefix,
      lowerBound,
      upperBound,
      estimate,
      errorExponent,
      polygonSides,
      insight,
      totalInsightEarned,
      reachedMilestones,
      visualSamples,
      endingProgress,
      elapsedSeconds,
      activeTask,
    } = this.state;
    try {
      writeSave({
        hardwareId,
        unlockedHardwareIds,
        unlockedUpgradeIds,
        step: activeTask.step,
        verifiedDigits,
        verifiedPrefix,
        lowerBound,
        upperBound,
        estimate,
        errorExponent,
        polygonSides,
        insight,
        totalInsightEarned,
        reachedMilestones,
        visualSamples,
        endingProgress,
        elapsedSeconds,
        progressOps: activeTask.progressOps,
        muted: this.muted,
        committedStep: step,
      });
      if (this.saveError === '進行状況を保存できません。') this.saveError = '';
    } catch {
      this.saveError = '進行状況を保存できません。';
    }
  }

  private restore(data: Checkpoint): void {
    const { progressOps, muted, committedStep, ...saved } = data;
    Object.assign(this.state, saved);
    this.state.step = committedStep;
    for (const upgrade of UPGRADES) {
      if (!saved.unlockedUpgradeIds.includes(upgrade.id)) continue;
      if (upgrade.unlocksPhase) this.state.phase = upgrade.unlocksPhase;
      if (upgrade.targetAlgorithm) this.state.algorithm = upgrade.targetAlgorithm;
      if (upgrade.targetMulMethod) this.state.mulMethod = upgrade.targetMulMethod;
    }
    // 以前「超越数」で強制終了していたセーブも、自動で限界突破エンドレスへ復帰させる
    this.state.endingTriggered = false;
    this.state.viewingFinale = false;

    // 万が一バグで 0.000... のような壊れた π 文字列が保存されていた場合は安全に自己修復する
    if (this.state.verifiedPrefix && !this.state.verifiedPrefix.startsWith('3')) {
      this.state.verifiedDigits = this.state.phase >= 5 ? CLEAR_MILESTONE_DIGITS : 0;
      this.state.verifiedPrefix =
        this.state.phase >= 5
          ? '3.1415926535897932384626433832795028841971693993751058209749445923078164062862'
          : '';
      this.state.estimate = this.state.verifiedPrefix;
      this.state.lowerBound = '';
      this.state.upperBound = '';
      this.state.errorExponent = this.state.phase >= 5 ? -CLEAR_MILESTONE_DIGITS : 0;
      this.state.insight = Math.min(this.state.insight, 100_000);
    }

    this.state.activeTask = emptyTask(saved.step, progressOps);
    this.muted = muted;
    this.applyHardware();
    this.resetPipelineCursors();
  }

  /** 必要なコア数に合わせて Go Wasm Web Worker プールを増減する（縮小時は即 terminate して負荷解放） */
  private syncWorkerPool(): void {
    const desired = this.desiredWorkerCount;
    this.state.maxUnlockedCores = this.maxUnlockedCores;
    this.state.activeWorkerCount = desired;

    // コア数を減らした場合は余剰 Worker を即座に終了し、CPU とメモリを解放する
    while (this.pool.length > desired) {
      const removed = this.pool.pop();
      removed?.worker.terminate();
    }

    while (this.pool.length < desired) {
      const idx = this.pool.length;
      try {
        const worker = new Worker(new URL('../worker/piWorker.ts', import.meta.url), { type: 'module' });
        const initId = ++this.requestId;
        const entry: WorkerPoolEntry = {
          index: idx,
          worker,
          ready: false,
          initId,
          inFlight: null,
          lastMs: 0,
          lastOpsPerSec: 0,
        };
        this.pool.push(entry);

        worker.onmessage = (event: MessageEvent<WorkerOutMessage>) => {
          if (this.pool[idx]?.worker === worker) this.receiveFromWorker(entry, event.data);
        };
        worker.onerror = (event) => {
          if (this.pool[idx]?.worker === worker) this.fail(event.message || `計算ワーカー #${idx} が停止しました`);
        };
        this.postTo(entry, {
          id: initId,
          type: 'init',
          baseUrl: new URL(import.meta.env.BASE_URL, document.baseURI).href,
        });
      } catch {
        if (this.pool.length === 0) this.fail('計算ワーカーを起動できませんでした');
        break;
      }
    }

    this.syncWorkerSlotSnapshot();
  }

  private terminatePool(): void {
    for (const entry of this.pool) {
      entry.worker.terminate();
    }
    this.pool = [];
    this.state.workerSlots = [];
  }

  private syncWorkerSlotSnapshot(): void {
    const wasBusy = this.state.activeTask.isComputing || this.state.gpuBusy;
    this.state.workerSlots = this.pool.map((entry) => ({
      index: entry.index,
      busy: entry.inFlight !== null,
      targetDigits: entry.inFlight?.plannedDigits ?? 0,
      lastMs: entry.lastMs,
      lastOpsPerSec: entry.lastOpsPerSec,
      estimatedSec: entry.inFlight?.estimatedSec ?? 0,
    }));
    const nowBusy = this.pool.some((entry) => entry.inFlight !== null) || this.state.gpuBusy;
    this.state.activeTask.isComputing = nowBusy;
    if (nowBusy && !wasBusy) {
      this.computingStartedAt = performance.now();
    } else if (!nowBusy) {
      this.computingStartedAt = 0;
    }
  }

  private resetPipelineCursors(): void {
    this.pipelineCursorDigits = this.state.verifiedDigits;
    this.pipelineCursorStep = Math.max(firstStep(this.state.algorithm), this.state.activeTask.step);
    for (const entry of this.pool) {
      entry.inFlight = null;
    }
    this.syncWorkerSlotSnapshot();
  }

  /** アイドル状態の Worker または WebGPU へ計算ジョブを割り当てる */
  private dispatchAvailableWorkers(): void {
    const { wasmError, viewingFinale, verifiedDigits, isUnleashed, mulMethod } = this.state;
    if (wasmError || viewingFinale || this.paused) return;

    const cap = this.currentDigitCap;
    const isFinalIdle = Number.isFinite(cap) && verifiedDigits >= cap && this.lastResult !== null;
    if (isFinalIdle) return;

    // WebGPU Compute Shader モード（CPU Worker を休ませて GPU に集中）
    if (mulMethod === 'gpu_ntt' && isUnleashed) {
      if (!this.state.gpuBusy) {
        void this.runGpuStep();
      }
      return;
    }

    // スロットリング中（1コア時代）は Worker 0 のみを単一パイプラインで使用
    if (!isUnleashed) {
      const primary = this.pool[0];
      if (!primary || !primary.ready || primary.inFlight || this.pending) return;
      this.dispatchSingleWorker(primary, false);
      return;
    }

    // UNLEASH 時：有限上限（Phase 4）に達していたら待機、Phase 5（上限なし）は永遠に続行
    if (Number.isFinite(cap) && verifiedDigits >= cap) return;

    // ready かつ空いている全コアへ先読みパイプラインで並列ディスパッチ！
    for (const entry of this.pool) {
      if (!entry.ready || entry.inFlight) continue;
      if (Number.isFinite(cap) && this.pipelineCursorDigits >= cap) break;
      this.dispatchSingleWorker(entry, true);
    }
  }

  private dispatchSingleWorker(entry: WorkerPoolEntry, parallelPipeline: boolean): void {
    const { algorithm, mulMethod, verifiedDigits } = this.state;
    const cap = this.currentDigitCap;

    let step: number;
    let targetDigits: number;
    let batchSize: number | undefined;

    if (!parallelPipeline) {
      step = this.state.activeTask.step;
      const goalDigits =
        algorithm === 'machin' && verifiedDigits >= 500
          ? Math.min(cap, Math.max(verifiedDigits + 80, Math.ceil(verifiedDigits * 1.2)))
          : algorithm === 'chudnovsky' && verifiedDigits >= 5_000
            ? Math.min(cap, Math.max(verifiedDigits + 1_500, Math.ceil(verifiedDigits * 1.35)))
            : verifiedDigits;
      batchSize = dynamicBatchSize(algorithm, step, goalDigits);
      targetDigits = targetPrecision(algorithm, step, verifiedDigits, cap, batchSize);
    } else {
      const baseDigits = Math.max(verifiedDigits, this.pipelineCursorDigits);
      const minStepJump =
        baseDigits >= 1_000_000
          ? 250_000
          : baseDigits >= 200_000
            ? 60_000
            : baseDigits >= 50_000
              ? 20_000
              : 4_000;
      const rawNext = Math.max(baseDigits + minStepJump, Math.ceil(baseDigits * 1.25));
      const nextGoal = Number.isFinite(cap) ? Math.min(cap, rawNext) : rawNext;
      this.pipelineCursorDigits = nextGoal;

      if (algorithm === 'gauss_legendre') {
        step = gaussStepForDigits(nextGoal);
        targetDigits = Number.isFinite(cap) ? Math.min(cap + 16, nextGoal + 16) : nextGoal + 16;
      } else {
        step = Math.max(1, this.pipelineCursorStep++);
        batchSize = dynamicBatchSize(algorithm, step, nextGoal);
        targetDigits = targetPrecision(algorithm, step, verifiedDigits, cap, batchSize, nextGoal);
      }
    }

    // 10万桁超で筆算を選んで極端にフリーズするのを防ぐ（筆算の比較実験は6万桁まで）
    if (mulMethod === 'schoolbook' && targetDigits > 60_000) {
      targetDigits = 60_000;
    }

    const payload: WasmComputeRequest = { algorithm, mulMethod, step, targetDigits };
    if (batchSize !== undefined) payload.batchSize = batchSize;

    const id = ++this.requestId;
    const plannedDigits = Math.min(cap, targetDigits);
    const estimatedSec = this.estimateStepSeconds(algorithm, mulMethod, plannedDigits);
    entry.inFlight = { id, request: payload, plannedDigits, estimatedSec };
    this.syncWorkerSlotSnapshot();
    this.postTo(entry, { id, type: 'compute', payload });
  }

  /** WebGPU Compute Shader（2素数 Montgomery NTT）で1ステップのガウス＝ルジャンドル法を実行する */
  private async runGpuStep(): Promise<void> {
    const token = ++this.gpuJobToken;
    this.state.gpuBusy = true;
    this.state.activeTask.isComputing = true;
    this.computingStartedAt = performance.now();

    try {
      if (!this.gpuMultiplier) {
        this.gpuMultiplier = new WebGpuNttMultiplier();
      }
      const initRes = await this.gpuMultiplier.init();
      if (token !== this.gpuJobToken) return;
      if (!initRes.available) {
        this.state.gpuAvailable = false;
        this.state.gpuLabel = initRes.label;
        this.state.mulMethod = 'fft';
        this.state.gpuBusy = false;
        this.state.activeTask.isComputing = false;
        this.onEvent({ notice: `WebGPU 利用不可（${initRes.label}）— CPU FFT へ戻しました` });
        this.dispatchAvailableWorkers();
        return;
      }

      const cap = this.currentDigitCap;
      // 1回目は現在桁（または最小16,000桁）でベンチマークを取り、以降 +25% ずつ上限なしで伸ばす
      const base = Math.max(16_000, this.state.verifiedDigits, this.pipelineCursorDigits);
      const minJump = base >= 1_000_000 ? 250_000 : 16_000;
      const rawNext =
        this.lastResult === null && this.state.verifiedDigits >= 16_000
          ? this.state.verifiedDigits
          : Math.max(base + minJump, Math.ceil(base * 1.25));
      const nextGoal = Number.isFinite(cap) ? Math.min(cap, rawNext) : rawNext;
      this.pipelineCursorDigits = nextGoal;
      this.gpuEstimatedSec = this.estimateStepSeconds('gauss_legendre', 'gpu_ntt', nextGoal);
      const step = gaussStepForDigits(nextGoal);

      const mul = this.gpuMultiplier;
      const result = await computePiGaussLegendreGpu(nextGoal, step, (a, b) => mul.multiply(a, b));
      if (token !== this.gpuJobToken) return;

      if (!result.ok) {
        throw new Error(result.error || 'GPU 計算結果が不正です');
      }

      this.state.gpuDispatches = mul.dispatchCount;
      this.state.gpuBusy = false;
      this.gpuEstimatedSec = 0;
      this.state.activeTask.isComputing = false;
      this.computingStartedAt = 0;
      this.complete(result, -1);
      if (this.state.mulMethod === 'gpu_ntt' && !this.state.viewingFinale) {
        this.dispatchAvailableWorkers();
      }
    } catch (err) {
      if (token !== this.gpuJobToken) return;
      this.state.gpuBusy = false;
      this.state.activeTask.isComputing = false;
      this.state.mulMethod = 'fft';
      const msg = err instanceof Error ? err.message : String(err);
      this.onEvent({ notice: `WebGPU 実行エラー（${msg}）— CPU FFT へフォールバックしました` });
      this.dispatchAvailableWorkers();
    }
  }

  private postTo(entry: WorkerPoolEntry, message: WorkerInMessage): void {
    entry.worker.postMessage(message);
  }

  private receiveFromWorker(entry: WorkerPoolEntry, message: WorkerOutMessage): void {
    if (message.id === entry.initId) {
      if (message.type === 'ready') {
        entry.ready = true;
        this.state.wasmReady = true;
        this.dispatchAvailableWorkers();
      }
      if (message.type === 'error') this.fail(message.error);
      return;
    }

    if (message.id !== entry.inFlight?.id) return;
    const request = entry.inFlight.request;
    entry.inFlight = null;
    this.syncWorkerSlotSnapshot();

    if (message.type === 'error') {
      this.fail(message.error);
      return;
    }
    if (message.type !== 'result') return;

    const result = message.payload;
    if (!result.ok) {
      this.fail(result.error || '計算結果を取得できませんでした');
      return;
    }
    if (
      result.algorithm !== request.algorithm ||
      result.mulMethod !== request.mulMethod ||
      result.step !== request.step ||
      !Number.isFinite(result.opsUsed) ||
      result.opsUsed < 0
    ) {
      this.fail('計算結果がリクエストと一致しません');
      return;
    }
    if (request.algorithm !== 'archimedes' && result.polygonSides) {
      this.fail('この Go Wasm には選択中の計算法が実装されていません');
      return;
    }

    if (this.state.isUnleashed) {
      // UNLEASH 時はスロットリングなしで即確定＆全コア合算スループットを更新
      this.complete(result, entry.index);
      this.dispatchAvailableWorkers();
    } else {
      this.pending = result;
      this.setTaskCost(result);
      this.advance(0);
    }
  }

  private setTaskCost(result: WasmComputeResponse): void {
    const factor = UPGRADES.reduce(
      (value, upgrade) =>
        this.state.unlockedUpgradeIds.includes(upgrade.id) ? value * (upgrade.costMultiplier ?? 1) : value,
      1
    );
    Object.assign(this.state.activeTask, {
      requiredOps: this.state.isUnleashed ? result.opsUsed : result.opsUsed * factor,
      breakdown: result.breakdown,
      computeTimeMs: result.computeTimeMs,
    });
    this.updateEta();
  }

  private advance(ops: number): void {
    const task = this.state.activeTask;
    task.progressOps += ops;
    this.updateEta();
    if (this.pending && (this.state.isUnleashed || task.progressOps >= task.requiredOps)) {
      this.complete(this.pending, 0);
    }
  }

  private updateEta(): void {
    const { activeTask: task, effectiveOpsPerSec } = this.state;
    task.etaSeconds =
      effectiveOpsPerSec > 0
        ? Math.max(0, task.requiredOps - task.progressOps) / (effectiveOpsPerSec * this.speed)
        : 0;
  }

  private complete(result: WasmComputeResponse, workerIndex: number): void {
    const state = this.state;
    // 万が一壊れた先頭値（3以外で始まる値）が返った場合は確定値へ反映しない
    if (result.verifiedDigits >= 1 && !result.verifiedPrefix.startsWith('3')) {
      this.fail(`異常な計算結果を検出しました（${result.verifiedPrefix.slice(0, 12)}）`);
      return;
    }
    this.lastResult = result;

    if (result.computeTimeMs > 0) {
      const rate = result.opsUsed / (result.computeTimeMs / 1_000);
      if (workerIndex >= 0) {
        const slot = this.pool[workerIndex];
        if (slot) {
          slot.lastMs = result.computeTimeMs;
          slot.lastOpsPerSec = rate;
        }
        // 並列コア稼働時は全アクティブコアの実測レートを合算表示
        const totalParallelRate = this.pool.reduce((sum, s) => sum + s.lastOpsPerSec, 0);
        this.measuredRate = totalParallelRate > 0 ? totalParallelRate : rate;
      } else {
        // GPU モード時は GPU 単体の実測スループットをそのまま表示
        this.measuredRate = rate;
      }
    }
    if (state.isUnleashed) {
      state.effectiveOpsPerSec = this.measuredRate;
      const bench: BenchmarkEntry = {
        algorithm: result.algorithm,
        mulMethod: result.mulMethod,
        verifiedDigits: result.verifiedDigits,
        opsUsed: result.opsUsed,
        computeTimeMs: result.computeTimeMs,
        workerIndex,
      };
      state.benchmarks = [bench, ...state.benchmarks].slice(0, 6);
    }

    state.step = Math.max(state.step, result.step);
    state.polygonSides = result.polygonSides ?? state.polygonSides;
    state.lowerBound = result.lowerBound;
    state.upperBound = result.upperBound;
    state.estimate = result.estimate;
    state.errorExponent = result.errorExponent;
    state.visualSamples = result.visualSamples ?? [];

    if (!state.verifiedPrefix || result.verifiedDigits > state.verifiedDigits) {
      state.verifiedPrefix = result.verifiedPrefix;
    }
    const newDigits = Math.max(0, result.verifiedDigits - state.verifiedDigits);
    state.verifiedDigits += newDigits;
    state.insight += newDigits;
    state.totalInsightEarned += newDigits;

    if (newDigits > 0) {
      this.pulse.lastDigitLockAt = performance.now();
      this.onEvent({ sound: 'digit_lock' });
    } else if (!state.isUnleashed) {
      this.onEvent({ sound: 'step_complete' });
    }

    for (const milestone of MILESTONES) {
      if (state.verifiedDigits < milestone.digits || state.reachedMilestones.includes(milestone.digits)) continue;
      state.reachedMilestones.push(milestone.digits);
      this.onEvent({
        sound: 'milestone',
        notice: `${milestone.digits.toLocaleString('ja-JP')} 桁 ／ ${milestone.title}。 ${milestone.description}`,
      });
    }

    if (!state.isUnleashed) {
      this.clearTask(result.step + 1);
    } else {
      this.pending = null;
      this.state.activeTask.step = Math.max(this.state.activeTask.step, result.step + 1);
      this.syncWorkerSlotSnapshot();
    }

    if (newDigits > 0) this.save();
  }

  private applyHardware(): void {
    const tier = this.hardware;
    this.state.isUnleashed = !!tier.isUnleashed;
    this.state.manualClickOps = tier.manualOpsPerClick;
    this.state.effectiveOpsPerSec = tier.isUnleashed ? this.measuredRate : tier.opsPerSec;
    this.state.maxUnlockedCores = this.maxUnlockedCores;
    this.state.activeWorkerCount = this.desiredWorkerCount;
  }

  private clearTask(step: number): void {
    for (const entry of this.pool) {
      entry.inFlight = null;
    }
    this.pending = null;
    this.state.activeTask = emptyTask(step);
    this.syncWorkerSlotSnapshot();
  }

  private resetProgress(): void {
    this.state = pristine();
    this.measuredRate = 0;
    this.lastResult = null;
    this.userSelectedCores = null;
    this.pipelineCursorDigits = 0;
    this.pipelineCursorStep = 1;
    this.pulse = {
      lastDigitLockAt: -Infinity,
      lastPhaseShiftAt: -Infinity,
      lastClickAt: -Infinity,
      lastUnleashAt: -Infinity,
    };
  }

  private fail(error: string): void {
    this.state.wasmError = error;
    this.state.activeTask.isComputing = false;
    for (const entry of this.pool) {
      entry.inFlight = null;
    }
    this.pending = null;
    this.syncWorkerSlotSnapshot();
  }
}
