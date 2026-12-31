import {
  PALETTE,
  FONTS,
  clamp,
  drawCornerStamp,
  type RenderContext,
} from '../theme';

/**
 * Phase 3：高速乗算の時代（カラツバ分割統治 ＆ FFT/NTT 周波数パイプライン）
 * 「なぜ速くなるのか」が一目で分かる直感的なフロー図と美しい幾何学表現を両立させる。
 */
export function drawPhase3FFT(rc: RenderContext): void {
  const { ctx, width, height, snapshot } = rc;
  const isFFT = snapshot.mulMethod === 'fft';

  if (isFFT) {
    drawFFTPipelineAndRings(rc);
  } else {
    drawKaratsubaSplitDiagram(rc);
  }

  const compact = width < 520;
  const title = isFFT
    ? compact
      ? 'NTT / FFT : O(D log D)'
      : 'NTT / FFT MULTIPLICATION : O(D log D)'
    : compact
      ? 'KARATSUBA : O(D^1.585)'
      : 'KARATSUBA MULTIPLICATION : O(D^1.585)';
  const hint = isFFT
    ? compact
      ? '① 桁列 → ② 波の掛け算 → ③ 積 A×B'
      : '長い桁を「波」へ変換して点ごとに掛け合わせ、O(D²) の壁を突破する'
    : compact
      ? '桁を半分に割り、4回の掛け算を「3回」に削減'
      : '長い桁を前半・後半に割り、通常4回かかる掛け算を「3回」に減らす';

  drawCornerStamp(ctx, title, compact ? 14 : 24, compact ? 14 : 20, 'left', PALETTE.cyan);
  drawCornerStamp(ctx, hint, compact ? 14 : 24, compact ? 30 : 37, 'left', PALETTE.chalkMuted);

  const rightStamp = compact
    ? `${snapshot.verifiedDigits.toLocaleString('en-US')} DIGITS | ${snapshot.mulMethod.toUpperCase()}`
    : `VERIFIED: ${snapshot.verifiedDigits.toLocaleString('en-US')} DIGITS  |  MUL: ${snapshot.mulMethod.toUpperCase()}`;
  drawCornerStamp(ctx, rightStamp, width - (compact ? 14 : 24), height - (compact ? 22 : 26), 'right', PALETTE.chalkMuted);
}

/**
 * FFT / NTT 乗算：
 * 左「① 桁の列（A, B）」→ 中央「② 周波数環で点ごとの積」→ 右「③ 逆変換で積 A×B 完成」
 */
