# Protocol

## REST endpoints

- `POST /api/session/guest`
- `GET /api/queues`
- `POST /api/queues/join`
- `POST /api/lobbies`
- `POST /api/lobbies/:code/join`
- `PATCH /api/lobbies/:code`
- `POST /api/lobbies/:code/ready`
- `POST /api/reports`

## Realtime transport

- Endpoint: `GET /realtime?ticket=<sessionId>`
- Encoding: MessagePack envelope with shape `{ v: 1, type: string, payload: unknown }`

## Important outbound events

- `session.accepted`
- `queue.state`
- `lobby.state`
- `match.start`
- `match.delta`
- `chat.message`
- `match.result`
- `player.reconnect_granted`

## Important inbound events

- `lobby.update_settings`
- `lobby.ready`
- `match.spawn_select`
- `match.attack`
- `match.boat_launch`
- `match.boat_retarget`
- `match.donate`
- `match.vote_peace`
- `match.surrender`
- `chat.send`

See [`packages/protocol/src/index.ts`](/Users/gardhvidstenhoyem/Documents/GitHub/Territorish/packages/protocol/src/index.ts) for the authoritative schema definitions.
