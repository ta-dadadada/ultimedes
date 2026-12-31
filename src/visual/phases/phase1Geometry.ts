import {
  PALETTE,
  FONTS,
  clamp,
  easeInOutCubic,
  formatZoomLabel,
  drawCornerStamp,
  type RenderContext,
} from '../theme';

/**
 * Phase 1：幾何学の時代（アルキメデスの挟み撃ち ＆ 自動「無限ズーム」）
 * - step 0..3 (正6〜48角形): 円全体＋内接/外接多角形＋次分割(2n角形)のプレビュー折れ線＋上下限のライブ表示
 * - step >= 4 (正96角形〜): 円の北極付近の円弧へ自動ズーム＋「どこを拡大中か」が一目で分かるミニマップ
 */
export function drawPhase1Geometry(rc: RenderContext): void {
  const { ctx, width, height, snapshot, motion } = rc;
  const step = Math.max(0, snapshot.step);
  const zoomT = easeInOutCubic(motion.zoomBlend);

  // 全体ビュー（zoomT < 0.99 の間描画し、滑らかにクロスフェード）
  if (zoomT < 0.995) {
    ctx.save();
    ctx.globalAlpha = 1 - zoomT;
    const scale = 1 + zoomT * 2.4;
    const cx = width * 0.5;
    const cy = height * 0.52 + zoomT * height * 0.72;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
    drawWholeCircleView(rc, step);
    ctx.restore();
  }

  // ミクロ拡大ビュー（無限ズーム：zoomT > 0.005 でフェードイン）
  if (zoomT > 0.005) {
    ctx.save();
    ctx.globalAlpha = zoomT;
    drawInfiniteZoomArcView(rc, step);
    ctx.restore();
  }

  // 左上：製図スタンプ＋狭い画面では重ならない簡潔表記に自動切替
  const compact = width < 520;
  const zoomLabel =
    zoomT > 0.05
      ? compact
        ? `ZOOM ${formatZoomLabel(motion.smoothZoomLog10)}`
        : `ZOOM: ${formatZoomLabel(motion.smoothZoomLog10)}  (円周の頂上を拡大中)`
      : compact
        ? 'ARCHIMEDES  ×1.0'
        : 'ARCHIMEDES POLYGON  |  ZOOM: ×1.0';
  drawCornerStamp(ctx, zoomLabel, compact ? 14 : 24, compact ? 14 : 20, 'left', zoomT > 0.05 ? PALETTE.cyan : PALETTE.gold);

  if (!compact) {
    const hint =
      zoomT > 0.05
        ? '辺が増えるほど折れ線が円弧に張り付き、外接と内接の隙間（誤差）が潰れる'
        : '内側（下限）と外側（上限）の多角形で円を挟み、一致した桁から確定する';
    drawCornerStamp(ctx, hint, 24, 37, 'left', PALETTE.chalkMuted);
  }

  // 右上：現在の上下限ライブ数値（挟み撃ちが数字でも一目で分かる）
  const maxBoundLen = compact ? 7 : 10;
  const shortUpper = formatShortBound(snapshot.upperBound, maxBoundLen);
  const shortLower = formatShortBound(snapshot.lowerBound, maxBoundLen);
  if (shortUpper && shortLower) {
    drawCornerStamp(ctx, `上限 ${shortUpper}`, width - (compact ? 14 : 24), compact ? 14 : 20, 'right', PALETTE.cyan);
    drawCornerStamp(ctx, `下限 ${shortLower}`, width - (compact ? 14 : 24), compact ? 29 : 37, 'right', PALETTE.coral);
  }

  // 右下：辺数と誤差オーダー
  const sidesLabel = snapshot.polygonSides
    ? `正 ${snapshot.polygonSides} 角形`
    : `正 ${6 * Math.pow(2, Math.min(step, 40))} 角形`;
  const errLabel =
    Number.isFinite(snapshot.errorExponent) && snapshot.errorExponent < 0
      ? `ε ≈ 10^${snapshot.errorExponent.toFixed(1)}`
      : 'ε < 0.5';
  drawCornerStamp(
    ctx,
    compact ? sidesLabel : `${sidesLabel}  |  ${errLabel}`,
    width - (compact ? 14 : 24),
    height - (compact ? 22 : 26),
    'right',
    PALETTE.chalkMuted
  );
}

