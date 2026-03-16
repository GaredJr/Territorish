import {
  BUILD_INFO,
  ECONOMY_CONFIG,
  NETWORK_CONFIG,
  createMatchConfig,
  type MatchConfig,
  type MatchMode,
} from '@territorish/config';
import {
  cloneMap,
  findSpawnCandidates,
  generateMap,
  getCell,
  indexToPoint,
  manhattanDistance,
  neighbors4,
  pointToIndex,
  type GridPoint,
  type MapDefinition,
  type TerrainType,
} from '@territorish/maps';

export type GamePhase = 'spawn' | 'active' | 'finished';
export type BotArchetype =
  | 'expander'
  | 'opportunist'
  | 'turtler'
  | 'teammate'
  | 'zombie'
  | 'finisher';

export interface PlayerSeed {
  id: string;
  displayName: string;
  teamId?: number;
  isBot?: boolean;
  botArchetype?: BotArchetype;
}

export interface RuntimePlayer extends PlayerSeed {
  teamId: number;
  isBot: boolean;
  balance: number;
  territory: number;
  alive: boolean;
  hasSpawned: boolean;
  capitalIndex: number | null;
  votesPeace: boolean;
  eliminatedAtTick: number | null;
}

export interface BoatState {
  id: string;
  ownerId: string;
  from: GridPoint;
  to: GridPoint;
  strength: number;
  etaMs: number;
}

export interface FeedMessage {
  tick: number;
  severity: 'info' | 'warn' | 'system';
  message: string;
}

export interface ReplayCommand {
  playerId: string;
  type: string;
  payload: unknown;
}

export interface ReplayFrame {
  tick: number;
  commands: ReplayCommand[];
}

export interface ServerDelta {
  tick: number;
  changedCellIndexes: number[];
  playerBalances: Record<string, number>;
  leaderboard: Array<{
    playerId: string;
    territory: number;
    balance: number;
  }>;
  phase: GamePhase;
}

export interface MatchResult {
  winnerIds: string[];
  winningTeamId: number | null;
  durationMs: number;
  ladderChanges: Record<string, number>;
}

export interface MatchState {
  id: string;
  config: MatchConfig;
  map: MapDefinition;
  players: Record<string, RuntimePlayer>;
  boats: Record<string, BoatState>;
  phase: GamePhase;
  tick: number;
  elapsedMs: number;
  lastEconomyTickMs: number;
  lastIncomeTickMs: number;
  lastBotDecisionMs: number;
  dirtyCells: Set<number>;
  replay: ReplayFrame[];
  feed: FeedMessage[];
  result: MatchResult | null;
}

export type PlayerCommand =
  | {
      type: 'match.spawn_select';
      playerId: string;
      point: GridPoint;
    }
  | {
      type: 'match.attack';
      playerId: string;
      from: GridPoint;
      to: GridPoint;
      percentage: number;
    }
  | {
      type: 'match.boat_launch';
      playerId: string;
      from: GridPoint;
      to: GridPoint;
      percentage: number;
    }
  | {
      type: 'match.boat_retarget';
      playerId: string;
      boatId: string;
      to: GridPoint;
    }
  | {
      type: 'match.donate';
      playerId: string;
      targetPlayerId: string;
      percentage: number;
    }
  | {
      type: 'match.vote_peace';
      playerId: string;
      agree: boolean;
    }
  | {
      type: 'match.surrender';
      playerId: string;
    };

