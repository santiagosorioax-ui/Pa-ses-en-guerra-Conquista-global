import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  DiplomaticMeetingContext,
  DiplomaticMeetingOutcome,
  DiplomaticMessage,
  DiplomaticReplySentiment,
  MultilateralMessage,
  MultilateralResolutionOutcome,
  MultilateralSummitContext,
} from './src/types/diplomacy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ADMIN_EMAIL = 'santiagosorioax@gmail.com';
const FIREBASE_PROJECT_ID = (() => {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return (parsed.projectId || '').trim();
  } catch {
    return '';
  }
})();
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface ActivePlayerSession {
  sessionId: string;
  screen: string;
  countryName: string;
  difficulty: 'normal' | 'hard' | 'ww2' | '';
  playerLabel: string;
  isSignedIn: boolean;
  firstSeenMs: number;
  lastSeenMs: number;
}

const SESSION_TTL_MS = 45_000;
const MAX_TRACKED_SESSIONS = 5_000;
const activeSessions = new Map<string, ActivePlayerSession>();
let peakOnlinePlayers = 0;
const serverStartedAtMs = Date.now();

function pruneExpiredSessions(now = Date.now()): void {
  for (const [id, sess] of activeSessions.entries()) {
    if (now - sess.lastSeenMs > SESSION_TTL_MS) {
      activeSessions.delete(id);
    }
  }
  if (activeSessions.size > peakOnlinePlayers) {
    peakOnlinePlayers = activeSessions.size;
  }
}

let cachedCerts: Record<string, string> = {};
let certsExpiresAtMs = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAtMs && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(FIREBASE_CERTS_URL);
  if (!resp.ok) {
    throw new Error('No se pudieron obtener los certificados públicos de Firebase Auth.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = certs;
  certsExpiresAtMs = now + maxAgeSec * 1000;
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as T;
}

interface VerifiedFirebaseClaims {
  sub?: string;
  aud?: string;
  iss?: string;
  exp?: number;
  iat?: number;
  email?: string;
  email_verified?: boolean;
}

async function verifyAdminFirebaseToken(idToken: string): Promise<VerifiedFirebaseClaims | null> {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getFirebasePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigNorm = sigB64.replace(/-/g, '+').replace(/_/g, '/');
    const sigBuf = Buffer.from(
      sigNorm + '='.repeat((4 - (sigNorm.length % 4)) % 4),
      'base64'
    );
    if (!verifier.verify(certPem, sigBuf)) return null;

    const claims = decodeBase64UrlJson<VerifiedFirebaseClaims>(payloadB64);
    const nowSec = Math.floor(Date.now() / 1000);
    if (claims.aud !== FIREBASE_PROJECT_ID) return null;
    if (claims.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!claims.sub || typeof claims.sub !== 'string') return null;
    if (typeof claims.exp !== 'number' || claims.exp <= nowSec) return null;
    if (typeof claims.iat !== 'number' || claims.iat > nowSec + 300) return null;
    if (claims.email_verified !== true) return null;
    if ((claims.email || '').trim().toLowerCase() !== ADMIN_EMAIL) return null;

    return claims;
  } catch {
    return null;
  }
}

const PORT = Number(process.env.PORT) || 3000;
const FAST_REPLY_MODEL = 'gemini-3.1-flash-lite';
const EVALUATOR_MODEL = 'gemini-3.1-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';

let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'Falta configurar GEMINI_API_KEY en el servidor (Settings > Secrets) para usar la IA diplomática.'
    );
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

const REPLY_HEDGE_DELAY_MS = 2800;
const REPLY_HARD_TIMEOUT_MS = 9200;
const EVAL_HEDGE_DELAY_MS = 3500;
const EVAL_HARD_TIMEOUT_MS = 12000;

async function runHedgedAttempt<T>(
  primaryFn: (signal: AbortSignal) => Promise<T>,
  secondaryFn: (signal: AbortSignal) => Promise<T>,
  hedgeDelayMs: number,
  remainingTimeoutMs: number
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const primaryCtrl = new AbortController();
    const secondaryCtrl = new AbortController();
    let settled = false;
    let secondaryStarted = false;
    let primaryFailed = false;
    let secondaryFailed = false;
    let lastError: unknown = new Error('Tiempo de espera agotado.');

    let hedgeTimer: ReturnType<typeof setTimeout> | null = null;
    let hardTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (hedgeTimer) {
        clearTimeout(hedgeTimer);
        hedgeTimer = null;
      }
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
    };

    const succeed = (value: T, winner: 'primary' | 'secondary') => {
      if (settled) return;
      settled = true;
      cleanup();
      if (winner === 'primary') {
        secondaryCtrl.abort();
      } else {
        primaryCtrl.abort();
      }
      resolve(value);
    };

    const failIfAllDone = (err: unknown) => {
      lastError = err;
      if (settled) return;
      if (primaryFailed && secondaryStarted && secondaryFailed) {
        settled = true;
        cleanup();
        reject(lastError);
      }
    };

    const startSecondary = () => {
      if (settled || secondaryStarted) return;
      secondaryStarted = true;
      secondaryFn(secondaryCtrl.signal).then(
        (res) => succeed(res, 'secondary'),
        (err) => {
          secondaryFailed = true;
          failIfAllDone(err);
        }
      );
    };

    hardTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      primaryCtrl.abort();
      secondaryCtrl.abort();
      reject(new Error('TIMEOUT_10S'));
    }, Math.max(500, remainingTimeoutMs));

    hedgeTimer = setTimeout(() => {
      startSecondary();
    }, Math.min(hedgeDelayMs, Math.max(400, remainingTimeoutMs - 1000)));

    primaryFn(primaryCtrl.signal).then(
      (res) => succeed(res, 'primary'),
      (err) => {
        primaryFailed = true;
        if (settled) return;
        if (!secondaryStarted) {
          if (hedgeTimer) {
            clearTimeout(hedgeTimer);
            hedgeTimer = null;
          }
          startSecondary();
        } else {
          failIfAllDone(err);
        }
      }
    );
  });
}

async function raceModelsWithDeadline<T>(
  primaryFn: (signal: AbortSignal) => Promise<T>,
  secondaryFn: (signal: AbortSignal) => Promise<T>,
  hedgeDelayMs: number,
  hardTimeoutMs: number
): Promise<T> {
  const deadline = Date.now() + hardTimeoutMs;
  try {
    return await runHedgedAttempt(primaryFn, secondaryFn, hedgeDelayMs, hardTimeoutMs);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTransient =
      msg.includes('503') || msg.includes('500') || msg.includes('UNAVAILABLE');
    const remaining = deadline - Date.now();
    if (!isTransient || remaining < 2200) {
      throw err;
    }
    await new Promise((r) => setTimeout(r, 350));
    return await runHedgedAttempt(
      primaryFn,
      secondaryFn,
      Math.min(1800, hedgeDelayMs),
      Math.max(800, deadline - Date.now())
    );
  }
}

function describeRelationTier(relation: number): {
  label: string;
  guidance: string;
} {
  if (relation < 35) {
    return {
      label: 'Tensa/desconfiada',
      guidance: 'Frío y escéptico; rechaza regalos y exige fuertes concesiones.',
    };
  }
  if (relation < 55) {
    return {
      label: 'Cautelosa',
      guidance: 'Formal y pragmático; acepta solo si hay beneficio o pago justo.',
    };
  }
  if (relation < 75) {
    return {
      label: 'Cordial',
      guidance: 'Respetuoso y cooperativo; abierto a tratos razonables y alianzas.',
    };
  }
  return {
    label: 'Hermandad',
    guidance: 'Cálido y leal; muy dispuesto a ayudar con dinero, tropas, territorio o acuerdos.',
  };
}

