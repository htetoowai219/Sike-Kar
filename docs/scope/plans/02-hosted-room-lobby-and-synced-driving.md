# 02. Hosted Room Lobby & Synced Driving

- **Date:** 2026-12-07
- **Phase:** 02 — Hosted Room Lobby & Synced Driving
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** TypeScript (`^5.8.2`), Vite (`^6.2.0`), Three.js (`^0.174.0`), procedural Web Audio (existing client) + Node.js (`http`), `ws` + `@types/ws`, `tsx` (dev runner), Vite `/ws` proxy & single-port Render deployment (`dist/` + WebSocket upgrade)

## Summary
This phase adds the hosted room backend (`Node.js` + `ws`), shared TypeScript wire protocol, Start Screen `MULTIPLAYER` entry, 2–4 player Room Lobby (room code + `?room=XXXX` invite links, display name, color swatch, skill pick, ready toggle, host-configurable fare target), and 20Hz client-predicted driving synchronization across the town map and rotating minimap. Solo Mode (`PLAY`) remains untouched and playable end-to-end on the same client build. Un-synced Solo mechanics (Solo police patrol, Solo survival clock, Solo fare quota, and Solo game-over triggers) are suppressed in multiplayer free-roam sessions until Phases `03` and `04` add authoritative shared fares, respawn, police, and PvP sabotage.

## Rationale & Trade-Offs
- **Chosen direction:** Lightweight `Node.js` HTTP + `ws` server sharing plain TypeScript types (`src/shared/protocol.ts`) with the Vite client, proxied via `/ws` in development and bundled so a single Node/Docker Render service can serve both `dist/` static assets and WebSocket upgrades on `PORT` (with optional `VITE_WS_URL` override if split).
- **Runner-up considered:** `Colyseus` (`@colyseus/core`) or `Socket.IO` — skipped because Colyseus requires decorator/schema ceremony incompatible with zero-config `tsconfig` simplicity, while `ws` gives direct control over 20Hz snapshot buffering now and authoritative fares/police/knockback state in Phases `03`–`04`.
- **Trade-off accepted:** Client-predicted `SikeKarController` physics means clients compute their own 60fps movement and send sanitized pose snapshots rather than running full `TownWorld` collision physics on the server; this keeps drifting crisp with zero input lag while leaving server authority ready for scores, fares, pickups, and police in Phases `03`–`04`.

## Requirements & Acceptance Criteria
- **AC-1 (Solo Mode Preserved):** Clicking `PLAY` on the Landing screen launches the existing Solo Setup, Countdown/Survival/Infinite modes, Police Pursuit, Fares, and Game Over loop with zero regression.
- **AC-2 (Host & Join via Code or Invite Link):** Clicking `MULTIPLAYER` opens a Host/Join screen; creating a room generates a 4-character room code (`A-Z`/`2-9`) and a copyable `?room=XXXX` invite URL, and opening `?room=XXXX` in another tab/browser pre-fills the code and joins the room after entering or confirming a display name.
- **AC-3 (Lobby Customization, Ready Check & Host Controls):** Inside a `2–4` player lobby, each client can edit their display name (`1–16` chars), select a Sike-Kar color swatch, choose a starting skill, and toggle Ready; only the host sees and updates `fareTarget` (`3 | 5 | 7 | 10`), and `START MATCH` is enabled strictly when `players.length >= 2` and all non-host players are Ready.
- **AC-4 (Staggered Map Spawn & Live 3D Driving Sync):** Starting the match transitions all room members simultaneously into the town at distinct non-overlapping avenue spawns (`slotIndex 0..3`); driving, drifting, jumping, and boosting stream across clients so rival Sike-Kars animate smoothly (steering, leaning, wheel spin, airborne Y, stealth/color tint, overhead 2D nameplate, spatial bell ring/animation).
- **AC-5 (Minimap & Multiplayer HUD Hygiene):** The rotating minimap renders distinct colored directional markers for all active rivals; Solo-specific survival clocks, police dispatch countdowns, and solo game-over banners do not fire in multiplayer mode, while `Esc`/Pause opens a lightweight MP menu (`Resume` / `Settings` / `Leave Room`) without halting background rival updates.
- **AC-6 (Room Capacity, Validation & Clean Disconnects):** Joining a nonexistent code, a full room (`4` players), or a room already `'playing'` displays a clear inline error without crashing; leaving or closing a tab removes the rival's mesh/minimap marker cleanly (`playerLeft`), promotes the next connected player if the host left (`hostChanged`), and closes empty rooms on the server.
- **AC-7 (Render-Ready Single-Port Build & Health Check):** `npm run build` (`tsc --noEmit && vite build`), server TypeScript check/build (`npm run build:server`), and `npm start` serve both the built Vite client and `/ws` + `GET /healthz` from `process.env.PORT ?? 3001`.

