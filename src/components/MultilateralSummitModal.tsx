import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Gavel,
  Globe,
  Loader2,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  getAllies,
  getArmyCap,
  getCountryName,
  getEnemies,
  formatFullDate,
  type SimulationState,
} from '../engine/gameSimulation';
import type {
  AppliedMultilateralResult,
  DiplomaticReplySentiment,
  MultilateralCrisisType,
  MultilateralMessage,
  MultilateralParticipantSnapshot,
  MultilateralResolutionOutcome,
  MultilateralSummitContext,
} from '../types/diplomacy';
import { PixelFlag } from './PixelFlag';

interface MultilateralSummitModalProps {
  sim: SimulationState;
  crisisType: MultilateralCrisisType;
  crisisTitle: string;
  crisisDescription: string;
  instigatorCountryName?: string;
  participants: MultilateralParticipantSnapshot[];
  onClose: () => void;
  onApplyOutcome: (
    participantIds: number[],
    outcome: MultilateralResolutionOutcome
  ) => Promise<AppliedMultilateralResult | null> | AppliedMultilateralResult | null;
}

export function MultilateralSummitModal({
  sim,
  crisisType,
  crisisTitle,
  crisisDescription,
  instigatorCountryName,
  participants,
  onClose,
  onApplyOutcome,
}: MultilateralSummitModalProps) {
  const player = sim.countries[sim.playerId];
  const playerName = getCountryName(player);
  const participantIds = participants.map((p) => p.countryId);

  const [messages, setMessages] = useState<MultilateralMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedResult, setAppliedResult] = useState<AppliedMultilateralResult | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const initializedRef = useRef(false);

  const buildContext = useCallback((): MultilateralSummitContext => {
    const aliveCountryNames = sim.countries
      .filter((c) => c.alive)
      .map((c) => getCountryName(c));

    return {
      crisisType,
      crisisTitle,
      crisisDescription,
      instigatorCountryName,
      player: {
        name: playerName,
        baseName: player.seed.name,
        capital: player.seed.capital,
        continent: player.seed.continent,
        money: Math.round(player.money),
        netIncome: Math.round(player.netIncome),
        army: Math.round(player.army),
        armyCap: getArmyCap(player, sim.difficulty),
        territoryKm2: player.pixels * 100,
        defenses: player.defenses.length,
        antiNukes: player.antiNukes.length,
        barracks: player.barracks.length,
        ports: player.ports.length,
        allies: getAllies(sim, player.id).map((id) => getCountryName(sim.countries[id])),
        enemies: getEnemies(sim, player.id).map((id) => getCountryName(sim.countries[id])),
      },
      participants,
      difficulty: sim.difficulty,
      dateLabel: formatFullDate(sim.day, sim.month, sim.year),
      globalTension: Math.round(sim.globalTension),
      aliveCountryNames,
    };
  }, [
    sim,
    crisisType,
    crisisTitle,
    crisisDescription,
    instigatorCountryName,
    player,
    playerName,
    participants,
  ]);

  const requestLeaderTurns = useCallback(
    async (currentMessages: MultilateralMessage[]) => {
      setSending(true);
      setErrorMsg(null);
      try {
        const resp = await fetch('/api/diplomacy/multilateral-reply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            context: buildContext(),
            messages: currentMessages,
          }),
        });
        const data = (await resp.json()) as {
          replies?: Array<{
            speakerCountryId: number;
            speakerName: string;
            speakerIso2?: string;
            sentiment: DiplomaticReplySentiment;
            text: string;
          }>;
          error?: string;
        };
        if (!resp.ok || !Array.isArray(data.replies)) {
          throw new Error(data.error || 'No se recibió respuesta de la cumbre.');
        }
        const now = Date.now();
        const incoming: MultilateralMessage[] = data.replies.map((r, i) => ({
          role: 'leader',
          speakerCountryId: r.speakerCountryId,
          speakerName: r.speakerName,
          speakerIso2: r.speakerIso2,
          sentiment: r.sentiment,
          text: r.text,
          timestamp: now + i,
        }));
        setMessages((prev) => [...prev, ...incoming]);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Error de comunicación con la cumbre multilateral.'
        );
      } finally {
        setSending(false);
      }
    },
    [buildContext]
  );

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void requestLeaderTurns([]);
  }, [requestLeaderTurns]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, sending, appliedResult]);

  const handleSend = async (customText?: string) => {
    const text = (customText ?? inputText).trim();
    if (!text || sending || evaluating || appliedResult) return;
    const playerMsg: MultilateralMessage = {
      role: 'player',
      speakerCountryId: player.id,
      speakerName: playerName,
      speakerIso2: player.seed.iso2,
      text,
      timestamp: Date.now(),
    };
    const next = [...messages, playerMsg];
    setMessages(next);
    if (!customText) setInputText('');
    await requestLeaderTurns(next);
  };

  const handleCloseAndEvaluate = async () => {
    if (evaluating || appliedResult) return;
    setEvaluating(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/diplomacy/multilateral-evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: buildContext(),
          messages,
        }),
      });
      const data = (await resp.json()) as {
        outcome?: MultilateralResolutionOutcome;
        error?: string;
      };
      if (!resp.ok || !data.outcome) {
        throw new Error(data.error || 'No se pudo emitir la resolución multilateral.');
      }
      const res = await onApplyOutcome(participantIds, data.outcome);
      if (res) {
        setAppliedResult(res);
      } else {
        onClose();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al dictaminar la resolución multilateral.'
      );
    } finally {
      setEvaluating(false);
    }
  };

  const quickProposals = [
    instigatorCountryName
      ? `Propongo imponer un embargo comercial global contra ${instigatorCountryName} por 12 meses.`
      : 'Propongo firmar un acuerdo comercial y de paz entre todas las potencias aquí presentes.',
    'Propongo firmar un Tratado Global de No Proliferación Nuclear por 12 meses para frenar la escalada.',
    instigatorCountryName
      ? `Debemos formar una coalición militar conjunta para frenar a ${instigatorCountryName} de inmediato.`
      : 'Solicito respaldo financiero y militar conjunto para estabilizar nuestra región.',
  ];

  const getMessageCardClass = (msg: MultilateralMessage) => {
    if (msg.role === 'player') {
      return 'bg-amber-500/15 border-amber-500/50 text-amber-50 ml-auto';
    }
    if (msg.sentiment === 'positive') {
      return 'bg-emerald-950/45 border-emerald-700/60 text-emerald-100';
    }
    if (msg.sentiment === 'negative') {
      return 'bg-red-950/45 border-red-700/60 text-red-100';
    }
    return 'bg-[#101B2E] border-slate-700/80 text-slate-100';
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#070D18] text-slate-100 flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Cumbre Multilateral Internacional"
    >
      {/* Header */}
      <header className="px-4 sm:px-6 py-3.5 bg-[#0D1727] border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 bg-amber-500/15 border border-amber-500/50 flex items-center justify-center shrink-0">
            {crisisType === 'nuclear_crisis' ? (
              <ShieldAlert className="w-5 h-5 text-orange-400" />
            ) : (
              <Globe className="w-5 h-5 text-amber-400" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-lg font-extrabold text-white tracking-tight truncate">
              {crisisTitle}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 truncate">
              Cumbre Multilateral ({participants.length + 1} potencias) · Doble IA Arbitral
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={appliedResult ? onClose : handleCloseAndEvaluate}
          disabled={evaluating}
          className="min-h-[40px] px-3.5 sm:px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
        >
          {evaluating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Dictaminando...</span>
            </>
          ) : appliedResult ? (
            <>
              <ArrowLeft className="w-4 h-4" />
              <span>Volver al Mapa</span>
            </>
          ) : (
            <>
              <Gavel className="w-4 h-4" />
              <span>Cerrar y Emitir Resolución</span>
            </>
          )}
        </button>
      </header>

      {/* Participants Strip */}
      <div className="px-4 sm:px-6 py-2.5 bg-[#0A1322] border-b border-slate-800/90 flex items-center gap-3 overflow-x-auto shrink-0">
        <div className="flex items-center gap-2 pr-3 border-r border-slate-800 shrink-0">
          <PixelFlag country={player.seed} size="md" />
          <div>
            <div className="text-xs font-bold text-amber-300 leading-tight">{playerName} (Tú)</div>
            <div className="text-[10px] font-mono-num text-slate-400">
              {Math.round(player.army).toLocaleString('es-ES')} sold.
            </div>
          </div>
        </div>
        {participants.map((p) => {
          const c = sim.countries[p.countryId];
          if (!c) return null;
          return (
            <div
              key={p.countryId}
              className="flex items-center gap-2 pr-3 border-r border-slate-800/70 last:border-r-0 shrink-0"
            >
              <PixelFlag country={c.seed} size="md" />
              <div>
                <div className="text-xs font-semibold text-white leading-tight">{p.name}</div>
                <div className="text-[10px] font-mono-num text-slate-400">
                  Rel {p.relationWithPlayer}/100 · {p.atWarWithPlayer ? 'Guerra' : p.alliedWithPlayer ? 'Aliado' : 'Paz'}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Conference Body */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-4xl mx-auto space-y-4">
          {/* Crisis Context Banner */}
          <div className="p-3.5 bg-[#0E1829] border border-slate-800 text-xs sm:text-sm text-slate-300 leading-relaxed">
            {crisisDescription}
          </div>

          {/* Messages */}
          {messages.map((msg, idx) => {
            const speakerCountry =
              msg.speakerCountryId !== undefined ? sim.countries[msg.speakerCountryId] : undefined;
            return (
              <div
                key={`${msg.timestamp}-${idx}`}
                className={`max-w-[90%] sm:max-w-[82%] p-3.5 border ${getMessageCardClass(msg)}`}
              >
                <div className="flex items-center gap-2 mb-1.5">
                  {speakerCountry && <PixelFlag country={speakerCountry.seed} size="sm" />}
                  <span className="text-xs font-bold tracking-tight">
                    {msg.role === 'player' ? `${playerName} (Tú)` : msg.speakerName}
                  </span>
                </div>
                <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>
              </div>
            );
          })}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-400 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              <span>Los jefes de Estado están debatiendo sus posturas...</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-red-950/50 border border-red-700/70 text-xs text-red-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => void requestLeaderTurns(messages)}
                className="px-2.5 py-1 bg-red-800 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                Reintentar
              </button>
            </div>
          )}

          {/* Final Applied Resolution Card */}
          {appliedResult && (
            <div className="p-5 bg-[#0E1829] border border-emerald-600/70 space-y-3">
              <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm sm:text-base">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>{appliedResult.outcome.headline}</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {appliedResult.outcome.summary}
              </p>
              <div className="border-t border-slate-800 pt-3 space-y-1.5">
                <div className="text-[11px] font-semibold text-amber-300 uppercase tracking-wider">
                  Resoluciones aplicadas al mapa
                </div>
                {appliedResult.appliedEffects.map((eff, idx) => (
                  <div key={idx} className="text-xs text-slate-200 flex items-start gap-2">
                    <span className="text-emerald-400 font-bold">•</span>
                    <span>{eff}</span>
                  </div>
                ))}
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm cursor-pointer"
                >
                  Continuar campaña
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Input Footer */}
      {!appliedResult && (
        <footer className="px-4 sm:px-6 py-3 bg-[#0D1727] border-t border-slate-800 shrink-0">
          <div className="max-w-4xl mx-auto space-y-2.5">
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {quickProposals.map((prop, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={sending || evaluating}
                  onClick={() => void handleSend(prop)}
                  className="px-3 py-1.5 bg-[#121F35] hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                >
                  {prop.length > 68 ? `${prop.slice(0, 68)}…` : prop}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                disabled={sending || evaluating}
                maxLength={400}
                placeholder="Propón sanciones, coaliciones, tratados nucleares o negocia con los líderes..."
                className="flex-1 min-h-[44px] px-3.5 py-2 bg-[#080F1B] border border-slate-700 focus:border-amber-500 focus:outline-none text-xs sm:text-sm text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={sending || evaluating || !inputText.trim()}
                className="min-h-[44px] px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Intervenir</span>
              </button>
            </form>
          </div>
        </footer>
      )}
    </div>
  );
}
