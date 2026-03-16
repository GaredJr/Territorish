import Fastify from 'fastify';
import { nanoid } from 'nanoid';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { z } from 'zod';

import {
  MODE_PRESETS,
  NETWORK_CONFIG,
  REGIONS,
  createMatchConfig,
  type MatchMode,
} from '@territorish/config';
import {
  createLobbyRequestSchema as createLobbySchema,
  decodeInboundEvent,
  encodeEnvelope,
  guestSessionRequestSchema,
  patchLobbyRequestSchema,
  queueJoinRequestSchema,
  reportRequestSchema,
  type LobbyMembership,
  type LobbySettings,
  type OutboundEventType,
  type PlayerProfile,
} from '@territorish/protocol';
import { createBotSeeds, MatchEngine, type PlayerCommand } from '@territorish/sim';

const joinLobbyRequestSchema = z.object({
  sessionId: z.string(),
});

const readyLobbyRequestSchema = z.object({
  sessionId: z.string(),
  ready: z.boolean().default(true),
});

interface SessionRecord {
  sessionId: string;
  guestId: string;
  reconnectToken: string;
  region: string;
  player: PlayerProfile;
  lobbyCode: string | null;
  matchId: string | null;
}

interface LobbyRecord extends LobbyMembership {
  createdAt: string;
}

interface QueueEntry {
  sessionId: string;
  mode: MatchMode;
  region: string;
  queuedAt: number;
}

interface RuntimeRoom {
  id: string;
  engine: MatchEngine;
  players: PlayerProfile[];
  sessionBindings: Map<string, string>;
  createdAt: string;
}

class SessionService {
  private readonly sessions = new Map<string, SessionRecord>();

  createGuest(input: unknown): SessionRecord {
    const parsed = guestSessionRequestSchema.parse(input);
    const sessionId = nanoid(16);
    const guestId = `guest_${nanoid(10)}`;
    const reconnectToken = nanoid(24);
    const player: PlayerProfile = {
      id: guestId,
      displayName: parsed.displayName,
      isBot: false,
      rating: 1000,
      teamId: 0,
    };

    const session: SessionRecord = {
      sessionId,
      guestId,
      reconnectToken,
      region: parsed.region,
      player,
      lobbyCode: null,
      matchId: null,
    };

    this.sessions.set(sessionId, session);
    return session;
  }

  get(sessionId: string): SessionRecord | undefined {
    return this.sessions.get(sessionId);
  }

  findByPlayerId(playerId: string): SessionRecord | undefined {
    return [...this.sessions.values()].find((session) => session.player.id === playerId);
  }

  require(sessionId: string): SessionRecord {
    const session = this.get(sessionId);
    if (!session) {
      throw new Error(`Unknown session: ${sessionId}`);
    }
    return session;
  }

  bindLobby(sessionId: string, lobbyCode: string | null): void {
    this.require(sessionId).lobbyCode = lobbyCode;
  }

  bindMatch(sessionId: string, matchId: string | null): void {
    this.require(sessionId).matchId = matchId;
  }
}

class LobbyService {
  private readonly lobbies = new Map<string, LobbyRecord>();

  create(session: SessionRecord, settings: LobbySettings): LobbyRecord {
    const code = nanoid(6).toUpperCase();
    const lobby: LobbyRecord = {
      code,
      hostId: session.player.id,
      settings,
      players: [{ ...session.player }],
      readyPlayerIds: [],
      started: false,
      createdAt: new Date().toISOString(),
    };

    this.lobbies.set(code, lobby);
    return lobby;
  }

  get(code: string): LobbyRecord | undefined {
    return this.lobbies.get(code);
  }

  require(code: string): LobbyRecord {
    const lobby = this.get(code);
    if (!lobby) {
      throw new Error(`Unknown lobby: ${code}`);
    }
    return lobby;
  }

  join(code: string, session: SessionRecord): LobbyRecord {
    const lobby = this.require(code);
    if (!lobby.players.some((player) => player.id === session.player.id)) {
      lobby.players.push({ ...session.player });
    }
    return lobby;
  }

  update(code: string, session: SessionRecord, patch: Partial<LobbySettings>): LobbyRecord {
    const lobby = this.require(code);
    if (lobby.hostId !== session.player.id) {
      throw new Error('Only the host can update lobby settings.');
    }

    lobby.settings = {
      ...lobby.settings,
      ...patch,
    };

    return lobby;
  }

