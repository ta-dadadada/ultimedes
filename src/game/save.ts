import type { GameState } from '../types';
import { HARDWARE, UPGRADES } from './catalog';

const SAVE_KEY = 'ultimedes.save.v1';

export type Checkpoint = Pick<GameState,
  'hardwareId' | 'unlockedHardwareIds' | 'unlockedUpgradeIds' | 'step' | 'verifiedDigits' |
  'verifiedPrefix' | 'lowerBound' | 'upperBound' | 'estimate' | 'errorExponent' | 'polygonSides' |
  'insight' | 'totalInsightEarned' | 'reachedMilestones' | 'visualSamples' |
  'endingProgress' | 'elapsedSeconds'
> & { progressOps: number; muted: boolean; committedStep: number };

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isNonnegative = (value: unknown): value is number => isNumber(value) && value >= 0;
const isInteger = (value: unknown): value is number => isNonnegative(value) && Number.isSafeInteger(value);
const all = (value: unknown, check: (item: unknown) => boolean): boolean => Array.isArray(value) && value.every(check);

function isCheckpoint(value: unknown): value is Checkpoint {
  if (!value || typeof value !== 'object') return false;
  const save = value as Partial<Checkpoint>;
  return HARDWARE.some(({ id }) => id === save.hardwareId)
    && all(save.unlockedHardwareIds, (item) => HARDWARE.some(({ id }) => id === item))
    && save.unlockedHardwareIds?.includes(save.hardwareId!) === true
    && all(save.unlockedUpgradeIds, (item) => UPGRADES.some(({ id }) => id === item))
    && isInteger(save.step)
    && isInteger(save.committedStep)
    && isInteger(save.verifiedDigits)
    && typeof save.verifiedPrefix === 'string'
    && typeof save.lowerBound === 'string'
    && typeof save.upperBound === 'string'
    && typeof save.estimate === 'string'
    && typeof save.polygonSides === 'string'
    && isNumber(save.errorExponent)
    && isInteger(save.insight)
    && isInteger(save.totalInsightEarned)
    && save.insight <= save.totalInsightEarned
    && all(save.reachedMilestones, isInteger)
    && all(save.visualSamples, isNumber)
    && isNonnegative(save.endingProgress)
    && save.endingProgress <= 1
    && isNonnegative(save.elapsedSeconds)
    && isNonnegative(save.progressOps)
    && typeof save.muted === 'boolean';
}

export function readSave(): Checkpoint | null {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!isCheckpoint(parsed)) throw new Error('セーブデータを読み込めません');
  // 復元時に state へ一括代入されるため、検証済みのキーだけを取り出して未知のキーを捨てる。
  const {
    hardwareId, unlockedHardwareIds, unlockedUpgradeIds, step, verifiedDigits,
    verifiedPrefix, lowerBound, upperBound, estimate, errorExponent, polygonSides,
    insight, totalInsightEarned, reachedMilestones, visualSamples,
    endingProgress, elapsedSeconds, progressOps, muted, committedStep,
  } = parsed;
  return {
    hardwareId, unlockedHardwareIds, unlockedUpgradeIds, step, verifiedDigits,
    verifiedPrefix, lowerBound, upperBound, estimate, errorExponent, polygonSides,
    insight, totalInsightEarned, reachedMilestones, visualSamples,
    endingProgress, elapsedSeconds, progressOps, muted, committedStep,
  };
}

/**
 * 数百万桁以上の文字列をそのまま保存すると localStorage (約5MB) を溢れさせるため、
 * 表示・検算に必要な先頭と末尾だけを保存用に軽量圧縮する（verifiedDigits 数値は完全保持）。
 */
function compactDigitsForSave(text: string, head = 512, tail = 128): string {
  if (text.length <= head + tail + 16) return text;
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

export function writeSave(data: Checkpoint): void {
  const safe: Checkpoint = {
    ...data,
    verifiedPrefix: compactDigitsForSave(data.verifiedPrefix, 512, 128),
    estimate: compactDigitsForSave(data.estimate, 256, 64),
    lowerBound: compactDigitsForSave(data.lowerBound, 64, 0),
    upperBound: compactDigitsForSave(data.upperBound, 64, 0),
  };
  localStorage.setItem(SAVE_KEY, JSON.stringify(safe));
}
