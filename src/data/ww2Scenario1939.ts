import { COUNTRIES_195 } from './countries195';
import type { WorldMapData } from '../engine/mapRasterizer';

export type Ww2Faction = 'axis' | 'allies' | 'comintern' | 'neutral_key';

export interface Ww2CountryConfig {
  iso2: string;
  historicalName: string;
  faction: Ww2Faction;
  roleSummary: string;
  startArmy: number;
  startMoney: number;
  startGoldMines: number;
  startCities: number;
  startPorts: number;
  startDefenses: number;
  startBarracks: number;
  doctrine: 'none' | 'blitzkrieg' | 'fortress' | 'naval_hegemony';
  aiDoctrine: 'expansionist' | 'diplomatic';
  annexedIso2: string[];
}

export const WW2_FACTION_LABELS: Record<Ww2Faction, string> = {
  allies: 'Aliados',
  axis: 'Eje',
  comintern: 'URSS',
  neutral_key: 'Neutral clave',
};

/**
 * Playable powers that decisively shaped World War II (1939–1945),
 * with their historical borders and colonial possessions on September 1, 1939.
 */
export const WW2_PLAYABLE_COUNTRIES: Ww2CountryConfig[] = [
  // === POTENCIAS DEL EJE ===
  {
    iso2: 'DE',
    historicalName: 'Alemania (1939)',
    faction: 'axis',
    roleSummary: 'Potencia central del Eje · Blitzkrieg en Europa (Austria y Checoslovaquia anexadas)',
    startArmy: 1480,
    startMoney: 950,
    startGoldMines: 5,
    startCities: 6,
    startPorts: 2,
    startDefenses: 2,
    startBarracks: 2,
    doctrine: 'blitzkrieg',
    aiDoctrine: 'expansionist',
    annexedIso2: ['AT', 'CZ', 'SK'],
  },
  {
    iso2: 'IT',
    historicalName: 'Reino de Italia',
    faction: 'axis',
    roleSummary: 'Aliado del Eje · Controla Libia, Albania y África Oriental Italiana',
    startArmy: 860,
    startMoney: 680,
    startGoldMines: 4,
    startCities: 5,
    startPorts: 2,
    startDefenses: 1,
    startBarracks: 1,
    doctrine: 'naval_hegemony',
    aiDoctrine: 'expansionist',
    annexedIso2: ['LY', 'ET', 'ER', 'SO', 'AL'],
  },
  {
    iso2: 'JP',
    historicalName: 'Imperio del Japón',
    faction: 'axis',
    roleSummary: 'Imperio del Pacífico · En guerra con China y dueño de Corea y Micronesia',
    startArmy: 1180,
    startMoney: 820,
    startGoldMines: 4,
    startCities: 5,
    startPorts: 3,
    startDefenses: 1,
    startBarracks: 1,
    doctrine: 'naval_hegemony',
    aiDoctrine: 'expansionist',
    annexedIso2: ['KP', 'KR', 'FM', 'MH', 'PW'],
  },
  {
    iso2: 'HU',
    historicalName: 'Reino de Hungría',
    faction: 'axis',
    roleSummary: 'Socio del Eje en Europa Central y el Frente Oriental',
    startArmy: 340,
    startMoney: 380,
    startGoldMines: 2,
    startCities: 3,
    startPorts: 0,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'blitzkrieg',
    aiDoctrine: 'expansionist',
    annexedIso2: [],
  },
  {
    iso2: 'RO',
    historicalName: 'Reino de Rumania',
    faction: 'axis',
    roleSummary: 'Campos petroleros de Ploiești y fronteras de Gran Rumania (1939)',
    startArmy: 420,
    startMoney: 460,
    startGoldMines: 4,
    startCities: 3,
    startPorts: 1,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'fortress',
    aiDoctrine: 'expansionist',
    annexedIso2: ['MD'],
  },
  {
    iso2: 'BG',
    historicalName: 'Reino de Bulgaria',
    faction: 'axis',
    roleSummary: 'Posición clave en los Balcanes y el Mar Negro',
    startArmy: 290,
    startMoney: 330,
    startGoldMines: 2,
    startCities: 2,
    startPorts: 1,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'fortress',
    aiDoctrine: 'expansionist',
    annexedIso2: [],
  },
  {
    iso2: 'FI',
    historicalName: 'Finlandia',
    faction: 'axis',
    roleSummary: 'Línea Mannerheim · Guerra de Invierno frente a la URSS',
    startArmy: 360,
    startMoney: 360,
    startGoldMines: 2,
    startCities: 2,
    startPorts: 1,
    startDefenses: 3,
    startBarracks: 0,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: [],
  },

  // === POTENCIAS ALIADAS ===
  {
    iso2: 'GB',
    historicalName: 'Imperio Británico',
    faction: 'allies',
    roleSummary: 'Superpotencia naval · Raj Británico, Egipto, África y Medio Oriente',
    startArmy: 1240,
    startMoney: 1150,
    startGoldMines: 6,
    startCities: 7,
    startPorts: 4,
    startDefenses: 2,
    startBarracks: 1,
    doctrine: 'naval_hegemony',
    aiDoctrine: 'diplomatic',
    annexedIso2: [
      'IN', 'PK', 'BD', 'MM', 'LK', 'MY', 'SG', 'BN', 'MV',
      'CY', 'MT', 'EG', 'SD', 'SS', 'KE', 'TZ', 'UG',
      'NG', 'GH', 'SL', 'GM', 'ZM', 'ZW', 'BW', 'MW', 'SZ', 'LS', 'MU', 'SC',
      'IQ', 'JO', 'IL', 'PS', 'KW', 'BH', 'QA', 'AE', 'OM', 'YE',
      'GY', 'BZ', 'JM', 'BS', 'BB', 'TT', 'AG', 'DM', 'GD', 'KN', 'LC', 'VC',
      'FJ', 'SB', 'KI', 'TV', 'VU', 'TO',
    ],
  },
  {
    iso2: 'FR',
    historicalName: 'República Francesa',
    faction: 'allies',
    roleSummary: 'Línea Maginot · Imperio en África del Norte, África Occidental e Indochina',
    startArmy: 1080,
    startMoney: 880,
    startGoldMines: 5,
    startCities: 6,
    startPorts: 3,
    startDefenses: 3,
    startBarracks: 1,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: [
      'DZ', 'MA', 'TN', 'MR', 'ML', 'NE', 'TD', 'SN', 'GN', 'CI',
      'BF', 'BJ', 'TG', 'CM', 'GA', 'CG', 'CF', 'MG', 'KM', 'DJ',
      'SY', 'LB', 'VN', 'LA', 'KH',
    ],
  },
  {
    iso2: 'US',
    historicalName: 'Estados Unidos',
    faction: 'allies',
    roleSummary: 'Arsenal de la Democracia · Gigante industrial y Mancomunidad Filipina',
    startArmy: 980,
    startMoney: 1450,
    startGoldMines: 7,
    startCities: 8,
    startPorts: 4,
    startDefenses: 1,
    startBarracks: 2,
    doctrine: 'naval_hegemony',
    aiDoctrine: 'diplomatic',
    annexedIso2: ['PH'],
  },
  {
    iso2: 'PL',
    historicalName: 'Segunda República Polaca',
    faction: 'allies',
    roleSummary: 'Primer frente de la guerra (1 de septiembre de 1939) · Aliado de GB y Francia',
    startArmy: 640,
    startMoney: 440,
    startGoldMines: 3,
    startCities: 4,
    startPorts: 1,
    startDefenses: 2,
    startBarracks: 1,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: [],
  },
  {
    iso2: 'CN',
    historicalName: 'República de China',
    faction: 'allies',
    roleSummary: 'Frente Asiático · En guerra abierta contra el Imperio del Japón desde 1937',
    startArmy: 940,
    startMoney: 620,
    startGoldMines: 4,
    startCities: 5,
    startPorts: 1,
    startDefenses: 2,
    startBarracks: 1,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: [],
  },
  {
    iso2: 'CA',
    historicalName: 'Canadá',
    faction: 'allies',
    roleSummary: 'Dominio Aliado · Convoyes del Atlántico Norte y Día D',
    startArmy: 480,
    startMoney: 680,
    startGoldMines: 4,
    startCities: 4,
    startPorts: 2,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'naval_hegemony',
    aiDoctrine: 'diplomatic',
    annexedIso2: [],
  },
  {
    iso2: 'AU',
    historicalName: 'Australia',
    faction: 'allies',
    roleSummary: 'Bastión Aliado del Pacífico Sur · Controla Papúa Nueva Guinea',
    startArmy: 440,
    startMoney: 600,
    startGoldMines: 4,
    startCities: 3,
    startPorts: 2,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'naval_hegemony',
    aiDoctrine: 'diplomatic',
    annexedIso2: ['PG', 'NR'],
  },
  {
    iso2: 'NZ',
    historicalName: 'Nueva Zelanda',
    faction: 'allies',
    roleSummary: 'Fuerzas ANZAC en el Mediterráneo y el Pacífico',
    startArmy: 250,
    startMoney: 390,
    startGoldMines: 2,
    startCities: 2,
    startPorts: 2,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'naval_hegemony',
    aiDoctrine: 'diplomatic',
    annexedIso2: ['WS'],
  },
  {
    iso2: 'ZA',
    historicalName: 'Unión Sudafricana',
    faction: 'allies',
    roleSummary: 'Campaña de África Oriental y Norte · Controla Namibia',
    startArmy: 380,
    startMoney: 520,
    startGoldMines: 4,
    startCities: 3,
    startPorts: 2,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'none',
    aiDoctrine: 'diplomatic',
    annexedIso2: ['NA'],
  },
  {
    iso2: 'BE',
    historicalName: 'Bélgica',
    faction: 'allies',
    roleSummary: 'Frente Occidental y recursos estratégicos del Congo Belga',
    startArmy: 360,
    startMoney: 540,
    startGoldMines: 4,
    startCities: 3,
    startPorts: 1,
    startDefenses: 2,
    startBarracks: 0,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: ['CD', 'RW', 'BI'],
  },
  {
    iso2: 'NL',
    historicalName: 'Países Bajos',
    faction: 'allies',
    roleSummary: 'Controla las Indias Orientales Neerlandesas (Indonesia) y Surinam',
    startArmy: 390,
    startMoney: 640,
    startGoldMines: 4,
    startCities: 4,
    startPorts: 2,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'naval_hegemony',
    aiDoctrine: 'diplomatic',
    annexedIso2: ['ID', 'SR'],
  },
  {
    iso2: 'NO',
    historicalName: 'Noruega',
    faction: 'allies',
    roleSummary: 'Ruta del hierro de Narvik y marina mercante estratégica',
    startArmy: 270,
    startMoney: 420,
    startGoldMines: 3,
    startCities: 2,
    startPorts: 2,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'naval_hegemony',
    aiDoctrine: 'diplomatic',
    annexedIso2: [],
  },
  {
    iso2: 'GR',
    historicalName: 'Reino de Grecia',
    faction: 'allies',
    roleSummary: 'Resistencia en los Balcanes y el Mediterráneo Oriental',
    startArmy: 330,
    startMoney: 360,
    startGoldMines: 2,
    startCities: 3,
    startPorts: 2,
    startDefenses: 2,
    startBarracks: 0,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: [],
  },
  {
    iso2: 'RS',
    historicalName: 'Reino de Yugoslavia',
    faction: 'allies',
    roleSummary: 'Yugoslavia unida (1939) · Eje clave de los Balcanes y partisanos',
    startArmy: 450,
    startMoney: 420,
    startGoldMines: 3,
    startCities: 3,
    startPorts: 1,
    startDefenses: 2,
    startBarracks: 0,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: ['HR', 'BA', 'SI', 'ME', 'MK'],
  },
  {
    iso2: 'BR',
    historicalName: 'Brasil',
    faction: 'allies',
    roleSummary: 'Fuerza Expedicionaria Brasileña y control del Atlántico Sur',
    startArmy: 460,
    startMoney: 560,
    startGoldMines: 3,
    startCities: 4,
    startPorts: 2,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'none',
    aiDoctrine: 'diplomatic',
    annexedIso2: [],
  },

  // === UNIÓN SOVIÉTICA (COMINTERN) ===
  {
    iso2: 'RU',
    historicalName: 'Unión Soviética (URSS)',
    faction: 'comintern',
    roleSummary: 'Coloso euroasiático · Pacto de no agresión con Alemania (18 meses) y Frente Oriental',
    startArmy: 1460,
    startMoney: 980,
    startGoldMines: 6,
    startCities: 7,
    startPorts: 2,
    startDefenses: 2,
    startBarracks: 2,
    doctrine: 'fortress',
    aiDoctrine: 'expansionist',
    annexedIso2: ['UA', 'BY', 'KZ', 'UZ', 'TM', 'KG', 'TJ', 'GE', 'AM', 'AZ'],
  },

  // === NEUTRALES ESTRATÉGICOS QUE INFLUYERON EN LA GUERRA ===
  {
    iso2: 'ES',
    historicalName: 'España (1939)',
    faction: 'neutral_key',
    roleSummary: 'No beligerante clave en Gibraltar y el Mediterráneo Occidental',
    startArmy: 440,
    startMoney: 400,
    startGoldMines: 2,
    startCities: 3,
    startPorts: 2,
    startDefenses: 1,
    startBarracks: 0,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: ['GQ'],
  },
  {
    iso2: 'TR',
    historicalName: 'Turquía',
    faction: 'neutral_key',
    roleSummary: 'Guardián de los Estrechos del Bósforo y el Cáucaso',
    startArmy: 460,
    startMoney: 440,
    startGoldMines: 3,
    startCities: 3,
    startPorts: 2,
    startDefenses: 2,
    startBarracks: 0,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: [],
  },
  {
    iso2: 'SE',
    historicalName: 'Suecia',
    faction: 'neutral_key',
    roleSummary: 'Neutral estratégico · Principal proveedor de mineral de hierro de Europa',
    startArmy: 340,
    startMoney: 520,
    startGoldMines: 4,
    startCities: 3,
    startPorts: 1,
    startDefenses: 2,
    startBarracks: 0,
    doctrine: 'fortress',
    aiDoctrine: 'diplomatic',
    annexedIso2: [],
  },
];

