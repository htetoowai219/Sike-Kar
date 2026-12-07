# 04. Synced Police & PvP Sabotage

- **Date:** 2026-12-07
- **Phase:** 04 — Synced Police & PvP Sabotage
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** Existing `TypeScript` (`^5.8.2`), `Vite` (`^6.2.0`), `Three.js` (`^0.174.0`), procedural Web Audio (`SoundEngine`), HTML/CSS HUD (`UIManager`) + `Node.js` (`http`), `ws` (`^8.23.1`), `tsx`/`esbuild` sharing pure-TS modules in `src/shared/`

## Summary
This phase brings synchronized patrolling and chasing police cruisers, player-vs-player vehicle collisions, shared item/skill sabotage against both police and rivals, police-bust respawns, and invisibility/proximity pursuit target-switching into the 2–4 player multiplayer mode. A pure-math geometry module (`src/shared/townGeometry.ts`) shares the exact town road graph, static building colliders, flyover ramp height, and line-of-sight checks between `TownWorld` (client) and a `20Hz` server simulation (`server/policeSim.ts`). Solo Mode continues to run locally on `PoliceManager`, `ItemManager`, and `SkillManager` with zero behavioral regression.

## Rationale & Trade-Offs
- **Chosen direction:** Simulate police units, hazards (spikes, rolling barrels, EMP jammer pulses, firecrackers, `Boom!` blasts, `Tar Spill` puddles), bust progress, and authoritative damage events on the Node room server using deterministic shared town geometry, paired with responsive 60fps local Sike-Kar collision separation on the client.
- **Runner-up considered:** Host-simulated police (`PoliceManager` running only on the host client and streaming snapshots via server) — skipped so host latency cannot give the host unfair cop-dodging timing and host disconnects/migrations never reset active police pursuits.
- **Trade-off accepted:** Player driving physics (`SikeKarController`) remain client-predicted at 60fps, so brief network latency (`~50–100ms`) means high-speed PvP rams are detected client-side against interpolated rival bounds and validated against server proximity + per-pair cooldown (`0.7s`) before applying HP damage and knockback.

## Requirements & Acceptance Criteria
- **AC-1 (15s Quiet Dispatch & Fare-Driven Heat Escalation):** Multiplayer matches begin with a `15s` quiet dispatch countdown (`POLICE DISPATCH IN Xs` banner). At `t = 15s`, Heat `1` (`2` cruisers) dispatches from Police HQ across whole-map road nodes; every completed fare in the room raises room `heatLevel` (`1..5`, spawning up to `7` cruisers synced across all clients).
- **AC-2 (Consistent Police Patrol, Chase, Lure & Invisibility Target Switch):** All connected clients render identical synced cruiser positions, heading, wheels, beacons, stun smoke, minimap dots (`slate` patrol, `red` chasing, `cyan` stunned), and cop HP bars. Approaching within `42m` (same elevation, `!invisible`, `!respawning`, `!protected`) locks pursuit (`10s` persistence out of range); luring chasing police within `42m` of a visible rival and popping `Invisible` (or pulling away while the rival is closer) immediately switches the cruisers' target onto that rival.
- **AC-3 (Synced Police Bust -> Respawn Loop):** Standing/stalled near active chasing police builds `bustedProgress` (`0..100%`) synced cleanly onto the HUD warning bar (`Time Trace`, `Invisible`, and escape `Jump!` clear/avoid busting). Reaching `100%` busts the player into the Phase 03 `3.0s` respawn loop (`BUSTED! RESPAWNING IN 3s`, passenger dropped, random avenue respawn with `2.5s` spawn protection) rather than ending the match.
- **AC-4 (Player-vs-Player Vehicle Ramming):** Rivals physically collide and bounce apart smoothly at 60fps when on the same elevation (`!respawning && !airborne`). High-speed impacts (`closingSpeed >= 5.5 m/s`, neither spawn-protected) deal speed-scaled `8–22` HP damage and knockback (`0.7s` pair cooldown), triggering sparks/trauma/SFX and feeding into the `3.0s` `WRECKED` respawn loop if HP hits `0`.
- **AC-5 (Existing Items & Skills Sabotage Both Police & Rivals):** All 4 crate items (`Road Spikes`, `Rolling Barrel`, `Signal Jammer`, `Firecracker Barrage`) and active offensive/utility skills (`Boom!`, `Tar Spill`, `Jump!`, `Invisible`, `Time Trace`) propagate via the server so hazards damage, knock back, spin/slow, or stun both police cruisers and rival Sike-Kars consistently (while leaping `Jump!` avoids ground spikes, barrels, tar, and grounded hits).
- **AC-6 (Solo Mode Integrity & Match Cleanup):** Solo Mode (`PLAY`) retains local police/items/skills/game-over behavior untouched; returning from an MP match (`BACK TO LOBBY` / `LEAVE ROOM` / rematch) resets police units, tar puddles, hazards, and busted UI cleanly.

