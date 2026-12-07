# 03. Shared Fares, Respawn Loop & Match Win

- **Date:** 2026-12-07
- **Phase:** 03 — Shared Fares, Respawn Loop & Match Win
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** TypeScript (`^5.8.2`), Vite (`^6.2.0`), Three.js (`^0.174.0`), procedural Web Audio (existing client) + Node.js (`http`), `ws` (`^8.23.1`), `src/shared/protocol.ts`

## Summary
This phase turns Phase 02's free-roam multiplayer room into a complete fare-racing game loop. The hosted `RoomManager` server becomes authoritative over `2` concurrent contested passenger pickups (with consistent `192m–336m` Manhattan road distance drop-offs), all `11` shared road item crates and item activation broadcasts, a `3.0s` timed respawn loop with `2.5s` spawn protection on wreck or perimeter breach (dropping any carried passenger), live HUD scoreboard standings, and an end-of-match winner/rematch flow back into the same room lobby. Solo Mode (`PLAY`) remains completely isolated and unchanged.

## Rationale & Trade-Offs
- **Chosen direction:** Server-authoritative race state (pickups, drop-offs, crates, item ammo/FX relay, scores, respawn timers, and win detection) layered onto existing `20Hz` client-predicted Sike-Kar movement in `server/roomManager.ts`.
- **Runner-up considered:** Host-client-authoritative pickups & scores — skipped because host migration mid-race would risk dropping active pickups/scores and invites race conditions when two riders enter the same ring on the same frame.
- **Trade-off accepted:** Proximity checks (`claim_pickup`, `complete_dropoff`, `claim_crate`) validate against the player's latest `20Hz` pose with a generous latency tolerance (`~14m`) while the client checks tight visual radii (`6.0m–7.0m`); item projectile/hazard collisions against rivals and police are deferred to Phase 04 while crate ownership and item activation FX sync in Phase 03.

## Requirements & Acceptance Criteria
- **AC-1 (2 Shared Contested Pickups):** Every client in a multiplayer match sees the same `2` active golden passenger pickup zones simultaneously on the map and minimap; claiming one locks it atomically on the server, removes it for all rivals, assigns a personal jade drop-off to the carrier, and spawns a replacement shared pickup in that slot after `2.0s`.
- **AC-2 (Consistent Pickup-to-Drop-off Distance):** Every multiplayer drop-off assignment selects a landmark whose Manhattan road distance (`|dx| + |dz|`) from the pickup spot falls within a consistent `4–7` city-block band (`192m–336m`, with fallback `170m–340m`), preventing unfairly short (`54–110m`) or full-diagonal (`432m`) routes.
- **AC-3 (Shared 11 Road Item Crates & Synced Activation FX):** All `11` `ITEM_CRATE_SPOTS` spawn and respawn (`18.0s`) in sync across the room; driving over an active crate claims it server-side and grants ammo to that rider only, and pressing `Q` decrements server-validated ammo and broadcasts the deployed `spikes`, `barrel`, `jammer`, or `firecrackers` visuals/audio across all clients.
- **AC-4 (Live Scoreboard & HUD):** The multiplayer HUD displays `#hud-fare-pill`, `#hud-item-slot`, `#hud-interact-btn`, and a live `#mp-scoreboard` ranking all active players by `faresDone` (tie-breaker `score`) with color swatch, name, `(YOU)` tag, carrying indicator, and `faresDone / fareTarget`.
- **AC-5 (3.0s Timed Respawn Loop & Passenger Drop):** Wrecking (`health <= 0`) or breaching perimeter curfew (`outOfBounds`) in multiplayer triggers a `3.0s` respawn countdown overlay (`#mp-respawn-banner`), locks driving input, drops any carried passenger, and respawns the rider at a clear road intersection away from rivals with `100` HP and `2.5s` of invulnerable spawn protection.
- **AC-6 (Match Win, Forfeit & Room Lobby Rematch):** Reaching `room.fareTarget` (or being the last rider left if all rivals leave/disconnect mid-match) ends the match immediately for the room, shows a ranked `Match Over` results screen (`winner`, standings, stats), and lets players click `BACK TO LOBBY` (returning cleanly to the same room code with ready flags reset) or `LEAVE ROOM`.
- **AC-7 (Solo Mode Regression Safety):** Solo `Survival` and `Infinite` modes continue using single-pickup `ObjectiveManager`, local `ItemManager` (8 crates), and solo `gameover` rules with zero behavioral changes.

## Technical Design