/**
 * Minor neutral powers that still held historical overseas possessions in 1939
 * (non-playable background nations so the 1939 world map stays historically accurate).
 */
export const WW2_MINOR_EMPIRES_1939: Array<{ ownerIso2: string; annexedIso2: string[] }> = [
  { ownerIso2: 'PT', annexedIso2: ['AO', 'MZ', 'GW', 'CV', 'ST', 'TL'] },
  { ownerIso2: 'DK', annexedIso2: ['IS'] },
];

export const WW2_INITIAL_WARS_1939: Array<[string, string]> = [
  ['DE', 'PL'],
  ['DE', 'GB'],
  ['DE', 'FR'],
  ['DE', 'CA'],
  ['DE', 'AU'],
  ['DE', 'NZ'],
  ['DE', 'ZA'],
  ['JP', 'CN'],
];

export const WW2_INITIAL_ALLIANCES_1939: Array<[string, string]> = [
  ['DE', 'IT'],
  ['GB', 'FR'],
  ['GB', 'PL'],
  ['FR', 'PL'],
  ['GB', 'CA'],
  ['GB', 'AU'],
  ['GB', 'NZ'],
  ['GB', 'ZA'],
  ['US', 'CA'],
];

/** Non-aggression truces in effect on Sept 1, 1939: [isoA, isoB, months] */
export const WW2_INITIAL_TRUCES_1939: Array<[string, string, number]> = [
  ['DE', 'RU', 18], // Pacto Mólotov-Ribbentrop
  ['JP', 'RU', 12], // Tensión fronteriza controlada tras Jaljin Gol
];