## Technical Design

### Files & Module Layout
- `src/shared/townGeometry.ts` *(new)* — Zero-dependency pure math extracted from `TownWorld.ts`: `TOWN_WORLD_HALF_SIZE`, `SIKE_KAR_RADIUS`, `POLICE_RADIUS`, `PAGODA_COLLISION_RADIUS`, `AVENUE_COORDS`, `POLICE_STATION_SPAWN`, `TownAABB`, `TownRoadNode`, `generateTownColliders()`, `generateTownRoadNodes()`, `getTownSurfaceHeight()`, `enforceFlyoverGuardrails()`, `resolveCircleCollision()`, `hasLineOfSight()`, `findNearestRoadNode()`, `getNextRoadWaypoint()`, and `forwardFromYaw2D()`.
- `src/world/TownWorld.ts` *(modified)* — Delegate `roadNodes`, static building/monument colliders, `getSurfaceHeight()`, `enforceFlyoverGuardrails()`, `resolveCircleCollision()`, `hasLineOfSight()`, and `getNextRoadWaypoint()` to `src/shared/townGeometry.ts` so visual world and server sim stay in exact parity.
- `src/shared/protocol.ts` *(modified)* — Add `MpSkillAction` (`'boom' | 'jump' | 'time_trace' | 'tar_start' | 'tar_drop' | 'tar_stop' | 'invisible'`), `PoliceUnitSnapshot`, `HitSourceKind`, and `PlayerHitMessage`; extend `world_state` (`cops: PoliceUnitSnapshot[]`), `race_state` (`heatLevel`, `policeDispatchMsLeft`, per-player `bustedProgress`); add client messages `use_skill` and `pvp_ram`, and server messages `skill_used`, `tar_spawned`, `player_hit`, `player_busted`, and `police_event`.
- `server/policeSim.ts` *(new)* — Pure TypeScript room simulation class `PoliceRoomSim`: manages `20Hz` patrolling/chasing cruiser physics, `15s` dispatch timer, fare-based heat count (`Heat 1..5` -> `2, 3, 4, 5, 7`), closest-visible-within-`42m` acquisition & lure/invisibility target switching, active server hazards (`spikes`, `barrels`, `firecrackers`, `tarPuddles`), cop damage/juke/wreck score (`+300` / `+400`), cop-vs-player ram & bust gauge (`+38/s` catching, `-48/s` decay), and validated `pvp_ram` resolution.
- `server/roomManager.ts` *(modified)* — Own `PoliceRoomSim` inside `MatchState`; advance `policeSim.step(dt, ...)` on `20Hz` tick; handle `use_skill` & `pvp_ram`; route `use_item` effects into `policeSim` for server-side cop & rival hit resolution; escalate `heatLevel` whenever `faresDone` increments; handle `bustedProgress >= 100` via Phase 03 respawn state; include `cops` in `world_state` and `heatLevel`/`policeDispatchMsLeft`/`bustedProgress` in `race_state`.
- `src/entities/PoliceManager.ts` *(modified)* — Add `syncMultiplayerState(dt, snapshots, heatLevel, elapsedServerSec)` reusing `createPoliceCarMesh()` to add/update/smoothly interpolate up to 7 synced cruisers, animate wheels & flashing chase sirens, emit stun smoke, and keep `units` compatible with minimap radar & cop HP projections.
- `src/physics/SikeKarController.ts` *(modified)* — Add `applyMpSabotageHit(impulseX, impulseZ, damage, stunSec, slowSec, maxCapFrac)` and MP empirical EMP/puncture slow/no-boost timer state, plus `resolveRivalCollisions(rivals, dt, callbacks)` for smooth 60fps physical vehicle separation returning impact candidates when `closingSpeed >= 5.5`.
- `src/entities/RemotePlayerManager.ts` *(modified)* — Expose active rival poses + speeds + `{ id, pos, vel, y, speed, respawning, protected, invisible }` list for 60fps `SikeKarController` collision separation and radar/nameplates.
- `src/gameplay/ItemManager.ts` *(modified)* — In `multiplayerMode`, let server drive cop/rival hit detection for `spikes`, `barrels`, `jammer`, `firecrackers` while client plays visual meshes/animations/FX cleanly (stopping projectile visuals on `police_event` / `player_hit` or expiry).
- `src/skills/SkillManager.ts` *(modified)* — Add optional MP hook callback (`onMpSkillAction`) triggered on `boom`, `jump`, `time_trace`, `tar_start`/`tar_drop`/`tar_stop`, and `invisible` end/start while delegating server-only blast damage in MP (`police` passed only in Solo or non-damaging).
- `src/net/MultiplayerClient.ts` *(modified)* — Add typed senders (`sendSkillAction`, `sendPvpRam`) and callbacks (`onSkillUsed`, `onTarSpawned`, `onPlayerHit`, `onPlayerBusted`, `onPoliceEvent`).
- `src/ui/UIManager.ts`, `src/style.css` & `src/main.ts` *(modified)* — Show `POLICE DISPATCH IN Xs` during MP `15s` grace, render synced `HEAT` level & `#hud-busted` gauge during MP, render synced cop HP bars on canvas, trigger VFX/SFX/popups on `player_hit`/`skill_used`/`police_event`, wire `player_busted` into MP `3s` respawn overlay, and include MP cop/sabotage telemetry inside `window.__SIKE_KAR_DEBUG__()`.

