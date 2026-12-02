import { COUNTRIES_195, type CountrySeed } from '../data/countries195';
import {
  getCountryGenealogyTree,
  type FocusNode,
} from '../data/countryTrees';
import {
  BILATERAL_PRESETS,
  BLOC_AFFINITY,
  getCountryBloc,
} from '../data/diplomaticPresets';
import {
  HISTORICAL_EVENTS,
  type EventChoice,
  type HistoricalEventTemplate,
} from '../data/historicalEvents';
import {
  WW2_INITIAL_ALLIANCES_1939,
  WW2_INITIAL_TRUCES_1939,
  WW2_INITIAL_WARS_1939,
  WW2_KEY_RELATIONS_1939,
  buildWw2OwnerGridAndCounts,
  getWw2CountryConfigById,
  isWw2PlayableCountryId,
} from '../data/ww2Scenario1939';
import {
  MAP_H,
  MAP_W,
  TERRAIN_DESERT,
  TERRAIN_JUNGLE,
  TERRAIN_MOUNTAINS,
  TERRAIN_PLAINS,
  TOTAL_PIXELS,
  buildWorldMapData,
  type WorldMapData,
} from './mapRasterizer';
import {
  MAX_TIMELAPSE_FRAMES,
  downsampleOwnerGrid,
  type TimelapseEmpireStat,
  type TimelapseFrame,
} from './timelapseStore';
import { soundEngine } from './soundEngine';
import type {
  AppliedMeetingResult,
  AppliedMultilateralResult,
  DiplomaticMeetingOutcome,
  DrawnTerritoryTransferPayload,
  MultilateralCrisisType,
  MultilateralParticipantSnapshot,
  MultilateralResolutionOutcome,
} from '../types/diplomacy';

export const MIN_MEETING_RELATION = 20;

export const N_COUNTRIES = COUNTRIES_195.length; // 195

export const TREATY_WAR = 1;
export const TREATY_ALLIANCE = 2;

export type MapMode = 'political' | 'diplomatic' | 'terrain';
export type AiDoctrine = 'expansionist' | 'diplomatic';
export type MilitaryDoctrine = 'none' | 'blitzkrieg' | 'fortress' | 'naval_hegemony';
export type EspionageOpType = 'intel' | 'fund_rebels' | 'sabotage_antinuke';

export interface MilitaryDoctrineInfo {
  id: Exclude<MilitaryDoctrine, 'none'>;
  name: string;
  tagline: string;
  bonuses: string[];
  accent: 'amber' | 'emerald' | 'sky';
}

export const MILITARY_DOCTRINES: MilitaryDoctrineInfo[] = [
  {
    id: 'blitzkrieg',
    name: 'Guerra Relámpago',
    tagline: 'Rupturas veloces en llanuras y asaltos blindados desde cuarteles.',
    bonuses: [
      '+35% velocidad de conquista en llanuras y cerca de Cuarteles',
      '+12% potencia ofensiva en batallas fronterizas',
      '-20% resistencia enemiga en desiertos y planicies',
    ],
    accent: 'amber',
  },
  {
    id: 'fortress',
    name: 'Fortaleza Inexpugnable',
    tagline: 'Defensa total aprovechando montañas, selvas y líneas fortificadas.',
    bonuses: [
      '+20% defensa nacional permanente',
      '+35% resistencia extra en montañas, selvas y zonas fortificadas',
      '-25% bajas propias en combates fronterizos',
    ],
    accent: 'emerald',
  },
  {
    id: 'naval_hegemony',
    name: 'Hegemonía Naval',
    tagline: 'Dominio marítimo, rutas comerciales lucrativas y bloqueos asfixiantes.',
    bonuses: [
      '+22% ingresos por ruta comercial marítima (máx. +88%)',
      '-35% costo al construir Puertos Navales',
      '+40% velocidad de desembarcos anfibios y bloqueo naval automático',
    ],
    accent: 'sky',
  },
];

export interface MaritimeTradeRoute {
  fromId: number;
  toId: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  blocked: boolean;
  blockedById?: number;
}

export interface PendingMultilateralCrisis {
  id: number;
  type: MultilateralCrisisType;
  title: string;
  description: string;
  instigatorId: number;
  participantIds: number[]; // 2..3 AI leaders invited alongside player
}

export interface PortCoord {
  x: number;
  y: number;
  nx: number; // outward ocean normal X
  ny: number; // outward ocean normal Y
}

export interface DefenseCoord {
  x: number;
  y: number;
  radius: number;
}

export interface NukeStrikeRecord {
  id: number;
  x: number;
  y: number;
  radius: number;
  totalDays: number;
}

export interface NukeInterceptRecord {
  id: number;
  defenderId: number;
  attackerId: number;
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
  totalDays: number;
}

export interface CountryState {
  id: number;
  seed: CountrySeed;
  alive: boolean;
  pixels: number;
  initialPixels: number;
  capitalX: number;
  capitalY: number;
  capitalLostPenaltyDone: boolean;
  money: number;
  netIncome: number;
  monthlyIncomeBonus: number;
  army: number;
  goldMines: number;
  cities: number;
  goldMinePurchases: number;
  cityPurchases: number;
  goldMinesBuiltThisMonth: number;
  citiesBuiltThisMonth: number;
  ports: PortCoord[];
  defenses: DefenseCoord[];
  antiNukes: DefenseCoord[];
  barracks: DefenseCoord[];
  aggressiveExpansion: number;
  aiDoctrine: AiDoctrine;
  color: [number, number, number];
  bboxMinX: number;
  bboxMaxX: number;
  bboxMinY: number;
  bboxMaxY: number;
  annexedById: number | null;
  customName: string | null;
  completedFocusIds: string[];
  focusIncomeBonus: number;
  focusArmyCapBonus: number;
  focusDefenseBonus: number;
  nukeCooldownDays: number;
  lastNukeStrike: NukeStrikeRecord | null;
  rebelUnrest: number; // 0..100 acumulado mientras está anexado
  militaryDoctrine?: MilitaryDoctrine;
  antiNukeSabotagedUntilDay?: number;
  embargoUntilDay?: number;
  emergencyStandSecondsLeft?: number;
  emergencyStandCooldownSeconds?: number;
}

export interface BattleParticle {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  life: number;
  maxLife: number;
}

export interface NavalInvasion {
  id: number;
  attackerId: number;
  defenderId: number;
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
  progress: number; // 0..100
}

export interface ChronicleEntry {
  id: number;
  dateLabel: string;
  type: 'war' | 'peace' | 'alliance' | 'event' | 'annex' | 'capital';
  text: string;
  focusCountryId?: number;
}

export interface PendingDiplomaticProposal {
  id: number;
  fromId: number;
  type: 'alliance' | 'peace';
}

export interface ActiveEventModal {
  template: HistoricalEventTemplate;
  dateLabel: string;
}

export interface PlayerHistoryPoint {
  label: string;
  dateLabel: string;
  elapsedSeconds: number;
  money: number;
  netIncome: number;
  army: number;
  km2: number;
}

export interface HumanPlayerSlot {
  uid: string;
  displayName: string;
  photoUrl?: string;
  countryId: number;
  rebelMoney: number;
  rebelArmy: number;
}

export interface HumanDiplomaticOffer {
  id: number;
  fromCountryId: number;
  toCountryId: number;
  type: 'alliance' | 'peace' | 'alliance_help';
}

export type GameDifficulty = 'normal' | 'hard' | 'ww2';

export interface SimulationState {
  playerId: number;
  difficulty: GameDifficulty;
  isMultiplayer: boolean;
  winnerCountryId: number | null;
  humanPlayers: Record<number, HumanPlayerSlot>;
  diplomaticOffers: HumanDiplomaticOffer[];
  day: number; // 1..30
  month: number; // 1..12
  year: number; // 2026+
  totalDays: number;
  elapsedSeconds: number;
  globalStability: number; // 0..100
  globalTension: number; // 0..100
  countries: CountryState[];
  ownerGrid: Int16Array;
  mapData: WorldMapData;
  relations: Uint8Array; // N*N: 1..100
  treaties: Uint8Array; // N*N bitmask (WAR, ALLIANCE)
  truceMonths: Int16Array; // N*N
  wars: Array<{ a: number; b: number; startTotalDays: number }>;
  invasions: NavalInvasion[];
  nukeIntercepts: NukeInterceptRecord[];
  particles: BattleParticle[];
  chronicle: ChronicleEntry[];
  playerHistory: PlayerHistoryPoint[];
  activeEvent: ActiveEventModal | null;
  pendingProposal: PendingDiplomaticProposal | null;
  outcome: 'none' | 'victory' | 'defeat';
  sandboxAfterVictory: boolean;
  dirtyPixels: boolean;
  nextEventDay: number;
  nextIdCounter: number;
  aiCursor: number;
  lastAiWarMonth: number;
  tradeRoutes: MaritimeTradeRoute[];
  navalBlockades: Array<{ attackerId: number; targetId: number }>;
  intelRevealedUntilDay: Record<number, number>;
  espionageCooldownUntilDay: Record<number, number>;
  nuclearNonProliferationUntilDay: number;
  pendingMultilateralCrisis: PendingMultilateralCrisis | null;
  triggeredCrisisKeys: string[];
  timelapseFrames: TimelapseFrame[];
  adminInfiniteMoney?: boolean;
  adminInfiniteArmy?: boolean;
  adminNoNukeCooldown?: boolean;
}

const MONTH_NAMES = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
  'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
];

export const GOLD_MINE_COST = 120;
export const GOLD_MINE_PRICE_STEP = 30;
export const GOLD_MINE_INCOME = 2; // +$2 cada segundo
export const HARD_GOLD_MINE_COST = 200;
export const HARD_GOLD_MINE_PRICE_STEP = 50;
export const HARD_GOLD_MINE_INCOME = 50; // +$50 cada segundo en Modo Difícil
export const CITY_COST = 180;
export const CITY_PRICE_STEP = 45;
export const CITY_INCOME = 3; // +$3 cada segundo (+120 capacidad militar)
export const HARD_CITY_COST = 500;
export const HARD_CITY_PRICE_STEP = 100;
export const HARD_CITY_INCOME = 100; // +$100 cada segundo en Modo Difícil
export const HARD_CITY_ARMY_CAP_BONUS = 450;
export const PORT_COST = 150;
export const ARMY_RECRUIT_COST = 100;
export const ARMY_RECRUIT_AMOUNT = 25;
export const HARD_ARMY_RECRUIT_COST = 100;
export const HARD_ARMY_RECRUIT_AMOUNT = 50;
export const HARD_AI_ARMY_PER_SECOND = 50;
export const HARD_PLAYER_ARMY_PER_SECOND = 25;
export const GIFT_MONEY_PER_REL = 1000;
export const HARD_GIFT_MONEY_PER_REL = 1000;
export const ALLIANCE_REL_THRESHOLD = 70; // escala 1..100
export const HARD_ALLIANCE_REL_THRESHOLD = 82;
export const MAX_WAR_DAYS = 3 * 12 * 30; // 3 años máximos por guerra (1080 días)
export const MIN_INITIAL_ARMY = 350;
export const MAX_INITIAL_ARMY = 1400;
export const HARD_MIN_INITIAL_ARMY = 5000;
export const HARD_MAX_INITIAL_ARMY = 20000;
export const MONTHLY_INCOME_GROWTH = 1; // +$1/seg acumulado cada año (máx. +10)
export const MAX_MONTHLY_INCOME_BONUS = 10;
export const MAX_GOLD_MINES_PER_MONTH = 1;
export const MAX_CITIES_PER_MONTH = 2;
export const MAX_GOLD_MINES_TOTAL = 40;
export const MAX_CITIES_TOTAL = 50;
export const DEFENSE_COST = 120;
export const DEFENSE_RADIUS = 24; // radio de alcance en el mapa
export const DEFENSE_BONUS_PCT = 10; // +10% defensa del país por cada defensa
export const ANTI_NUKE_COST = 10000;
export const HARD_ANTI_NUKE_COST = 20000;
export const ANTI_NUKE_RADIUS = 36; // radar más grande que la defensa (360 km vs 240 km)
export const BARRACKS_COST = 1000;
export const HARD_BARRACKS_COST = 5000;
export const BARRACKS_ARMY_CAP_BONUS = 500; // +500 capacidad militar por cada Cuartel Militar
export const BARRACKS_RADIUS = Math.round(ANTI_NUKE_RADIUS * 1.5); // 54 (540 km: 50% más grande que el Antibombas)
export const BARRACKS_REBELLION_REDUCTION = 0.5; // -50% rebeldía solo en la zona cubierta por el cuartel
export const NUKE_COST = 30000;
export const AI_NUKE_COST = 10000;
export const NUKE_RADIUS = 19; // un poco menos radio que la defensa (24 -> 19)
export const NUKE_COOLDOWN_DAYS = 90; // 3 meses de recarga entre lanzamientos
export const NUKE_FALLOUT_DAYS = 60; // 2 meses de zona irradiada visible
export const REBEL_RECRUIT_COST = 100;
export const REBEL_RECRUIT_AMOUNT = 35;
export const REBEL_INCOME_PER_SECOND = 60;
export const SUPPRESS_REBELLION_COST = 150;
export const SUPPRESS_REBELLION_REDUCTION = 45;

export function isHumanCountry(sim: SimulationState, countryId: number): boolean {
  return Boolean(sim.humanPlayers[countryId]);
}

export function getNukeCost(sim: SimulationState, countryId: number): number {
  const isPlayer = countryId === sim.playerId || isHumanCountry(sim, countryId);
  return isPlayer ? NUKE_COST : AI_NUKE_COST;
}

export function getAntiNukeCost(difficulty: GameDifficulty = 'normal'): number {
  return difficulty === 'hard' ? HARD_ANTI_NUKE_COST : ANTI_NUKE_COST;
}

export function getBarracksCost(difficulty: GameDifficulty = 'normal'): number {
  return difficulty === 'hard' ? HARD_BARRACKS_COST : BARRACKS_COST;
}

export function getGoldMineIncome(difficulty: GameDifficulty = 'normal'): number {
  return difficulty === 'hard' ? HARD_GOLD_MINE_INCOME : GOLD_MINE_INCOME;
}

export function getCityIncome(difficulty: GameDifficulty = 'normal'): number {
  return difficulty === 'hard' ? HARD_CITY_INCOME : CITY_INCOME;
}

export function getCityArmyCapBonus(difficulty: GameDifficulty = 'normal'): number {
  return difficulty === 'hard' ? HARD_CITY_ARMY_CAP_BONUS : 120;
}

export function getArmyRecruitCost(difficulty: GameDifficulty = 'normal'): number {
  return difficulty === 'hard' ? HARD_ARMY_RECRUIT_COST : ARMY_RECRUIT_COST;
}

export function getArmyRecruitAmount(difficulty: GameDifficulty = 'normal'): number {
  return difficulty === 'hard' ? HARD_ARMY_RECRUIT_AMOUNT : ARMY_RECRUIT_AMOUNT;
}

export function getAllianceRelThreshold(difficulty: GameDifficulty = 'normal'): number {
  return difficulty === 'hard' ? HARD_ALLIANCE_REL_THRESHOLD : ALLIANCE_REL_THRESHOLD;
}

export function getGiftMoneyPerRel(difficulty: GameDifficulty = 'normal'): number {
  return difficulty === 'hard' ? HARD_GIFT_MONEY_PER_REL : GIFT_MONEY_PER_REL;
}

export function computeInitialMoney(
  seedGdp: number,
  seedMilitary: number,
  difficulty: GameDifficulty = 'normal'
): number {
  if (difficulty === 'hard') {
    return Math.round(900 + Math.sqrt(Math.max(0, seedGdp)) * 22 + seedMilitary * 7);
  }
  return Math.round(100 + Math.sqrt(Math.max(0, seedGdp)) * 3.0 + seedMilitary * 0.65);
}

export function computeInitialArmy(
  seedMilitary: number,
  difficulty: GameDifficulty = 'normal'
): number {
  const t = Math.max(0, Math.min(1, (seedMilitary - 1) / (240 - 1)));
  if (difficulty === 'hard') {
    return Math.round(HARD_MIN_INITIAL_ARMY + t * (HARD_MAX_INITIAL_ARMY - HARD_MIN_INITIAL_ARMY));
  }
  return Math.round(MIN_INITIAL_ARMY + t * (MAX_INITIAL_ARMY - MIN_INITIAL_ARMY));
}

export function getInitialCountryPreviewStats(
  seed: CountrySeed,
  difficulty: GameDifficulty,
  ww2PixelCount?: number
): { money: number; army: number; displayName: string; pixels?: number } {
  if (difficulty === 'ww2') {
    const cfg = getWw2CountryConfigById(seed.id);
    if (cfg) {
      return {
        money: cfg.startMoney,
        army: cfg.startArmy,
        displayName: cfg.historicalName,
        ...(typeof ww2PixelCount === 'number' ? { pixels: ww2PixelCount } : {}),
      };
    }
    return {
      money: Math.round(computeInitialMoney(seed.gdp, seed.military, 'normal') * 0.6),
      army: Math.round(computeInitialArmy(seed.military, 'normal') * 0.45),
      displayName: seed.name,
      ...(typeof ww2PixelCount === 'number' ? { pixels: ww2PixelCount } : {}),
    };
  }
  return {
    money: computeInitialMoney(seed.gdp, seed.military, difficulty),
    army: computeInitialArmy(seed.military, difficulty),
    displayName: seed.name,
  };
}

export function getCountryName(c: CountryState | undefined | null): string {
  if (!c) return 'País';
  return c.customName && c.customName.trim().length > 0 ? c.customName : c.seed.name;
}

export function getArmyCap(c: CountryState, difficulty: GameDifficulty = 'normal'): number {
  if (difficulty === 'hard') {
    return Math.round(
      18000 +
        c.cities * HARD_CITY_ARMY_CAP_BONUS +
        (c.barracks?.length ?? 0) * BARRACKS_ARMY_CAP_BONUS +
        Math.sqrt(Math.max(1, c.pixels)) * 480 +
        (c.focusArmyCapBonus ?? 0) * 3
    );
  }
  return Math.round(
    900 +
      c.cities * 120 +
      (c.barracks?.length ?? 0) * BARRACKS_ARMY_CAP_BONUS +
      Math.sqrt(Math.max(1, c.pixels)) * 135 +
      (c.focusArmyCapBonus ?? 0)
  );
}

export function getMoneyCap(c: CountryState, difficulty: GameDifficulty = 'normal'): number {
  if (difficulty === 'hard') {
    return Math.round(160000 + c.cities * 8000 + Math.sqrt(Math.max(1, c.pixels)) * 3500);
  }
  return Math.round(35000 + c.cities * 2200 + Math.sqrt(Math.max(1, c.pixels)) * 1200);
}

export function getGoldMineCost(c: CountryState, difficulty: GameDifficulty = 'normal'): number {
  if (difficulty === 'hard') {
    return HARD_GOLD_MINE_COST + c.goldMinePurchases * HARD_GOLD_MINE_PRICE_STEP;
  }
  return GOLD_MINE_COST + c.goldMinePurchases * GOLD_MINE_PRICE_STEP;
}

export function getCityCost(c: CountryState, difficulty: GameDifficulty = 'normal'): number {
  if (difficulty === 'hard') {
    return HARD_CITY_COST + c.cityPurchases * HARD_CITY_PRICE_STEP;
  }
  return CITY_COST + c.cityPurchases * CITY_PRICE_STEP;
}

export function getCountryDefensePct(c: CountryState): number {
  const doctrineBonus = c.militaryDoctrine === 'fortress' ? 20 : 0;
  return Math.min(160, c.defenses.length * DEFENSE_BONUS_PCT + (c.focusDefenseBonus ?? 0) + doctrineBonus);
}

export function getPortCost(c: CountryState): number {
  return c.militaryDoctrine === 'naval_hegemony' ? Math.round(PORT_COST * 0.65) : PORT_COST;
}

export function isPixelProtectedByDefense(c: CountryState, px: number, py: number): boolean {
  for (const d of c.defenses) {
    const dx = px - d.x;
    const dy = py - d.y;
    if (dx * dx + dy * dy <= d.radius * d.radius) {
      return true;
    }
  }
  return false;
}

export function isPixelNearBarracks(c: CountryState, px: number, py: number): boolean {
  for (const b of c.barracks) {
    const dx = px - b.x;
    const dy = py - b.y;
    if (dx * dx + dy * dy <= b.radius * b.radius) {
      return true;
    }
  }
  return false;
}

export function getTerrainName(terrainCode: number): string {
  if (terrainCode === TERRAIN_MOUNTAINS) return 'Montañas';
  if (terrainCode === TERRAIN_JUNGLE) return 'Selva / Bosque';
  if (terrainCode === TERRAIN_DESERT) return 'Desierto';
  return 'Llanuras';
}

export function getCountryDominantTerrain(sim: SimulationState, countryId: number): {
  code: number;
  label: string;
  mountainsPct: number;
  junglePct: number;
  plainsPct: number;
  desertPct: number;
} {
  const c = sim.countries[countryId];
  if (!c || !c.alive) {
    return { code: TERRAIN_PLAINS, label: 'Llanuras', mountainsPct: 0, junglePct: 0, plainsPct: 100, desertPct: 0 };
  }
  const counts = [0, 0, 0, 0, 0];
  let total = 0;
  const { ownerGrid, mapData } = sim;
  const { terrainType } = mapData;
  const stepY = Math.max(1, Math.floor((c.bboxMaxY - c.bboxMinY) / 36));
  const stepX = Math.max(1, Math.floor((c.bboxMaxX - c.bboxMinX) / 48));
  for (let y = c.bboxMinY; y <= c.bboxMaxY; y += stepY) {
    const row = y * MAP_W;
    for (let x = c.bboxMinX; x <= c.bboxMaxX; x += stepX) {
      if (ownerGrid[row + x] === countryId) {
        const t = terrainType[row + x] || TERRAIN_PLAINS;
        counts[t]++;
        total++;
      }
    }
  }
  if (total === 0) {
    const capT = terrainType[c.capitalY * MAP_W + c.capitalX] || TERRAIN_PLAINS;
    return { code: capT, label: getTerrainName(capT), mountainsPct: capT === 2 ? 100 : 0, junglePct: capT === 3 ? 100 : 0, plainsPct: capT === 1 ? 100 : 0, desertPct: capT === 4 ? 100 : 0 };
  }
  let bestCode = TERRAIN_PLAINS;
  let bestCount = counts[TERRAIN_PLAINS];
  for (const code of [TERRAIN_MOUNTAINS, TERRAIN_JUNGLE, TERRAIN_DESERT]) {
    if (counts[code] > bestCount) {
      bestCount = counts[code];
      bestCode = code;
    }
  }
  return {
    code: bestCode,
    label: getTerrainName(bestCode),
    plainsPct: Math.round((counts[TERRAIN_PLAINS] / total) * 100),
    mountainsPct: Math.round((counts[TERRAIN_MOUNTAINS] / total) * 100),
    junglePct: Math.round((counts[TERRAIN_JUNGLE] / total) * 100),
    desertPct: Math.round((counts[TERRAIN_DESERT] / total) * 100),
  };
}

export function formatDate(month: number, year: number): string {
  return `${MONTH_NAMES[(month - 1) % 12]} ${year}`;
}

export function formatFullDate(day: number, month: number, year: number): string {
  return `${String(day).padStart(2, '0')} ${MONTH_NAMES[(month - 1) % 12]} ${year}`;
}

function idxPair(a: number, b: number): number {
  return a * N_COUNTRIES + b;
}

export function getRelation(sim: SimulationState, a: number, b: number): number {
  return sim.relations[idxPair(a, b)];
}

export function setRelation(sim: SimulationState, a: number, b: number, val: number) {
  const clamped = Math.max(1, Math.min(100, Math.round(val)));
  sim.relations[idxPair(a, b)] = clamped;
  sim.relations[idxPair(b, a)] = clamped;
}

export function addRelation(sim: SimulationState, a: number, b: number, delta: number) {
  setRelation(sim, a, b, getRelation(sim, a, b) + delta);
}

export function hasTreaty(sim: SimulationState, a: number, b: number, flag: number): boolean {
  return (sim.treaties[idxPair(a, b)] & flag) !== 0;
}

export function setTreatyFlag(sim: SimulationState, a: number, b: number, flag: number, active: boolean) {
  const p1 = idxPair(a, b);
  const p2 = idxPair(b, a);
  if (active) {
    sim.treaties[p1] |= flag;
    sim.treaties[p2] |= flag;
  } else {
    sim.treaties[p1] &= ~flag;
    sim.treaties[p2] &= ~flag;
  }
}

export function getAllies(sim: SimulationState, id: number): number[] {
  const res: number[] = [];
  for (let i = 0; i < N_COUNTRIES; i++) {
    if (i !== id && sim.countries[i].alive && hasTreaty(sim, id, i, TREATY_ALLIANCE)) {
      res.push(i);
    }
  }
  return res;
}

export function getEnemies(sim: SimulationState, id: number): number[] {
  const res: number[] = [];
  for (let i = 0; i < N_COUNTRIES; i++) {
    if (i !== id && sim.countries[i].alive && hasTreaty(sim, id, i, TREATY_WAR)) {
      res.push(i);
    }
  }
  return res;
}

export function getTopRelations(
  sim: SimulationState,
  id: number,
  kind: 'good' | 'bad',
  limit = 6
): Array<{ id: number; rel: number }> {
  const list: Array<{ id: number; rel: number }> = [];
  for (let i = 0; i < N_COUNTRIES; i++) {
    if (i === id || !sim.countries[i].alive) continue;
    const rel = getRelation(sim, id, i);
    if (kind === 'good' ? rel >= 65 : rel <= 35) {
      list.push({ id: i, rel });
    }
  }
  list.sort((a, b) => (kind === 'good' ? b.rel - a.rel : a.rel - b.rel));
  return list.slice(0, limit);
}

export function pushChronicle(
  sim: SimulationState,
  type: ChronicleEntry['type'],
  text: string,
  focusCountryId?: number
) {
  const entry: ChronicleEntry = {
    id: sim.nextIdCounter++,
    dateLabel: formatDate(sim.month, sim.year),
    type,
    text,
  };
  if (typeof focusCountryId === 'number' && Number.isFinite(focusCountryId)) {
    entry.focusCountryId = focusCountryId;
  }
  sim.chronicle = [entry, ...sim.chronicle.slice(0, 69)];
}

export function getCoastalCandidates(sim: SimulationState, countryId: number): PortCoord[] {
  const { ownerGrid } = sim;
  const c = sim.countries[countryId];
  const minX = Math.max(1, c.bboxMinX);
  const maxX = Math.min(MAP_W - 2, c.bboxMaxX);
  const minY = Math.max(1, c.bboxMinY);
  const maxY = Math.min(MAP_H - 2, c.bboxMaxY);
  const coords: PortCoord[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = y * MAP_W + x;
      if (ownerGrid[idx] !== countryId) continue;
      let nx = 0;
      let ny = 0;
      if (ownerGrid[idx - 1] === -1) nx -= 1;
      if (ownerGrid[idx + 1] === -1) nx += 1;
      if (ownerGrid[idx - MAP_W] === -1) ny -= 1;
      if (ownerGrid[idx + MAP_W] === -1) ny += 1;
      if (nx !== 0 || ny !== 0) {
        const len = Math.hypot(nx, ny) || 1;
        coords.push({ x, y, nx: nx / len, ny: ny / len });
      }
    }
  }
  return coords;
}

export function hasCoast(sim: SimulationState, countryId: number): boolean {
  const { ownerGrid } = sim;
  const c = sim.countries[countryId];
  const minX = Math.max(1, c.bboxMinX);
  const maxX = Math.min(MAP_W - 2, c.bboxMaxX);
  const minY = Math.max(1, c.bboxMinY);
  const maxY = Math.min(MAP_H - 2, c.bboxMaxY);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = y * MAP_W + x;
      if (ownerGrid[idx] !== countryId) continue;
      if (
        ownerGrid[idx - 1] === -1 ||
        ownerGrid[idx + 1] === -1 ||
        ownerGrid[idx - MAP_W] === -1 ||
        ownerGrid[idx + MAP_W] === -1
      ) {
        return true;
      }
    }
  }
  return false;
}

function getDirectionalPort(
  sim: SimulationState,
  attackerId: number,
  targetId: number
): PortCoord | null {
  const att = sim.countries[attackerId];
  const def = sim.countries[targetId];
  if (att.ports.length === 0) return null;

  const dx = def.capitalX - att.capitalX;
  const dy = def.capitalY - att.capitalY;
  const dist = Math.hypot(dx, dy) || 1;
  const dirX = dx / dist;
  const dirY = dy / dist;

  let bestPort: PortCoord | null = null;
  let bestDot = -2;
  for (const p of att.ports) {
    const dot = p.nx * dirX + p.ny * dirY;
    if (dot > bestDot) {
      bestDot = dot;
      bestPort = p;
    }
  }

  // If the nation is small/single-coast (few coastal candidates), any port works;
  // for multi-coast continental nations, require a port pointing generally toward the target direction
  if (bestDot >= -0.35 || att.pixels <= 560) {
    return bestPort;
  }
  return null;
}

export function canReachToAttack(
  sim: SimulationState,
  attackerId: number,
  defenderId: number
): { ok: boolean; viaSea: boolean; reason?: string } {
  if (sim.mapData.landNeighbors[attackerId].has(defenderId)) {
    return { ok: true, viaSea: false };
  }
  const att = sim.countries[attackerId];
  if (att.ports.length === 0) {
    return {
      ok: false,
      viaSea: true,
      reason: 'Necesitas construir un Puerto en tu costa para atacar por mar en esa dirección.',
    };
  }
  const dirPort = getDirectionalPort(sim, attackerId, defenderId);
  if (!dirPort) {
    return {
      ok: false,
      viaSea: true,
      reason: `Necesitas un Puerto orientado hacia la dirección de ${getCountryName(sim.countries[defenderId])}.`,
    };
  }
  return { ok: true, viaSea: true };
}

export interface CreateSimulationOptions {
  difficulty?: GameDifficulty;
  isMultiplayer?: boolean;
  humanSlots?: Array<{
    uid: string;
    displayName: string;
    photoUrl?: string;
    countryId: number;
  }>;
}