/** Targeted bilateral relations (1..100 scale) reflecting Sept 1939 geopolitics */
export const WW2_KEY_RELATIONS_1939: Array<[string, string, number]> = [
  ['DE', 'IT', 92],
  ['DE', 'JP', 84],
  ['IT', 'JP', 78],
  ['DE', 'HU', 76],
  ['DE', 'RO', 72],
  ['DE', 'BG', 74],
  ['DE', 'FI', 70],
  ['DE', 'ES', 72],
  ['DE', 'RU', 44],
  ['DE', 'BE', 18],
  ['DE', 'NL', 18],
  ['DE', 'NO', 22],
  ['DE', 'US', 18],
  ['DE', 'RS', 24],
  ['DE', 'GR', 24],
  ['IT', 'GB', 22],
  ['IT', 'FR', 20],
  ['IT', 'GR', 18],
  ['IT', 'RS', 20],
  ['JP', 'US', 16],
  ['JP', 'GB', 18],
  ['JP', 'NL', 18],
  ['JP', 'AU', 20],
  ['RU', 'FI', 18],
  ['RU', 'PL', 22],
  ['RU', 'RO', 26],
  ['RU', 'GB', 38],
  ['RU', 'FR', 38],
  ['RU', 'US', 42],
  ['US', 'GB', 86],
  ['US', 'FR', 82],
  ['US', 'CN', 78],
  ['US', 'AU', 80],
  ['US', 'BR', 78],
  ['GB', 'BE', 76],
  ['GB', 'NL', 76],
  ['GB', 'NO', 76],
  ['GB', 'GR', 78],
  ['FR', 'BE', 78],
  ['FR', 'NL', 72],
];

