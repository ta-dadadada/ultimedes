import {
  PALETTE,
  FONTS,
  clamp,
  hash01,
  drawCornerStamp,
  type RenderContext,
} from '../theme';

// フォールバック表示用の円周率先頭桁
const FALLBACK_PI_DIGITS =
  '314159265358979323846264338327950288419716939937510582097494459230781640628620899862803482534211706798214808651328230664709384460955058223172535940812848111745028410270193852110555964462294895493038196442881097566593344612847564823378678316527120190914564856692346034861045432664821339360726024914127372458700660631558817488152092096282925409171536436789259036001133053054882046652138414695194151160943305727036575959195309218611738193261179310511854807446237996274956735188575272489122793818301194912';

/**
 * Phase 4：指数爆発の時代（チュドノフスキー / ガウス＝ルジャンドル法 ＆ UNLEASH演出）
 * - 背景：確定済み π 桁が静謐なチョークの滝のように流れ落ちる
 * - 中央：各アルゴリズムの「桁が一気に増える仕組み」をラベル・倍々ゲージ付きで直感的に描写
 */
export function drawPhase4Quadratic(rc: RenderContext): void {
  const { ctx, width, height, snapshot } = rc;
  const isGL = snapshot.algorithm === 'gauss_legendre';

  // 1. 確定桁の滝（背景レイヤー）
  drawDigitCascade(rc);

  // 2. 中央の幾何学収束アート
  if (isGL) {
    drawGaussLegendreAGM(rc);
  } else {
    drawChudnovskyPulse(rc);
  }

  // 3. 製図スタンプ（狭い幅でも左右が重ならない簡潔レイアウト＋日本語1行解説）
  const compact = width < 520;
  const title = isGL
    ? compact
      ? 'GAUSS–LEGENDRE [×2/STEP]'
      : 'GAUSS–LEGENDRE (AGM)  [DIGITS ×2 / STEP]'
    : compact
      ? 'CHUDNOVSKY [+14/TERM]'
      : 'CHUDNOVSKY  [+14.18 DIGITS / TERM]';
  const hint = isGL
    ? compact
      ? 'a_n と b_n が一致するたび桁が2倍に'
      : '算術平均 a_n と幾何平均 b_n が一致するたび、確定桁数が「2倍」に跳ね上がる'
    : compact
      ? '1項足すだけで一気に約14桁が確定'
      : '超幾何級数の1項を足すだけで、一気に約14桁の新しい精度が確定する';

  drawCornerStamp(ctx, title, compact ? 14 : 24, compact ? 14 : 20, 'left', PALETTE.gold);
  drawCornerStamp(ctx, hint, compact ? 14 : 24, compact ? 30 : 37, 'left', PALETTE.chalkMuted);

  if (snapshot.isUnleashed) {
    const isGpu = snapshot.mulMethod === 'gpu_ntt';
    const badgeFull = isGpu ? '⚡ WEBGPU COMPUTE SHADER' : '⚡ UNLEASHED // NATIVE CPU';
    const badgeCompact = isGpu ? '⚡ WEBGPU' : '⚡ UNLEASHED';
    const badgeColor = isGpu ? PALETTE.cyan : PALETTE.gold;
    if (width >= 600) {
      drawCornerStamp(ctx, badgeFull, width - 24, 20, 'right', badgeColor);
    } else {
      drawCornerStamp(ctx, badgeCompact, width - (compact ? 14 : 24), compact ? 14 : 20, 'right', badgeColor);
    }
  }

  const rightBottom = compact
    ? `ITER #${snapshot.step} | ${snapshot.verifiedDigits.toLocaleString('en-US')} 桁`
    : `ITER #${snapshot.step}  |  VERIFIED: ${snapshot.verifiedDigits.toLocaleString('en-US')} DIGITS`;
  drawCornerStamp(ctx, rightBottom, width - (compact ? 14 : 24), height - (compact ? 22 : 24), 'right', PALETTE.chalkMuted);
}