## Technical Design

### Files & Module Layout
- `src/shared/protocol.ts` *(new)* — Curated `SIKE_KAR_COLORS` (6 swatches), `MP_SPAWN_POINTS` (4 avenue transforms), `FARE_TARGET_OPTIONS`, `LobbyPlayerState`, `RoomSnapshot`, `PlayerPoseSample`, and discriminated Client↔Server WebSocket message types.
- `server/roomManager.ts` *(new)* — In-memory room store (`Map<string, Room>`), 4-char code generator, `createRoom`/`joinRoom`/`leaveRoom` lifecycle, host migration, lobby field validation, pose validation, and `20Hz` world snapshot broadcast loop.
- `server/index.ts` *(new)* — Node `http.createServer` serving `GET /healthz`, static files from `dist/` (with `index.html` fallback when present), and `WebSocketServer` mounted at `/ws` with ping/pong stale-client eviction.
- `tsconfig.server.json` *(new)* — TypeScript config for checking `server/` + `src/shared/protocol.ts` (`strict: true`, `noEmit: true`).
- `vite.config.ts` *(modified)* — Proxy `/ws` (`ws: true`) to `http://localhost:3001` during `vite dev`.
- `package.json` *(modified)* — Add `ws` dependency and `@types/ws`, `tsx` devDependencies; add `dev:server`, `dev:all` (or parallel scripts), `build:server` (using `esbuild` bundled with Vite to emit `dist-server/index.mjs` + `tsc -p tsconfig.server.json`), and `start` (`node dist-server/index.mjs`).
- `src/net/MultiplayerClient.ts` *(new)* — WebSocket client managing URL resolution (`VITE_WS_URL` or same-origin `/ws`), connect/disconnect state, typed send helpers (`createRoom`, `joinRoom`, `updateLobby`, `setReady`, `startMatch`, `sendPose`, `leaveRoom`), and event callbacks.
- `src/entities/SikeKarMesh.ts` *(modified)* — Accept optional `colorHex?: number` in constructor (default `0x1e6b4a`) and expose `setAccentColor(hex: number)` to tint `frameGreenMat` and complementary trim cleanly per player slot/choice.
- `src/entities/RemotePlayerManager.ts` *(new)* — Spawns/despawns `SikeKarMesh` per remote player, buffers timestamped `PlayerPoseSample` snapshots, interpolates (`100ms` render delay + short `150ms` clamped extrapolation on jitter), triggers bell animation + attenuated bell audio, and exposes rival screen/world poses for nameplates & minimap.
- `src/types.ts` *(modified)* — Extend `GameState` with `'mp_entry' | 'mp_lobby'`, add `SessionMode = 'solo' | 'multiplayer'`, and add optional `RivalRadarMarker` / `RemoteNameplateData` interfaces.
- `src/ui/UIManager.ts` & `src/style.css` *(modified)* — Add `MULTIPLAYER` button on Landing (`#screen-landing`), MP Host/Join screen (`#screen-mp-entry`), Room Lobby screen (`#screen-mp-lobby`), projected `#mp-nameplate-layer`, MP Pause menu actions, and colored rival chevrons in `updateMinimap()`.
- `src/main.ts` *(modified)* — Track `sessionMode: SessionMode`, handle `?room=XXXX` auto-routing, drive `MultiplayerClient` ↔ `UIManager` ↔ `RemotePlayerManager`, gate Solo police/objective/gameover systems off when `sessionMode === 'multiplayer'`, stream local poses at `20Hz` (`50ms`), and handle room teardown/disconnects cleanly.

### Data Model / State Shape