const ISO2_TO_ID = new Map<string, number>(COUNTRIES_195.map((c) => [c.iso2, c.id]));

export const WW2_CONFIG_BY_ISO2 = new Map<string, Ww2CountryConfig>(
  WW2_PLAYABLE_COUNTRIES.map((c) => [c.iso2, c])
);

export const WW2_CONFIG_BY_ID = new Map<number, Ww2CountryConfig>();
for (const cfg of WW2_PLAYABLE_COUNTRIES) {
  const id = ISO2_TO_ID.get(cfg.iso2);
  if (id !== undefined) {
    WW2_CONFIG_BY_ID.set(id, cfg);
  }
}

export const WW2_PLAYABLE_ID_SET = new Set<number>(WW2_CONFIG_BY_ID.keys());

export function getWw2CountryConfigByIso2(iso2: string): Ww2CountryConfig | undefined {
  return WW2_CONFIG_BY_ISO2.get(iso2);
}

export function getWw2CountryConfigById(countryId: number): Ww2CountryConfig | undefined {
  return WW2_CONFIG_BY_ID.get(countryId);
}

export function isWw2PlayableCountryId(countryId: number): boolean {
  return WW2_PLAYABLE_ID_SET.has(countryId);
}

export function isWw2PlayableIso2(iso2: string): boolean {
  return WW2_CONFIG_BY_ISO2.has(iso2);
}