/** 確定済みの π 桁が黒板の奥を滝のように流れ落ちるストリーム演出 */
function drawDigitCascade(rc: RenderContext): void {
  const { ctx, width, height, snapshot, motion } = rc;
  const rawDigits = (snapshot.verifiedPrefix || '').replace('.', '');
  const source = rawDigits.length >= 16 ? rawDigits : FALLBACK_PI_DIGITS;

  const colSpacing = 34;
  const cols = Math.max(8, Math.floor(width / colSpacing));
  const rowStep = 20;
  const rows = Math.ceil(height / rowStep) + 2;

  ctx.save();
  ctx.font = `500 12px ${FONTS.mono}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const speedBoost = snapshot.isUnleashed ? 2.4 : 1.0;

  for (let c = 0; c < cols; c++) {
    const x = (c + 0.5) * (width / cols);
    const centerDist = Math.abs(x - width * 0.5) / (width * 0.5);
    const colWeight = 0.22 + 0.78 * clamp(centerDist, 0, 1);

    const colSpeed = (0.45 + hash01(c * 7.3) * 0.9) * speedBoost;
    const scrollPx = (motion.cascadeOffset * colSpeed + hash01(c * 13.7) * 400) % (rows * rowStep);
    const highlightRow = Math.floor((scrollPx / rowStep) % rows);

    for (let r = 0; r < rows; r++) {
      const y = ((r * rowStep + scrollPx) % (height + rowStep)) - rowStep * 0.5;
      const charIdx = (c * 31 + r * 7) % source.length;
      const ch = source[charIdx];

      const isHead = r === highlightRow;
      const alpha = (isHead ? 0.3 : 0.085) * colWeight;
      ctx.fillStyle = isHead ? PALETTE.gold : PALETTE.chalk;
      ctx.globalAlpha = alpha;
      ctx.fillText(ch, x, y);
    }
  }
  ctx.restore();
}

/** ガウス＝ルジャンドル法：a_n / b_n 直接ラベル付き二重螺旋 ＋ 倍々桁数ゲージ */
function drawGaussLegendreAGM(rc: RenderContext): void {
  const { ctx, width, height, snapshot, motion } = rc;
  const showGauge = width >= 540;
  const cx = showGauge ? width * 0.42 : width * 0.5;
  const cy = height * 0.54;
  const maxR = Math.min(width * 0.25, height * 0.31);
  const prog = clamp(motion.smoothProgress, 0, 1);

  ctx.save();

  // 1. 倍々収束を表す同心円
  const ringCount = 5;
  for (let i = 0; i < ringCount; i++) {
    const frac = (i + 1) / ringCount;
    const r = maxR * Math.pow(frac, 1.3);
    ctx.strokeStyle = i === 0 ? PALETTE.gold : PALETTE.axisLine;
    ctx.globalAlpha = i === 0 ? 0.65 : 0.3;
    ctx.lineWidth = i === 0 ? 1.6 : 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 2. a_n（算術平均：シアン）と b_n（幾何平均：コーラル）の螺旋収束
  const turns = 2.4;
  const pts = 72;
  const rot = motion.time * (snapshot.isUnleashed ? 1.2 : 0.5);

  const drawSpiral = (phaseOffset: number, color: string, label: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.9;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const u = i / pts;
      const r = maxR * Math.pow(1 - u, 1.55);
      const a = rot + phaseOffset + u * Math.PI * 2 * turns;
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // 進捗位置を滑る光点（実計算中は連続サイクルで中心へ絶えず吸い込まれ、躍動感を維持）
    const flowT = snapshot.isComputing
      ? (motion.time * (snapshot.mulMethod === 'gpu_ntt' ? 0.85 : 0.52) + phaseOffset * 0.1) % 1
      : prog * 0.85;
    const curR = maxR * Math.pow(1 - flowT, 1.55);
    const curA = rot + phaseOffset + flowT * Math.PI * 2 * turns;
    const px = cx + curR * Math.cos(curA);
    const py = cy + curR * Math.sin(curA);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // 外周始点に分かりやすく名前を表示
    const sx = cx + (maxR + 14) * Math.cos(rot + phaseOffset);
    const sy = cy + (maxR + 14) * Math.sin(rot + phaseOffset);
    ctx.font = `600 10.5px ${FONTS.mono}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, sx, sy);
  };

  const compact = width < 520;
  drawSpiral(0, PALETTE.cyan, compact ? 'a_n' : 'a_n (算術平均)');
  drawSpiral(Math.PI, PALETTE.coral, compact ? 'b_n' : 'b_n (幾何平均)');

  // 3. 中心の収束コア（真鍮ゴールド）
  const pulse = 1 + Math.sin(motion.time * 4.5) * 0.12;
  ctx.save();
  ctx.shadowColor = PALETTE.goldGlow;
  ctx.shadowBlur = 18;
  ctx.fillStyle = PALETTE.gold;
  ctx.beginPath();
  ctx.arc(cx, cy, 7 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 4. 右側の「毎回 ×2 になる」倍々桁数ゲージ
  if (showGauge) {
    const gx = Math.max(cx + maxR + 48, width * 0.67);
    const gw = Math.min(180, width - gx - 24);
    if (gw >= 110) {
      const topY = height * 0.25;
      ctx.fillStyle = 'rgba(13, 18, 23, 0.82)';
      ctx.strokeStyle = 'rgba(229, 192, 123, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(gx, topY, gw, 166, 4);
      ctx.fill();
      ctx.stroke();

      ctx.font = `600 10.5px ${FONTS.mono}`;
      ctx.fillStyle = PALETTE.gold;
      ctx.textAlign = 'left';
      ctx.fillText('二次収束（毎回 ×2）', gx + 10, topY + 18);

      const rows = [
        { iter: 1, digits: '1桁', frac: 0.08 },
        { iter: 2, digits: '4桁', frac: 0.15 },
        { iter: 3, digits: '9桁', frac: 0.24 },
        { iter: 5, digits: '41桁', frac: 0.38 },
        { iter: 10, digits: '1,400桁', frac: 0.62 },
        { iter: 16, digits: '10万桁+', frac: 1.0 },
      ];
      rows.forEach((row, idx) => {
        const ry = topY + 38 + idx * 20;
        const active = snapshot.step >= row.iter;
        ctx.font = `500 10px ${FONTS.mono}`;
        ctx.fillStyle = active ? PALETTE.chalk : PALETTE.chalkDim;
        ctx.textAlign = 'left';
        ctx.fillText(`#${row.iter}`, gx + 10, ry);
        ctx.textAlign = 'right';
        ctx.fillStyle = active ? PALETTE.gold : PALETTE.chalkDim;
        ctx.fillText(row.digits, gx + gw - 10, ry);

        const barX = gx + 36;
        const barMaxW = gw - 98;
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(barX, ry - 4, barMaxW, 6);
        ctx.fillStyle = active ? PALETTE.gold : PALETTE.cyan;
        ctx.globalAlpha = active ? 0.85 : 0.3;
        ctx.fillRect(barX, ry - 4, barMaxW * row.frac, 6);
        ctx.globalAlpha = 1;
      });
    }
  }

  ctx.restore();
}