  setReady(code: string, session: SessionRecord, ready: boolean): LobbyRecord {
    const lobby = this.require(code);
    const set = new Set(lobby.readyPlayerIds);

    if (ready) {
      set.add(session.player.id);
    } else {
      set.delete(session.player.id);
    }

    lobby.readyPlayerIds = [...set];
    return lobby;
  }

  markStarted(code: string): LobbyRecord {
    const lobby = this.require(code);
    lobby.started = true;
    return lobby;
  }

  allReady(code: string): boolean {
    const lobby = this.require(code);
    return lobby.players.length > 0 && lobby.players.every((player) => lobby.readyPlayerIds.includes(player.id));
  }
}

class QueueService {
  private readonly queues = new Map<string, QueueEntry[]>();

  private static minHumansForMode(mode: MatchMode): number {
    if (mode === 'duel') {
      return 2;
    }
    if (mode === 'zombie') {
      return 1;
    }
    return 4;
  }

  join(session: SessionRecord, mode: MatchMode, region: string): { queuedPlayers: number; etaMs: number } {
    const key = this.key(mode, region);
    const queue = this.queues.get(key) ?? [];

    if (!queue.some((entry) => entry.sessionId === session.sessionId)) {
      queue.push({
        sessionId: session.sessionId,
        mode,
        region,
        queuedAt: Date.now(),
      });
    }

    this.queues.set(key, queue);

    return {
      queuedPlayers: queue.length,
      etaMs: Math.max(0, 20_000 - (Date.now() - queue[0].queuedAt)),
    };
  }

  remove(sessionId: string): void {
    for (const [key, entries] of this.queues.entries()) {
      const filtered = entries.filter((entry) => entry.sessionId !== sessionId);
      this.queues.set(key, filtered);
    }
  }

  list() {
    return [...this.queues.entries()].map(([key, entries]) => {
      const [mode, region] = key.split(':') as [MatchMode, string];
      return {
        mode,
        region,
        queuedPlayers: entries.length,
        etaMs: entries.length ? Math.max(0, 20_000 - (Date.now() - entries[0].queuedAt)) : 0,
      };
    });
  }

  drainReadyGroups(): Array<{ mode: MatchMode; region: string; sessionIds: string[] }> {
    const groups: Array<{ mode: MatchMode; region: string; sessionIds: string[] }> = [];

    for (const [key, entries] of this.queues.entries()) {
      if (!entries.length) {
        continue;
      }

      const [mode, region] = key.split(':') as [MatchMode, string];
      const oldestAge = Date.now() - entries[0].queuedAt;
      const shouldStart =
        entries.length >= QueueService.minHumansForMode(mode) || oldestAge >= 20_000;

      if (!shouldStart) {
        continue;
      }

      const drained = [...entries];
      this.queues.set(key, []);
      groups.push({
        mode,
        region,
        sessionIds: drained.map((entry) => entry.sessionId),
      });
    }

    return groups;
  }

  private key(mode: MatchMode, region: string): string {
    return `${mode}:${region}`;
  }
}

class MatchRuntime {
  private readonly rooms = new Map<string, RuntimeRoom>();

  createRoom(
    mode: MatchMode,
    players: SessionRecord[],
    overrides: Partial<ReturnType<typeof createMatchConfig>> = {},
  ): RuntimeRoom {
    const config = createMatchConfig(mode, overrides);
    const teamAssignment =
      config.teamCount > 1
        ? players.map((_, index) => index % config.teamCount)
        : players.map(() => 0);
    const humanSeeds = players.map((session, index) => ({
      id: session.player.id,
      displayName: session.player.displayName,
      teamId: teamAssignment[index],
      isBot: false,
    }));
    const botCount = Math.max(0, Math.min(config.botCount, config.maxPlayers - humanSeeds.length));
    const bots = createBotSeeds(botCount).map((bot, index) => ({
      ...bot,
      teamId: config.teamCount > 1 ? (humanSeeds.length + index) % config.teamCount : 0,
    }));
    const engine = new MatchEngine({
      id: `match_${nanoid(10)}`,
      mode,
      config: {
        ...config,
        botCount,
      },
      players: [...humanSeeds, ...bots],
    });

    const room: RuntimeRoom = {
      id: engine.state.id,
      engine,
      players: [
        ...players.map((session, index) => ({
          ...session.player,
          teamId: teamAssignment[index],
        })),
        ...bots.map((bot) => ({
          id: bot.id,
          displayName: bot.displayName,
          isBot: true,
          rating: 1000,
          teamId: bot.teamId ?? 0,
        })),
      ],
      sessionBindings: new Map(players.map((session) => [session.sessionId, session.player.id])),
      createdAt: new Date().toISOString(),
    };

    this.rooms.set(room.id, room);
    return room;
  }

