import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Film,
  Pause,
  Play,
  RotateCcw,
  Share2,
  X,
} from 'lucide-react';
import { TL_H, TL_W, type TimelapseFrame } from '../engine/timelapseStore';
import { getCountryName, type SimulationState } from '../engine/gameSimulation';

interface TimelapseModalProps {
  sim: SimulationState;
  onClose: () => void;
}

export function TimelapseModal({ sim, onClose }: TimelapseModalProps) {
  const frames: TimelapseFrame[] = useMemo(
    () => (sim.timelapseFrames && sim.timelapseFrames.length > 0 ? sim.timelapseFrames : []),
    [sim.timelapseFrames]
  );

  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const currentFrame = frames[Math.min(frameIdx, Math.max(0, frames.length - 1))];

  // Target ~15 seconds full playback at 1x speed
  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const baseMs = Math.max(110, Math.min(900, Math.round(15000 / Math.max(1, frames.length))));
    const intervalMs = Math.max(55, Math.round(baseMs / speed));
    const id = window.setInterval(() => {
      setFrameIdx((prev) => {
        if (prev >= frames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [playing, speed, frames.length]);

  // Paint current downsampled snapshot onto crisp 2D canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !currentFrame) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const img = ctx.createImageData(TL_W, TL_H);
    const data = img.data;
    const grid = currentFrame.grid;
    const colors = sim.mapData.countryColors;

    for (let i = 0; i < grid.length; i++) {
      const owner = grid[i];
      const off = i * 4;
      if (owner === 255 || owner >= colors.length) {
        data[off] = 10;
        data[off + 1] = 24;
        data[off + 2] = 46;
        data[off + 3] = 255;
      } else {
        const [r, g, b] = colors[owner];
        data[off] = r;
        data[off + 1] = g;
        data[off + 2] = b;
        data[off + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
  }, [currentFrame, sim.mapData.countryColors]);

  const milestones = useMemo(
    () =>
      frames
        .map((f, index) => ({ ...f, index }))
        .filter((f) => Boolean(f.milestone)),
    [frames]
  );

  const handleDownloadSnapshot = () => {
    const src = canvasRef.current;
    if (!src || !currentFrame) return;
    // Upscale cleanly to 980x380 PNG with date stamp
    const out = document.createElement('canvas');
    out.width = 980;
    out.height = 420;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#08101D';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0, 980, 380);
    ctx.fillStyle = '#0D1727';
    ctx.fillRect(0, 380, 980, 40);
    ctx.fillStyle = '#F59E0B';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(
      `PAÍSES EN GUERRA · ${getCountryName(sim.countries[sim.playerId])} · ${currentFrame.dateLabel}`,
      16,
      405
    );
    const link = document.createElement('a');
    link.download = `paises-en-guerra-timelapse-${currentFrame.dateLabel.replace(/\s+/g, '-')}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
    setShareNote('Imagen del mapa descargada.');
    window.setTimeout(() => setShareNote(null), 3000);
  };

  const handleShareChronicle = async () => {
    const player = sim.countries[sim.playerId];
    const topStr = (currentFrame?.topEmpires ?? [])
      .slice(0, 3)
      .map((e, i) => `${i + 1}. ${e.name} (${e.pct}%)`)
      .join(' · ');
    const shareText = `Mi campaña en Países en Guerra con ${getCountryName(player)} (${currentFrame?.dateLabel ?? sim.year}): ${(player.pixels * 100).toLocaleString('es-ES')} km² conquistados. Top imperios: ${topStr}.`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Timelapse — Países en Guerra',
          text: shareText,
        });
        setShareNote('Crónica compartida.');
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
        setShareNote('Resumen de crónica copiado al portapapeles.');
      }
    } catch {
      setShareNote('No se pudo compartir en este navegador.');
    }
    window.setTimeout(() => setShareNote(null), 3200);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-2 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Timelapse y Crónica Histórica"
    >
      <div className="w-full max-w-5xl max-h-[94vh] bg-[#0B1322] border border-slate-700 flex flex-col overflow-hidden shadow-2xl">
        {/* Top Bar */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#0F1B2E] border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Film className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                Timelapse y Crónica Histórica
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {frames.length} fotogramas registrados · {currentFrame?.dateLabel ?? `${sim.year}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">
          {frames.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400 border border-slate-800 bg-[#080F1B]">
              Aún no hay suficientes fotogramas históricos registrados. Avanza unos meses en la partida para generar el timelapse.
            </div>
          ) : (
            <>
              {/* 2D Map Replay Canvas */}
              <div className="relative bg-[#07101E] border border-slate-800 overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={TL_W}
                  height={TL_H}
                  className="w-full h-auto block pixelated"
                  style={{ imageRendering: 'pixelated' }}
                />
                <div className="absolute top-2.5 left-2.5 px-2.5 py-1 bg-[#080F1B]/90 border border-slate-700 text-xs font-mono-num font-bold text-amber-300">
                  {currentFrame?.dateLabel}
                </div>
                {currentFrame?.milestone && (
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 px-3 py-1.5 bg-[#080F1B]/92 border border-amber-500/50 text-xs text-amber-100 font-medium truncate">
                    {currentFrame.milestone}
                  </div>
                )}
              </div>

              {/* Playback Controls & Scrubber */}
              <div className="bg-[#0F1B2E] border border-slate-800 p-3.5 space-y-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      if (frameIdx >= frames.length - 1) setFrameIdx(0);
                      setPlaying((p) => !p);
                    }}
                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{playing ? 'Pausar' : 'Reproducir'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFrameIdx(0);
                      setPlaying(true);
                    }}
                    className="px-2.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs flex items-center gap-1 cursor-pointer"
                    title="Reiniciar desde el principio"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>

                  <div className="flex items-center border border-slate-700 bg-slate-900">
                    {([1, 2, 4] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSpeed(s)}
                        className={`px-2.5 py-1.5 text-xs font-mono-num font-bold cursor-pointer ${
                          speed === s
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {s}x
                      </button>
                    ))}
                  </div>

                  <div className="flex-1 min-w-[160px] flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, frames.length - 1)}
                      value={frameIdx}
                      onChange={(e) => {
                        setPlaying(false);
                        setFrameIdx(Number(e.target.value));
                      }}
                      className="w-full accent-amber-500 cursor-pointer"
                    />
                    <span className="text-[11px] font-mono-num text-slate-400 whitespace-nowrap">
                      {frameIdx + 1}/{frames.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadSnapshot}
                      className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-sky-400" />
                      <span>Guardar PNG</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareChronicle()}
                      className="px-3 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Compartir</span>
                    </button>
                  </div>
                </div>
                {shareNote && (
                  <div className="text-xs text-emerald-300 font-medium">{shareNote}</div>
                )}
              </div>

              {/* Two-column Bottom: Top Empires in Frame + Key Milestones */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#0F1B2E] border border-slate-800 p-3.5 space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                    Potencias territoriales ({currentFrame?.dateLabel})
                  </h3>
                  <div className="space-y-2">
                    {(currentFrame?.topEmpires ?? []).map((emp, i) => (
                      <div key={emp.id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 text-slate-200 truncate">
                            <span
                              className="w-2.5 h-2.5 shrink-0 border border-white/30"
                              style={{
                                backgroundColor: `rgb(${emp.color[0]},${emp.color[1]},${emp.color[2]})`,
                              }}
                            />
                            <span className="truncate font-semibold">
                              {i + 1}. {emp.name}
                              {emp.id === sim.playerId ? ' (Tú)' : ''}
                            </span>
                          </span>
                          <span className="font-mono-num text-amber-300 font-bold shrink-0">
                            {emp.pct}%
                          </span>
                        </div>
                        <div className="h-1.5 bg-[#080F1B] overflow-hidden">
                          <div
                            className="h-full"
                            style={{
                              width: `${Math.min(100, emp.pct * 2.5)}%`,
                              backgroundColor: `rgb(${emp.color[0]},${emp.color[1]},${emp.color[2]})`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-[#0F1B2E] border border-slate-800 p-3.5 space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                    Hitos clave de la partida ({milestones.length})
                  </h3>
                  <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                    {milestones.map((m) => (
                      <button
                        key={`${m.totalDays}-${m.index}`}
                        type="button"
                        onClick={() => {
                          setPlaying(false);
                          setFrameIdx(m.index);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 border text-xs transition-colors cursor-pointer ${
                          frameIdx === m.index
                            ? 'bg-amber-500/15 border-amber-500/60 text-amber-100'
                            : 'bg-[#080F1B] border-slate-800 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <span className="font-mono-num text-[10px] text-amber-400 mr-2">
                          {m.dateLabel}
                        </span>
                        <span>{m.milestone}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
