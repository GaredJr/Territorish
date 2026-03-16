# Territorish

Territorish is a web-first, grid-based territorial strategy game inspired by Territorial.io. This repository is structured as a TypeScript monorepo with a shared deterministic simulation, a Fastify/WebSocket backend, and a React/PixiJS frontend.

## Workspace

- `apps/web`: React 19 + Vite + PixiJS client
- `apps/server`: Fastify API, WebSocket gateway, matchmaking, and in-memory room runtime
- `packages/config`: shared constants and match presets
- `packages/protocol`: REST and realtime schemas/types
- `packages/maps`: procedural map generation and presets
- `packages/sim`: deterministic simulation, bots, economy, and replay primitives
- `docs`: architecture and gameplay notes
- `infra`: local infrastructure and deployment config

## Getting started

1. Install `pnpm`.
2. Run `pnpm install`.
3. Start the stack with `pnpm dev`.

The repository was scaffolded in an offline environment, so dependency installation and runtime validation still need to happen once package registry access is available.
