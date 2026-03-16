import { decode, encode } from '@msgpack/msgpack';
import { z } from 'zod';

export const matchModeSchema = z.enum(['ffa', 'teams', 'duel', 'zombie', 'custom']);
export type MatchMode = z.infer<typeof matchModeSchema>;

export const pointSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
});
export type GridPoint = z.infer<typeof pointSchema>;

export const lobbySettingsSchema = z.object({
  mode: matchModeSchema,
  mapPreset: z.enum(['duel', 'standard', 'large']),
  visibility: z.enum(['public', 'private', 'listed']),
  botCount: z.number().int().min(0).max(118),
  teamCount: z.number().int().min(1).max(4),
  spectatorEnabled: z.boolean(),
  peaceVoteEnabled: z.boolean(),
  fullSendEnabled: z.boolean(),
  countdownMs: z.number().int().min(3_000).max(60_000),
  passwordProtected: z.boolean(),
});
export type LobbySettings = z.infer<typeof lobbySettingsSchema>;

export const playerProfileSchema = z.object({
  id: z.string().min(1),
  displayName: z.string().min(1).max(24),
  isBot: z.boolean().default(false),
  rating: z.number().int().nonnegative().default(1000),
  teamId: z.number().int().min(0).default(0),
});
export type PlayerProfile = z.infer<typeof playerProfileSchema>;

export const guestSessionRequestSchema = z.object({
  displayName: z.string().trim().min(2).max(24),
  region: z.string().trim().min(2).max(32).default('na-east'),
});
export type GuestSessionRequest = z.infer<typeof guestSessionRequestSchema>;

export const guestSessionResponseSchema = z.object({
  sessionId: z.string(),
  guestId: z.string(),
  reconnectToken: z.string(),
  player: playerProfileSchema,
});
export type GuestSessionResponse = z.infer<typeof guestSessionResponseSchema>;

export const queueJoinRequestSchema = z.object({
  sessionId: z.string(),
  mode: matchModeSchema,
  region: z.string(),
});
export type QueueJoinRequest = z.infer<typeof queueJoinRequestSchema>;

export const createLobbyRequestSchema = z.object({
  sessionId: z.string(),
  settings: lobbySettingsSchema,
});
export type CreateLobbyRequest = z.infer<typeof createLobbyRequestSchema>;

export const lobbyMembershipSchema = z.object({
  code: z.string(),
  hostId: z.string(),
  settings: lobbySettingsSchema,
  players: z.array(playerProfileSchema),
  readyPlayerIds: z.array(z.string()),
  started: z.boolean(),
});
export type LobbyMembership = z.infer<typeof lobbyMembershipSchema>;

export const patchLobbyRequestSchema = z.object({
  sessionId: z.string(),
  settings: lobbySettingsSchema.partial(),
});
export type PatchLobbyRequest = z.infer<typeof patchLobbyRequestSchema>;

export const reportRequestSchema = z.object({
  sessionId: z.string(),
  targetId: z.string(),
  reason: z.enum(['spam', 'abuse', 'cheating', 'other']),
  notes: z.string().max(500).optional(),
});
export type ReportRequest = z.infer<typeof reportRequestSchema>;

export const mapCellSchema = z.object({
  terrain: z.enum(['land', 'water', 'mountain']),
  ownerId: z.string().nullable(),
  isCapital: z.boolean(),
  isSpawnLocked: z.boolean(),
});

export const mapDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  seed: z.number().int(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  preset: z.union([z.literal('duel'), z.literal('standard'), z.literal('large'), z.literal('custom')]),
  cells: z.array(mapCellSchema),
});
export type MapDefinition = z.infer<typeof mapDefinitionSchema>;

export const terrainChunkSchema = z.object({
  chunkX: z.number().int().nonnegative(),
  chunkY: z.number().int().nonnegative(),
  size: z.number().int().positive(),
  cells: z.array(z.enum(['land', 'water', 'mountain'])),
});
export type TerrainChunk = z.infer<typeof terrainChunkSchema>;

export const matchConfigSchema = z.object({
  mode: matchModeSchema,
  mapPreset: z.enum(['duel', 'standard', 'large']),
  maxPlayers: z.number().int().positive(),
  teamCount: z.number().int().positive(),
  botCount: z.number().int().nonnegative(),
  spectatorEnabled: z.boolean(),
  peaceVoteEnabled: z.boolean(),
  fullSendEnabled: z.boolean(),
  countdownMs: z.number().int().positive(),
  privateLobby: z.boolean(),
  passwordProtected: z.boolean(),
});
export type MatchConfig = z.infer<typeof matchConfigSchema>;

const baseEnvelopeSchema = z.object({
  v: z.literal(1),
  type: z.string().min(1),
});