/** チュドノフスキー公式：1項ごとに +14桁の巨大ブロックが積み上がる直感階段 */
function drawChudnovskyPulse(rc: RenderContext): void {
  const { ctx, width, height, snapshot, motion } = rc;
  const padX = Math.max(24, width * 0.09);
  const graphW = width - padX * 2;
  const topY = height * 0.28;
  const botY = height * 0.66;
  const prog = clamp(motion.smoothProgress, 0, 1);

  ctx.save();
  const stepsShown = width < 460 ? 5 : 7;
  const stepW = graphW / stepsShown;
  // 実計算中は光波が左から右の段へ駆け上がり続けるライブ演出
  const activeSweep = snapshot.isComputing ? (motion.time * 0.75) % 1 : prog;

  // 各項で +14桁ずつ積み上がる棒ブロック（直感的に「1項=14桁の塊」が分かる）
  for (let i = 0; i < stepsShown; i++) {
    const x0 = padX + stepW * i;
    const h = ((botY - topY) * (i + 1)) / stepsShown;
    const y = botY - h;
    const active = i / stepsShown <= activeSweep;

    ctx.fillStyle = active ? 'rgba(229, 192, 123, 0.15)' : 'rgba(126, 200, 227, 0.07)';
    ctx.fillRect(x0 + 3, y, stepW - 6, h);

    // 上段に +14桁 ラベル
    ctx.font = `500 10px ${FONTS.mono}`;
    ctx.fillStyle = active ? PALETTE.gold : PALETTE.chalkMuted;
    ctx.textAlign = 'center';
    ctx.fillText(`+${(i + 1) * 14}桁`, x0 + stepW * 0.5, y - 8);
  }

  // 階段ライン本体
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let i = 0; i < stepsShown; i++) {
    const x0 = padX + stepW * i;
    const x1 = x0 + stepW;
    const y = botY - ((botY - topY) * (i + 1)) / stepsShown;
    if (i === 0) {
      ctx.moveTo(x0, botY);
      ctx.lineTo(x0, y);
    } else {
      ctx.lineTo(x0, y);
    }
    ctx.lineTo(x1, y);
  }
  ctx.stroke();

  // 各段の頂点ノード
  for (let i = 0; i < stepsShown; i++) {
    const x = padX + stepW * (i + 0.5);
    const y = botY - ((botY - topY) * (i + 1)) / stepsShown;
    const active = i / stepsShown <= activeSweep;
    ctx.fillStyle = active ? PALETTE.gold : PALETTE.cyan;
    ctx.globalAlpha = active ? 0.95 : 0.5;
    ctx.beginPath();
    ctx.arc(x, y, active ? 4 : 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 0.85;
  ctx.font = `500 10.5px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.chalkSoft;
  ctx.textAlign = 'center';
  ctx.fillText(
    width < 460
      ? `+14.18 桁 / 項  (バッチ k = ${snapshot.step})`
      : `1項あたり +14.18 桁の超高速収束  （現在バッチ k = ${snapshot.step}）`,
    width * 0.5,
    botY + 18
  );

  ctx.restore();
}