#### `src/shared/protocol.ts`
- `FareTarget = 3 | 5 | 7 | 10`
- `SIKE_KAR_COLORS`: `Array<{ id: string; label: string; frameHex: number; cssHex: string }>` (`jade` `#1e6b4a`, `crimson` `#c9352b`, `cobalt` `#2563eb`, `saffron` `#d97706`, `plum` `#7c3aed`, `teal` `#0d9488`)
- `MP_SPAWN_POINTS`: 4 non-overlapping road positions at `y = 0, z = 38, yaw = 0`, `x ∈ {-7.5, -2.5, +2.5, +7.5}` (each spaced `5.0m` apart across central avenue, clear of `SIKE_KAR_RADIUS = 1.12` and town obstacles)
- `LobbyPlayerState`:
  - `id: string`
  - `name: string`
  - `colorId: string`
  - `skillId: SkillId`
  - `ready: boolean`
  - `slotIndex: 0 | 1 | 2 | 3`
- `RoomSnapshot`:
  - `code: string`
  - `hostId: string`
  - `phase: 'lobby' | 'playing'`
  - `fareTarget: FareTarget`
  - `players: LobbyPlayerState[]`
- `PlayerPoseSample`:
  - `t: number` (client monotonic `performance.now()`)
  - `x: number`, `y: number`, `z: number`
  - `yaw: number`, `rollAngle: number`, `pitchAngle: number`
  - `speed: number`, `steerVisual: number`
  - `isDrifting: boolean`, `boostActive: boolean`, `invisible: boolean`
  - `bellSeq: number`

### Interface Surface (WebSocket Protocol & UI Screens)

#### WebSocket Messages (`/ws`)
| Direction | `type` | Payload / Purpose | Server Validation & Broadcast |
|---|---|---|---|
| C → S | `create_room` | `{ name, colorId, skillId }` | Generates unique 4-char code; assigns `slotIndex: 0`, `hostId`; replies `room_joined { playerId, room }` |
| C → S | `join_room` | `{ code, name, colorId, skillId }` | Uppercases/trims code; checks exists, `phase === 'lobby'`, `players.length < 4`; assigns lowest free `slotIndex`; replies `room_joined` + broadcasts `room_updated` |
| C → S | `update_member` | `{ name?, colorId?, skillId?, ready? }` | Clamps name (`1–16` chars), checks `colorId`/`skillId` allowlist; broadcasts `room_updated` |
| C → S | `set_fare_target` | `{ fareTarget }` | Host-only (`senderId === room.hostId`) & `phase === 'lobby'`; validates `3\|5\|7\|10`; broadcasts `room_updated` |
| C → S | `start_match` | `{}` | Host-only & `phase === 'lobby'`; requires `players.length >= 2` and all non-host `ready === true`; sets `phase = 'playing'`, broadcasts `match_started { room, spawns }` |
| C → S | `pose` | `PlayerPoseSample` | Validates `phase === 'playing'` and all numeric fields finite within `[-WORLD_HALF_SIZE - 20, +WORLD_HALF_SIZE + 20]`; stores latest pose per player |
| C → S | `leave_room` | `{}` | Removes member cleanly, promotes next oldest member if host left, deletes room if empty, broadcasts `room_updated` + `player_left` |
| S → C | `world_state` | `{ serverTime, poses: Array<{ id } & PlayerPoseSample> }` | Emitted every `50ms` (`20Hz`) while `phase === 'playing'` when room has active connections |
| S → C | `error` | `{ code: 'ROOM_NOT_FOUND' \| 'ROOM_FULL' \| 'MATCH_IN_PROGRESS' \| 'NOT_HOST' \| 'NOT_READY' \| 'BAD_REQUEST', message }` | Emitted only to offending socket |

#### UI Screens & States (`UIManager`)
1. **Landing (`#screen-landing`)**: Keep existing `PLAY` (Solo Setup), `GUIDE`, `SETTINGS`; add prominent `MULTIPLAYER` button beside `PLAY` + `?room=XXXX` query param auto-opener.
2. **MP Entry (`#screen-mp-entry`, `state = 'mp_entry'`)**:
   - Name input (pre-filled from `localStorage` `'sike_kar_mp_name'`, fallback `'Rider'`), `HOST ROOM` button, `ROOM CODE` 4-char input + `JOIN ROOM` button, `BACK` button.
   - Loading indicator (`Connecting...`) and dismissible inline error banner (`Room not found`, `Room is full (4/4)`, `Match already started`, `Server unavailable`).
