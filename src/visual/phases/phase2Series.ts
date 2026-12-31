import {
  PALETTE,
  FONTS,
  clamp,
  easeInOutCubic,
  drawCornerStamp,
  type RenderContext,
} from '../theme';

/**
 * Phase 2：無限級数の時代（円が数直線へほどけ、上下に振動しながら π へ収束する波）
 * - 「＋で行き過ぎ → −で戻る」縦方向の加減矢印と、右端の「残り誤差ブラケット」で直感的に理解できる
 */
export function drawPhase2Series(rc: RenderContext): void {
  const { ctx, width, height, snapshot, motion } = rc;
  const unfold = easeInOutCubic(motion.unfoldProgress);

  // フェーズ移行直後の「円がほどけて数直線になる」イントロ演出
  if (unfold < 0.995) {
    drawCircleUnfoldTransition(rc, unfold);
  }

  const graphAlpha = clamp((unfold - 0.15) / 0.85, 0, 1);
  if (graphAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = graphAlpha;
    drawConvergenceWave(rc, 1.0);
    if (snapshot.algorithm === 'machin' && width >= 540) {
      drawMachinAngleMiniDiagram(ctx, width, height);
    }
    ctx.restore();
  }

  const compact = width < 520;
  const algoMeta: Record<string, { title: string; shortTitle: string; hint: string; shortHint: string }> = {
    leibniz: {
      title: 'LEIBNIZ SERIES : π/4 = 1 - 1/3 + 1/5 - 1/7 + …',
      shortTitle: 'LEIBNIZ : 1 - 1/3 + 1/5 - …',
      hint: '「足しすぎ（＋）→ 引きすぎ（−）」を繰り返しながら、真の π にじわじわ近づく',
      shortHint: '＋と−を行き来しながら π に迫る',
    },
    euler_series: {
      title: 'EULER TRANSFORM : ACCELERATED SERIES',
      shortTitle: 'EULER TRANSFORM',
      hint: '隣り合う項を平均化して振り幅を急激に抑え込み、収束を数段速める',
      shortHint: '隣り合う項の平均で揺れを急圧縮',
    },
    machin: {
      title: 'MACHIN FORMULA : π/4 = 4·atan(1/5) - atan(1/239)',
      shortTitle: 'MACHIN : 4·atan(1/5)-atan(1/239)',
      hint: '傾き 1/5 と 1/239 の急収束級数を組み合わせ、1項ごとに一気に桁を削る',
      shortHint: '2つの急収束級数で一気に桁を削る',
    },
  };
  const meta = algoMeta[snapshot.algorithm] || {
    title: 'INFINITE SERIES CONVERGENCE',
    shortTitle: 'INFINITE SERIES',
    hint: '無限の項を足し合わせて π に収束させる',
    shortHint: '無限の項を足して π に収束',
  };

  drawCornerStamp(ctx, compact ? meta.shortTitle : meta.title, compact ? 14 : 24, compact ? 14 : 20, 'left', PALETTE.gold);
  drawCornerStamp(ctx, compact ? meta.shortHint : meta.hint, compact ? 14 : 24, compact ? 30 : 37, 'left', PALETTE.chalkMuted);

  const errText =
    Number.isFinite(snapshot.errorExponent) && snapshot.errorExponent < 0
      ? `TERM #${snapshot.step}  |  ε ≈ 10^${snapshot.errorExponent.toFixed(1)}`
      : `TERM #${snapshot.step}`;
  drawCornerStamp(ctx, errText, width - (compact ? 14 : 24), height - (compact ? 22 : 26), 'right', PALETTE.chalkMuted);
}

