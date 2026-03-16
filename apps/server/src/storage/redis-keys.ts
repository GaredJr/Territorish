import type { MatchMode } from '@territorish/config';

export const redisKeys = {
  queue(mode: MatchMode, region: string): string {
    return `queue:${mode}:${region}`;
  },
  room(matchId: string): string {
    return `room:${matchId}`;
  },
  reconnect(sessionId: string): string {
    return `reconnect:${sessionId}`;
  },
  rateLimit(scope: string, playerId: string): string {
    return `ratelimit:${scope}:${playerId}`;
  },
  presence(playerId: string): string {
    return `presence:${playerId}`;
  },
};
