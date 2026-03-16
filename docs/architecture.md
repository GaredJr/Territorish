# Architecture

## Monorepo layout

- `apps/web` hosts the browser client, a local sandbox powered by the shared simulation, and API/realtime client scaffolding.
- `apps/server` hosts the HTTP API, WebSocket gateway, in-memory queue/lobby runtime, and storage definitions for Postgres and Redis.
- `packages/config` centralizes balance, networking, queue, and mode presets.
- `packages/maps` generates connected landmasses, terrain chunks, and spawn candidates.
- `packages/protocol` defines Zod-validated REST payloads plus binary websocket envelopes.
- `packages/sim` contains the authoritative deterministic game engine shared by browser sandbox and server rooms.

## Current implementation scope

- Guest session creation is implemented over HTTP, with a frontend fallback for offline local use.
- Public queue state, custom lobbies, ready flow, and websocket-driven match events are scaffolded in the backend.
- The server currently keeps active sessions, lobbies, queues, and reports in memory.
- The client includes a playable offline sandbox that exercises spawn placement, economy, attacks, bots, boats, and leaderboard deltas.

## Intended runtime topology

1. Browser loads `apps/web`.
2. Guest session is created via `POST /api/session/guest`.
3. Browser opens `/realtime?ticket=<sessionId>`.
4. Queue or lobby operations update server-side state.
5. Server creates an authoritative `MatchEngine` room when a queue or ready lobby reaches start conditions.
6. The match runtime steps every `200ms` and broadcasts deltas at the same cadence.

## Upgrade path

- Replace in-memory session/lobby/report storage with Postgres-backed repositories using [`apps/server/src/storage/schema.ts`](/Users/gardhvidstenhoyem/Documents/GitHub/Territorish/apps/server/src/storage/schema.ts).
- Replace queue and reconnect state with Redis keys from [`apps/server/src/storage/redis-keys.ts`](/Users/gardhvidstenhoyem/Documents/GitHub/Territorish/apps/server/src/storage/redis-keys.ts).
- Split queueing, room execution, and chat moderation into separate processes once one server binary becomes a scaling bottleneck.