/**
 * Builds the territorial remap lookup (absorbedCountryId -> 1939 sovereignCountryId)
 * for all colonial possessions and 1939 historical borders.
 */
export function buildWw2TerritoryRemap(): Int16Array {
  const remap = new Int16Array(COUNTRIES_195.length);
  for (let i = 0; i < COUNTRIES_195.length; i++) {
    remap[i] = i;
  }

  for (const cfg of WW2_PLAYABLE_COUNTRIES) {
    const ownerId = ISO2_TO_ID.get(cfg.iso2);
    if (ownerId === undefined) continue;
    for (const subIso of cfg.annexedIso2) {
      const subId = ISO2_TO_ID.get(subIso);
      if (subId !== undefined && subId !== ownerId) {
        remap[subId] = ownerId;
      }
    }
  }

  for (const minor of WW2_MINOR_EMPIRES_1939) {
    const ownerId = ISO2_TO_ID.get(minor.ownerIso2);
    if (ownerId === undefined) continue;
    for (const subIso of minor.annexedIso2) {
      const subId = ISO2_TO_ID.get(subIso);
      if (subId !== undefined && subId !== ownerId) {
        remap[subId] = ownerId;
      }
    }
  }

  return remap;
}

/**
 * Produces a 1939 ownerGrid and updated pixel counts from the base rasterized world map.
 */
export function buildWw2OwnerGridAndCounts(baseMapData: WorldMapData): {
  ownerGrid: Int16Array;
  pixelCounts: Int32Array;
  remap: Int16Array;
} {
  const remap = buildWw2TerritoryRemap();
  const src = baseMapData.ownerGrid;
  const ownerGrid = new Int16Array(src.length);
  const pixelCounts = new Int32Array(COUNTRIES_195.length);

  for (let i = 0; i < src.length; i++) {
    const orig = src[i];
    if (orig < 0) {
      ownerGrid[i] = -1;
    } else {
      const mapped = remap[orig];
      ownerGrid[i] = mapped;
      pixelCounts[mapped]++;
    }
  }

  return { ownerGrid, pixelCounts, remap };
}
