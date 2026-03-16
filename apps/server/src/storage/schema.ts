import {
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

export const guestSessions = pgTable('guest_sessions', {
  sessionId: varchar('session_id', { length: 32 }).primaryKey(),
  guestId: varchar('guest_id', { length: 32 }).notNull().unique(),
  displayName: varchar('display_name', { length: 24 }).notNull(),
  region: varchar('region', { length: 32 }).notNull(),
  reconnectToken: varchar('reconnect_token', { length: 64 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const users = pgTable('users', {
  userId: varchar('user_id', { length: 32 }).primaryKey(),
  displayName: varchar('display_name', { length: 24 }).notNull(),
  rating: integer('rating').notNull().default(1000),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const lobbies = pgTable('lobbies', {
  code: varchar('code', { length: 8 }).primaryKey(),
  hostId: varchar('host_id', { length: 32 }).notNull(),
  settings: jsonb('settings').notNull(),
  started: boolean('started').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const matches = pgTable('matches', {
  matchId: varchar('match_id', { length: 32 }).primaryKey(),
  mode: varchar('mode', { length: 16 }).notNull(),
  config: jsonb('config').notNull(),
  result: jsonb('result'),
  replayKey: text('replay_key'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
});

export const matchPlayers = pgTable(
  'match_players',
  {
    matchId: varchar('match_id', { length: 32 }).notNull(),
    playerId: varchar('player_id', { length: 32 }).notNull(),
    placement: integer('placement'),
    teamId: integer('team_id').notNull().default(0),
    territoryPeak: integer('territory_peak').notNull().default(0),
    balancePeak: integer('balance_peak').notNull().default(0),
    isBot: boolean('is_bot').notNull().default(false),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.matchId, table.playerId] }),
  }),
);

export const ratings = pgTable('ratings', {
  playerId: varchar('player_id', { length: 32 }).primaryKey(),
  ffa: integer('ffa').notNull().default(1000),
  duel: integer('duel').notNull().default(1000),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});

export const reports = pgTable('reports', {
  reportId: varchar('report_id', { length: 32 }).primaryKey(),
  reporterId: varchar('reporter_id', { length: 32 }).notNull(),
  targetId: varchar('target_id', { length: 32 }).notNull(),
  reason: varchar('reason', { length: 32 }).notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const chatMutes = pgTable('chat_mutes', {
  muteId: varchar('mute_id', { length: 32 }).primaryKey(),
  playerId: varchar('player_id', { length: 32 }).notNull(),
  reason: text('reason'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});
