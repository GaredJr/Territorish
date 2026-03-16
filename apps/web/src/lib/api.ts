import { z } from 'zod';

import type { GuestSessionResponse } from '@territorish/protocol';
import { guestSessionResponseSchema } from '@territorish/protocol';

const queueStateSchema = z.array(
  z.object({
    mode: z.enum(['ffa', 'teams', 'duel', 'zombie', 'custom']),
    region: z.string(),
    queuedPlayers: z.number(),
    etaMs: z.number(),
  }),
);

async function request<T>(input: RequestInfo, init: RequestInit, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch(input, init);
  if (!response.ok) {
    throw new Error(`Request failed with ${response.status}`);
  }

  const json = (await response.json()) as unknown;
  return schema.parse(json);
}

export async function createGuestSession(displayName: string): Promise<GuestSessionResponse> {
  try {
    return await request(
      '/api/session/guest',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          displayName,
          region: 'na-east',
        }),
      },
      guestSessionResponseSchema,
    );
  } catch {
    const slug = displayName.toLowerCase().replace(/\s+/g, '-');
    return guestSessionResponseSchema.parse({
      sessionId: `offline_${slug}`,
      guestId: `guest_${slug}`,
      reconnectToken: 'offline-mode',
      player: {
        id: `guest_${slug}`,
        displayName,
        isBot: false,
        rating: 1000,
        teamId: 0,
      },
    });
  }
}

export async function getQueues(): Promise<Array<z.infer<typeof queueStateSchema>[number]>> {
  try {
    return await request('/api/queues', { method: 'GET' }, queueStateSchema);
  } catch {
    return [];
  }
}
