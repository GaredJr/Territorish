export type MatchMode = 'ffa' | 'teams' | 'duel' | 'zombie' | 'custom';

export interface MapSizePreset {
  id: 'duel' | 'standard' | 'large';
  width: number;
  height: number;
  maxPlayers: number;
}

export interface EconomyConfig {
  interestTickMs: number;
  incomeTickMs: number;
  interestStartRate: number;
  interestEndRate: number;
  interestDecayDurationMs: number;
  optimalBalancePerCell: number;
  hardCapPerCell: number;
  attackTaxRate: number;
  boatSpawnTaxRate: number;
  boatRetargetTaxRate: number;
  defenderMultiplier: number;
  emptyCellCost: number;
  startingBalance: number;
  startingTerritorySize: number;
  spawnPhaseMs: number;
  peaceVoteEnabled: boolean;
  insignificanceThreshold: number;
}

export interface NetworkConfig {
  simStepMs: number;
  economyTickMs: number;
  broadcastRateHz: number;
  dirtyChunkSize: number;
  reconnectGraceMs: number;
  botDecisionMs: number;
}

export interface ModerationConfig {
  lobbyChatEnabled: boolean;
  teamChatEnabled: boolean;
  publicMatchTextChatEnabled: boolean;
  maxChatLength: number;
  chatMessagesPerWindow: number;
  chatWindowMs: number;
}

export interface ModePreset {
  id: MatchMode;
  label: string;
  description: string;
  teamCount: number;
  maxPlayers: number;
  botFill: boolean;
  defaultMapSize: MapSizePreset['id'];
  publicQueue: boolean;
}

export interface QueueRegion {
  id: string;
  label: string;
}

export const MAP_PRESETS: Record<MapSizePreset['id'], MapSizePreset> = {
  duel: {
    id: 'duel',
    width: 128,
    height: 72,
    maxPlayers: 20,
  },
  standard: {
    id: 'standard',
    width: 192,
    height: 108,
    maxPlayers: 60,
  },
  large: {
    id: 'large',
    width: 224,
    height: 126,
    maxPlayers: 120,
  },
};

export const ECONOMY_CONFIG: EconomyConfig = {
  interestTickMs: 560,
  incomeTickMs: 5600,
  interestStartRate: 0.07,
  interestEndRate: 0.01,
  interestDecayDurationMs: 107_000,
  optimalBalancePerCell: 100,
  hardCapPerCell: 150,
  attackTaxRate: 0.0117,
  boatSpawnTaxRate: 0.03125,
  boatRetargetTaxRate: 0.0078,
  defenderMultiplier: 2,
  emptyCellCost: 1,
  startingBalance: 512,
  startingTerritorySize: 9,
  spawnPhaseMs: 15_000,
  peaceVoteEnabled: true,
  insignificanceThreshold: 0.001,
};

export const NETWORK_CONFIG: NetworkConfig = {
  simStepMs: 200,
  economyTickMs: ECONOMY_CONFIG.interestTickMs,
  broadcastRateHz: 5,
  dirtyChunkSize: 16,
  reconnectGraceMs: 90_000,
  botDecisionMs: 1_000,
};

export const MODERATION_CONFIG: ModerationConfig = {
  lobbyChatEnabled: true,
  teamChatEnabled: true,
  publicMatchTextChatEnabled: false,
  maxChatLength: 220,
  chatMessagesPerWindow: 6,
  chatWindowMs: 10_000,
};

export const REGIONS: QueueRegion[] = [
  { id: 'na-east', label: 'North America East' },
  { id: 'na-west', label: 'North America West' },
  { id: 'eu-central', label: 'Europe Central' },
  { id: 'asia-south', label: 'Asia South' },
];

export const MODE_PRESETS: Record<MatchMode, ModePreset> = {
  ffa: {
    id: 'ffa',
    label: 'Free For All',
    description: 'Public 60-player FFA with bot backfill after queue timeout.',
    teamCount: 1,
    maxPlayers: 60,
    botFill: true,
    defaultMapSize: 'standard',
    publicQueue: true,
  },
  teams: {
    id: 'teams',
    label: 'Teams',
    description: 'Four teams of 15 with team donations and private chat.',
    teamCount: 4,
    maxPlayers: 60,
    botFill: true,
    defaultMapSize: 'standard',
    publicQueue: true,
  },
  duel: {
    id: 'duel',
    label: 'Duel',
    description: 'Compact map, two humans, and filler bots.',
    teamCount: 1,
    maxPlayers: 20,
    botFill: true,
    defaultMapSize: 'duel',
    publicQueue: true,
  },
  zombie: {
    id: 'zombie',
    label: 'Zombie',
    description: 'Cooperative survival mode against coordinated zombie bots.',
    teamCount: 1,
    maxPlayers: 20,
    botFill: true,
    defaultMapSize: 'standard',
    publicQueue: true,
  },
  custom: {
    id: 'custom',
    label: 'Custom',
    description: 'Private or listed lobby with host-configurable rules.',
    teamCount: 1,
    maxPlayers: 120,
    botFill: false,
    defaultMapSize: 'large',
    publicQueue: false,
  },
};

export interface MatchConfig {
  mode: MatchMode;
  mapPreset: MapSizePreset['id'];
  maxPlayers: number;
  teamCount: number;
  botCount: number;
  spectatorEnabled: boolean;
  peaceVoteEnabled: boolean;
  fullSendEnabled: boolean;
  countdownMs: number;
  privateLobby: boolean;
  passwordProtected: boolean;
}

export function createMatchConfig(
  mode: MatchMode,
  overrides: Partial<MatchConfig> = {},
): MatchConfig {
  const preset = MODE_PRESETS[mode];

  return {
    mode,
    mapPreset: preset.defaultMapSize,
    maxPlayers: preset.maxPlayers,
    teamCount: preset.teamCount,
    botCount: preset.botFill ? Math.max(0, Math.floor(preset.maxPlayers * 0.25)) : 0,
    spectatorEnabled: true,
    peaceVoteEnabled: mode === 'custom' ? ECONOMY_CONFIG.peaceVoteEnabled : false,
    fullSendEnabled: true,
    countdownMs: 10_000,
    privateLobby: false,
    passwordProtected: false,
    ...overrides,
  };
}

export const BUILD_INFO = {
  protocolVersion: 1,
  replayKeyframeIntervalTicks: 25,
  replayRetentionMatches: 100,
};