### Data Model / State Shape

#### `src/shared/protocol.ts` Extensions
- `PoliceUnitSnapshot`:
  - `id: number` (`0..6`)
  - `x: number`, `y: number`, `z: number`
  - `yaw: number`, `speed: number`
  - `hp: number`, `maxHp: number`
  - `destroyed: boolean`, `stunned: boolean`, `isChasing: boolean`
  - `targetId: string | null`
- `MpSkillAction = 'boom' | 'jump' | 'time_trace' | 'tar_start' | 'tar_drop' | 'tar_stop' | 'invisible'`
- `HitSourceKind = 'ram' | 'cop' | 'spikes' | 'barrel' | 'jammer' | 'firecrackers' | 'boom'`
- `PlayerRaceState` *(extended)*: adds `bustedProgress: number` (`0..100`)
- `RaceStateSnapshot` *(extended)*: adds `heatLevel: number` (`1..5`), `policeDispatchMsLeft: number` (`0..15000`)

### Interface Surface (WebSocket Protocol & HUD)

#### New / Extended Client ↔ Server WebSocket Messages (`/ws`)
| Direction | `type` | Payload | Validation & Rules |
|---|---|---|---|
| C → S | `use_skill` | `{ action: MpSkillAction, x, y, z, yaw }` | Requires `phase === 'playing'`, `!respawning`, finite coords in world bounds; per-skill sanity cooldown (`>= 2s` for burst actions, `>= 150ms` for `tar_drop`); triggers server Boom blast, Tar puddle creation (`max 65`, `14s` life), or `bustedProgress = 0` reset (`time_trace` / `invisible` / escape `jump`) |
| C → S | `pvp_ram` | `{ targetId, closingSpeed, nx, nz }` | Validates target in same room, `!respawning`, `!protected`, finite normalized `(nx, nz)`, server pose distance `<= 9.0m`, `closingSpeed >= 5.5`, `0.7s` pair cooldown; server applies `clamp(8 + (closingSpeed - 5.5) * 0.8, 8, 22)` HP hit + knockback to impacted car(s) |
| S → C | `world_state` | `{ serverTime, poses, cops: PoliceUnitSnapshot[] }` | `20Hz` snapshot including all synced active/respawning police units |
| S → C | `skill_used` | `{ playerId, action, x, y, z, yaw }` | Broadcast so all clients play `Boom!` shockwave FX/SFX or stealth/jump feedback |
| S → C | `tar_spawned` | `{ ownerId, x, z }` | Broadcast so all clients spawn `TownWorld.spawnTarPuddle(x, z)` cleanly (`0.65s` grace tracked for `ownerId` vs rivals) |
| S → C | `player_hit` | `{ targetId, attackerId, source: HitSourceKind, damage, impulseX, impulseZ, stunSec, slowSec, label }` | Broadcast so victim applies HP damage/knockback/EMP slow and attacker/nearby observers see sparks, floating `-DMG` text, and sabotage popup (`RAM HIT!`, `SPIKED!`, `JAMMED!`) |
| S → C | `player_busted` | `{ playerId }` | Broadcast when server `bustedProgress >= 100`; clears `carriedFare`, locks victim into `3.0s` respawn (`BUSTED! RESPAWNING IN 3s`), then emits `player_respawned` |
| S → C | `police_event` | `{ kind: 'dispatched' \| 'heat_up' \| 'cop_juked' \| 'cop_wrecked', copId?: number, heatLevel: number, byPlayerId?: string, x?: number, z?: number }` | Broadcast for room-wide announcements (`POLICE DISPATCHED!`, `HEAT LEVEL X!`, `COP WRECKED!`) |