3. **Room Lobby (`#screen-mp-lobby`, `state = 'mp_lobby'`)**:
   - Header: `ROOM CODE: XXXX`, `COPY INVITE LINK` button (copies `window.location.origin + '?room=' + code`, flashes `COPIED!`).
   - Roster (`1..4` slots): Player color swatch chip, Name, `(YOU)` badge, `HOST` badge, selected Skill pill, and `READY` / `WAITING` status pill.
   - Local Customizer: 6 color swatches (`SIKE_KAR_COLORS`), Skill selector (reusing `SKILLS_CATALOG`), `READY` / `UNREADY` button, `LEAVE ROOM` button.
   - Host Controls (`hostOnly`): Fare Target buttons (`3`, `5`, `7`, `10` Fares — guests see selected value read-only), `START MATCH` button (`disabled` with helper hint until `2+` players joined and non-host players Ready).
4. **In-Match MP HUD (`state = 'playing'`, `sessionMode === 'multiplayer'`)**:
   - Keeps speedometer, drift bar & callout, local skill trigger (`Boom!`, `Jump!`, `Time Trace`, `Tar Spill`, `Invisible`), bell button, rear-view, mute, mobile touch controls, and rotating radar minimap (plus colored rival chevrons).
   - Mode badge shows `MP RACE · TARGET ${fareTarget} FARES` (`hudTime` shows elapsed `MM:SS` rather than solo countdown); hides Solo `GRACE`, `EXTRACTION`, `BUSTED`, `FARE DWELL`, and `ITEM` quota clutter.
   - Projected 2D nameplates (`#mp-nameplate-layer`) above rival Sike-Kars within camera frustum.
   - `Esc` / Pause button toggles a compact MP Menu overlay (`RESUME`, `SETTINGS`, `LEAVE ROOM`) while the main animation loop keeps receiving/rendering rival movement in real time.

### Value Sourcing & Key Invariants
- **Player Display Name:** Sourced from MP Entry input (trimmed `1–16` chars, persisted to `localStorage['sike_kar_mp_name']`; fallback `'Rider'`).
- **Color & Skill:** Validated against `SIKE_KAR_COLORS` and `SKILLS_CATALOG` IDs (`default colorId`: auto-picked unused palette color by `slotIndex`; `default skillId`: local `settings.selectedSkill`).
- **Spawn Position:** Determined strictly by `MP_SPAWN_POINTS[player.slotIndex]` sent in `match_started`, reset locally via `SikeKarController.resetAt(x, z, yaw)`.
- **Start Condition Invariant:** `room.phase === 'lobby' && room.players.length >= 2 && room.players.every(p => p.id === room.hostId || p.ready)`.
- **Solo Isolation Invariant:** `startGame()` (Solo) sets `sessionMode = 'solo'` and keeps Solo `PoliceManager`, `ObjectiveManager`, `ItemManager`, and game-over rules unchanged; `startMultiplayerMatch()` sets `sessionMode = 'multiplayer'` and skips `police.update`, `objectives.update`, `items.update`, and solo `survivalDuration` failure checks.
- **Environment / Config:**
  - `PORT` (server listen port, default `3001`, set automatically by Render)
  - `VITE_WS_URL` (optional client override, e.g. `wss://api.example.com/ws`; defaults to `${protocol}//${location.host}/ws`)

### Security, Validation & Edge Cases
- **Origin & Payload Hygiene:** Ignore malformed JSON packets cleanly without crashing server; clamp/reject `NaN`/`Infinity` or out-of-world coordinates on `pose` frames; enforce `MAX_NAME_LEN = 16` and escape/set `.textContent` (never `.innerHTML`) when rendering user-supplied player names in DOM nameplates and lobby rows to prevent XSS.
- **Disconnect / Stale Sockets:** Server pings clients every `15s` and closes unresponsive sockets (`>35s`); `ws.on('close')` immediately removes the player from any room, migrates host if needed, and notifies remaining peers. Client socket close during `'mp_lobby'` or `'playing'` tears down remote meshes, resets to `'mp_entry'`, and shows a clear `'Disconnected from room'` notice.
- **Pause Without Desync:** Opening MP Pause menu never pauses `requestAnimationFrame` physics-network reception for rivals; `sampleInput()` returns neutral driving controls while the MP Pause menu is open.

