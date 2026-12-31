import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WasmComputeResponse } from '../types';
import type { WorkerInMessage, WorkerOutMessage } from '../worker/messages';
import { HARDWARE, MAX_TARGET_DIGITS, UPGRADES } from './catalog';
import { GameController } from './GameController';
import { readSave, writeSave } from './save';

class TestWorker {
  static current: TestWorker;
  onmessage?: (event: MessageEvent<WorkerOutMessage>) => void;
  requests: WorkerInMessage[] = [];

  constructor() {
    TestWorker.current = this;
  }

  postMessage(message: WorkerInMessage): void {
    this.requests.push(message);
  }

  terminate(): void {}

  ready(): void {
    this.send({ type: 'ready', id: this.requests[0].id });
  }

  send(data: WorkerOutMessage): void {
    this.onmessage?.({ data } as MessageEvent<WorkerOutMessage>);
  }

  result(fields: Partial<WasmComputeResponse> = {}, request = this.requests.at(-1)): void {
    if (request?.type !== 'compute') throw new Error('計算リクエストが必要');
    this.send({
      type: 'result',
      id: request.id,
      payload: {
        ...request.payload, ok: true, verifiedDigits: 1, verifiedPrefix: '3.1',
        lowerBound: '3.11', upperBound: '3.18', estimate: '3.14', errorExponent: -1,
        opsUsed: 36, computeTimeMs: 2, breakdown: { addSub: 4, mul: 3, div: 2, sqrt: 1 },
        ...fields,
      },
    });
  }
}

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('Worker', TestWorker);
  vi.stubGlobal('document', { baseURI: 'https://example.test/game/' });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('ゲーム進行', () => {
  it('セーブに混入した未知のキーで内部状態を上書きさせない', () => {
    new GameController(() => {}).save();
    const markup = '<img src=x onerror=alert(1)>';
    localStorage.setItem('ultimedes.save.v1', JSON.stringify({
      ...readSave()!,
      benchmarks: [{
        algorithm: 'machin', mulMethod: 'fft', verifiedDigits: 1, opsUsed: 1, computeTimeMs: 1, workerIndex: markup,
      }],
      maxHostCores: 10_000,
    }));
    const { maxHostCores } = new GameController(() => {}).state;
    expect(maxHostCores).toBeLessThanOrEqual(32);
    expect(new GameController(() => {}).state.benchmarks).toEqual([]);
    expect(readSave()).not.toHaveProperty('benchmarks');
  });

  it('実計算の結果を必要 Ops に達したときだけ確定し、途中の Ops をロードする', () => {
    const game = new GameController(() => {});
    game.start();
    TestWorker.current.ready();
    TestWorker.current.result();
    game.manualCompute();
    game.tick(11);
    expect(game.state.activeTask.progressOps).toBe(17);
    expect(game.state.verifiedDigits).toBe(0);
    game.save();

    const loaded = new GameController(() => {});
    loaded.start();
    TestWorker.current.ready();
    TestWorker.current.result();
    loaded.speed = 10;
    loaded.tick(1.8);
    expect(loaded.state.activeTask.progressOps).toBe(35);
    expect(loaded.state.insight).toBe(0);
    loaded.manualCompute();
    expect(loaded.state.verifiedPrefix).toBe('3.1');
    expect(loaded.state.insight).toBe(1);
    loaded.purchaseHardware('abacus');
    expect(loaded.state.effectiveOpsPerSec).toBe(8);
    expect(loaded.state.insight).toBe(0);
    expect(readSave()?.step).toBe(1);
  });

  it('アルゴリズム切替後に古い応答を破棄し、確定桁と通知履歴を維持する', () => {
    const event = vi.fn();
    new GameController(event).save();
    const save = readSave()!;
    writeSave({
      ...save, insight: 42, totalInsightEarned: 42, verifiedDigits: 42, verifiedPrefix: `3.${'1'.repeat(42)}`,
      reachedMilestones: [39], unlockedUpgradeIds: ['reuse_polygons', 'newton'],
    });
    const game = new GameController(event);
    game.start();
    const worker = TestWorker.current;
    worker.ready();
    const old = worker.requests.at(-1);
    game.purchaseUpgrade('infinite_series');
    game.tick(0);
    worker.result({ verifiedDigits: 1 }, old);
    expect(game.state.activeTask.isComputing).toBe(true);
    worker.result({ verifiedDigits: 62, verifiedPrefix: `3.${'1'.repeat(62)}`, opsUsed: 0 });
    expect(game.state.verifiedDigits).toBe(62);
    expect(game.state.insight).toBe(58);
    expect(game.state.reachedMilestones).toEqual([39, 62]);
    expect(event.mock.calls.filter(([entry]) => entry.sound === 'milestone')).toHaveLength(1);
    game.tick(0);
    worker.result({ verifiedDigits: 1, opsUsed: 0 });
    expect(game.state.verifiedDigits).toBe(62);
    expect(game.state.insight).toBe(58);
  });

  it('フェーズ4でリミッターを解除し、並列コア・限界突破・任意終幕観賞へ移行できる', () => {
    new GameController(() => {}).save();
    const save = readSave()!;
    writeSave({
      ...save,
      hardwareId: 'multicore_2000s',
      unlockedHardwareIds: HARDWARE.slice(0, HARDWARE.findIndex(({ id }) => id === 'laptop_2026')).map(({ id }) => id),
      unlockedUpgradeIds: UPGRADES.slice(0, UPGRADES.findIndex(({ id }) => id === 'chudnovsky')).map(({ id }) => id),
      insight: 2_000,
      totalInsightEarned: 10_000,
      verifiedDigits: 10_000,
    });

    const game = new GameController(() => {});
    game.purchaseHardware('laptop_2026');
    expect(game.state.isUnleashed).toBe(false);
    game.purchaseUpgrade('chudnovsky');
    game.start();
    const worker = TestWorker.current;
    worker.ready();
    worker.result({ verifiedDigits: 20_000, opsUsed: 2_000_000, computeTimeMs: 2 });
    expect(game.state.verifiedDigits).toBe(10_000);
    game.purchaseHardware('laptop_2026');
    expect(game.state.verifiedDigits).toBe(20_000);
    expect(game.state.effectiveOpsPerSec).toBe(1_000_000_000);
    game.purchaseUpgrade('gauss_legendre');
    game.tick(0);
    worker.result({ verifiedDigits: 100_000, opsUsed: 3_000_000, computeTimeMs: 3 });
    expect(game.state.verifiedDigits).toBe(100_000);
    game.purchaseUpgrade('transcendence');
    // 限界突破後は強制終了せず Phase 5（200万桁キャップ）へ移行して計算が続く
    expect(game.state.phase).toBe(5);
    expect(game.state.endingTriggered).toBe(false);
    expect(game.currentDigitCap).toBe(MAX_TARGET_DIGITS);
    // 任意で終幕観賞モードへ入り、計算に戻れる
    game.toggleFinaleView(true);
    game.tick(8);
    expect(game.state.endingProgress).toBe(1);
    game.toggleFinaleView(false);
    expect(game.state.viewingFinale).toBe(false);
  });

  it('フェーズ移動の試遊をセーブから隔離する', () => {
    const game = new GameController(() => {});
    game.save();
    game.jumpToPhase(4);
    expect(game.state.phase).toBe(4);
    expect(game.state.verifiedDigits).toBe(0);
    game.unlockDebugLaptop();
    expect(game.state.isUnleashed).toBe(true);
    game.save();
    expect(new GameController(() => {}).state.phase).toBe(1);
  });

  it('並列コア数を手動で増減でき、解放上限と1コア下限を守る', () => {
    const game = new GameController(() => {});
    game.jumpToPhase(5);
    expect(game.state.maxUnlockedCores).toBeGreaterThanOrEqual(2);
    const max = game.state.maxUnlockedCores;
    game.setActiveWorkerCount(1);
    expect(game.state.activeWorkerCount).toBe(1);
    expect(game.state.workerSlots).toHaveLength(1);
    game.setActiveWorkerCount(max + 10);
    expect(game.state.activeWorkerCount).toBe(max);
    expect(game.state.workerSlots).toHaveLength(max);
    game.setActiveWorkerCount(0);
    expect(game.state.activeWorkerCount).toBe(1);
  });
});
