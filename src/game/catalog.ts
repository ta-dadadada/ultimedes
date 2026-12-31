import type { AlgorithmId, AlgorithmUpgrade, HardwareTier, PhaseId, PhysicalMilestone } from '../types';

export const PHASE_LABELS: Record<PhaseId, string> = {
  1: '多角形近似',
  2: '無限級数',
  3: '高速乗算',
  4: '急速収束',
  5: '限界突破',
};

export const ALGORITHM_LABELS: Record<AlgorithmId, string> = {
  archimedes: 'アルキメデス法',
  leibniz: 'ライプニッツ級数',
  euler_series: 'オイラー変換',
  machin: 'マチンの公式',
  chudnovsky: 'チュドノフスキー公式',
  gauss_legendre: 'ガウス＝ルジャンドル法',
};

/** 限界突破モード解禁のマイルストーン桁数 */
export const CLEAR_MILESTONE_DIGITS = 100_000;

/** 互換用定数（Phase 5 限界突破後は上限なし・エンドレスでどこまでも計算可能） */
export const MAX_TARGET_DIGITS = Number.POSITIVE_INFINITY;

export const HARDWARE: readonly HardwareTier[] = [
  { id: 'hand', name: '手計算', era: '古代', opsPerSec: 1, manualOpsPerClick: 6, requiredDigits: 0, insightCost: 0, description: '手作業で図形の辺を求める。' },
  { id: 'abacus', name: 'そろばん', era: '古代', opsPerSec: 8, manualOpsPerClick: 12, requiredDigits: 1, insightCost: 1, description: '珠を動かして繰り上がりを処理する。' },
  { id: 'log_tables', name: '助手・対数表', era: '17世紀', opsPerSec: 80, manualOpsPerClick: 24, requiredDigits: 3, insightCost: 2, description: '表の参照と分業で計算を進める。' },
  { id: 'pascaline', name: 'パスカリーヌ', era: '1642年', opsPerSec: 600, manualOpsPerClick: 80, requiredDigits: 5, insightCost: 2, description: '歯車で桁上がりを処理する。' },
  { id: 'difference_engine', name: '階差機関', era: '19世紀', opsPerSec: 4_000, manualOpsPerClick: 400, requiredDigits: 9, insightCost: 3, description: '数表を機械で作る。' },
  { id: 'relay', name: 'リレー式計算機', era: '1940年代', opsPerSec: 25_000, manualOpsPerClick: 2_500, requiredDigits: 14, insightCost: 4, description: '電磁リレーで演算を自動化する。' },
  { id: 'eniac', name: 'ENIAC', era: '1946年', opsPerSec: 150_000, manualOpsPerClick: 15_000, requiredDigits: 22, insightCost: 6, description: '真空管で十進演算を高速化する。' },
  { id: 'ibm_7090', name: 'IBM 7090', era: '1960年', opsPerSec: 1_200_000, manualOpsPerClick: 120_000, requiredDigits: 62, insightCost: 12, description: 'トランジスタ式の大型計算機。' },
  { id: 'early_pc', name: '初期パソコン', era: '1980年代', opsPerSec: 20_000_000, manualOpsPerClick: 2_000_000, requiredDigits: 1_000, insightCost: 80, description: '個人の机で大規模な計算を回す。' },
  { id: 'workstation_90s', name: 'ワークステーション', era: '1990年代', opsPerSec: 120_000_000, manualOpsPerClick: 12_000_000, requiredDigits: 3_000, insightCost: 250, description: 'RISC プロセッサと大容量キャッシュで高速乗算を加速する。' },
  { id: 'multicore_2000s', name: 'マルチコア PC', era: '2000年代', opsPerSec: 600_000_000, manualOpsPerClick: 60_000_000, requiredDigits: 6_000, insightCost: 500, description: '複数コアで FFT 乗算を並列に押し広げる。' },
  { id: 'laptop_2026', name: '2026年ラップトップ', era: '2026年', opsPerSec: 0, manualOpsPerClick: 0, requiredDigits: 10_000, insightCost: 500, isUnleashed: true, workerCount: 1, description: 'UNLEASH。実際の CPU 速度で計算する（1コア）。' },
  { id: 'dual_worker', name: '並列 Wasm（2コア）', era: '2026年・並列', opsPerSec: 0, manualOpsPerClick: 0, requiredDigits: 30_000, insightCost: 1_000, isUnleashed: true, workerCount: 2, description: '最大2本の Web Worker を並列稼働。稼働コア数は後から自由に調整可能。' },
  { id: 'quad_worker', name: 'クアッド並列（4コア）', era: '2026年・並列', opsPerSec: 0, manualOpsPerClick: 0, requiredDigits: 100_000, insightCost: 3_000, isUnleashed: true, workerCount: 4, description: '最大4コア並列。⚠ 端末の CPU 負荷・発熱・メモリ使用量が増加します。' },
  { id: 'full_cores', name: '全コア上限解放（FULL CORES）', era: '2026年・極限', opsPerSec: 0, manualOpsPerClick: 0, requiredDigits: 250_000, insightCost: 8_000, isUnleashed: true, isFullCores: true, description: '端末の全論理コアまで上限解放。⚠ 全コア稼働は端末を大きく圧迫します（手動で調整可）。' },
];