### Value Sourcing & Key Invariants
- **Police Dispatch Timer (`policeDispatchMsLeft`):** `Math.max(0, 15000 - (now - match.startedAt))` -> `MP_POLICE_DISPATCH_DELAY_MS = 15000`.
- **Room Heat Level (`heatLevel`):** `Math.min(5, 1 + sumOfFaresDoneAcrossMembers)` -> active cruiser counts: `Heat 1 = 2`, `Heat 2 = 3`, `Heat 3 = 4`, `Heat 4 = 5`, `Heat 5 = 7`.
- **Pursuit Detection & Lure Invariant:**
  - Detection range: `POLICE_DETECT_RADIUS = 42m`, same elevation `|py - cop.y| < 1.6m`.
  - Eligible target filter: connected, `pose !== null`, `!respawning`, `!pose.invisible`, `!pose.protected`.
  - Chase persistence: `10.0s` when target leaves `42m` while remaining visible; immediately cleared (`targetId = null`) if current target turns `invisible`, becomes `respawning`, or switches immediately to any closer visible rival inside `42m` (`distB + 3.0 < distCurrent` or `distCurrent > 42` or current target turned `invisible`).
- **Sabotage & Ram Damage Table:**
  - `pvp_ram`: `clamp(8 + (closingSpeed - 5.5) * 0.8, 8, 22)` HP (`0.7s` pair cooldown); requires `!airborne` height delta (`|ya - yb| < 1.5m`) and `!protected`.
  - `cop` ram: `clamp(8 + impact * 0.55, 8, 18)` HP (`0.75s` pair cooldown).
  - `spikes` (`life = 20s`, ignores owner, jumpable at `y >= 0.75m`): Cops `100` HP; Rivals `45` HP + `1.5s` slow (`0.45x` max speed).
  - `barrel` (`speed = 19.5`, `life = 4.5s`): Cops `60` HP + `1.8s` stun; Rivals `35` HP + `12 m/s` shove + `1.0s` slow.
  - `jammer` (`24m` radius): Cops `35` HP + `4.5s` stun; Rivals `20` HP + `2.5s` EMP slow (`0.40x` max speed, blocks drift boost).
  - `firecrackers` (`3.2s` trail @ `0.32s`, `0.45s` fuse, `6.8m` radius): Cops `100` HP; Rivals `30` HP + `11 m/s` radial push (`0.45s` per-victim blast i-frames).
  - `boom` (`6.8m` radius): Cops `45` HP + `3.2s` stun + `25 m/s` blast; Rivals `25` HP + `14 m/s` radial shove.
  - `tar`: Cops `20–80%` ramp slow (`tarExposure 0..3s`); Rivals `20–75%` slow (`0.65s` grace for dropper only).
- **Local Client HP Authority Sync:** Server tracks damage dealt via `player_hit` and relays to the target client (`applyDamage(dmg, true)`), while local wall crashes (`applyDamage(dmg)`) remain client-checked and trigger `player_wrecked` when `player.health <= 0`. Upon respawn (`player_respawned`), client resets `health = 100`, clears EMP/slow timers, and grants `2.5s` spawn protection.

### Security, Validation & Edge Cases
- **Spoof/Flood Guards:** Server ignores negative/non-finite coords, rejects `use_skill` spam beyond per-skill cooldown floor (`Boom >= 16s`, `Jump >= 7s`, `Time Trace >= 18s`, `Invisible >= 18s`, `Tar >= 0.15s` per drop during max `10.5s` window), and rate-limits `pvp_ram` per unordered pair `{A, B}` (`>= 700ms`).
- **Spawn Protection & Invisibility:** Neither cops nor rival PvP hazards/rams apply HP damage, bust progress, or knockback to a player with `protected === true` (`2.5s` post-respawn) or `respawning === true`.
- **Tar Puddle Memory Cap:** Server and client cap active tar puddles cleanly (`max 65`, FIFO eviction) and clear all puddles/hazards/cops when a match ends or player returns to lobby.