export interface MatchEngineOptions {
  id?: string;
  config?: Partial<MatchConfig>;
  map?: MapDefinition;
  mode?: MatchMode;
  players: PlayerSeed[];
  seed?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function createFeedMessage(
  state: MatchState,
  severity: FeedMessage['severity'],
  message: string,
): void {
  state.feed.push({
    tick: state.tick,
    severity,
    message,
  });
}

export function calculateInterestRate(elapsedMs: number): number {
  const progress = clamp(elapsedMs / ECONOMY_CONFIG.interestDecayDurationMs, 0, 1);
  return (
    ECONOMY_CONFIG.interestStartRate -
    (ECONOMY_CONFIG.interestStartRate - ECONOMY_CONFIG.interestEndRate) * progress
  );
}

function makePlayer(seed: PlayerSeed): RuntimePlayer {
  return {
    ...seed,
    teamId: seed.teamId ?? 0,
    isBot: seed.isBot ?? false,
    balance: ECONOMY_CONFIG.startingBalance,
    territory: 0,
    alive: true,
    hasSpawned: false,
    capitalIndex: null,
    votesPeace: false,
    eliminatedAtTick: null,
  };
}

function collectPlayerTerritory(state: MatchState, playerId: string): number[] {
  const indexes: number[] = [];
  for (let index = 0; index < state.map.cells.length; index += 1) {
    if (state.map.cells[index].ownerId === playerId) {
      indexes.push(index);
    }
  }
  return indexes;
}

function recountTerritory(state: MatchState): void {
  const territoryByPlayer = Object.fromEntries(
    Object.keys(state.players).map((playerId) => [playerId, 0]),
  ) as Record<string, number>;

  for (const cell of state.map.cells) {
    if (cell.ownerId && territoryByPlayer[cell.ownerId] !== undefined) {
      territoryByPlayer[cell.ownerId] += 1;
    }
  }

  for (const player of Object.values(state.players)) {
    player.territory = territoryByPlayer[player.id] ?? 0;
    if (player.territory === 0 && player.hasSpawned && player.alive) {
      player.alive = false;
      player.eliminatedAtTick ??= state.tick;
    }
  }
}

function setOwner(state: MatchState, index: number, ownerId: string | null): void {
  const cell = state.map.cells[index];
  if (cell.ownerId === ownerId) {
    return;
  }

  cell.ownerId = ownerId;
  if (ownerId === null) {
    cell.isCapital = false;
  }
  state.dirtyCells.add(index);
}

function isLandTerrain(terrain: TerrainType): boolean {
  return terrain === 'land';
}

function isCoastalPoint(map: MapDefinition, point: GridPoint): boolean {
  const cell = getCell(map, point);
  if (!isLandTerrain(cell.terrain)) {
    return false;
  }

  return neighbors4(point, map).some((neighbor) => getCell(map, neighbor).terrain === 'water');
}

function allocateStartingTerritory(
  state: MatchState,
  playerId: string,
  capital: GridPoint,
): boolean {
  const capitalCell = getCell(state.map, capital);
  if (capitalCell.ownerId || capitalCell.terrain !== 'land' || capitalCell.isSpawnLocked) {
    return false;
  }

  const queue = [capital];
  const claimed = new Set<number>();

  while (queue.length > 0 && claimed.size < ECONOMY_CONFIG.startingTerritorySize) {
    const current = queue.shift()!;
    const currentIndex = pointToIndex(current, state.map.width);
    if (claimed.has(currentIndex)) {
      continue;
    }

    const cell = state.map.cells[currentIndex];
    if (cell.terrain !== 'land' || cell.ownerId || cell.isSpawnLocked) {
      continue;
    }

    claimed.add(currentIndex);
    for (const neighbor of neighbors4(current, state.map)) {
      queue.push(neighbor);
    }
  }

  if (claimed.size < ECONOMY_CONFIG.startingTerritorySize) {
    return false;
  }

  for (const index of claimed) {
    const cell = state.map.cells[index];
    cell.ownerId = playerId;
    cell.isSpawnLocked = true;
    state.dirtyCells.add(index);
  }

  const capitalIndex = pointToIndex(capital, state.map.width);
  state.map.cells[capitalIndex].isCapital = true;
  state.dirtyCells.add(capitalIndex);

  const player = state.players[playerId];
  player.hasSpawned = true;
  player.capitalIndex = capitalIndex;
  player.balance = ECONOMY_CONFIG.startingBalance;
  createFeedMessage(state, 'system', `${player.displayName} has spawned.`);
  recountTerritory(state);

  return true;
}

function autoSpawnPlayer(state: MatchState, playerId: string): void {
  const candidates = findSpawnCandidates(state.map, 12);
  for (const candidate of candidates) {
    if (allocateStartingTerritory(state, playerId, candidate)) {
      return;
    }
  }
}

function unlockSpawnCells(state: MatchState): void {
  for (let index = 0; index < state.map.cells.length; index += 1) {
    if (!state.map.cells[index].isSpawnLocked) {
      continue;
    }

    state.map.cells[index].isSpawnLocked = false;
    state.dirtyCells.add(index);
  }
}

function applyEconomy(state: MatchState): void {
  const rate = calculateInterestRate(state.elapsedMs);

  for (const player of Object.values(state.players)) {
    if (!player.alive || !player.hasSpawned) {
      continue;
    }

    const optimalBalance = player.territory * ECONOMY_CONFIG.optimalBalancePerCell;
    const hardCap = player.territory * ECONOMY_CONFIG.hardCapPerCell;
    const interestBase = Math.min(player.balance, optimalBalance);
    player.balance = clamp(player.balance + interestBase * rate, 0, hardCap);
  }
}

function applyIncome(state: MatchState): void {
  for (const player of Object.values(state.players)) {
    if (!player.alive || !player.hasSpawned) {
      continue;
    }

    const hardCap = player.territory * ECONOMY_CONFIG.hardCapPerCell;
    player.balance = clamp(player.balance + player.territory, 0, hardCap);
  }
}

function neutralizePlayer(state: MatchState, playerId: string): void {
  for (let index = 0; index < state.map.cells.length; index += 1) {
    if (state.map.cells[index].ownerId !== playerId) {
      continue;
    }

    setOwner(state, index, null);
  }
}

function finalizeIfFinished(state: MatchState): void {
  if (state.phase === 'finished') {
    return;
  }

  recountTerritory(state);
  const thresholdCells = Math.max(1, Math.floor(state.map.cells.length * ECONOMY_CONFIG.insignificanceThreshold));
  const contenders = Object.values(state.players).filter(
    (player) => player.alive && player.territory >= thresholdCells,
  );

  if (!contenders.length) {
    return;
  }

  const teams = new Set(contenders.map((player) => player.teamId));
  const uniquePlayers = new Set(contenders.map((player) => player.id));

  if (state.config.teamCount > 1 && teams.size === 1) {
    const winningTeamId = contenders[0].teamId;
    state.phase = 'finished';
    state.result = {
      winnerIds: contenders.map((player) => player.id),
      winningTeamId,
      durationMs: state.elapsedMs,
      ladderChanges: Object.fromEntries(contenders.map((player) => [player.id, 10])),
    };
    createFeedMessage(state, 'system', `Team ${winningTeamId} wins.`);
    return;
  }

  if (state.config.teamCount === 1 && uniquePlayers.size === 1) {
    const winner = contenders[0];
    state.phase = 'finished';
    state.result = {
      winnerIds: [winner.id],
      winningTeamId: null,
      durationMs: state.elapsedMs,
      ladderChanges: { [winner.id]: 10 },
    };
    createFeedMessage(state, 'system', `${winner.displayName} wins.`);
  }
}

function recordReplay(state: MatchState, commands: PlayerCommand[]): void {
  if (!commands.length) {
    return;
  }

  const latestFrame = state.replay[state.replay.length - 1];
  const frame =
    latestFrame && latestFrame.tick === state.tick
      ? latestFrame
      : { tick: state.tick, commands: [] as ReplayCommand[] };

  if (!latestFrame || latestFrame.tick !== state.tick) {
    state.replay.push(frame);
  }

  for (const command of commands) {
    const { playerId, type, ...payload } = command;
    frame.commands.push({
      playerId,
      type,
      payload,
    });
  }
}

function territoryTargets(state: MatchState, playerId: string): Array<{ from: GridPoint; to: GridPoint }> {
  const targets: Array<{ from: GridPoint; to: GridPoint }> = [];

  for (const index of collectPlayerTerritory(state, playerId)) {
    const point = indexToPoint(index, state.map.width);
    for (const neighbor of neighbors4(point, state.map)) {
      const cell = getCell(state.map, neighbor);
      if (cell.ownerId === playerId || cell.terrain !== 'land') {
        continue;
      }

      targets.push({ from: point, to: neighbor });
    }
  }

  return targets;
}

function resolveContiguousAttack(
  state: MatchState,
  playerId: string,
  target: GridPoint,
  initialStrength: number,
): number {
  const targetIndex = pointToIndex(target, state.map.width);
  const targetCell = state.map.cells[targetIndex];
  if (targetCell.terrain !== 'land') {
    return 0;
  }

  const originalOwnerId = targetCell.ownerId;
  const queue = [targetIndex];
  const visited = new Set<number>();
  let remainingStrength = initialStrength;
  let captured = 0;

  while (queue.length > 0 && remainingStrength > 0) {
    const currentIndex = queue.shift()!;
    if (visited.has(currentIndex)) {
      continue;
    }

    visited.add(currentIndex);
    const cell = state.map.cells[currentIndex];
    if (cell.terrain !== 'land' || cell.ownerId === playerId) {
      continue;
    }

    if (cell.ownerId !== originalOwnerId) {
      continue;
    }

    const conquestCost =
      originalOwnerId === null
        ? ECONOMY_CONFIG.emptyCellCost
        : ECONOMY_CONFIG.defenderMultiplier;

    if (remainingStrength < conquestCost) {
      continue;
    }

    remainingStrength -= conquestCost;
    setOwner(state, currentIndex, playerId);
    captured += 1;

    for (const neighbor of neighbors4(indexToPoint(currentIndex, state.map.width), state.map)) {
      queue.push(pointToIndex(neighbor, state.map.width));
    }
  }

  recountTerritory(state);
  return captured;
}

function handleAttack(state: MatchState, command: Extract<PlayerCommand, { type: 'match.attack' }>): boolean {
  if (state.phase !== 'active') {
    return false;
  }

  const player = state.players[command.playerId];
  if (!player?.alive || !player.hasSpawned) {
    return false;
  }

  if (manhattanDistance(command.from, command.to) !== 1) {
    return false;
  }

  const sourceCell = getCell(state.map, command.from);
  const targetCell = getCell(state.map, command.to);
  if (sourceCell.ownerId !== player.id || sourceCell.terrain !== 'land') {
    return false;
  }

  if (targetCell.ownerId === player.id || targetCell.terrain !== 'land') {
    return false;
  }

  const committed = Math.floor(player.balance * clamp(command.percentage, 0.05, 1));
  if (committed < 1) {
    return false;
  }

  player.balance -= committed;
  const taxedStrength = Math.max(1, Math.floor(committed * (1 - ECONOMY_CONFIG.attackTaxRate)));
  const captured = resolveContiguousAttack(state, player.id, command.to, taxedStrength);

  if (!captured) {
    player.balance += Math.floor(committed * 0.5);
    return false;
  }

  createFeedMessage(state, 'info', `${player.displayName} captured ${captured} cells.`);
  finalizeIfFinished(state);
  return true;
}

function handleBoatLaunch(
  state: MatchState,
  command: Extract<PlayerCommand, { type: 'match.boat_launch' }>,
): boolean {
  if (state.phase !== 'active') {
    return false;
  }

  const player = state.players[command.playerId];
  if (!player?.alive || !player.hasSpawned) {
    return false;
  }

  const sourceCell = getCell(state.map, command.from);
  const targetCell = getCell(state.map, command.to);
  if (sourceCell.ownerId !== player.id || sourceCell.terrain !== 'land') {
    return false;
  }

  if (targetCell.terrain !== 'land' || !isCoastalPoint(state.map, command.to) || !isCoastalPoint(state.map, command.from)) {
    return false;
  }

  const committed = Math.floor(player.balance * clamp(command.percentage, 0.05, 1));
  if (committed < 1) {
    return false;
  }

  player.balance -= committed;
  const strength = Math.max(1, Math.floor(committed * (1 - ECONOMY_CONFIG.boatSpawnTaxRate)));
  const distance = Math.max(2, manhattanDistance(command.from, command.to));
  const id = `boat-${state.tick}-${Object.keys(state.boats).length + 1}`;

  state.boats[id] = {
    id,
    ownerId: player.id,
    from: command.from,
    to: command.to,
    strength,
    etaMs: distance * (NETWORK_CONFIG.simStepMs / 2),
  };

  createFeedMessage(state, 'info', `${player.displayName} launched a boat.`);
  return true;
}

function handleBoatRetarget(
  state: MatchState,
  command: Extract<PlayerCommand, { type: 'match.boat_retarget' }>,
): boolean {
  const boat = state.boats[command.boatId];
  if (!boat || boat.ownerId !== command.playerId || !isCoastalPoint(state.map, command.to)) {
    return false;
  }

  boat.to = command.to;
  boat.strength = Math.max(1, Math.floor(boat.strength * (1 - ECONOMY_CONFIG.boatRetargetTaxRate)));
  boat.etaMs = Math.max(boat.etaMs, manhattanDistance(boat.from, boat.to) * (NETWORK_CONFIG.simStepMs / 2));
  return true;
}

function handleDonate(state: MatchState, command: Extract<PlayerCommand, { type: 'match.donate' }>): boolean {
  const source = state.players[command.playerId];
  const target = state.players[command.targetPlayerId];

  if (!source || !target || !source.alive || !target.alive || source.teamId !== target.teamId) {
    return false;
  }

  const committed = Math.floor(source.balance * clamp(command.percentage, 0.05, 1));
  if (committed < 1) {
    return false;
  }

  source.balance -= committed;
  target.balance += committed;
  return true;
}

function handleVotePeace(
  state: MatchState,
  command: Extract<PlayerCommand, { type: 'match.vote_peace' }>,
): boolean {
  if (!state.config.peaceVoteEnabled || state.phase !== 'active') {
    return false;
  }

  const player = state.players[command.playerId];
  if (!player || !player.alive) {
    return false;
  }

  player.votesPeace = command.agree;
  const alivePlayers = Object.values(state.players).filter((candidate) => candidate.alive);
  if (alivePlayers.length && alivePlayers.every((candidate) => candidate.votesPeace)) {
    state.phase = 'finished';
    state.result = {
      winnerIds: alivePlayers.map((candidate) => candidate.id),
      winningTeamId: state.config.teamCount > 1 ? alivePlayers[0].teamId : null,
      durationMs: state.elapsedMs,
      ladderChanges: {},
    };
    createFeedMessage(state, 'system', 'Peace vote accepted.');
  }

  return true;
}

function handleSurrender(state: MatchState, command: Extract<PlayerCommand, { type: 'match.surrender' }>): boolean {
  const player = state.players[command.playerId];
  if (!player || !player.alive) {
    return false;
  }

  neutralizePlayer(state, player.id);
  player.balance = 0;
  player.alive = false;
  player.eliminatedAtTick = state.tick;
  createFeedMessage(state, 'warn', `${player.displayName} surrendered.`);
  finalizeIfFinished(state);
  return true;
}

function applyCommand(state: MatchState, command: PlayerCommand): boolean {
  switch (command.type) {
    case 'match.spawn_select':
      return state.phase === 'spawn' && allocateStartingTerritory(state, command.playerId, command.point);
    case 'match.attack':
      return handleAttack(state, command);
    case 'match.boat_launch':
      return handleBoatLaunch(state, command);
    case 'match.boat_retarget':
      return handleBoatRetarget(state, command);
    case 'match.donate':
      return handleDonate(state, command);
    case 'match.vote_peace':
      return handleVotePeace(state, command);
    case 'match.surrender':
      return handleSurrender(state, command);
  }
}

function resolveBoats(state: MatchState, deltaMs: number): void {
  for (const boat of Object.values(state.boats)) {
    boat.etaMs -= deltaMs;
    if (boat.etaMs > 0) {
      continue;
    }

    resolveContiguousAttack(state, boat.ownerId, boat.to, boat.strength);
    delete state.boats[boat.id];
  }

  finalizeIfFinished(state);
}

function createBotCommand(state: MatchState, player: RuntimePlayer): PlayerCommand | null {
  if (!player.alive) {
    return null;
  }

  if (!player.hasSpawned && state.phase === 'spawn') {
    const candidates = findSpawnCandidates(state.map, 12).filter(
      (candidate) => getCell(state.map, candidate).ownerId === null,
    );
    const target = candidates[Math.floor((state.tick + player.displayName.length) % Math.max(candidates.length, 1))];
    return target
      ? {
          type: 'match.spawn_select',
          playerId: player.id,
          point: target,
        }
      : null;
  }

  if (state.phase !== 'active' || player.territory === 0) {
    return null;
  }

  const targets = territoryTargets(state, player.id);
  if (!targets.length) {
    return null;
  }

  const sortedTargets = targets.sort((left, right) => {
    const leftOwner = getCell(state.map, left.to).ownerId;
    const rightOwner = getCell(state.map, right.to).ownerId;
    const leftScore =
      (leftOwner === null ? 10 : 5) +
      (player.botArchetype === 'opportunist' && leftOwner !== null ? 3 : 0) +
      (player.botArchetype === 'turtler' && manhattanDistance(left.from, left.to) > 1 ? -4 : 0);
    const rightScore =
      (rightOwner === null ? 10 : 5) +
      (player.botArchetype === 'opportunist' && rightOwner !== null ? 3 : 0) +
      (player.botArchetype === 'turtler' && manhattanDistance(right.from, right.to) > 1 ? -4 : 0);
    return rightScore - leftScore;
  });

  const target = sortedTargets[0];
  return {
    type: 'match.attack',
    playerId: player.id,
    from: target.from,
    to: target.to,
    percentage: player.botArchetype === 'finisher' ? 0.9 : 0.45,
  };
}

export function createBotSeeds(count: number, prefix = 'Bot'): PlayerSeed[] {
  const archetypes: BotArchetype[] = [
    'expander',
    'opportunist',
    'turtler',
    'teammate',
    'zombie',
    'finisher',
  ];

  return Array.from({ length: count }, (_, index) => ({
    id: `bot-${index + 1}`,
    displayName: `${prefix} ${index + 1}`,
    isBot: true,
    teamId: 0,
    botArchetype: archetypes[index % archetypes.length],
  }));
}

export function createMatchState(options: MatchEngineOptions): MatchState {
  const config = createMatchConfig(options.mode ?? 'ffa', options.config);
  const map =
    options.map ??
    generateMap({
      preset: config.mapPreset,
      seed: options.seed,
      name: `${config.mode.toUpperCase()} Arena`,
    });
  const players = Object.fromEntries(options.players.map((player) => [player.id, makePlayer(player)]));

  return {
    id: options.id ?? `match-${Date.now()}`,
    config,
    map: cloneMap(map),
    players,
    boats: {},
    phase: 'spawn',
    tick: 0,
    elapsedMs: 0,
    lastEconomyTickMs: 0,
    lastIncomeTickMs: 0,
    lastBotDecisionMs: 0,
    dirtyCells: new Set(),
    replay: [],
    feed: [],
    result: null,
  };
}

export function createServerDelta(state: MatchState): ServerDelta {
  return {
    tick: state.tick,
    changedCellIndexes: [...state.dirtyCells].sort((left, right) => left - right),
    playerBalances: Object.fromEntries(
      Object.values(state.players).map((player) => [player.id, Math.round(player.balance)]),
    ),
    leaderboard: Object.values(state.players)
      .map((player) => ({
        playerId: player.id,
        territory: player.territory,
        balance: Math.round(player.balance),
      }))
      .sort((left, right) => right.territory - left.territory || right.balance - left.balance)
      .slice(0, 10),
    phase: state.phase,
  };
}

export function clearDirtyCells(state: MatchState): void {
  state.dirtyCells.clear();
}

export function serializeReplay(state: MatchState): { frames: ReplayFrame[]; hash: string } {
  const normalized = JSON.stringify({
    v: BUILD_INFO.protocolVersion,
    frames: state.replay,
  });
  let hash = 0;
  for (let index = 0; index < normalized.length; index += 1) {
    hash = (hash * 31 + normalized.charCodeAt(index)) >>> 0;
  }

  return {
    frames: state.replay,
    hash: hash.toString(16).padStart(8, '0'),
  };
}

export class MatchEngine {
  readonly state: MatchState;

