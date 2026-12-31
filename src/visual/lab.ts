import { BlackboardRenderer } from './BlackboardRenderer';
import type { VisualSnapshot } from '../types';

/**
 * ULTIMEDES Visual Lab — Track B 演出の単体プレビュー＆QAハーネス
 * `npm run dev` 起動後、/visual-lab.html で全5フェーズと全エフェクトを即確認できる。
 */

const PI_REF =
  '3.1415926535897932384626433832795028841971693993751058209749445923078164062862089986280348253421170679';

const canvas = document.getElementById('labCanvas') as HTMLCanvasElement;
const labMeta = document.getElementById('labMeta') as HTMLSpanElement;
const rangeStep = document.getElementById('rangeStep') as HTMLInputElement;
const rangeProg = document.getElementById('rangeProg') as HTMLInputElement;
const rangeEnd = document.getElementById('rangeEnd') as HTMLInputElement;
const valStep = document.getElementById('valStep') as HTMLElement;
const valProg = document.getElementById('valProg') as HTMLElement;
const valEnd = document.getElementById('valEnd') as HTMLElement;
const toggleAutoBtn = document.getElementById('toggleAuto') as HTMLButtonElement;

const renderer = new BlackboardRenderer();
renderer.mount(canvas);

function syncSize() {
  const rect = canvas.getBoundingClientRect();
  renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
}
syncSize();
window.addEventListener('resize', syncSize);
renderer.start();

let autoAdvance = true;
let playingEnding = false;

const state: VisualSnapshot = {
  phase: 1,
  algorithm: 'archimedes',
  mulMethod: 'schoolbook',
  step: 0,
  polygonSides: '6',
  verifiedDigits: 1,
  verifiedPrefix: '3.1',
  lowerBound: '3.00000000',
  upperBound: '3.46410162',
  errorExponent: -0.3,
  taskProgressRatio: 0.35,
  effectiveOpsPerSec: 12,
  isUnleashed: false,
  visualSamples: [],
  endingTriggered: false,
  endingProgress: 0,
  lastDigitLockAt: 0,
  lastPhaseShiftAt: 0,
  lastClickAt: 0,
  lastUnleashAt: 0,
};

function pushState() {
  valStep.textContent = String(state.step);
  valProg.textContent = `${Math.round(state.taskProgressRatio * 100)}%`;
  valEnd.textContent = `${Math.round(state.endingProgress * 100)}%`;
  labMeta.textContent = `Phase ${state.phase} | ${state.algorithm} | ${state.mulMethod} | ${state.verifiedDigits} digits${state.isUnleashed ? ' | UNLEASHED' : ''}`;
  renderer.updateSnapshot({ ...state });
}

function makeSeriesSamples(decay: number): number[] {
  const arr: number[] = [];
  for (let i = 0; i < 24; i++) {
    arr.push(Math.PI + (i % 2 === 0 ? 1 : -1) * Math.exp(-decay * i) * 0.4);
  }
  return arr;
}

function applyPreset(name: string) {
  const now = performance.now();
  playingEnding = false;
  state.endingTriggered = false;
  state.endingProgress = 0;
  rangeEnd.value = '0';

  switch (name) {
    case 'p1_early':
      state.phase = 1;
      state.algorithm = 'archimedes';
      state.mulMethod = 'schoolbook';
      state.step = 0;
      state.polygonSides = '6';
      state.verifiedDigits = 1;
      state.verifiedPrefix = '3.1';
      state.errorExponent = -0.4;
      state.effectiveOpsPerSec = 4;
      state.isUnleashed = false;
      break;
    case 'p1_zoom':
      state.phase = 1;
      state.algorithm = 'archimedes';
      state.mulMethod = 'schoolbook';
      state.step = 15;
      state.polygonSides = '196,608';
      state.verifiedDigits = 10;
      state.verifiedPrefix = PI_REF.slice(0, 12);
      state.errorExponent = -10.6;
      state.effectiveOpsPerSec = 420;
      state.isUnleashed = false;
      break;
    case 'p2_leibniz':
      state.phase = 2;
      state.algorithm = 'leibniz';
      state.mulMethod = 'schoolbook';
      state.step = 42;
      state.verifiedDigits = 36;
      state.verifiedPrefix = PI_REF.slice(0, 38);
      state.errorExponent = -36;
      state.effectiveOpsPerSec = 8500;
      state.visualSamples = makeSeriesSamples(0.14);
      state.lastPhaseShiftAt = now;
      state.isUnleashed = false;
      break;
    case 'p2_machin':
      state.phase = 2;
      state.algorithm = 'machin';
      state.mulMethod = 'schoolbook';
      state.step = 120;
      state.verifiedDigits = 180;
      state.verifiedPrefix = PI_REF;
      state.errorExponent = -180;
      state.effectiveOpsPerSec = 150000;
      state.visualSamples = makeSeriesSamples(0.32);
      state.isUnleashed = false;
      break;
    case 'p3_karatsuba':
      state.phase = 3;
      state.algorithm = 'machin';
      state.mulMethod = 'karatsuba';
      state.step = 400;
      state.verifiedDigits = 2500;
      state.verifiedPrefix = PI_REF;
      state.errorExponent = -2500;
      state.effectiveOpsPerSec = 1_200_000;
      state.visualSamples = makeSeriesSamples(0.28);
      state.lastPhaseShiftAt = now;
      state.isUnleashed = false;
      break;
    case 'p3_fft':
      state.phase = 3;
      state.algorithm = 'machin';
      state.mulMethod = 'fft';
      state.step = 1200;
      state.verifiedDigits = 120000;
      state.verifiedPrefix = PI_REF;
      state.errorExponent = -120000;
      state.effectiveOpsPerSec = 25_000_000;
      state.visualSamples = makeSeriesSamples(0.34);
      state.isUnleashed = false;
      break;
    case 'p4_chud':
      state.phase = 4;
      state.algorithm = 'chudnovsky';
      state.mulMethod = 'fft';
      state.step = 18;
      state.verifiedDigits = 1_000_000;
      state.verifiedPrefix = PI_REF;
      state.errorExponent = -1_000_000;
      state.effectiveOpsPerSec = 1e10;
      state.lastPhaseShiftAt = now;
      state.isUnleashed = false;
      break;
    case 'p4_gl':
      state.phase = 4;
      state.algorithm = 'gauss_legendre';
      state.mulMethod = 'fft';
      state.step = 24;
      state.verifiedDigits = 16_777_216;
      state.verifiedPrefix = PI_REF;
      state.errorExponent = -16_777_216;
      state.effectiveOpsPerSec = 2.4e12;
      state.isUnleashed = true;
      state.lastUnleashAt = now;
      break;
    case 'p5_ending':
      state.phase = 5;
      state.endingTriggered = true;
      state.endingProgress = 0;
      playingEnding = true;
      break;
  }

  rangeStep.value = String(Math.min(30, state.step));
  pushState();
}