function drawFFTPipelineAndRings(rc: RenderContext): void {
  const { ctx, width, height, motion } = rc;
  const compact = width < 520;
  const cx = width * 0.5;
  const cy = height * (compact ? 0.52 : 0.50);
  const ringR = Math.min(width * (compact ? 0.28 : 0.21), height * (compact ? 0.25 : 0.27));
  const angle = motion.fftAngle;
  const prog = clamp(motion.smoothProgress, 0, 1);

  ctx.save();

  // --- 左側：① 入力の多倍長桁バー（時間領域） ---
  const showSidePanels = width >= 540;
  if (showSidePanels) {
    const leftBoxX = Math.max(24, cx - ringR - 150);
    const boxW = Math.min(118, cx - ringR - leftBoxX - 18);
    if (boxW >= 72) {
      drawDigitSignalBox(ctx, leftBoxX, cy - 52, boxW, 104, '① 桁の列 A, B', PALETTE.coral, motion.time, false);
      // 左 → 中央の変換矢印
      drawFlowArrow(ctx, leftBoxX + boxW + 4, cy, cx - ringR - 10, cy, 'NTT', PALETTE.cyan, prog);
    }

    // --- 右側：③ 逆変換＋繰り上がりで積が完成 ---
    const rightBoxX = cx + ringR + 28;
    const rightW = Math.min(118, width - 24 - rightBoxX);
    if (rightW >= 72) {
      drawFlowArrow(ctx, cx + ringR + 10, cy, rightBoxX - 4, cy, 'INTT', PALETTE.gold, prog);
      drawDigitSignalBox(ctx, rightBoxX, cy - 52, rightW, 104, '③ 積 A × B', PALETTE.sage, motion.time + 1.5, true);
    }
  }

  // --- 中央：② 複素／剰余環の FFT 光の環（バタフライ結線） ---
  const ringSpecs = [
    { r: ringR * 1.0, nodes: 16, speed: 0.28, color: PALETTE.cyan, alpha: 0.5 },
    { r: ringR * 0.7, nodes: 12, speed: -0.48, color: PALETTE.gold, alpha: 0.58 },
    { r: ringR * 0.4, nodes: 8, speed: 0.85, color: PALETTE.sage, alpha: 0.52 },
  ];

  for (const spec of ringSpecs) {
    ctx.strokeStyle = spec.color;
    ctx.globalAlpha = spec.alpha * 0.75;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(cx, cy, spec.r, 0, Math.PI * 2);
    ctx.stroke();

    const pts: Array<{ x: number; y: number }> = [];
    for (let k = 0; k < spec.nodes; k++) {
      const a = (Math.PI * 2 * k) / spec.nodes + angle * spec.speed;
      pts.push({ x: cx + spec.r * Math.cos(a), y: cy + spec.r * Math.sin(a) });
    }

    ctx.strokeStyle = spec.color;
    ctx.globalAlpha = spec.alpha * (0.38 + prog * 0.4);
    ctx.lineWidth = 0.95;
    const stride = Math.max(2, Math.floor(spec.nodes / 2) - 1);
    ctx.beginPath();
    for (let k = 0; k < spec.nodes; k++) {
      const p1 = pts[k];
      const p2 = pts[(k + stride) % spec.nodes];
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
    }
    ctx.stroke();

    ctx.fillStyle = spec.color;
    ctx.globalAlpha = Math.min(1, spec.alpha * 1.45);
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 進捗パルス波紋
  const rippleR = ringR * (0.15 + prog * 0.95);
  ctx.strokeStyle = PALETTE.cyan;
  ctx.globalAlpha = (1 - prog) * 0.58;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.arc(cx, cy, rippleR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 中央ラベル
  ctx.globalAlpha = 0.92;
  ctx.font = `600 11px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.gold;
  ctx.textAlign = 'center';
  ctx.fillText('② 波の掛け算', cx, cy + 4);

  if (!compact) {
    ctx.globalAlpha = 0.72;
    ctx.font = `500 10.5px ${FONTS.mono}`;
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillText('点ごとの積 O(D) ＋ 変換 O(D log D)', cx, Math.min(cy + ringR + 18, height - 42));
  }

  ctx.restore();
}

function drawDigitSignalBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  color: string,
  time: number,
  isResult: boolean
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(13, 18, 23, 0.78)';
  ctx.strokeStyle = 'rgba(240, 238, 230, 0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fill();
  ctx.stroke();

  ctx.font = `500 10.5px ${FONTS.mono}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w * 0.5, y + 18);

  // 桁の塊（10^8 基数リム列）を表す小さなバーグラフ
  const bars = 9;
  const barGap = 3;
  const innerW = w - 20;
  const barW = (innerW - barGap * (bars - 1)) / bars;
  const baseLine = y + h - 16;

  for (let i = 0; i < bars; i++) {
    const wave = isResult
      ? 0.35 + 0.55 * Math.abs(Math.sin(i * 0.7 + time * 2.2))
      : 0.25 + 0.65 * Math.abs(Math.cos(i * 0.9 - time * 1.8));
    const bh = wave * (h - 46);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.35 + wave * 0.5;
    ctx.fillRect(x + 10 + i * (barW + barGap), baseLine - bh, barW, bh);
  }
  ctx.restore();
}

function drawFlowArrow(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  caption: string,
  color: string,
  prog: number
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  // 矢じり
  ctx.lineTo(x1 - 6, y1 - 4);
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - 6, y1 + 4);
  ctx.stroke();

  // 線上を走る光粒
  const px = x0 + (x1 - x0) * prog;
  ctx.fillStyle = PALETTE.gold;
  ctx.beginPath();
  ctx.arc(px, y0, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `500 10px ${FONTS.mono}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(caption, (x0 + x1) * 0.5, y0 - 10);
  ctx.restore();
}

/**
 * カラツバ法：
 * 上段に「2つの長い桁 [上位 | 下位] の分割ブロック」、中段に「3回の乗算（z2, z1, z0）」、
 * 下段に再帰合成ツリーを描くことで「4回→3回」の工夫が一目で分かる。
 */
function drawKaratsubaSplitDiagram(rc: RenderContext): void {
  const { ctx, width, height, motion } = rc;
  const cx = width * 0.5;
  const prog = clamp(motion.smoothProgress, 0, 1);

  ctx.save();

  // 1. 上段：長い桁 A, B を半分に分割するブロック表現
  const barW = Math.min(240, width * 0.42);
  const halfW = barW * 0.5 - 3;
  const topY = height * 0.21;

  const drawSplitBar = (y: number, leftTxt: string, rightTxt: string, color: string) => {
    ctx.strokeStyle = color;
    ctx.fillStyle = 'rgba(13, 18, 23, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(cx - barW * 0.5, y, halfW, 22, 3);
    ctx.roundRect(cx + 3, y, halfW, 22, 3);
    ctx.fill();
    ctx.stroke();

    ctx.font = `500 11px ${FONTS.mono}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(leftTxt, cx - barW * 0.25 - 1.5, y + 11);
    ctx.fillText(rightTxt, cx + barW * 0.25 + 1.5, y + 11);
  };

  drawSplitBar(topY, 'A 上位', 'A 下位', PALETTE.cyan);
  drawSplitBar(topY + 28, 'B 上位', 'B 下位', PALETTE.coral);

  // 2. 中段：通常4回 → 3回に削減された乗算ノード（z2, z1, z0）
  const compact = width < 500;
  const midY = height * 0.56;
  const spread = compact ? Math.min(118, width * 0.31) : Math.min(185, width * 0.28);
  const nodes = [
    { x: cx - spread, title: compact ? '① 上位積' : '① 上位どうし', formula: 'A_H × B_H', color: PALETTE.cyan },
    { x: cx, title: compact ? '② 和の積' : '② 和の積（1回で交差項）', formula: compact ? '(A_H+A_L)(B_H+B_L)' : '(A_H+A_L)(B_H+B_L)', color: PALETTE.gold },
    { x: cx + spread, title: compact ? '③ 下位積' : '③ 下位どうし', formula: 'A_L × B_L', color: PALETTE.sage },
  ];

  // 接続線＋走る光粒
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const startY = topY + 52;
    ctx.strokeStyle = n.color;
    ctx.globalAlpha = 0.45 + prog * 0.35;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx, startY);
    ctx.quadraticCurveTo(cx, (startY + midY) * 0.5, n.x, midY - 22);
    ctx.stroke();

    // 流れるパルスドット
    const t = (motion.time * 0.7 + i * 0.33) % 1;
    const px = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * cx + t * t * n.x;
    const py =
      (1 - t) * (1 - t) * startY +
      2 * (1 - t) * t * ((startY + midY) * 0.5) +
      t * t * (midY - 22);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = n.color;
    ctx.beginPath();
    ctx.arc(px, py, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // ノードカード
    const cardW = compact ? Math.max(88, spread - 6) : Math.min(148, spread - 10);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(13, 18, 23, 0.85)';
    ctx.strokeStyle = n.color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(n.x - cardW * 0.5, midY - 20, cardW, 40, 4);
    ctx.fill();
    ctx.stroke();

    ctx.font = `600 ${compact ? 9.5 : 10.5}px ${FONTS.mono}`;
    ctx.fillStyle = n.color;
    ctx.textAlign = 'center';
    ctx.fillText(n.title, n.x, midY - 6);
    ctx.font = `400 ${compact ? 8.5 : 10}px ${FONTS.mono}`;
    ctx.fillStyle = PALETTE.chalkSoft;
    ctx.fillText(n.formula, n.x, midY + 10);
  }

  // 3. 下段：再帰的に3分割され続けるミニツリー＋数式まとめ
  const leafY = height * 0.78;
  ctx.strokeStyle = PALETTE.axisLine;
  ctx.lineWidth = 1;
  for (const n of nodes) {
    for (const dx of [-26, 0, 26]) {
      ctx.beginPath();
      ctx.moveTo(n.x, midY + 22);
      ctx.lineTo(n.x + dx, leafY - 8);
      ctx.stroke();

      ctx.fillStyle = n.color;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.arc(n.x + dx, leafY - 8, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.globalAlpha = 0.82;
  ctx.font = `500 11px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.gold;
  ctx.textAlign = 'center';
  ctx.fillText('筆算 4回 → カラツバ 3回を再帰適用  ⇒  O(D²) → O(D^1.585)', cx, leafY + 18);

  ctx.restore();
}