export function createSimulation(
  playerId: number,
  options?: CreateSimulationOptions
): SimulationState {
  const difficulty: GameDifficulty = options?.isMultiplayer ? 'normal' : (options?.difficulty ?? 'normal');
  const isHard = difficulty === 'hard';
  const isWw2 = difficulty === 'ww2';
  const baseMapData = buildWorldMapData();
  const mapData: WorldMapData = {
    ...baseMapData,
    landNeighbors: baseMapData.landNeighbors.map((s) => new Set(s)),
    navalNeighbors: baseMapData.navalNeighbors.map((s) => new Set(s)),
  };

  let ownerGrid: Int16Array;
  let startingPixelCounts: Int32Array;
  if (isWw2) {
    const ww2Map = buildWw2OwnerGridAndCounts(baseMapData);
    ownerGrid = ww2Map.ownerGrid;
    startingPixelCounts = ww2Map.pixelCounts;
    for (let i = 0; i < N_COUNTRIES; i++) {
      mapData.landNeighbors[i].clear();
    }
    for (let y = 0; y < MAP_H; y++) {
      const row = y * MAP_W;
      for (let x = 0; x < MAP_W; x++) {
        const id = ownerGrid[row + x];
        if (id < 0) continue;
        if (x + 1 < MAP_W) {
          const r = ownerGrid[row + x + 1];
          if (r >= 0 && r !== id) {
            mapData.landNeighbors[id].add(r);
            mapData.landNeighbors[r].add(id);
          }
        }
        if (y + 1 < MAP_H) {
          const d = ownerGrid[row + x + MAP_W];
          if (d >= 0 && d !== id) {
            mapData.landNeighbors[id].add(d);
            mapData.landNeighbors[d].add(id);
          }
        }
      }
    }
  } else {
    ownerGrid = new Int16Array(baseMapData.ownerGrid);
    startingPixelCounts = baseMapData.initialPixelCounts;
  }

  const countries: CountryState[] = COUNTRIES_195.map((seed) => {
    const px = startingPixelCounts[seed.id];
    const ww2Cfg = isWw2 ? getWw2CountryConfigById(seed.id) : undefined;
    const baseMoney = computeInitialMoney(seed.gdp, seed.military, difficulty);
    const startMoney = isWw2
      ? ww2Cfg
        ? ww2Cfg.startMoney
        : Math.round(baseMoney * 0.6)
      : isHard && seed.id !== playerId
        ? Math.round(baseMoney * 1.25)
        : baseMoney;
    const startArmy = isWw2
      ? ww2Cfg
        ? ww2Cfg.startArmy
        : px > 0
          ? Math.round(computeInitialArmy(seed.military, 'normal') * 0.45)
          : 0
      : computeInitialArmy(seed.military, difficulty);
    const startGoldMines = isWw2
      ? ww2Cfg
        ? ww2Cfg.startGoldMines
        : px > 0
          ? Math.max(1, Math.min(2, Math.round(Math.sqrt(seed.gdp) / 36)))
          : 0
      : Math.max(1, Math.min(5, Math.round(Math.sqrt(seed.gdp) / 28) + 1));
    const startCities = isWw2
      ? ww2Cfg
        ? ww2Cfg.startCities
        : px > 0
          ? Math.max(1, Math.min(2, Math.round(Math.sqrt(seed.popM) / 4.2)))
          : 0
      : Math.max(1, Math.min(6, Math.round(Math.sqrt(seed.popM) / 3.0) + 1));

    return {
      id: seed.id,
      seed,
      alive: px > 0,
      pixels: px,
      initialPixels: Math.max(1, px),
      capitalX: mapData.capitalX[seed.id],
      capitalY: mapData.capitalY[seed.id],
      capitalLostPenaltyDone: false,
      money: px > 0 ? startMoney : 0,
      netIncome: 0,
      monthlyIncomeBonus: 0,
      army: px > 0 ? startArmy : 0,
      goldMines: startGoldMines,
      cities: startCities,
      goldMinePurchases: 0,
      cityPurchases: 0,
      goldMinesBuiltThisMonth: 0,
      citiesBuiltThisMonth: 0,
      ports: [],
      defenses: [],
      antiNukes: [],
      barracks: [],
      aggressiveExpansion: 0,
      aiDoctrine: isWw2
        ? ww2Cfg
          ? ww2Cfg.aiDoctrine
          : 'diplomatic'
        : isHard
          ? seed.id % 5 === 0
            ? 'diplomatic'
            : 'expansionist'
          : seed.military >= 65 && seed.id % 3 !== 0
            ? 'expansionist'
            : 'diplomatic',
      color: mapData.countryColors[seed.id],
      bboxMinX: MAP_W - 1,
      bboxMaxX: 0,
      bboxMinY: MAP_H - 1,
      bboxMaxY: 0,
      annexedById: null,
      customName: ww2Cfg ? ww2Cfg.historicalName : null,
      completedFocusIds: [],
      focusIncomeBonus: 0,
      focusArmyCapBonus: 0,
      focusDefenseBonus: 0,
      nukeCooldownDays: 0,
      lastNukeStrike: null,
      rebelUnrest: 0,
      militaryDoctrine: ww2Cfg ? ww2Cfg.doctrine : 'none',
      antiNukeSabotagedUntilDay: 0,
      embargoUntilDay: 0,
    };
  });

  for (let y = 0; y < MAP_H; y++) {
    const row = y * MAP_W;
    for (let x = 0; x < MAP_W; x++) {
      const id = ownerGrid[row + x];
      if (id >= 0) {
        const c = countries[id];
        if (x < c.bboxMinX) c.bboxMinX = x;
        if (x > c.bboxMaxX) c.bboxMaxX = x;
        if (y < c.bboxMinY) c.bboxMinY = y;
        if (y > c.bboxMaxY) c.bboxMaxY = y;
      }
    }
  }

  const relations = new Uint8Array(N_COUNTRIES * N_COUNTRIES);
  const treaties = new Uint8Array(N_COUNTRIES * N_COUNTRIES);
  const truceMonths = new Int16Array(N_COUNTRIES * N_COUNTRIES);
  const iso2ToId = new Map<string, number>(COUNTRIES_195.map((c) => [c.iso2, c.id]));

  if (isWw2) {
    relations.fill(54);
    for (let i = 0; i < N_COUNTRIES; i++) {
      const cfgI = getWw2CountryConfigById(i);
      if (!cfgI) continue;
      for (let j = i + 1; j < N_COUNTRIES; j++) {
        const cfgJ = getWw2CountryConfigById(j);
        if (!cfgJ) continue;
        let val = 50;
        if (cfgI.faction === cfgJ.faction && cfgI.faction !== 'neutral_key') {
          val = 76;
        } else if (
          (cfgI.faction === 'axis' && cfgJ.faction === 'allies') ||
          (cfgI.faction === 'allies' && cfgJ.faction === 'axis')
        ) {
          val = 18;
        } else if (
          (cfgI.faction === 'comintern' && cfgJ.faction === 'axis') ||
          (cfgI.faction === 'axis' && cfgJ.faction === 'comintern')
        ) {
          val = 34;
        } else if (
          (cfgI.faction === 'comintern' && cfgJ.faction === 'allies') ||
          (cfgI.faction === 'allies' && cfgJ.faction === 'comintern')
        ) {
          val = 40;
        }
        relations[idxPair(i, j)] = val;
        relations[idxPair(j, i)] = val;
      }
    }

    for (const [isoA, isoB, score] of WW2_KEY_RELATIONS_1939) {
      const a = iso2ToId.get(isoA);
      const b = iso2ToId.get(isoB);
      if (a !== undefined && b !== undefined) {
        const val = Math.max(1, Math.min(100, score));
        relations[idxPair(a, b)] = val;
        relations[idxPair(b, a)] = val;
      }
    }
  } else if (isHard) {
    // Modo Difícil: todos los países comienzan con relaciones completamente neutrales (50/100)
    relations.fill(50);
  } else {
    const toRel100 = (rawScore: number) =>
      Math.max(1, Math.min(100, Math.round(50 + rawScore * 0.48)));

    const blocs = COUNTRIES_195.map((c) => getCountryBloc(c.iso2));
    for (let i = 0; i < N_COUNTRIES; i++) {
      for (let j = i + 1; j < N_COUNTRIES; j++) {
        const ci = COUNTRIES_195[i];
        const cj = COUNTRIES_195[j];
        let baseRel = BLOC_AFFINITY[blocs[i]][blocs[j]];
        if (ci.continent === cj.continent) baseRel += 8;
        if (mapData.landNeighbors[i].has(j) && baseRel < 22) baseRel -= 10;
        const noise = (((i * 31 + j * 17) % 25) - 12);
        const val = toRel100(Math.max(-75, Math.min(75, baseRel + noise)));
        relations[idxPair(i, j)] = val;
        relations[idxPair(j, i)] = val;
      }
    }

    for (const [isoA, isoB, score] of BILATERAL_PRESETS) {
      const a = iso2ToId.get(isoA);
      const b = iso2ToId.get(isoB);
      if (a !== undefined && b !== undefined) {
        const val = toRel100(score);
        relations[idxPair(a, b)] = val;
        relations[idxPair(b, a)] = val;
      }
    }

    // Ensure every country starts with both friendly partners and rivals (1..100 scale)
    for (let i = 0; i < N_COUNTRIES; i++) {
      let goodCount = 0;
      let badCount = 0;
      for (let j = 0; j < N_COUNTRIES; j++) {
        if (i === j) continue;
        const r = relations[idxPair(i, j)];
        if (r >= 68) goodCount++;
        if (r <= 32) badCount++;
      }
      if (goodCount < 3) {
        for (let k = 1; k <= 3 - goodCount; k++) {
          const partner = (i + k * 11) % N_COUNTRIES;
          if (partner !== i) {
            const val = Math.max(relations[idxPair(i, partner)], 70 + k * 4);
            relations[idxPair(i, partner)] = val;
            relations[idxPair(partner, i)] = val;
          }
        }
      }
      if (badCount < 2) {
        const neighbors = Array.from(mapData.landNeighbors[i]).filter(
          (nid) => relations[idxPair(i, nid)] < 60
        );
        const rivalPool = [...neighbors];
        for (let step = 1; rivalPool.length < 2 && step < N_COUNTRIES; step++) {
          const cand = (i + step * 29) % N_COUNTRIES;
          if (cand !== i && !rivalPool.includes(cand) && relations[idxPair(i, cand)] < 58) {
            rivalPool.push(cand);
          }
        }
        for (let k = 0; k < Math.min(2 - badCount, rivalPool.length); k++) {
          const rival = rivalPool[k];
          const val = Math.min(relations[idxPair(i, rival)], 30 - k * 5);
          relations[idxPair(i, rival)] = val;
          relations[idxPair(rival, i)] = val;
        }
      }
    }
  }

  const humanPlayers: Record<number, HumanPlayerSlot> = {};
  if (options?.humanSlots) {
    for (const s of options.humanSlots) {
      if (s.countryId >= 0 && s.countryId < N_COUNTRIES) {
        humanPlayers[s.countryId] = {
          uid: s.uid,
          displayName: s.displayName,
          ...(s.photoUrl ? { photoUrl: s.photoUrl } : {}),
          countryId: s.countryId,
          rebelMoney: 0,
          rebelArmy: 0,
        };
      }
    }
  }

  const sim: SimulationState = {
    playerId,
    difficulty,
    isMultiplayer: Boolean(options?.isMultiplayer),
    winnerCountryId: null,
    humanPlayers,
    diplomaticOffers: [],
    day: 1,
    month: isWw2 ? 9 : 1,
    year: isWw2 ? 1939 : 2026,
    totalDays: 0,
    elapsedSeconds: 0,
    globalStability: isWw2 ? 42 : isHard ? 66 : 76,
    globalTension: isWw2 ? 88 : isHard ? 38 : 24,
    countries,
    ownerGrid,
    mapData,
    relations,
    treaties,
    truceMonths,
    wars: [],
    invasions: [],
    nukeIntercepts: [],
    particles: [],
    chronicle: [],
    playerHistory: [],
    activeEvent: null,
    pendingProposal: null,
    outcome: 'none',
    sandboxAfterVictory: false,
    dirtyPixels: true,
    nextEventDay: 110,
    nextIdCounter: 1,
    aiCursor: 0,
    lastAiWarMonth: -1,
    tradeRoutes: [],
    navalBlockades: [],
    intelRevealedUntilDay: {},
    espionageCooldownUntilDay: {},
    nuclearNonProliferationUntilDay: 0,
    pendingMultilateralCrisis: null,
    triggeredCrisisKeys: [],
    timelapseFrames: [],
  };

  if (isWw2) {
    // Historical Sept 1, 1939 Alliances
    for (const [isoA, isoB] of WW2_INITIAL_ALLIANCES_1939) {
      const a = iso2ToId.get(isoA);
      const b = iso2ToId.get(isoB);
      if (a !== undefined && b !== undefined && countries[a].alive && countries[b].alive) {
        setTreatyFlag(sim, a, b, TREATY_ALLIANCE, true);
        relations[idxPair(a, b)] = Math.max(relations[idxPair(a, b)], 86);
        relations[idxPair(b, a)] = Math.max(relations[idxPair(b, a)], 86);
      }
    }

    // Historical Non-Aggression Truces (Molotov-Ribbentrop Pact, etc.)
    for (const [isoA, isoB, months] of WW2_INITIAL_TRUCES_1939) {
      const a = iso2ToId.get(isoA);
      const b = iso2ToId.get(isoB);
      if (a !== undefined && b !== undefined) {
        truceMonths[idxPair(a, b)] = months;
        truceMonths[idxPair(b, a)] = months;
      }
    }

    // Historical Opening Wars (Sept 1, 1939: Invasion of Poland + Second Sino-Japanese War)
    for (const [isoA, isoB] of WW2_INITIAL_WARS_1939) {
      const a = iso2ToId.get(isoA);
      const b = iso2ToId.get(isoB);
      if (a !== undefined && b !== undefined && countries[a].alive && countries[b].alive) {
        setTreatyFlag(sim, a, b, TREATY_ALLIANCE, false);
        setTreatyFlag(sim, a, b, TREATY_WAR, true);
        relations[idxPair(a, b)] = 8;
        relations[idxPair(b, a)] = 8;
        sim.wars.push({ a, b, startTotalDays: 0 });
      }
    }

    // Seed starting Ports, Defenses (Maginot / Mannerheim / Borders), and Barracks for WWII powers
    for (const c of countries) {
      if (!c.alive) continue;
      const cfg = getWw2CountryConfigById(c.id);
      if (!cfg) continue;

      if (cfg.startPorts > 0) {
        const cands = getCoastalCandidates(sim, c.id);
        if (cands.length > 0) {
          const portCount = Math.min(cfg.startPorts, cands.length);
          for (let k = 0; k < portCount; k++) {
            const pick = cands[Math.floor(((k + 0.5) / portCount) * cands.length)];
            if (!c.ports.some((p) => Math.hypot(p.x - pick.x, p.y - pick.y) < 12)) {
              c.ports.push(pick);
            }
          }
        }
      }

      for (let d = 0; d < cfg.startDefenses; d++) {
        const spot = pickStrategicBuildSpot(sim, c, c.defenses, 10, true);
        if (spot) {
          c.defenses.push({ x: spot.x, y: spot.y, radius: DEFENSE_RADIUS });
        }
      }

      for (let b = 0; b < cfg.startBarracks; b++) {
        const spot = pickStrategicBuildSpot(sim, c, c.barracks, 14, false);
        if (spot) {
          c.barracks.push({ x: spot.x, y: spot.y, radius: BARRACKS_RADIUS });
        }
      }
    }
  } else if (!isHard) {
    // Seed a few initial realistic alliances only in Normal Mode
    const seedAlliance = (isoA: string, isoB: string, relBoost: number) => {
      const a = iso2ToId.get(isoA);
      const b = iso2ToId.get(isoB);
      if (a !== undefined && b !== undefined) {
        setTreatyFlag(sim, a, b, TREATY_ALLIANCE, true);
        addRelation(sim, a, b, relBoost);
      }
    };
    seedAlliance('US', 'GB', 15);
    seedAlliance('US', 'CA', 15);
    seedAlliance('FR', 'DE', 15);
    seedAlliance('ES', 'PT', 15);
    seedAlliance('AU', 'NZ', 15);
    seedAlliance('SA', 'AE', 15);
  }

  if (!isWw2) {
    // Give major maritime powers 1 starting port so naval trade routes & warfare can happen organically
    for (const iso of ['US', 'GB', 'FR', 'ES', 'JP', 'CN', 'BR', 'AU']) {
      const cid = iso2ToId.get(iso);
      if (cid !== undefined) {
        const cands = getCoastalCandidates(sim, cid);
        if (cands.length > 0) {
          countries[cid].ports.push(cands[Math.floor(cands.length / 2)]);
        }
      }
    }
  }

  recomputeTradeRoutes(sim);
  updateAllEconomies(sim, false);
  const p = countries[playerId];
  sim.playerHistory.push({
    label: '0s',
    dateLabel: formatFullDate(sim.day, sim.month, sim.year),
    elapsedSeconds: 0,
    money: Math.round(p.money),
    netIncome: Math.round(p.netIncome),
    army: Math.round(p.army),
    km2: p.pixels * 100,
  });
  pushChronicle(
    sim,
    'event',
    sim.isMultiplayer
      ? `¡Partida Online iniciada! Conquista los 195 países para ganar.`
      : isWw2
        ? `1 Sep 1939 — Estalla la Segunda Guerra Mundial al mando de ${getCountryName(countries[playerId])}. Alemania invade Polonia; Reino Unido y Francia entran en guerra mientras Japón combate en China.`
        : isHard
          ? `¡MODO DIFÍCIL iniciado al mando de ${getCountryName(countries[playerId])}! Relaciones neutrales y potencias letales.`
          : `Campaña iniciada al mando de ${getCountryName(countries[playerId])}.`,
    playerId
  );
  recordTimelapseSnapshot(sim, `Inicio de la campaña (${getCountryName(p)})`, 'start');

  return sim;
}

export function declareWar(
  sim: SimulationState,
  attackerId: number,
  defenderId: number
): { ok: boolean; error?: string } {
  if (attackerId === defenderId) return { ok: false, error: 'No puedes atacarte a ti mismo.' };
  const att = sim.countries[attackerId];
  const def = sim.countries[defenderId];
  if (!att.alive || !def.alive) return { ok: false, error: 'País no activo.' };
  if (hasTreaty(sim, attackerId, defenderId, TREATY_WAR)) {
    return { ok: false, error: 'Ya están en guerra.' };
  }
  if (sim.truceMonths[idxPair(attackerId, defenderId)] > 0) {
    return { ok: false, error: `Tregua activa (${sim.truceMonths[idxPair(attackerId, defenderId)]} meses).` };
  }

  const reach = canReachToAttack(sim, attackerId, defenderId);
  if (!reach.ok) {
    return { ok: false, error: reach.reason };
  }

  // Attacking costs $0 money!
  setTreatyFlag(sim, attackerId, defenderId, TREATY_ALLIANCE, false);
  setTreatyFlag(sim, attackerId, defenderId, TREATY_WAR, true);
  setRelation(sim, attackerId, defenderId, Math.min(15, getRelation(sim, attackerId, defenderId) - 40));

  if (sim.diplomaticOffers.length > 0) {
    sim.diplomaticOffers = sim.diplomaticOffers.filter(
      (o) =>
        !(
          (o.fromCountryId === attackerId && o.toCountryId === defenderId) ||
          (o.fromCountryId === defenderId && o.toCountryId === attackerId)
        )
    );
  }

  att.capitalLostPenaltyDone = false;
  def.capitalLostPenaltyDone = false;

  sim.wars.push({ a: attackerId, b: defenderId, startTotalDays: sim.totalDays });
  att.aggressiveExpansion += 14;
  sim.globalTension = Math.min(100, sim.globalTension + 5);
  sim.globalStability = Math.max(10, sim.globalStability - 2);

  pushChronicle(
    sim,
    'war',
    `${getCountryName(att)} declara la guerra a ${getCountryName(def)}.`,
    attackerId
  );

  if (reach.viaSea) {
    launchNavalLandingFromPort(sim, attackerId, defenderId);
  }

  if (attackerId === sim.playerId || defenderId === sim.playerId) {
    soundEngine.playWarDeclared();
  }

  // Call defender's allies into war
  for (const allyId of getAllies(sim, defenderId)) {
    if (allyId === attackerId) continue;
    if (!hasTreaty(sim, allyId, attackerId, TREATY_WAR) && !hasTreaty(sim, allyId, attackerId, TREATY_ALLIANCE)) {
      setTreatyFlag(sim, allyId, attackerId, TREATY_WAR, true);
      sim.truceMonths[idxPair(allyId, attackerId)] = 0;
      sim.truceMonths[idxPair(attackerId, allyId)] = 0;
      setRelation(sim, allyId, attackerId, 10);
      if (sim.diplomaticOffers.length > 0) {
        sim.diplomaticOffers = sim.diplomaticOffers.filter(
          (o) =>
            !(
              (o.fromCountryId === allyId && o.toCountryId === attackerId) ||
              (o.fromCountryId === attackerId && o.toCountryId === allyId)
            )
        );
      }
      sim.wars.push({ a: allyId, b: attackerId, startTotalDays: sim.totalDays });
      pushChronicle(
        sim,
        'alliance',
        `${getCountryName(sim.countries[allyId])} entra en guerra en defensa de su aliado ${getCountryName(def)}.`,
        allyId
      );
    }
  }

  return { ok: true };
}

export function makePeace(
  sim: SimulationState,
  aId: number,
  bId: number,
  customReason?: string
): boolean {
  if (!hasTreaty(sim, aId, bId, TREATY_WAR)) return false;
  setTreatyFlag(sim, aId, bId, TREATY_WAR, false);
  sim.truceMonths[idxPair(aId, bId)] = 8;
  sim.truceMonths[idxPair(bId, aId)] = 8;
  sim.wars = sim.wars.filter(
    (w) => !((w.a === aId && w.b === bId) || (w.a === bId && w.b === aId))
  );
  sim.invasions = sim.invasions.filter(
    (inv) =>
      !(
        (inv.attackerId === aId && inv.defenderId === bId) ||
        (inv.attackerId === bId && inv.defenderId === aId)
      )
  );
  if (sim.diplomaticOffers.length > 0) {
    sim.diplomaticOffers = sim.diplomaticOffers.filter(
      (o) =>
        !(
          o.type === 'peace' &&
          ((o.fromCountryId === aId && o.toCountryId === bId) ||
            (o.fromCountryId === bId && o.toCountryId === aId))
        )
    );
  }
  sim.countries[aId].capitalLostPenaltyDone = false;
  sim.countries[bId].capitalLostPenaltyDone = false;
  addRelation(sim, aId, bId, 15);
  sim.globalTension = Math.max(5, sim.globalTension - 3);
  pushChronicle(
    sim,
    'peace',
    customReason ?? `${getCountryName(sim.countries[aId])} y ${getCountryName(sim.countries[bId])} firman la paz.`,
    aId
  );
  if (aId === sim.playerId || bId === sim.playerId) {
    soundEngine.playPeaceTreaty();
  }
  return true;
}

export function proposeAlliance(
  sim: SimulationState,
  fromId: number,
  toId: number
): { accepted: boolean; pendingHuman?: boolean; reason: string } {
  if (fromId === toId) return { accepted: false, reason: 'Mismo país.' };
  const from = sim.countries[fromId];
  const to = sim.countries[toId];
  if (!from.alive || !to.alive) return { accepted: false, reason: 'País inactivo.' };
  if (hasTreaty(sim, fromId, toId, TREATY_WAR)) {
    return { accepted: false, reason: 'Están en guerra actualmente.' };
  }
  if (hasTreaty(sim, fromId, toId, TREATY_ALLIANCE)) {
    return { accepted: false, reason: 'Ya existe una alianza activa.' };
  }

  // En modo multijugador, las propuestas entre humanos esperan confirmación del otro jugador
  if (sim.isMultiplayer && isHumanCountry(sim, toId) && isHumanCountry(sim, fromId)) {
    const alreadyPending = sim.diplomaticOffers.some(
      (o) => o.fromCountryId === fromId && o.toCountryId === toId && o.type === 'alliance'
    );
    if (alreadyPending) {
      return {
        accepted: false,
        pendingHuman: true,
        reason: `Ya hay una solicitud de alianza pendiente con ${getCountryName(to)}.`,
      };
    }
    sim.diplomaticOffers = [
      ...sim.diplomaticOffers.slice(-31),
      {
        id: sim.nextIdCounter++,
        fromCountryId: fromId,
        toCountryId: toId,
        type: 'alliance',
      },
    ];
    if (fromId === sim.playerId) soundEngine.playClick();
    return {
      accepted: false,
      pendingHuman: true,
      reason: `Propuesta de alianza enviada al jugador de ${getCountryName(to)}.`,
    };
  }

  const rel = getRelation(sim, fromId, toId);
  const threshold = getAllianceRelThreshold(sim.difficulty);

  // En Modo Difícil, la IA evalúa estratégicamente si le conviene la alianza
  if (sim.difficulty === 'hard' && fromId === sim.playerId) {
    const toAllies = getAllies(sim, toId);
    const fromEnemies = getEnemies(sim, fromId);
    if (rel < threshold) {
      soundEngine.playClick();
      return {
        accepted: false,
        reason: `${getCountryName(to)} rechaza la alianza (relación ${rel}/100, requiere ${threshold}/100 en Modo Difícil).`,
      };
    }
    if (from.aggressiveExpansion >= 32 && rel < 94) {
      soundEngine.playClick();
      return {
        accepted: false,
        reason: `${getCountryName(to)} desconfía de tu alta agresividad (${Math.round(from.aggressiveExpansion)}) y rechaza aliarse contigo.`,
      };
    }
    if (from.army < to.army * 0.42 && rel < 92) {
      soundEngine.playClick();
      return {
        accepted: false,
        reason: `${getCountryName(to)} considera insuficiente tu ejército para una alianza estratégica.`,
      };
    }
    if (fromEnemies.length >= 2 && rel < 95) {
      soundEngine.playClick();
      return {
        accepted: false,
        reason: `${getCountryName(to)} evita aliarse mientras luchas en ${fromEnemies.length} frentes.`,
      };
    }
    if (toAllies.length >= 4 && rel < 92) {
      soundEngine.playClick();
      return {
        accepted: false,
        reason: `${getCountryName(to)} ya cuenta con suficientes aliados estratégicos.`,
      };
    }
  }

  if (rel >= threshold) {
    setTreatyFlag(sim, fromId, toId, TREATY_ALLIANCE, true);
    addRelation(sim, fromId, toId, 10);
    pushChronicle(
      sim,
      'alliance',
      `${getCountryName(from)} y ${getCountryName(to)} firman una Alianza Estratégica.`,
      fromId
    );
    if (fromId === sim.playerId || toId === sim.playerId) soundEngine.playAllianceFormed();
    return {
      accepted: true,
      reason: `¡${getCountryName(to)} acepta formar una Alianza contigo!`,
    };
  }

  if (fromId === sim.playerId) soundEngine.playClick();
  return {
    accepted: false,
    reason: `${getCountryName(to)} rechaza la alianza (relación ${rel}/100, requiere ${threshold}/100).`,
  };
}

export interface SendDiplomaticGiftOptions {
  money?: number;
  sendMax?: boolean;
  points?: number;
}

export function sendDiplomaticGift(
  sim: SimulationState,
  fromId: number,
  toId: number,
  optionsOrPoints: number | SendDiplomaticGiftOptions = 1
): { ok: boolean; error?: string; gained?: number; moneySpent?: number } {
  if (fromId === toId) return { ok: false, error: 'No puedes enviarte dinero a ti mismo.' };
  const from = sim.countries[fromId];
  const to = sim.countries[toId];
  if (!from || !to || !from.alive || !to.alive) return { ok: false, error: 'País inactivo.' };
  if (hasTreaty(sim, fromId, toId, TREATY_WAR)) {
    return { ok: false, error: 'No puedes enviar dinero mientras están en guerra.' };
  }

  const currentRel = getRelation(sim, fromId, toId);
  if (currentRel >= 100) {
    return { ok: false, error: `Tu relación con ${getCountryName(to)} ya está al máximo (100/100).` };
  }

  const unitCost = getGiftMoneyPerRel(sim.difficulty);
  const remainingRel = 100 - currentRel;
  const opts: SendDiplomaticGiftOptions =
    typeof optionsOrPoints === 'number' ? { points: optionsOrPoints } : optionsOrPoints;

  let gained = 0;
  let moneySpent = 0;

  if (opts.sendMax) {
    const affordablePoints = Math.floor(from.money / unitCost);
    if (affordablePoints < 1) {
      return {
        ok: false,
        error: `Necesitas al menos $${unitCost.toLocaleString('es-ES')} de dinero para subir +1 de relación.`,
      };
    }
    gained = Math.min(remainingRel, affordablePoints);
    const exactCost = gained * unitCost;
    const hitsCap = gained < affordablePoints;
    moneySpent = hitsCap ? Math.min(from.money, exactCost) : from.money;
  } else if (typeof opts.money === 'number') {
    const requested = Math.floor(opts.money);
    if (!Number.isFinite(requested) || requested < unitCost) {
      return {
        ok: false,
        error: `Debes enviar al menos $${unitCost.toLocaleString('es-ES')} para subir +1 de relación.`,
      };
    }
    if (from.money < requested) {
      return {
        ok: false,
        error: `No tienes suficiente dinero (disponible: $${Math.floor(from.money).toLocaleString('es-ES')}).`,
      };
    }
    const rawPoints = Math.floor(requested / unitCost);
    gained = Math.min(remainingRel, rawPoints);
    const maxUsefulMoney = remainingRel * unitCost;
    moneySpent = requested > maxUsefulMoney ? maxUsefulMoney : requested;
  } else {
    const relPoints = Math.max(1, Math.floor(opts.points ?? 1));
    const actualPoints = Math.max(1, Math.min(relPoints, remainingRel));
    const cost = actualPoints * unitCost;
    if (from.money < cost) {
      return {
        ok: false,
        error: `Necesitas $${cost.toLocaleString('es-ES')} de dinero para subir +${actualPoints} de relación.`,
      };
    }
    gained = actualPoints;
    moneySpent = cost;
  }

  from.money = Math.max(0, from.money - moneySpent);
  to.money = Math.min(getMoneyCap(to, sim.difficulty), to.money + moneySpent);
  addRelation(sim, fromId, toId, gained);
  if (fromId === sim.playerId) soundEngine.playClick();
  return { ok: true, gained, moneySpent: Math.round(moneySpent) };
}

export function requestAllyHelp(
  sim: SimulationState,
  playerId: number,
  allyId: number
): { accepted: boolean; pendingHuman?: boolean; reason: string } {
  const ally = sim.countries[allyId];
  const player = sim.countries[playerId];
  if (!ally || !ally.alive || !player.alive) {
    return { accepted: false, reason: 'País no disponible.' };
  }
  if (!hasTreaty(sim, playerId, allyId, TREATY_ALLIANCE)) {
    return { accepted: false, reason: `${getCountryName(ally)} no es tu aliado.` };
  }

  const playerEnemies = getEnemies(sim, playerId);
  if (playerEnemies.length === 0) {
    return { accepted: false, reason: 'Actualmente no estás en guerra.' };
  }

  const unjoinedEnemies = playerEnemies.filter(
    (eid) => !hasTreaty(sim, allyId, eid, TREATY_WAR)
  );
  if (unjoinedEnemies.length === 0) {
    return {
      accepted: true,
      reason: `${getCountryName(ally)} ya está combatiendo junto a ti en todas tus guerras.`,
    };
  }

  if (sim.isMultiplayer && isHumanCountry(sim, allyId)) {
    const alreadyPending = sim.diplomaticOffers.some(
      (o) => o.fromCountryId === playerId && o.toCountryId === allyId && o.type === 'alliance_help'
    );
    if (!alreadyPending) {
      sim.diplomaticOffers = [
        ...sim.diplomaticOffers.slice(-31),
        {
          id: sim.nextIdCounter++,
          fromCountryId: playerId,
          toCountryId: allyId,
          type: 'alliance_help',
        },
      ];
    }
    return {
      accepted: false,
      pendingHuman: true,
      reason: `Solicitud de ayuda militar enviada a ${getCountryName(ally)}.`,
    };
  }

  const relWithPlayer = getRelation(sim, playerId, allyId);
  let maxEnemyRel = 1;
  let alliedToEnemy = false;
  let avgEnemyArmy = 0;

  for (const eid of unjoinedEnemies) {
    const r = getRelation(sim, allyId, eid);
    if (r > maxEnemyRel) maxEnemyRel = r;
    if (hasTreaty(sim, allyId, eid, TREATY_ALLIANCE)) alliedToEnemy = true;
    avgEnemyArmy += sim.countries[eid].army;
  }
  avgEnemyArmy /= unjoinedEnemies.length;

  const allyCurrentWars = getEnemies(sim, allyId).length;

  if (alliedToEnemy && relWithPlayer < 92) {
    addRelation(sim, playerId, allyId, -3);
    soundEngine.playClick();
    return {
      accepted: false,
      reason: `${getCountryName(ally)} rechaza ayudarte porque también es aliado de tu enemigo.`,
    };
  }

  if (maxEnemyRel >= 70 && relWithPlayer < 90) {
    addRelation(sim, playerId, allyId, -3);
    soundEngine.playClick();
    return {
      accepted: false,
      reason: `${getCountryName(ally)} decide no intervenir debido a su buena relación con tu enemigo.`,
    };
  }

  if (allyCurrentWars >= 2 && relWithPlayer < 82) {
    soundEngine.playClick();
    return {
      accepted: false,
      reason: `${getCountryName(ally)} rechaza ayudarte porque ya combate en ${allyCurrentWars} guerras.`,
    };
  }

  const armyRatio = ally.army / Math.max(1, avgEnemyArmy);
  const decisionScore =
    relWithPlayer -
    Math.max(0, maxEnemyRel - 45) * 0.9 -
    allyCurrentWars * (sim.difficulty === 'hard' ? 18 : 14) +
    (armyRatio >= (sim.difficulty === 'hard' ? 0.65 : 0.45) ? 10 : -18) +
    (ally.aiDoctrine === 'diplomatic' ? 5 : 0);

  if (decisionScore < (sim.difficulty === 'hard' ? 72 : 62)) {
    addRelation(sim, playerId, allyId, -2);
    soundEngine.playClick();
    return {
      accepted: false,
      reason: `${getCountryName(ally)} decide mantenerse al margen y no ayudarte en esta guerra.`,
    };
  }

  // El aliado acepta y entra a ayudar en la guerra
  for (const eid of unjoinedEnemies) {
    setTreatyFlag(sim, allyId, eid, TREATY_ALLIANCE, false);
    setTreatyFlag(sim, allyId, eid, TREATY_WAR, true);
    sim.truceMonths[idxPair(allyId, eid)] = 0;
    sim.truceMonths[idxPair(eid, allyId)] = 0;
    setRelation(sim, allyId, eid, Math.min(15, getRelation(sim, allyId, eid) - 35));
    ally.capitalLostPenaltyDone = false;
    sim.wars.push({ a: allyId, b: eid, startTotalDays: sim.totalDays });

    if (!sim.mapData.landNeighbors[allyId].has(eid) && ally.ports.length > 0) {
      launchNavalLandingFromPort(sim, allyId, eid);
    }
  }

  addRelation(sim, playerId, allyId, 6);
  pushChronicle(
    sim,
    'alliance',
    `¡${getCountryName(ally)} responde al llamado de ${getCountryName(player)} y entra en la guerra para ayudar!`,
    allyId
  );
  soundEngine.playAllyJoinedWar();

  return {
    accepted: true,
    reason: `¡${getCountryName(ally)} acepta ayudarte y declara la guerra a tus enemigos!`,
  };
}