  queueCommand(matchId: string, sessionId: string, command: Omit<PlayerCommand, 'playerId'>): void {
    const room = this.rooms.get(matchId);
    if (!room) {
      return;
    }

    const playerId = room.sessionBindings.get(sessionId);
    if (!playerId) {
      return;
    }

    room.engine.queueCommand({
      ...command,
      playerId,
    } as PlayerCommand);
  }

  tick(): Array<{
    room: RuntimeRoom;
    delta: ReturnType<MatchEngine['consumeDelta']>;
    result: ReturnType<MatchEngine['getReplaySnapshot']> | null;
  }> {
    const updates: Array<{
      room: RuntimeRoom;
      delta: ReturnType<MatchEngine['consumeDelta']>;
      result: ReturnType<MatchEngine['getReplaySnapshot']> | null;
    }> = [];

    for (const room of this.rooms.values()) {
      room.engine.step();
      const delta = room.engine.consumeDelta();
      updates.push({
        room,
        delta,
        result: room.engine.state.result ? room.engine.getReplaySnapshot() : null,
      });
    }

    return updates;
  }

  getRoom(matchId: string): RuntimeRoom | undefined {
    return this.rooms.get(matchId);
  }
}

function toSocketPayload(data: RawData): Uint8Array {
  if (data instanceof Uint8Array) {
    return data;
  }

  if (Array.isArray(data)) {
    return Buffer.concat(data).subarray();
  }

  if (typeof data === 'string') {
    return new TextEncoder().encode(data);
  }

  return new Uint8Array(data);
}