/** マチンの公式用：4·atan(1/5) - atan(1/239) = 45° を示す小さな幾何学メモ */
function drawMachinAngleMiniDiagram(
  ctx: CanvasRenderingContext2D,
  _width: number,
  height: number
): void {
  const x = 24;
  const y = height - 74;
  ctx.save();
  ctx.fillStyle = 'rgba(13, 18, 23, 0.8)';
  ctx.strokeStyle = 'rgba(240, 238, 230, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, 212, 46, 4);
  ctx.fill();
  ctx.stroke();

  // 小さな直角三角形（底辺5・高さ1のイメージ）
  const tx = x + 12;
  const ty = y + 34;
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx + 44, ty);
  ctx.lineTo(tx + 44, ty - 14);
  ctx.closePath();
  ctx.stroke();

  ctx.font = `500 10px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.gold;
  ctx.textAlign = 'left';
  ctx.fillText('4×(1/5の角) - (1/239の角)', tx + 54, y + 18);
  ctx.fillStyle = PALETTE.chalkMuted;
  ctx.fillText('= ぴったり 45° (π/4)', tx + 54, y + 34);
  ctx.restore();
}

/** 円弧がパッと水平な基準線（y = π）へほどける遷移演出 */
function drawCircleUnfoldTransition(rc: RenderContext, t: number): void {
  const { ctx, width, height } = rc;
  const cx = width * 0.5;
  const cy = height * 0.54;
  const r = Math.min(width, height) * 0.3;
  const lineHalf = Math.min(width * 0.38, r * Math.PI * 0.6);

  ctx.save();
  ctx.globalAlpha = (1 - t) * 0.9;
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 2;
  ctx.beginPath();

  const segs = 64;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const angle = -Math.PI + u * Math.PI * 2;
    const circleX = cx + r * Math.sin(angle);
    const circleY = cy - r * Math.cos(angle);
    const lineX = cx - lineHalf + u * lineHalf * 2;
    const lineY = cy;
    const x = circleX + (lineX - circleX) * t;
    const y = circleY + (lineY - circleY) * t;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * 振動収束グラフを描画（Phase 3 の背面の収束ラインとしても再利用可能）。
 */
export function drawConvergenceWave(rc: RenderContext, emphasis = 1.0): void {
  const { ctx, width, height, snapshot, motion } = rc;
  const padL = Math.max(54, width * 0.09);
  const padR = Math.max(54, width * 0.09);
  const cy = height * 0.54;
  const ampMax = Math.min(height * 0.25, 118) * emphasis;
  const graphW = width - padL - padR;

  ctx.save();
  // 縦軸（推定値）と基準線 y = π
  ctx.strokeStyle = PALETTE.axisLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, cy - ampMax - 18);
  ctx.lineTo(padL, cy + ampMax + 18);
  ctx.stroke();

  if (emphasis > 0.6) {
    ctx.font = `500 10px ${FONTS.mono}`;
    ctx.fillStyle = PALETTE.cyan;
    ctx.textAlign = 'left';
    ctx.fillText('▲ πより大きい（＋項）', padL + 8, cy - ampMax - 8);
    ctx.fillStyle = PALETTE.coral;
    ctx.fillText('▼ πより小さい（−項）', padL + 8, cy + ampMax + 16);
  }

  ctx.strokeStyle = PALETTE.gold;
  ctx.globalAlpha = 0.78 * emphasis;
  ctx.lineWidth = 1.3;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(padL, cy);
  ctx.lineTo(width - padR, cy);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = `600 12px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.gold;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText('真値 π', width - padR, cy - 6);

  // サンプル点列
  const deltas = buildNormalizedDeltas(snapshot.visualSamples, snapshot.algorithm, snapshot.step);
  const count = deltas.length;

  // 上下包絡線
  if (emphasis > 0.6) {
    drawEnvelopeCurve(ctx, padL, graphW, cy, ampMax, count, -1, PALETTE.cyan);
    drawEnvelopeCurve(ctx, padL, graphW, cy, ampMax, count, 1, PALETTE.coral);
  }

  // 各項の「＋／−の飛び幅」を表す縦の補助バー（直感性アップ！）
  if (emphasis > 0.6) {
    for (let i = 1; i < count; i++) {
      const u = i / (count - 1);
      const x = padL + u * graphW;
      const prevY = cy - deltas[i - 1] * ampMax;
      const curY = cy - deltas[i] * ampMax;
      const isUp = curY < prevY;
      ctx.strokeStyle = isUp ? PALETTE.cyan : PALETTE.coral;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, prevY);
      ctx.lineTo(x, curY);
      ctx.stroke();
    }
  }

  // 振動収束のチョーク折れ線
  ctx.globalAlpha = emphasis;
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = emphasis > 0.6 ? 2 : 1.2;
  ctx.beginPath();
  let lastX = padL;
  let lastY = cy;

  for (let i = 0; i < count; i++) {
    const u = count > 1 ? i / (count - 1) : 1;
    const x = padL + u * graphW;
    const y = cy - deltas[i] * ampMax;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
    lastX = x;
    lastY = y;
  }
  ctx.stroke();

  // 頂点ドット（＋側シアン、−側コーラル）
  if (emphasis > 0.6) {
    for (let i = 0; i < count; i++) {
      const u = count > 1 ? i / (count - 1) : 1;
      const x = padL + u * graphW;
      const y = cy - deltas[i] * ampMax;
      ctx.fillStyle = deltas[i] >= 0 ? PALETTE.cyan : PALETTE.coral;
      ctx.beginPath();
      ctx.arc(x, y, i === count - 1 ? 3.8 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 右端に「現在の残り誤差幅」ブラケットを表示
    const errPx = Math.max(6, Math.abs(lastY - cy));
    const bx = width - padR + 10;
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(bx - 3, cy - errPx);
    ctx.lineTo(bx, cy - errPx);
    ctx.lineTo(bx, cy + errPx);
    ctx.lineTo(bx - 3, cy + errPx);
    ctx.stroke();
  }

  // 進捗スキャン線
  const prog = clamp(motion.smoothProgress, 0, 1);
  const nextX = padL + clamp(0.15 + prog * 0.85, 0, 1) * graphW;
  ctx.strokeStyle = PALETTE.goldSoft;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(nextX, cy - ampMax * 0.85);
  ctx.lineTo(nextX, cy + ampMax * 0.85);
  ctx.stroke();

  // 先端輝点
  ctx.save();
  ctx.shadowColor = PALETTE.goldGlow;
  ctx.shadowBlur = 10;
  ctx.fillStyle = PALETTE.gold;
  ctx.beginPath();
  ctx.arc(lastX, lastY, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

function drawEnvelopeCurve(
  ctx: CanvasRenderingContext2D,
  padL: number,
  graphW: number,
  cy: number,
  ampMax: number,
  count: number,
  sign: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const u = count > 1 ? i / (count - 1) : 1;
    const x = padL + u * graphW;
    const env = Math.pow(1 - u * 0.88, 1.55);
    const y = cy + sign * env * ampMax;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

function buildNormalizedDeltas(
  samples: number[],
  algorithm: string,
  step: number
): number[] {
  if (samples && samples.length >= 4) {
    const raw = samples.slice(-28).map((v) => v - Math.PI);
    const maxAbs = Math.max(1e-12, ...raw.map((d) => Math.abs(d)));
    return raw.map((d) => clamp(d / maxAbs, -1, 1));
  }

  const n = 22;
  const decay = algorithm === 'machin' ? 0.34 : algorithm === 'euler_series' ? 0.24 : 0.14;
  const phaseShift = (step % 6) * 0.15;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const sign = i % 2 === 0 ? 1 : -1;
    const amp = Math.exp(-decay * (i + phaseShift));
    out.push(sign * amp);
  }
  return out;
}