export function requestHumanPeace(
  sim: SimulationState,
  fromId: number,
  toId: number
): { ok: boolean; pendingHuman?: boolean; reason: string } {
  if (!hasTreaty(sim, fromId, toId, TREATY_WAR)) {
    return { ok: false, reason: 'No están en guerra.' };
  }
  if (sim.isMultiplayer && isHumanCountry(sim, toId) && isHumanCountry(sim, fromId)) {
    const exists = sim.diplomaticOffers.some(
      (o) => o.fromCountryId === fromId && o.toCountryId === toId && o.type === 'peace'
    );
    if (!exists) {
      sim.diplomaticOffers = [
        ...sim.diplomaticOffers.slice(-31),
        {
          id: sim.nextIdCounter++,
          fromCountryId: fromId,
          toCountryId: toId,
          type: 'peace',
        },
      ];
    }
    return {
      ok: true,
      pendingHuman: true,
      reason: `Propuesta de paz enviada a ${getCountryName(sim.countries[toId])}.`,
    };
  }
  // En Modo Difícil, la IA negocia la paz de forma inteligente y la rechaza si lleva ventaja
  if (sim.difficulty === 'hard' && !sim.isMultiplayer && fromId === sim.playerId) {
    const player = sim.countries[fromId];
    const ai = sim.countries[toId];
    const war = sim.wars.find(
      (w) => (w.a === fromId && w.b === toId) || (w.a === toId && w.b === fromId)
    );
    const warDays = war ? sim.totalDays - war.startTotalDays : 0;
    const aiEnemies = getEnemies(sim, toId).length;
    const aiLosingTerritory = ai.pixels < ai.initialPixels * 0.78 || ai.capitalLostPenaltyDone;
    const playerMuchStronger = player.army >= ai.army * 1.18;
    const aiOverstretched = aiEnemies >= 2 && ai.army < player.army * 1.3;
    const warExhausted = warDays >= 210 && ai.army <= player.army * 1.25;

    if (!aiLosingTerritory && !playerMuchStronger && !aiOverstretched && !warExhausted) {
      soundEngine.playClick();
      return {
        ok: false,
        reason: `${getCountryName(ai)} rechaza tu oferta de paz: tiene ventaja militar y decide continuar la ofensiva.`,
      };
    }
  }

  makePeace(sim, fromId, toId);
  return { ok: true, reason: `Paz firmada con ${getCountryName(sim.countries[toId])}.` };
}

export function respondToHumanDiplomaticOffer(
  sim: SimulationState,
  offerId: number,
  responderCountryId: number,
  accept: boolean
) {
  const offer = sim.diplomaticOffers.find(
    (o) => o.id === offerId && o.toCountryId === responderCountryId
  );
  if (!offer) return;
  sim.diplomaticOffers = sim.diplomaticOffers.filter((o) => o.id !== offerId);

  const from = sim.countries[offer.fromCountryId];
  const to = sim.countries[offer.toCountryId];
  if (!from?.alive || !to?.alive) return;

  if (!accept) {
    addRelation(sim, offer.fromCountryId, offer.toCountryId, -4);
    if (responderCountryId === sim.playerId) soundEngine.playClick();
    return;
  }

  if (offer.type === 'peace') {
    if (!hasTreaty(sim, offer.fromCountryId, offer.toCountryId, TREATY_WAR)) return;
    makePeace(sim, offer.fromCountryId, offer.toCountryId);
  } else if (offer.type === 'alliance') {
    if (
      hasTreaty(sim, offer.fromCountryId, offer.toCountryId, TREATY_WAR) ||
      hasTreaty(sim, offer.fromCountryId, offer.toCountryId, TREATY_ALLIANCE)
    ) {
      return;
    }
    setTreatyFlag(sim, offer.fromCountryId, offer.toCountryId, TREATY_ALLIANCE, true);
    addRelation(sim, offer.fromCountryId, offer.toCountryId, 12);
    pushChronicle(
      sim,
      'alliance',
      `${getCountryName(from)} y ${getCountryName(to)} firman una Alianza Estratégica.`,
      offer.fromCountryId
    );
    if (offer.fromCountryId === sim.playerId || offer.toCountryId === sim.playerId) {
      soundEngine.playAllianceFormed();
    }
  } else if (offer.type === 'alliance_help') {
    if (
      !hasTreaty(sim, offer.fromCountryId, offer.toCountryId, TREATY_ALLIANCE) ||
      hasTreaty(sim, offer.fromCountryId, offer.toCountryId, TREATY_WAR)
    ) {
      return;
    }
    const enemies = getEnemies(sim, offer.fromCountryId);
    let joined = false;
    for (const eid of enemies) {
      if (eid === offer.toCountryId) continue;
      if (!hasTreaty(sim, offer.toCountryId, eid, TREATY_WAR)) {
        setTreatyFlag(sim, offer.toCountryId, eid, TREATY_ALLIANCE, false);
        setTreatyFlag(sim, offer.toCountryId, eid, TREATY_WAR, true);
        sim.truceMonths[idxPair(offer.toCountryId, eid)] = 0;
        sim.truceMonths[idxPair(eid, offer.toCountryId)] = 0;
        to.capitalLostPenaltyDone = false;
        sim.wars.push({ a: offer.toCountryId, b: eid, startTotalDays: sim.totalDays });
        if (!sim.mapData.landNeighbors[offer.toCountryId].has(eid) && to.ports.length > 0) {
          launchNavalLandingFromPort(sim, offer.toCountryId, eid);
        }
        joined = true;
      }
    }
    if (joined) {
      pushChronicle(
        sim,
        'alliance',
        `¡${getCountryName(to)} entra en la guerra en apoyo de su aliado ${getCountryName(from)}!`,
        offer.toCountryId
      );
      if (offer.fromCountryId === sim.playerId || offer.toCountryId === sim.playerId) {
        soundEngine.playAllyJoinedWar();
      }
    }
  }
}

export function getRebellionOccupierId(sim: SimulationState, countryId: number): number | null {
  const c = sim.countries[countryId];
  if (!c || c.alive) return null;
  if (c.annexedById !== null && sim.countries[c.annexedById]?.alive) {
    return c.annexedById;
  }

  // Scan original homeland to identify who currently occupies it
  const counts = new Map<number, number>();
  const orig = sim.mapData.originalGrid;
  const grid = sim.ownerGrid;
  for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
    if (orig[idx] === countryId) {
      const owner = grid[idx];
      if (owner >= 0 && owner !== countryId && sim.countries[owner]?.alive) {
        counts.set(owner, (counts.get(owner) ?? 0) + 1);
      }
    }
  }
  let bestId: number | null = null;
  let bestCnt = -1;
  for (const [oid, cnt] of counts.entries()) {
    if (cnt > bestCnt) {
      bestCnt = cnt;
      bestId = oid;
    }
  }
  if (bestId === null) {
    const fallback = sim.countries.find((other) => other.alive && other.id !== countryId);
    bestId = fallback ? fallback.id : null;
  }
  c.annexedById = bestId;
  return bestId;
}

export function getRebellionStatus(sim: SimulationState, countryId: number) {
  const slot = sim.humanPlayers[countryId];
  const occupierId = getRebellionOccupierId(sim, countryId);
  const occupier = occupierId !== null ? sim.countries[occupierId] : null;
  const occupierArmy = occupier ? Math.max(10, Math.round(occupier.army)) : 0;
  const requiredArmy = occupier ? Math.max(10, Math.ceil(occupierArmy * 0.5)) : 0;
  const rebelArmy = slot ? Math.round(slot.rebelArmy) : 0;
  const rebelMoney = slot ? Math.round(slot.rebelMoney) : 0;
  return {
    occupierId,
    occupierName: occupier ? getCountryName(occupier) : 'Ocupante',
    occupierArmy,
    requiredArmy,
    rebelArmy,
    rebelMoney,
    canRebel: occupier !== null && sim.outcome === 'none' && rebelArmy >= requiredArmy,
  };
}

export function recruitRebelArmy(sim: SimulationState, countryId: number): string | null {
  const c = sim.countries[countryId];
  const slot = sim.humanPlayers[countryId];
  if (!c || c.alive || !slot || sim.outcome !== 'none') {
    return 'Solo puedes recaudar ejército rebelde mientras tu país esté anexado.';
  }
  if (slot.rebelMoney < REBEL_RECRUIT_COST) {
    return `Necesitas $${REBEL_RECRUIT_COST} clandestinos para reclutar ${REBEL_RECRUIT_AMOUNT} rebeldes.`;
  }
  slot.rebelMoney -= REBEL_RECRUIT_COST;
  slot.rebelArmy += REBEL_RECRUIT_AMOUNT;
  if (countryId === sim.playerId) soundEngine.playRecruit();
  return null;
}

export function getCountryRebellionStrength(c: CountryState): number {
  const milScore = Math.min(1, c.seed.military / 150) * 45;
  const popScore = Math.min(1, Math.sqrt(Math.max(0.1, c.seed.popM)) / 14) * 30;
  const landScore = Math.min(1, Math.sqrt(Math.max(1, c.initialPixels)) / 24) * 25;
  return Math.max(5, Math.min(100, Math.round(milScore + popScore + landScore)));
}

export function getOccupiedNationsBy(sim: SimulationState, occupierId: number): CountryState[] {
  return sim.countries
    .filter(
      (c) =>
        !c.alive &&
        c.annexedById === occupierId &&
        c.id !== sim.playerId &&
        !isHumanCountry(sim, c.id)
    )
    .sort((a, b) => (b.rebelUnrest ?? 0) - (a.rebelUnrest ?? 0) || getCountryRebellionStrength(b) - getCountryRebellionStrength(a));
}

export function suppressRebellion(
  sim: SimulationState,
  occupierId: number,
  targetId: number
): { ok: boolean; message: string } {
  const occ = sim.countries[occupierId];
  const target = sim.countries[targetId];
  if (!occ || !occ.alive) {
    return { ok: false, message: 'Tu país debe estar activo.' };
  }
  if (!target || target.alive || target.annexedById !== occupierId) {
    return { ok: false, message: 'Ese territorio no está actualmente bajo tu ocupación.' };
  }
  if ((target.rebelUnrest ?? 0) <= 0) {
    return { ok: false, message: `${getCountryName(target)} ya se encuentra calmado (0% rebeldía).` };
  }
  if (occ.money < SUPPRESS_REBELLION_COST) {
    return {
      ok: false,
      message: `Necesitas $${SUPPRESS_REBELLION_COST} para reprimir la rebelión en ${getCountryName(target)}.`,
    };
  }

  occ.money -= SUPPRESS_REBELLION_COST;
  target.rebelUnrest = Math.max(0, Math.round((target.rebelUnrest ?? 0) - SUPPRESS_REBELLION_REDUCTION));
  if (occupierId === sim.playerId) {
    soundEngine.playBuildStructure('defense');
  }
  return {
    ok: true,
    message: `Guarnición enviada a ${getCountryName(target)}. Rebeldía reducida al ${Math.round(target.rebelUnrest)}%.`,
  };
}

function executeCountryIndependenceRebellion(
  sim: SimulationState,
  countryId: number,
  occId: number,
  rebelArmy: number,
  rebelMoney: number,
  isAiUprising: boolean
): boolean {
  const c = sim.countries[countryId];
  const occ = sim.countries[occId];
  if (!c || c.alive || !occ || !occ.alive || occ.pixels <= 3) return false;

  const grid = sim.ownerGrid;
  const orig = sim.mapData.originalGrid;

  // Collect homeland pixels currently held by the occupier
  const homelandPixels: number[] = [];
  for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
    if (orig[idx] === countryId && grid[idx] === occId) {
      homelandPixels.push(idx);
    }
  }

  // Fallback for human rebellion if original homeland was taken by a third party
  if (homelandPixels.length === 0) {
    if (isAiUprising) return false;
    const capX = sim.mapData.capitalX[countryId];
    const capY = sim.mapData.capitalY[countryId];
    const occPixels: Array<{ idx: number; dist: number }> = [];
    for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
      if (grid[idx] === occId) {
        const px = idx % MAP_W;
        const py = Math.floor(idx / MAP_W);
        occPixels.push({ idx, dist: (px - capX) ** 2 + (py - capY) ** 2 });
      }
    }
    occPixels.sort((a, b) => a.dist - b.dist);
    const takeCount = Math.max(
      1,
      Math.min(Math.max(4, c.initialPixels), Math.max(1, occPixels.length - 2))
    );
    for (let i = 0; i < takeCount; i++) {
      homelandPixels.push(occPixels[i].idx);
    }
  }

  // Keep at least 2 pixels for occupier so both fight cleanly
  const maxTake = Math.max(1, occ.pixels - 2);
  const finalTake = homelandPixels.slice(0, Math.min(homelandPixels.length, maxTake));
  if (finalTake.length === 0) return false;

  const reclaimedSet = new Set<number>(finalTake);
  for (const idx of finalTake) {
    grid[idx] = countryId;
  }

  // Remove occupier ports, defenses, anti-nukes and barracks sitting on reclaimed rebel territory
  occ.ports = occ.ports.filter((p) => !reclaimedSet.has(p.y * MAP_W + p.x));
  occ.defenses = occ.defenses.filter((d) => !reclaimedSet.has(d.y * MAP_W + d.x));
  occ.antiNukes = occ.antiNukes.filter((a) => !reclaimedSet.has(a.y * MAP_W + a.x));
  occ.barracks = occ.barracks.filter((b) => !reclaimedSet.has(b.y * MAP_W + b.x));

  // Recompute pixel counts & bounding boxes for both countries accurately
  c.pixels = 0;
  c.bboxMinX = MAP_W - 1;
  c.bboxMaxX = 0;
  c.bboxMinY = MAP_H - 1;
  c.bboxMaxY = 0;
  occ.pixels = 0;
  occ.bboxMinX = MAP_W - 1;
  occ.bboxMaxX = 0;
  occ.bboxMinY = MAP_H - 1;
  occ.bboxMaxY = 0;

  let bestCapIdx = finalTake[0];
  let bestCapDist = Infinity;
  const origCapX = sim.mapData.capitalX[countryId];
  const origCapY = sim.mapData.capitalY[countryId];

  for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
    const id = grid[idx];
    if (id !== countryId && id !== occId) continue;
    const px = idx % MAP_W;
    const py = Math.floor(idx / MAP_W);
    const targetCountry = id === countryId ? c : occ;
    targetCountry.pixels++;
    if (px < targetCountry.bboxMinX) targetCountry.bboxMinX = px;
    if (px > targetCountry.bboxMaxX) targetCountry.bboxMaxX = px;
    if (py < targetCountry.bboxMinY) targetCountry.bboxMinY = py;
    if (py > targetCountry.bboxMaxY) targetCountry.bboxMaxY = py;
    if (id === countryId) {
      const d = (px - origCapX) ** 2 + (py - origCapY) ** 2;
      if (d < bestCapDist) {
        bestCapDist = d;
        bestCapIdx = idx;
      }
    }
  }

  c.alive = c.pixels > 0;
  c.annexedById = null;
  c.rebelUnrest = 0;
  c.capitalX = bestCapIdx % MAP_W;
  c.capitalY = Math.floor(bestCapIdx / MAP_W);
  c.capitalLostPenaltyDone = false;
  c.army = Math.max(10, Math.round(rebelArmy));
  c.money = Math.max(250, Math.round(rebelMoney));
  c.goldMines = Math.max(1, Math.min(c.goldMines, 4));
  c.cities = Math.max(1, Math.min(c.cities, 4));
  sim.dirtyPixels = true;

  // Relocate occupier's capital if rebel took it
  relocateCapitalIfNeeded(sim, occ);

  // Establish immediate War of Independence
  sim.mapData.landNeighbors[countryId].add(occId);
  sim.mapData.landNeighbors[occId].add(countryId);
  setTreatyFlag(sim, countryId, occId, TREATY_ALLIANCE, false);
  setTreatyFlag(sim, countryId, occId, TREATY_WAR, true);
  sim.truceMonths[idxPair(countryId, occId)] = 0;
  sim.truceMonths[idxPair(occId, countryId)] = 0;
  setRelation(sim, countryId, occId, 10);
  sim.wars.push({ a: countryId, b: occId, startTotalDays: sim.totalDays });

  // Visual uprising flare particles over liberated territory
  const step = Math.max(1, Math.floor(finalTake.length / 22));
  for (let i = 0; i < finalTake.length && sim.particles.length < 220; i += step) {
    const idx = finalTake[i];
    sim.particles.push({
      x: idx % MAP_W,
      y: Math.floor(idx / MAP_W),
      r: 251,
      g: 146,
      b: 60,
      life: 10,
      maxLife: 10,
    });
  }

  updateAllEconomies(sim, false);

  const strength = getCountryRebellionStrength(c);
  pushChronicle(
    sim,
    'war',
    isAiUprising
      ? `¡REBELIÓN DE INDEPENDENCIA! ${getCountryName(c)} (fuerza ${strength}/100) se independiza y se rebela contra ${getCountryName(occ)} con ${c.army.toLocaleString('es-ES')} soldados.`
      : `¡REBELIÓN! ${getCountryName(c)} se independiza de ${getCountryName(occ)} con ${c.army.toLocaleString('es-ES')} soldados.`,
    countryId
  );

  if (!isAiUprising || occId === sim.playerId || countryId === sim.playerId) {
    soundEngine.playWarDeclared();
  }
  return true;
}

function processAbsorbedCountryRebellions(sim: SimulationState) {
  if (sim.outcome !== 'none') return;

  // Never interrupt a finished world conquest
  let aliveCount = 0;
  for (const c of sim.countries) {
    if (c.alive) aliveCount++;
  }
  if (aliveCount <= 1) return;

  let rebelTriggeredThisPulse = false;

  for (const c of sim.countries) {
    if (c.alive) {
      if (c.rebelUnrest !== 0) c.rebelUnrest = 0;
      continue;
    }
    // Human-controlled countries use their manual RebellionPanel in multiplayer
    if (c.id === sim.playerId || isHumanCountry(sim, c.id)) continue;

    const occId = c.annexedById;
    if (occId === null) continue;
    const occ = sim.countries[occId];
    if (!occ || !occ.alive || occ.pixels <= 4) continue;

    const strength = getCountryRebellionStrength(c);
    const occWars = getEnemies(sim, occId).length;
    const origCapX = sim.mapData.capitalX[c.id];
    const origCapY = sim.mapData.capitalY[c.id];
    const hasDefenseGarrison = occ.defenses.some(
      (d) => Math.hypot(d.x - origCapX, d.y - origCapY) <= d.radius + 8
    );
    const hasBarracksZone = isCountryCoveredByBarracks(sim, occ, c.id);

    // Very weak absorbed countries rarely accumulate unrest unless the occupier is severely strained
    if (strength < 16 && occ.army > 320 && occWars < 2) {
      c.rebelUnrest = Math.max(0, (c.rebelUnrest ?? 0) - 0.5);
      continue;
    }

    const isHard = sim.difficulty === 'hard';
    const strengthFactor = Math.max(0.04, (strength - 10) / 90);
    const expectedGarrison = Math.max(
      isHard ? 2500 : 300,
      computeInitialArmy(c.seed.military, sim.difficulty) * (isHard ? 0.85 : 1.15)
    );
    const gripRatio = occ.army / expectedGarrison;
    const warStrain = occWars >= 2 ? 1.55 : occWars === 1 ? 1.2 : 0.88;
    const garrisonMod = hasDefenseGarrison ? 0.42 : 1.0;
    const barracksMod = hasBarracksZone ? 1 - BARRACKS_REBELLION_REDUCTION : 1.0;
    const hardPlayerUnrestMod = isHard && occId === sim.playerId ? 1.35 : 1.0;

    let delta =
      (strengthFactor * 4.4 + (gripRatio < 1.0 ? (1.0 - gripRatio) * 3.8 : 0)) *
      warStrain *
      garrisonMod *
      barracksMod *
      hardPlayerUnrestMod;

    // A massive, well-garrisoned empire keeps weaker conquered nations calmer
    if (gripRatio >= 2.2 && (hasDefenseGarrison || hasBarracksZone) && strength < 55) {
      delta *= 0.25;
    }

    c.rebelUnrest = Math.min(100, (c.rebelUnrest ?? 0) + delta);

    if (c.rebelUnrest >= 100 && !rebelTriggeredThisPulse) {
      // Chance scaled by national strength so powerful absorbed countries erupt decisively
      const eruptionChance = Math.min(0.92, (isHard ? 0.36 : 0.28) + (strength / 100) * 0.65);
      if (Math.random() < eruptionChance) {
        const baseRebelArmy = Math.round(
          computeInitialArmy(c.seed.military, sim.difficulty) * (0.42 + (strength / 100) * 0.48)
        );
        const rebelArmy = Math.max(
          isHard ? 1200 : 110,
          Math.min(Math.round(occ.army * 0.62), baseRebelArmy)
        );
        const rebelMoney = Math.round(
          computeInitialMoney(c.seed.gdp, c.seed.military, sim.difficulty) * 0.75
        );
        const ok = executeCountryIndependenceRebellion(
          sim,
          c.id,
          occId,
          rebelArmy,
          rebelMoney,
          true
        );
        if (ok) {
          rebelTriggeredThisPulse = true;
        }
      }
    }
  }
}

export function startRebellion(
  sim: SimulationState,
  countryId: number
): { ok: boolean; error?: string } {
  const c = sim.countries[countryId];
  const slot = sim.humanPlayers[countryId];
  if (!c || c.alive || !slot) {
    return { ok: false, error: 'Tu país ya es independiente.' };
  }
  if (sim.outcome !== 'none') {
    return { ok: false, error: 'La partida ya ha terminado.' };
  }

  const status = getRebellionStatus(sim, countryId);
  if (status.occupierId === null) {
    return { ok: false, error: 'No hay país ocupante activo.' };
  }
  if (status.rebelArmy < status.requiredArmy) {
    return {
      ok: false,
      error: `Necesitas al menos la mitad del ejército de ${status.occupierName} (${status.requiredArmy} soldados).`,
    };
  }

  const ok = executeCountryIndependenceRebellion(
    sim,
    countryId,
    status.occupierId,
    Math.max(10, Math.round(slot.rebelArmy)),
    Math.max(300, Math.round(slot.rebelMoney)),
    false
  );
  if (!ok) {
    return { ok: false, error: 'No hay suficiente territorio ocupable para rebelarse.' };
  }

  slot.rebelArmy = 0;
  slot.rebelMoney = 0;
  return { ok: true };
}

export function respondToPendingProposal(sim: SimulationState, accept: boolean) {
  const prop = sim.pendingProposal;
  if (!prop) return;
  sim.pendingProposal = null;
  const from = sim.countries[prop.fromId];
  const player = sim.countries[sim.playerId];
  if (!from.alive || !player.alive) return;

  if (!accept) {
    addRelation(sim, prop.fromId, sim.playerId, -5);
    soundEngine.playClick();
    return;
  }

  if (prop.type === 'peace') {
    makePeace(sim, prop.fromId, sim.playerId);
  } else {
    setTreatyFlag(sim, prop.fromId, sim.playerId, TREATY_ALLIANCE, true);
    addRelation(sim, prop.fromId, sim.playerId, 10);
    pushChronicle(
      sim,
      'alliance',
      `${getCountryName(from)} y ${getCountryName(player)} firman una Alianza Estratégica.`,
      prop.fromId
    );
    soundEngine.playAllianceFormed();
  }
}

export function buildGoldMine(sim: SimulationState, countryId: number): string | null {
  const c = sim.countries[countryId];
  if (c.goldMines >= MAX_GOLD_MINES_TOTAL) {
    return `Ya alcanzaste el límite máximo de ${MAX_GOLD_MINES_TOTAL} Minas de Oro.`;
  }
  if (c.goldMinesBuiltThisMonth >= MAX_GOLD_MINES_PER_MONTH) {
    return `Solo puedes construir ${MAX_GOLD_MINES_PER_MONTH} Mina de Oro por mes.`;
  }
  const cost = getGoldMineCost(c, sim.difficulty);
  if (c.money < cost) return `Necesitas $${cost.toLocaleString('es-ES')} de dinero.`;
  c.money -= cost;
  c.goldMines++;
  c.goldMinePurchases++;
  c.goldMinesBuiltThisMonth++;
  updateAllEconomies(sim, false);
  if (countryId === sim.playerId) soundEngine.playBuildStructure('mine');
  return null;
}

export function buildCity(sim: SimulationState, countryId: number): string | null {
  const c = sim.countries[countryId];
  if (c.cities >= MAX_CITIES_TOTAL) {
    return `Ya alcanzaste el límite máximo de ${MAX_CITIES_TOTAL} Ciudades.`;
  }
  if (c.citiesBuiltThisMonth >= MAX_CITIES_PER_MONTH) {
    return `Solo puedes construir ${MAX_CITIES_PER_MONTH} Ciudades por mes.`;
  }
  const cost = getCityCost(c, sim.difficulty);
  if (c.money < cost) return `Necesitas $${cost.toLocaleString('es-ES')} de dinero.`;
  c.money -= cost;
  c.cities++;
  c.cityPurchases++;
  c.citiesBuiltThisMonth++;
  updateAllEconomies(sim, false);
  if (countryId === sim.playerId) soundEngine.playBuildStructure('city');
  return null;
}

export function buildPort(
  sim: SimulationState,
  countryId: number,
  towardCountryId?: number
): string | null {
  const c = sim.countries[countryId];
  const portCost = getPortCost(c);
  if (c.money < portCost) return `Necesitas $${portCost} de dinero.`;

  const candidates = getCoastalCandidates(sim, countryId);
  if (candidates.length === 0) {
    return 'Tu país no tiene costa al mar para construir un Puerto.';
  }

  // Filter out pixels too close to existing ports if possible
  let pool = candidates.filter((cand) =>
    c.ports.every((p) => Math.hypot(p.x - cand.x, p.y - cand.y) >= 16)
  );
  if (pool.length === 0) pool = candidates;

  let chosen = pool[Math.floor(Math.random() * pool.length)];

  if (towardCountryId !== undefined && towardCountryId !== countryId) {
    const target = sim.countries[towardCountryId];
    const dx = target.capitalX - c.capitalX;
    const dy = target.capitalY - c.capitalY;
    const len = Math.hypot(dx, dy) || 1;
    const dirX = dx / len;
    const dirY = dy / len;
    let bestScore = -999;
    for (const cand of pool) {
      const score = cand.nx * dirX + cand.ny * dirY;
      if (score > bestScore) {
        bestScore = score;
        chosen = cand;
      }
    }
  } else if (c.ports.length === 0) {
    // Pick midpoint coastal pixel facing outward
    chosen = pool[Math.floor(pool.length / 2)];
  }

  c.money -= portCost;
  c.ports.push(chosen);
  recomputeTradeRoutes(sim);
  updateAllEconomies(sim, false);
  if (countryId === sim.playerId) soundEngine.playBuildStructure('port');
  return null;
}

export function recruitSoldiers(sim: SimulationState, countryId: number): string | null {
  const c = sim.countries[countryId];
  const armyCap = getArmyCap(c, sim.difficulty);
  const recruitCost = getArmyRecruitCost(sim.difficulty);
  const recruitAmount = getArmyRecruitAmount(sim.difficulty);
  if (c.army >= armyCap) {
    return `Capacidad militar máxima alcanzada (${armyCap.toLocaleString('es-ES')}). Construye Ciudades, Cuarteles o conquista territorio para ampliarla.`;
  }
  if (c.money < recruitCost) {
    return `Necesitas $${recruitCost} para reclutar ${recruitAmount} soldados.`;
  }
  c.money -= recruitCost;
  c.army = Math.min(armyCap, c.army + recruitAmount);
  updateAllEconomies(sim, false);
  if (countryId === sim.playerId) soundEngine.playRecruit();
  return null;
}

export function getMaxRecruitableSoldiers(
  c: CountryState,
  difficulty: GameDifficulty = 'normal'
): number {
  if (!c.alive) return 0;
  const armyCap = getArmyCap(c, difficulty);
  const remainingCap = Math.max(0, armyCap - c.army);
  if (remainingCap <= 0) return 0;
  const recruitCost = getArmyRecruitCost(difficulty);
  const recruitAmount = getArmyRecruitAmount(difficulty);
  const affordable = Math.floor((c.money * recruitAmount) / recruitCost);
  return Math.max(0, Math.min(Math.floor(remainingCap), affordable));
}

export function recruitSoldiersMax(
  sim: SimulationState,
  countryId: number
): { ok: boolean; message: string; soldiersAdded: number; moneySpent: number } {
  const c = sim.countries[countryId];
  if (!c || !c.alive) {
    return { ok: false, message: 'País inactivo.', soldiersAdded: 0, moneySpent: 0 };
  }
  const armyCap = getArmyCap(c, sim.difficulty);
  const remainingCap = Math.max(0, armyCap - c.army);
  if (remainingCap < 1) {
    return {
      ok: false,
      message: `Capacidad militar máxima alcanzada (${armyCap.toLocaleString('es-ES')}). Construye Ciudades, Cuarteles o conquista territorio para ampliarla.`,
      soldiersAdded: 0,
      moneySpent: 0,
    };
  }
  const recruitCost = getArmyRecruitCost(sim.difficulty);
  const recruitAmount = getArmyRecruitAmount(sim.difficulty);
  const minCostPerSoldier = Math.ceil(recruitCost / recruitAmount);
  const affordableSoldiers = Math.floor((c.money * recruitAmount) / recruitCost);
  if (affordableSoldiers < 1) {
    return {
      ok: false,
      message: `Necesitas al menos $${minCostPerSoldier} para reclutar soldados.`,
      soldiersAdded: 0,
      moneySpent: 0,
    };
  }

  const soldiersAdded = Math.min(Math.floor(remainingCap), affordableSoldiers);
  const exactCost = (soldiersAdded * recruitCost) / recruitAmount;
  const hitsCap = soldiersAdded < affordableSoldiers;
  // Spend all available money if not capped by military capacity, otherwise spend exact cost for reaching cap
  const moneySpent = hitsCap ? Math.min(c.money, exactCost) : c.money;

  c.money = Math.max(0, c.money - moneySpent);
  c.army = Math.min(armyCap, c.army + soldiersAdded);
  updateAllEconomies(sim, false);
  if (countryId === sim.playerId) soundEngine.playRecruit();

  return {
    ok: true,
    soldiersAdded,
    moneySpent: Math.round(moneySpent),
    message: hitsCap
      ? `¡+${soldiersAdded.toLocaleString('es-ES')} soldados reclutados por $${Math.round(moneySpent).toLocaleString('es-ES')} (capacidad militar llena)!`
      : `¡+${soldiersAdded.toLocaleString('es-ES')} soldados reclutados gastando todo tu dinero ($${Math.round(moneySpent).toLocaleString('es-ES')})!`,
  };
}

export function buildDefenseAt(
  sim: SimulationState,
  countryId: number,
  x: number,
  y: number
): string | null {
  const c = sim.countries[countryId];
  if (!c.alive) return 'País inactivo.';
  if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) {
    return 'Posición fuera del mapa.';
  }
  if (sim.ownerGrid[y * MAP_W + x] !== countryId) {
    return 'Debes colocar la defensa dentro de tu propio territorio.';
  }
  if (c.defenses.some((d) => Math.hypot(d.x - x, d.y - y) < 6)) {
    return 'Ya existe una defensa muy cerca de ese punto.';
  }
  if (c.money < DEFENSE_COST) {
    return `Necesitas $${DEFENSE_COST} para construir una Defensa.`;
  }

  c.money -= DEFENSE_COST;
  c.defenses.push({ x, y, radius: DEFENSE_RADIUS });
  if (countryId === sim.playerId) soundEngine.playBuildStructure('defense');
  return null;
}

export function buildAntiNukeAt(
  sim: SimulationState,
  countryId: number,
  x: number,
  y: number
): string | null {
  const c = sim.countries[countryId];
  if (!c || !c.alive) return 'País inactivo.';
  if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) {
    return 'Posición fuera del mapa.';
  }
  if (sim.ownerGrid[y * MAP_W + x] !== countryId) {
    return 'Debes colocar el Antibombas dentro de tu propio territorio.';
  }
  if (c.antiNukes.some((a) => Math.hypot(a.x - x, a.y - y) < 8)) {
    return 'Ya existe un Antibombas muy cerca de ese punto.';
  }
  const antiNukeCost = getAntiNukeCost(sim.difficulty);
  if (c.money < antiNukeCost) {
    return `Necesitas $${antiNukeCost.toLocaleString('es-ES')} para construir un Antibombas.`;
  }

  c.money -= antiNukeCost;
  c.antiNukes.push({ x, y, radius: ANTI_NUKE_RADIUS });
  if (countryId === sim.playerId) soundEngine.playBuildStructure('defense');
  return null;
}