function buildLeaderSystemInstruction(ctx: DiplomaticMeetingContext): string {
  const tier = describeRelationTier(ctx.relation);
  const statusText = ctx.atWar ? 'GUERRA' : ctx.allied ? 'ALIADOS' : 'PAZ';
  const maxAid = Math.max(
    Math.floor(ctx.target.money * 0.6),
    Math.round(Math.max(0, ctx.target.netIncome) * 2)
  );
  const maxTroops = Math.max(0, Math.floor(ctx.target.army * 0.4));

  const modeLabel =
    ctx.difficulty === 'ww2'
      ? `Segunda Guerra Mundial (${ctx.dateLabel}, contexto histórico 1939-1945)`
      : ctx.difficulty === 'hard'
        ? 'Difícil (duro)'
        : 'Normal';

  const tp = ctx.territoryProposal;
  const territoryLines: string[] = [];
  if (tp) {
    if (tp.mode === 'demand') {
      const basePixelPrice = Math.max(100, Math.round(tp.drawnPixelsCount * 100));
      const hostilePrice = Math.round(basePixelPrice * 1.35);
      const targetBudgetNote = `PRECIO BASE OBLIGATORIO DEL TERRITORIO: $100 por píxel → ${tp.drawnPixelsCount} píxeles × $100 = $${basePixelPrice} (con recargo por tensión/capital: ~$${hostilePrice}). Tesoro actual de ${ctx.player.name}: $${Math.round(ctx.player.money)}.`;
      territoryLines.push(
        `TEMA CENTRAL DE ESTA REUNIÓN — EXIGENCIA DE TERRITORIO DIBUJADO EN EL MAPA:`,
        `${ctx.player.name} ha dibujado exactamente ${tp.drawnPixelsCount} píxeles (${Math.round(tp.drawnAreaKm2)} km², ${tp.drawnPctOfSource}% de tu territorio${tp.includesCapital ? ', ¡INCLUYE TU CAPITAL!' : ''}${tp.revisionCount > 0 ? `, ajuste del mapa #${tp.revisionCount}` : ''}) y te exige esa parte.`,
        targetBudgetNote,
        `TUS 3 OPCIONES AL NEGOCIAR ESTE TERRITORIO DIBUJADO:`,
        `1) RECHAZAR (NEG|): si la zona es inaceptable, incluye tu capital o la relación es muy mala y no te intimida su ejército.`,
        `2) PEDIR AJUSTAR EL TERRITORIO EN EL MAPA (NEU| o NEG|): si la zona es demasiado grande o toca tu capital, diles que usen "Ajustar territorio" para dibujar una franja más pequeña.`,
        `3) ACEPTAR ESE TERRITORIO CON UN PRECIO JUSTO POR PÍXEL (POS| o NEU|): REGLA ESTRICTA DE PRECIO — cada píxel vale $100, así que NUNCA pidas menos de $${basePixelPrice} por esta zona (salvo rendición total en guerra perdida). Si la relación es baja o el territorio es estratégico/incluye capital, exige más (ej. $${hostilePrice} o más). Di siempre la cifra exacta en dólares.`,
        `Cuando ${ctx.player.name} acepte pagar el precio acordado, confirma claramente el trato cerrado (ej: "POS|Trato cerrado: te cedemos el territorio dibujado por $${basePixelPrice}.").`
      );
    } else {
      const maxTargetBudget = Math.max(
        800,
        Math.floor(Math.max(0, ctx.target.money)),
        Math.round(Math.max(0, ctx.target.netIncome) * 5)
      );
      territoryLines.push(
        `TEMA CENTRAL DE ESTA REUNIÓN — REGALO / CESIÓN DE TERRITORIO DIBUJADO EN EL MAPA:`,
        `${ctx.player.name} ha dibujado exactamente ${Math.round(tp.drawnAreaKm2)} km² (${tp.drawnPctOfSource}% de su propio territorio${tp.revisionCount > 0 ? `, ajuste #${tp.revisionCount}` : ''}) para entregártelo.`,
        `Precio que pide ${ctx.player.name}: ${tp.playerProposedPrice <= 0 ? '$0 (TOTALMENTE GRATIS)' : `$${Math.round(tp.playerProposedPrice)}`}. Valor justo estimado: ~$${Math.round(tp.estimatedFairValue)}. Tu presupuesto máximo real: $${maxTargetBudget}.`,
        `CÓMO DEBES REACCIONAR:`,
        `- Si el precio es $0 (gratis): muéstrate MUY agradecido y entusiasta (POS|), acepta el territorio dibujado con gratitud y destaca que esto fortalece mucho vuestra amistad.`,
        `- Si el precio es > $0: agradece el gesto de ofrecerte territorio, pero evalúa el precio frente al valor justo (~$${Math.round(tp.estimatedFairValue)}) y tu presupuesto máximo ($${maxTargetBudget}). Si es justo y puedes pagarlo, acepta agradecido confirmando el pago exacto (POS|). Si es algo caro, regatea un precio más bajo o pide más territorio. Si es abusivo o supera tu presupuesto, recházalo con firmeza (NEG|) explicando que el precio es demasiado alto.`
      );
    }
  } else {
    const targetPixels = Math.max(1, Math.round(ctx.target.territoryKm2 / 100));
    const tenPctPrice = Math.max(100, Math.round(targetPixels * 0.1) * 100);
    territoryLines.push(
      `VALOR DE TU TERRITORIO SI TE PIDEN COMPRAR TIERRAS: cada píxel (100 km²) vale $100 (tienes ${targetPixels} píxeles ≈ $${targetPixels * 100} en total; ej. 10% cuesta mínimo $${tenPctPrice}). Nunca malvendas tu territorio por debajo de $100 por píxel.`
    );
  }

  return [
    `Eres el líder de ${ctx.target.name} hablando con ${ctx.player.name}.`,
    `Estado: ${statusText} | Relación: ${ctx.relation}/100 (${tier.label}) | Modo: ${modeLabel}. ${tier.guidance}`,
    `${ctx.target.name}: $${Math.round(ctx.target.money)} (ayuda máx ~$${maxAid}), Ejército ${Math.round(ctx.target.army)} (máx ${maxTroops}), ${Math.round(ctx.target.territoryKm2)} km². ${ctx.player.name}: $${Math.round(ctx.player.money)}, Ejército ${Math.round(ctx.player.army)}.`,
    ...territoryLines,
    'Puedes acordar: dinero, soldados, territorio dibujado o % de territorio, minas, ciudades, puertos, defensas, cuarteles, antibombas, alianza, paz, guerra, tregua en meses, acciones contra terceros, ataques/recarga nuclear o rebeliones.',
    'Responde en 1 a 3 frases cortas en español, muy directo. Si aceptas dar o comprar algo, di la cifra exacta (ej: "$15.000", "$0").',
    'FORMATO OBLIGATORIO: Empieza SIEMPRE exactamente con POS| (si aceptas/apoyas/agradecido), NEG| (si rechazas/hostil/adviertes) o NEU| (si pides ajustar el mapa/regateas/condicional), seguido de tu respuesta.',
  ].join('\n');
}