## Build Plan
- [x] 1. Add server dependencies (`ws`, `@types/ws`, `tsx`), npm scripts (`dev:server`, `build:server`, `start`), `tsconfig.server.json`, and Vite `/ws` proxy in `vite.config.ts` *(satisfies AC-7)*
- [x] 2. Create `src/shared/protocol.ts` defining `SIKE_KAR_COLORS`, `MP_SPAWN_POINTS`, `FARE_TARGET_OPTIONS`, `RoomSnapshot`, `PlayerPoseSample`, and Client↔Server WS message contracts *(satisfies AC-2, AC-3, AC-4)*
- [x] 3. Implement `server/roomManager.ts` and `server/index.ts` (4-char rooms, 2–4 capacity, host migration, fare target control, validated `20Hz` pose relay, `GET /healthz`, static `dist/` serving) *(satisfies AC-2, AC-3, AC-6, AC-7)*
- [x] 4. Implement `src/net/MultiplayerClient.ts`, add `MULTIPLAYER` landing entry + `?room=XXXX` URL handling, MP Entry screen, and Room Lobby UI in `src/ui/UIManager.ts`, `src/style.css`, and `src/types.ts` *(satisfies AC-1, AC-2, AC-3)*
- [x] 5. Add dynamic frame tinting to `src/entities/SikeKarMesh.ts`, build `src/entities/RemotePlayerManager.ts` (snapshot buffer, `100ms` interpolation, bell sync, screen nameplates), add colored rival minimap markers in `src/ui/UIManager.ts`, and wire `sessionMode` + `20Hz` sync + MP Pause/Leave cleanly in `src/main.ts` *(satisfies AC-1, AC-4, AC-5, AC-6)*
- [x] 6. Run `npm run build` and `npm run build:server`, and verify Solo regression + 2-client Host/Join/Sync/Leave end-to-end *(satisfies AC-1..AC-7)*

## Implementation Notes
- Added `@types/node` and `esbuild` as explicit `devDependencies` (required under pnpm strict module resolution for `tsconfig.server.json` and `npm run build:server`).
- Added `SikeKarController.resetAt(x, z, yaw)`, `SoundEngine.playBell(gainScale)`, and `ItemManager.setCratesVisible(visible)` so multiplayer matches spawn riders across staggered slots and hide Solo crates cleanly without altering Solo Mode behavior.
- Added `dist-server/` to `.gitignore` and isolated all Phase 02 work on git branch `feat/multiplayer`.

## Verification Checklist
### Build & Static Checks
- [x] `npm run build` (`tsc --noEmit && vite build`) exits `0` with zero TypeScript or bundler errors.
- [x] `npm run build:server` (`tsc -p tsconfig.server.json` + server bundle build) exits `0` cleanly.
- [x] User-provided names rendered in lobby rows and overhead nameplates use `.textContent` (zero raw HTML interpolation).

### System Integration & Wiring
- [x] `npm run dev:server` + `npm run dev` proxies `/ws` cleanly, and `npm start` serves both static `dist/` and WebSockets on `PORT` (`GET /healthz` returns `200 OK`).
- [x] Client URL query `?room=XXXX` deep-links directly into the Multiplayer Join flow pre-populated with code `XXXX`.
- [x] `SikeKarMesh` supports color tinting without mutating shared textures/materials across player instances.

### Functional & Acceptance Checks
- [x] **AC-1:** Starting Solo Mode (`PLAY` -> Setup -> Drive) spawns solo traffic/police/fares and triggers win/bust identically to pre-multiplayer behavior.
- [x] **AC-2:** Host creates a room, copies `?room=XXXX` invite link, and opens it in a second browser tab to join the same lobby.
- [x] **AC-3:** Host sees Fare Target selector (`3/5/7/10`), guest does not; `START MATCH` stays disabled until `>= 2` players are in lobby and all non-host players toggle Ready; color/name/skill updates reflect live on both clients.
- [x] **AC-4:** Starting match spawns both Sike-Kars at distinct central-avenue slots facing forward; driving/drifting/airborne/bell actions in Tab A animate smoothly in Tab B within ~100ms with distinct car colors and floating nameplates.
- [x] **AC-5:** Both minimaps plot rivals with matching colored directional markers; Solo survival countdown/police/gameover overlays never appear during an MP session; `Esc` opens MP Menu without freezing rival movement.
- [x] **AC-6:** Invalid/full/in-progress room joins show clear inline errors; closing the Host tab migrates host in lobby or removes the rival's mesh & minimap marker cleanly mid-match without breaking remaining players.
- [x] **AC-7:** `npm start` against production `dist/` + `dist-server/index.mjs` serves the app on `http://localhost:3001` with working WebSocket sync.