export function isCountryCoveredByBarracks(
  sim: SimulationState,
  occupier: CountryState,
  annexedCountryId: number
): boolean {
  if (!occupier.alive || !occupier.barracks || occupier.barracks.length === 0) return false;
  const origCapX = sim.mapData.capitalX[annexedCountryId];
  const origCapY = sim.mapData.capitalY[annexedCountryId];
  return occupier.barracks.some(
    (b) =>
      sim.ownerGrid[b.y * MAP_W + b.x] === occupier.id &&
      Math.hypot(b.x - origCapX, b.y - origCapY) <= b.radius
  );
}

export function buildBarracksAt(
  sim: SimulationState,
  countryId: number,
  x: number,
  y: number
): { ok: boolean; message: string } {
  const c = sim.countries[countryId];
  if (!c || !c.alive) return { ok: false, message: 'País inactivo.' };
  if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) {
    return { ok: false, message: 'Posición fuera del mapa.' };
  }
  if (sim.ownerGrid[y * MAP_W + x] !== countryId) {
    return { ok: false, message: 'Debes colocar el Cuartel Militar dentro de tu propio territorio.' };
  }
  if (c.barracks.some((b) => Math.hypot(b.x - x, b.y - y) < 8)) {
    return { ok: false, message: 'Ya existe un Cuartel Militar muy cerca de ese punto.' };
  }
  const barracksCost = getBarracksCost(sim.difficulty);
  if (c.money < barracksCost) {
    return {
      ok: false,
      message: `Necesitas $${barracksCost.toLocaleString('es-ES')} para construir un Cuartel Militar.`,
    };
  }

  // Track which annexed territories were NOT yet covered by an existing barracks
  const newlyCoveredRebels: CountryState[] = [];
  for (const other of sim.countries) {
    if (other.alive || other.annexedById !== countryId) continue;
    const origCapX = sim.mapData.capitalX[other.id];
    const origCapY = sim.mapData.capitalY[other.id];
    const inNewRadius = Math.hypot(x - origCapX, y - origCapY) <= BARRACKS_RADIUS;
    if (inNewRadius && !isCountryCoveredByBarracks(sim, c, other.id)) {
      newlyCoveredRebels.push(other);
    }
  }

  c.money -= barracksCost;
  c.barracks.push({ x, y, radius: BARRACKS_RADIUS });

  const pacifiedNames: string[] = [];
  for (const reb of newlyCoveredRebels) {
    if ((reb.rebelUnrest ?? 0) > 0) {
      reb.rebelUnrest = Math.max(
        0,
        Math.round((reb.rebelUnrest ?? 0) * (1 - BARRACKS_REBELLION_REDUCTION))
      );
      pacifiedNames.push(getCountryName(reb));
    }
  }

  if (countryId === sim.playerId) soundEngine.playBuildStructure('defense');

  const zoneNote =
    pacifiedNames.length > 0
      ? ` Rebeldía -50% en ${pacifiedNames.slice(0, 3).join(', ')}${pacifiedNames.length > 3 ? ` y ${pacifiedNames.length - 3} más` : ''}.`
      : ` Radio ${BARRACKS_RADIUS * 10} km (-50% rebeldía en su zona).`;

  return {
    ok: true,
    message: `¡Cuartel Militar construido! +${BARRACKS_ARMY_CAP_BONUS} capacidad militar.${zoneNote}`,
  };
}

export function isPixelIrradiated(sim: SimulationState, px: number, py: number): boolean {
  for (const c of sim.countries) {
    const s = c.lastNukeStrike;
    if (!s) continue;
    if (sim.totalDays - s.totalDays > NUKE_FALLOUT_DAYS) continue;
    const dx = px - s.x;
    const dy = py - s.y;
    if (dx * dx + dy * dy <= s.radius * s.radius) {
      return true;
    }
  }
  return false;
}

export function launchNukeAt(
  sim: SimulationState,
  attackerId: number,
  x: number,
  y: number
): { ok: boolean; message: string } {
  const att = sim.countries[attackerId];
  if (!att || !att.alive) {
    return { ok: false, message: 'Tu país debe estar activo para lanzar bombas nucleares.' };
  }
  if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) {
    return { ok: false, message: 'Objetivo fuera del mapa.' };
  }
  if (
    (sim.nuclearNonProliferationUntilDay ?? 0) > sim.totalDays &&
    !(attackerId === sim.playerId && sim.adminNoNukeCooldown)
  ) {
    const remDays = (sim.nuclearNonProliferationUntilDay ?? 0) - sim.totalDays;
    return {
      ok: false,
      message: `Tratado de No Proliferación Nuclear vigente (${remDays} días restantes).`,
    };
  }
  if ((att.nukeCooldownDays ?? 0) > 0) {
    return {
      ok: false,
      message: `Misil nuclear en recarga (${att.nukeCooldownDays} días restantes).`,
    };
  }
  const nukeCost = getNukeCost(sim, attackerId);
  if (att.money < nukeCost) {
    return {
      ok: false,
      message: `Necesitas $${nukeCost.toLocaleString('es-ES')} para lanzar una Bomba Nuclear.`,
    };
  }

  const centerOwner = sim.ownerGrid[y * MAP_W + x];
  if (centerOwner === attackerId) {
    return { ok: false, message: 'No puedes lanzar una bomba nuclear sobre tu propio territorio.' };
  }
  if (centerOwner >= 0 && hasTreaty(sim, attackerId, centerOwner, TREATY_ALLIANCE)) {
    return {
      ok: false,
      message: `No puedes lanzar una bomba nuclear sobre tu aliado ${getCountryName(sim.countries[centerOwner])}.`,
    };
  }

  // Scan blast circle of NUKE_RADIUS (19 px, slightly smaller than DEFENSE_RADIUS = 24 px)
  const r2 = NUKE_RADIUS * NUKE_RADIUS;
  const minX = Math.max(0, x - NUKE_RADIUS);
  const maxX = Math.min(MAP_W - 1, x + NUKE_RADIUS);
  const minY = Math.max(0, y - NUKE_RADIUS);
  const maxY = Math.min(MAP_H - 1, y + NUKE_RADIUS);

  const hitCounts = new Map<number, number>();
  for (let py = minY; py <= maxY; py++) {
    const dy = py - y;
    const row = py * MAP_W;
    for (let px = minX; px <= maxX; px++) {
      const dx = px - x;
      if (dx * dx + dy * dy > r2) continue;
      const oid = sim.ownerGrid[row + px];
      if (oid < 0 || oid === attackerId) continue;
      if (hasTreaty(sim, attackerId, oid, TREATY_ALLIANCE)) continue;
      const target = sim.countries[oid];
      if (!target || !target.alive) continue;
      hitCounts.set(oid, (hitCounts.get(oid) ?? 0) + 1);
    }
  }

  if (hitCounts.size === 0) {
    return {
      ok: false,
      message: 'Debes apuntar a territorio extranjero enemigo o neutral (no al océano).',
    };
  }

  // Check if any hostile/defending nation's Antibombas radar intercepts the incoming nuclear warhead
  let interceptor: { defenderId: number; station: DefenseCoord; distSq: number } | null = null;
  for (const other of sim.countries) {
    if (!other.alive || other.id === attackerId || other.antiNukes.length === 0) continue;
    if ((other.antiNukeSabotagedUntilDay ?? 0) > sim.totalDays) continue; // Sabotaged by espionage!
    if (hasTreaty(sim, attackerId, other.id, TREATY_ALLIANCE)) continue;
    for (const an of other.antiNukes) {
      // Only operational if the defender still controls the station tile
      if (sim.ownerGrid[an.y * MAP_W + an.x] !== other.id) continue;
      const dx = an.x - x;
      const dy = an.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= an.radius * an.radius) {
        if (!interceptor || dSq < interceptor.distSq) {
          interceptor = { defenderId: other.id, station: an, distSq: dSq };
        }
      }
    }
  }

  if (interceptor) {
    const def = sim.countries[interceptor.defenderId];
    att.money = Math.max(0, att.money - nukeCost);
    att.nukeCooldownDays = NUKE_COOLDOWN_DAYS;
    att.aggressiveExpansion = Math.min(100, att.aggressiveExpansion + 8);
    sim.globalTension = Math.min(100, sim.globalTension + 5);

    sim.nukeIntercepts = [
      ...sim.nukeIntercepts.filter((r) => sim.totalDays - r.totalDays <= 12).slice(-11),
      {
        id: sim.nextIdCounter++,
        defenderId: def.id,
        attackerId,
        fromX: interceptor.station.x,
        fromY: interceptor.station.y,
        targetX: x,
        targetY: y,
        totalDays: sim.totalDays,
      },
    ];

    // Attempting a nuclear launch still triggers war & diplomatic fallout with the targeted nation
    const affectedIds = new Set<number>([def.id]);
    if (centerOwner >= 0 && centerOwner !== attackerId && !hasTreaty(sim, attackerId, centerOwner, TREATY_ALLIANCE)) {
      affectedIds.add(centerOwner);
    }
    for (const tid of affectedIds) {
      addRelation(sim, attackerId, tid, -25);
      if (!hasTreaty(sim, attackerId, tid, TREATY_WAR)) {
        sim.truceMonths[idxPair(attackerId, tid)] = 0;
        sim.truceMonths[idxPair(tid, attackerId)] = 0;
        setTreatyFlag(sim, attackerId, tid, TREATY_WAR, true);
        sim.wars.push({ a: attackerId, b: tid, startTotalDays: sim.totalDays });
      }
    }

    // Cyan defensive interception particles at target point
    for (let i = 0; i < 24; i++) {
      const angle = (Math.PI * 2 * i) / 24 + Math.random() * 0.15;
      const dist = Math.random() * 8;
      const px = Math.max(0, Math.min(MAP_W - 1, Math.round(x + Math.cos(angle) * dist)));
      const py = Math.max(0, Math.min(MAP_H - 1, Math.round(y + Math.sin(angle) * dist)));
      sim.particles.push({
        x: px,
        y: py,
        r: i % 3 === 0 ? 224 : 34,
        g: i % 3 === 0 ? 242 : 211,
        b: i % 3 === 0 ? 254 : 238,
        life: 12,
        maxLife: 12,
      });
    }

    pushChronicle(
      sim,
      'event',
      `¡ANTIBOMBAS! El radar de ${getCountryName(def)} interceptó y destruyó en el aire la bomba nuclear de ${getCountryName(att)}.`,
      def.id
    );

    if (attackerId === sim.playerId || def.id === sim.playerId || hitCounts.has(sim.playerId)) {
      soundEngine.playAntiNukeIntercept();
    }

    return {
      ok: true,
      message: `¡Bomba nuclear interceptada! El radar Antibombas de ${getCountryName(def)} derribó el misil sin daños.`,
    };
  }

  att.money = Math.max(0, att.money - nukeCost);
  att.nukeCooldownDays = NUKE_COOLDOWN_DAYS;
  att.lastNukeStrike = {
    id: sim.nextIdCounter++,
    x,
    y,
    radius: NUKE_RADIUS,
    totalDays: sim.totalDays,
  };
  att.aggressiveExpansion = Math.min(100, att.aggressiveExpansion + 18);
  sim.globalTension = Math.min(100, sim.globalTension + 12);
  sim.globalStability = Math.max(10, sim.globalStability - 6);

  let totalArmyDestroyed = 0;
  let totalDefensesDestroyed = 0;
  let totalInfraDestroyed = 0;
  const struckNames: string[] = [];
  const struckCapitals: string[] = [];

  for (const [tid, hitPixels] of hitCounts.entries()) {
    const target = sim.countries[tid];
    const hitRatio = Math.min(1, hitPixels / Math.max(1, target.pixels));
    const capDx = target.capitalX - x;
    const capDy = target.capitalY - y;
    const capitalHit = capDx * capDx + capDy * capDy <= r2;

    // Destroy defenses and ports inside blast radius
    const prevDefCount = target.defenses.length;
    target.defenses = target.defenses.filter(
      (d) => (d.x - x) ** 2 + (d.y - y) ** 2 > r2
    );
    totalDefensesDestroyed += prevDefCount - target.defenses.length;

    target.ports = target.ports.filter(
      (p) => (p.x - x) ** 2 + (p.y - y) ** 2 > r2
    );
    target.antiNukes = target.antiNukes.filter(
      (a) => (a.x - x) ** 2 + (a.y - y) ** 2 > r2
    );
    target.barracks = target.barracks.filter(
      (b) => (b.x - x) ** 2 + (b.y - y) ** 2 > r2
    );

    // Severe army devastation scaled by coverage + capital strike
    const pctLoss = Math.min(0.62, 0.24 + hitRatio * 0.34 + (capitalHit ? 0.16 : 0));
    const rawLoss = Math.max(
      Math.round(80 + hitRatio * 140),
      Math.round(target.army * pctLoss)
    );
    const actualArmyLoss = Math.max(0, Math.min(Math.round(target.army - 10), rawLoss));
    target.army = Math.max(10, Math.round(target.army - actualArmyLoss));
    totalArmyDestroyed += actualArmyLoss;

    // Infrastructure & treasury damage
    const citiesLost = Math.min(
      target.cities,
      Math.max(hitRatio >= 0.14 || capitalHit ? 1 : 0, Math.min(3, Math.round(hitRatio * 3.5)))
    );
    const minesLost = Math.min(
      target.goldMines,
      Math.max(hitRatio >= 0.14 || capitalHit ? 1 : 0, Math.min(3, Math.round(hitRatio * 3.5)))
    );
    target.cities = Math.max(0, target.cities - citiesLost);
    target.goldMines = Math.max(0, target.goldMines - minesLost);
    totalInfraDestroyed += citiesLost + minesLost;

    const moneyBurnPct = Math.min(0.32, 0.1 + hitRatio * 0.15 + (capitalHit ? 0.08 : 0));
    target.money = Math.max(0, Math.round(target.money * (1 - moneyBurnPct)));

    if (capitalHit) {
      struckCapitals.push(target.seed.capital);
    }
    struckNames.push(getCountryName(target));

    // Automatically enters war with struck nations (missile strike is an act of war)
    addRelation(sim, attackerId, tid, -35);
    if (!hasTreaty(sim, attackerId, tid, TREATY_WAR)) {
      sim.truceMonths[idxPair(attackerId, tid)] = 0;
      sim.truceMonths[idxPair(tid, attackerId)] = 0;
      setTreatyFlag(sim, attackerId, tid, TREATY_WAR, true);
      sim.wars.push({ a: attackerId, b: tid, startTotalDays: sim.totalDays });
      if (!sim.mapData.landNeighbors[attackerId].has(tid) && att.ports.length > 0) {
        launchNavalLandingFromPort(sim, attackerId, tid);
      }
    }
  }

  // Slight global diplomatic fallout for using nuclear weapons
  for (const other of sim.countries) {
    if (!other.alive || other.id === attackerId || hitCounts.has(other.id)) continue;
    addRelation(sim, attackerId, other.id, -4);
  }

  // Dramatic blast particles inside NUKE_RADIUS
  const particleCount = 42;
  for (let i = 0; i < particleCount; i++) {
    const angle = (Math.PI * 2 * i) / particleCount + Math.random() * 0.2;
    const dist = Math.random() * NUKE_RADIUS;
    const px = Math.max(0, Math.min(MAP_W - 1, Math.round(x + Math.cos(angle) * dist)));
    const py = Math.max(0, Math.min(MAP_H - 1, Math.round(y + Math.sin(angle) * dist)));
    const isCore = dist < NUKE_RADIUS * 0.45;
    sim.particles.push({
      x: px,
      y: py,
      r: isCore ? 255 : 249,
      g: isCore ? 245 : 115,
      b: isCore ? 175 : 22,
      life: 14,
      maxLife: 14,
    });
  }

  updateAllEconomies(sim, false);

  const primaryNames = struckNames.slice(0, 3).join(', ');
  const capSuffix =
    struckCapitals.length > 0 ? ` (impacto directo en ${struckCapitals[0]})` : '';
  pushChronicle(
    sim,
    'war',
    `¡ATAQUE NUCLEAR! ${getCountryName(att)} detonó una bomba nuclear sobre ${primaryNames}${capSuffix}: -${totalArmyDestroyed.toLocaleString('es-ES')} soldados y ${totalDefensesDestroyed} defensas destruidas.`,
    attackerId
  );
  recordTimelapseSnapshot(
    sim,
    `Ataque nuclear de ${getCountryName(att)} sobre ${primaryNames}`,
    'nuke'
  );
  maybeTriggerMultilateralCrisis(sim, 'nuclear_crisis', attackerId);

  if (attackerId === sim.playerId || hitCounts.has(sim.playerId)) {
    soundEngine.playNuclearExplosion();
  }

  return {
    ok: true,
    message: `¡Impacto nuclear sobre ${primaryNames}! -${totalArmyDestroyed.toLocaleString('es-ES')} soldados enemigos${totalDefensesDestroyed > 0 ? `, ${totalDefensesDestroyed} defensas` : ''}${totalInfraDestroyed > 0 ? ` y ${totalInfraDestroyed} estructuras` : ''} destruidas.`,
  };
}

function launchNavalLandingFromPort(sim: SimulationState, attackerId: number, defenderId: number) {
  const att = sim.countries[attackerId];
  const def = sim.countries[defenderId];
  if (!att.alive || !def.alive) return;

  let fromX = att.capitalX;
  let fromY = att.capitalY;
  const port = getDirectionalPort(sim, attackerId, defenderId) ?? att.ports[0];
  if (port) {
    fromX = port.x;
    fromY = port.y;
  } else {
    const attCoast = getCoastalCandidates(sim, attackerId);
    if (attCoast.length === 0) return;
    fromX = attCoast[0].x;
    fromY = attCoast[0].y;
  }

  const defCoast = getCoastalCandidates(sim, defenderId);
  let targetX = def.capitalX;
  let targetY = def.capitalY;

  if (defCoast.length > 0) {
    // Pick enemy coast closest to the attacker's staging point
    let bestD = Infinity;
    for (const dc of defCoast) {
      const d = (dc.x - fromX) ** 2 + (dc.y - fromY) ** 2;
      if (d < bestD) {
        bestD = d;
        targetX = dc.x;
        targetY = dc.y;
      }
    }
  } else if (sim.ownerGrid[targetY * MAP_W + targetX] !== defenderId) {
    for (let y = def.bboxMinY; y <= def.bboxMaxY; y++) {
      const row = y * MAP_W;
      let found = false;
      for (let x = def.bboxMinX; x <= def.bboxMaxX; x++) {
        if (sim.ownerGrid[row + x] === defenderId) {
          targetX = x;
          targetY = y;
          found = true;
          break;
        }
      }
      if (found) break;
    }
  }

  sim.invasions.push({
    id: sim.nextIdCounter++,
    attackerId,
    defenderId,
    fromX,
    fromY,
    targetX,
    targetY,
    progress: 0,
  });
}

export function stabilizeSimulationStats(sim: SimulationState) {
  for (const c of sim.countries) {
    c.goldMines = Math.max(0, Math.min(MAX_GOLD_MINES_TOTAL, Math.round(c.goldMines)));
    c.cities = Math.max(0, Math.min(MAX_CITIES_TOTAL, Math.round(c.cities)));
    c.monthlyIncomeBonus = Math.max(
      0,
      Math.min(MAX_MONTHLY_INCOME_BONUS, Math.round(c.monthlyIncomeBonus))
    );
    if (!c.alive) {
      c.netIncome = 0;
      continue;
    }
    const armyCap = getArmyCap(c, sim.difficulty);
    const moneyCap = getMoneyCap(c, sim.difficulty);
    if (c.army > armyCap) c.army = armyCap;
    if (c.money > moneyCap) c.money = moneyCap;
  }
  updateAllEconomies(sim, false);
}

export interface FocusRequirementCheck {
  label: string;
  met: boolean;
}

export interface FocusNodeStatus {
  completed: boolean;
  parentsMet: boolean;
  canComplete: boolean;
  checks: FocusRequirementCheck[];
}

export interface EmpireTargetStatus {
  countryId: number;
  iso2: string;
  name: string;
  conquered: boolean;
  ownedPct: number;
}

export function getEmpireTargetProgress(
  sim: SimulationState,
  countryId: number,
  targetIso2s: string[]
): EmpireTargetStatus[] {
  const targets = targetIso2s
    .map((iso) => sim.countries.find((other) => other.seed.iso2 === iso))
    .filter((other): other is CountryState => Boolean(other && other.id !== countryId));

  if (targets.length === 0) return [];

  const targetIndexById = new Int16Array(sim.countries.length).fill(-1);
  targets.forEach((t, idx) => {
    targetIndexById[t.id] = idx;
  });

  const origCounts = new Int32Array(targets.length);
  const ownedCounts = new Int32Array(targets.length);
  const origGrid = sim.mapData.ownerGrid;
  const curGrid = sim.ownerGrid;

  for (let i = 0; i < origGrid.length; i++) {
    const orig = origGrid[i];
    if (orig < 0) continue;
    const tIdx = targetIndexById[orig];
    if (tIdx < 0) continue;
    origCounts[tIdx]++;
    if (curGrid[i] === countryId) {
      ownedCounts[tIdx]++;
    }
  }

  return targets.map((t, idx) => {
    const origPx = origCounts[idx];
    const ownedPx = ownedCounts[idx];
    const annexedDirectly = !t.alive && t.annexedById === countryId;
    const ownedPct =
      origPx > 0
        ? Math.min(100, Math.round((ownedPx / origPx) * 100))
        : annexedDirectly
          ? 100
          : 0;
    const conquered =
      annexedDirectly ||
      (origPx > 0 && ownedPx >= Math.max(1, Math.ceil(origPx * 0.75)));
    return {
      countryId: t.id,
      iso2: t.seed.iso2,
      name: getCountryName(t),
      conquered,
      ownedPct: conquered ? 100 : ownedPct,
    };
  });
}