  private commandQueue: PlayerCommand[] = [];

  constructor(options: MatchEngineOptions) {
    this.state = createMatchState(options);
  }

  queueCommand(command: PlayerCommand): void {
    this.commandQueue.push(command);
  }

  step(deltaMs = NETWORK_CONFIG.simStepMs): ServerDelta {
    this.state.elapsedMs += deltaMs;
    this.state.tick += 1;

    const acceptedCommands = this.commandQueue.filter((command) => applyCommand(this.state, command));
    recordReplay(this.state, acceptedCommands);
    this.commandQueue = [];

    if (this.state.phase === 'spawn') {
      const everyoneSpawned = Object.values(this.state.players).every((player) => player.hasSpawned);
      if (everyoneSpawned || this.state.elapsedMs >= ECONOMY_CONFIG.spawnPhaseMs) {
        for (const player of Object.values(this.state.players)) {
          if (!player.hasSpawned) {
            autoSpawnPlayer(this.state, player.id);
          }
        }

        unlockSpawnCells(this.state);
        this.state.phase = 'active';
        createFeedMessage(this.state, 'system', 'Match is live.');
      }
    }

    if (this.state.elapsedMs - this.state.lastEconomyTickMs >= ECONOMY_CONFIG.interestTickMs) {
      applyEconomy(this.state);
      this.state.lastEconomyTickMs = this.state.elapsedMs;
    }

    if (this.state.elapsedMs - this.state.lastIncomeTickMs >= ECONOMY_CONFIG.incomeTickMs) {
      applyIncome(this.state);
      this.state.lastIncomeTickMs = this.state.elapsedMs;
    }

    if (this.state.elapsedMs - this.state.lastBotDecisionMs >= NETWORK_CONFIG.botDecisionMs) {
      const botCommands = Object.values(this.state.players)
        .filter((player) => player.isBot)
        .map((player) => createBotCommand(this.state, player))
        .filter((command): command is PlayerCommand => command !== null);

      for (const command of botCommands) {
        applyCommand(this.state, command);
      }
      recordReplay(this.state, botCommands);
      this.state.lastBotDecisionMs = this.state.elapsedMs;
    }

    resolveBoats(this.state, deltaMs);
    finalizeIfFinished(this.state);

    return createServerDelta(this.state);
  }

  getLeaderboard(): ServerDelta['leaderboard'] {
    return createServerDelta(this.state).leaderboard;
  }

  consumeDelta(): ServerDelta {
    const delta = createServerDelta(this.state);
    clearDirtyCells(this.state);
    return delta;
  }

  getReplaySnapshot(): { frames: ReplayFrame[]; hash: string } {
    return serializeReplay(this.state);
  }
}

export function createOfflineSandboxMatch(human: Partial<PlayerSeed> = {}): MatchEngine {
  const players: PlayerSeed[] = [
    {
      id: human.id ?? 'player-1',
      displayName: human.displayName ?? 'Commander',
      teamId: 0,
      isBot: false,
    },
    ...createBotSeeds(5),
  ];

  return new MatchEngine({
    mode: 'ffa',
    players,
    seed: 42,
  });
}
