import type { ClassRanker } from '../shared/pollParser';
import type { TimelineChapter } from '../types/board';

export interface ToppersPosterOptions {
  academyName: string;
  logoSrc?: string;
  streamTitle?: string;
  headline?: string;
  totalPollsScored: number;
  rankers: ClassRanker[];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawMedal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  rank: number
) {
  const palettes: Record<number, [string, string, string]> = {
    1: ['#fde047', '#eab308', '#422006'],
    2: ['#f1f5f9', '#94a3b8', '#0f172a'],
    3: ['#fdba74', '#c2410c', '#431407'],
  };
  const [light, dark, txt] = palettes[rank] || ['#38bdf8', '#0284c7', '#082f49'];
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, light);
  g.addColorStop(1, dark);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.stroke();

  ctx.fillStyle = txt;
  ctx.font = `800 ${Math.round(r * 0.95)}px 'JetBrains Mono', monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`#${rank}`, cx, cy + 1);
  ctx.restore();
}

export async function renderToppersPosterCanvas(
  opts: ToppersPosterOptions
): Promise<HTMLCanvasElement> {
  const W = 1080;
  const H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  // Deep studio navy backdrop with radial spotlight
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#0a0f1c');
  bgGrad.addColorStop(0.55, '#0f172a');
  bgGrad.addColorStop(1, '#080c16');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W / 2, 230, 40, W / 2, 230, 560);
  glow.addColorStop(0, 'rgba(0, 196, 255, 0.16)');
  glow.addColorStop(0.5, 'rgba(250, 204, 21, 0.08)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Outer architectural frame
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 32, 32, W - 64, H - 64, 34);
  ctx.stroke();

  // Academy Header Row
  const brand = (opts.academyName || 'Aaj to Kal Academy').trim();
  const today = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  let logoImg: HTMLImageElement | null = null;
  if (opts.logoSrc) {
    logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const im = new Image();
      im.onload = () => resolve(im.naturalWidth > 0 ? im : null);
      im.onerror = () => resolve(null);
      im.src = opts.logoSrc!;
    });
  }

  let headerX = 76;
  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, headerX, 68, 72, 72, 18);
    ctx.clip();
    ctx.drawImage(logoImg, headerX, 68, 72, 72);
    ctx.restore();
    headerX += 92;
  }

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 34px 'Plus Jakarta Sans', sans-serif`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(brand, headerX, 74);

  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 22px 'Plus Jakarta Sans', sans-serif`;
  ctx.fillText(
    `${today}  ·  ${opts.totalPollsScored > 0 ? `${opts.totalPollsScored} Live Polls` : 'Live Class Session'}`,
    headerX,
    118
  );

  // Main Poster Title
  const headline = (opts.headline || "TODAY'S TOP RANKERS").trim().toUpperCase();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#facc15';
  ctx.font = `800 54px 'Plus Jakarta Sans', sans-serif`;
  ctx.fillText(headline, W / 2, 200);

  if (opts.streamTitle) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `600 24px 'Plus Jakarta Sans', sans-serif`;
    const clipped =
      opts.streamTitle.length > 58 ? `${opts.streamTitle.slice(0, 55)}...` : opts.streamTitle;
    ctx.fillText(clipped, W / 2, 272);
  }

  // Divider line
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(96, 330);
  ctx.lineTo(W - 96, 330);
  ctx.stroke();

  const top5 = opts.rankers.slice(0, 5);

  if (top5.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 30px 'Plus Jakarta Sans', sans-serif`;
    ctx.fillText('Run live polls & mark Correct Answer', W / 2, 610);
    ctx.fillText('to populate today’s Top 5 Class Rankers.', W / 2, 658);
  } else {
    let curY = 372;
    top5.forEach((rk, i) => {
      const rank = i + 1;
      const isTop1 = rank === 1;
      const cardH = isTop1 ? 156 : 134;
      const cardX = 76;
      const cardW = W - 152;

      ctx.save();
      drawRoundedRect(ctx, cardX, curY, cardW, cardH, 24);
      if (isTop1) {
        const g = ctx.createLinearGradient(cardX, curY, cardX + cardW, curY + cardH);
        g.addColorStop(0, 'rgba(250, 204, 21, 0.22)');
        g.addColorStop(1, 'rgba(15, 23, 42, 0.92)');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(22, 29, 44, 0.88)';
        ctx.fill();
        ctx.strokeStyle = rank <= 3 ? 'rgba(0, 196, 255, 0.35)' : 'rgba(255,255,255,0.09)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();

      const midY = curY + cardH / 2;
      drawMedal(ctx, cardX + 64, midY, isTop1 ? 38 : 32, rank);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${isTop1 ? 36 : 30}px 'Plus Jakarta Sans', sans-serif`;
      const dispName = rk.name.length > 22 ? `${rk.name.slice(0, 20)}..` : rk.name;
      ctx.fillText(dispName, cardX + 126, midY - 14);

      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 21px 'Plus Jakarta Sans', sans-serif`;
      const statsText = `${rk.correctCount} correct  ·  Best ${rk.fastestBestSec.toFixed(1)}s`;
      ctx.fillText(statsText, cardX + 126, midY + 24);

      ctx.textAlign = 'right';
      ctx.fillStyle = isTop1 ? '#fde047' : '#5dffa9';
      ctx.font = `800 ${isTop1 ? 42 : 34}px 'JetBrains Mono', monospace`;
      ctx.fillText(`${rk.points} pts`, cardX + cardW - 38, midY);

      curY += cardH + 22;
    });
  }

  // Footer CTA
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#64748b';
  ctx.font = `600 22px 'Plus Jakarta Sans', sans-serif`;
  ctx.fillText(
    `Join Live Daily Classes · ${brand}`,
    W / 2,
    H - 76
  );

  return c;
}

export function formatSecondsAsTimestamp(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatYoutubeChaptersText(chapters: TimelineChapter[]): string {
  const sorted = [...chapters].sort((a, b) => a.timeSec - b.timeSec);
  if (sorted.length === 0) {
    return '00:00 Class Start';
  }
  // YouTube requires first chapter at 00:00
  const normalized: TimelineChapter[] =
    sorted[0].timeSec > 0
      ? [{ id: 'intro', timeSec: 0, label: 'Class Start', slideNum: 1 }, ...sorted]
      : sorted;

  const deduped: TimelineChapter[] = [];
  let lastSec = -999;
  for (const ch of normalized) {
    const sec = Math.max(0, Math.floor(ch.timeSec));
    if (sec - lastSec < 3 && deduped.length > 0) continue;
    deduped.push({ ...ch, timeSec: sec });
    lastSec = sec;
  }

  return deduped
    .map((ch) => `${formatSecondsAsTimestamp(ch.timeSec)} ${ch.label.trim() || `Slide ${ch.slideNum}`}`)
    .join('\n');
}