### Files & Module Layout
- `src/shared/protocol.ts` *(modified)* — Export `FARE_SPOTS` (9 landmarks), `ITEM_CRATE_SPOTS` (11 spots), `MP_RESPAWN_POINTS` (clear avenue intersections), consistent route-distance helper `pickConsistentDropoffIndex()`, shared race state types (`SharedPickupSlot`, `SharedCrateSlot`, `PlayerRaceState`, `MatchStanding`, `RespawnPoint`), and Phase 03 `ClientMessage` / `ServerMessage` variants.
- `server/roomManager.ts` *(modified)* — Add per-room `MatchState` (2 pickup slots, 11 crate slots, per-member race stats & ammo, `250ms` match timer tick for cooldown respawns, `claim_pickup`, `complete_dropoff`, `claim_crate`, `use_item`, `player_wrecked`, `drift_points`, win/forfeit termination, and clean `room.phase = 'lobby'` reset on match end).
- `src/net/MultiplayerClient.ts` *(modified)* — Add typed send methods (`claimPickup`, `completeDropoff`, `claimCrate`, `useItem`, `reportWrecked`, `reportScoreDelta`) and handler callbacks for all Phase 03 `ServerMessage` types.
- `src/gameplay/ObjectiveManager.ts` *(modified)* — Add multiplayer sync API (`setMultiplayerMode`, `syncSharedPickups`, `setAssignedDropoff`, `getActiveRadarTargets`) using a 2-slot pickup mesh pool alongside the personal drop-off zone and overhead arrow, leaving Solo `reset()` / `update()` untouched.
- `src/gameplay/ItemManager.ts` *(modified)* — Expand crate pool to `11` spots, add multiplayer server-synced crate rendering (`syncSharedCrates`), `tryUseEquippedItemMp()` (sends `use_item` request), and `spawnRemoteItemFx()` so all clients render `spikes`, `barrel`, `jammer`, and `firecrackers` deployments.
- `src/physics/SikeKarController.ts` & `src/entities/SikeKarMesh.ts` *(modified)* — Support `setWreckedLocked(locked)` (halting motion/input during the `3.0s` respawn cooldown), `grantSpawnProtection(sec)` (`invulnTimer = 2.5s`), and a pulsing spawn-protection / downed visual on `SikeKarMesh` (`respawning` / `protected` pose or visual flag).
- `src/entities/RemotePlayerManager.ts` *(modified)* — Apply `respawning` / `protected` visual state from `PlayerPoseSample` / `PlayerRaceState` so downed or newly respawned rivals read clearly in 3D and on radar.
- `src/types.ts` *(modified)* — Add `RadarObjectiveMarker` array support or extend `GameOverReason` / `GameSummaryStats` with multiplayer standings & winner metadata (`mpStandings`, `mpWinnerId`, `mpTargetFares`).
- `src/ui/UIManager.ts` & `src/style.css` *(modified)* — Re-enable fare pill, item slot, and interact button in MP mode; add `#mp-scoreboard`, `#mp-respawn-banner`, multi-pin radar objective rendering, and MP `Match Over` standings + `BACK TO LOBBY` / `LEAVE ROOM` buttons in `#screen-gameover`.
- `src/main.ts` *(modified)* — Wire MP pickup/dropoff interaction (`KeyF` / mobile interact), shared crate pickup & `KeyQ` item use, `player.health <= 0` / `outOfBounds` → `3.0s` respawn loop, live scoreboard updates, drift score reporting, and `match_ended` → `BACK TO LOBBY` rematch flow.

### Data Model / State Shape

#### `src/shared/protocol.ts`
- `FareLandmark`: `{ index: number; name: string; x: number; z: number }` (`FARE_SPOTS` — the 9 existing town landmarks).
- `ITEM_CRATE_SPOTS`: `readonly [number, number][]` (the 11 existing crate coordinates).
- `MP_RESPAWN_POINTS`: avenue intersection coordinates derived from `[-96, -48, 0, 48, 96]` excluding `(0, 0)` Golden Pagoda (`24` clear central/mid-town intersections, each `yaw` facing toward town center).
- `SharedPickupSlot`: `{ slotId: 0 | 1; spotIndex: number; active: boolean }` (`active: false` during `2.0s` replacement delay).
- `SharedCrateSlot`: `{ crateId: number; x: number; z: number; itemId: MpItemId; active: boolean }`.
- `PlayerRaceState`:
  - `id: string`
  - `name: string`
  - `colorId: string`
  - `faresDone: number`
  - `score: number`
  - `hasPassenger: boolean`
  - `respawning: boolean`
  - `respawnMsLeft: number`