export function getEmpirePreviewBounds(
  sim: SimulationState,
  ownerCountryId: number,
  targetCountryIds: number[]
): { x: number; y: number; zoom: number } {
  const included = new Set<number>([ownerCountryId, ...targetCountryIds]);
  const origGrid = sim.mapData.ownerGrid;
  let minX = MAP_W;
  let maxX = 0;
  let minY = MAP_H;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < MAP_H; y++) {
    const row = y * MAP_W;
    for (let x = 0; x < MAP_W; x++) {
      const orig = origGrid[row + x];
      if (orig >= 0 && included.has(orig)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found) {
    const owner = sim.countries[ownerCountryId];
    return {
      x: owner ? owner.capitalX : MAP_W / 2,
      y: owner ? owner.capitalY : MAP_H / 2,
      zoom: 2.2,
    };
  }

  const spanX = Math.max(24, maxX - minX + 16);
  const spanY = Math.max(18, maxY - minY + 14);
  // Fit bounding box comfortably with padding on both desktop & mobile
  const zoomX = (MAP_W / spanX) * 0.62;
  const zoomY = (MAP_H / spanY) * 0.56;
  const zoom = Math.max(1.05, Math.min(4.8, Math.min(zoomX, zoomY)));

  return {
    x: (minX + maxX) * 0.5,
    y: (minY + maxY) * 0.5,
    zoom,
  };
}

export function evaluateFocusNodeStatus(
  sim: SimulationState,
  countryId: number,
  node: FocusNode
): FocusNodeStatus {
  const c = sim.countries[countryId];
  if (!c) {
    return { completed: false, parentsMet: false, canComplete: false, checks: [] };
  }
  const doneSet = new Set(c.completedFocusIds ?? []);
  const completed = doneSet.has(node.id);
  const parentsMet =
    node.parents.length === 0
      ? true
      : node.requireAnyParent
        ? node.parents.some((pid) => doneSet.has(pid))
        : node.parents.every((pid) => doneSet.has(pid));

  const checks: FocusRequirementCheck[] = [];
  const req = node.requirements;

  if (req.moneyCost > 0) {
    checks.push({
      label: `Tesoro: $${req.moneyCost.toLocaleString('es-ES')} (tienes $${Math.round(c.money).toLocaleString('es-ES')})`,
      met: completed || c.money >= req.moneyCost,
    });
  }

  if (req.minGoldMines) {
    checks.push({
      label: `Minas de Oro: ${c.goldMines}/${req.minGoldMines}`,
      met: completed || c.goldMines >= req.minGoldMines,
    });
  }

  if (req.minCities) {
    checks.push({
      label: `Ciudades: ${c.cities}/${req.minCities}`,
      met: completed || c.cities >= req.minCities,
    });
  }

  if (req.minArmy) {
    checks.push({
      label: `Ejército: ${Math.round(c.army).toLocaleString('es-ES')}/${req.minArmy.toLocaleString('es-ES')}`,
      met: completed || c.army >= req.minArmy,
    });
  }

  if (req.minAllies) {
    const allyCount = getAllies(sim, countryId).length;
    checks.push({
      label: `Alianzas activas: ${allyCount}/${req.minAllies}`,
      met: completed || allyCount >= req.minAllies,
    });
  }

  if (req.historicalTargetIso2 && req.historicalTargetIso2.length > 0) {
    const targetProgress = getEmpireTargetProgress(sim, countryId, req.historicalTargetIso2);
    for (const tp of targetProgress) {
      checks.push({
        label: tp.conquered
          ? `Invadir ${tp.name} (Conquistado)`
          : tp.ownedPct > 0
            ? `Invadir ${tp.name} (${tp.ownedPct}% controlado)`
            : `Invadir ${tp.name}`,
        met: completed || tp.conquered,
      });
    }
  } else if (req.minExpansionPct) {
    const expandedEnough =
      c.pixels >= Math.round(c.initialPixels * (1 + req.minExpansionPct / 100)) ||
      c.pixels - c.initialPixels >= 15;
    checks.push({
      label: `Expandir territorio +${req.minExpansionPct}%`,
      met: completed || expandedEnough,
    });
  }

  const canComplete = c.alive && !completed && parentsMet && checks.every((ch) => ch.met);
  return { completed, parentsMet, canComplete, checks };
}

export function completeFocusNode(
  sim: SimulationState,
  countryId: number,
  nodeId: string
): { ok: boolean; message: string } {
  const c = sim.countries[countryId];
  if (!c || !c.alive) {
    return { ok: false, message: 'Tu país debe estar activo para completar hitos históricos.' };
  }
  const tree = getCountryGenealogyTree(c.seed);
  const node = tree.nodes.find((n) => n.id === nodeId);
  if (!node) {
    return { ok: false, message: 'Hito histórico no encontrado.' };
  }

  const status = evaluateFocusNodeStatus(sim, countryId, node);
  if (status.completed) {
    return { ok: false, message: 'Este hito histórico ya fue completado.' };
  }
  if (!status.parentsMet) {
    return { ok: false, message: 'Primero debes completar el hito anterior del árbol.' };
  }
  const failed = status.checks.find((ch) => !ch.met);
  if (failed) {
    return { ok: false, message: `Requisito pendiente: ${failed.label}.` };
  }

  const prevName = getCountryName(c);
  c.money = Math.max(0, c.money - node.requirements.moneyCost);
  c.completedFocusIds = [...(c.completedFocusIds ?? []), node.id];

  const eff = node.effects;
  if (eff.incomeBonus) {
    c.focusIncomeBonus = Math.min(20, (c.focusIncomeBonus ?? 0) + eff.incomeBonus);
  }
  if (eff.armyCapBonus) {
    c.focusArmyCapBonus = Math.min(1200, (c.focusArmyCapBonus ?? 0) + eff.armyCapBonus);
  }
  if (eff.defenseBonusPct) {
    c.focusDefenseBonus = Math.min(30, (c.focusDefenseBonus ?? 0) + eff.defenseBonusPct);
  }
  if (eff.moneyBonus) {
    c.money = Math.min(getMoneyCap(c), c.money + eff.moneyBonus);
  }
  if (eff.armyBonus) {
    c.army = Math.min(getArmyCap(c), c.army + eff.armyBonus);
  }
  if (eff.relationsContinentDelta) {
    for (const other of sim.countries) {
      if (other.alive && other.id !== countryId && other.seed.continent === c.seed.continent) {
        if (!hasTreaty(sim, countryId, other.id, TREATY_WAR)) {
          addRelation(sim, countryId, other.id, eff.relationsContinentDelta);
        }
      }
    }
  }

  let renamedTo: string | null = null;
  if (eff.newName) {
    c.customName = eff.newName;
    renamedTo = eff.newName;
  }

  updateAllEconomies(sim, false);

  if (renamedTo) {
    pushChronicle(
      sim,
      'event',
      `¡${prevName} completa «${node.title}» y renace oficialmente como ${renamedTo}!`,
      countryId
    );
    if (countryId === sim.playerId) {
      soundEngine.playAnnexation(true);
    }
    return {
      ok: true,
      message: `¡Histórico! ${prevName} ahora se llama ${renamedTo}.`,
    };
  }

  pushChronicle(
    sim,
    'event',
    `${getCountryName(c)} completa el hito «${node.title}» (${node.era}).`,
    countryId
  );
  if (countryId === sim.playerId) {
    soundEngine.playEvent();
  }
  return {
    ok: true,
    message: `Hito «${node.title}» completado con éxito.`,
  };
}

function updateAllEconomies(sim: SimulationState, applyMonthlyGrowth: boolean) {
  const mineIncome = getGoldMineIncome(sim.difficulty);
  const cityIncome = getCityIncome(sim.difficulty);
  for (const c of sim.countries) {
    if (!c.alive) {
      c.netIncome = 0;
      continue;
    }

    const armyCap = getArmyCap(c, sim.difficulty);

    if (applyMonthlyGrowth) {
      // Crecimiento logístico del ejército: frena suavemente al acercarse a la capacidad militar
      if (c.army < armyCap) {
        const headroom = Math.max(0, 1 - c.army / armyCap);
        const baseGrowth =
          5 + Math.min(30, Math.floor(c.cities * 1.1 + Math.sqrt(Math.max(1, c.pixels)) * 0.4));
        const monthlyArmyGrowth = Math.max(1, Math.round(baseGrowth * headroom));
        c.army = Math.min(armyCap, c.army + monthlyArmyGrowth);
      } else if (c.army > armyCap) {
        if (!(c.id === sim.playerId && sim.adminInfiniteArmy) && !(c.emergencyStandSecondsLeft && c.emergencyStandSecondsLeft > 0)) {
          const excess = c.army - armyCap;
          c.army = Math.max(armyCap, Math.round(c.army - Math.max(5, excess * 0.15)));
        }
      }

      // Crecimiento económico moderado: +$1/seg cada enero (hasta +10 máximo)
      if (sim.month === 1 && c.monthlyIncomeBonus < MAX_MONTHLY_INCOME_BONUS) {
        c.monthlyIncomeBonus = Math.min(
          MAX_MONTHLY_INCOME_BONUS,
          c.monthlyIncomeBonus + MONTHLY_INCOME_GROWTH
        );
      }

      if (c.aggressiveExpansion > 0) {
        c.aggressiveExpansion = Math.max(0, c.aggressiveExpansion - 1);
      }
    }

    // Último Bastión activo: detiene por completo los ingresos por segundo mientras dura el efecto (15s)
    if ((c.emergencyStandSecondsLeft ?? 0) > 0) {
      c.netIncome = 0;
      continue;
    }

    const baseTerritoryIncome = Math.max(
      sim.difficulty === 'hard' ? 12 : 3,
      Math.round(Math.sqrt(Math.max(1, c.pixels)) * (sim.difficulty === 'hard' ? 1.5 : 0.45))
    );
    const minesIncome = c.goldMines * mineIncome;
    const citiesIncome = c.cities * cityIncome;
    // Maritime Trade Routes multiplier on Cities & Gold Mines (+15% per active route, +22% with Naval Hegemony)
    const tradeInfo = getTradeRouteSummary(sim, c.id);
    const tradeMultiplier = 1 + tradeInfo.bonusPct / 100;
    const embargoMultiplier = (c.embargoUntilDay ?? 0) > sim.totalDays ? 0.6 : 1.0;
    const boostedIndustryIncome = Math.round((minesIncome + citiesIncome) * tradeMultiplier * embargoMultiplier);
    const cappedBonus = Math.min(MAX_MONTHLY_INCOME_BONUS, Math.max(0, c.monthlyIncomeBonus));
    const focusBonus = Math.min(20, Math.max(0, c.focusIncomeBonus ?? 0));

    const normalArmy = Math.min(c.army, armyCap);
    const excessArmy =
      c.id === sim.playerId && sim.adminInfiniteArmy ? 0 : Math.max(0, c.army - armyCap);
    const armyUpkeep = Math.round(normalArmy * 0.004 + excessArmy * 0.015);
    const rawNet = baseTerritoryIncome + boostedIndustryIncome + cappedBonus + focusBonus - armyUpkeep;

    c.netIncome = excessArmy > 0 ? Math.max(-25, rawNet) : Math.max(2, rawNet);
  }
}

export function stepSimulationSecond(sim: SimulationState) {
  if (sim.activeEvent || sim.outcome !== 'none') return;
  sim.elapsedSeconds++;
  for (let i = sim.particles.length - 1; i >= 0; i--) {
    sim.particles[i].life--;
    if (sim.particles[i].life <= 0) {
      sim.particles.splice(i, 1);
    }
  }
  updateAllEconomies(sim, false);
  const isHard = sim.difficulty === 'hard';
  let anyEmergencyEnded = false;
  for (const c of sim.countries) {
    if (!c.alive) continue;
    const isAdminPlayer = c.id === sim.playerId;
    const inEmergencyStand = (c.emergencyStandSecondsLeft ?? 0) > 0;
    if ((c.emergencyStandCooldownSeconds ?? 0) > 0) {
      c.emergencyStandCooldownSeconds = Math.max(0, (c.emergencyStandCooldownSeconds ?? 0) - 1);
    }
    if (isAdminPlayer && sim.adminInfiniteMoney) {
      c.money = Math.max(c.money, 999_999_999);
    } else if (!inEmergencyStand) {
      const moneyCap = getMoneyCap(c, sim.difficulty);
      if (isAdminPlayer && c.money > moneyCap) {
        c.money = Math.max(0, Math.round(c.money + c.netIncome));
      } else {
        c.money = Math.max(0, Math.min(moneyCap, Math.round(c.money + c.netIncome)));
      }
    }
    if (inEmergencyStand) {
      c.emergencyStandSecondsLeft = Math.max(0, (c.emergencyStandSecondsLeft ?? 0) - 1);
      if (c.emergencyStandSecondsLeft === 0) {
        anyEmergencyEnded = true;
      }
    }
    if (isAdminPlayer && sim.adminInfiniteArmy) {
      c.army = Math.max(c.army, 999_999);
    }
    if (isAdminPlayer && sim.adminNoNukeCooldown) {
      c.nukeCooldownDays = 0;
    }
    if (isHard) {
      const armyCap = getArmyCap(c, 'hard');
      const isPlayer = c.id === sim.playerId || isHumanCountry(sim, c.id);
      const gain = isPlayer ? HARD_PLAYER_ARMY_PER_SECOND : HARD_AI_ARMY_PER_SECOND;
      if (c.army < armyCap) {
        c.army = Math.min(armyCap, c.army + gain);
      }
    }
  }
  if (anyEmergencyEnded) {
    updateAllEconomies(sim, false);
  }
  if (sim.countries[sim.playerId]?.alive && sim.countries[sim.playerId].netIncome > 0) {
    soundEngine.playMoneyEarned(true);
  }

  // Underground rebellion income for annexed human players in multiplayer
  if (sim.isMultiplayer && sim.outcome === 'none') {
    for (const key of Object.keys(sim.humanPlayers)) {
      const cid = Number(key);
      const slot = sim.humanPlayers[cid];
      const country = sim.countries[cid];
      if (slot && country && !country.alive) {
        slot.rebelMoney = Math.min(25000, slot.rebelMoney + REBEL_INCOME_PER_SECOND);
      }
    }
  }

  if (sim.elapsedSeconds <= 4 || sim.elapsedSeconds % 3 === 0) {
    const p = sim.countries[sim.playerId];
    const nextPoint: PlayerHistoryPoint = {
      label: `${sim.elapsedSeconds}s`,
      dateLabel: formatFullDate(sim.day, sim.month, sim.year),
      elapsedSeconds: sim.elapsedSeconds,
      money: Math.round(p.money),
      netIncome: Math.round(p.netIncome),
      army: Math.round(p.army),
      km2: p.pixels * 100,
    };
    sim.playerHistory = [...sim.playerHistory.slice(-59), nextPoint];
  }
}

function relocateCapitalIfNeeded(sim: SimulationState, country: CountryState) {
  const { ownerGrid } = sim;
  if (ownerGrid[country.capitalY * MAP_W + country.capitalX] === country.id) return;
  for (let y = country.bboxMinY; y <= country.bboxMaxY; y++) {
    const row = y * MAP_W;
    for (let x = country.bboxMinX; x <= country.bboxMaxX; x++) {
      if (ownerGrid[row + x] === country.id) {
        country.capitalX = x;
        country.capitalY = y;
        return;
      }
    }
  }
}

function applyCapitalCapturedPenalty(
  sim: SimulationState,
  winner: CountryState,
  loser: CountryState,
  capX: number,
  capY: number
) {
  if (loser.capitalLostPenaltyDone || !loser.alive) return;
  loser.capitalLostPenaltyDone = true;
  const lostArmy = Math.max(1, Math.floor(loser.army * 0.5));
  loser.army = Math.max(1, loser.army - lostArmy);

  for (let k = 0; k < 8; k++) {
    sim.particles.push({
      x: capX + ((k % 3) - 1),
      y: capY + (Math.floor(k / 3) - 1),
      r: 251,
      g: 191,
      b: 36,
      life: 5,
      maxLife: 5,
    });
  }

  pushChronicle(
    sim,
    'capital',
    `¡${getCountryName(winner)} alcanza la capital de ${getCountryName(loser)}! Pierde el 50% de su ejército (-${lostArmy} soldados).`,
    winner.id
  );

  if (winner.id === sim.playerId || loser.id === sim.playerId) {
    soundEngine.playCapitalCaptured(loser.id === sim.playerId);
  }

  relocateCapitalIfNeeded(sim, loser);
}

function processFrontlineBattles(sim: SimulationState) {
  if (sim.wars.length === 0 && sim.invasions.length === 0) return;

  // Enforce 3-year maximum duration per war
  const expiredWars = sim.wars.filter((w) => sim.totalDays - w.startTotalDays >= MAX_WAR_DAYS);
  for (const w of expiredWars) {
    if (hasTreaty(sim, w.a, w.b, TREATY_WAR)) {
      const nA = getCountryName(sim.countries[w.a]);
      const nB = getCountryName(sim.countries[w.b]);
      makePeace(
        sim,
        w.a,
        w.b,
        `Fin de guerra tras alcanzar el límite máximo de 3 años entre ${nA} y ${nB}.`
      );
    }
  }

  if (sim.wars.length === 0 && sim.invasions.length === 0) return;

  const { ownerGrid } = sim;

  // 1. Advance Naval Landings (faster with Hegemonía Naval doctrine and 2x with Emergency Stand)
  for (let i = sim.invasions.length - 1; i >= 0; i--) {
    const inv = sim.invasions[i];
    const attCountry = sim.countries[inv.attackerId];
    const attDoc = attCountry?.militaryDoctrine;
    const baseStep = attDoc === 'naval_hegemony' ? 63 : 45;
    inv.progress += (attCountry?.emergencyStandSecondsLeft ?? 0) > 0 ? baseStep * 2 : baseStep;
    if (inv.progress >= 100) {
      const att = sim.countries[inv.attackerId];
      const def = sim.countries[inv.defenderId];
      if (att.alive && def.alive && hasTreaty(sim, inv.attackerId, inv.defenderId, TREATY_WAR)) {
        let captured = 0;
        for (let dy = -5; dy <= 5; dy++) {
          for (let dx = -5; dx <= 5; dx++) {
            if (dx * dx + dy * dy > 26) continue;
            const px = Math.max(0, Math.min(MAP_W - 1, inv.targetX + dx));
            const py = Math.max(0, Math.min(MAP_H - 1, inv.targetY + dy));
            const idx = py * MAP_W + px;
            if (ownerGrid[idx] === inv.defenderId) {
              // Defensas dentro del radio repelen parte del desembarco
              if (isPixelProtectedByDefense(def, px, py) && Math.random() < 0.6) {
                continue;
              }
              const hitCapital = px === def.capitalX && py === def.capitalY;
              ownerGrid[idx] = inv.attackerId;
              att.pixels++;
              def.pixels--;
              if (px < att.bboxMinX) att.bboxMinX = px;
              if (px > att.bboxMaxX) att.bboxMaxX = px;
              if (py < att.bboxMinY) att.bboxMinY = py;
              if (py > att.bboxMaxY) att.bboxMaxY = py;
              def.ports = def.ports.filter((p) => p.x !== px || p.y !== py);
              def.defenses = def.defenses.filter((d) => d.x !== px || d.y !== py);
              def.antiNukes = def.antiNukes.filter((a) => a.x !== px || a.y !== py);
              def.barracks = def.barracks.filter((b) => b.x !== px || b.y !== py);
              captured++;
              sim.dirtyPixels = true;
              if (hitCapital) {
                applyCapitalCapturedPenalty(sim, att, def, px, py);
              }
            }
          }
        }
        if (captured > 0) {
          sim.mapData.landNeighbors[inv.attackerId].add(inv.defenderId);
          sim.mapData.landNeighbors[inv.defenderId].add(inv.attackerId);
          if (inv.attackerId === sim.playerId) soundEngine.playCapture();
        }
      }
      sim.invasions.splice(i, 1);
    }
  }

  if (sim.wars.length === 0) return;

  // 2. Collect border pixel candidates for active wars (bbox-accelerated)
  const warEdgeMap = new Map<number, number[]>();
  for (const w of sim.wars) {
    const lo = Math.min(w.a, w.b);
    const hi = Math.max(w.a, w.b);
    const key = lo * 256 + hi;
    if (warEdgeMap.has(key)) continue;
    const arr: number[] = [];
    warEdgeMap.set(key, arr);

    const ca = sim.countries[lo];
    const cb = sim.countries[hi];
    if (!ca.alive || !cb.alive) continue;

    const minX = Math.max(0, Math.max(ca.bboxMinX, cb.bboxMinX) - 1);
    const maxX = Math.min(MAP_W - 1, Math.min(ca.bboxMaxX, cb.bboxMaxX) + 1);
    const minY = Math.max(0, Math.max(ca.bboxMinY, cb.bboxMinY) - 1);
    const maxY = Math.min(MAP_H - 1, Math.min(ca.bboxMaxY, cb.bboxMaxY) + 1);

    if (minX > maxX || minY > maxY) continue;

    for (let y = minY; y <= maxY && arr.length < 1600; y++) {
      const row = y * MAP_W;
      for (let x = minX; x <= maxX && arr.length < 1600; x++) {
        const idx = row + x;
        const id = ownerGrid[idx];
        if (id !== lo && id !== hi) continue;

        if (x + 1 < MAP_W) {
          const right = ownerGrid[idx + 1];
          if ((id === lo && right === hi) || (id === hi && right === lo)) {
            arr.push(idx, idx + 1);
          }
        }
        if (y + 1 < MAP_H) {
          const down = ownerGrid[idx + MAP_W];
          if ((id === lo && down === hi) || (id === hi && down === lo)) {
            arr.push(idx, idx + MAP_W);
          }
          if (x + 1 < MAP_W) {
            const diagR = ownerGrid[idx + MAP_W + 1];
            if ((id === lo && diagR === hi) || (id === hi && diagR === lo)) {
              arr.push(idx, idx + MAP_W + 1);
            }
          }
          if (x - 1 >= 0) {
            const diagL = ownerGrid[idx + MAP_W - 1];
            if ((id === lo && diagL === hi) || (id === hi && diagL === lo)) {
              arr.push(idx, idx + MAP_W - 1);
            }
          }
        }
      }
    }
  }

  const annexedThisTick: Array<{ loser: number; winner: number }> = [];

  // 3. Resolve frontline captures purely by Ejército (army numbers)
  for (const [key, pairs] of warEdgeMap.entries()) {
    const aId = Math.floor(key / 256);
    const bId = key % 256;
    const a = sim.countries[aId];
    const b = sim.countries[bId];
    if (!a.alive || !b.alive) continue;

    if (pairs.length === 0) {
      if (a.pixels <= 0) {
        annexedThisTick.push({ loser: aId, winner: bId });
        continue;
      }
      if (b.pixels <= 0) {
        annexedThisTick.push({ loser: bId, winner: aId });
        continue;
      }
      // Si ya solo quedan pocos píxeles aislados tras perder la mayor parte del país, capitula por completo
      if (a.pixels <= 4 && (a.capitalLostPenaltyDone || a.pixels < a.initialPixels) && b.army >= a.army * 0.65) {
        annexedThisTick.push({ loser: aId, winner: bId });
        continue;
      }
      if (b.pixels <= 4 && (b.capitalLostPenaltyDone || b.pixels < b.initialPixels) && a.army >= b.army * 0.65) {
        annexedThisTick.push({ loser: bId, winner: aId });
        continue;
      }

      // No shared land front yet: launch amphibious landing if attacker has port (or defender is down to island remnants)
      const aCanLand = a.ports.length > 0 || b.capitalLostPenaltyDone || b.pixels <= Math.max(8, b.initialPixels * 0.25);
      const bCanLand = b.ports.length > 0 || a.capitalLostPenaltyDone || a.pixels <= Math.max(8, a.initialPixels * 0.25);
      if (sim.invasions.filter((inv) => inv.attackerId === aId && inv.defenderId === bId).length === 0 && aCanLand && Math.random() < 0.45) {
        launchNavalLandingFromPort(sim, aId, bId);
      } else if (sim.invasions.filter((inv) => inv.attackerId === bId && inv.defenderId === aId).length === 0 && bCanLand && Math.random() < 0.45) {
        launchNavalLandingFromPort(sim, bId, aId);
      }
      continue;
    }

    const isHard = sim.difficulty === 'hard';
    const hardBonusA = isHard && aId !== sim.playerId && bId === sim.playerId ? 1.18 : 1.0;
    const hardBonusB = isHard && bId !== sim.playerId && aId === sim.playerId ? 1.18 : 1.0;
    const intelBonusA =
      aId === sim.playerId && (sim.intelRevealedUntilDay?.[bId] ?? 0) > sim.totalDays ? 1.1 : 1.0;
    const intelBonusB =
      bId === sim.playerId && (sim.intelRevealedUntilDay?.[aId] ?? 0) > sim.totalDays ? 1.1 : 1.0;
    const blitzBonusA = a.militaryDoctrine === 'blitzkrieg' ? 1.12 : 1.0;
    const blitzBonusB = b.militaryDoctrine === 'blitzkrieg' ? 1.12 : 1.0;
    const effA = a.army * (1 + getCountryDefensePct(a) * 0.004) * hardBonusA * intelBonusA * blitzBonusA;
    const effB = b.army * (1 + getCountryDefensePct(b) * 0.004) * hardBonusB * intelBonusB * blitzBonusB;
    const powA = Math.pow(Math.max(1, effA), 1.25);
    const powB = Math.pow(Math.max(1, effB), 1.25);
    const probA = powA / Math.max(1, powA + powB);
    const baseSkirmishes = Math.max(8, Math.min(72, Math.ceil(pairs.length / 6)));
    const skirmishes =
      a.militaryDoctrine === 'blitzkrieg' || b.militaryDoctrine === 'blitzkrieg'
        ? Math.min(84, Math.round(baseSkirmishes * 1.15))
        : baseSkirmishes;
    const aEmergency = (a.emergencyStandSecondsLeft ?? 0) > 0;
    const bEmergency = (b.emergencyStandSecondsLeft ?? 0) > 0;
    // Último Bastión duplica la velocidad de ataque (2x) exclusivamente para el país con el efecto activo
    const totalSkirmishPasses = aEmergency || bEmergency ? skirmishes * 2 : skirmishes;
    const terrainGrid = sim.mapData.terrainType;

    for (let s = 0; s < totalSkirmishPasses; s++) {
      const pairIdx = Math.floor(Math.random() * (pairs.length / 2)) * 2;
      const idx1 = pairs[pairIdx];
      const idx2 = pairs[pairIdx + 1];
      const owner1 = ownerGrid[idx1];
      const owner2 = ownerGrid[idx2];
      if (owner1 === owner2) continue;

      const aWins = Math.random() < probA;
      const winnerId = aWins ? aId : bId;
      const loserId = aWins ? bId : aId;

      if (s >= skirmishes) {
        const winnerHasEmergency = winnerId === aId ? aEmergency : bEmergency;
        if (!winnerHasEmergency) continue;
      }

      const targetPixel = owner1 === loserId ? idx1 : owner2 === loserId ? idx2 : -1;
      if (targetPixel >= 0) {
        const px = targetPixel % MAP_W;
        const py = Math.floor(targetPixel / MAP_W);
        const loser = sim.countries[loserId];
        const winner = sim.countries[winnerId];
        const tt = terrainGrid[targetPixel];

        // Topographic terrain + doctrine modifiers
        const nearWinnerBarracks = isPixelNearBarracks(winner, px, py);
        let terrainResist = 0;
        if (tt === TERRAIN_MOUNTAINS) {
          terrainResist = loser.militaryDoctrine === 'fortress' ? 0.52 : 0.36;
        } else if (tt === TERRAIN_JUNGLE) {
          terrainResist = loser.militaryDoctrine === 'fortress' ? 0.36 : 0.24;
        } else if (tt === TERRAIN_DESERT) {
          terrainResist = winner.militaryDoctrine === 'blitzkrieg' ? 0.04 : 0.12;
        } else if (tt === TERRAIN_PLAINS) {
          // Llanuras favorecen avances relámpago desde Cuarteles Militares
          terrainResist = 0;
        }
        if (nearWinnerBarracks && tt === TERRAIN_PLAINS) {
          terrainResist = Math.max(0, terrainResist - 0.12);
        }
        if (terrainResist > 0 && Math.random() < terrainResist) {
          continue;
        }

        // Zona protegida por una defensa dentro de su radio (desactivada si fue irradiada por una bomba nuclear)
        if (!isPixelIrradiated(sim, px, py) && isPixelProtectedByDefense(loser, px, py)) {
          const terrainDefBonus = tt === TERRAIN_MOUNTAINS ? 0.12 : tt === TERRAIN_JUNGLE ? 0.07 : 0;
          const fortressBonus = loser.militaryDoctrine === 'fortress' ? 0.1 : 0;
          const blockChance = Math.min(
            0.88,
            0.58 + getCountryDefensePct(loser) * 0.002 + terrainDefBonus + fortressBonus
          );
          if (Math.random() < blockChance) {
            if (sim.particles.length < 180) {
              sim.particles.push({
                x: px,
                y: py,
                r: 52,
                g: 211,
                b: 153,
                life: 3,
                maxLife: 3,
              });
            }
            continue;
          }
        }

        const hitCapital = px === loser.capitalX && py === loser.capitalY;

        ownerGrid[targetPixel] = winnerId;
        winner.pixels++;
        loser.pixels--;
        if (px < winner.bboxMinX) winner.bboxMinX = px;
        if (px > winner.bboxMaxX) winner.bboxMaxX = px;
        if (py < winner.bboxMinY) winner.bboxMinY = py;
        if (py > winner.bboxMaxY) winner.bboxMaxY = py;
        sim.dirtyPixels = true;

        // Blitzkrieg / Barracks bonus breakthrough pixel on open plains
        if (
          tt === TERRAIN_PLAINS &&
          (winner.militaryDoctrine === 'blitzkrieg' || nearWinnerBarracks) &&
          Math.random() < (winner.militaryDoctrine === 'blitzkrieg' ? 0.34 : 0.18)
        ) {
          const adjOffsets = [-1, 1, -MAP_W, MAP_W];
          const off = adjOffsets[Math.floor(Math.random() * 4)];
          const bonusIdx = targetPixel + off;
          if (
            bonusIdx >= 0 &&
            bonusIdx < TOTAL_PIXELS &&
            ownerGrid[bonusIdx] === loserId &&
            terrainGrid[bonusIdx] === TERRAIN_PLAINS
          ) {
            const bpx = bonusIdx % MAP_W;
            const bpy = Math.floor(bonusIdx / MAP_W);
            if (!isPixelProtectedByDefense(loser, bpx, bpy)) {
              ownerGrid[bonusIdx] = winnerId;
              winner.pixels++;
              loser.pixels--;
              if (bpx < winner.bboxMinX) winner.bboxMinX = bpx;
              if (bpx > winner.bboxMaxX) winner.bboxMaxX = bpx;
              if (bpy < winner.bboxMinY) winner.bboxMinY = bpy;
              if (bpy > winner.bboxMaxY) winner.bboxMaxY = bpy;
            }
          }
        }

        // Clean any destroyed port, defense, anti-nuke, or barracks on captured pixel
        loser.ports = loser.ports.filter((p) => p.x !== px || p.y !== py);
        loser.defenses = loser.defenses.filter((d) => d.x !== px || d.y !== py);
        loser.antiNukes = loser.antiNukes.filter((a) => a.x !== px || a.y !== py);
        loser.barracks = loser.barracks.filter((b) => b.x !== px || b.y !== py);

        if (hitCapital) {
          applyCapitalCapturedPenalty(sim, winner, loser, px, py);
        }

        const wCol = winner.color;
        if (sim.particles.length < 180) {
          sim.particles.push({
            x: px,
            y: py,
            r: Math.min(255, wCol[0] + 60),
            g: Math.min(255, wCol[1] + 50),
            b: Math.min(255, wCol[2] + 40),
            life: 4,
            maxLife: 4,
          });
        }

        if (winnerId === sim.playerId && Math.random() < 0.35) {
          soundEngine.playCapture();
        }
      }
    }

    // Proportional combat casualties so wars genuinely consume armies and prevent runaway snowballs
    const frontForce = Math.min(a.army, b.army);
    const intensity = Math.min(1, skirmishes / 48);
    const baseCasualties = Math.max(4, Math.round(frontForce * (0.004 + intensity * 0.01)));
    const fortressCasA = a.militaryDoctrine === 'fortress' ? 0.75 : 1.0;
    const fortressCasB = b.militaryDoctrine === 'fortress' ? 0.75 : 1.0;
    const lossA = Math.min(
      Math.round(a.army * 0.035),
      Math.max(3, Math.round(baseCasualties * (1.25 - probA) * fortressCasA))
    );
    const lossB = Math.min(
      Math.round(b.army * 0.035),
      Math.max(3, Math.round(baseCasualties * (0.25 + probA) * fortressCasB))
    );
    a.army = Math.max(10, Math.round(a.army - lossA));
    b.army = Math.max(10, Math.round(b.army - lossB));

    // Evitar guerras eternas por los últimos 1-4 píxeles sueltos de un país derrotado
    const capThreshA = a.initialPixels >= 8 ? Math.min(4, Math.floor(a.initialPixels * 0.2)) : 0;
    const capThreshB = b.initialPixels >= 8 ? Math.min(4, Math.floor(b.initialPixels * 0.2)) : 0;

    if (a.pixels <= capThreshA) annexedThisTick.push({ loser: aId, winner: bId });
    else if (b.pixels <= capThreshB) annexedThisTick.push({ loser: bId, winner: aId });
  }

  // 4. Process Annexations (incluyendo absolutamente TODOS los píxeles restantes del país vencido)
  for (const { loser, winner } of annexedThisTick) {
    const l = sim.countries[loser];
    const w = sim.countries[winner];
    if (!l.alive) continue;

    for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
      if (ownerGrid[idx] === loser) {
        ownerGrid[idx] = winner;
        w.pixels++;
        const px = idx % MAP_W;
        const py = Math.floor(idx / MAP_W);
        if (px < w.bboxMinX) w.bboxMinX = px;
        if (px > w.bboxMaxX) w.bboxMaxX = px;
        if (py < w.bboxMinY) w.bboxMinY = py;
        if (py > w.bboxMaxY) w.bboxMaxY = py;
        sim.dirtyPixels = true;
      }
    }

    l.alive = false;
    l.pixels = 0;
    l.ports = [];
    l.defenses = [];
    l.antiNukes = [];
    l.barracks = [];
    l.annexedById = winner;
    l.rebelUnrest = 0;

    // Re-point any previously annexed nations whose occupier was `loser`
    for (const other of sim.countries) {
      if (!other.alive && other.annexedById === loser) {
        other.annexedById = winner;
      }
    }

    // Seed starter rebellion funds for annexed human players in multiplayer
    if (sim.isMultiplayer && sim.humanPlayers[loser]) {
      const slot = sim.humanPlayers[loser];
      slot.rebelMoney = Math.max(slot.rebelMoney, 300);
      slot.rebelArmy = Math.max(slot.rebelArmy, 35);
    }

    const warLoot = Math.min(2500, Math.round(l.money * 0.25));
    w.money = Math.min(getMoneyCap(w), w.money + warLoot);
    w.goldMines = Math.min(
      MAX_GOLD_MINES_TOTAL,
      w.goldMines + Math.min(3, Math.floor(l.goldMines * 0.25))
    );
    w.cities = Math.min(
      MAX_CITIES_TOTAL,
      w.cities + Math.min(4, Math.floor(l.cities * 0.25))
    );
    w.aggressiveExpansion += 18;

    for (let j = 0; j < N_COUNTRIES; j++) {
      sim.treaties[idxPair(loser, j)] = 0;
      sim.treaties[idxPair(j, loser)] = 0;
    }
    sim.wars = sim.wars.filter((war) => war.a !== loser && war.b !== loser);
    sim.invasions = sim.invasions.filter((inv) => inv.attackerId !== loser && inv.defenderId !== loser);
    if (sim.diplomaticOffers.length > 0) {
      sim.diplomaticOffers = sim.diplomaticOffers.filter(
        (o) => o.fromCountryId !== loser && o.toCountryId !== loser
      );
    }

    pushChronicle(
      sim,
      'annex',
      `${getCountryName(w)} conquista por completo a ${getCountryName(l)}.`,
      winner
    );

    if (winner === sim.playerId) {
      soundEngine.playAnnexation(true);
      if (l.money > 0) soundEngine.playMoneyEarned(false);
    } else if (loser === sim.playerId) {
      soundEngine.playAnnexation(false);
    }

    // Record timelapse milestone on significant annexations & check expansion crisis (>= 15 annexed countries)
    if (winner === sim.playerId || loser === sim.playerId || l.initialPixels >= 120) {
      recordTimelapseSnapshot(
        sim,
        `${getCountryName(w)} anexa a ${getCountryName(l)}`,
        'annex'
      );
    }
    const annexedByWinner = sim.countries.filter((c) => !c.alive && c.annexedById === winner).length;
    if (annexedByWinner >= 15) {
      maybeTriggerMultilateralCrisis(sim, 'expansion_crisis', winner);
    }

    if (!sim.isMultiplayer && loser === sim.playerId && !sim.sandboxAfterVictory) {
      sim.outcome = 'defeat';
      recordTimelapseSnapshot(sim, `Caída de ${getCountryName(l)}`, 'defeat');
    }
  }

  if (sim.outcome === 'none' && !sim.sandboxAfterVictory) {
    if (sim.isMultiplayer) {
      let aliveCount = 0;
      let lastAliveId = -1;
      for (const c of sim.countries) {
        if (c.alive) {
          aliveCount++;
          lastAliveId = c.id;
        }
      }
      if (aliveCount === 1 && lastAliveId >= 0) {
        sim.outcome = 'victory';
        sim.winnerCountryId = lastAliveId;
        recordTimelapseSnapshot(
          sim,
          `Victoria total de ${getCountryName(sim.countries[lastAliveId])}`,
          'victory'
        );
      }
    } else {
      const player = sim.countries[sim.playerId];
      let totalLand = 0;
      for (const c of sim.countries) totalLand += c.pixels;
      const victoryShare = sim.difficulty === 'ww2' ? 0.5 : 0.35;
      if (totalLand > 0 && player.pixels / totalLand >= victoryShare) {
        sim.outcome = 'victory';
        sim.winnerCountryId = sim.playerId;
        recordTimelapseSnapshot(
          sim,
          `Victoria imperial de ${getCountryName(player)}`,
          'victory'
        );
      }
    }
  }
}

function getAiCandidates(sim: SimulationState, c: CountryState): number[] {
  const set = new Set<number>();
  for (const nb of sim.mapData.landNeighbors[c.id]) {
    if (sim.countries[nb].alive && nb !== c.id) set.add(nb);
  }
  for (const nv of sim.mapData.navalNeighbors[c.id]) {
    if (sim.countries[nv].alive && nv !== c.id) set.add(nv);
  }
  for (let k = 0; k < 2; k++) {
    const pick = Math.floor(Math.random() * N_COUNTRIES);
    const other = sim.countries[pick];
    if (other.alive && other.id !== c.id && other.seed.continent === c.seed.continent) {
      set.add(other.id);
    }
  }
  return Array.from(set);
}

function pickAiNukeTarget(sim: SimulationState, enemy: CountryState): { x: number; y: number } | null {
  if (!enemy.alive || enemy.pixels <= 0) return null;

  const isCoveredByEnemyAntiNuke = (tx: number, ty: number) =>
    enemy.antiNukes.some(
      (an) =>
        sim.ownerGrid[an.y * MAP_W + an.x] === enemy.id &&
        (an.x - tx) ** 2 + (an.y - ty) ** 2 <= an.radius * an.radius
    );

  // Prefer enemy capital if still held by enemy (with slight evasion against anti-nuke,
  // while still hitting the capital most of the time so defensive radars intercept visibly)
  if (sim.ownerGrid[enemy.capitalY * MAP_W + enemy.capitalX] === enemy.id) {
    if (!isCoveredByEnemyAntiNuke(enemy.capitalX, enemy.capitalY) || Math.random() < 0.65) {
      return { x: enemy.capitalX, y: enemy.capitalY };
    }
  }

  // Otherwise try enemy defense cluster or random owned territory tile
  for (const def of enemy.defenses) {
    if (sim.ownerGrid[def.y * MAP_W + def.x] === enemy.id && !isCoveredByEnemyAntiNuke(def.x, def.y)) {
      return { x: def.x, y: def.y };
    }
  }

  const w = Math.max(1, enemy.bboxMaxX - enemy.bboxMinX + 1);
  const h = Math.max(1, enemy.bboxMaxY - enemy.bboxMinY + 1);
  let fallback: { x: number; y: number } | null = null;
  for (let tries = 0; tries < 28; tries++) {
    const rx = Math.max(0, Math.min(MAP_W - 1, enemy.bboxMinX + Math.floor(Math.random() * w)));
    const ry = Math.max(0, Math.min(MAP_H - 1, enemy.bboxMinY + Math.floor(Math.random() * h)));
    if (sim.ownerGrid[ry * MAP_W + rx] === enemy.id) {
      if (!isCoveredByEnemyAntiNuke(rx, ry)) {
        return { x: rx, y: ry };
      }
      fallback = { x: rx, y: ry };
    }
  }
  return fallback;
}

function pickStrategicBuildSpot(
  sim: SimulationState,
  c: CountryState,
  existing: DefenseCoord[],
  minSpacing: number,
  preferBorder: boolean
): { x: number; y: number } | null {
  const { ownerGrid } = sim;
  const isClear = (x: number, y: number) =>
    ownerGrid[y * MAP_W + x] === c.id &&
    existing.every((e) => Math.hypot(e.x - x, e.y - y) >= minSpacing);

  // First structure always anchors near capital if valid
  if (existing.length === 0 && isClear(c.capitalX, c.capitalY)) {
    return { x: c.capitalX, y: c.capitalY };
  }

  const w = Math.max(1, c.bboxMaxX - c.bboxMinX + 1);
  const h = Math.max(1, c.bboxMaxY - c.bboxMinY + 1);
  let fallback: { x: number; y: number } | null = null;

  for (let tries = 0; tries < 28; tries++) {
    const rx = Math.max(1, Math.min(MAP_W - 2, c.bboxMinX + Math.floor(Math.random() * w)));
    const ry = Math.max(1, Math.min(MAP_H - 2, c.bboxMinY + Math.floor(Math.random() * h)));
    if (!isClear(rx, ry)) continue;
    if (!preferBorder) return { x: rx, y: ry };

    const idx = ry * MAP_W + rx;
    const l = ownerGrid[idx - 1];
    const r = ownerGrid[idx + 1];
    const u = ownerGrid[idx - MAP_W];
    const d = ownerGrid[idx + MAP_W];
    const touchesForeign =
      (l >= 0 && l !== c.id) ||
      (r >= 0 && r !== c.id) ||
      (u >= 0 && u !== c.id) ||
      (d >= 0 && d !== c.id);
    if (touchesForeign) return { x: rx, y: ry };
    if (!fallback) fallback = { x: rx, y: ry };
  }

  return fallback;
}