function formatShortBound(val: string, maxLen: number): string {
  if (!val) return '';
  return val.length > maxLen ? `${val.slice(0, maxLen)}…` : val;
}

/** 全体円＋内接・外接多角形ビュー（正6〜48角形） */
function drawWholeCircleView(rc: RenderContext, step: number): void {
  const { ctx, width, height, motion } = rc;
  const cx = width * 0.5;
  const cy = height * 0.54;
  const r = Math.min(width, height) * 0.31;
  const sides = Math.min(192, 6 * Math.pow(2, Math.min(step, 6)));
  const halfAngle = Math.PI / sides;
  const outerR = Math.min(r / Math.cos(halfAngle), r * 1.3);

  ctx.save();

  // 1. 中心十字の製図補助線
  ctx.strokeStyle = PALETTE.axisLine;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 5]);
  ctx.beginPath();
  ctx.moveTo(cx - r * 1.45, cy);
  ctx.lineTo(cx + r * 1.45, cy);
  ctx.moveTo(cx, cy - r * 1.38);
  ctx.lineTo(cx, cy + r * 1.38);
  ctx.stroke();
  ctx.setLineDash([]);

  // 2. 1辺分の中心角扇形ハイライト
  const sectorStart = -Math.PI * 0.5;
  const sectorEnd = sectorStart + (Math.PI * 2) / sides;
  ctx.fillStyle = PALETTE.goldSoft;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r, sectorStart, sectorEnd);
  ctx.closePath();
  ctx.fill();

  // 3. 外接多角形（シアン破線）
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();
  for (let i = 0; i <= sides; i++) {
    const a = (Math.PI * 2 * i) / sides - Math.PI * 0.5 - halfAngle;
    const x = cx + outerR * Math.cos(a);
    const y = cy + outerR * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // 4. 真円（真鍮ゴールド）
  ctx.save();
  ctx.shadowColor = PALETTE.goldGlow;
  ctx.shadowBlur = 10;
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 5. 内接多角形（コーラル実線）
  ctx.fillStyle = PALETTE.coralSoft;
  ctx.strokeStyle = PALETTE.coral;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i <= sides; i++) {
    const a = (Math.PI * 2 * i) / sides - Math.PI * 0.5;
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.fill();
  ctx.stroke();

  // 6. 進捗に応じた「次の 2n 角形」の作図プレビュー（辺の中点が円周へ押し出されて折れ曲がる）
  const prog = clamp(motion.smoothProgress, 0, 1);
  if (prog > 0.02 && sides <= 48) {
    const chordMidR = r * Math.cos(halfAngle);
    const curR = chordMidR + (r - chordMidR) * prog;

    // 押し出されつつある次の 2n 角形の折れ線プレビュー（黄金破線）
    ctx.strokeStyle = `rgba(229, 192, 123, ${(0.28 + prog * 0.62).toFixed(3)})`;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a0 = (Math.PI * 2 * i) / sides - Math.PI * 0.5;
      const aMid = (Math.PI * 2 * (i + 0.5)) / sides - Math.PI * 0.5;
      const a1 = (Math.PI * 2 * (i + 1)) / sides - Math.PI * 0.5;
      if (i === 0) ctx.moveTo(cx + r * Math.cos(a0), cy + r * Math.sin(a0));
      ctx.lineTo(cx + curR * Math.cos(aMid), cy + curR * Math.sin(aMid));
      ctx.lineTo(cx + r * Math.cos(a1), cy + r * Math.sin(a1));
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // 新頂点への垂直二等分線（作図コンパス感）
    ctx.strokeStyle = `rgba(229, 192, 123, ${(0.2 + prog * 0.45).toFixed(3)})`;
    ctx.lineWidth = 1;
    const previewCount = Math.min(sides, 24);
    for (let i = 0; i < previewCount; i++) {
      const midA = (Math.PI * 2 * (i + 0.5)) / sides - Math.PI * 0.5;
      const sx = cx + chordMidR * Math.cos(midA);
      const sy = cy + chordMidR * Math.sin(midA);
      const ex = cx + curR * Math.cos(midA);
      const ey = cy + curR * Math.sin(midA);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.arc(ex, ey, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 7. 内接頂点ドット
  if (sides <= 24) {
    ctx.fillStyle = PALETTE.coral;
    for (let i = 0; i < sides; i++) {
      const a = (Math.PI * 2 * i) / sides - Math.PI * 0.5;
      ctx.beginPath();
      ctx.arc(cx + r * Math.cos(a), cy + r * Math.sin(a), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 8. 半径ライン & 中央の π シンボル
  const radAngle = -Math.PI * 0.5 + (Math.PI * 2) / sides;
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + r * Math.cos(radAngle), cy + r * Math.sin(radAngle));
  ctx.stroke();

  ctx.fillStyle = PALETTE.gold;
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `600 ${Math.round(clamp(r * 0.34, 24, 44))}px ${FONTS.serif}`;
  ctx.fillStyle = PALETTE.chalk;
  ctx.globalAlpha = 0.92;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('π', cx, cy + 2);

  // 凡例（左下）
  ctx.font = `500 11px ${FONTS.mono}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.cyan;
  ctx.fillText('--- 外接（上限）', 24, height - 44);
  ctx.fillStyle = PALETTE.coral;
  ctx.fillText('─── 内接（下限）', 24, height - 26);

  ctx.restore();
}

/**
 * 自動「無限ズーム」ビュー（正96角形〜）：
 * 円周の北極付近を対数拡大し、左下に「全体円のどこを拡大中か」を示す製図ミニマップを配置。
 */
function drawInfiniteZoomArcView(rc: RenderContext, step: number): void {
  const { ctx, width, height, motion } = rc;
  const marginX = Math.max(46, width * 0.11);
  const spanW = width - marginX * 2;
  const leftX = marginX;
  const rightX = width - marginX;
  const apexY = height * 0.34;
  const arcDrop = Math.min(height * 0.31, 136);

  const mapX = (u: number) => leftX + ((u + 2) / 4) * spanW;
  const mapArcY = (u: number) => apexY + (arcDrop * u * u) / 4;

  ctx.save();

  // 1. マイクロメータ垂直目盛り（左側）
  const rulerX = leftX - 18;
  ctx.strokeStyle = PALETTE.axisLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rulerX, apexY - 22);
  ctx.lineTo(rulerX, apexY + arcDrop + 16);
  ctx.stroke();

  for (let i = 0; i <= 8; i++) {
    const ty = apexY - 14 + ((arcDrop + 22) * i) / 8;
    const tickLen = i % 2 === 0 ? 8 : 4;
    ctx.beginPath();
    ctx.moveTo(rulerX - tickLen, ty);
    ctx.lineTo(rulerX, ty);
    ctx.stroke();
  }

  // 2. 外接多角形（シアン破線）
  const outerGapOffset = Math.max(12, arcDrop / 11);
  const tangentVertices = [-2, -1, 0, 1, 2];

  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  tangentVertices.forEach((u, idx) => {
    const x = mapX(u);
    const y = mapArcY(u) - outerGapOffset;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = PALETTE.cyan;
  for (const u of tangentVertices) {
    ctx.beginPath();
    ctx.arc(mapX(u), mapArcY(u) - outerGapOffset, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. 真円弧（黄金ゴールド）
  ctx.save();
  ctx.shadowColor = PALETTE.goldGlow;
  ctx.shadowBlur = 12;
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let i = 0; i <= 80; i++) {
    const u = -2 + (4 * i) / 80;
    const x = mapX(u);
    const y = mapArcY(u);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // 4. 内接多角形（コーラル実線）
  const innerVertices = [-2, -1, 0, 1, 2];
  ctx.strokeStyle = PALETTE.coral;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  innerVertices.forEach((u, idx) => {
    const x = mapX(u);
    const y = mapArcY(u);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // 挟み撃ちの隙間（誤差帯）を淡くシェーディング
  ctx.fillStyle = 'rgba(229, 192, 123, 0.07)';
  ctx.beginPath();
  tangentVertices.forEach((u, idx) => {
    const x = mapX(u);
    const y = mapArcY(u) - outerGapOffset;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  for (let i = innerVertices.length - 1; i >= 0; i--) {
    const u = innerVertices[i];
    ctx.lineTo(mapX(u), mapArcY(u));
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = PALETTE.coral;
  for (const u of innerVertices) {
    ctx.beginPath();
    ctx.arc(mapX(u), mapArcY(u), 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. 次の2分割折れ線プレビュー（各辺の中点が円弧に吸い付いて2辺に分かれる様子）
  const prog = clamp(motion.smoothProgress, 0, 1);
  if (prog > 0.02) {
    const mids = [-1.5, -0.5, 0.5, 1.5];
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    for (let i = 0; i < mids.length; i++) {
      const u = mids[i];
      const uL = u - 0.5;
      const uR = u + 0.5;
      const chordY = (mapArcY(uL) + mapArcY(uR)) * 0.5;
      const curY = chordY + (mapArcY(u) - chordY) * prog;
      if (i === 0) ctx.moveTo(mapX(uL), mapArcY(uL));
      ctx.lineTo(mapX(u), curY);
      ctx.lineTo(mapX(uR), mapArcY(uR));
    }
    ctx.stroke();
    ctx.setLineDash([]);

    for (const u of mids) {
      const chordY = (mapArcY(u - 0.5) + mapArcY(u + 0.5)) * 0.5;
      const curY = chordY + (mapArcY(u) - chordY) * prog;
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.arc(mapX(u), curY, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 6. 線種を直接指す直感ラベル（外接 / 真円 / 内接）
  ctx.font = `500 11px ${FONTS.mono}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.cyan;
  ctx.fillText('外接（上限）', mapX(1.05), mapArcY(1) - outerGapOffset - 8);
  ctx.fillStyle = PALETTE.gold;
  ctx.fillText('真円 π', mapX(0.06), mapArcY(0) - 6);
  ctx.fillStyle = PALETTE.coral;
  ctx.fillText('内接（下限）', mapX(1.05), mapArcY(1) + 18);

  // 中央下部の解説バッジ
  const compact = width < 520;
  ctx.fillStyle = PALETTE.gold;
  ctx.textAlign = 'center';
  ctx.fillText(
    compact ? `▲ 隙間が次の分割で 1/4 に縮小` : `▲ この隙間（誤差帯）が次の分割 k=${step + 1} で約 1/4 に縮む`,
    width * 0.5,
    apexY + arcDrop + (compact ? 26 : 42)
  );

  // 7. 左下の「全体円ミニマップ」（狭い幅ではさらにコンパクトに収める）
  const mapR = compact ? 15 : 22;
  const miniX = compact ? 34 : 52;
  const miniY = height - (compact ? 34 : 46);
  const boxW = compact ? 98 : 134;
  const boxH = compact ? 46 : 62;
  ctx.strokeStyle = 'rgba(240, 238, 230, 0.25)';
  ctx.fillStyle = 'rgba(13, 18, 23, 0.8)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(miniX - (compact ? 20 : 30), miniY - boxH * 0.5, boxW, boxH, 4);
  ctx.fill();
  ctx.stroke();

  // ミニ円
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(miniX, miniY, mapR, 0, Math.PI * 2);
  ctx.stroke();

  // 北極（拡大箇所）のシアン・ルーペ枠
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 1.3;
  ctx.strokeRect(miniX - 4, miniY - mapR - 3, 8, 6);

  ctx.font = `500 ${compact ? 9.5 : 10}px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.cyan;
  ctx.textAlign = 'left';
  ctx.fillText('詳細図 A', miniX + (compact ? 20 : 29), miniY - 6);
  ctx.fillStyle = PALETTE.chalkMuted;
  ctx.fillText('北極拡大', miniX + (compact ? 20 : 29), miniY + 8);

  // 右端の微小曲線インジケータ（デスクトップ幅のみ）
  if (!compact) {
    ctx.fillStyle = PALETTE.chalkDim;
    ctx.textAlign = 'right';
    ctx.fillText(`VIEWPORT: 4 / ${rc.snapshot.polygonSides || '?'} EDGES`, rightX, apexY - 22);
  }

  ctx.restore();
}