- `MatchStanding`: `{ id: string; name: string; colorId: string; faresDone: number; score: number; rank: number; connected: boolean }`.
- `PlayerPoseSample` *(extended)*: add optional or boolean `respawning?: boolean`, `protected?: boolean` (or keep flat fields `respawning: boolean`, `protected: boolean` initialized `false`).

### Interface Surface (WebSocket Protocol & UI)

#### New / Updated WebSocket Messages (`/ws`)
| Direction | `type` | Payload | Server Validation & Broadcast |
|---|---|---|---|
| C → S | `claim_pickup` | `{ slotId: 0 \| 1 }` | Checks `phase === 'playing'`, player not respawning, `!member.carriedFare`, slot active, and latest pose within `14m` of `FARE_SPOTS[slot.spotIndex]`. Sets slot inactive (`2.0s` respawn), assigns consistent drop-off (`192m–336m` Manhattan), sends `fare_assigned` to claimer & broadcasts `race_state`. |
| C → S | `complete_dropoff` | `{}` | Checks `phase === 'playing'`, player not respawning, `member.carriedFare !== null`, and latest pose within `15m` of assigned drop-off. Clears `carriedFare`, increments `faresDone += 1`, adds `+500` score, sends `fare_delivered`, broadcasts `race_state`; if `faresDone >= room.fareTarget`, triggers `endMatch(room, winnerId, 'target_reached')`. |
| C → S | `claim_crate` | `{ crateId: number }` | Checks `crateId` in `0..10`, crate active, player not respawning, and latest pose within `12m`. Marks crate inactive (`18.0s` respawn), sets server-side `equippedItem` & `ammo = ITEMS_CATALOG[itemId].maxAmmo`, sends `crate_granted` to claimer, broadcasts `race_state`. |
| C → S | `use_item` | `{ x: number; y: number; z: number; yaw: number }` | Checks `phase === 'playing'`, not respawning, `ammo > 0`, finite coordinates. Decrements server `ammo` (clears `equippedItem` at `0`), sends `item_inventory` to user, broadcasts `item_used { playerId, itemId, x, y, z, yaw }` to room. |
| C → S | `player_wrecked` | `{ reason: 'wrecked' \| 'out_of_bounds' \| 'busted' }` | Checks `phase === 'playing'` & not already respawning. Clears `carriedFare = null`, sets `respawningUntil = now + 3000`, broadcasts `race_state`. |
| C → S | `report_score` | `{ delta: number }` | Validates finite integer `1..1500` (drift cash-ins / props), adds to server `member.score` (throttled/clamped per tick). |
| S → C | `match_started` | `{ room, spawns, raceState }` | Extended with initial `raceState` (`2` active pickups, `11` active crates, zeroed `players` race stats) so match starts cleanly on frame 1. |
| S → C | `race_state` | `{ serverTime, pickups, crates, players: PlayerRaceState[] }` | Broadcast immediately on any pickup/dropoff/crate/wreck/respawn/leave change (and on periodic `1s` sync if needed). |
| S → C | `fare_assigned` | `{ slotId, pickupSpotIndex, dropoffSpotIndex, dropoffName, x, z, routeMeters }` | Sent directly to the claiming player. |
| S → C | `fare_delivered` | `{ faresDone, faresRequired, bonusScore }` | Sent to delivering player for audio/floating text/skill CD `-25%` reward. |
| S → C | `crate_granted` | `{ crateId, itemId, ammo, maxAmmo }` | Sent to claiming player to update local HUD item slot. |
| S → C | `item_used` | `{ playerId, itemId, x, y, z, yaw }` | Broadcast to all room members to spawn synced 3D item FX & sound. |
| S → C | `player_respawned` | `{ playerId, x, z, yaw, protectionMs }` | Broadcast when `3.0s` respawn completes; target player resets via `resetAt(x, z, yaw)` with `2.5s` spawn protection. |
| S → C | `match_ended` | `{ winnerId, reason: 'target_reached' \| 'opponents_left', fareTarget, durationSec, standings: MatchStanding[], room: RoomSnapshot }` | Server resets `room.phase = 'lobby'` and all non-host `ready = false` before broadcasting so any player clicking `BACK TO LOBBY` lands in a ready-for-rematch room immediately. |