function runAiAgentDecision(sim: SimulationState, c: CountryState) {
  if (!c.alive || c.id === sim.playerId) return;

  const isHard = sim.difficulty === 'hard';
  const isWw2 = sim.difficulty === 'ww2';
  const isWw2Major = isWw2 && isWw2PlayableCountryId(c.id);
  const isWw2Minor = isWw2 && !isWw2Major;
  const enemies = getEnemies(sim, c.id);
  const atWar = enemies.length > 0;
  const armyCap = getArmyCap(c, sim.difficulty);
  const recruitCost = getArmyRecruitCost(sim.difficulty);
  const recruitAmount = getArmyRecruitAmount(sim.difficulty);
  const antiNukeCost = getAntiNukeCost(sim.difficulty);
  const barracksCost = getBarracksCost(sim.difficulty);

  // In WWII 1939 mode, non-influential minor neutral countries stay passive in the background
  // (they only defend themselves if invaded and never start random world wars).
  if (isWw2Minor) {
    if (atWar) {
      let recruits = 0;
      while (recruits < 2 && c.army < armyCap && c.money >= recruitCost) {
        c.money -= recruitCost;
        c.army = Math.min(armyCap, c.army + recruitAmount);
        recruits++;
      }
      for (const eid of enemies) {
        const war = sim.wars.find(
          (w) => (w.a === c.id && w.b === eid) || (w.a === eid && w.b === c.id)
        );
        if (!war) continue;
        const duration = sim.totalDays - war.startTotalDays;
        const enemy = sim.countries[eid];
        if (duration > 90 && (c.pixels < c.initialPixels * 0.7 || c.army < enemy.army * 0.6) && Math.random() < 0.4) {
          if (eid === sim.playerId) {
            if (!sim.pendingProposal) {
              sim.pendingProposal = { id: sim.nextIdCounter++, fromId: c.id, type: 'peace' };
            }
          } else {
            makePeace(sim, c.id, eid);
          }
          return;
        }
      }
    } else if (c.defenses.length < 1 && c.money >= DEFENSE_COST * 2 && Math.random() < 0.06) {
      const spot = pickStrategicBuildSpot(sim, c, c.defenses, 10, true);
      if (spot) buildDefenseAt(sim, c.id, spot.x, spot.y);
    }
    return;
  }

  // 1. Nuclear strike & military / economic infrastructure
  if (atWar) {
    // 1a. Autonomous AI Nuclear Strike decision when at war and nuclear-capable
    const minNukeDay = isHard ? 35 : isWw2 ? 540 : 150;
    if (
      (c.nukeCooldownDays ?? 0) <= 0 &&
      c.money >= getNukeCost(sim, c.id) &&
      sim.totalDays >= minNukeDay
    ) {
      // Hard Mode AI prioritizes strongest or capital-holding enemy
      let targetEnemyId = enemies[Math.floor(Math.random() * enemies.length)];
      if (isHard && enemies.length > 1) {
        targetEnemyId = [...enemies].sort(
          (a, b) => sim.countries[b].army - sim.countries[a].army
        )[0];
      }
      const enemy = sim.countries[targetEnemyId];
      const war = sim.wars.find(
        (w) =>
          (w.a === c.id && w.b === targetEnemyId) ||
          (w.a === targetEnemyId && w.b === c.id)
      );
      const warDuration = war ? sim.totalDays - war.startTotalDays : 0;
      const underPressure =
        enemy && (enemy.army >= c.army * 0.85 || c.pixels < c.initialPixels * 0.8);
      const strikeChance = isHard
        ? underPressure
          ? 0.36
          : 0.24
        : underPressure
          ? 0.13
          : c.aiDoctrine === 'expansionist'
            ? 0.075
            : 0.04;

      if (
        enemy &&
        enemy.alive &&
        !hasTreaty(sim, c.id, enemy.id, TREATY_ALLIANCE) &&
        (warDuration >= (isHard ? 8 : 25) || underPressure) &&
        Math.random() < strikeChance
      ) {
        const coords = pickAiNukeTarget(sim, enemy);
        if (coords) {
          const strikeRes = launchNukeAt(sim, c.id, coords.x, coords.y);
          if (strikeRes.ok) {
            return;
          }
        }
      }
    }

    const maxRecruits = isHard ? 10 : isWw2Major ? 6 : 3;
    let recruits = 0;
    while (recruits < maxRecruits && c.army < armyCap && c.money >= recruitCost) {
      c.money -= recruitCost;
      c.army = Math.min(armyCap, c.army + recruitAmount);
      recruits++;
    }
  }

  // Economy & Fortifications (Hard Mode & WWII major powers also develop & fortify during war!)
  if (!atWar || isHard || isWw2Major) {
    const cityCost = getCityCost(c, sim.difficulty);
    const mineCost = getGoldMineCost(c, sim.difficulty);

    if (
      c.cities < MAX_CITIES_TOTAL &&
      c.citiesBuiltThisMonth < MAX_CITIES_PER_MONTH &&
      c.money >= cityCost &&
      Math.random() < (isHard ? 0.62 : 0.32)
    ) {
      c.money -= cityCost;
      c.cities++;
      c.cityPurchases++;
      c.citiesBuiltThisMonth++;
    } else if (
      c.goldMines < MAX_GOLD_MINES_TOTAL &&
      c.goldMinesBuiltThisMonth < MAX_GOLD_MINES_PER_MONTH &&
      c.money >= mineCost &&
      Math.random() < (isHard ? 0.68 : 0.42)
    ) {
      c.money -= mineCost;
      c.goldMines++;
      c.goldMinePurchases++;
      c.goldMinesBuiltThisMonth++;
    }

    if (!atWar) {
      const targetPeaceArmy = Math.round(armyCap * (isHard ? 0.92 : 0.78));
      const peaceClicks = isHard ? 4 : 1;
      for (let k = 0; k < peaceClicks; k++) {
        if (
          c.army < targetPeaceArmy &&
          c.money >= recruitCost &&
          Math.random() < (isHard ? 0.8 : 0.6)
        ) {
          c.money -= recruitCost;
          c.army = Math.min(armyCap, c.army + recruitAmount);
        }
      }
    }

    // Defenses (spread strategically across borders & capital)
    const maxDefenses = isHard ? Math.min(16, Math.max(5, Math.ceil(Math.sqrt(c.pixels) * 0.45))) : 3;
    if (
      c.defenses.length < maxDefenses &&
      c.money >= DEFENSE_COST &&
      Math.random() < (isHard ? 0.42 : 0.14)
    ) {
      const spot = pickStrategicBuildSpot(sim, c, c.defenses, 10, true);
      if (spot) {
        buildDefenseAt(sim, c.id, spot.x, spot.y);
      }
    }

    // Anti-Nukes (multiple spread radars in Hard Mode)
    const maxAntiNukes = isHard ? 5 : 2;
    if (
      c.antiNukes.length < maxAntiNukes &&
      c.money >= antiNukeCost + (isHard ? 1000 : 400) &&
      Math.random() < (isHard ? 0.38 : 0.15)
    ) {
      const spot = pickStrategicBuildSpot(sim, c, c.antiNukes, 18, false);
      if (spot) {
        buildAntiNukeAt(sim, c.id, spot.x, spot.y);
      }
    }

    // Cuarteles Militares (Barracks) for army cap & rebellion control in Hard Mode
    const maxBarracks = isHard ? 10 : 2;
    if (
      c.barracks.length < maxBarracks &&
      c.money >= barracksCost + (isHard ? 800 : 600) &&
      Math.random() < (isHard ? 0.34 : 0.08)
    ) {
      const spot = pickStrategicBuildSpot(sim, c, c.barracks, 16, false);
      if (spot) {
        buildBarracksAt(sim, c.id, spot.x, spot.y);
      }
    }

    // Ports in Hard Mode & WWII major powers for naval power projection
    if (
      (isHard || isWw2Major) &&
      c.ports.length < 3 &&
      c.money >= PORT_COST + 600 &&
      hasCoast(sim, c.id) &&
      Math.random() < 0.22
    ) {
      buildPort(sim, c.id);
    }

    // AI nations gradually advance their own historical genealogical tree
    if (Math.random() < (isHard ? 0.18 : 0.08)) {
      const aiTree = getCountryGenealogyTree(c.seed);
      const nextAvailable = aiTree.nodes.find(
        (n) => evaluateFocusNodeStatus(sim, c.id, n).canComplete
      );
      if (nextAvailable) {
        completeFocusNode(sim, c.id, nextAvailable.id);
      }
    }
  }

  // 2. Smart Peace evaluation when losing badly or fighting multiple fronts
  if (atWar) {
    for (const eid of enemies) {
      const war = sim.wars.find(
        (w) => (w.a === c.id && w.b === eid) || (w.a === eid && w.b === c.id)
      );
      if (!war) continue;
      const duration = sim.totalDays - war.startTotalDays;
      const enemy = sim.countries[eid];
      const losingBadly = c.pixels < c.initialPixels * 0.62 || c.army < enemy.army * 0.48;
      const multiFrontStrain = isHard && enemies.length >= 2 && c.army < enemy.army * 0.95;
      const minPeaceDays = isHard ? 75 : 130;

      if (duration > minPeaceDays && (losingBadly || multiFrontStrain) && Math.random() < (isHard ? 0.45 : 0.35)) {
        if (sim.isMultiplayer && isHumanCountry(sim, eid)) {
          const exists = sim.diplomaticOffers.some(
            (o) => o.fromCountryId === c.id && o.toCountryId === eid && o.type === 'peace'
          );
          if (!exists) {
            sim.diplomaticOffers = [
              ...sim.diplomaticOffers.slice(-31),
              { id: sim.nextIdCounter++, fromCountryId: c.id, toCountryId: eid, type: 'peace' },
            ];
          }
        } else if (eid === sim.playerId) {
          if (!sim.pendingProposal) {
            sim.pendingProposal = { id: sim.nextIdCounter++, fromId: c.id, type: 'peace' };
          }
        } else {
          makePeace(sim, c.id, eid);
        }
        return;
      }
    }
  }

  // 3. Autonomous Alliances & Wars (never attacking allies)
  let candidates = getAiCandidates(sim, c);
  if (isWw2Major) {
    const ww2MajorCandidates = candidates.filter((cid) => isWw2PlayableCountryId(cid));
    if (ww2MajorCandidates.length > 0 && Math.random() < 0.9) {
      candidates = ww2MajorCandidates;
    }
  }
  if (candidates.length === 0) return;

  // Hard Mode AI intelligently selects the best tactical target (vulnerable neighbor, player hegemon, or strong ally candidate)
  let targetId = candidates[Math.floor(Math.random() * candidates.length)];
  if (isHard && candidates.length > 1) {
    const player = sim.countries[sim.playerId];
    const playerThreatening =
      player?.alive &&
      (player.aggressiveExpansion >= 18 || player.pixels > player.initialPixels * 1.6);

    const scored = candidates
      .filter((cid) => sim.countries[cid]?.alive && !hasTreaty(sim, c.id, cid, TREATY_WAR))
      .map((cid) => {
        const t = sim.countries[cid];
        const isNb = sim.mapData.landNeighbors[c.id].has(cid);
        const targetWars = getEnemies(sim, cid).length;
        let score = Math.random() * 15;
        if (isNb) score += 25;
        if (c.army > t.army * 1.05) score += 20;
        if (targetWars > 0) score += 18; // opportunistic strike on busy nation
        if (cid === sim.playerId && playerThreatening && !hasTreaty(sim, c.id, cid, TREATY_ALLIANCE)) {
          score += 24;
        }
        return { cid, score };
      })
      .sort((a, b) => b.score - a.score);
    if (scored.length > 0) {
      targetId = scored[0].cid;
    }
  }

  const target = sim.countries[targetId];
  if (!target.alive || hasTreaty(sim, c.id, targetId, TREATY_WAR)) return;

  const rel = getRelation(sim, c.id, targetId);
  const isLandNeighbor = sim.mapData.landNeighbors[c.id].has(targetId);
  const isAllied = hasTreaty(sim, c.id, targetId, TREATY_ALLIANCE);

  if (isHard) {
    // Hard Mode: diplomatic nations build strategic blocs, while expansionist powers actively create friction with non-allied neighbors
    if (!isAllied) {
      if (targetId === sim.playerId && (target.aggressiveExpansion >= 15 || target.pixels > target.initialPixels * 1.5)) {
        addRelation(sim, c.id, targetId, -7);
      } else if (isLandNeighbor && c.army >= target.army * 0.92 && Math.random() < 0.72) {
        addRelation(sim, c.id, targetId, -8);
      } else if (rel >= 52 && c.aiDoctrine === 'diplomatic' && Math.random() < 0.55) {
        addRelation(sim, c.id, targetId, 6);
      } else if (!isLandNeighbor && Math.random() < 0.45) {
        addRelation(sim, c.id, targetId, c.army > target.army ? -5 : 5);
      }
    }
  } else {
    if (rel >= 50 && !isAllied) {
      if (Math.random() < 0.6) addRelation(sim, c.id, targetId, c.aiDoctrine === 'diplomatic' ? 5 : 3);
    } else if (isLandNeighbor && c.aiDoctrine === 'expansionist' && c.army > target.army * 1.1) {
      if (Math.random() < 0.55) addRelation(sim, c.id, targetId, -6);
    }
  }

  const newRel = getRelation(sim, c.id, targetId);
  const allianceThreshold = getAllianceRelThreshold(sim.difficulty);

  // Form Strategic Alliances
  if (
    newRel >= allianceThreshold &&
    !hasTreaty(sim, c.id, targetId, TREATY_ALLIANCE) &&
    getAllies(sim, c.id).length < 4 &&
    Math.random() < (isHard ? 0.35 : 0.4)
  ) {
    if (sim.isMultiplayer && isHumanCountry(sim, targetId)) {
      if (Math.random() < 0.25) {
        const exists = sim.diplomaticOffers.some(
          (o) => o.fromCountryId === c.id && o.toCountryId === targetId && o.type === 'alliance'
        );
        if (!exists) {
          sim.diplomaticOffers = [
            ...sim.diplomaticOffers.slice(-31),
            { id: sim.nextIdCounter++, fromCountryId: c.id, toCountryId: targetId, type: 'alliance' },
          ];
        }
      }
      return;
    }
    if (targetId === sim.playerId) {
      if (!sim.pendingProposal && Math.random() < (isHard ? 0.16 : 0.25)) {
        sim.pendingProposal = { id: sim.nextIdCounter++, fromId: c.id, type: 'alliance' };
      }
      return;
    }
    proposeAlliance(sim, c.id, targetId);
    return;
  }

  // Declare War (strictly excluding allies!)
  const currentMonthKey = sim.year * 12 + sim.month;
  const ratio = c.army / Math.max(1, target.army);
  const canReachNaval =
    (isHard || isWw2Major) && !isLandNeighbor && c.ports.length > 0 && canReachToAttack(sim, c.id, targetId).ok;

  if (isHard) {
    const canAttackHard =
      sim.wars.length < 26 &&
      enemies.length < 2 &&
      (isLandNeighbor || canReachNaval) &&
      sim.truceMonths[idxPair(c.id, targetId)] <= 0 &&
      !hasTreaty(sim, c.id, targetId, TREATY_ALLIANCE);

    const targetIsBusy = getEnemies(sim, targetId).length > 0;
    const hardWantsWar =
      newRel <= 52 ||
      target.aggressiveExpansion >= 14 ||
      targetIsBusy ||
      (targetId === sim.playerId && target.pixels > target.initialPixels * 1.4);

    if (
      canAttackHard &&
      hardWantsWar &&
      ratio >= (targetIsBusy ? 0.85 : 0.96) &&
      Math.random() < 0.52
    ) {
      const res = declareWar(sim, c.id, targetId);
      if (res.ok) {
        sim.lastAiWarMonth = currentMonthKey;
      }
    }
    return;
  }

  if (isWw2Major) {
    // World War II major powers actively escalate the historical conflict against hostile rivals
    const targetIsMajor = isWw2PlayableCountryId(targetId);
    const canAttackWw2 =
      targetIsMajor &&
      sim.wars.length < 22 &&
      enemies.length < 3 &&
      (isLandNeighbor || canReachNaval) &&
      sim.truceMonths[idxPair(c.id, targetId)] <= 0 &&
      !hasTreaty(sim, c.id, targetId, TREATY_ALLIANCE);

    if (canAttackWw2 && newRel <= 34 && ratio >= 0.92 && Math.random() < 0.36) {
      const res = declareWar(sim, c.id, targetId);
      if (res.ok) {
        sim.lastAiWarMonth = currentMonthKey;
      }
    }
    return;
  }

  // Normal Mode: Declare at most 1 AI war per month
  const canAttack =
    sim.lastAiWarMonth < currentMonthKey &&
    sim.wars.length < 10 &&
    !atWar &&
    isLandNeighbor &&
    sim.truceMonths[idxPair(c.id, targetId)] <= 0 &&
    !hasTreaty(sim, c.id, targetId, TREATY_ALLIANCE);

  if (canAttack && (newRel <= 42 || target.aggressiveExpansion >= 20) && ratio >= 1.12 && Math.random() < 0.5) {
    const res = declareWar(sim, c.id, targetId);
    if (res.ok) {
      sim.lastAiWarMonth = currentMonthKey;
    }
  }
}

function runAiPulse(sim: SimulationState) {
  const batchSize = sim.difficulty === 'hard' ? 75 : 48;
  let processed = 0;
  let scanned = 0;
  while (processed < batchSize && scanned < N_COUNTRIES) {
    const id = sim.aiCursor % N_COUNTRIES;
    sim.aiCursor = (sim.aiCursor + 1) % N_COUNTRIES;
    scanned++;
    const c = sim.countries[id];
    if (!c.alive || id === sim.playerId || isHumanCountry(sim, id)) continue;
    runAiAgentDecision(sim, c);
    processed++;
  }
}

function triggerHistoricalEvent(sim: SimulationState) {
  const template = HISTORICAL_EVENTS[Math.floor(Math.random() * HISTORICAL_EVENTS.length)];
  if (template.isGlobal && template.globalEffects) {
    sim.globalStability = Math.max(
      10,
      Math.min(100, sim.globalStability + template.globalEffects.globalStabilityDelta)
    );
    sim.globalTension = Math.max(
      0,
      Math.min(100, sim.globalTension + template.globalEffects.globalTensionDelta)
    );
  }
  pushChronicle(sim, 'event', `Evento Histórico: ${template.title}.`);
  if (!sim.isMultiplayer) {
    sim.activeEvent = {
      template,
      dateLabel: formatDate(sim.month, sim.year),
    };
    soundEngine.playEvent();
  }
}

export function resolveEventChoice(sim: SimulationState, choice: EventChoice) {
  const p = sim.countries[sim.playerId];
  const e = choice.effects;
  const armyCap = getArmyCap(p, sim.difficulty);
  const moneyCap = getMoneyCap(p, sim.difficulty);
  if (e.moneyDelta) {
    const scaledMoneyDelta = sim.difficulty === 'hard' ? Math.round(e.moneyDelta * 5) : e.moneyDelta;
    p.money = Math.max(0, Math.min(moneyCap, Math.round(p.money + scaledMoneyDelta)));
  }
  if (e.armyDeltaPct) {
    const rawDelta = Math.round(p.army * e.armyDeltaPct);
    const maxGain = sim.difficulty === 'hard' ? 2500 : 350;
    const boundedDelta = e.armyDeltaPct > 0 ? Math.min(maxGain, rawDelta) : rawDelta;
    p.army = Math.max(10, Math.min(armyCap, Math.round(p.army + boundedDelta)));
  }
  if (e.globalTensionDelta) {
    sim.globalTension = Math.max(0, Math.min(100, sim.globalTension + e.globalTensionDelta));
  }
  if (e.globalStabilityDelta) {
    sim.globalStability = Math.max(10, Math.min(100, sim.globalStability + e.globalStabilityDelta));
  }
  updateAllEconomies(sim, false);
  sim.activeEvent = null;
  if (e.moneyDelta && e.moneyDelta > 0) {
    soundEngine.playMoneyEarned(false);
  } else {
    soundEngine.playClick();
  }
}

export function stepSimulationDay(sim: SimulationState) {
  if (sim.activeEvent || sim.outcome !== 'none') return;

  sim.totalDays++;
  sim.day++;

  for (const c of sim.countries) {
    if (c.nukeCooldownDays > 0) c.nukeCooldownDays--;
    if (c.lastNukeStrike && sim.totalDays - c.lastNukeStrike.totalDays > NUKE_FALLOUT_DAYS) {
      c.lastNukeStrike = null;
    }
  }

  processFrontlineBattles(sim);

  if (sim.difficulty === 'hard' || sim.totalDays % 2 === 0) {
    runAiPulse(sim);
  }

  if (sim.totalDays % 10 === 0) {
    processAbsorbedCountryRebellions(sim);
    recomputeTradeRoutes(sim);
  }

  if (sim.totalDays % 60 === 0) {
    recordTimelapseSnapshot(sim);
  }

  if (sim.totalDays >= sim.nextEventDay) {
    triggerHistoricalEvent(sim);
    sim.nextEventDay = sim.totalDays + 150 + Math.floor(Math.random() * 90);
  }

  if (sim.day > 30) {
    sim.day = 1;
    sim.month++;
    if (sim.month > 12) {
      sim.month = 1;
      sim.year++;
    }

    for (let i = 0; i < sim.truceMonths.length; i++) {
      if (sim.truceMonths[i] > 0) sim.truceMonths[i]--;
    }

    for (const c of sim.countries) {
      c.goldMinesBuiltThisMonth = 0;
      c.citiesBuiltThisMonth = 0;
    }

    sim.globalStability += (72 - sim.globalStability) * 0.03;
    recomputeTradeRoutes(sim);
    updateAllEconomies(sim, true);
  }
}

function normalizeCountryLookup(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function findDiplomaticCountryByName(
  sim: SimulationState,
  rawQuery: string | undefined,
  excludeIds: number[]
): CountryState | null {
  const q = normalizeCountryLookup(rawQuery || '');
  if (q.length < 3) return null;
  const exact = sim.countries.find((c) => {
    if (!c.alive || excludeIds.includes(c.id)) return false;
    return (
      normalizeCountryLookup(c.seed.name) === q ||
      normalizeCountryLookup(getCountryName(c)) === q
    );
  });
  if (exact) return exact;
  return (
    sim.countries.find((c) => {
      if (!c.alive || excludeIds.includes(c.id)) return false;
      const n1 = normalizeCountryLookup(c.seed.name);
      const n2 = normalizeCountryLookup(getCountryName(c));
      return n1.includes(q) || q.includes(n1) || n2.includes(q) || q.includes(n2);
    }) ?? null
  );
}

function transferDiplomaticTerritory(
  sim: SimulationState,
  fromId: number,
  toId: number,
  pct: number,
  allowFullAnnexation: boolean
): { transferredPixels: number; annexed: boolean } {
  const from = sim.countries[fromId];
  const to = sim.countries[toId];
  if (!from || !to || !from.alive || !to.alive || fromId === toId || pct <= 0) {
    return { transferredPixels: 0, annexed: false };
  }

  const { ownerGrid } = sim;

  // Full peaceful annexation / total unification / total surrender
  if (allowFullAnnexation && pct >= 100) {
    let transferred = 0;
    for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
      if (ownerGrid[idx] === fromId) {
        ownerGrid[idx] = toId;
        to.pixels++;
        transferred++;
        const px = idx % MAP_W;
        const py = Math.floor(idx / MAP_W);
        if (px < to.bboxMinX) to.bboxMinX = px;
        if (px > to.bboxMaxX) to.bboxMaxX = px;
        if (py < to.bboxMinY) to.bboxMinY = py;
        if (py > to.bboxMaxY) to.bboxMaxY = py;
      }
    }

    if (transferred === 0) return { transferredPixels: 0, annexed: false };

    // Transfer intact structures to the new sovereign
    to.defenses.push(...from.defenses);
    to.barracks.push(...from.barracks);
    to.antiNukes.push(...from.antiNukes);
    to.ports.push(...from.ports);

    from.alive = false;
    from.pixels = 0;
    from.ports = [];
    from.defenses = [];
    from.antiNukes = [];
    from.barracks = [];
    from.annexedById = toId;
    from.rebelUnrest = 0;

    for (const other of sim.countries) {
      if (!other.alive && other.annexedById === fromId) {
        other.annexedById = toId;
      }
    }

    to.goldMines = Math.min(
      MAX_GOLD_MINES_TOTAL,
      to.goldMines + Math.min(4, Math.max(1, Math.floor(from.goldMines * 0.5)))
    );
    to.cities = Math.min(
      MAX_CITIES_TOTAL,
      to.cities + Math.min(5, Math.max(1, Math.floor(from.cities * 0.5)))
    );

    for (let j = 0; j < N_COUNTRIES; j++) {
      sim.treaties[idxPair(fromId, j)] = 0;
      sim.treaties[idxPair(j, fromId)] = 0;
    }
    sim.wars = sim.wars.filter((war) => war.a !== fromId && war.b !== fromId);
    sim.invasions = sim.invasions.filter(
      (inv) => inv.attackerId !== fromId && inv.defenderId !== fromId
    );
    if (sim.diplomaticOffers.length > 0) {
      sim.diplomaticOffers = sim.diplomaticOffers.filter(
        (o) => o.fromCountryId !== fromId && o.toCountryId !== fromId
      );
    }

    sim.dirtyPixels = true;
    soundEngine.playAnnexation(toId === sim.playerId);
    return { transferredPixels: transferred, annexed: true };
  }

  // Partial border-nearest cession (keeps capital & at least 1 pixel alive)
  const capIdx = from.capitalY * MAP_W + from.capitalX;
  const candidates: Array<{ idx: number; px: number; py: number; score: number }> = [];

  for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
    if (ownerGrid[idx] !== fromId) continue;
    if (idx === capIdx) continue;
    const px = idx % MAP_W;
    const py = Math.floor(idx / MAP_W);
    const dx = px - to.capitalX;
    const dy = py - to.capitalY;
    let score = dx * dx + dy * dy;

    // Strongly prefer pixels directly touching the receiving nation's borders
    const touchesRecipient =
      (px > 0 && ownerGrid[idx - 1] === toId) ||
      (px + 1 < MAP_W && ownerGrid[idx + 1] === toId) ||
      (py > 0 && ownerGrid[idx - MAP_W] === toId) ||
      (py + 1 < MAP_H && ownerGrid[idx + MAP_W] === toId);
    if (touchesRecipient) {
      score *= 0.25;
    }

    candidates.push({ idx, px, py, score });
  }

  if (candidates.length === 0) return { transferredPixels: 0, annexed: false };

  const clampedPct = Math.max(1, Math.min(85, pct));
  const targetCount = Math.max(
    1,
    Math.min(candidates.length, Math.round((from.pixels * clampedPct) / 100))
  );

  candidates.sort((a, b) => a.score - b.score);

  let transferred = 0;
  for (let i = 0; i < targetCount; i++) {
    const { idx, px, py } = candidates[i];
    ownerGrid[idx] = toId;
    from.pixels = Math.max(1, from.pixels - 1);
    to.pixels++;
    transferred++;
    if (px < to.bboxMinX) to.bboxMinX = px;
    if (px > to.bboxMaxX) to.bboxMaxX = px;
    if (py < to.bboxMinY) to.bboxMinY = py;
    if (py > to.bboxMaxY) to.bboxMaxY = py;
  }

  if (transferred === 0) return { transferredPixels: 0, annexed: false };

  // Recompute giver's bounding box cleanly
  let minX = MAP_W;
  let maxX = 0;
  let minY = MAP_H;
  let maxY = 0;
  for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
    if (ownerGrid[idx] !== fromId) continue;
    const px = idx % MAP_W;
    const py = Math.floor(idx / MAP_W);
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  if (minX <= maxX && minY <= maxY) {
    from.bboxMinX = minX;
    from.bboxMaxX = maxX;
    from.bboxMinY = minY;
    from.bboxMaxY = maxY;
  }

  // Move any defenses, barracks, antiNukes, or ports standing on transferred pixels
  const keepDef: typeof from.defenses = [];
  for (const d of from.defenses) {
    if (ownerGrid[d.y * MAP_W + d.x] === toId) to.defenses.push(d);
    else keepDef.push(d);
  }
  from.defenses = keepDef;

  const keepBar: typeof from.barracks = [];
  for (const b of from.barracks) {
    if (ownerGrid[b.y * MAP_W + b.x] === toId) to.barracks.push(b);
    else keepBar.push(b);
  }
  from.barracks = keepBar;

  const keepAnti: typeof from.antiNukes = [];
  for (const a of from.antiNukes) {
    if (ownerGrid[a.y * MAP_W + a.x] === toId) to.antiNukes.push(a);
    else keepAnti.push(a);
  }
  from.antiNukes = keepAnti;

  const keepPorts: typeof from.ports = [];
  for (const p of from.ports) {
    if (ownerGrid[p.y * MAP_W + p.x] === toId) to.ports.push(p);
    else keepPorts.push(p);
  }
  from.ports = keepPorts;

  sim.dirtyPixels = true;
  return { transferredPixels: transferred, annexed: false };
}

export const DEMAND_TERRITORY_PRICE_PER_PIXEL = 100;

export function estimateTerritoryFairValue(
  sim: SimulationState,
  sourceCountryId: number,
  drawnPixelsCount: number,
  mode: 'demand' | 'gift' = 'demand'
): number {
  const src = sim.countries[sourceCountryId];
  if (!src || drawnPixelsCount <= 0) return 0;
  if (mode === 'demand') {
    return Math.round(drawnPixelsCount * DEMAND_TERRITORY_PRICE_PER_PIXEL);
  }
  const totalPixels = Math.max(1, src.pixels);
  const pct = Math.min(1, drawnPixelsCount / totalPixels);
  const perPixelBase = sim.difficulty === 'hard' ? 28 : sim.difficulty === 'ww2' ? 22 : 18;
  const landValue = drawnPixelsCount * perPixelBase;
  const economyComponent = Math.round(
    (Math.max(300, src.money * 0.45) + Math.max(80, src.netIncome * 6)) * pct
  );
  const raw = Math.round((landValue + economyComponent) / 50) * 50;
  return Math.max(150, Math.min(500_000, raw));
}

export function transferExactTerritoryPixels(
  sim: SimulationState,
  fromId: number,
  toId: number,
  pixelIndices: number[]
): { transferredPixels: number; annexed: boolean } {
  const from = sim.countries[fromId];
  const to = sim.countries[toId];
  if (!from || !to || !from.alive || !to.alive || fromId === toId || pixelIndices.length === 0) {
    return { transferredPixels: 0, annexed: false };
  }

  const { ownerGrid } = sim;
  const uniqueValid: number[] = [];
  const seen = new Set<number>();
  for (const idx of pixelIndices) {
    if (idx < 0 || idx >= TOTAL_PIXELS) continue;
    if (seen.has(idx)) continue;
    if (ownerGrid[idx] !== fromId) continue;
    seen.add(idx);
    uniqueValid.push(idx);
  }

  if (uniqueValid.length === 0) {
    return { transferredPixels: 0, annexed: false };
  }

  const capIdx = from.capitalY * MAP_W + from.capitalX;

  // Never let a player self-annex by gifting 100% of their own land — keep at least 1 pixel (capital)
  let pixelsToTransfer = uniqueValid;
  if (fromId === sim.playerId && pixelsToTransfer.length >= from.pixels) {
    pixelsToTransfer = pixelsToTransfer.filter((idx) => idx !== capIdx);
    if (pixelsToTransfer.length >= from.pixels && pixelsToTransfer.length > 0) {
      pixelsToTransfer = pixelsToTransfer.slice(0, Math.max(0, from.pixels - 1));
    }
    if (pixelsToTransfer.length === 0) {
      return { transferredPixels: 0, annexed: false };
    }
  }

  const willAnnex = fromId !== sim.playerId && pixelsToTransfer.length >= from.pixels;

  if (willAnnex) {
    let transferred = 0;
    for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
      if (ownerGrid[idx] !== fromId) continue;
      ownerGrid[idx] = toId;
      transferred++;
      const px = idx % MAP_W;
      const py = Math.floor(idx / MAP_W);
      if (px < to.bboxMinX) to.bboxMinX = px;
      if (px > to.bboxMaxX) to.bboxMaxX = px;
      if (py < to.bboxMinY) to.bboxMinY = py;
      if (py > to.bboxMaxY) to.bboxMaxY = py;
    }
    to.pixels += transferred;
    to.defenses.push(...from.defenses);
    to.barracks.push(...from.barracks);
    to.antiNukes.push(...from.antiNukes);
    to.ports.push(...from.ports);

    from.alive = false;
    from.pixels = 0;
    from.ports = [];
    from.defenses = [];
    from.antiNukes = [];
    from.barracks = [];
    from.annexedById = toId;
    from.rebelUnrest = 0;

    for (const other of sim.countries) {
      if (!other.alive && other.annexedById === fromId) {
        other.annexedById = toId;
      }
    }

    to.goldMines = Math.min(
      MAX_GOLD_MINES_TOTAL,
      to.goldMines + Math.min(4, Math.max(1, Math.floor(from.goldMines * 0.5)))
    );
    to.cities = Math.min(
      MAX_CITIES_TOTAL,
      to.cities + Math.min(5, Math.max(1, Math.floor(from.cities * 0.5)))
    );

    for (let j = 0; j < N_COUNTRIES; j++) {
      sim.treaties[idxPair(fromId, j)] = 0;
      sim.treaties[idxPair(j, fromId)] = 0;
    }
    sim.wars = sim.wars.filter((war) => war.a !== fromId && war.b !== fromId);
    sim.invasions = sim.invasions.filter(
      (inv) => inv.attackerId !== fromId && inv.defenderId !== fromId
    );
    if (sim.diplomaticOffers.length > 0) {
      sim.diplomaticOffers = sim.diplomaticOffers.filter(
        (o) => o.fromCountryId !== fromId && o.toCountryId !== fromId
      );
    }

    // Update land neighbors for recipient
    for (const nb of sim.mapData.landNeighbors[fromId]) {
      if (nb !== toId && nb >= 0) {
        sim.mapData.landNeighbors[toId].add(nb);
        sim.mapData.landNeighbors[nb].add(toId);
      }
    }

    sim.dirtyPixels = true;
    soundEngine.playAnnexation(toId === sim.playerId);
    return { transferredPixels: transferred, annexed: true };
  }

  // Exact partial transfer
  let transferred = 0;
  let capitalWasTransferred = false;
  for (const idx of pixelsToTransfer) {
    if (ownerGrid[idx] !== fromId) continue;
    ownerGrid[idx] = toId;
    from.pixels = Math.max(0, from.pixels - 1);
    to.pixels++;
    transferred++;
    if (idx === capIdx) {
      capitalWasTransferred = true;
    }
    const px = idx % MAP_W;
    const py = Math.floor(idx / MAP_W);
    if (px < to.bboxMinX) to.bboxMinX = px;
    if (px > to.bboxMaxX) to.bboxMaxX = px;
    if (py < to.bboxMinY) to.bboxMinY = py;
    if (py > to.bboxMaxY) to.bboxMaxY = py;
  }

  if (transferred === 0) return { transferredPixels: 0, annexed: false };

  // Update landNeighbors around every newly transferred pixel so borders remain accurate
  for (const idx of pixelsToTransfer) {
    const px = idx % MAP_W;
    const py = Math.floor(idx / MAP_W);
    const adj = [
      px > 0 ? ownerGrid[idx - 1] : -1,
      px + 1 < MAP_W ? ownerGrid[idx + 1] : -1,
      py > 0 ? ownerGrid[idx - MAP_W] : -1,
      py + 1 < MAP_H ? ownerGrid[idx + MAP_W] : -1,
    ];
    for (const nb of adj) {
      if (nb >= 0 && nb !== toId) {
        sim.mapData.landNeighbors[toId].add(nb);
        sim.mapData.landNeighbors[nb].add(toId);
      }
    }
  }

  // Recompute giver's bounding box & relocate capital if the old capital pixel was transferred
  let minX = MAP_W;
  let maxX = 0;
  let minY = MAP_H;
  let maxY = 0;
  let sumX = 0;
  let sumY = 0;
  let remCount = 0;
  for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
    if (ownerGrid[idx] !== fromId) continue;
    const px = idx % MAP_W;
    const py = Math.floor(idx / MAP_W);
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
    sumX += px;
    sumY += py;
    remCount++;
  }
  from.pixels = remCount;
  if (remCount > 0 && minX <= maxX && minY <= maxY) {
    from.bboxMinX = minX;
    from.bboxMaxX = maxX;
    from.bboxMinY = minY;
    from.bboxMaxY = maxY;
    if (capitalWasTransferred) {
      const cx = sumX / remCount;
      const cy = sumY / remCount;
      let bestDist = Infinity;
      let bestX = minX;
      let bestY = minY;
      for (let idx = 0; idx < TOTAL_PIXELS; idx++) {
        if (ownerGrid[idx] !== fromId) continue;
        const px = idx % MAP_W;
        const py = Math.floor(idx / MAP_W);
        const d = (px - cx) * (px - cx) + (py - cy) * (py - cy);
        if (d < bestDist) {
          bestDist = d;
          bestX = px;
          bestY = py;
        }
      }
      from.capitalX = bestX;
      from.capitalY = bestY;
    }
  }

  // Move any structures standing on transferred pixels
  const keepDef: typeof from.defenses = [];
  for (const d of from.defenses) {
    if (ownerGrid[d.y * MAP_W + d.x] === toId) to.defenses.push(d);
    else keepDef.push(d);
  }
  from.defenses = keepDef;

  const keepBar: typeof from.barracks = [];
  for (const b of from.barracks) {
    if (ownerGrid[b.y * MAP_W + b.x] === toId) to.barracks.push(b);
    else keepBar.push(b);
  }
  from.barracks = keepBar;

  const keepAnti: typeof from.antiNukes = [];
  for (const a of from.antiNukes) {
    if (ownerGrid[a.y * MAP_W + a.x] === toId) to.antiNukes.push(a);
    else keepAnti.push(a);
  }
  from.antiNukes = keepAnti;

  const keepPorts: typeof from.ports = [];
  for (const p of from.ports) {
    if (ownerGrid[p.y * MAP_W + p.x] === toId) to.ports.push(p);
    else keepPorts.push(p);
  }
  from.ports = keepPorts;

  sim.dirtyPixels = true;
  return { transferredPixels: transferred, annexed: false };
}