export const inboundEventSchemas = {
  'lobby.update_settings': z.object({
    settings: lobbySettingsSchema.partial(),
  }),
  'lobby.ready': z.object({
    ready: z.boolean(),
  }),
  'match.spawn_select': z.object({
    point: pointSchema,
  }),
  'match.attack': z.object({
    from: pointSchema,
    to: pointSchema,
    percentage: z.number().min(0.05).max(1),
  }),
  'match.attack_cancel': z.object({
    playerId: z.string().optional(),
  }),
  'match.boat_launch': z.object({
    from: pointSchema,
    to: pointSchema,
    percentage: z.number().min(0.05).max(1),
  }),
  'match.boat_retarget': z.object({
    boatId: z.string(),
    to: pointSchema,
  }),
  'match.donate': z.object({
    targetPlayerId: z.string(),
    percentage: z.number().min(0.05).max(1),
  }),
  'match.vote_peace': z.object({
    agree: z.boolean(),
  }),
  'match.surrender': z.object({}),
  'chat.send': z.object({
    scope: z.enum(['lobby', 'team', 'custom']),
    message: z.string().trim().min(1).max(220),
  }),
  'emote.send': z.object({
    emote: z.string().trim().min(1).max(32),
    point: pointSchema.optional(),
  }),
  'spectate.follow': z.object({
    targetPlayerId: z.string(),
  }),
} as const;

export type InboundEventType = keyof typeof inboundEventSchemas;

export type InboundEvent<TType extends InboundEventType = InboundEventType> = {
  v: 1;
  type: TType;
  payload: z.infer<(typeof inboundEventSchemas)[TType]>;
};

export const serverDeltaSchema = z.object({
  tick: z.number().int().nonnegative(),
  changedCellIndexes: z.array(z.number().int().nonnegative()),
  playerBalances: z.record(z.string(), z.number()),
  leaderboard: z.array(
    z.object({
      playerId: z.string(),
      territory: z.number().int().nonnegative(),
      balance: z.number().nonnegative(),
    }),
  ),
  phase: z.enum(['spawn', 'active', 'finished']),
});
export type ServerDelta = z.infer<typeof serverDeltaSchema>;

export const replayFrameSchema = z.object({
  tick: z.number().int().nonnegative(),
  commands: z.array(
    z.object({
      playerId: z.string(),
      type: z.string(),
      payload: z.unknown(),
    }),
  ),
});
export type ReplayFrame = z.infer<typeof replayFrameSchema>;

export const matchResultSchema = z.object({
  winnerIds: z.array(z.string()),
  winningTeamId: z.number().int().nullable(),
  durationMs: z.number().int().nonnegative(),
  ladderChanges: z.record(z.string(), z.number()).default({}),
});
export type MatchResult = z.infer<typeof matchResultSchema>;

export const outboundEventSchemas = {
  'session.accepted': guestSessionResponseSchema,
  'queue.state': z.object({
    mode: matchModeSchema,
    region: z.string(),
    queuedPlayers: z.number().int().nonnegative(),
    etaMs: z.number().int().nonnegative(),
  }),
  'lobby.state': lobbyMembershipSchema,
  'match.start': z.object({
    matchId: z.string(),
    config: matchConfigSchema,
    map: mapDefinitionSchema,
    players: z.array(playerProfileSchema),
    startedAt: z.string(),
  }),
  'match.delta': serverDeltaSchema,
  'match.leaderboard': z.object({
    entries: serverDeltaSchema.shape.leaderboard,
  }),
  'match.feed': z.object({
    message: z.string(),
    severity: z.enum(['info', 'warn', 'system']),
  }),
  'chat.message': z.object({
    scope: z.enum(['lobby', 'team', 'custom']),
    playerId: z.string(),
    message: z.string(),
    sentAt: z.string(),
  }),
  'match.result': matchResultSchema,
  'player.reconnect_granted': z.object({
    matchId: z.string(),
    reconnectToken: z.string(),
  }),
} as const;

export type OutboundEventType = keyof typeof outboundEventSchemas;

export type OutboundEvent<TType extends OutboundEventType = OutboundEventType> = {
  v: 1;
  type: TType;
  payload: z.infer<(typeof outboundEventSchemas)[TType]>;
};

export function encodeEnvelope<TPayload>(type: string, payload: TPayload): Uint8Array {
  return encode({
    v: 1,
    type,
    payload,
  });
}

export function decodeInboundEvent(data: Uint8Array): InboundEvent {
  const decoded = decode(data) as Record<string, unknown>;
  const envelope = baseEnvelopeSchema.extend({
    payload: z.unknown(),
  }).parse(decoded);

  const schema = inboundEventSchemas[envelope.type as InboundEventType];
  if (!schema) {
    throw new Error(`Unknown inbound event type: ${String(envelope.type)}`);
  }

  return {
    v: 1,
    type: envelope.type as InboundEventType,
    payload: schema.parse(decoded.payload),
  };
}

export function decodeOutboundEvent(data: Uint8Array): OutboundEvent {
  const decoded = decode(data) as Record<string, unknown>;
  const envelope = baseEnvelopeSchema.extend({
    payload: z.unknown(),
  }).parse(decoded);

  const schema = outboundEventSchemas[envelope.type as OutboundEventType];
  if (!schema) {
    throw new Error(`Unknown outbound event type: ${String(envelope.type)}`);
  }

  return {
    v: 1,
    type: envelope.type as OutboundEventType,
    payload: schema.parse(decoded.payload),
  };
}
