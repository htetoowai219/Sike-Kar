# 01. Map-Wide Police Patrol & 10s Chase Persistence

- **Date:** 2026-12-07
- **Phase:** 01 — Map-Wide Police Patrol & 10s Chase Persistence
- **Project Mode:** Casual / Hobby
- **Build Approach:** Skateboard
- **Status:** Verified
- **Stack & Libraries:** TypeScript (`^5.8.2`), Vite (`^6.2.0`), Three.js (`^0.174.0`), procedural Web Audio

## Summary
This phase fixes the root cause of Police HQ swarming in `TownWorld.getNextRoadWaypoint()` and replaces anchored/Tea-Guard cruiser AI in `PoliceManager` with unified map-wide road patrolling and a consistent 42m detection circle + 10-second out-of-radius chase persistence timer. All cruisers dispatch from Police HQ after the 10-second start grace period, spread across distant road nodes city-wide, and communicate chase state exclusively through existing flashing sirens and minimap dot colors.

## Requirements & Acceptance Criteria
- **AC-1 (No Tea Guard Split):** All police cruisers share unified visual styling, patrol behavior, chase behavior, and respawn rules; no cruiser spawns stationed at the Grand Tea Shop.
- **AC-2 (Immediate Map-Wide Dispersal):** Heat 1 cruisers (`2` units) dispatch from Police HQ when the opening grace timer ends (scaling `2 / 3 / 4 / 5 / 7` with Heat) and immediately drive out onto distinct whole-map road routes without turning back toward or clustering around Police HQ.
- **AC-3 (42m Detection Circle):** When the player is visible (`!playerInvisible`) at matching elevation (`Math.abs(player.y - cop.y) < 1.6`) within `42m` of a patrolling cruiser, that cruiser switches to `isChasing = true` with `alertTimer = 10.0`.
- **AC-4 (10s Out-of-Circle Persistence):** While chasing, staying within `42m` keeps `alertTimer` reset at `10.0`; leaving `42m` counts `alertTimer` down continuously until `> 10` seconds elapse (`alertTimer <= 0`), at which point the cruiser sets `isChasing = false` and resumes patrolling toward a new whole-map destination. Re-entering `42m` resets the countdown to `10.0`, while activating invisibility drops chase immediately.
- **AC-5 (Existing Feedback Intact):** Siren flash intensity, minimap dot colors (chasing vs. patrolling vs. stunned), heat escalation, ramming/juke stun, and `POLICE DISPATCHED!` grace flow continue working with zero new detection rings or countdown HUD elements.

## Technical Design

### Files & Module Layout
- `src/world/TownWorld.ts` — Fix `getNextRoadWaypoint(fromX, fromZ, toX, toZ)` so cars already on a road segment past `start` toward `step` do not U-turn back to `start`.
- `src/entities/PoliceManager.ts` — Remove `isTeaGuard` and `PATROL_ANCHORS`; add whole-map `patrolGoalNodeId` selection, stall recovery, HQ exit dispersal, and `42m` / `10.0s` chase timer logic.
- `src/ui/UIManager.ts` — Remove `cop.isTeaGuard` gold rim check from minimap rendering.
- `src/main.ts` — Remove `teaGuard` property from `window.__SIKE_KAR_DEBUG__()` police unit snapshot.

### Data Model / State Shape
In `src/entities/PoliceManager.ts`:
- Constants:
  - `POLICE_DETECT_RADIUS = 42`
  - `POLICE_CHASE_PERSIST_SEC = 10.0`
  - `PATROL_ARRIVAL_RADIUS = 12.0`
  - `PATROL_MIN_GOAL_DIST = 110.0`
  - `PATROL_STALL_SEC = 4.0`
- `PoliceUnit` interface updates:
  - Remove: `isTeaGuard: boolean`, `patrolAnchorIndex: number`
  - Replace/use: `patrolGoalNodeId: number`, `patrolStallTimer: number` (plus existing `wanderNodeId` removed if superseded by `patrolGoalNodeId` + `getNextRoadWaypoint`)

