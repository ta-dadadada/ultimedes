import {
  PALETTE,
  FONTS,
  clamp,
  easeOutCubic,
  easeInOutCubic,
  hash01,
  type RenderContext,
} from '../theme';

const ENDING_PI_SOURCE =
  '314159265358979323846264338327950288419716939937510582097494459230781640628620899862803482534211706798214808651328230664709384460955058223172535940812848111745028410270';

/**
 * Phase 5：終幕『超越数への回帰』
 * endingProgress (0.0 -> 1.0) に応じて：
 * - 0.00..0.55：無数の確定桁と数式粒子が螺旋を描きながら中心へ静かに吸い込まれる
 * - 0.38..0.82：中心から一筆書きで1つの完璧な真鍮ゴールドの真円が描かれる
 * - 0.70..1.00：静謐な黒板の中央に、たった1文字の「π」だけが残って呼吸するように輝く
 */
export function drawPhase5Ending(rc: RenderContext): void {
  const { ctx, width, height, snapshot, motion } = rc;
  const p = clamp(snapshot.endingProgress, 0, 1);
  const compact = height < 310 || width < 460;
  const cx = width * 0.5;
  const cy = height * (compact ? 0.43 : 0.48);
  const circleR = Math.min(width, height) * (compact ? 0.28 : 0.31);
  const maxR = Math.hypot(cx, cy) * 0.96;

  // 0. 旅の記憶の走馬灯ゴースト（多角形・振動波・FFT環の極薄い残像が中心へ溶ける）
  const echoT = clamp(p / 0.5, 0, 1);
  if (echoT > 0.02 && echoT < 0.98) {
    const echoAlpha = Math.sin(echoT * Math.PI) * 0.22;
    const shrink = 1 - echoT * 0.45;
    ctx.save();
    ctx.globalAlpha = echoAlpha;

    // 記憶1：正6角形の残像（アルキメデスの始点）
    ctx.strokeStyle = PALETTE.coral;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (Math.PI * 2 * i) / 6 - Math.PI * 0.5 + echoT * 0.6;
      const x = cx + circleR * shrink * Math.cos(a);
      const y = cy + circleR * shrink * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // 記憶2：FFT単位円＆星型の残像
    ctx.strokeStyle = PALETTE.cyan;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.arc(cx, cy, circleR * 1.18 * shrink, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();
  }

  // 1. 無数の数字粒子が中心へ吸い込まれるフェーズ (0.00 -> 0.58)
  const pullT = easeInOutCubic(clamp(p / 0.58, 0, 1));
  if (pullT < 0.995) {
    const raw = (snapshot.verifiedPrefix || '').replace('.', '');
    const source = raw.length >= 16 ? raw : ENDING_PI_SOURCE;
    const particleCount = 132;

    ctx.save();
    ctx.font = `500 13px ${FONTS.mono}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < particleCount; i++) {
      const baseAngle = hash01(i * 11.3) * Math.PI * 2;
      const baseRadius = (0.18 + hash01(i * 23.7) * 0.82) * maxR;
      const spiralSpin = (1.6 + hash01(i * 5.9) * 1.4) * pullT;

      const r = baseRadius * (1 - pullT);
      const a = baseAngle + spiralSpin + motion.time * 0.15;
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);

      const alpha = (1 - pullT) * (0.28 + hash01(i * 3.1) * 0.55);
      ctx.fillStyle = i % 5 === 0 ? PALETTE.gold : i % 3 === 0 ? PALETTE.cyan : PALETTE.chalk;
      ctx.globalAlpha = alpha;
      ctx.fillText(source[i % source.length], x, y);
    }

    // 中心への微かな光の収束点
    const coreGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, circleR * 0.55);
    coreGlow.addColorStop(0, `rgba(229, 192, 123, ${(pullT * (1 - pullT) * 1.1).toFixed(3)})`);
    coreGlow.addColorStop(1, 'rgba(229, 192, 123, 0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = coreGlow;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 2. 完璧な1つの真円が一筆書きで閉じられるフェーズ (0.36 -> 0.82)
  const circleT = easeInOutCubic(clamp((p - 0.36) / 0.46, 0, 1));
  if (circleT > 0.005) {
    const startAngle = -Math.PI * 0.5;
    const endAngle = startAngle + Math.PI * 2 * circleT;
    const breathe = p > 0.95 ? 1 + Math.sin(motion.time * 1.4) * 0.012 : 1;

    ctx.save();
    // 真円の内側に柔らかな真鍮の残光
    const glowR = circleR * 1.35 * breathe;
    const aura = ctx.createRadialGradient(cx, cy, circleR * 0.2, cx, cy, glowR);
    aura.addColorStop(0, `rgba(229, 192, 123, ${(0.075 * circleT).toFixed(3)})`);
    aura.addColorStop(1, 'rgba(229, 192, 123, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, width, height);

    ctx.shadowColor = PALETTE.goldGlow;
    ctx.shadowBlur = 16;
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, circleR * breathe, startAngle, endAngle);
    ctx.stroke();

    // 描き終えるまでは先端にコンパスの輝点
    if (circleT < 0.995) {
      const tipX = cx + circleR * Math.cos(endAngle);
      const tipY = cy + circleR * Math.sin(endAngle);
      ctx.fillStyle = PALETTE.chalk;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. 中央にたった1文字の「π」と静かな余韻の刻印が浮かび上がる (0.68 -> 1.00)
  const symbolT = easeOutCubic(clamp((p - 0.68) / 0.32, 0, 1));
  if (symbolT > 0.005) {
    const breatheAlpha = p > 0.95 ? 0.92 + Math.sin(motion.time * 1.4) * 0.06 : symbolT;
    const piSize = Math.round(clamp(circleR * 0.66, 44, 86));

    ctx.save();
    ctx.globalAlpha = clamp(breatheAlpha, 0, 1);
    ctx.shadowColor = PALETTE.goldGlow;
    ctx.shadowBlur = 22;
    ctx.fillStyle = PALETTE.chalk;
    ctx.font = `600 ${piSize}px ${FONTS.serif}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('π', cx, cy + 2);

    // 静謐なエピローグ刻印（円の下部）
    const captionT = easeOutCubic(clamp((p - 0.84) / 0.16, 0, 1));
    if (captionT > 0.01) {
      ctx.shadowBlur = 0;
      ctx.globalAlpha = captionT * 0.78;
      ctx.font = `500 12px ${FONTS.mono}`;
      ctx.fillStyle = PALETTE.gold;
      ctx.fillText('π ∈ ℝ \\ ℚ   —   TRANSCENDENTAL', cx, cy + circleR + 30);

      ctx.globalAlpha = captionT * 0.55;
      ctx.font = `400 11px ${FONTS.mono}`;
      ctx.fillStyle = PALETTE.chalkMuted;
      ctx.fillText(
        `FINAL VERIFIED RECORD : ${snapshot.verifiedDigits.toLocaleString('en-US')} DIGITS`,
        cx,
        cy + circleR + 50
      );
    }
    ctx.restore();
  }
}