async function startServer(): Promise<void> {
  const app = Fastify({
    logger: {
      transport: process.env.NODE_ENV === 'production' ? undefined : { target: 'pino-pretty' },
    },
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) {
      reply.code(400).send({
        error: 'validation_error',
        details: error.flatten(),
      });
      return;
    }

    if (error.message.startsWith('Unknown ')) {
      reply.code(404).send({
        error: error.message,
      });
      return;
    }

    app.log.error(error);
    reply.code(500).send({
      error: 'internal_server_error',
    });
  });

  const sessions = new SessionService();
  const lobbies = new LobbyService();
  const queues = new QueueService();
  const runtime = new MatchRuntime();
  const reports: Array<ReturnType<typeof reportRequestSchema.parse> & { createdAt: string }> = [];
  const sockets = new Map<string, WebSocket>();
  const wss = new WebSocketServer({ noServer: true });

  function send<TType extends OutboundEventType>(sessionId: string, type: TType, payload: unknown): void {
    const socket = sockets.get(sessionId);
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    socket.send(encodeEnvelope(type, payload));
  }

  function broadcastLobby(lobby: LobbyRecord): void {
    for (const player of lobby.players) {
      const session = sessions.findByPlayerId(player.id);
      if (session) {
        send(session.sessionId, 'lobby.state', lobby);
      }
    }
  }

  function broadcastMatchStart(room: RuntimeRoom): void {
    for (const [sessionId] of room.sessionBindings) {
      send(sessionId, 'match.start', {
        matchId: room.id,
        config: room.engine.state.config,
        map: room.engine.state.map,
        players: room.players,
        startedAt: room.createdAt,
      });
    }
  }

  function maybeStartLobby(lobbyCode: string): void {
    const lobby = lobbies.require(lobbyCode);
    if (lobby.started || !lobbies.allReady(lobbyCode)) {
      return;
    }

    lobbies.markStarted(lobbyCode);
    const lobbySessions = lobby.players.map((player) => {
      const session = sessions.findByPlayerId(player.id);
      if (!session) {
        throw new Error(`Missing session for player ${player.id}`);
      }
      return session;
    });
    const defaults = createMatchConfig(lobby.settings.mode);

    const room = runtime.createRoom(lobby.settings.mode, lobbySessions, {
      ...defaults,
      mapPreset: lobby.settings.mapPreset,
      teamCount: lobby.settings.teamCount,
      botCount: lobby.settings.botCount,
      spectatorEnabled: lobby.settings.spectatorEnabled,
      peaceVoteEnabled: lobby.settings.peaceVoteEnabled,
      fullSendEnabled: lobby.settings.fullSendEnabled,
      countdownMs: lobby.settings.countdownMs,
      privateLobby: lobby.settings.visibility === 'private',
      passwordProtected: lobby.settings.passwordProtected,
      maxPlayers: MODE_PRESETS[lobby.settings.mode].maxPlayers,
    });

    for (const session of lobbySessions) {
      sessions.bindMatch(session.sessionId, room.id);
      sessions.bindLobby(session.sessionId, lobby.code);
    }
    broadcastLobby(lobby);
    broadcastMatchStart(room);
  }

  app.get('/health', async () => ({
    ok: true,
    regions: REGIONS,
    modes: Object.values(MODE_PRESETS),
  }));

  app.post('/api/session/guest', async (request, reply) => {
    const session = sessions.createGuest(request.body);
    reply.send({
      sessionId: session.sessionId,
      guestId: session.guestId,
      reconnectToken: session.reconnectToken,
      player: session.player,
    });
  });

  app.get('/api/queues', async () => {
    return queues.list();
  });

  app.post('/api/queues/join', async (request, reply) => {
    const parsed = queueJoinRequestSchema.parse(request.body);
    const session = sessions.require(parsed.sessionId);
    const status = queues.join(session, parsed.mode, parsed.region);

    send(parsed.sessionId, 'queue.state', {
      mode: parsed.mode,
      region: parsed.region,
      queuedPlayers: status.queuedPlayers,
      etaMs: status.etaMs,
    });

    reply.send({
      mode: parsed.mode,
      region: parsed.region,
      queuedPlayers: status.queuedPlayers,
      etaMs: status.etaMs,
    });
  });

  app.post('/api/lobbies', async (request, reply) => {
    const parsed = createLobbySchema.parse(request.body);
    const session = sessions.require(parsed.sessionId);
    const lobby = lobbies.create(session, parsed.settings);
    sessions.bindLobby(session.sessionId, lobby.code);
    reply.send(lobby);
  });

  app.post('/api/lobbies/:code/join', async (request, reply) => {
    const parsed = joinLobbyRequestSchema.parse(request.body);
    const session = sessions.require(parsed.sessionId);
    const lobby = lobbies.join((request.params as { code: string }).code, session);
    sessions.bindLobby(session.sessionId, lobby.code);
    broadcastLobby(lobby);
    reply.send(lobby);
  });

  app.patch('/api/lobbies/:code', async (request, reply) => {
    const parsed = patchLobbyRequestSchema.parse(request.body);
    const session = sessions.require(parsed.sessionId);
    const lobby = lobbies.update((request.params as { code: string }).code, session, parsed.settings);
    broadcastLobby(lobby);
    reply.send(lobby);
  });

  app.post('/api/lobbies/:code/ready', async (request, reply) => {
    const parsed = readyLobbyRequestSchema.parse(request.body);
    const session = sessions.require(parsed.sessionId);
    const lobby = lobbies.setReady((request.params as { code: string }).code, session, parsed.ready);
    broadcastLobby(lobby);
    maybeStartLobby(lobby.code);
    reply.send(lobby);
  });

  app.post('/api/reports', async (request, reply) => {
    const parsed = reportRequestSchema.parse(request.body);
    sessions.require(parsed.sessionId);
    reports.push({
      ...parsed,
      createdAt: new Date().toISOString(),
    });
    reply.code(202).send({ accepted: true });
  });

  wss.on('connection', (socket, _request, sessionId) => {
    sockets.set(sessionId as string, socket);
    const session = sessions.require(sessionId as string);
    send(session.sessionId, 'session.accepted', {
      sessionId: session.sessionId,
      guestId: session.guestId,
      reconnectToken: session.reconnectToken,
      player: session.player,
    });

    socket.on('message', (raw) => {
      const sessionRecord = sessions.require(sessionId as string);
      const event = decodeInboundEvent(toSocketPayload(raw));

      if (event.type === 'lobby.update_settings' && sessionRecord.lobbyCode) {
        const lobby = lobbies.update(sessionRecord.lobbyCode, sessionRecord, event.payload.settings);
        broadcastLobby(lobby);
        return;
      }

      if (event.type === 'lobby.ready' && sessionRecord.lobbyCode) {
        const lobby = lobbies.setReady(sessionRecord.lobbyCode, sessionRecord, event.payload.ready);
        broadcastLobby(lobby);
        maybeStartLobby(lobby.code);
        return;
      }

      if (event.type === 'chat.send' && sessionRecord.lobbyCode) {
        const lobby = lobbies.require(sessionRecord.lobbyCode);
        for (const player of lobby.players) {
          const targetSession = sessions.findByPlayerId(player.id);
          if (targetSession) {
            send(targetSession.sessionId, 'chat.message', {
              scope: event.payload.scope,
              playerId: sessionRecord.player.id,
              message: event.payload.message,
              sentAt: new Date().toISOString(),
            });
          }
        }
        return;
      }

      if (sessionRecord.matchId) {
        switch (event.type) {
          case 'match.spawn_select':
            runtime.queueCommand(sessionRecord.matchId, sessionRecord.sessionId, {
              type: event.type,
              point: event.payload.point,
            });
            break;
          case 'match.attack':
            runtime.queueCommand(sessionRecord.matchId, sessionRecord.sessionId, {
              type: event.type,
              from: event.payload.from,
              to: event.payload.to,
              percentage: event.payload.percentage,
            });
            break;
          case 'match.boat_launch':
            runtime.queueCommand(sessionRecord.matchId, sessionRecord.sessionId, {
              type: event.type,
              from: event.payload.from,
              to: event.payload.to,
              percentage: event.payload.percentage,
            });
            break;
          case 'match.boat_retarget':
            runtime.queueCommand(sessionRecord.matchId, sessionRecord.sessionId, {
              type: event.type,
              boatId: event.payload.boatId,
              to: event.payload.to,
            });
            break;
          case 'match.donate':
            runtime.queueCommand(sessionRecord.matchId, sessionRecord.sessionId, {
              type: event.type,
              targetPlayerId: event.payload.targetPlayerId,
              percentage: event.payload.percentage,
            });
            break;
          case 'match.vote_peace':
            runtime.queueCommand(sessionRecord.matchId, sessionRecord.sessionId, {
              type: event.type,
              agree: event.payload.agree,
            });
            break;
          case 'match.surrender':
            runtime.queueCommand(sessionRecord.matchId, sessionRecord.sessionId, {
              type: event.type,
            });
            break;
          default:
            break;
        }
      }
    });

    socket.on('close', () => {
      sockets.delete(sessionId as string);
    });
  });

  app.server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname !== '/realtime') {
      socket.destroy();
      return;
    }

    const ticket = url.searchParams.get('ticket');
    if (!ticket || !sessions.get(ticket)) {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, ticket);
    });
  });

  setInterval(() => {
    for (const group of queues.drainReadyGroups()) {
      const participants = group.sessionIds.map((sessionId) => sessions.require(sessionId));
      const room = runtime.createRoom(group.mode, participants, {
        mode: group.mode,
        maxPlayers: MODE_PRESETS[group.mode].maxPlayers,
      });

      for (const session of participants) {
        sessions.bindMatch(session.sessionId, room.id);
        queues.remove(session.sessionId);
      }
      broadcastMatchStart(room);
    }
  }, 1_000);

  setInterval(() => {
    for (const update of runtime.tick()) {
      for (const [sessionId] of update.room.sessionBindings) {
        send(sessionId, 'match.delta', update.delta);
      }

      if (update.room.engine.state.result) {
        for (const [sessionId] of update.room.sessionBindings) {
          send(sessionId, 'match.result', update.room.engine.state.result);
          send(sessionId, 'player.reconnect_granted', {
            matchId: update.room.id,
            reconnectToken: sessions.require(sessionId).reconnectToken,
          });
        }
      }
    }
  }, NETWORK_CONFIG.simStepMs);

  const port = Number(process.env.PORT ?? 3000);
  await app.listen({
    host: '0.0.0.0',
    port,
  });
}

void startServer();