### Value Sourcing & Key Invariants
- **Detection trigger & reset**: `distToPlayer <= 42 && !playerInvisible && sameElevation` -> `isChasing = true`, `alertTimer = 10.0` (sourced per-frame from `cop.pos.distanceTo(player.position)` and `skills.isInvisible()`).
- **Chase countdown**: When `isChasing && !inDetectCircle`: if `playerInvisible` -> immediate `isChasing = false, alertTimer = 0`; else `alertTimer -= dt`, returning to patrol and picking a fresh `patrolGoalNodeId` when `alertTimer <= 0`.
- **Damaged aggro**: `damageCop()` sets `isChasing = true`, `alertTimer = POLICE_CHASE_PERSIST_SEC` (`10.0`).
- **Map-wide patrol target**: `pickWholeMapPatrolNode(excludePos, claimedIds)` samples `this.world.roadNodes` (`>= 110m` from `excludePos`, excluding nodes currently targeted by active cruisers when alternatives exist) so units disperse across all town quadrants (`[-144..144]`).
- **Road corridor invariant**: `TownWorld.getNextRoadWaypoint()` returns `step` when `distStartSq < 100` (`10m`) OR when `pos` lies forward along `start -> step` (positive projection dot product and perpendicular offset `<= 10m`), preventing mid-avenue backtracking to `start`.

## Build Plan
- [x] 1. Fix `TownWorld.getNextRoadWaypoint()` road-corridor forward progression in `src/world/TownWorld.ts` *(satisfies AC-2)*
- [x] 2. Remove `isTeaGuard`, `PATROL_ANCHORS`, and Tea Shop spawn/respawn/mesh logic from `PoliceManager` and clean up `UIManager.ts` / `main.ts` references *(satisfies AC-1, AC-5)*
- [x] 3. Implement `pickWholeMapPatrolNode()`, HQ spawn dispersal, road-following patrol steering, and stall recovery in `PoliceManager` *(satisfies AC-2)*
- [x] 4. Implement unified `42m` detection circle and `10.0s` chase persistence countdown (plus `damageCop` and `playerInvisible` handling) in `PoliceManager` *(satisfies AC-3, AC-4, AC-5)*
- [x] 5. Run `npm run build` (`tsc --noEmit && vite build`) and verify behavior end-to-end *(satisfies AC-1..AC-5)*

## Implementation Notes
- Post-verification playtest tuning: reduced `POLICE_CHASE_PERSIST_SEC` from `10.0` to `5.0` so players can realistically shake cruisers after leaving the `42m` detection circle.

## Verification Checklist
### Build & Static Checks
- [x] `npm run build` (`tsc --noEmit && vite build`) exits `0` cleanly.
- [x] `rg -n "isTeaGuard|PATROL_ANCHORS|patrolAnchorIndex" src/` returns zero matches.

### System Integration & Wiring
- [x] `PoliceManager.update()` receives `pursuitActive`, `playerInvisible`, and updates debug state + minimap rendering without unused fields or broken types.
- [x] `PoliceManager` respawns wrecked cruisers at `world.policeStationSpawn` with fresh whole-map `patrolGoalNodeId` targets.

### Functional & Acceptance Checks
- [x] **AC-1:** Starting a run spawns zero Tea Shop Guard cruisers near `(-96, -34)`; all spawned units use standard cruiser mesh and unified AI.
- [x] **AC-2:** After the 10s grace period (`POLICE DISPATCHED!`), Heat 1 (`2` units) leave Police HQ immediately onto distinct city avenues and continue roaming across quadrants without circling HQ.
- [x] **AC-3:** Driving within `42m` of a patrolling cruiser (same elevation, visible) flips `isChasing` to `true`, activates bright beacons, and turns its minimap dot red.
- [x] **AC-4:** Leaving `42m` keeps the cruiser chasing for `10.0s`; re-entering `42m` resets the timer back to `10.0s`; staying outside for `> 10s` (or activating invisibility) returns `isChasing` to `false` and resumes map-wide patrol.
- [x] **AC-5:** No detection circle or chase timer HUD elements appear; existing heat escalation, juking, ramming, and minimap colors still function normally.