#### UI Surfaces (`UIManager`)
1. **In-Match MP HUD (`sessionMode === 'multiplayer'`):**
   - Re-enable `#hud-fare-pill` (shows `CONTESTED PICKUPS (2)` or `DROP AT <LANDMARK>`), `#hud-item-slot`, and `#hud-interact-btn` (`F` / touch button).
   - Add `#mp-scoreboard` (compact panel under top-left HUD): sorted player rows with color dot, name, passenger icon (`●` gold when carrying), and `faresDone / fareTarget` (highlighting leader & `(YOU)`).
   - Add `#mp-respawn-banner` (centered overlay banner during `3.0s` cooldown): shows `WRECKED — RESPAWNING IN 2.8s` (or `CURFEW BREACH — RESPAWNING IN ...`).
   - Minimap (`drawCenteredRadar`): renders all active shared pickup pins (`drawPersonPin`) when not carrying a passenger, or the personal drop-off flag (`drawFlagPin`) when carrying, alongside rival chevrons.
2. **Match Over Screen (`#screen-gameover` in MP mode):**
   - Headline: `YOU WIN!` (jade/gold win styling) or `<WINNER NAME> WINS!` (with kicker `RACE COMPLETE · TARGET ${fareTarget} FARES` or `FORFEIT WIN · RIVALS LEFT`).
   - Standings list (`#go-mp-standings`): ranked rows `#1..#4` with color chip, name, `faresDone / fareTarget`, and `score`.
   - Actions: `BACK TO LOBBY` (transitions to `'mp_lobby'` with latest `room` snapshot) and `LEAVE ROOM` (calls `leaveMultiplayerRoom()`).

### Value Sourcing & Key Invariants
- **Shared Pickup Selection:** Server picks `spotIndex` from `FARE_SPOTS` (`0..8`) excluding the other active pickup slot and excluding spots within `65m` of the claiming player when replacing a claimed pickup; initial 2 slots at `match_started` pick 2 distinct spots `>= 95m` apart and `>= 65m` from spawn `(0, 38)`.
- **Consistent Drop-Off Distance Invariant:** Given `pickup = FARE_SPOTS[pickupIndex]`, server filters `FARE_SPOTS` where `manhattan = Math.abs(s.x - pickup.x) + Math.abs(s.z - pickup.z)` satisfies `192 <= manhattan <= 336` (fallback `170 <= manhattan <= 340` if empty), guaranteeing every fare in the match spans `4–7` town blocks.
- **Respawn Safe Spot Invariant:** Server selects from `MP_RESPAWN_POINTS` maximizing minimum distance to active (non-respawning) players' latest poses (preferring `>= 28m`), falling back to random clear avenue intersection.
- **Spawn Protection Invariant:** After `player_respawned`, local `SikeKarController.invulnTimer` is set to `2.5s` (ignoring collision/crash damage while flashing translucently); driving input is zeroed while `respawning === true`.
- **Rematch State Reset Invariant:** On `match_ended`, server immediately clears `room.matchState`, sets `room.phase = 'lobby'`, and sets `member.state.ready = false` for all members, sending the refreshed `room` inside `match_ended` so clients returning to `#screen-mp-lobby` never see stale `'playing'` locks.
- **Solo Isolation Invariant:** `ObjectiveManager` and `ItemManager` branch explicitly on MP vs Solo mode (`setMultiplayerMode(true/false)`), leaving Solo `startGame()` timers, 1-passenger `ObjectiveManager`, 8-crate `ItemManager`, and Solo `triggerGameOver` untouched.

### Security, Validation & Edge Cases
- **Server Authority & Race Conditions:** Two players pressing `F` or driving over the same crate on the same tick resolve atomically in single-threaded Node event loop (`slot.active` / `crate.active` flipped on first valid message; second caller gets a no-op / popup `ALREADY CLAIMED!`).
- **Mid-Match Disconnects:** If a player carrying a fare disconnects, their `carriedFare` is simply discarded (replacement pickup already spawned when they picked it up). If active room members drop to `< 2` during `'playing'`, server ends the match via `match_ended` with `reason: 'opponents_left'` for the remaining rider.
- **Input & Payload Clamping:** Validate `slotId ∈ {0, 1}`, `crateId ∈ 0..10`, finite pose/item coordinates within `PROTOCOL_WORLD_HALF_SIZE + 20`, and clamp `report_score` deltas.