function placeDiplomaticStructures(
  sim: SimulationState,
  countryId: number,
  kind: 'defense' | 'barracks' | 'antiNuke' | 'port',
  requestedCount: number
): number {
  const c = sim.countries[countryId];
  if (!c || !c.alive || requestedCount <= 0) return 0;

  if (kind === 'port') {
    const coastal = getCoastalCandidates(sim, countryId);
    if (coastal.length === 0) return 0;
    let placed = 0;
    for (const pt of coastal) {
      if (placed >= requestedCount) break;
      if (c.ports.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 10)) continue;
      c.ports.push(pt);
      placed++;
    }
    return placed;
  }

  const { ownerGrid } = sim;
  const ownPixels: Array<{ x: number; y: number; dist: number }> = [];
  const step = c.pixels > 800 ? 3 : c.pixels > 250 ? 2 : 1;
  for (let py = c.bboxMinY; py <= c.bboxMaxY; py += step) {
    for (let px = c.bboxMinX; px <= c.bboxMaxX; px += step) {
      if (ownerGrid[py * MAP_W + px] === countryId) {
        const dist = Math.hypot(px - c.capitalX, py - c.capitalY);
        ownPixels.push({ x: px, y: py, dist });
      }
    }
  }
  if (ownPixels.length === 0 && ownerGrid[c.capitalY * MAP_W + c.capitalX] === countryId) {
    ownPixels.push({ x: c.capitalX, y: c.capitalY, dist: 0 });
  }
  if (ownPixels.length === 0) return 0;

  // Spread points around the capital and key territory
  ownPixels.sort((a, b) => a.dist - b.dist);

  const existingList =
    kind === 'defense' ? c.defenses : kind === 'barracks' ? c.barracks : c.antiNukes;
  const minSpacing = kind === 'defense' ? 12 : 18;
  const radius =
    kind === 'defense'
      ? DEFENSE_RADIUS
      : kind === 'barracks'
        ? BARRACKS_RADIUS
        : ANTI_NUKE_RADIUS;

  let placed = 0;
  for (const pt of ownPixels) {
    if (placed >= requestedCount) break;
    if (existingList.some((e) => Math.hypot(e.x - pt.x, e.y - pt.y) < minSpacing)) continue;
    existingList.push({ x: pt.x, y: pt.y, radius });
    if (kind === 'barracks') {
      for (const other of sim.countries) {
        if (other.alive || other.annexedById !== countryId) continue;
        const origCapX = sim.mapData.capitalX[other.id];
        const origCapY = sim.mapData.capitalY[other.id];
        if (
          Math.hypot(pt.x - origCapX, pt.y - origCapY) <= BARRACKS_RADIUS &&
          (other.rebelUnrest ?? 0) > 0
        ) {
          other.rebelUnrest = Math.max(
            0,
            Math.round((other.rebelUnrest ?? 0) * (1 - BARRACKS_REBELLION_REDUCTION))
          );
        }
      }
    }
    placed++;
  }
  return placed;
}

export function applyDiplomaticMeetingOutcome(
  sim: SimulationState,
  actorId: number,
  targetId: number,
  outcome: DiplomaticMeetingOutcome,
  drawnTerritory?: DrawnTerritoryTransferPayload
): AppliedMeetingResult {
  const actor = sim.countries[actorId];
  const target = sim.countries[targetId];
  const prevRel = getRelation(sim, actorId, targetId);

  if (!actor || !target || !actor.alive || !target.alive || actorId === targetId) {
    return {
      previousRelation: prevRel,
      newRelation: prevRel,
      actualRelationDelta: 0,
      appliedEffects: ['No se pudieron aplicar cambios porque uno de los países ya no está activo.'],
      outcome,
    };
  }

  const actorName = getCountryName(actor);
  const targetName = getCountryName(target);
  const appliedEffects: string[] = [];

  // 1. Relation delta
  const clampedDelta = Math.max(-40, Math.min(35, Math.round(outcome.relationDelta || 0)));
  if (clampedDelta !== 0) {
    addRelation(sim, actorId, targetId, clampedDelta);
  }

  // Check if a drawn territory demand requires payment that the player cannot afford
  const hasDrawnProposal = Boolean(drawnTerritory && drawnTerritory.pixels.length > 0);
  const drawnDemandAccepted =
    hasDrawnProposal &&
    drawnTerritory!.mode === 'demand' &&
    Boolean(outcome.drawnTerritoryAccepted);
  const drawnGiftAccepted =
    hasDrawnProposal &&
    drawnTerritory!.mode === 'gift' &&
    Boolean(outcome.drawnTerritoryAccepted);

  const rawPayToTarget = Math.max(0, Math.round(outcome.moneyTransferToTarget || 0));
  let demandPaymentOk = true;
  if (drawnDemandAccepted && rawPayToTarget > 0 && Math.floor(actor.money) < rawPayToTarget) {
    demandPaymentOk = false;
    appliedEffects.push(
      `No se transfirió el territorio exigido porque necesitabas $${rawPayToTarget.toLocaleString('es-ES')} (disponible: $${Math.floor(actor.money).toLocaleString('es-ES')}).`
    );
  }

  // 2. Financial transfers (clamped to realistic live balances + sovereign credit backing for AI aid/purchase)
  if (rawPayToTarget > 0 && (!drawnDemandAccepted || demandPaymentOk)) {
    const actualPay = Math.min(rawPayToTarget, Math.max(0, Math.floor(actor.money)));
    if (actualPay > 0) {
      actor.money -= actualPay;
      target.money += actualPay;
      appliedEffects.push(
        `${actorName} transfirió $${actualPay.toLocaleString('es-ES')} a ${targetName}.`
      );
    }
  }

  const rawPayToPlayer = Math.max(0, Math.round(outcome.moneyTransferToPlayer || 0));
  if (rawPayToPlayer > 0) {
    const maxAidCapacity = drawnGiftAccepted
      ? Math.max(
          800,
          Math.floor(Math.max(0, target.money)),
          Math.round(Math.max(0, target.netIncome) * 5)
        )
      : Math.max(
          600,
          Math.floor(Math.max(0, target.money) * 0.65),
          Math.round(Math.max(0, target.netIncome) * 3)
        );
    const actualGrant = Math.min(rawPayToPlayer, maxAidCapacity);
    if (actualGrant > 0) {
      const deductedFromCash = Math.min(Math.max(0, target.money), actualGrant);
      target.money = Math.max(0, target.money - deductedFromCash);
      actor.money += actualGrant;
      appliedEffects.push(
        drawnGiftAccepted
          ? `${targetName} pagó $${actualGrant.toLocaleString('es-ES')} a ${actorName} por el territorio cedido.`
          : `${targetName} envió $${actualGrant.toLocaleString('es-ES')} en ayuda financiera a ${actorName}.`
      );
      if (actorId === sim.playerId) soundEngine.playMoneyEarned(false);
    }
  }

  // 3. Military troop transfers
  const rawTroopsToPlayer = Math.max(0, Math.round(outcome.soldiersTransferToPlayer || 0));
  if (rawTroopsToPlayer > 0) {
    const maxTargetTroops = Math.max(
      0,
      Math.min(Math.floor(target.army * 0.45), Math.floor(target.army - 50))
    );
    const actualTroops = Math.min(rawTroopsToPlayer, maxTargetTroops);
    if (actualTroops > 0) {
      target.army -= actualTroops;
      actor.army += actualTroops;
      appliedEffects.push(
        `${targetName} envió ${actualTroops.toLocaleString('es-ES')} soldados de refuerzo a ${actorName}.`
      );
    }
  }

  const rawTroopsToTarget = Math.max(0, Math.round(outcome.soldiersTransferToTarget || 0));
  if (rawTroopsToTarget > 0) {
    const maxActorTroops = Math.max(
      0,
      Math.min(Math.floor(actor.army * 0.45), Math.floor(actor.army - 50))
    );
    const actualTroops = Math.min(rawTroopsToTarget, maxActorTroops);
    if (actualTroops > 0) {
      actor.army -= actualTroops;
      target.army += actualTroops;
      appliedEffects.push(
        `${actorName} envió ${actualTroops.toLocaleString('es-ES')} soldados de apoyo a ${targetName}.`
      );
    }
  }

  // 4. Economic infrastructure & military structures built/transferred for the player
  const minesToAdd = Math.max(0, Math.min(5, Math.round(outcome.goldMinesToPlayer || 0)));
  if (minesToAdd > 0) {
    const before = actor.goldMines;
    actor.goldMines = Math.min(MAX_GOLD_MINES_TOTAL, actor.goldMines + minesToAdd);
    const added = actor.goldMines - before;
    if (added > 0) {
      appliedEffects.push(
        `${targetName} financió +${added} ${added === 1 ? 'Mina de Oro' : 'Minas de Oro'} para ${actorName}.`
      );
    }
  }

  const citiesToAdd = Math.max(0, Math.min(5, Math.round(outcome.citiesToPlayer || 0)));
  if (citiesToAdd > 0) {
    const before = actor.cities;
    actor.cities = Math.min(MAX_CITIES_TOTAL, actor.cities + citiesToAdd);
    const added = actor.cities - before;
    if (added > 0) {
      appliedEffects.push(
        `${targetName} desarrolló +${added} ${added === 1 ? 'Ciudad' : 'Ciudades'} en ${actorName}.`
      );
    }
  }

  const portsToAdd = Math.max(0, Math.min(2, Math.round(outcome.portsToPlayer || 0)));
  if (portsToAdd > 0) {
    const placed = placeDiplomaticStructures(sim, actorId, 'port', portsToAdd);
    if (placed > 0) {
      appliedEffects.push(
        `${targetName} construyó +${placed} ${placed === 1 ? 'Puerto naval' : 'Puertos navales'} en la costa de ${actorName}.`
      );
    }
  }

  const defensesToAdd = Math.max(0, Math.min(4, Math.round(outcome.defensesToPlayer || 0)));
  if (defensesToAdd > 0) {
    const placed = placeDiplomaticStructures(sim, actorId, 'defense', defensesToAdd);
    if (placed > 0) {
      appliedEffects.push(
        `${targetName} desplegó +${placed} ${placed === 1 ? 'Defensa militar' : 'Defensas militares'} en tu territorio.`
      );
      if (actorId === sim.playerId) soundEngine.playBuildStructure('defense');
    }
  }

  const barracksToAdd = Math.max(0, Math.min(3, Math.round(outcome.barracksToPlayer || 0)));
  if (barracksToAdd > 0) {
    const placed = placeDiplomaticStructures(sim, actorId, 'barracks', barracksToAdd);
    if (placed > 0) {
      appliedEffects.push(
        `${targetName} construyó +${placed} ${placed === 1 ? 'Cuartel Militar (+500 cap.)' : 'Cuarteles Militares'} en tu territorio.`
      );
      if (actorId === sim.playerId) soundEngine.playBuildStructure('defense');
    }
  }

  const antiNukesToAdd = Math.max(0, Math.min(2, Math.round(outcome.antiNukesToPlayer || 0)));
  if (antiNukesToAdd > 0) {
    const placed = placeDiplomaticStructures(sim, actorId, 'antiNuke', antiNukesToAdd);
    if (placed > 0) {
      appliedEffects.push(
        `${targetName} instaló +${placed} ${placed === 1 ? 'Sistema Antibombas' : 'Sistemas Antibombas'} en tu territorio.`
      );
      if (actorId === sim.playerId) soundEngine.playBuildStructure('defense');
    }
  }

  // 5. Exact drawn territory transfer OR generic territory cessions & peaceful annexation
  let targetWasAnnexed = false;
  let exactDrawnTransferred = false;

  if (drawnDemandAccepted && demandPaymentOk && drawnTerritory && target.alive) {
    const res = transferExactTerritoryPixels(sim, targetId, actorId, drawnTerritory.pixels);
    if (res.transferredPixels > 0) {
      exactDrawnTransferred = true;
      const km2 = (res.transferredPixels * 100).toLocaleString('es-ES');
      if (res.annexed) {
        targetWasAnnexed = true;
        appliedEffects.push(
          `¡Anexión diplomática! ${targetName} cedió todo el territorio dibujado (${km2} km²) y pasó a formar parte de ${actorName}.`
        );
      } else {
        appliedEffects.push(
          `${targetName} cedió exactamente el territorio dibujado (${km2} km²) a ${actorName} en el mapa.`
        );
        if (actorId === sim.playerId) soundEngine.playTreaty();
      }
    }
  } else if (drawnGiftAccepted && drawnTerritory && target.alive) {
    const res = transferExactTerritoryPixels(sim, actorId, targetId, drawnTerritory.pixels);
    if (res.transferredPixels > 0) {
      exactDrawnTransferred = true;
      const km2 = (res.transferredPixels * 100).toLocaleString('es-ES');
      appliedEffects.push(
        `${actorName} entregó exactamente el territorio dibujado (${km2} km²) a ${targetName} en el mapa.`
      );
      if (actorId === sim.playerId) soundEngine.playTreaty();
    }
  } else if (hasDrawnProposal && !outcome.drawnTerritoryAccepted) {
    appliedEffects.push(
      drawnTerritory!.mode === 'demand'
        ? `${targetName} no cedió el territorio dibujado.`
        : `${targetName} rechazó la transferencia del territorio dibujado.`
    );
  }

  const rawTerrToPlayer = exactDrawnTransferred
    ? 0
    : Math.max(0, Math.min(100, Math.round(outcome.territoryPctToPlayer || 0)));
  if (rawTerrToPlayer > 0 && target.alive) {
    const res = transferDiplomaticTerritory(sim, targetId, actorId, rawTerrToPlayer, true);
    if (res.transferredPixels > 0) {
      const km2 = (res.transferredPixels * 100).toLocaleString('es-ES');
      if (res.annexed) {
        targetWasAnnexed = true;
        appliedEffects.push(
          `¡Unificación total! ${targetName} cedió el 100% de su territorio (${km2} km²) y pasó a formar parte de ${actorName}.`
        );
      } else {
        appliedEffects.push(
          `${targetName} cedió ${km2} km² de territorio fronterizo a ${actorName} en el mapa.`
        );
      }
    }
  }

  const rawTerrToTarget = exactDrawnTransferred
    ? 0
    : Math.max(0, Math.min(60, Math.round(outcome.territoryPctToTarget || 0)));
  if (rawTerrToTarget > 0 && target.alive && !targetWasAnnexed) {
    const res = transferDiplomaticTerritory(sim, actorId, targetId, rawTerrToTarget, false);
    if (res.transferredPixels > 0) {
      const km2 = (res.transferredPixels * 100).toLocaleString('es-ES');
      appliedEffects.push(
        `${actorName} cedió ${km2} km² de territorio fronterizo a ${targetName}.`
      );
    }
  }

  // 6. Bilateral Treaty action & Non-aggression Truce (only if target is still alive)
  if (target.alive && !targetWasAnnexed) {
    const currentlyAtWar = hasTreaty(sim, actorId, targetId, TREATY_WAR);
    const currentlyAllied = hasTreaty(sim, actorId, targetId, TREATY_ALLIANCE);

    if (outcome.treatyAction === 'form_alliance' && !currentlyAtWar && !currentlyAllied) {
      setTreatyFlag(sim, actorId, targetId, TREATY_ALLIANCE, true);
      if (getRelation(sim, actorId, targetId) < 60) {
        setRelation(sim, actorId, targetId, 60);
      }
      sim.globalStability = Math.min(100, sim.globalStability + 1);
      appliedEffects.push(`Alianza estratégica firmada entre ${actorName} y ${targetName}.`);
      if (actorId === sim.playerId || targetId === sim.playerId) {
        soundEngine.playAllianceFormed();
      }
    } else if (outcome.treatyAction === 'break_alliance' && currentlyAllied) {
      setTreatyFlag(sim, actorId, targetId, TREATY_ALLIANCE, false);
      if (clampedDelta >= 0) {
        addRelation(sim, actorId, targetId, -12);
      }
      appliedEffects.push(`La alianza entre ${actorName} y ${targetName} quedó disuelta.`);
    } else if (outcome.treatyAction === 'make_peace' && currentlyAtWar) {
      const ok = makePeace(
        sim,
        actorId,
        targetId,
        `Tratado de paz acordado en cumbre diplomática entre ${actorName} y ${targetName}.`
      );
      if (ok) {
        appliedEffects.push(`Paz oficial firmada entre ${actorName} y ${targetName}.`);
      }
    } else if (outcome.treatyAction === 'declare_war' && !currentlyAtWar) {
      if (currentlyAllied) {
        setTreatyFlag(sim, actorId, targetId, TREATY_ALLIANCE, false);
      }
      const warRes = declareWar(sim, targetId, actorId);
      if (warRes.ok) {
        appliedEffects.push(`¡${targetName} declaró la guerra a ${actorName} tras la ruptura de la cumbre!`);
      } else {
        addRelation(sim, actorId, targetId, -15);
        appliedEffects.push(
          `Ruptura diplomática total con ${targetName} (sin frente directo inmediato para iniciar invasión).`
        );
      }
    }

    // Non-aggression pact / Truce
    const truceMonths = Math.max(0, Math.min(24, Math.round(outcome.truceMonthsToSet || 0)));
    if (truceMonths > 0 && !hasTreaty(sim, actorId, targetId, TREATY_WAR)) {
      sim.truceMonths[idxPair(actorId, targetId)] = Math.max(
        sim.truceMonths[idxPair(actorId, targetId)],
        truceMonths
      );
      sim.truceMonths[idxPair(targetId, actorId)] = Math.max(
        sim.truceMonths[idxPair(targetId, actorId)],
        truceMonths
      );
      appliedEffects.push(
        `Pacto de no agresión y tregua activo durante ${truceMonths} meses con ${targetName}.`
      );
    }

    // 7. Multilateral Diplomacy: 3rd-party war, peace, alliance break & ally backing
    const warThird = findDiplomaticCountryByName(sim, outcome.targetDeclaresWarOnCountryName, [
      actorId,
      targetId,
    ]);
    if (warThird && !hasTreaty(sim, targetId, warThird.id, TREATY_WAR)) {
      if (hasTreaty(sim, targetId, warThird.id, TREATY_ALLIANCE)) {
        setTreatyFlag(sim, targetId, warThird.id, TREATY_ALLIANCE, false);
      }
      sim.truceMonths[idxPair(targetId, warThird.id)] = 0;
      sim.truceMonths[idxPair(warThird.id, targetId)] = 0;
      const thirdWar = declareWar(sim, targetId, warThird.id);
      if (thirdWar.ok) {
        appliedEffects.push(
          `${targetName} cumplió el acuerdo y declaró la guerra a ${getCountryName(warThird)}.`
        );
      }
    }

    const peaceThird = findDiplomaticCountryByName(sim, outcome.targetMakesPeaceWithCountryName, [
      actorId,
      targetId,
    ]);
    if (peaceThird && hasTreaty(sim, targetId, peaceThird.id, TREATY_WAR)) {
      const ok = makePeace(
        sim,
        targetId,
        peaceThird.id,
        `Paz mediada por ${actorName} entre ${targetName} y ${getCountryName(peaceThird)}.`
      );
      if (ok) {
        appliedEffects.push(
          `Mediación exitosa: ${targetName} firmó la paz con ${getCountryName(peaceThird)}.`
        );
      }
    }

    const breakAllyThird = findDiplomaticCountryByName(
      sim,
      outcome.targetBreaksAllianceWithCountryName,
      [actorId, targetId]
    );
    if (breakAllyThird && hasTreaty(sim, targetId, breakAllyThird.id, TREATY_ALLIANCE)) {
      setTreatyFlag(sim, targetId, breakAllyThird.id, TREATY_ALLIANCE, false);
      addRelation(sim, targetId, breakAllyThird.id, -20);
      appliedEffects.push(
        `${targetName} rompió su alianza con ${getCountryName(breakAllyThird)}.`
      );
    }

    const alliesRelDelta = Math.max(
      -15,
      Math.min(15, Math.round(outcome.improveRelationsWithAlliesDelta || 0))
    );
    if (alliesRelDelta !== 0) {
      const targetAllies = getAllies(sim, targetId).filter((id) => id !== actorId);
      if (targetAllies.length > 0) {
        for (const allyId of targetAllies) {
          addRelation(sim, actorId, allyId, alliesRelDelta);
        }
        const sign = alliesRelDelta > 0 ? '+' : '';
        appliedEffects.push(
          `${targetName} influyó en sus ${targetAllies.length} aliados (${sign}${alliesRelDelta} relación con cada uno).`
        );
      }
    }

    // 8. Nuclear cooperation & allied nuclear strike
    const nukeThird = findDiplomaticCountryByName(sim, outcome.targetLaunchesNukeOnCountryName, [
      actorId,
      targetId,
    ]);
    if (nukeThird && !hasTreaty(sim, targetId, nukeThird.id, TREATY_ALLIANCE)) {
      const nukeCost = getNukeCost(sim, targetId);
      const prevCooldown = target.nukeCooldownDays ?? 0;
      const hadFunds = target.money >= nukeCost;
      if (!hadFunds) target.money = nukeCost;
      target.nukeCooldownDays = 0;
      const strikeRes = launchNukeAt(sim, targetId, nukeThird.capitalX, nukeThird.capitalY);
      if (strikeRes.ok) {
        appliedEffects.push(
          `¡Ataque nuclear aliado! ${targetName} lanzó una bomba nuclear sobre ${getCountryName(nukeThird)}.`
        );
      } else {
        target.nukeCooldownDays = prevCooldown;
      }
    }
  }

  if (outcome.resetPlayerNukeCooldown) {
    const hadCd = (actor.nukeCooldownDays ?? 0) > 0;
    actor.nukeCooldownDays = 0;
    appliedEffects.push(
      hadCd
        ? `Cooperación nuclear: la recarga de tu bomba nuclear quedó lista al 100% de inmediato.`
        : `Cooperación nuclear: tus sistemas de lanzamiento quedaron listos para operar sin demora.`
    );
  }

  // 9. Rebellion suppression & covert rebellion incitement
  if (outcome.suppressPlayerRebellions) {
    let calmedCount = 0;
    for (const c of sim.countries) {
      if (!c.alive && c.annexedById === actorId && (c.rebelUnrest ?? 0) > 0) {
        c.rebelUnrest = Math.max(0, Math.round((c.rebelUnrest ?? 0) * 0.5));
        calmedCount++;
      }
    }
    appliedEffects.push(
      calmedCount > 0
        ? `Fuerzas de paz de ${targetName} redujeron un 50% la rebeldía en ${calmedCount} territorios anexados.`
        : `${targetName} envió asesores de seguridad interna para reforzar la estabilidad de ${actorName}.`
    );
  }

  const rebelThird = findDiplomaticCountryByName(sim, outcome.inciteRebellionInCountryName, [
    actorId,
    targetId,
  ]);
  if (rebelThird) {
    let incited = 0;
    for (const c of sim.countries) {
      if (!c.alive && c.annexedById === rebelThird.id) {
        c.rebelUnrest = Math.min(100, (c.rebelUnrest ?? 0) + 45);
        incited++;
      }
    }
    if (incited > 0) {
      appliedEffects.push(
        `Operación encubierta: ${targetName} financió rebeldes en ${incited} regiones ocupadas por ${getCountryName(rebelThird)} (+45% rebeldía).`
      );
    } else {
      const armyLoss = Math.min(Math.floor(rebelThird.army * 0.15), 400);
      rebelThird.army = Math.max(50, rebelThird.army - armyLoss);
      appliedEffects.push(
        `Sabotaje interno: ${targetName} desestabilizó a ${getCountryName(rebelThird)} (-${armyLoss.toLocaleString('es-ES')} soldados por disturbios).`
      );
    }
  }

  // Refresh live economies immediately so new mines, cities, territory & armies reflect on HUD right away
  updateAllEconomies(sim, false);

  const newRel = getRelation(sim, actorId, targetId);
  const actualRelationDelta = newRel - prevRel;

  if (actualRelationDelta !== 0) {
    const sign = actualRelationDelta > 0 ? '+' : '';
    appliedEffects.unshift(
      `Relación con ${targetName}: ${prevRel}/100 → ${newRel}/100 (${sign}${actualRelationDelta}).`
    );
  } else if (appliedEffects.length === 0) {
    appliedEffects.push(`La relación con ${targetName} se mantuvo en ${newRel}/100 sin cambios territoriales ni tratados.`);
  }

  const chronicleType = targetWasAnnexed
    ? 'annex'
    : outcome.treatyAction === 'form_alliance'
      ? 'alliance'
      : outcome.treatyAction === 'make_peace'
        ? 'peace'
        : outcome.treatyAction === 'declare_war'
          ? 'war'
          : 'event';

  pushChronicle(
    sim,
    chronicleType,
    `${outcome.diplomaticHeadline} (${actorName} ↔ ${targetName}, relación ${actualRelationDelta >= 0 ? '+' : ''}${actualRelationDelta}).`,
    targetId
  );

  if (actorId === sim.playerId && outcome.treatyAction === 'none' && !targetWasAnnexed) {
    if (actualRelationDelta > 0) {
      soundEngine.playTreaty();
    } else if (actualRelationDelta < 0) {
      soundEngine.playClick();
    }
  }

  return {
    previousRelation: prevRel,
    newRelation: newRel,
    actualRelationDelta,
    appliedEffects,
    outcome,
  };
}

// ============================================================================
// ADMIN POWERS (exclusively invoked for verified admin santiagosorioax@gmail.com)
// ============================================================================

export function adminToggleInfiniteMoney(sim: SimulationState): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  sim.adminInfiniteMoney = !sim.adminInfiniteMoney;
  if (sim.adminInfiniteMoney) {
    p.money = 999_999_999;
    soundEngine.playMoneyEarned(false);
    return 'Dinero Infinito ACTIVADO ($999.999.999 constantes).';
  }
  return 'Dinero Infinito desactivado.';
}

export function adminToggleInfiniteArmy(sim: SimulationState): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  sim.adminInfiniteArmy = !sim.adminInfiniteArmy;
  if (sim.adminInfiniteArmy) {
    p.army = 999_999;
    updateAllEconomies(sim, false);
    soundEngine.playRecruit();
    return 'Ejército Infinito ACTIVADO (999.999 soldados sin desgaste).';
  }
  return 'Ejército Infinito desactivado.';
}

export function adminToggleGodMode(sim: SimulationState): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  const enable = !(sim.adminInfiniteMoney && sim.adminInfiniteArmy && sim.adminNoNukeCooldown);
  sim.adminInfiniteMoney = enable;
  sim.adminInfiniteArmy = enable;
  sim.adminNoNukeCooldown = enable;
  if (enable) {
    p.money = 999_999_999;
    p.army = 999_999;
    p.nukeCooldownDays = 0;
    for (const c of sim.countries) {
      if (!c.alive && c.annexedById === sim.playerId) {
        c.rebelUnrest = 0;
      }
    }
    updateAllEconomies(sim, false);
    soundEngine.playAnnexation(true);
    return 'MODO DIOS ACTIVADO: Dinero infinito, Ejército infinito, 0 recarga nuclear y 0% rebeldía.';
  }
  return 'Modo Dios desactivado.';
}

export function adminAddMoney(sim: SimulationState, amount: number): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  p.money = Math.max(0, Math.round(p.money + amount));
  soundEngine.playMoneyEarned(false);
  return `+$${amount.toLocaleString('es-ES')} añadidos a tu tesoro.`;
}

export function adminAddArmy(sim: SimulationState, amount: number): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  p.army = Math.max(0, Math.round(p.army + amount));
  soundEngine.playRecruit();
  return `+${amount.toLocaleString('es-ES')} soldados añadidos a tu ejército.`;
}

export function adminConquerCountry(sim: SimulationState, targetId: number): string {
  const p = sim.countries[sim.playerId];
  const t = sim.countries[targetId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  if (!t || !t.alive || targetId === sim.playerId) return 'País objetivo no disponible.';
  const targetName = getCountryName(t);
  const res = transferDiplomaticTerritory(sim, targetId, sim.playerId, 100, true);
  if (res.annexed) {
    updateAllEconomies(sim, false);
    pushChronicle(sim, 'annex', `[ADMIN] ${getCountryName(p)} anexó instantáneamente a ${targetName}.`, sim.playerId);
    return `${targetName} fue conquistado al instante.`;
  }
  return `No se pudo conquistar a ${targetName}.`;
}

export function adminConquerWorld(sim: SimulationState): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  let conquered = 0;
  for (const c of sim.countries) {
    if (!c.alive || c.id === sim.playerId) continue;
    const res = transferDiplomaticTerritory(sim, c.id, sim.playerId, 100, true);
    if (res.annexed) conquered++;
  }
  p.rebelUnrest = 0;
  for (const c of sim.countries) {
    if (!c.alive && c.annexedById === sim.playerId) {
      c.rebelUnrest = 0;
    }
  }
  updateAllEconomies(sim, false);
  sim.dirtyPixels = true;
  if (!sim.sandboxAfterVictory) {
    sim.outcome = 'victory';
  }
  pushChronicle(
    sim,
    'annex',
    `[ADMIN] ${getCountryName(p)} conquistó el mundo entero (${conquered} naciones anexadas).`,
    sim.playerId
  );
  soundEngine.playAnnexation(true);
  return `¡Mundo conquistado! ${conquered} países pasaron a formar parte de ${getCountryName(p)}.`;
}

