export function achievementPost(digits: number, debug: boolean, page: URL) {
  const count = digits.toLocaleString('ja-JP');
  const message = `${debug ? '【デバッグ】' : ''}円周率を小数点以下${count}桁まで計算しました！ #ULTIMEDES`;
  // 開発用のアドレスやクエリ、フラグメントを投稿文に含めない。
  const link = page.protocol === 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(page.hostname)
    ? `\n${page.origin}${page.pathname}` : '';
  const text = message + link;
  const query = new URLSearchParams({ text });
  return {
    count, text,
    x: `https://twitter.com/intent/tweet?${query}`,
    bluesky: `https://bsky.app/intent/compose?${query}`,
  };
}

export function achievementImage(count: string, prefix: string, debug: boolean): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const gold = '#e5c07b';
  const chalk = '#f0eee6';
  const cyan = '#7ec8e3';
  ctx.fillStyle = '#12171c';
  ctx.fillRect(0, 0, 1200, 630);
  ctx.strokeStyle = '#273039';
  ctx.beginPath();
  for (let x = 0; x <= 1200; x += 30) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 630);
    ctx.moveTo(0, x);
    ctx.lineTo(1200, x);
  }
  ctx.stroke();
  ctx.strokeStyle = '#56626a';
  ctx.strokeRect(30, 30, 1140, 570);
  ctx.fillStyle = gold;
  ctx.font = 'bold 38px Georgia, serif';
  ctx.fillText('ULTIMEDES', 80, 110);
  ctx.fillStyle = chalk;
  ctx.font = '36px sans-serif';
  ctx.fillText('円周率を小数点以下', 80, 214);
  ctx.fillText('桁まで計算しました！', 80, 446);
  ctx.fillStyle = gold;
  ctx.font = 'bold 154px Georgia, serif';
  ctx.fillText(count, 74, 373, 640);
  ctx.fillStyle = cyan;
  ctx.font = '32px monospace';
  ctx.fillText(prefix.length > 50 ? prefix.slice(0, 50) + '…' : prefix, 80, 550, 1040);
  if (debug) ctx.fillText('デバッグ', 950, 110);

  // 内接六角形と外接六角形で円を挟む。
  ctx.translate(930, 303);
  ctx.lineWidth = 3;
  for (const outer of [true, false]) {
    ctx.strokeStyle = outer ? cyan : '#e07a5f';
    ctx.setLineDash(outer ? [10, 8] : []);
    const radius = outer ? 160 / Math.cos(Math.PI / 6) : 160;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (i + (outer ? 0.5 : 0)) * Math.PI / 3;
      ctx.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.strokeStyle = gold;
  ctx.beginPath();
  ctx.arc(0, 0, 160, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = gold;
  ctx.textAlign = 'center';
  ctx.font = 'italic 190px Georgia, serif';
  ctx.fillText('π', 0, 48);
  return canvas.toDataURL('image/png');
}