## Build Plan
- [x] 1. Export shared `FARE_SPOTS`, `ITEM_CRATE_SPOTS`, `MP_RESPAWN_POINTS`, `pickConsistentDropoffIndex()`, and Phase 03 WS message & race-state types in `src/shared/protocol.ts` *(satisfies AC-1, AC-2, AC-3, AC-5, AC-6)*
- [x] 2. Implement authoritative `MatchState` in `server/roomManager.ts` (2 shared pickups with `2.0s` respawn, consistent `192m–336m` drop-offs, 11 shared crates with `18.0s` respawn, server-validated `use_item` relay, `3.0s` respawn timer + passenger drop, live `race_state` broadcasts, and `match_ended` → `'lobby'` rematch reset) *(satisfies AC-1, AC-2, AC-3, AC-4, AC-5, AC-6)*
- [x] 3. Add Phase 03 protocol helpers/events to `src/net/MultiplayerClient.ts` and update `ObjectiveManager.ts` (2-slot shared pickups + personal drop-off) & `ItemManager.ts` (11 synced crates + remote item FX spawning) while preserving Solo behavior *(satisfies AC-1, AC-3, AC-7)*
- [x] 4. Add wrecked input lock + `2.5s` spawn protection visual pulse to `SikeKarController.ts`, `SikeKarMesh.ts`, and `RemotePlayerManager.ts` *(satisfies AC-5)*
- [x] 5. Update `UIManager.ts`, `src/style.css`, and `src/types.ts` with MP HUD fare/item/interact visibility, `#mp-scoreboard`, `#mp-respawn-banner`, multi-pickup radar pins, and MP `Match Over` standings + `BACK TO LOBBY` / `LEAVE ROOM` controls *(satisfies AC-4, AC-5, AC-6)*
- [x] 6. Wire the full Phase 03 multiplayer race loop in `src/main.ts` (contested pickups/drop-offs, crate claims & `Q` item relay, `health <= 0` / `outOfBounds` → `3.0s` respawn flow, drift score sync, `match_ended` & `BACK TO LOBBY` rematch, Solo regression check) *(satisfies AC-1..AC-7)*

## Implementation Notes
- Unified local Solo/MP and remote item deployment in `ItemManager` via `spawnItemDeployment()` and `ActiveFirecrackerBarrage` so synced remote firecracker barrages trail behind the throwing rider's live interpolated pose.
- Added `RadarObjectiveMarker` and `'mp_match_over'` to `src/types.ts` so `UIManager.drawCenteredRadar()` renders both Solo single-objective pins and MP dual shared pickup pins through one path.

## Verification Checklist
### Build & Static Checks
- [x] `npm run build` (`tsc --noEmit && vite build`) passes with zero errors
- [x] `npm run build:server` (`tsc -p tsconfig.server.json` + esbuild bundle) passes with zero errors

### System Integration & Wiring
- [x] `src/shared/protocol.ts` is the single source of truth for `FARE_SPOTS`, `ITEM_CRATE_SPOTS`, `MP_RESPAWN_POINTS`, and Phase 03 WS message schemas across `server/roomManager.ts` and client modules
- [x] Solo `PLAY` mode runs `ObjectiveManager`, `ItemManager`, `PoliceManager`, and `triggerGameOver` identically to pre-Phase 03 behavior

### Functional & Acceptance Checks
- [x] **AC-1 (Contested Pickups):** In a 2-client match, both clients display the exact same 2 pickup markers; Player A pressing `F` in one zone removes it for Player B, gives Player A a drop-off beacon, and spawns a 2nd shared pickup ~2s later
- [x] **AC-2 (Consistent Drop-Offs):** Multiple sequential pickup→dropoff assignments in MP all satisfy `192m <= |dx| + |dz| <= 336m` (4–7 blocks)
- [x] **AC-3 (Shared Crates & Synced Item FX):** All 11 road crates appear on both clients; Player A driving over a crate removes it for both clients for `18s` and grants ammo; Player A pressing `Q` spawns visible item FX (`spikes`/`barrel`/`jammer`/`firecrackers`) on Player B's screen
- [x] **AC-4 (Live Scoreboard):** Completing a fare updates `faresDone / fareTarget` and player ranking on `#mp-scoreboard` across all connected clients
- [x] **AC-5 (3.0s Respawn Loop):** Reducing local HP to `0` (or triggering perimeter curfew) while carrying a passenger drops the passenger, locks controls with `#mp-respawn-banner` for `3.0s`, and respawns at a clear road intersection with `100` HP and `2.5s` spawn protection
- [x] **AC-6 (Match Win & Rematch):** First player to reach `fareTarget` (or last remaining player on rival disconnect) shows `Match Over` ranked standings on all clients; clicking `BACK TO LOBBY` returns cleanly to `#screen-mp-lobby` ready for another `START MATCH`
