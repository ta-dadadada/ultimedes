import { achievementImage, achievementPost } from './achievement';
import type { AlgorithmId, MulMethod, PhaseId } from '../types';
import { SoundEngine } from '../audio/SoundEngine';
import { ALGORITHM_LABELS, CLEAR_MILESTONE_DIGITS, HARDWARE, PHASE_LABELS, UPGRADES } from '../game/catalog';
import { GameController, type GameEvent } from '../game/GameController';
import { BlackboardRenderer } from '../visual/BlackboardRenderer';
import { renderHardwareIcon } from './hardwareIcons';

const number = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });
const format = (n: number) => number.format(n);
const time = (seconds: number) => seconds >= 60 ? `${format(seconds / 60)} 分` : `${seconds.toFixed(1)} 秒`;
const MUL_LABELS: Record<MulMethod, string> = {
  schoolbook: '筆算',
  karatsuba: 'カラツバ',
  fft: 'FFT',
  gpu_ntt: 'WebGPU',
};

function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

export class AppView {
  private readonly sound = new SoundEngine();
  private readonly renderer = new BlackboardRenderer();
  private readonly game: GameController;
  private readonly notices: string[] = [];
  private readonly elements = new Map<string, HTMLElement>();
  private noticeUntil = 0;

  constructor(private readonly root: HTMLElement) {
    this.game = new GameController((event) => this.onGameEvent(event));
    this.sound.setMuted(this.game.muted);
    this.root.innerHTML = `
      <main class="board">
        <header class="board-header">
          <div class="title-row">
            <h1>ULTIMEDES <span aria-hidden="true">π</span></h1>
            <div class="toolbar">
              <button id="finale-toggle" type="button" hidden>終幕鑑賞</button>
              <button id="share" type="button" class="gold" aria-haspopup="dialog">記録を共有</button>
              <button id="mute" type="button" aria-pressed="false">消音</button>
              <button id="reset" type="button">リセット</button>
            </div>
          </div>
          <div class="readout">
            <div class="ribbon">
              <span class="label">円周率 π</span>
              <div class="digits" tabindex="0"><span id="locked"></span><span id="unlocked"></span></div>
            </div>
            <dl class="metrics">
              <div><dt>確定桁数</dt><dd id="digit-count" class="gold"></dd></div>
              <div><dt>知見</dt><dd id="insight" class="sage"></dd></div>
              <div><dt>フェーズ</dt><dd id="phase"></dd></div>
            </dl>
          </div>
        </header>

        <div class="workspace">
          <figure class="diagram">
            <div class="canvas-wrap"><canvas aria-label="円周率の近似図"></canvas></div>
            <figcaption><span id="method"></span><span id="geometry" class="mono"></span></figcaption>
            <div id="notices" class="toast" role="status"></div>
          </figure>
          <section class="task-panel" aria-labelledby="task-title">
            <h2 id="task-title" tabindex="-1">次の計算</h2>
            <p id="step" class="step-name"></p>
            <dl class="breakdown mono">
              <div><dt>加減算</dt><dd id="add"></dd></div>
              <div><dt>乗算</dt><dd id="mul"></dd></div>
              <div><dt>除算</dt><dd id="div"></dd></div>
              <div><dt>平方根</dt><dd id="sqrt"></dd></div>
            </dl>
            <dl class="task-stats">
              <div><dt id="ops-label">必要量</dt><dd class="coral" id="ops"></dd></div>
              <div><dt id="rate-label">処理上限</dt><dd class="cyan" id="rate"></dd></div>
            </dl>
            <p id="era" class="era"><span id="era-icon" class="era-icon"></span><span id="era-text"></span></p>
            <div id="cores-box" class="cores-box" hidden>
              <div class="cores-head">
                <div id="cores-title" class="cores-title"></div>
                <div class="cores-adjust">
                  <button id="cores-pause" class="core-step-btn" type="button" aria-label="計算の一時停止と再開">⏸</button>
                  <button id="cores-dec" class="core-step-btn" type="button" aria-label="稼働コア数を減らす">−</button>
                  <button id="cores-inc" class="core-step-btn" type="button" aria-label="稼働コア数を増やす">＋</button>
                </div>
              </div>
              <div id="cores-warning" class="cores-warning"></div>
              <div id="cores-grid" class="cores-grid mono"></div>
            </div>
            <progress id="progress" aria-label="演算の進捗" max="1"></progress>
            <div class="progress-label mono"><span id="progress-text"></span><span id="eta"></span></div>
            <button id="compute" type="button" class="compute"></button>
            <p id="comparison" class="comparison"></p>
            <p id="wasm-error" class="error" role="status"></p>
            <button id="retry" type="button" hidden>計算を再試行</button>
          </section>
        </div>

        <div class="trees">
          <section class="tree hardware" aria-labelledby="hardware-heading">
            <h2 id="hardware-heading">ハードウェア</h2>
            <button id="hardware" class="upgrade upgrade-hw" type="button">
              <span id="hardware-icon" class="hw-badge" aria-hidden="true"></span>
              <span class="upgrade-body">
                <span class="upgrade-line"><strong id="hardware-name"></strong><span id="hardware-cost"></span></span>
                <span id="hardware-details" class="upgrade-details"></span>
              </span>
            </button>
            <p class="upcoming upcoming-hw" id="hardware-next"></p>
          </section>
          <section class="tree algorithm" aria-labelledby="algorithm-heading">
            <h2 id="algorithm-heading">アルゴリズム</h2>
            <button id="upgrade" class="upgrade" type="button">
              <span class="upgrade-line"><strong id="upgrade-name"></strong><span id="upgrade-cost"></span></span>
              <span id="upgrade-details" class="upgrade-details"></span>
            </button>
            <p class="upcoming" id="upgrade-next"></p>
          </section>
        </div>

        <section id="bench-lab" class="bench-lab" aria-labelledby="bench-heading" hidden>
          <div class="bench-controls">
            <div>
              <h2 id="bench-heading">実 CPU / GPU 実験室（自由切替）</h2>
              <div class="switch-row">
                <span class="switch-label">アルゴリズム</span>
                <div id="algo-switcher" class="switch-group"></div>
              </div>
              <div class="switch-row">
                <span class="switch-label">乗算方式</span>
                <div id="mul-switcher" class="switch-group"></div>
              </div>
              <p id="gpu-status" class="gpu-status mono"></p>
            </div>
            <div class="bench-log-wrap">
              <div class="switch-label">直近の実測ベンチマーク（Go Wasm CPU / WebGPU）</div>
              <ul id="bench-list" class="bench-list mono"></ul>
            </div>
          </div>
        </section>

        <p id="save-error" class="error" role="status"></p>
        <aside id="debug" class="debug" aria-labelledby="debug-title" hidden>
          <div class="title-row"><h2 id="debug-title">デバッグ</h2><button id="debug-close" type="button">閉じる</button></div>
          <label for="speed">演算速度</label>
          <select id="speed">
            <option value="1">1倍</option><option value="10">10倍</option>
            <option value="100">100倍</option><option value="1000">1,000倍</option>
            <option value="1000000">100万倍</option>
          </select>
          <label for="jump">フェーズ移動</label>
          <select id="jump">${Object.entries(PHASE_LABELS).map(([id, label]) =>
            `<option value="${id}">${id} ／ ${label}</option>`).join('')}</select>
          <button id="jump-button" type="button">移動</button>
          <button id="debug-unleash" type="button" hidden>試験用 UNLEASH</button>
          <p id="debug-status">フェーズ移動後の進行は保存されません。</p>
        </aside>
        <dialog id="share-dialog" aria-labelledby="share-title">
          <form method="dialog" class="title-row">
            <h2 id="share-title">記録を共有</h2>
            <button autofocus>閉じる</button>
          </form>
          <p id="share-empty">小数点以下が1桁確定すると、記録を共有できます。</p>
          <div id="share-result">
            <img id="share-preview" alt="">
            <p id="share-text"></p>
            <div class="dialog-actions">
              <a id="share-save" class="gold">画像を保存（PNG）</a>
              <button id="share-copy" type="button">投稿文をコピー</button>
            </div>
            <p id="share-status" role="status"></p>
            <p>画像を添える場合は、保存した画像を投稿画面で追加してください。</p>
            <div class="dialog-actions">
              <a id="share-x" target="_blank" rel="noopener noreferrer">Xで投稿</a>
              <a id="share-bluesky" target="_blank" rel="noopener noreferrer">Blueskyで投稿</a>
            </div>
          </div>
        </dialog>
        <dialog id="reset-dialog" aria-labelledby="reset-title">
          <form method="dialog">
            <h2 id="reset-title">最初からやり直す</h2>
            <p>保存済みの計算結果と解放済みの項目を消去します。</p>
            <div class="dialog-actions">
              <button value="cancel" autofocus>キャンセル</button>
              <button value="reset">リセット</button>
            </div>
          </form>
        </dialog>
      </main>`;
  }

