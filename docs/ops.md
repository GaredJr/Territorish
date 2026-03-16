# Operations

## Local development

1. Install `pnpm`.
2. Run `pnpm install`.
3. Start supporting services with `docker compose -f infra/docker-compose.yml up -d`.
4. Start the monorepo with `pnpm dev`.

## Environment expectations

- Server
  - `PORT`
  - `DATABASE_URL`
  - `REDIS_URL`
- Web
  - `VITE_API_ORIGIN` when the client is not served from the same origin as the API

## Current caveats

- The current backend runtime uses in-memory stores for sessions, queues, lobbies, and reports.
- Match replay persistence and MMR writes are not implemented yet.
- Moderation exists as schema and API scaffolding, not as a full enforcement pipeline.