export function adminMaxInfrastructure(sim: SimulationState): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  p.goldMines = MAX_GOLD_MINES_TOTAL;
  p.cities = MAX_CITIES_TOTAL;
  const defs = placeDiplomaticStructures(sim, sim.playerId, 'defense', 5);
  const bars = placeDiplomaticStructures(sim, sim.playerId, 'barracks', 5);
  const antis = placeDiplomaticStructures(sim, sim.playerId, 'antiNuke', 3);
  const ports = placeDiplomaticStructures(sim, sim.playerId, 'port', 2);
  updateAllEconomies(sim, false);
  soundEngine.playBuildStructure('defense');
  return `Infraestructura al máximo: ${p.goldMines} Minas, ${p.cities} Ciudades, +${defs} Defensas, +${bars} Cuarteles, +${antis} Antibombas, +${ports} Puertos.`;
}

export function adminResetNukeCooldown(sim: SimulationState): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  p.nukeCooldownDays = 0;
  soundEngine.playClick();
  return 'Bomba nuclear lista para lanzar (0 días de recarga).';
}

export function adminGlobalPeace(sim: SimulationState): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  const enemies = getEnemies(sim, sim.playerId);
  for (const eid of enemies) {
    makePeace(sim, sim.playerId, eid, `[ADMIN] Paz global firmada por ${getCountryName(p)}.`);
  }
  return enemies.length > 0
    ? `Paz instantánea firmada con ${enemies.length} países enemigos.`
    : 'No tenías guerras activas.';
}

export function adminAllyEveryone(sim: SimulationState): string {
  const p = sim.countries[sim.playerId];
  if (!p || !p.alive) return 'Tu país no está activo.';
  let count = 0;
  for (const c of sim.countries) {
    if (!c.alive || c.id === sim.playerId) continue;
    if (hasTreaty(sim, sim.playerId, c.id, TREATY_WAR)) {
      makePeace(sim, sim.playerId, c.id);
    }
    setRelation(sim, sim.playerId, c.id, 100);
    setTreatyFlag(sim, sim.playerId, c.id, TREATY_ALLIANCE, true);
    count++;
  }
  soundEngine.playAllianceFormed();
  return `Relación 100/100 y alianza global firmada con ${count} países.`;
}

export function adminPacifyAllRebellions(sim: SimulationState): string {
  let calmed = 0;
  for (const c of sim.countries) {
    if (!c.alive && c.annexedById === sim.playerId && (c.rebelUnrest ?? 0) > 0) {
      c.rebelUnrest = 0;
      calmed++;
    }
  }
  return calmed > 0
    ? `Rebeldía reducida a 0% en ${calmed} territorios anexados.`
    : 'Todas tus regiones ya están en 0% de rebeldía.';
}

// ============================================================================
// 5 GRAND STRATEGY SYSTEMS:
// 1. Military Doctrines  2. Maritime Trade Routes & Blockades
// 3. Espionage & Sabotage  4. Multilateral Summits & Crises  5. Timelapse
// ============================================================================

export function selectMilitaryDoctrine(
  sim: SimulationState,
  countryId: number,
  doctrine: Exclude<MilitaryDoctrine, 'none'>
): { ok: boolean; message: string } {
  const c = sim.countries[countryId];
  if (!c || !c.alive) return { ok: false, message: 'País inactivo.' };
  const info = MILITARY_DOCTRINES.find((d) => d.id === doctrine);
  if (!info) return { ok: false, message: 'Doctrina no válida.' };
  if (c.militaryDoctrine === doctrine) {
    return { ok: false, message: `Ya tienes activa la doctrina ${info.name}.` };
  }
  c.militaryDoctrine = doctrine;
  recomputeTradeRoutes(sim);
  updateAllEconomies(sim, false);
  pushChronicle(
    sim,
    'event',
    `${getCountryName(c)} adopta la doctrina militar «${info.name}».`,
    countryId
  );
  if (countryId === sim.playerId) soundEngine.playEvent();
  return { ok: true, message: `Doctrina «${info.name}» activada.` };
}

export function recomputeTradeRoutes(sim: SimulationState): void {
  const routes: MaritimeTradeRoute[] = [];
  const countByCountry = new Uint8Array(N_COUNTRIES);

  // Clean stale naval blockades (only valid while both alive & at war)
  if (sim.navalBlockades && sim.navalBlockades.length > 0) {
    sim.navalBlockades = sim.navalBlockades.filter((b) => {
      const att = sim.countries[b.attackerId];
      const tgt = sim.countries[b.targetId];
      return Boolean(att?.alive && tgt?.alive && hasTreaty(sim, b.attackerId, b.targetId, TREATY_WAR));
    });
  } else {
    sim.navalBlockades = [];
  }

  const portCountries = sim.countries.filter((c) => c.alive && c.ports.length > 0);
  if (portCountries.length < 2) {
    sim.tradeRoutes = routes;
    return;
  }

  // Prioritize player first so player routes always appear prominently
  portCountries.sort((a, b) => {
    if (a.id === sim.playerId) return -1;
    if (b.id === sim.playerId) return 1;
    return b.ports.length - a.ports.length || b.pixels - a.pixels;
  });

  const isUnderBlockadeBy = (cid: number): number | undefined => {
    // Explicit blockade action
    const explicit = sim.navalBlockades.find((b) => b.targetId === cid);
    if (explicit) return explicit.attackerId;
    // Automatic blockade if at war with a naval power that has ports or active invasions targeting this country
    const enemies = getEnemies(sim, cid);
    for (const eid of enemies) {
      const e = sim.countries[eid];
      if (!e || !e.alive) continue;
      if (e.militaryDoctrine === 'naval_hegemony' && e.ports.length > 0) return eid;
      const hasInvasion = sim.invasions.some((inv) => inv.attackerId === eid && inv.defenderId === cid);
      if (hasInvasion) return eid;
      // Naval proximity: enemy port near our port (< 130px)
      if (e.ports.length > 0) {
        const myP = sim.countries[cid].ports[0];
        if (myP && e.ports.some((ep) => Math.hypot(ep.x - myP.x, ep.y - myP.y) < 130)) {
          return eid;
        }
      }
    }
    return undefined;
  };

  for (let i = 0; i < portCountries.length; i++) {
    const a = portCountries[i];
    if (countByCountry[a.id] >= 4) continue;
    if ((a.embargoUntilDay ?? 0) > sim.totalDays) continue;

    // Pick closest compatible maritime partners with relation > 50
    const candidates: Array<{ partner: CountryState; dist: number; rel: number }> = [];
    for (let j = i + 1; j < portCountries.length; j++) {
      const b = portCountries[j];
      if (countByCountry[b.id] >= 4) continue;
      if ((b.embargoUntilDay ?? 0) > sim.totalDays) continue;
      if (hasTreaty(sim, a.id, b.id, TREATY_WAR)) continue;
      const rel = getRelation(sim, a.id, b.id);
      if (rel <= 50) continue;
      const pA = a.ports[0];
      const pB = b.ports[0];
      const dx = Math.abs(pA.x - pB.x);
      const dy = pA.y - pB.y;
      // Avoid wrapping across the whole globe visually (> 420px horizontal)
      if (dx > 420) continue;
      const dist = Math.hypot(dx, dy);
      if (dist > 440) continue;
      candidates.push({ partner: b, dist, rel });
    }

    candidates.sort((x, y) => {
      const allyX = hasTreaty(sim, a.id, x.partner.id, TREATY_ALLIANCE) ? -140 : 0;
      const allyY = hasTreaty(sim, a.id, y.partner.id, TREATY_ALLIANCE) ? -140 : 0;
      return x.dist + allyX - (y.dist + allyY);
    });

    for (const cand of candidates) {
      if (countByCountry[a.id] >= 4) break;
      const b = cand.partner;
      if (countByCountry[b.id] >= 4) continue;

      const pA = a.ports[0];
      const pB = b.ports[0];
      const blockA = isUnderBlockadeBy(a.id);
      const blockB = isUnderBlockadeBy(b.id);
      const blockedById = blockA ?? blockB;

      routes.push({
        fromId: a.id,
        toId: b.id,
        fromX: pA.x,
        fromY: pA.y,
        toX: pB.x,
        toY: pB.y,
        blocked: blockedById !== undefined,
        blockedById,
      });
      countByCountry[a.id]++;
      countByCountry[b.id]++;
      if (routes.length >= 48) break;
    }
    if (routes.length >= 48) break;
  }

  sim.tradeRoutes = routes;
}

export function getTradeRouteSummary(
  sim: SimulationState,
  countryId: number
): { activeCount: number; blockedCount: number; bonusPct: number } {
  const routes = sim.tradeRoutes ?? [];
  let activeCount = 0;
  let blockedCount = 0;
  for (const r of routes) {
    if (r.fromId === countryId || r.toId === countryId) {
      if (r.blocked) blockedCount++;
      else activeCount++;
    }
  }
  const c = sim.countries[countryId];
  const perRoute = c?.militaryDoctrine === 'naval_hegemony' ? 22 : 15;
  const cap = c?.militaryDoctrine === 'naval_hegemony' ? 88 : 60;
  return {
    activeCount,
    blockedCount,
    bonusPct: Math.min(cap, activeCount * perRoute),
  };
}

export function toggleNavalBlockade(
  sim: SimulationState,
  attackerId: number,
  targetId: number
): { ok: boolean; message: string } {
  const att = sim.countries[attackerId];
  const tgt = sim.countries[targetId];
  if (!att?.alive || !tgt?.alive) return { ok: false, message: 'País no activo.' };
  if (!hasTreaty(sim, attackerId, targetId, TREATY_WAR)) {
    return { ok: false, message: 'Solo puedes imponer un bloqueo naval a un país con el que estés en guerra.' };
  }
  if (att.ports.length === 0) {
    return { ok: false, message: 'Necesitas al menos un Puerto Naval para ejecutar un bloqueo marítimo.' };
  }
  if (tgt.ports.length === 0) {
    return { ok: false, message: `${getCountryName(tgt)} no tiene puertos navales que bloquear.` };
  }
  sim.navalBlockades = sim.navalBlockades ?? [];
  const idx = sim.navalBlockades.findIndex(
    (b) => b.attackerId === attackerId && b.targetId === targetId
  );
  if (idx >= 0) {
    sim.navalBlockades.splice(idx, 1);
    recomputeTradeRoutes(sim);
    updateAllEconomies(sim, false);
    return { ok: true, message: `Bloqueo naval sobre ${getCountryName(tgt)} levantado.` };
  }
  sim.navalBlockades.push({ attackerId, targetId });
  recomputeTradeRoutes(sim);
  updateAllEconomies(sim, false);
  pushChronicle(
    sim,
    'war',
    `${getCountryName(att)} impone un bloqueo naval total sobre los puertos de ${getCountryName(tgt)}, cortando sus rutas comerciales.`,
    attackerId
  );
  if (attackerId === sim.playerId) soundEngine.playBuildStructure('port');
  return {
    ok: true,
    message: `¡Bloqueo naval activo! Cortaste las rutas marítimas de ${getCountryName(tgt)}.`,
  };
}

export function getEspionageCost(sim: SimulationState, op: EspionageOpType): number {
  const isHard = sim.difficulty === 'hard';
  if (op === 'intel') return isHard ? 900 : 350;
  if (op === 'fund_rebels') return isHard ? 2400 : 800;
  return isHard ? 5500 : 1800; // sabotage_antinuke
}

export function executeEspionageOperation(
  sim: SimulationState,
  actorId: number,
  targetId: number,
  op: EspionageOpType
): { ok: boolean; message: string } {
  const actor = sim.countries[actorId];
  const target = sim.countries[targetId];
  if (!actor?.alive || !target?.alive || actorId === targetId) {
    return { ok: false, message: 'Objetivo no válido para espionaje.' };
  }
  sim.espionageCooldownUntilDay = sim.espionageCooldownUntilDay ?? {};
  sim.intelRevealedUntilDay = sim.intelRevealedUntilDay ?? {};
  const cdUntil = sim.espionageCooldownUntilDay[targetId] ?? 0;
  if (cdUntil > sim.totalDays) {
    return {
      ok: false,
      message: `Red de espionaje en ${getCountryName(target)} en enfriamiento (${cdUntil - sim.totalDays} días).`,
    };
  }
  const cost = getEspionageCost(sim, op);
  if (actor.money < cost) {
    return {
      ok: false,
      message: `Necesitas $${cost.toLocaleString('es-ES')} para esta operación encubierta.`,
    };
  }

  actor.money = Math.max(0, actor.money - cost);
  sim.espionageCooldownUntilDay[targetId] = sim.totalDays + 30;
  // Slight risk of diplomatic exposure
  addRelation(sim, actorId, targetId, -6);

  if (op === 'intel') {
    sim.intelRevealedUntilDay[targetId] = sim.totalDays + 180;
    pushChronicle(
      sim,
      'event',
      `Inteligencia de ${getCountryName(actor)} infiltra los archivos secretos de ${getCountryName(target)} (+10% ventaja táctica).`,
      targetId
    );
    if (actorId === sim.playerId) soundEngine.playEvent();
    return {
      ok: true,
      message: `Inteligencia obtenida de ${getCountryName(target)}: reservas ($${Math.round(target.money).toLocaleString('es-ES')}), ejército (${Math.round(target.army).toLocaleString('es-ES')}) y +10% ventaja táctica por 6 meses.`,
    };
  }

  if (op === 'fund_rebels') {
    const occupied = sim.countries.filter((c) => !c.alive && c.annexedById === targetId);
    if (occupied.length > 0) {
      let boostedNames: string[] = [];
      for (const occ of occupied.slice(0, 4)) {
        occ.rebelUnrest = Math.min(100, (occ.rebelUnrest ?? 0) + 45);
        boostedNames.push(getCountryName(occ));
      }
      pushChronicle(
        sim,
        'event',
        `Células rebeldes financiadas en secreto desatan agitación en territorios ocupados por ${getCountryName(target)} (${boostedNames.slice(0, 2).join(', ')}).`,
        targetId
      );
      if (actorId === sim.playerId) soundEngine.playEvent();
      return {
        ok: true,
        message: `¡Células rebeldes financiadas! +45% de rebeldía en ${boostedNames.join(', ')} (territorios ocupados por ${getCountryName(target)}).`,
      };
    } else {
      // No annexed territories: covert sabotage weakens enemy army & drains treasury
      const armyLoss = Math.max(20, Math.round(target.army * 0.1));
      target.army = Math.max(10, target.army - armyLoss);
      pushChronicle(
        sim,
        'event',
        `Sabotaje encubierto provoca deserciones en ${getCountryName(target)} (-${armyLoss.toLocaleString('es-ES')} soldados).`,
        targetId
      );
      if (actorId === sim.playerId) soundEngine.playEvent();
      return {
        ok: true,
        message: `Sin territorios anexados, tus agentes provocaron deserciones internas en ${getCountryName(target)} (-${armyLoss.toLocaleString('es-ES')} soldados).`,
      };
    }
  }

  // sabotage_antinuke
  if (target.antiNukes.length === 0) {
    // Refund half if target had no anti-nukes
    actor.money += Math.round(cost * 0.5);
    return {
      ok: false,
      message: `${getCountryName(target)} no tiene Sistemas Antibombas activos (50% del costo reembolsado).`,
    };
  }
  target.antiNukeSabotagedUntilDay = sim.totalDays + 90;
  pushChronicle(
    sim,
    'event',
    `¡Sabotaje de inteligencia! Los Sistemas Antibombas de ${getCountryName(target)} quedaron desactivados durante 90 días.`,
    targetId
  );
  if (actorId === sim.playerId) soundEngine.playEvent();
  return {
    ok: true,
    message: `¡Éxito! Los radares Antibombas de ${getCountryName(target)} están saboteados y desactivados por 90 días.`,
  };
}

export function buildMultilateralSummitParticipants(
  sim: SimulationState,
  focusTargetId?: number,
  instigatorId?: number
): MultilateralParticipantSnapshot[] {
  const player = sim.countries[sim.playerId];
  const pickedIds: number[] = [];

  const addIfValid = (id: number | undefined) => {
    if (
      id === undefined ||
      id === sim.playerId ||
      pickedIds.includes(id) ||
      !sim.countries[id]?.alive
    ) {
      return;
    }
    pickedIds.push(id);
  };

  addIfValid(focusTargetId);
  if (instigatorId !== undefined && instigatorId !== sim.playerId) {
    addIfValid(instigatorId);
  }

  // Add neighboring or major powers to reach 3 AI participants (4 nations total including player)
  const pool = sim.countries
    .filter((c) => c.alive && c.id !== sim.playerId && !pickedIds.includes(c.id))
    .map((c) => {
      let score = c.army * 0.4 + c.pixels * 1.2;
      if (sim.mapData.landNeighbors[sim.playerId].has(c.id)) score += 600;
      if (focusTargetId !== undefined && sim.mapData.landNeighbors[focusTargetId]?.has(c.id)) score += 500;
      if (hasTreaty(sim, sim.playerId, c.id, TREATY_ALLIANCE)) score += 350;
      if (hasTreaty(sim, sim.playerId, c.id, TREATY_WAR)) score += 450;
      if (c.seed.continent === player.seed.continent) score += 220;
      return { id: c.id, score };
    })
    .sort((a, b) => b.score - a.score);

  for (const item of pool) {
    if (pickedIds.length >= 3) break;
    pickedIds.push(item.id);
  }

  return pickedIds.map((cid) => {
    const c = sim.countries[cid];
    const annexedCount = sim.countries.filter((o) => !o.alive && o.annexedById === cid).length;
    return {
      countryId: cid,
      name: getCountryName(c),
      baseName: c.seed.name,
      iso2: c.seed.iso2,
      capital: c.seed.capital,
      continent: c.seed.continent,
      money: Math.round(c.money),
      army: Math.round(c.army),
      territoryKm2: c.pixels * 100,
      relationWithPlayer: getRelation(sim, sim.playerId, cid),
      atWarWithPlayer: hasTreaty(sim, sim.playerId, cid, TREATY_WAR),
      alliedWithPlayer: hasTreaty(sim, sim.playerId, cid, TREATY_ALLIANCE),
      hasNukesRisk: Boolean(c.lastNukeStrike),
      annexedCount,
    };
  });
}

export function maybeTriggerMultilateralCrisis(
  sim: SimulationState,
  type: MultilateralCrisisType,
  instigatorId: number
): void {
  if (sim.isMultiplayer || sim.outcome !== 'none' || sim.pendingMultilateralCrisis) return;
  const player = sim.countries[sim.playerId];
  if (!player?.alive) return;

  sim.triggeredCrisisKeys = sim.triggeredCrisisKeys ?? [];
  const key = `${type}:${instigatorId}`;
  if (sim.triggeredCrisisKeys.includes(key)) return;
  // Cap automatic emergency summits to avoid spam
  if (sim.triggeredCrisisKeys.length >= 6) return;

  const instigator = sim.countries[instigatorId];
  if (!instigator?.alive) return;

  const participants = buildMultilateralSummitParticipants(sim, undefined, instigatorId);
  if (participants.length < 2) return;

  sim.triggeredCrisisKeys.push(key);
  const instName = getCountryName(instigator);
  const title =
    type === 'nuclear_crisis'
      ? `Crisis Nuclear Global: Detonación de ${instName}`
      : `Cumbre de Emergencia: Expansión Imperial de ${instName}`;
  const description =
    type === 'nuclear_crisis'
      ? `${instName} ha cruzado el umbral atómico. Las potencias mundiales convocan una Cumbre Multilateral de emergencia para decidir sanciones, un Tratado de No Proliferación o una coalición armada.`
      : `${instName} ya ha anexado a más de 15 naciones. Potencias vecinas convocan una Cumbre Multilateral para contener su hegemonía mediante embargos o una coalición militar.`;

  sim.pendingMultilateralCrisis = {
    id: sim.nextIdCounter++,
    type,
    title,
    description,
    instigatorId,
    participantIds: participants.map((p) => p.countryId),
  };
  pushChronicle(sim, 'event', `CUMBRE MULTILATERAL CONVOCADA: ${title}.`, instigatorId);
}

export function applyMultilateralSummitOutcome(
  sim: SimulationState,
  playerId: number,
  participantIds: number[],
  outcome: MultilateralResolutionOutcome
): AppliedMultilateralResult {
  const player = sim.countries[playerId];
  const appliedEffects: string[] = [];

  // 1. Relation deltas across participating countries
  if (Array.isArray(outcome.relationDeltas)) {
    for (const rd of outcome.relationDeltas.slice(0, 6)) {
      const target = findDiplomaticCountryByName(sim, rd.countryName, [playerId]);
      if (target && participantIds.includes(target.id)) {
        const clamped = Math.max(-35, Math.min(35, Math.round(rd.delta || 0)));
        if (clamped !== 0) {
          addRelation(sim, playerId, target.id, clamped);
          appliedEffects.push(
            `Relación con ${getCountryName(target)}: ${clamped > 0 ? '+' : ''}${clamped}`
          );
        }
      }
    }
  }

  // 2. Global Trade Embargo resolution
  if (outcome.embargoTargetCountryName && (outcome.embargoMonths ?? 0) > 0) {
    const embargoTarget = findDiplomaticCountryByName(sim, outcome.embargoTargetCountryName, []);
    if (embargoTarget && embargoTarget.alive) {
      const months = Math.max(1, Math.min(18, Math.round(outcome.embargoMonths ?? 6)));
      embargoTarget.embargoUntilDay = Math.max(
        embargoTarget.embargoUntilDay ?? 0,
        sim.totalDays + months * 30
      );
      recomputeTradeRoutes(sim);
      appliedEffects.push(
        `Embargo comercial global contra ${getCountryName(embargoTarget)} por ${months} meses (-40% industria y sin rutas marítimas)`
      );
    }
  }

  // 3. Nuclear Non-Proliferation Treaty
  if ((outcome.nuclearNonProliferationMonths ?? 0) > 0) {
    const months = Math.max(1, Math.min(24, Math.round(outcome.nuclearNonProliferationMonths ?? 12)));
    sim.nuclearNonProliferationUntilDay = Math.max(
      sim.nuclearNonProliferationUntilDay ?? 0,
      sim.totalDays + months * 30
    );
    sim.globalTension = Math.max(10, sim.globalTension - 14);
    appliedEffects.push(
      `Tratado Global de No Proliferación Nuclear firmado por ${months} meses (bombas nucleares bloqueadas)`
    );
  }

  // 4. Coordinated Military Coalition
  if (outcome.coalitionTargetCountryName) {
    const coalTarget = findDiplomaticCountryByName(sim, outcome.coalitionTargetCountryName, []);
    if (coalTarget && coalTarget.alive) {
      const declaredMembers: string[] = [];
      const memberPool = new Set<number>(participantIds);
      if (Array.isArray(outcome.coalitionMemberNames)) {
        for (const mn of outcome.coalitionMemberNames) {
          const found = findDiplomaticCountryByName(sim, mn, [coalTarget.id]);
          if (found) memberPool.add(found.id);
        }
      }
      for (const mid of memberPool) {
        if (mid === coalTarget.id) continue;
        const m = sim.countries[mid];
        if (!m?.alive) continue;
        if (!hasTreaty(sim, mid, coalTarget.id, TREATY_WAR)) {
          setTreatyFlag(sim, mid, coalTarget.id, TREATY_ALLIANCE, false);
          setTreatyFlag(sim, mid, coalTarget.id, TREATY_WAR, true);
          sim.truceMonths[idxPair(mid, coalTarget.id)] = 0;
          sim.truceMonths[idxPair(coalTarget.id, mid)] = 0;
          sim.wars.push({ a: mid, b: coalTarget.id, startTotalDays: sim.totalDays });
          declaredMembers.push(getCountryName(m));
        }
      }
      if (declaredMembers.length > 0) {
        appliedEffects.push(
          `Coalición militar declarada contra ${getCountryName(coalTarget)} (${declaredMembers.slice(0, 4).join(', ')})`
        );
      }
    }
  }

  // 5. Multilateral Peace Treaties
  if (Array.isArray(outcome.globalPeaceBetween)) {
    for (const pair of outcome.globalPeaceBetween.slice(0, 4)) {
      const ca = findDiplomaticCountryByName(sim, pair.a, []);
      const cb = findDiplomaticCountryByName(sim, pair.b, []);
      if (ca && cb && ca.id !== cb.id && hasTreaty(sim, ca.id, cb.id, TREATY_WAR)) {
        makePeace(sim, ca.id, cb.id, `Paz multilateral acordada en cumbre internacional.`);
        appliedEffects.push(`Paz firmada entre ${getCountryName(ca)} y ${getCountryName(cb)}`);
      }
    }
  }

  // 6. Joint economic or military aid to player
  const aidMoney = Math.max(0, Math.min(25000, Math.round(outcome.aidToPlayerMoney ?? 0)));
  if (aidMoney > 0 && player.alive) {
    player.money = Math.min(getMoneyCap(player, sim.difficulty), player.money + aidMoney);
    appliedEffects.push(`Fondo de ayuda multilateral recibido: +$${aidMoney.toLocaleString('es-ES')}`);
  }
  const aidSoldiers = Math.max(0, Math.min(3000, Math.round(outcome.aidToPlayerSoldiers ?? 0)));
  if (aidSoldiers > 0 && player.alive) {
    const cap = getArmyCap(player, sim.difficulty);
    player.army = Math.min(cap, player.army + aidSoldiers);
    appliedEffects.push(`Contingente multinacional de apoyo: +${aidSoldiers.toLocaleString('es-ES')} soldados`);
  }

  sim.pendingMultilateralCrisis = null;
  updateAllEconomies(sim, false);
  pushChronicle(
    sim,
    'event',
    `RESOLUCIÓN DE CUMBRE MULTILATERAL: ${outcome.headline}`,
    playerId
  );
  recordTimelapseSnapshot(sim, `Cumbre IA: ${outcome.headline}`, 'summit');
  soundEngine.playEvent();

  return {
    appliedEffects:
      appliedEffects.length > 0
        ? appliedEffects
        : ['La cumbre cerró con una declaración diplomática conjunta sin sanciones vinculantes.'],
    outcome,
  };
}

export function recordTimelapseSnapshot(
  sim: SimulationState,
  milestone?: string,
  milestoneType?: TimelapseFrame['milestoneType']
): void {
  if (!sim.timelapseFrames) sim.timelapseFrames = [];
  // Avoid duplicate snapshots on the exact same day unless this one carries a milestone
  const last = sim.timelapseFrames[sim.timelapseFrames.length - 1];
  if (last && last.totalDays === sim.totalDays && !milestone) return;

  let totalLand = 0;
  const aliveList: CountryState[] = [];
  for (const c of sim.countries) {
    if (c.alive && c.pixels > 0) {
      totalLand += c.pixels;
      aliveList.push(c);
    }
  }
  aliveList.sort((a, b) => b.pixels - a.pixels);
  const topEmpires: TimelapseEmpireStat[] = aliveList.slice(0, 5).map((c) => ({
    id: c.id,
    name: getCountryName(c),
    iso2: c.seed.iso2,
    color: c.color,
    pixels: c.pixels,
    pct: totalLand > 0 ? Math.round((c.pixels / totalLand) * 1000) / 10 : 0,
  }));

  const frame: TimelapseFrame = {
    totalDays: sim.totalDays,
    dateLabel: formatFullDate(sim.day, sim.month, sim.year),
    grid: downsampleOwnerGrid(sim.ownerGrid),
    topEmpires,
    ...(milestone ? { milestone, milestoneType } : {}),
  };

  if (last && last.totalDays === sim.totalDays && milestone) {
    sim.timelapseFrames[sim.timelapseFrames.length - 1] = frame;
    return;
  }

  sim.timelapseFrames.push(frame);
  if (sim.timelapseFrames.length > MAX_TIMELAPSE_FRAMES) {
    // Keep first frame (start) + milestone frames + evenly pruned intermediates
    const first = sim.timelapseFrames[0];
    const rest = sim.timelapseFrames.slice(1);
    // Drop the oldest non-milestone frame to stay bounded
    const dropIdx = rest.findIndex((f) => !f.milestone);
    if (dropIdx >= 0) {
      rest.splice(dropIdx, 1);
    } else {
      rest.shift();
    }
    sim.timelapseFrames = [first, ...rest];
  }
}

export const EMERGENCY_STAND_TERRITORY_PCT = 30;
export const EMERGENCY_STAND_DURATION_SECONDS = 15;
export const EMERGENCY_STAND_COOLDOWN_SECONDS = 30;

export interface EmergencyStandStatus {
  territoryPct: number;
  belowThreshold: boolean;
  eligible: boolean;
  activeSecondsLeft: number;
  cooldownSecondsLeft: number;
  moneyToConvert: number;
  soldiersToGain: number;
}

export function getEmergencyStandStatus(
  sim: SimulationState,
  countryId: number
): EmergencyStandStatus {
  const c = sim.countries[countryId];
  if (!c || !c.alive || c.pixels <= 0) {
    return {
      territoryPct: 0,
      belowThreshold: false,
      eligible: false,
      activeSecondsLeft: 0,
      cooldownSecondsLeft: 0,
      moneyToConvert: 0,
      soldiersToGain: 0,
    };
  }
  const basePixels = Math.max(1, c.initialPixels);
  const rawPct = (c.pixels / basePixels) * 100;
  const territoryPct = Math.max(1, Math.round(rawPct));
  const belowThreshold = rawPct < EMERGENCY_STAND_TERRITORY_PCT;
  const activeSecondsLeft = Math.max(0, Math.round(c.emergencyStandSecondsLeft ?? 0));
  const cooldownSecondsLeft = Math.max(0, Math.round(c.emergencyStandCooldownSeconds ?? 0));
  const recruitCost = getArmyRecruitCost(sim.difficulty);
  const recruitAmount = getArmyRecruitAmount(sim.difficulty);
  const moneyToConvert = Math.max(0, Math.floor(c.money));
  const soldiersToGain =
    moneyToConvert > 0
      ? Math.max(1, Math.floor((moneyToConvert / recruitCost) * recruitAmount))
      : 0;
  const eligible = belowThreshold && activeSecondsLeft === 0 && cooldownSecondsLeft === 0;

  return {
    territoryPct,
    belowThreshold,
    eligible,
    activeSecondsLeft,
    cooldownSecondsLeft,
    moneyToConvert,
    soldiersToGain,
  };
}

export function activateEmergencyStand(
  sim: SimulationState,
  countryId: number
): { ok: boolean; message: string; soldiersGained?: number } {
  const c = sim.countries[countryId];
  if (!c || !c.alive) {
    return { ok: false, message: 'Tu país no está activo.' };
  }
  const status = getEmergencyStandStatus(sim, countryId);
  if (status.activeSecondsLeft > 0) {
    return {
      ok: false,
      message: `Movilización de emergencia ya activa (${status.activeSecondsLeft}s restantes).`,
    };
  }
  if (!status.belowThreshold) {
    return {
      ok: false,
      message: `Solo se desbloquea cuando te queda menos del ${EMERGENCY_STAND_TERRITORY_PCT}% de tu territorio (tienes ${status.territoryPct}%).`,
    };
  }
  if (status.cooldownSecondsLeft > 0) {
    return {
      ok: false,
      message: `Botón de emergencia en recarga (${status.cooldownSecondsLeft}s restantes).`,
    };
  }

  const gained = status.soldiersToGain;
  const spent = status.moneyToConvert;
  c.money = 0;
  c.army = Math.round(c.army + gained);
  c.emergencyStandSecondsLeft = EMERGENCY_STAND_DURATION_SECONDS;
  c.emergencyStandCooldownSeconds =
    EMERGENCY_STAND_DURATION_SECONDS + EMERGENCY_STAND_COOLDOWN_SECONDS;
  c.netIncome = 0;

  updateAllEconomies(sim, false);

  const name = getCountryName(c);
  pushChronicle(
    sim,
    'war',
    `¡ÚLTIMO BASTIÓN! ${name} convierte todo su tesoro ($${spent.toLocaleString('es-ES')}) en +${gained.toLocaleString('es-ES')} soldados y duplica su velocidad de ataque durante ${EMERGENCY_STAND_DURATION_SECONDS}s.`,
    countryId
  );
  recordTimelapseSnapshot(sim, `Último Bastión de ${name}`, 'war');
  if (countryId === sim.playerId) {
    soundEngine.playEvent();
  }

  return {
    ok: true,
    soldiersGained: gained,
    message:
      gained > 0
        ? `¡ÚLTIMO BASTIÓN ACTIVADO! +${gained.toLocaleString('es-ES')} soldados · Ataque ×2 durante ${EMERGENCY_STAND_DURATION_SECONDS}s (ingresos detenidos).`
        : `¡ÚLTIMO BASTIÓN ACTIVADO! Ataque ×2 durante ${EMERGENCY_STAND_DURATION_SECONDS}s (ingresos detenidos).`,
  };
}