function buildArbiterSystemInstruction(ctx: DiplomaticMeetingContext): string {
  const suggestedMoneyAid = Math.max(
    300,
    Math.round(Math.max(ctx.target.money * 0.3, Math.max(0, ctx.target.netIncome) * 1.5))
  );
  const maxMoneyAid = Math.max(
    600,
    Math.round(Math.max(ctx.target.money * 0.65, Math.max(0, ctx.target.netIncome) * 3))
  );
  const suggestedTroopAid = Math.max(
    100,
    Math.round(ctx.target.army * 0.2)
  );
  const maxTroopAid = Math.max(
    150,
    Math.round(ctx.target.army * 0.45)
  );

  return [
    'Eres la 2ª IA: el Árbitro Diplomático Oficial de "Países en Guerra".',
    'Tu misión CRÍTICA es leer la transcripción completa de la reunión entre el JUGADOR y el PAÍS IA y HACER CUMPLIR EN EL JUEGO ABSOLUTAMENTE TODO LO QUE SE ACORDÓ.',
    '',
    'DATOS REALES DE LA PARTIDA AL MOMENTO DE LA REUNIÓN:',
    `- País del Jugador: ${ctx.player.name} (Dinero: $${Math.round(ctx.player.money)}, Ingreso: $${Math.round(ctx.player.netIncome)}/mes, Ejército: ${Math.round(ctx.player.army)}/${Math.round(ctx.player.armyCap)}, Territorio: ${Math.round(ctx.player.territoryKm2)} km²).`,
    `- País IA Interlocutor: ${ctx.target.name} (Dinero: $${Math.round(ctx.target.money)}, Ingreso: $${Math.round(ctx.target.netIncome)}/mes, Ejército: ${Math.round(ctx.target.army)}/${Math.round(ctx.target.armyCap)}, Territorio: ${Math.round(ctx.target.territoryKm2)} km²).`,
    `- Aliados de ${ctx.target.name}: ${ctx.target.allies.join(', ') || 'Ninguno'}. Enemigos de ${ctx.target.name}: ${ctx.target.enemies.join(', ') || 'Ninguno'}.`,
    `- Relación antes de la reunión: ${ctx.relation}/100 | En guerra: ${ctx.atWar ? 'SÍ' : 'NO'} | Aliados: ${ctx.allied ? 'SÍ' : 'NO'} | Modo: ${ctx.difficulty === 'ww2' ? 'Segunda Guerra Mundial (1939)' : ctx.difficulty === 'hard' ? 'Difícil' : 'Normal'}.`,
    `- Países activos disponibles: ${ctx.aliveCountryNames.slice(0, 195).join(', ')}.`,
    '',
    'REGLAS ESTRICTAS PARA APLICAR LOS ACUERDOS AL JUEGO (NUNCA DEJES EN 0 ALGO QUE EL PAÍS IA ACEPTÓ):',
    '1. relationDelta (-40 a +35): acuerdos/trato excelente +8..+25 (hasta +35 histórico), cordial +2..+8, neutro -2..+2, tensión -5..-18, insultos/amenazas -20..-40.',
    '2. treatyAction: "form_alliance" (aceptó alianza/pacto estratégico/comercial/militar), "make_peace" (están en guerra y aceptó paz), "break_alliance" (eran aliados y rompieron), "declare_war" (ruptura armada/declaración de guerra), o "none".',
    `3. Dinero: moneyTransferToPlayer (si el país IA dijo SÍ a dar dinero/ayuda financiera: usa la cifra acordada hasta $${maxMoneyAid}, o OBLIGATORIAMENTE ~$${suggestedMoneyAid} si dijo SÍ sin cifra; 0 solo si rechazó o no se habló). moneyTransferToTarget (dinero que el jugador aceptó pagar al país IA por compra de territorio, paz, minas, etc.).`,
    `4. Soldados: soldiersTransferToPlayer (si el país IA dijo SÍ a enviar tropas: usa cifra acordada hasta ${maxTroopAid}, o OBLIGATORIAMENTE ~${suggestedTroopAid} si dijo SÍ sin cifra). soldiersTransferToTarget (tropas que el jugador aceptó enviar).`,
    '5. Territorio (MUY IMPORTANTE):',
    ...(ctx.territoryProposal
      ? [
          ctx.territoryProposal.mode === 'demand'
            ? `   - TERRITORIO DIBUJADO EXIGIDO POR EL JUGADOR (${Math.round(ctx.territoryProposal.drawnAreaKm2)} km², ${ctx.territoryProposal.drawnPctOfSource}% de ${ctx.target.name}): pon drawnTerritoryAccepted = true SOLO si ${ctx.target.name} aceptó ceder ese territorio dibujado Y (si pidió un precio en dinero) el jugador aceptó pagarlo. Si hubo precio acordado, pon esa cifra exacta en moneyTransferToTarget. Si drawnTerritoryAccepted = true, pon territoryPctToPlayer = 0 para no duplicar la cesión. Si rechazó o no cerraron acuerdo, pon drawnTerritoryAccepted = false y moneyTransferToTarget = 0.`
            : `   - TERRITORIO DIBUJADO REGALADO/OFRECIDO POR EL JUGADOR (${Math.round(ctx.territoryProposal.drawnAreaKm2)} km², ${ctx.territoryProposal.drawnPctOfSource}% de ${ctx.player.name}, precio pedido inicial: $${Math.round(ctx.territoryProposal.playerProposedPrice)}): pon drawnTerritoryAccepted = true SOLO si ${ctx.target.name} aceptó recibir ese territorio dibujado al precio final acordado (o gratis $0). Si hubo precio acordado, pon esa cifra exacta en moneyTransferToPlayer (0 si fue gratis). Si drawnTerritoryAccepted = true, pon territoryPctToTarget = 0 para no duplicar la cesión y da un relationDelta muy positivo (+12..+30 si fue gratis, +5..+18 si fue venta justa). Si ${ctx.target.name} rechazó por el precio, pon drawnTerritoryAccepted = false y moneyTransferToPlayer = 0.`,
        ]
      : ['   - drawnTerritoryAccepted: pon false cuando no hay territorio dibujado en esta reunión.']),
    '   - territoryPctToPlayer (0..100): Si NO hay territorio dibujado aceptado y el país IA aceptó ceder, regalar o vender territorio/tierras/provincias al jugador, pon el porcentaje exacto acordado (si dijo SÍ sin porcentaje, pon 15; si aceptó rendirse/anexarse/unirse por completo al país del jugador, pon 100). Pon 0 si no hubo cesión o si drawnTerritoryAccepted es true.',
    '   - territoryPctToTarget (0..60): Si NO hay territorio dibujado aceptado y el jugador aceptó ceder parte de su territorio al país IA, pon el porcentaje acordado (o 15 si no se dijo cifra). Pon 0 si drawnTerritoryAccepted es true.',
    '6. Economía y estructuras para el jugador (si el país IA aceptó construir, financiar o transferir):',
    '   - goldMinesToPlayer (0..5): Minas de oro acordadas (si dijo sí a minas sin cantidad, pon 2).',
    '   - citiesToPlayer (0..5): Ciudades/desarrollo urbano acordado (si dijo sí sin cantidad, pon 2).',
    '   - portsToPlayer (0..2): Puertos/infraestructura naval acordada (si dijo sí sin cantidad, pon 1).',
    '   - defensesToPlayer (0..4): Defensas militares acordadas (si dijo sí sin cantidad, pon 2).',
    '   - barracksToPlayer (0..3): Cuarteles militares acordados (si dijo sí sin cantidad, pon 1).',
    '   - antiNukesToPlayer (0..2): Sistemas antibombas / escudo antimisiles acordados (si dijo sí sin cantidad, pon 1).',
    '7. Pacto de no agresión / Tregua: truceMonthsToSet (0..24): si acordaron pacto de no agresión o tregua, pon los meses acordados (por defecto 12 si no dijeron meses).',
    '8. Diplomacia con terceros y respaldo:',
    '   - targetDeclaresWarOnCountryName: nombre exacto de un país activo al que el país IA prometió declarar la guerra/atacar ("" si no aplica).',
    '   - targetMakesPeaceWithCountryName: nombre exacto de un enemigo con el que el país IA aceptó firmar la paz ("" si no aplica).',
    '   - targetBreaksAllianceWithCountryName: nombre exacto de un aliado con el que el país IA aceptó romper alianza ("" si no aplica).',
    '   - improveRelationsWithAlliesDelta (-15..+15): si el país IA aceptó recomendar/respaldar al jugador ante sus aliados (+8..+15) o desprestigiarlo (-8..-15); 0 si no aplica.',
    '9. Nuclear y Rebeliones:',
    '   - targetLaunchesNukeOnCountryName: nombre exacto de un país activo al que el país IA aceptó lanzar una bomba nuclear ("" si no aplica).',
    '   - resetPlayerNukeCooldown (boolean): true si aceptó compartir tecnología/enriquecimiento nuclear para acelerar/recargar las bombas nucleares del jugador.',
    '   - suppressPlayerRebellions (boolean): true si aceptó enviar fuerzas de paz o inteligencia para calmar/sofocar rebeliones del jugador.',
    '   - inciteRebellionInCountryName: nombre exacto de un país activo donde el país IA aceptó fomentar/financiar rebeliones internas ("" si no aplica).',
    '10. summary (2-3 oraciones en español), diplomaticHeadline (4-9 palabras), reasons (1-4 puntos).',
  ].join('\n');
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('TIMEOUT_10S') || raw.includes('AbortError')) {
    return {
      status: 504,
      message: 'La IA tardó más de 10 segundos en responder. Pulsa Reintentar para recibir respuesta al instante.',
    };
  }
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 500, message: raw };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message:
        'La clave de Gemini API no es válida o no tiene permisos. Revísala en Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'Se alcanzó el límite temporal de consultas de la IA. Espera unos segundos e inténtalo de nuevo.',
    };
  }
  return {
    status: 502,
    message: `No se pudo completar la respuesta de la IA diplomática (${raw.slice(0, 140)}).`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.text({ type: 'text/plain', limit: '8kb' }));

  // Live Player Presence Heartbeat (zero Firestore writes)
  app.post('/api/presence/heartbeat', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawSessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(rawSessionId)) {
      res.status(400).json({ error: 'sessionId inválido.' });
      return;
    }

    const now = Date.now();
    pruneExpiredSessions(now);

    if (!activeSessions.has(rawSessionId) && activeSessions.size >= MAX_TRACKED_SESSIONS) {
      res.status(200).json({ ok: true });
      return;
    }

    const allowedScreens = new Set([
      'DEVICE_SELECT',
      'COUNTRY_SELECT',
      'DEVICE_MODE',
      'SELECT',
      'ONLINE_LOBBY',
      'PLAYING',
    ]);
    const screen =
      typeof body.screen === 'string' && allowedScreens.has(body.screen)
        ? body.screen
        : 'DEVICE_SELECT';
    const countryName =
      typeof body.countryName === 'string' ? body.countryName.trim().slice(0, 60) : '';
    const difficulty =
      body.difficulty === 'hard'
        ? 'hard'
        : body.difficulty === 'ww2'
          ? 'ww2'
          : body.difficulty === 'normal'
            ? 'normal'
            : '';
    const playerLabel =
      typeof body.playerLabel === 'string' && body.playerLabel.trim()
        ? body.playerLabel.trim().slice(0, 60)
        : 'Invitado';
    const isSignedIn = Boolean(body.isSignedIn);

    const existing = activeSessions.get(rawSessionId);
    activeSessions.set(rawSessionId, {
      sessionId: rawSessionId,
      screen,
      countryName,
      difficulty,
      playerLabel,
      isSignedIn,
      firstSeenMs: existing?.firstSeenMs ?? now,
      lastSeenMs: now,
    });
    if (activeSessions.size > peakOnlinePlayers) {
      peakOnlinePlayers = activeSessions.size;
    }

    res.json({ ok: true });
  });

  // Immediate session cleanup when a player closes the tab
  app.post('/api/presence/leave', (req, res) => {
    let sessionId = '';
    if (typeof req.body === 'string') {
      try {
        const parsed = JSON.parse(req.body) as { sessionId?: unknown };
        if (typeof parsed.sessionId === 'string') sessionId = parsed.sessionId.trim();
      } catch {
        // ignore invalid beacon
      }
    } else if (req.body && typeof req.body === 'object') {
      const candidate = (req.body as { sessionId?: unknown }).sessionId;
      if (typeof candidate === 'string') sessionId = candidate.trim();
    }
    if (sessionId) {
      activeSessions.delete(sessionId);
    }
    res.status(204).end();
  });

  // Strictly Protected Admin Telemetry Endpoint (verified Firebase ID token for santiagosorioax@gmail.com)
  app.get('/api/admin/stats', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ error: 'No autorizado.' });
      return;
    }

    const claims = await verifyAdminFirebaseToken(match[1].trim());
    if (!claims) {
      res.status(403).json({ error: 'Acceso restringido al administrador.' });
      return;
    }

    const now = Date.now();
    pruneExpiredSessions(now);

    const sessions = Array.from(activeSessions.values())
      .sort((a, b) => b.lastSeenMs - a.lastSeenMs)
      .slice(0, 150)
      .map((s) => ({
        id: s.sessionId.slice(0, 8),
        playerLabel: s.playerLabel,
        isSignedIn: s.isSignedIn,
        screen: s.screen,
        countryName: s.countryName,
        difficulty: s.difficulty,
        activeSeconds: Math.max(0, Math.round((now - s.firstSeenMs) / 1000)),
        lastSeenSecondsAgo: Math.max(0, Math.round((now - s.lastSeenMs) / 1000)),
      }));

    let playingNow = 0;
    let menuNow = 0;
    let onlineLobbyNow = 0;
    for (const s of activeSessions.values()) {
      if (s.screen === 'PLAYING') playingNow++;
      else if (s.screen === 'ONLINE_LOBBY') onlineLobbyNow++;
      else menuNow++;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      onlineNow: activeSessions.size,
      playingNow,
      menuNow,
      onlineLobbyNow,
      peakOnline: peakOnlinePlayers,
      serverUptimeSeconds: Math.max(0, Math.round((now - serverStartedAtMs) / 1000)),
      sessions,
    });
  });

  const APP_PUBLIC_PROFILE = {
    name: 'Países en Guerra',
    alternateName: 'Pixel Imperium: Conquista Global',
    language: 'es',
    genre: ['Grand Strategy 2D', 'Geopolitical Simulation', 'Real-Time Strategy'],
    summary:
      'Juego web (PWA) de estrategia global en 2D en tiempo real con los 195 países soberanos del mundo, conquista territorial pixel a pixel, economía, armamento nuclear, rebeliones, árboles genealógicos, 1.000 logros y cumbres diplomáticas controladas por doble IA.',
    playableCountries: 195,
    gameModes: [
      { id: 'normal', name: 'Modo Normal', description: 'Campaña clásica con relaciones geopolíticas reales y economía equilibrada.' },
      { id: 'hard', name: 'Modo Difícil', description: 'Desbloqueable al capturar 50 países en una sola partida; ejércitos masivos e IA implacable.' },
      { id: 'ww2', name: 'Segunda Guerra Mundial (1939)', description: 'Escenario histórico iniciado el 1 de septiembre de 1939 con fronteras e imperios de la época y 26 potencias jugables.' },
      { id: 'online', name: 'Modo Online', description: 'Salas privadas de 4 dígitos para multijugador en vivo con los 195 países.' },
    ],
    coreSystems: [
      'Mapa mundial 2D pixel-art interactivo (modos Político, Diplomático y Militar)',
      'Conquista territorial en tiempo real frontera a frontera y captura de capitales',
      'Economía con dinero en vivo, ingresos por segundo, Minas de Oro, Ciudades y Puertos Navales',
      'Militar con reclutamiento, Defensas, Cuarteles Militares, Bombas Nucleares y Sistemas Antibombas',
      'Cumbres diplomáticas a pantalla completa con doble IA (líder + árbitro que aplica efectos reales: dinero, soldados, cesión de territorio, anexión, infraestructura, treguas, alianzas, guerras/paz con terceros, ataques nucleares y rebeliones)',
      'Árboles genealógicos nacionales, imperios históricos, eventos dinámicos y 1.000 logros',
      'Sistema de rebeliones para territorios anexados y recuperación de soberanía',
      'PWA instalable offline-first con guardado local automático y sincronización opcional con Google/Firebase',
    ],
    techStack: {
      frontend: ['React 19', 'TypeScript', 'Vite', 'Tailwind CSS v4', 'HTML5 Canvas 2D', 'Web Audio API', 'vite-plugin-pwa'],
      backend: ['Node.js', 'Express', '@google/genai', 'Firebase Auth', 'Firestore'],
    },
    discovery: {
      llmsTxt: '/llms.txt',
      robotsTxt: '/robots.txt',
      sitemapXml: '/sitemap.xml',
      appProfileJson: '/api/app-profile',
    },
  };

  // Public read-only app discovery profile so Gemini and external tools recognize the game
  app.get('/api/app-profile', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(APP_PUBLIC_PROFILE);
  });

  // Admin-only Gemini Game Design & Improvement Advisor (knows the entire app)
  app.post('/api/admin/app-ideas', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ error: 'No autorizado.' });
      return;
    }

    const claims = await verifyAdminFirebaseToken(match[1].trim());
    if (!claims) {
      res.status(403).json({ error: 'Acceso restringido al administrador.' });
      return;
    }

    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        focusArea?: unknown;
        question?: unknown;
        history?: unknown;
      };

      const allowedFocusAreas: Record<string, string> = {
        general: 'Mejoras generales de alto impacto para todo el juego',
        mecanicas: 'Nuevas mecánicas estratégicas y jugabilidad en el mapa 2D',
        diplomacia: 'Mejoras al sistema de cumbres diplomáticas con doble IA',
        economia_guerra: 'Balance de economía, ejército, cuarteles, armas nucleares y Modo Difícil',
        ux_movil: 'Diseño visual, interfaz móvil, claridad del mapa y retención de jugadores',
        eventos_logros: 'Eventos históricos, árboles genealógicos, rebeliones y logros',
        online: 'Ideas para el modo Multijugador Online, salas y competitividad',
      };

      const focusKey =
        typeof body.focusArea === 'string' && body.focusArea in allowedFocusAreas
          ? body.focusArea
          : 'general';
      const rawQuestion = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : '';
      const rawHistory = Array.isArray(body.history) ? body.history.slice(-8) : [];
      const sanitizedHistory: Array<{ role: 'user' | 'model'; text: string }> = [];
      for (const item of rawHistory) {
        if (!item || typeof item !== 'object') continue;
        const entry = item as { role?: unknown; text?: unknown };
        const text = typeof entry.text === 'string' ? entry.text.trim().slice(0, 1200) : '';
        if (!text) continue;
        sanitizedHistory.push({
          role: entry.role === 'assistant' ? 'model' : 'user',
          text,
        });
      }

      let llmsContext = '';
      try {
        const llmsPath = path.resolve(__dirname, 'public', 'llms.txt');
        if (fs.existsSync(llmsPath)) {
          llmsContext = fs.readFileSync(llmsPath, 'utf8').slice(0, 6000);
        }
      } catch {
        // Fallback to APP_PUBLIC_PROFILE below
      }

      const systemInstruction = [
        'Eres el Asesor Creativo y Diseñador Senior de Videojuegos de "Países en Guerra", trabajando directamente con su creador.',
        'Ya conoces la aplicación completa por dentro. Esta es la ficha real y actualizada de la app:',
        llmsContext || JSON.stringify(APP_PUBLIC_PROFILE, null, 2),
        '',
        'INSTRUCCIONES DE RESPUESTA:',
        '- Responde siempre en español claro, directo y motivador.',
        '- Da entre 3 y 5 ideas concretas, originales y realizables dentro de esta arquitectura (React + Canvas 2D + Express + Gemini + PWA).',
        '- Para cada idea incluye: Título llamativo, qué hace exactamente en el juego, y por qué engancharía más a los jugadores.',
        '- No inventes que faltan funciones que el juego YA tiene (ya tiene 195 países, cumbres con 2 IA, minas, ciudades, puertos, defensas, cuarteles, bombas nucleares, antibombas, rebeliones, árboles genealógicos, 1.000 logros, Modo Difícil y guardado offline).',
        '- Evita bloques largos de código salvo que el creador los pida explícitamente; enfócate en diseño, impacto y jugabilidad.',
      ].join('\n');

      const userPrompt =
        rawQuestion ||
        `Dame 4 ideas muy buenas y concretas enfocadas en: ${allowedFocusAreas[focusKey]}.`;

      const contents = [
        ...sanitizedHistory.map((h) => ({
          role: h.role,
          parts: [{ text: h.text }],
        })),
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ];

      const ai = getGeminiClient();
      const response = await raceModelsWithDeadline(
        (signal) =>
          ai.models.generateContent({
            model: FALLBACK_MODEL,
            contents,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              abortSignal: signal,
            },
          }),
        (signal) =>
          ai.models.generateContent({
            model: FAST_REPLY_MODEL,
            contents,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              abortSignal: signal,
            },
          }),
        4500,
        18000
      );

      const reply = (response.text ?? '').trim();
      if (!reply) {
        throw new Error('Gemini devolvió una respuesta vacía.');
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({ reply });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // AI #1: Diplomatic Leader Responder
  app.post('/api/diplomacy/reply', async (req, res) => {
    try {
      const { context, messages } = req.body as {
        context?: DiplomaticMeetingContext;
        messages?: DiplomaticMessage[];
      };

      if (!context || !context.player || !context.target || !Array.isArray(messages)) {
        res.status(400).json({ error: 'Datos de reunión diplomática incompletos.' });
        return;
      }
      if (!context.territoryProposal && context.relation < 20) {
        res.status(400).json({
          error: 'Se requiere al menos 20/100 de relación para mantener una reunión diplomática.',
        });
        return;
      }

      const trimmedMessages = messages.slice(context.territoryProposal ? -8 : -4);
      const ai = getGeminiClient();

      const contents =
        trimmedMessages.length === 0
          ? [
              {
                role: 'user' as const,
                parts: [
                  {
                    text: `Saludo inicial en 1 frase directa para ${context.player.name}.`,
                  },
                ],
              },
            ]
          : trimmedMessages.map((m) => ({
              role: m.role === 'player' ? ('user' as const) : ('model' as const),
              parts: [{ text: m.text.slice(0, 500) }],
            }));

      // Ensure first turn is 'user' as required by Gemini multi-turn conversation format
      if (contents[0]?.role !== 'user') {
        contents.unshift({
          role: 'user',
          parts: [
            {
              text: `[Cumbre: ${context.player.name} ↔ ${context.target.name}]`,
            },
          ],
        });
      }

      const leaderInstruction = buildLeaderSystemInstruction(context);

      const response = await raceModelsWithDeadline(
        (signal) =>
          ai.models.generateContent({
            model: FAST_REPLY_MODEL,
            contents,
            config: {
              systemInstruction: leaderInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              maxOutputTokens: context.territoryProposal ? 210 : 120,
              abortSignal: signal,
            },
          }),
        (signal) =>
          ai.models.generateContent({
            model: FALLBACK_MODEL,
            contents,
            config: {
              systemInstruction: leaderInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              maxOutputTokens: context.territoryProposal ? 260 : 160,
              abortSignal: signal,
            },
          }),
        REPLY_HEDGE_DELAY_MS,
        REPLY_HARD_TIMEOUT_MS
      );

      const rawText = (response.text ?? '').trim();
      let reply = rawText;
      let sentiment: DiplomaticReplySentiment = 'neutral';

      const tagMatch = rawText.match(/^(POS|NEG|NEU)\s*[:|-]\s*([\s\S]+)$/i);
      if (tagMatch) {
        const tag = tagMatch[1].toUpperCase();
        sentiment = tag === 'POS' ? 'positive' : tag === 'NEG' ? 'negative' : 'neutral';
        reply = tagMatch[2].trim();
      } else if (rawText.startsWith('{')) {
        try {
          const parsed = JSON.parse(rawText) as { reply?: string; sentiment?: string };
          if (typeof parsed.reply === 'string' && parsed.reply.trim()) {
            reply = parsed.reply.trim();
          }
          if (
            parsed.sentiment === 'positive' ||
            parsed.sentiment === 'negative' ||
            parsed.sentiment === 'neutral'
          ) {
            sentiment = parsed.sentiment;
          }
        } catch {
          // keep rawText
        }
      }

      if (!reply) {
        res.status(502).json({
          error: 'El representante extranjero no devolvió respuesta. Intenta enviar tu mensaje nuevamente.',
        });
        return;
      }

      res.json({ reply, sentiment });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // AI #2: Independent Diplomatic Arbiter & Consequence Applier
  app.post('/api/diplomacy/evaluate', async (req, res) => {
    try {
      const { context, messages } = req.body as {
        context?: DiplomaticMeetingContext;
        messages?: DiplomaticMessage[];
      };

      if (!context || !context.player || !context.target || !Array.isArray(messages)) {
        res.status(400).json({ error: 'Datos de reunión incompletos para evaluación.' });
        return;
      }

      const playerTurns = messages.filter((m) => m.role === 'player');
      if (playerTurns.length === 0) {
        res.status(400).json({ error: 'No hubo mensajes del jugador para evaluar.' });
        return;
      }

      const transcript = messages
        .slice(-30)
        .map((m) =>
          `${m.role === 'player' ? `JUGADOR (${context.player.name})` : `PAÍS IA (${context.target.name})`}: ${m.text.slice(0, 1200)}`
        )
        .join('\n');

      const ai = getGeminiClient();

      const arbiterInstruction = buildArbiterSystemInstruction(context);
      const evalContents = [
        {
          role: 'user' as const,
          parts: [
            {
              text: `Revisa la siguiente conversación diplomática completa y emite el veredicto oficial en JSON:\n\n${transcript}`,
            },
          ],
        },
      ];
      const evalSchema = {
        type: Type.OBJECT,
        properties: {
                summary: {
                  type: Type.STRING,
                  description: 'Resumen de 2 a 3 oraciones en español sobre lo ocurrido y acordado.',
                },
                diplomaticHeadline: {
                  type: Type.STRING,
                  description: 'Titular corto en español (4-9 palabras) para la crónica del juego.',
                },
                tone: {
                  type: Type.STRING,
                  description: 'Uno de: hostile, tense, neutral, friendly, historic',
                },
                relationDelta: {
                  type: Type.INTEGER,
                  description: 'Cambio de relación bilateral entre -40 y +35.',
                },
                treatyAction: {
                  type: Type.STRING,
                  description:
                    'Uno de: none, form_alliance, break_alliance, make_peace, declare_war',
                },
                moneyTransferToTarget: {
                  type: Type.INTEGER,
                  description: 'Dinero acordado que el jugador envía al país IA (0 si no aplica).',
                },
                moneyTransferToPlayer: {
                  type: Type.INTEGER,
                  description: 'Dinero acordado que el país IA entrega al jugador (0 si no aplica).',
                },
                soldiersTransferToPlayer: {
                  type: Type.INTEGER,
                  description:
                    'Soldados acordados que el país IA envía al jugador (0 si no aplica).',
                },
                soldiersTransferToTarget: {
                  type: Type.INTEGER,
                  description:
                    'Soldados acordados que el jugador envía al país IA (0 si no aplica).',
                },
                drawnTerritoryAccepted: {
                  type: Type.BOOLEAN,
                  description:
                    'true SOLO si existe un territorio dibujado en el mapa en esta reunión y ambas partes llegaron a un acuerdo firme para transferirlo (incluyendo precio si aplica).',
                },
                territoryPctToPlayer: {
                  type: Type.INTEGER,
                  description:
                    'Porcentaje de territorio (0 a 100) que el país IA acordó ceder/vender al jugador (0 si ya se usa drawnTerritoryAccepted).',
                },
                territoryPctToTarget: {
                  type: Type.INTEGER,
                  description:
                    'Porcentaje de territorio (0 a 60) que el jugador acordó ceder al país IA (0 si ya se usa drawnTerritoryAccepted).',
                },
                goldMinesToPlayer: {
                  type: Type.INTEGER,
                  description: 'Minas de oro (0 a 5) que el país IA acordó financiar/construir para el jugador.',
                },
                citiesToPlayer: {
                  type: Type.INTEGER,
                  description: 'Ciudades (0 a 5) que el país IA acordó financiar/desarrollar para el jugador.',
                },
                portsToPlayer: {
                  type: Type.INTEGER,
                  description: 'Puertos (0 a 2) que el país IA acordó construir para el jugador.',
                },
                defensesToPlayer: {
                  type: Type.INTEGER,
                  description: 'Defensas militares (0 a 4) que el país IA acordó construir para el jugador.',
                },
                barracksToPlayer: {
                  type: Type.INTEGER,
                  description: 'Cuarteles militares (0 a 3) que el país IA acordó construir para el jugador.',
                },
                antiNukesToPlayer: {
                  type: Type.INTEGER,
                  description: 'Sistemas antibombas (0 a 2) que el país IA acordó instalar para el jugador.',
                },
                truceMonthsToSet: {
                  type: Type.INTEGER,
                  description: 'Meses de tregua / pacto de no agresión acordados (0 a 24).',
                },
                targetDeclaresWarOnCountryName: {
                  type: Type.STRING,
                  description:
                    'Nombre exacto de un tercer país al que el país IA acordó declarar la guerra, o cadena vacía.',
                },
                targetMakesPeaceWithCountryName: {
                  type: Type.STRING,
                  description:
                    'Nombre exacto de un tercer país con el que el país IA acordó firmar la paz, o cadena vacía.',
                },
                targetBreaksAllianceWithCountryName: {
                  type: Type.STRING,
                  description:
                    'Nombre exacto de un aliado con el que el país IA acordó romper la alianza, o cadena vacía.',
                },
                targetLaunchesNukeOnCountryName: {
                  type: Type.STRING,
                  description:
                    'Nombre exacto de un país enemigo al que el país IA acordó lanzar una bomba nuclear, o cadena vacía.',
                },
                improveRelationsWithAlliesDelta: {
                  type: Type.INTEGER,
                  description:
                    'Cambio de relación (-15 a +15) con los aliados del país IA por respaldo o desprestigio diplomático.',
                },
                resetPlayerNukeCooldown: {
                  type: Type.BOOLEAN,
                  description: 'true si el país IA acordó cooperación nuclear para acelerar/recargar misiles del jugador.',
                },
                suppressPlayerRebellions: {
                  type: Type.BOOLEAN,
                  description: 'true si el país IA acordó enviar fuerzas de paz para reducir rebeliones del jugador.',
                },
                inciteRebellionInCountryName: {
                  type: Type.STRING,
                  description:
                    'Nombre exacto de un país activo donde el país IA acordó fomentar rebeliones, o cadena vacía.',
                },
                reasons: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Lista de 1 a 4 motivos cortos del veredicto en español.',
                },
              },
              required: [
                'summary',
                'diplomaticHeadline',
                'tone',
                'relationDelta',
                'treatyAction',
                'moneyTransferToTarget',
                'moneyTransferToPlayer',
                'soldiersTransferToPlayer',
                'soldiersTransferToTarget',
                'drawnTerritoryAccepted',
                'territoryPctToPlayer',
                'territoryPctToTarget',
                'goldMinesToPlayer',
                'citiesToPlayer',
                'portsToPlayer',
                'defensesToPlayer',
                'barracksToPlayer',
                'antiNukesToPlayer',
                'truceMonthsToSet',
                'targetDeclaresWarOnCountryName',
                'targetMakesPeaceWithCountryName',
                'targetBreaksAllianceWithCountryName',
                'targetLaunchesNukeOnCountryName',
                'improveRelationsWithAlliesDelta',
                'resetPlayerNukeCooldown',
                'suppressPlayerRebellions',
          'inciteRebellionInCountryName',
          'reasons',
        ],
      };

      const response = await raceModelsWithDeadline(
        (signal) =>
          ai.models.generateContent({
            model: EVALUATOR_MODEL,
            contents: evalContents,
            config: {
              systemInstruction: arbiterInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: evalSchema,
              abortSignal: signal,
            },
          }),
        (signal) =>
          ai.models.generateContent({
            model: FALLBACK_MODEL,
            contents: evalContents,
            config: {
              systemInstruction: arbiterInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: evalSchema,
              abortSignal: signal,
            },
          }),
        EVAL_HEDGE_DELAY_MS,
        EVAL_HARD_TIMEOUT_MS
      );

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText) as Partial<DiplomaticMeetingOutcome>;

      const allowedTones = new Set(['hostile', 'tense', 'neutral', 'friendly', 'historic']);
      const allowedTreaties = new Set([
        'none',
        'form_alliance',
        'break_alliance',
        'make_peace',
        'declare_war',
      ]);

      const clampInt = (v: unknown, min: number, max: number): number => {
        const parsedNum =
          typeof v === 'number'
            ? v
            : typeof v === 'string'
              ? Number(v.replace(/[^0-9.-]/g, ''))
              : 0;
        const n = Number.isFinite(parsedNum) ? Math.round(parsedNum) : 0;
        return Math.max(min, Math.min(max, n));
      };

      const cleanStr = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

      const outcome: DiplomaticMeetingOutcome = {
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim()
            : `La cumbre diplomática con ${context.target.name} ha concluido.`,
        diplomaticHeadline:
          typeof parsed.diplomaticHeadline === 'string' && parsed.diplomaticHeadline.trim()
            ? parsed.diplomaticHeadline.trim()
            : `Cumbre diplomática con ${context.target.name}`,
        tone:
          typeof parsed.tone === 'string' && allowedTones.has(parsed.tone)
            ? (parsed.tone as DiplomaticMeetingOutcome['tone'])
            : 'neutral',
        relationDelta: clampInt(parsed.relationDelta, -40, 35),
        treatyAction:
          typeof parsed.treatyAction === 'string' && allowedTreaties.has(parsed.treatyAction)
            ? (parsed.treatyAction as DiplomaticMeetingOutcome['treatyAction'])
            : 'none',
        moneyTransferToTarget: clampInt(parsed.moneyTransferToTarget, 0, 10_000_000),
        moneyTransferToPlayer: clampInt(parsed.moneyTransferToPlayer, 0, 10_000_000),
        soldiersTransferToPlayer: clampInt(parsed.soldiersTransferToPlayer, 0, 500_000),
        soldiersTransferToTarget: clampInt(parsed.soldiersTransferToTarget, 0, 500_000),
        drawnTerritoryAccepted: Boolean(context.territoryProposal && parsed.drawnTerritoryAccepted),
        territoryPctToPlayer: clampInt(parsed.territoryPctToPlayer, 0, 100),
        territoryPctToTarget: clampInt(parsed.territoryPctToTarget, 0, 60),
        goldMinesToPlayer: clampInt(parsed.goldMinesToPlayer, 0, 5),
        citiesToPlayer: clampInt(parsed.citiesToPlayer, 0, 5),
        portsToPlayer: clampInt(parsed.portsToPlayer, 0, 2),
        defensesToPlayer: clampInt(parsed.defensesToPlayer, 0, 4),
        barracksToPlayer: clampInt(parsed.barracksToPlayer, 0, 3),
        antiNukesToPlayer: clampInt(parsed.antiNukesToPlayer, 0, 2),
        truceMonthsToSet: clampInt(parsed.truceMonthsToSet, 0, 24),
        targetDeclaresWarOnCountryName: cleanStr(parsed.targetDeclaresWarOnCountryName),
        targetMakesPeaceWithCountryName: cleanStr(parsed.targetMakesPeaceWithCountryName),
        targetBreaksAllianceWithCountryName: cleanStr(parsed.targetBreaksAllianceWithCountryName),
        targetLaunchesNukeOnCountryName: cleanStr(parsed.targetLaunchesNukeOnCountryName),
        improveRelationsWithAlliesDelta: clampInt(parsed.improveRelationsWithAlliesDelta, -15, 15),
        resetPlayerNukeCooldown: Boolean(parsed.resetPlayerNukeCooldown),
        suppressPlayerRebellions: Boolean(parsed.suppressPlayerRebellions),
        inciteRebellionInCountryName: cleanStr(parsed.inciteRebellionInCountryName),
        reasons: Array.isArray(parsed.reasons)
          ? parsed.reasons
              .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
              .slice(0, 5)
          : [],
      };

      res.json({ outcome });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 1st AI (Multilateral Summit): 2-3 foreign leaders respond to the player AND to each other in <10s
  app.post('/api/diplomacy/multilateral-reply', async (req, res) => {
    try {
      const body = req.body as {
        context?: MultilateralSummitContext;
        messages?: MultilateralMessage[];
      };
      const context = body?.context;
      const messages = Array.isArray(body?.messages) ? body.messages : [];
      if (
        !context?.player?.name ||
        !Array.isArray(context.participants) ||
        context.participants.length < 2 ||
        context.participants.length > 4
      ) {
        res.status(400).json({ error: 'Contexto de cumbre multilateral inválido.' });
        return;
      }

      const ai = getGeminiClient();
      const participants = context.participants.slice(0, 3);
      const validIds = new Set(participants.map((p) => p.countryId));
      const participantSummary = participants
        .map(
          (p) =>
            `- [ID:${p.countryId}] ${p.name} (Relación con ${context.player.name}: ${p.relationWithPlayer}/100, Ejército: ${Math.round(p.army)}, ${p.atWarWithPlayer ? 'EN GUERRA' : p.alliedWithPlayer ? 'ALIADO' : 'PAZ'})`
        )
        .join('\n');

      const recentLines = messages
        .slice(-12)
        .map((m) => {
          const who = m.role === 'player' ? `${context.player.name} (Jugador)` : String(m.speakerName || 'Líder').slice(0, 50);
          return `${who}: ${String(m.text ?? '').trim().slice(0, 500)}`;
        })
        .join('\n');

      const sysInstruction = [
        `Simulas una Cumbre Multilateral de líderes en el juego "Países en Guerra".`,
        `Crisis / Agenda: ${String(context.crisisTitle || 'Cumbre Internacional').slice(0, 140)}`,
        `Detalle: ${String(context.crisisDescription || '').slice(0, 320)}`,
        `Jugador: ${context.player.name} (Ejército ${Math.round(context.player.army)}, $${Math.round(context.player.money)}).`,
        `Líderes presentes:\n${participantSummary}`,
        'Reglas:',
        '- Genera 2 o 3 intervenciones cortas (1-2 frases cada una) en español, directas y realistas.',
        '- Los líderes pueden responder al jugador Y discutir, apoyarse o contradecirse ENTRE SÍ.',
        '- Pueden proponer o debatir: embargos comerciales globales, tratados de no proliferación nuclear, coaliciones militares conjuntas, paz regional o ayuda financiera.',
        '- Usa exactamente el speakerCountryId numérico de los líderes presentes.',
      ].join('\n');

      const promptText =
        recentLines.length > 0
          ? `Transcripción reciente:\n${recentLines}\n\nGenera las respuestas de los líderes presentes.`
          : `La cumbre acaba de abrirse. Genera las primeras declaraciones de postura de los líderes presentes dirigiéndose a ${context.player.name} y entre ellos.`;

      const replySchema = {
        type: Type.OBJECT,
        properties: {
          replies: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                speakerCountryId: { type: Type.INTEGER },
                speakerName: { type: Type.STRING },
                sentiment: { type: Type.STRING, description: 'positive, negative o neutral' },
                text: { type: Type.STRING },
              },
              required: ['speakerCountryId', 'speakerName', 'sentiment', 'text'],
            },
          },
        },
        required: ['replies'],
      };

      const response = await raceModelsWithDeadline(
        (signal) =>
          ai.models.generateContent({
            model: FAST_REPLY_MODEL,
            contents: promptText,
            config: {
              systemInstruction: sysInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: replySchema,
              maxOutputTokens: 420,
              abortSignal: signal,
            },
          }),
        (signal) =>
          ai.models.generateContent({
            model: FALLBACK_MODEL,
            contents: promptText,
            config: {
              systemInstruction: sysInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: replySchema,
              maxOutputTokens: 420,
              abortSignal: signal,
            },
          }),
        REPLY_HEDGE_DELAY_MS,
        REPLY_HARD_TIMEOUT_MS
      );

      const raw = (response.text ?? '').trim();
      const parsed = JSON.parse(raw) as {
        replies?: Array<{
          speakerCountryId?: number;
          speakerName?: string;
          sentiment?: string;
          text?: string;
        }>;
      };

      const allowedSentiments = new Set<DiplomaticReplySentiment>(['positive', 'negative', 'neutral']);
      const cleanReplies = (Array.isArray(parsed.replies) ? parsed.replies : [])
        .slice(0, 3)
        .map((r, idx) => {
          const fallbackParticipant = participants[idx % participants.length];
          const matched =
            typeof r.speakerCountryId === 'number' && validIds.has(r.speakerCountryId)
              ? participants.find((p) => p.countryId === r.speakerCountryId) ?? fallbackParticipant
              : fallbackParticipant;
          const sent: DiplomaticReplySentiment =
            typeof r.sentiment === 'string' && allowedSentiments.has(r.sentiment as DiplomaticReplySentiment)
              ? (r.sentiment as DiplomaticReplySentiment)
              : 'neutral';
          return {
            speakerCountryId: matched.countryId,
            speakerName: matched.name,
            speakerIso2: matched.iso2,
            sentiment: sent,
            text:
              typeof r.text === 'string' && r.text.trim()
                ? r.text.trim().slice(0, 420)
                : `Desde ${matched.name} observamos esta cumbre con máxima atención.`,
          };
        });

      res.json({
        replies:
          cleanReplies.length > 0
            ? cleanReplies
            : [
                {
                  speakerCountryId: participants[0].countryId,
                  speakerName: participants[0].name,
                  speakerIso2: participants[0].iso2,
                  sentiment: 'neutral' as DiplomaticReplySentiment,
                  text: `Escuchamos la propuesta de ${context.player.name}. Debemos alcanzar una resolución conjunta.`,
                },
              ],
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2nd AI (Multilateral Diplomatic Arbiter): converts the summit debate into binding global resolutions
  app.post('/api/diplomacy/multilateral-evaluate', async (req, res) => {
    try {
      const body = req.body as {
        context?: MultilateralSummitContext;
        messages?: MultilateralMessage[];
      };
      const context = body?.context;
      const messages = Array.isArray(body?.messages) ? body.messages : [];
      if (!context?.player?.name || !Array.isArray(context.participants) || context.participants.length < 2) {
        res.status(400).json({ error: 'Faltan datos de la cumbre multilateral.' });
        return;
      }

      const ai = getGeminiClient();
      const participants = context.participants.slice(0, 3);
      const transcript = messages
        .slice(-24)
        .map((m) => `${String(m.speakerName || 'Líder').slice(0, 50)}: ${String(m.text ?? '').trim().slice(0, 500)}`)
        .join('\n');

      const arbiterPrompt = [
        'Eres la 2ª IA: Árbitro de Resoluciones de Cumbres Multilaterales de "Países en Guerra".',
        `Agenda: ${String(context.crisisTitle || '').slice(0, 140)}`,
        `Jugador: ${context.player.name}. Líderes presentes: ${participants.map((p) => p.name).join(', ')}.`,
        `Países activos disponibles: ${context.aliveCountryNames.slice(0, 195).join(', ')}.`,
        'Dictamina resoluciones reales según lo acordado en el debate:',
        '- embargoTargetCountryName + embargoMonths (0..18): si acordaron embargo comercial global contra un país agresor.',
        '- nuclearNonProliferationMonths (0..24): si acordaron congelar/prohibir armas nucleares por X meses.',
        '- coalitionTargetCountryName + coalitionMemberNames: si acordaron coalición militar armada contra un país.',
        '- relationDeltas: cambio de relación (-35..+35) con cada líder presente según el resultado.',
        '- aidToPlayerMoney (0..25000) / aidToPlayerSoldiers (0..3000): solo si acordaron enviar fondos o tropas de apoyo al jugador.',
        '- globalPeaceBetween: pares de países que acordaron firmar paz en la cumbre.',
      ].join('\n');

      const evalSchema = {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING },
          summary: { type: Type.STRING },
          tone: { type: Type.STRING },
          embargoTargetCountryName: { type: Type.STRING },
          embargoMonths: { type: Type.INTEGER },
          nuclearNonProliferationMonths: { type: Type.INTEGER },
          coalitionTargetCountryName: { type: Type.STRING },
          coalitionMemberNames: { type: Type.ARRAY, items: { type: Type.STRING } },
          relationDeltas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                countryName: { type: Type.STRING },
                delta: { type: Type.INTEGER },
              },
              required: ['countryName', 'delta'],
            },
          },
          aidToPlayerMoney: { type: Type.INTEGER },
          aidToPlayerSoldiers: { type: Type.INTEGER },
          globalPeaceBetween: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                a: { type: Type.STRING },
                b: { type: Type.STRING },
              },
              required: ['a', 'b'],
            },
          },
          reasons: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'headline',
          'summary',
          'tone',
          'embargoTargetCountryName',
          'embargoMonths',
          'nuclearNonProliferationMonths',
          'coalitionTargetCountryName',
          'coalitionMemberNames',
          'relationDeltas',
          'aidToPlayerMoney',
          'aidToPlayerSoldiers',
          'globalPeaceBetween',
          'reasons',
        ],
      };

      const response = await raceModelsWithDeadline(
        (signal) =>
          ai.models.generateContent({
            model: EVALUATOR_MODEL,
            contents: `Transcripción de la Cumbre Multilateral:\n${transcript || '(Sin mensajes)'}\n\nEmite la resolución vinculante en JSON.`,
            config: {
              systemInstruction: arbiterPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: evalSchema,
              abortSignal: signal,
            },
          }),
        (signal) =>
          ai.models.generateContent({
            model: FALLBACK_MODEL,
            contents: `Transcripción de la Cumbre Multilateral:\n${transcript || '(Sin mensajes)'}\n\nEmite la resolución vinculante en JSON.`,
            config: {
              systemInstruction: arbiterPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: evalSchema,
              abortSignal: signal,
            },
          }),
        EVAL_HEDGE_DELAY_MS,
        EVAL_HARD_TIMEOUT_MS
      );

      const parsed = JSON.parse((response.text ?? '').trim()) as Partial<MultilateralResolutionOutcome>;
      const allowedTones = new Set(['hostile', 'tense', 'neutral', 'friendly', 'historic']);
      const clamp = (v: unknown, min: number, max: number) => {
        const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
        return Math.max(min, Math.min(max, n));
      };

      const outcome: MultilateralResolutionOutcome = {
        headline:
          typeof parsed.headline === 'string' && parsed.headline.trim()
            ? parsed.headline.trim().slice(0, 120)
            : 'Resolución Conjunta de Cumbre Internacional',
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 500)
            : 'Las potencias participantes concluyeron la cumbre multilateral.',
        tone:
          typeof parsed.tone === 'string' && allowedTones.has(parsed.tone)
            ? (parsed.tone as MultilateralResolutionOutcome['tone'])
            : 'neutral',
        embargoTargetCountryName:
          typeof parsed.embargoTargetCountryName === 'string'
            ? parsed.embargoTargetCountryName.trim().slice(0, 80)
            : '',
        embargoMonths: clamp(parsed.embargoMonths, 0, 18),
        nuclearNonProliferationMonths: clamp(parsed.nuclearNonProliferationMonths, 0, 24),
        coalitionTargetCountryName:
          typeof parsed.coalitionTargetCountryName === 'string'
            ? parsed.coalitionTargetCountryName.trim().slice(0, 80)
            : '',
        coalitionMemberNames: Array.isArray(parsed.coalitionMemberNames)
          ? parsed.coalitionMemberNames
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .slice(0, 6)
          : [],
        relationDeltas: Array.isArray(parsed.relationDeltas)
          ? parsed.relationDeltas
              .filter(
                (rd): rd is { countryName: string; delta: number } =>
                  Boolean(rd && typeof rd.countryName === 'string')
              )
              .slice(0, 6)
              .map((rd) => ({
                countryName: rd.countryName.trim().slice(0, 80),
                delta: clamp(rd.delta, -35, 35),
              }))
          : [],
        aidToPlayerMoney: clamp(parsed.aidToPlayerMoney, 0, 25000),
        aidToPlayerSoldiers: clamp(parsed.aidToPlayerSoldiers, 0, 3000),
        globalPeaceBetween: Array.isArray(parsed.globalPeaceBetween)
          ? parsed.globalPeaceBetween
              .filter(
                (p): p is { a: string; b: string } =>
                  Boolean(p && typeof p.a === 'string' && typeof p.b === 'string')
              )
              .slice(0, 4)
          : [],
        reasons: Array.isArray(parsed.reasons)
          ? parsed.reasons
              .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
              .slice(0, 5)
          : [],
      };

      res.json({ outcome });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : undefined,
      },
      appType: 'spa',
    });

    if (disableHmr) {
      const noHmrViteClient = `
const sheetsMap = new Map();
let lastInsertedStyle;
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`;
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(noHmrViteClient);
      });
    }

    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Países en Guerra server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
