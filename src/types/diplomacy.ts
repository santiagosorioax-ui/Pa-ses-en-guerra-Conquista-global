export type DiplomaticReplySentiment = 'positive' | 'negative' | 'neutral';

export interface DiplomaticMessage {
  role: 'player' | 'country';
  text: string;
  timestamp: number;
  sentiment?: DiplomaticReplySentiment;
}

export interface DiplomaticNationSnapshot {
  name: string;
  baseName: string;
  capital: string;
  continent: string;
  money: number;
  netIncome: number;
  army: number;
  armyCap: number;
  territoryKm2: number;
  defenses: number;
  antiNukes: number;
  barracks: number;
  ports: number;
  allies: string[];
  enemies: string[];
}

export type TerritoryProposalMode = 'demand' | 'gift';

export interface TerritoryProposalContext {
  mode: TerritoryProposalMode;
  drawnPixelsCount: number;
  drawnAreaKm2: number;
  drawnPctOfSource: number; // 0..100
  includesCapital: boolean;
  estimatedFairValue: number;
  playerProposedPrice: number; // Used in 'gift' mode ($0 = free gift)
  revisionCount: number;
}

export interface DrawnTerritoryTransferPayload {
  mode: TerritoryProposalMode;
  pixels: number[];
}

export interface DiplomaticMeetingContext {
  player: DiplomaticNationSnapshot;
  target: DiplomaticNationSnapshot;
  relation: number; // 1..100
  atWar: boolean;
  allied: boolean;
  difficulty: 'normal' | 'hard' | 'ww2';
  dateLabel: string;
  globalTension: number;
  aliveCountryNames: string[];
  territoryProposal?: TerritoryProposalContext;
}

export type DiplomaticTreatyAction =
  | 'none'
  | 'form_alliance'
  | 'break_alliance'
  | 'make_peace'
  | 'declare_war';

export type DiplomaticTone = 'hostile' | 'tense' | 'neutral' | 'friendly' | 'historic';

export interface DiplomaticMeetingOutcome {
  summary: string;
  diplomaticHeadline: string;
  tone: DiplomaticTone;
  relationDelta: number; // -40..+35
  treatyAction: DiplomaticTreatyAction;
  moneyTransferToTarget: number;
  moneyTransferToPlayer: number;
  soldiersTransferToPlayer: number;
  soldiersTransferToTarget: number;
  drawnTerritoryAccepted?: boolean;
  territoryPctToPlayer?: number; // 0..100 (100 = peaceful annexation / total surrender)
  territoryPctToTarget?: number; // 0..60
  goldMinesToPlayer?: number; // 0..5
  citiesToPlayer?: number; // 0..5
  portsToPlayer?: number; // 0..2
  defensesToPlayer?: number; // 0..4
  barracksToPlayer?: number; // 0..3
  antiNukesToPlayer?: number; // 0..2
  truceMonthsToSet?: number; // 0..24 (non-aggression pact)
  targetDeclaresWarOnCountryName: string;
  targetMakesPeaceWithCountryName?: string;
  targetBreaksAllianceWithCountryName?: string;
  targetLaunchesNukeOnCountryName?: string;
  improveRelationsWithAlliesDelta?: number; // -15..+15
  resetPlayerNukeCooldown?: boolean;
  suppressPlayerRebellions?: boolean;
  inciteRebellionInCountryName?: string;
  reasons: string[];
}

export interface AppliedMeetingResult {
  previousRelation: number;
  newRelation: number;
  actualRelationDelta: number;
  appliedEffects: string[];
  outcome: DiplomaticMeetingOutcome;
}

export type MultilateralCrisisType =
  | 'nuclear_crisis'
  | 'expansion_crisis'
  | 'world_war'
  | 'diplomatic_summit';

export interface MultilateralParticipantSnapshot {
  countryId: number;
  name: string;
  baseName: string;
  iso2: string;
  capital: string;
  continent: string;
  money: number;
  army: number;
  territoryKm2: number;
  relationWithPlayer: number;
  atWarWithPlayer: boolean;
  alliedWithPlayer: boolean;
  hasNukesRisk?: boolean;
  annexedCount?: number;
}

export interface MultilateralMessage {
  role: 'player' | 'leader';
  speakerCountryId?: number;
  speakerName: string;
  speakerIso2?: string;
  text: string;
  timestamp: number;
  sentiment?: DiplomaticReplySentiment;
}

export interface MultilateralSummitContext {
  crisisType: MultilateralCrisisType;
  crisisTitle: string;
  crisisDescription: string;
  instigatorCountryName?: string;
  player: DiplomaticNationSnapshot;
  participants: MultilateralParticipantSnapshot[]; // 2..3 AI leaders alongside player (3..4 nations total)
  difficulty: 'normal' | 'hard' | 'ww2';
  dateLabel: string;
  globalTension: number;
  aliveCountryNames: string[];
}

export interface MultilateralResolutionOutcome {
  headline: string;
  summary: string;
  tone: DiplomaticTone;
  embargoTargetCountryName?: string; // Global trade embargo (-40% economy, cuts routes)
  embargoMonths?: number; // 0..18
  nuclearNonProliferationMonths?: number; // 0..24 (global nuclear launch freeze)
  coalitionTargetCountryName?: string; // Coordinated military coalition war declaration
  coalitionMemberNames?: string[]; // Participating countries joining war against target
  relationDeltas: Array<{ countryName: string; delta: number }>;
  aidToPlayerMoney?: number;
  aidToPlayerSoldiers?: number;
  globalPeaceBetween?: Array<{ a: string; b: string }>;
  reasons: string[];
}

export interface AppliedMultilateralResult {
  appliedEffects: string[];
  outcome: MultilateralResolutionOutcome;
}