document.querySelectorAll<HTMLButtonElement>('#presetBtns button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#presetBtns button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    applyPreset(btn.dataset.preset || 'p1_early');
  });
});

document.getElementById('trigClick')?.addEventListener('click', () => {
  state.lastClickAt = performance.now();
  state.taskProgressRatio = Math.min(1, state.taskProgressRatio + 0.14);
  pushState();
});

document.getElementById('trigDigit')?.addEventListener('click', () => {
  state.verifiedDigits += 1;
  state.verifiedPrefix = PI_REF.slice(0, Math.min(PI_REF.length, state.verifiedDigits + 2));
  state.lastDigitLockAt = performance.now();
  pushState();
});

document.getElementById('trigShift')?.addEventListener('click', () => {
  state.lastPhaseShiftAt = performance.now();
  pushState();
});

document.getElementById('trigUnleash')?.addEventListener('click', () => {
  state.isUnleashed = !state.isUnleashed;
  if (state.isUnleashed) state.lastUnleashAt = performance.now();
  pushState();
});

document.getElementById('replayEnding')?.addEventListener('click', () => {
  applyPreset('p5_ending');
});

toggleAutoBtn.addEventListener('click', () => {
  autoAdvance = !autoAdvance;
  toggleAutoBtn.textContent = `進捗自動進行: ${autoAdvance ? 'ON' : 'OFF'}`;
  toggleAutoBtn.classList.toggle('active', autoAdvance);
});

rangeStep.addEventListener('input', () => {
  const step = Number(rangeStep.value);
  state.step = step;
  state.polygonSides = (6 * Math.pow(2, step)).toLocaleString('en-US');
  pushState();
});

rangeProg.addEventListener('input', () => {
  state.taskProgressRatio = Number(rangeProg.value) / 100;
  pushState();
});

rangeEnd.addEventListener('input', () => {
  playingEnding = false;
  state.endingTriggered = true;
  state.phase = 5;
  state.endingProgress = Number(rangeEnd.value) / 100;
  pushState();
});

// 連続デモ再生ループ
let lastTick = performance.now();
function tick(now: number) {
  const dt = Math.min(0.05, (now - lastTick) / 1000);
  lastTick = now;

  if (playingEnding) {
    state.endingProgress = Math.min(1, state.endingProgress + dt / 7.5);
    rangeEnd.value = String(Math.round(state.endingProgress * 100));
    if (state.endingProgress >= 1) playingEnding = false;
    pushState();
  } else if (autoAdvance && !state.endingTriggered) {
    state.taskProgressRatio += dt * (state.isUnleashed ? 0.55 : 0.24);
    if (state.taskProgressRatio >= 1) {
      state.taskProgressRatio = 0;
      if (state.phase === 1 && state.step < 24) {
        state.step += 1;
        state.polygonSides = (6 * Math.pow(2, state.step)).toLocaleString('en-US');
        rangeStep.value = String(state.step);
      }
      state.verifiedDigits += 1;
      state.verifiedPrefix = PI_REF.slice(0, Math.min(PI_REF.length, state.verifiedDigits + 2));
      state.lastDigitLockAt = now;
    }
    rangeProg.value = String(Math.round(state.taskProgressRatio * 100));
    pushState();
  }

  requestAnimationFrame(tick);
}

pushState();
requestAnimationFrame(tick);
