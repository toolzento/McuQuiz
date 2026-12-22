import React, { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { QuizFinishSummary } from '../lib/types.ts';

interface Props {
  open: boolean;
  onClose: () => void;
  summary: QuizFinishSummary;
  displayName: string;
  appName: string;
}

export const StoryCardModal: React.FC<Props> = ({ open, onClose, summary, displayName, appName }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 1080;
    const h = 1920;
    canvas.width = w;
    canvas.height = h;

    // Deep cinema navy-black gradient backdrop
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#0B1325');
    grad.addColorStop(0.55, '#060A13');
    grad.addColorStop(1, '#120C08');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle projector glow
    const glow = ctx.createRadialGradient(w / 2, 420, 40, w / 2, 420, 620);
    glow.addColorStop(0, 'rgba(249, 115, 22, 0.28)');
    glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Outer frame border
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 4;
    ctx.strokeRect(72, 72, w - 144, h - 144);

    // Brand mark
    ctx.fillStyle = '#F97316';
    ctx.font = '700 44px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(appName.toUpperCase(), w / 2, 220);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 32px Inter, sans-serif';
    ctx.fillText('MATCH RESULT', w / 2, 286);

    // Player Name
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 68px "Space Grotesk", sans-serif';
    ctx.fillText(displayName, w / 2, 480);

    ctx.fillStyle = '#F97316';
    ctx.font = '600 38px Inter, sans-serif';
    ctx.fillText(`${summary.mode.toUpperCase()} MODE`, w / 2, 550);

    // Giant score display
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 180px "Space Grotesk", sans-serif';
    ctx.fillText(String(summary.score), w / 2, 860);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 36px Inter, sans-serif';
    ctx.fillText('POINTS SCORED', w / 2, 926);

    // Stat columns
    const stats = [
      { label: 'ACCURACY', value: `${summary.accuracy}%` },
      { label: 'CORRECT', value: `${summary.correctCount}/${summary.totalQuestions}` },
      { label: 'XP EARNED', value: `+${summary.xpEarned}` },
      { label: 'COINS', value: `+${summary.coinsEarned}` },
    ];

    const colW = 420;
    const startX = (w - colW * 2 - 48) / 2;
    stats.forEach((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = startX + col * (colW + 48);
      const y = 1090 + row * 230;
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(x, y, colW, 180);
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, colW, 180);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 28px Inter, sans-serif';
      ctx.fillText(st.label, x + colW / 2, y + 66);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 62px "Space Grotesk", sans-serif';
      ctx.fillText(st.value, x + colW / 2, y + 138);
    });

    // Footer
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 36px "Space Grotesk", sans-serif';
    ctx.fillText(`Level ${summary.newLevel} · ${summary.streakDays} day streak`, w / 2, 1680);

    ctx.fillStyle = '#64748B';
    ctx.font = '400 30px Inter, sans-serif';
    ctx.fillText('Beat my score in CineQuiz', w / 2, 1756);
  }, [open, summary, displayName, appName]);

  if (!open) return null;

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `cinequiz-${summary.mode}-${summary.score}.png`;
    a.click();
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0C1322]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <h3 className="font-display text-lg font-semibold text-white">Story Card Generator</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-1 items-center justify-center overflow-y-auto bg-[#060A13] p-5">
          <canvas
            ref={canvasRef}
            className="h-auto max-h-[58vh] w-auto rounded-xl border border-white/10 shadow-2xl"
          />
        </div>
        <div className="border-t border-white/[0.08] p-4">
          <button
            onClick={handleDownload}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#F97316] text-sm font-semibold text-white transition hover:bg-[#EA580C]"
          >
            <Download className="h-4 w-4" />
            {downloaded ? 'Saved PNG' : 'Download 1080×1920 Story Card'}
          </button>
        </div>
      </div>
    </div>
  );
};