  start(): void {
    const canvas = this.root.querySelector('canvas')!;
    this.renderer.mount(canvas);
    const resize = () => this.renderer.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);
    new ResizeObserver(resize).observe(canvas);
    resize();
    this.renderer.start();
    this.bindEvents();
    this.game.start();

    let frameAt = performance.now();
    let paintedAt = -Infinity;
    const frame = (now: number) => {
      this.game.tick(Math.max(0, (now - frameAt) / 1000));
      this.renderer.updateSnapshot(this.game.visualSnapshot());
      if (now - paintedAt >= 75) {
        this.render(now);
        paintedAt = now;
      }
      frameAt = now;
      requestAnimationFrame(frame);
    };
    this.render(frameAt);
    requestAnimationFrame(frame);
  }

  private bindEvents(): void {
    const onClick = (id: string, action: () => void) => {
      this.element<HTMLButtonElement>(id).addEventListener('click', () => {
        this.sound.unlock();
        action();
        this.render();
      });
    };
    onClick('finale-toggle', () => {
      this.game.toggleFinaleView();
    });
    onClick('cores-pause', () => {
      this.game.togglePaused();
    });
    onClick('cores-dec', () => {
      this.game.setActiveWorkerCount(this.game.state.activeWorkerCount - 1);
    });
    onClick('cores-inc', () => {
      this.game.setActiveWorkerCount(this.game.state.activeWorkerCount + 1);
    });
    onClick('mute', () => {
      this.game.setMuted(!this.sound.isMuted());
      this.sound.setMuted(this.game.muted);
    });
    this.element('algo-switcher').addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-algo]');
      if (!btn?.dataset.algo) return;
      this.sound.unlock();
      this.game.selectAlgorithm(btn.dataset.algo as AlgorithmId);
      this.render();
    });
    this.element('mul-switcher').addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-mul]');
      if (!btn?.dataset.mul) return;
      this.sound.unlock();
      this.game.selectMulMethod(btn.dataset.mul as MulMethod);
      this.render();
    });
    onClick('compute', () => this.game.manualCompute());
    onClick('hardware', () => {
      const tier = this.game.nextHardware;
      if (tier) this.game.purchaseHardware(tier.id);
    });
    onClick('upgrade', () => {
      const upgrade = this.game.nextUpgrade;
      if (upgrade) this.game.purchaseUpgrade(upgrade.id);
    });
    onClick('retry', () => {
      this.game.start();
      this.element('task-title').focus();
    });

    const share = this.element<HTMLDialogElement>('share-dialog');
    const postText = this.element('share-text');
    const status = this.element('share-status');
    onClick('share', () => {
      const { verifiedDigits, verifiedPrefix } = this.game.state;
      this.element('share-empty').hidden = verifiedDigits > 0;
      this.element('share-result').hidden = verifiedDigits === 0;
      if (verifiedDigits > 0) {
        const debug = this.game.debugSession;
        const post = achievementPost(verifiedDigits, debug, new URL(location.href));
        postText.textContent = post.text;
        this.element<HTMLAnchorElement>('share-x').href = post.x;
        this.element<HTMLAnchorElement>('share-bluesky').href = post.bluesky;
        const preview = this.element<HTMLImageElement>('share-preview');
        const save = this.element<HTMLAnchorElement>('share-save');
        const image = achievementImage(post.count, verifiedPrefix, debug);
        preview.hidden = save.hidden = !image;
        status.textContent = image ? '' : '画像を作成できませんでした。投稿文は共有できます。';
        if (image) {
          preview.src = save.href = image;
          save.download = `ultimedes-${verifiedDigits}.png`;
        }
      }
      share.showModal();
    });
    onClick('share-copy', async () => {
      try {
        await navigator.clipboard.writeText(postText.innerText);
        status.textContent = '投稿文をコピーしました。';
      } catch {
        status.textContent = 'コピーできませんでした。投稿文を選択してコピーしてください。';
      }
    });
    const dialog = this.element<HTMLDialogElement>('reset-dialog');
    onClick('reset', () => {
      dialog.returnValue = '';
      dialog.showModal();
    });
    dialog.addEventListener('close', () => {
      if (dialog.returnValue !== 'reset') return;
      this.clearNotices();
      this.game.reset();
      this.element<HTMLSelectElement>('speed').value = '1';
      this.render();
    });

    const debug = this.element('debug');
    const speed = this.element<HTMLSelectElement>('speed');
    let previousFocus: HTMLElement | null = null;
    const toggleDebug = () => {
      debug.hidden = !debug.hidden;
      if (debug.hidden) previousFocus?.focus();
      else {
        previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        speed.focus();
      }
    };
    onClick('debug-close', toggleDebug);
    window.addEventListener('keydown', (event) => {
      if (share.open) return;
      if (import.meta.env.DEV && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && event.shiftKey
        && event.code === 'KeyD' && !dialog.open) {
        event.preventDefault();
        this.sound.unlock();
        toggleDebug();
      } else if (event.key === 'Escape' && !debug.hidden && debug.contains(document.activeElement) && !dialog.open) {
        toggleDebug();
      }
    });
    speed.addEventListener('change', () => {
      this.game.speed = Number(speed.value);
    });
    onClick('jump-button', () => {
      this.clearNotices();
      this.game.jumpToPhase(Number(this.element<HTMLSelectElement>('jump').value) as PhaseId);
    });
    onClick('debug-unleash', () => this.game.unlockDebugLaptop());
    window.addEventListener('pagehide', () => this.game.save());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.game.save();
    });
  }

  private render(now = performance.now()): void {
    const game = this.game;
    const state = game.state;
    const task = state.activeTask;
    const put = (id: string, value: string) => setText(this.element(id), value);
    const last = state.isUnleashed ? game.lastResult : null;
    const breakdown = last?.breakdown ?? task.breakdown;
    const showCost = !!last || task.requiredOps > 0;
    const isLimited = !state.isUnleashed;
    const progress = this.element<HTMLProgressElement>('progress');
    const step = task.step;
    const sides = step <= 53 ? format(6 * 2 ** step) : `6 × 2^${step}`;

    // 長い結果では先頭と末尾の確定桁を見せる。
    const prefix = state.verifiedPrefix;
    put('locked', prefix.length <= 90 ? prefix : `${prefix.slice(0, 64)}…${prefix.slice(-24)}`);
    const nextDigits = !prefix || state.estimate.startsWith(prefix) ? state.estimate.slice(prefix.length, prefix.length + 12) : '';
    put('unlocked', nextDigits ? `${nextDigits}…` : prefix ? '' : '—');
    put('digit-count', `${format(state.verifiedDigits)} 桁`);
    put('insight', format(state.insight));
    put('phase', `${state.phase} / 5`);
    this.element('mute').setAttribute('aria-pressed', String(this.sound.isMuted()));
    put('method', state.endingTriggered ? '超越性の証明 ／ 記号 π の定義' : `${ALGORITHM_LABELS[state.algorithm]} ／ ${MUL_LABELS[state.mulMethod]}`);
    const polygonSides = /^\d{1,15}$/.test(state.polygonSides) ? format(Number(state.polygonSides)) : state.polygonSides;
    put('geometry', [
      state.algorithm === 'archimedes' ? `${polygonSides} 辺` : '',
      state.estimate ? `誤差 ≈ 10^${state.errorExponent.toFixed(1)}` : '',
    ].filter(Boolean).join(' ／ '));

    put('task-title', state.viewingFinale ? '終幕観賞中' : state.isUnleashed ? '実 CPU / GPU 計算' : '次の計算');
    const goalDigits = game.nextGoalDigits;
    const limitBreakReady =
      !state.viewingFinale &&
      state.phase === 4 &&
      state.isUnleashed &&
      state.verifiedDigits >= CLEAR_MILESTONE_DIGITS &&
      game.nextUpgrade?.category === 'ending';

    put('step', state.viewingFinale ? '超越数への回帰（いつでも計算に戻れます）'
      : game.paused ? '一時停止中（▶ ボタンで再開）'
      : limitBreakReady ? '★ 100,000 桁到達 — 下の「限界突破」で上限撤廃！'
      : state.phase >= 5 ? `エンドレス実測中（上限なし・次目標 ${format(goalDigits)} 桁）`
      : state.algorithm === 'archimedes' ? `正 ${sides} 角形` : `ステップ ${format(step)}`);
    put('add', showCost ? format(breakdown.addSub) : '—');
    put('mul', showCost ? format(breakdown.mul) : '—');
    put('div', showCost ? format(breakdown.div) : '—');
    put('sqrt', showCost ? format(breakdown.sqrt) : '—');
    put('ops-label', isLimited ? '必要量' : '直近の演算量');
    put('ops', showCost ? `${format(last?.opsUsed ?? task.requiredOps)} Ops` : '—');
    put('rate-label', isLimited ? '処理上限' : state.activeWorkerCount > 1 ? '並列合算速度' : '実測速度');
    put('rate', state.effectiveOpsPerSec > 0 ? `${format(state.effectiveOpsPerSec)} Ops/s` : '—');
    const eraIconEl = this.element('era-icon');
    const eraIconHtml = renderHardwareIcon(game.hardware.id, 'hw-icon hw-icon-sm');
    if (eraIconEl.innerHTML !== eraIconHtml) eraIconEl.innerHTML = eraIconHtml;
    put('era-text', `${game.hardware.era} ／ ${game.hardware.name}${isLimited ? '' : ` ／ ${state.activeWorkerCount}コア`}`);

    // 終幕鑑賞ボタン（10万桁到達後またはPhase 5で常時アクセス可能）
    const finaleBtn = this.element<HTMLButtonElement>('finale-toggle');
    finaleBtn.hidden = !(state.verifiedDigits >= CLEAR_MILESTONE_DIGITS || state.phase >= 5 || state.viewingFinale);
    setText(finaleBtn, state.viewingFinale ? '計算に戻る' : '終幕鑑賞');

    // 並列コア稼働ランプ＋手動増減＋端末負荷リスク表示（UNLEASH 後に表示）
    const coresBox = this.element('cores-box');
    coresBox.hidden = !state.isUnleashed || state.viewingFinale;
    if (!coresBox.hidden) {
      const pauseBtn = this.element<HTMLButtonElement>('cores-pause');
      setText(pauseBtn, game.paused ? '▶' : '⏸');
      pauseBtn.setAttribute('aria-pressed', String(game.paused));
      const decBtn = this.element<HTMLButtonElement>('cores-dec');
      const incBtn = this.element<HTMLButtonElement>('cores-inc');
      const warnEl = this.element('cores-warning');
      const coresGrid = this.element('cores-grid');

      if (state.mulMethod === 'gpu_ntt') {
        put('cores-title', `WebGPU Compute：${state.gpuLabel}（ディスパッチ ${format(state.gpuDispatches)} 回）`);
        decBtn.disabled = true;
        incBtn.disabled = true;
        coresBox.dataset.load = 'caution';
        setText(warnEl, '⚠ GPU 高負荷：Compute Shader で VRAM・発熱・バッテリーを消費します（乗算方式を FFT に戻すと CPU 計算へ復帰）。');
        const gpuChip = `<span class="core-chip${state.gpuBusy ? ' busy' : ''}">GPU ${state.gpuBusy ? 'NTT 計算中' : '待機'}</span>`;
        if (coresGrid.innerHTML !== gpuChip) coresGrid.innerHTML = gpuChip;
      } else {
        const busyCount = state.workerSlots.filter((s) => s.busy).length;
        put(
          'cores-title',
          `稼働コア：${state.activeWorkerCount} / 解放上限 ${state.maxUnlockedCores}（稼働中 ${busyCount}・端末 ${state.maxHostCores} コア）`
        );

        decBtn.disabled = state.activeWorkerCount <= 1;
        incBtn.disabled = state.activeWorkerCount >= state.maxUnlockedCores;

        const loadRatio = state.activeWorkerCount / Math.max(1, state.maxHostCores);
        let level: 'safe' | 'caution' | 'danger' = 'safe';
        let warnText = '低負荷（安全圏）— 端末への影響は小さい状態です。';
        if (state.activeWorkerCount >= state.maxHostCores || loadRatio >= 0.8) {
          level = 'danger';
          warnText = '⚠ 危険（高負荷）：CPU 全開・発熱・メモリ圧迫・バッテリー急減に注意。重くなったら「−」で下げてください。';
        } else if (loadRatio >= 0.45 || state.activeWorkerCount >= 4) {
          level = 'caution';
          warnText = '⚠ 注意（中〜高負荷）：ファン回転・発熱・バッテリー消費が増えます（並列数 × メモリ消費）。';
        }
        coresBox.dataset.load = level;
        setText(warnEl, warnText);

        const chipsHtml = state.workerSlots
          .map((slot) => {
            const cls = slot.busy ? 'core-chip busy' : 'core-chip';
            const detail = slot.busy && slot.targetDigits > 0
              ? `${format(Math.round(slot.targetDigits / 1000))}k桁`
              : slot.lastMs > 0
                ? `${slot.lastMs.toFixed(0)}ms`
                : '待機';
            return `<span class="${cls}">C${slot.index} ${detail}</span>`;
          })
          .join('');
        if (coresGrid.innerHTML !== chipsHtml) coresGrid.innerHTML = chipsHtml;
      }
    }

    progress.hidden = state.viewingFinale;
    const isActiveCompute = task.isComputing || state.gpuBusy;
    progress.classList.toggle('computing', isActiveCompute && !state.viewingFinale);
    if (task.isComputing && isLimited) {
      progress.removeAttribute('value');
    } else if (isLimited) {
      progress.value = game.progressRatio;
    } else {
      progress.value = Math.min(1, state.verifiedDigits / goalDigits);
    }

    const elapsedSec = game.computingElapsedSeconds;
    const estSec = game.currentEstimatedStepSeconds;
    const formatApprox = (s: number) => (s >= 60 ? `約 ${(s / 60).toFixed(1)} 分` : `約 ${Math.max(1, Math.round(s))} 秒`);
    const estNote = estSec >= 1.5 ? ` / 目安 ${formatApprox(estSec)}` : '';
    const secNote = elapsedSec >= 0.2 || estNote ? `・${elapsedSec.toFixed(1)}秒${estNote}` : '';
    const progressEl = this.element('progress-text');
    progressEl.classList.toggle('live-status', isActiveCompute && !state.viewingFinale);

    put('progress-text', state.viewingFinale ? '収束'
      : game.paused ? '一時停止中'
      : !state.wasmReady && !state.wasmError ? 'Go Wasm を読み込み中…'
      : state.mulMethod === 'gpu_ntt' && state.gpuBusy ? `● WebGPU で実計算中（${elapsedSec.toFixed(1)}秒${estNote}）…`
      : task.isComputing ? `● Go Wasm で実計算中（${state.workerSlots.filter((s) => s.busy).length}コア${secNote}）…`
      : limitBreakReady ? '100% 到達 — 下の「限界突破」で上限撤廃'
      : isLimited && showCost ? `${format(game.progressRatio * 100)}% ／ ${format(Math.min(task.progressOps, task.requiredOps))} Ops`
      : last ? `次目標まで ${format(Math.min(100, (state.verifiedDigits / goalDigits) * 100))}% ／ 直近 ${last.computeTimeMs.toFixed(1)} ms`
      : '');
    put('eta', isLimited && showCost && !state.wasmError
      ? `残り ${time(task.etaSeconds)}`
      : !isLimited && !state.viewingFinale
        ? `${format(state.verifiedDigits)} / 次目標 ${format(goalDigits)} 桁`
        : '');
    const compute = this.element<HTMLButtonElement>('compute');
    compute.disabled = !state.wasmReady || !!state.wasmError || (!showCost && !task.isComputing);
    compute.hidden = !isLimited || state.viewingFinale;
    put('compute', `手動で計算 ＋${format(state.manualClickOps)} Ops`);
    const comparison = game.polygonDigitsInMinute();
    put('comparison', comparison === null ? '' : `同じ処理速度で多角形法を1分間続けた場合、約 ${comparison} 桁（概算）`);
    put('wasm-error', state.wasmError ? `計算エラー ／ ${state.wasmError}` : '');
    this.element('retry').hidden = !state.wasmError;
    put('save-error', game.saveError);

    const hardware = game.nextHardware;
    const upgrade = game.nextUpgrade;
    const followingHardware = hardware ? HARDWARE[HARDWARE.indexOf(hardware) + 1] : undefined;
    const followingUpgrade = upgrade ? UPGRADES[UPGRADES.indexOf(upgrade) + 1] : undefined;
    const laptopGate = hardware?.isUnleashed && state.phase < 4;
    const endingGate = upgrade?.category === 'ending' && !state.isUnleashed;
    const hwReady = !!hardware && game.canBuy(hardware) && !laptopGate;
    const upReady = !!upgrade && game.canBuy(upgrade) && !endingGate;
    const hwBtn = this.element('hardware');
    const upBtn = this.element('upgrade');
    hwBtn.setAttribute('aria-disabled', String(!hwReady));
    upBtn.setAttribute('aria-disabled', String(!upReady));
    hwBtn.classList.toggle('ready', hwReady);
    upBtn.classList.toggle('ready', upReady);
    upBtn.classList.toggle('ending-ready', upReady && upgrade?.category === 'ending');
    const displayHw = hardware ?? game.hardware;
    const hwIconEl = this.element('hardware-icon');
    const hwIconHtml = renderHardwareIcon(displayHw.id, 'hw-icon');
    if (hwIconEl.innerHTML !== hwIconHtml) hwIconEl.innerHTML = hwIconHtml;
    put('hardware-name', displayHw.name);
    put('hardware-cost', hardware ? `${format(hardware.insightCost)} 知見` : '全コア解放済み');
    put('hardware-details', hardware ? [
      hardware.isFullCores ? `全 ${state.maxHostCores} コア並列` : hardware.workerCount && hardware.workerCount > 1 ? `${hardware.workerCount} コア並列` : hardware.isUnleashed ? 'UNLEASH' : `${format(hardware.opsPerSec)} Ops/s`,
      laptopGate ? 'フェーズ 4 で解放' : !game.debugSession && state.verifiedDigits < hardware.requiredDigits ? `${format(hardware.requiredDigits)} 桁で解放` : '',
      hardware.description,
    ].filter(Boolean).join(' ／ ') : game.hardware.description);
    const hwNextEl = this.element('hardware-next');
    const hwNextHtml = followingHardware
      ? `次回 ${renderHardwareIcon(followingHardware.id, 'hw-icon hw-icon-xs')} <span>${followingHardware.name} ／ ${format(followingHardware.requiredDigits)} 桁</span>`
      : '';
    if (hwNextEl.innerHTML !== hwNextHtml) hwNextEl.innerHTML = hwNextHtml;
    put('upgrade-name', upgrade?.name ?? '限界突破 解放済み');
    put('upgrade-cost', upgrade ? `${format(upgrade.insightCost)} 知見` : '全解放');
    put('upgrade-details', upgrade ? [
      !game.debugSession && state.verifiedDigits < upgrade.requiredDigits ? `${format(upgrade.requiredDigits)} 桁で解放` : '',
      endingGate ? 'UNLEASH が必要' : '', upgrade.description,
    ].filter(Boolean).join(' ／ ') : '下の「実 CPU 実験室」でアルゴリズムや乗算方式を自由に比較できます。');
    put('upgrade-next', followingUpgrade ? `次回　${followingUpgrade.name} ／ ${format(followingUpgrade.requiredDigits)} 桁` : '');

    // 実 CPU 実験室（自由切替＆ベンチマーク履歴：UNLEASH 解放後に表示）
    const benchLab = this.element('bench-lab');
    benchLab.hidden = !state.isUnleashed || state.viewingFinale;
    if (!benchLab.hidden) {
      const algos = game.unlockedSwitchableAlgorithms;
      const algoHtml = algos
        .map((a) => {
          const active = a === state.algorithm ? ' active' : '';
          return `<button type="button" class="switch-btn${active}" data-algo="${a}">${ALGORITHM_LABELS[a]}</button>`;
        })
        .join('');
      const algoEl = this.element('algo-switcher');
      if (algoEl.innerHTML !== algoHtml) algoEl.innerHTML = algoHtml;

      const muls = game.unlockedMulMethods;
      const mulButtons = muls
        .map((m) => {
          const active = m === state.mulMethod ? ' active' : '';
          return `<button type="button" class="switch-btn${active}" data-mul="${m}">${MUL_LABELS[m]}</button>`;
        });
      if (!state.gpuAvailable) {
        mulButtons.push('<button type="button" class="switch-btn" disabled title="このブラウザ／端末では WebGPU を利用できません">WebGPU（非対応）</button>');
      }
      const mulHtml = mulButtons.join('');
      const mulEl = this.element('mul-switcher');
      if (mulEl.innerHTML !== mulHtml) mulEl.innerHTML = mulHtml;

      put(
        'gpu-status',
        state.gpuAvailable
          ? `GPU 検出：${state.gpuLabel}（WebGPU Compute 利用可能 — ガウス＝ルジャンドル 2素数 NTT）`
          : `GPU 検出：${state.gpuLabel}`
      );

      const listHtml = state.benchmarks.length > 0
        ? state.benchmarks
            .map((b) => {
              const tag = b.workerIndex < 0 ? '<span class="gold">GPU</span>' : `<span class="cyan">C${b.workerIndex}</span>`;
              return `<li>${tag} ${ALGORITHM_LABELS[b.algorithm]}＋${MUL_LABELS[b.mulMethod]} <strong class="gold">${format(b.verifiedDigits)}桁</strong> — ${b.computeTimeMs.toFixed(1)} ms</li>`;
            })
            .join('')
        : '<li>計測待機中…</li>';
      const benchList = this.element('bench-list');
      if (benchList.innerHTML !== listHtml) benchList.innerHTML = listHtml;
    }

    this.element('debug-unleash').hidden = !(game.debugSession && state.phase >= 4 && !state.isUnleashed);
    put('debug-status', game.debugSession ? '試遊中。再読み込みで通常の進行に戻ります。' : 'フェーズ移動後の進行は保存されません。');

    if (now >= this.noticeUntil) {
      const notice = this.notices.shift() ?? '';
      put('notices', notice);
      this.noticeUntil = notice ? now + 5_500 : 0;
    }
  }

  private element<T extends HTMLElement = HTMLElement>(id: string): T {
    const cached = this.elements.get(id);
    if (cached) return cached as T;
    const element = this.root.querySelector<T>(`#${id}`)!;
    this.elements.set(id, element);
    return element;
  }

  private clearNotices(): void {
    this.notices.length = 0;
    this.noticeUntil = 0;
  }

  private onGameEvent(event: GameEvent): void {
    if (event.sound) this.sound.play(event.sound);
    if (event.notice) this.notices.push(event.notice);
  }
}