export const UPGRADES: readonly AlgorithmUpgrade[] = [
  { id: 'reuse_polygons', name: '多角形の再帰計算', category: 'optimization', requiredDigits: 2, insightCost: 1, costMultiplier: 0.6, description: '辺の再利用で必要 Ops を40%削減する。' },
  { id: 'newton', name: 'ニュートン開平', category: 'optimization', requiredDigits: 7, insightCost: 2, costMultiplier: 0.6, description: '開平の効率化で必要 Ops をさらに40%削減する。' },
  { id: 'infinite_series', name: '無限級数への転換', category: 'algorithm', requiredDigits: 35, insightCost: 4, targetAlgorithm: 'leibniz', unlocksPhase: 2, description: '交互級数で π に近づく。' },
  { id: 'euler_transform', name: 'オイラー変換', category: 'algorithm', requiredDigits: 35, insightCost: 3, targetAlgorithm: 'euler_series', description: '交互級数の収束を速める。' },
  { id: 'machin_formula', name: 'マチンの公式', category: 'algorithm', requiredDigits: 35, insightCost: 5, targetAlgorithm: 'machin', description: '逆正接の級数で高精度に近づく。' },
  { id: 'karatsuba', name: 'カラツバ乗算', category: 'multiplication', requiredDigits: 1_000, insightCost: 40, targetMulMethod: 'karatsuba', unlocksPhase: 3, description: '桁を分割し、乗算回数を減らす。' },
  { id: 'fft', name: 'FFT 乗算', category: 'multiplication', requiredDigits: 2_000, insightCost: 100, targetMulMethod: 'fft', description: '畳み込みで大きな数の乗算を速める。' },
  { id: 'binary_splitting', name: '二分分割法の最適化', category: 'optimization', requiredDigits: 4_000, insightCost: 350, costMultiplier: 0.5, description: '級数の項を二分木でまとめて計算し、必要 Ops を半減する。' },
  { id: 'chudnovsky', name: 'チュドノフスキー公式', category: 'algorithm', requiredDigits: 10_000, insightCost: 250, targetAlgorithm: 'chudnovsky', unlocksPhase: 4, description: '1項で約14桁ずつ収束する。' },
  { id: 'gauss_legendre', name: 'ガウス＝ルジャンドル法', category: 'algorithm', requiredDigits: 20_000, insightCost: 500, targetAlgorithm: 'gauss_legendre', description: '反復ごとに確定桁数がほぼ倍になる。' },
  { id: 'transcendence', name: '限界突破（エンドレス実測）', category: 'ending', requiredDigits: CLEAR_MILESTONE_DIGITS, insightCost: 0, unlocksPhase: 5, description: '桁数上限を完全撤廃し、端末の物理限界まで永遠に実計算へ挑む。' },
];

export const MILESTONES: readonly PhysicalMilestone[] = [
  { digits: 39, title: '水素原子の精度', description: '観測可能な宇宙を直径とする円の円周を、水素原子の大きさより小さい誤差で求められる。' },
  { digits: 62, title: 'プランク長の精度', description: '同じ円周を、プランク長より小さい誤差で求められる。' },
  { digits: 1_000, title: '千桁の確定', description: '円周率の小数点以下1,000桁を確定した。' },
  { digits: 10_000, title: '一万桁の確定', description: '円周率の小数点以下10,000桁を確定した。' },
  { digits: 100_000, title: '十万桁の確定', description: '十万桁を突破。上限なしの限界突破・マルチコア並列へ挑める。' },
  { digits: 250_000, title: '二十五万桁の確定', description: '全コア並列への扉が開いた。' },
  { digits: 500_000, title: '五十万桁の確定', description: 'ブラウザ上で50万桁を厳密に確定した。' },
  { digits: 1_000_000, title: '百万桁の確定', description: '100万桁到達！あなたの端末が100万桁の真の π を削り出した。' },
  { digits: 2_000_000, title: '二百万桁の確定', description: '200万桁突破！ここからは未踏の物理限界領域。' },
  { digits: 5_000_000, title: '五百万桁の確定', description: '500万桁突破！ブラウザ計算の常識を超えた。' },
  { digits: 10_000_000, title: '一千万桁の確定', description: '1,000万桁の大台に到達した！' },
];
