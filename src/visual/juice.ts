import { PALETTE, FONTS, clamp, easeOutCubic, hash01, type RenderContext } from './theme';

/**
 * ULTIMEDES — Game Feel / Juice レイヤー
 * 「動くだけの図形」を「手触りと余韻がある数学作品」に引き上げる微細演出群：
 * 1. 空気感を作る微細なチョークダスト粒子
 * 2. 桁が1桁確定した瞬間に、その数字が中央から黄金の光跡を残して上空へ昇る演出
 * 3. UNLEASH（リミッター解除）時に黒板底辺で脈打つリアルタイムCPUオシロスコープ波形
 */

export interface FloatingLockedDigit {
  digit: string;
  bornAt: number;
  seed: number;
}

/** 画面が「生きている」静謐な空気感を生む、極薄いチョークダスト粒子 */
export function drawAmbientChalkDust(rc: RenderContext, intensity = 1): void {
  if (intensity <= 0.01) return;
  const { ctx, width, height, motion, snapshot } = rc;
  const count = 34;
  const speedScale = snapshot.isUnleashed ? 2.2 : 1.0;

  ctx.save();
  for (let i = 0; i < count; i++) {
    const baseX = hash01(i * 17.3) * width;
    const baseY = hash01(i * 29.1) * height;
    const driftX = Math.sin(motion.time * (0.22 + hash01(i * 3.7) * 0.3) + i) * 18;
    const driftY = ((motion.time * (6 + hash01(i * 7.1) * 10) * speedScale) % height);

    const x = (baseX + driftX + width) % width;
    const y = (baseY - driftY + height) % height;
    const radius = 0.7 + hash01(i * 41.9) * 1.25;
    const twinkle = 0.45 + 0.55 * Math.sin(motion.time * (1.2 + hash01(i * 5.3) * 2) + i * 2.1);

    ctx.fillStyle = i % 6 === 0 ? PALETTE.gold : PALETTE.chalk;
    ctx.globalAlpha = intensity * (0.045 + twinkle * 0.085);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 新たに確定した桁が、中央付近で一瞬黄金に輝きながら
 * 上部の確定桁バー方向へすっと昇っていく「桁ロック快感演出」。
 */
export function drawFloatingLockedDigits(
  rc: RenderContext,
  items: FloatingLockedDigit[]
): void {
  if (items.length === 0) return;
  const { ctx, width, height, now } = rc;
  const cx = width * 0.5;
  const cy = height * 0.48;
  const duration = 1.25;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const item of items) {
    const age = (now - item.bornAt) / 1000;
    if (age < 0 || age > duration) continue;

    const t = easeOutCubic(age / duration);
    const offsetX = (hash01(item.seed * 9.1) - 0.5) * Math.min(110, width * 0.18);
    const startY = cy + (hash01(item.seed * 4.3) - 0.5) * 28;
    const targetY = 34;
    const x = cx + offsetX * (1 - t * 0.65);
    const y = startY + (targetY - startY) * t;

    const alpha = age < 0.15 ? age / 0.15 : 1 - clamp((age - 0.25) / (duration - 0.25), 0, 1);
    const scale = 1.15 - t * 0.35;

    // 淡い垂直光跡
    ctx.strokeStyle = PALETTE.gold;
    ctx.globalAlpha = alpha * 0.26;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 10);
    ctx.lineTo(x, Math.min(startY, y + 48));
    ctx.stroke();

    // 確定桁の本体
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.shadowColor = PALETTE.goldGlow;
    ctx.shadowBlur = 14;
    ctx.fillStyle = PALETTE.gold;
    ctx.globalAlpha = alpha * 0.95;
    ctx.font = `700 28px ${FONTS.mono}`;
    ctx.fillText(item.digit, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * UNLEASH（2026年 現代ラップトップでリミッター解除）時、
 * 黒板下端に実CPUの鼓動を感じさせる繊細なゴールドのオシロスコープ波形を描画する。
 */
export function drawUnleashOscilloscope(rc: RenderContext): void {
  const { ctx, width, height, motion, snapshot } = rc;
  if (!snapshot.isUnleashed || snapshot.endingTriggered) return;

  const baseY = height - 38;
  const padX = 28;
  const spanW = width - padX * 2;
  const samples = 96;

  ctx.save();
  ctx.shadowColor = PALETTE.goldGlow;
  ctx.shadowBlur = 6;
  ctx.strokeStyle = PALETTE.gold;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1.4;
  ctx.beginPath();

  const freqBoost = clamp(Math.log10(Math.max(10, snapshot.effectiveOpsPerSec)) * 0.22, 0.8, 3.2);
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const x = padX + u * spanW;
    // 両端は静かに0へ減衰させる窓関数
    const env = Math.sin(u * Math.PI);
    const wave =
      Math.sin(u * 28 + motion.time * 9.5 * freqBoost) * 0.55 +
      Math.sin(u * 61 - motion.time * 16.0) * 0.3 +
      Math.sin(u * 113 + motion.time * 24.0) * 0.15;
    const y = baseY - wave * env * 9.5;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * 計算実行中（Go Wasm / WebGPU 稼働中）に「今まさに計算が進んでいる」ことを
 * 直感的に伝えるライブアニメーション層：
 * 1. 黒板を滑らかに走査するドラフティング・スキャンビーム
 * 2. 稼働コア数（GPU時は多数の並列スレッド）を表す周回スパーク粒子
 * 3. 左下の回転コンパス・スピナー ＋ リアルタイム経過秒数表示
 */
export function drawComputingActivity(rc: RenderContext): void {
  const { ctx, width, height, motion, snapshot } = rc;
  const active =
    !snapshot.endingTriggered &&
    (snapshot.isComputing || (snapshot.taskProgressRatio > 0 && snapshot.taskProgressRatio < 1));
  if (!active) return;

  const isGpu = snapshot.mulMethod === 'gpu_ntt';
  const isRealCompute = Boolean(snapshot.isComputing);
  const accent = isGpu ? PALETTE.cyan : PALETTE.gold;

  ctx.save();

  // 1. ドラフティング・スキャンビーム（実計算中は黒板全体を穏やかに走査）
  if (isRealCompute) {
    const scanPeriod = isGpu ? 1.8 : 2.6;
    const scanT = (motion.time % scanPeriod) / scanPeriod;
    const scanX = scanT * width;
    const beamW = Math.min(110, width * 0.18);
    const grad = ctx.createLinearGradient(scanX - beamW, 0, scanX + 4, 0);
    grad.addColorStop(0, 'rgba(126, 200, 227, 0)');
    grad.addColorStop(
      0.85,
      isGpu ? 'rgba(126, 200, 227, 0.085)' : 'rgba(229, 192, 123, 0.065)'
    );
    grad.addColorStop(1, isGpu ? 'rgba(126, 200, 227, 0.28)' : 'rgba(229, 192, 123, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(Math.max(0, scanX - beamW), 0, beamW + 4, height);

    // 2. 稼働コア／GPUスレッドの周回スパーク粒子
    const cx = width * 0.5;
    const cy = height * 0.52;
    const orbitRx = Math.min(width * 0.42, height * 0.43);
    const orbitRy = Math.min(height * 0.39, orbitRx * 0.92);
    const sparkCount = isGpu ? 18 : clamp(snapshot.busyCoreCount ?? 1, 1, 12);

    for (let i = 0; i < sparkCount; i++) {
      const baseAngle = (Math.PI * 2 * i) / sparkCount;
      const speed = isGpu ? 2.4 : 1.35 + (i % 3) * 0.22;
      const a = baseAngle + motion.time * speed;
      const sx = cx + orbitRx * Math.cos(a);
      const sy = cy + orbitRy * Math.sin(a);

      // 短い軌跡アーク
      ctx.strokeStyle = i % 2 === 0 ? accent : PALETTE.cyan;
      ctx.globalAlpha = 0.26;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + orbitRx * Math.cos(a - 0.14), cy + orbitRy * Math.sin(a - 0.14));
      ctx.lineTo(sx, sy);
      ctx.stroke();

      // 輝点
      ctx.fillStyle = i % 2 === 0 ? accent : PALETTE.chalk;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(sx, sy, isGpu ? 2.0 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3. 左下のライブ・スピナー＋経過秒数バッジ（実計算中のみ表示し「フリーズしていない安心感」を担保）
  if (isRealCompute) {
    const compact = width < 520;
    const x = compact ? 22 : 30;
    const y = height - (compact ? 18 : 22);
    const r = 6.5;

    // 回転コンパスリング
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = 'rgba(240, 238, 230, 0.18)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();

    const spinStart = motion.time * (isGpu ? 5.5 : 3.8);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(x, y, r, spinStart, spinStart + Math.PI * 1.15);
    ctx.stroke();

    const sec = snapshot.computingElapsedSec ?? 0;
    const est = snapshot.estimatedStepSec ?? 0;
    const estLabel =
      est >= 1.5
        ? est >= 60
          ? ` / ~${(est / 60).toFixed(1)}m`
          : ` / ~${Math.max(1, Math.round(est))}s`
        : '';
    const cores = snapshot.busyCoreCount ?? 1;
    const text = isGpu
      ? `GPU COMPUTING ${sec.toFixed(1)}s${estLabel}`
      : cores > 1
        ? `COMPUTING (${cores} CORES) ${sec.toFixed(1)}s${estLabel}`
        : `COMPUTING ${sec.toFixed(1)}s${estLabel}`;

    ctx.font = `500 ${compact ? 10 : 11}px ${FONTS.mono}`;
    ctx.fillStyle = accent;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 13, y + 0.5);
  }

  ctx.restore();
}