## Build Plan
- [x] 1. Create `src/shared/townGeometry.ts` (zero-dependency road graph, static building/monument colliders, flyover height, collision resolution, LOS, and BFS waypoint solver) and refactor `TownWorld.ts` to reuse it cleanly *(satisfies AC-2, AC-6)*
- [x] 2. Extend `src/shared/protocol.ts` with `PoliceUnitSnapshot`, updated `world_state`/`race_state` fields, and `use_skill` / `pvp_ram` / `skill_used` / `tar_spawned` / `player_hit` / `player_busted` / `police_event` messages *(satisfies AC-1, AC-2, AC-3, AC-4, AC-5)*
- [x] 3. Implement `server/policeSim.ts` and integrate it into `server/roomManager.ts`: `15s` dispatch countdown, fare-driven Heat `1..5` patrols, `42m` closest-visible targeting & lure/invisibility target switching, server item/skill/ram hit resolution, and `bustedProgress >= 100` respawn flow *(satisfies AC-1, AC-2, AC-3, AC-4, AC-5)*
- [x] 4. Update `src/entities/PoliceManager.ts`, `src/entities/RemotePlayerManager.ts`, and `src/net/MultiplayerClient.ts` for smooth synced cruiser rendering/beacons/HP bars, rival collision queries, and Phase 04 WS events *(satisfies AC-1, AC-2, AC-4, AC-6)*
- [x] 5. Integrate MP PvP collisions, EMP/puncture slow states, server-synced skills (`Boom!`, `Tar`, `Invisible`, `Jump!`, `Time Trace`), non-double-simulating item FX, `DISPATCH` / `HEAT` / `BUSTED` HUD banners, and debug telemetry across `SikeKarController.ts`, `SkillManager.ts`, `ItemManager.ts`, `UIManager.ts`, and `src/main.ts` *(satisfies AC-1..AC-6)*

## Implementation Notes
- Added procedural `playSirenChirp()` cue to `src/audio/SoundEngine.ts` for synced police dispatch & heat-up announcements.
- Exported `TownBox2D` from `src/shared/townGeometry.ts` so `TownWorld.colliders` (`AABB[]`) binds directly into `resolveTownCircleCollision` and `hasTownLineOfSight` without casts.
- Synced `race_state` every `1000ms` during the initial `15s` dispatch countdown and `250ms` whenever any player has active `bustedProgress > 0`, paired with smooth client frame interpolation on `mpDispatchMsLeft`.
- In `pvp_ram` collisions between rivals moving at high speed (`target.pose.speed >= 8`), `PoliceRoomSim` applies reciprocal head-on hit damage & recoil so faster rams remain fair without client-ID bias.

## Verification Checklist
### Build & Static Checks
- [x] `npm run build` (`tsc --noEmit && vite build`) exits cleanly with 0 TypeScript or bundle errors
- [x] `npm run build:server` (`tsc -p tsconfig.server.json && esbuild ...`) exits cleanly and emits `dist-server/index.mjs`

### System Integration & Wiring
- [x] `src/shared/townGeometry.ts` is consumed by both `src/world/TownWorld.ts` and `server/policeSim.ts` with matching road-node & collider counts
- [x] Every Phase 04 message type in `src/shared/protocol.ts` is handled symmetrically by `server/roomManager.ts`, `src/net/MultiplayerClient.ts`, and `src/main.ts`
- [x] Exiting an MP match via `BACK TO LOBBY`, `LEAVE ROOM`, or disconnect clears all police units, hazards, tar puddles, and busted banners cleanly without regressing Solo Mode

### Functional & Acceptance Checks
- [x] **AC-1:** 2-client test confirms `policeDispatchMsLeft` counts down `15s -> 0s` before Heat 1 spawns `2` patrolling cruisers, and completing a fare increments `heatLevel` (`1 -> 2`) and spawns a 3rd cruiser
- [x] **AC-2:** Luring an active chasing cruiser into a rival's `42m` radius and sending `Invisible` (via `pose.invisible = true` / `use_skill`) immediately switches `cop.targetId` to that visible rival
- [x] **AC-3:** Stalling next to a chasing cruiser drives `bustedProgress` to `100%`, triggers `player_busted` (`respawning: true`, `hasPassenger: false`), and respawns the player after `3s` with `2.5s` spawn protection while match continues
- [x] **AC-4:** High-speed `pvp_ram` between two nearby clients emits clamped `player_hit` (`8–22` DMG) & physical bounce in browser/WS tests, triggering `WRECKED` respawn at `0 HP`
- [x] **AC-5:** Triggering `use_item` (`spikes`, `barrel`, `jammer`, `firecrackers`) and `use_skill` (`boom`, `tar_drop`) damages/stuns synced cruisers and applies rival sabotage effects (`tar_spawned`, `player_hit`) across all clients
- [x] **AC-6:** Headless Chrome verification confirms synced red/slate/cyan police markers on MP minimap, visible 3D police cruisers, HUD dispatch/heat/busted overlays, 0 console/page errors, and unregressed Solo `PLAY` loop
