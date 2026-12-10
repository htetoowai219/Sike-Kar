# 07. Road Blocker & Hold-to-Accelerate Spells

- **Date:** 2026-12-10
- **Phase:** 07 — Road Blocker & Hold-to-Accelerate Spells
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** TypeScript, Vite, Three.js, Canvas 2D, DOM/CSS HUD overlays, procedural Web Audio, Node.js + `ws` (`server/roomManager.ts`, `server/policeSim.ts`), shared pure-TS modules (`src/shared/protocol.ts`, `src/shared/townGeometry.ts`)

## Summary
Add two net-new Active Spells to both Solo and Multiplayer: **Road Blocker** (`25s` cooldown; casting opens the live Full Map in target-and-confirm mode to snap and drop a synced `5.0s` jump-proof barrier across any avenue lane) and **Accelerate** (press-and-hold skill like Drift for `1.5×` speed that stacks with Rocket up to `2.25×`, draining gas over `10.0s`, waiting `5.0s` idle before recovering over `20.0s`, and rendering a dedicated Gas Bar beneath the bottom-center HP bar only for Accelerate users).

## Rationale & Trade-Offs
- **Chosen direction:** Share a pure-math `snapWorldPointToRoadBlocker(wx, wz)` helper in `src/shared/townGeometry.ts` so client preview/placement and server validation produce the exact same `14.4m × 2.4m × 12m` barrier `TownAABB`. Feeding active barriers directly into `resolveCircleCollision()` / `resolveTownCircleCollision()` (which ignores `yHeight`, unlike Toll Gates) guarantees barriers are un-jumpable by Jump/ramps, deal normal wall-slam damage, trigger Cop Juke, and bounce Rolling Barrels on both client and server. Adding velocity-scaled horizontal collision micro-substepping in `SikeKarController` prevents wall/barrier tunneling at `2.25×` (Rocket + Accelerate) speeds.
- **Runner-up considered:** One-tap instant placement on the Full Map without confirmation, or capping Accelerate + Rocket at `1.5×`. A two-step **select → confirm** flow on `#full-map-overlay` prevents accidental mis-clicks on touchscreens while letting players reposition before committing, and allowing Rocket + Accelerate stacking (`2.25×`) preserves full arcade chaos safely thanks to `2.4m` barrier thickness and collision substepping.
- **Trade-off accepted:** Road Blocker snaps to the main avenue grid (`AVENUE_COORDS`, excluding the central Pagoda plaza and deep off-road blocks) rather than arbitrary alley/off-road angles; police pathfinding nodes stay static so chasing cops realistically slam into newly placed barriers (triggering jukes) or reroute once line-of-sight breaks.

## Requirements & Acceptance Criteria
- **AC-1 (Roster & Lobby Integration):** `'road_blocker'` and `'accelerate'` appear selectable in Solo Setup, Multiplayer Lobby, and Street Manual Guide with pre-staged icons (`/assets/skills/road-blocker.webp`, `/assets/skills/accelerate.webp`), responsive 7-skill grid layout on desktop and mobile landscape, and validated `MpSkillId` round-trip sync on the server.
- **AC-2 (Road Blocker Target & Confirm Flow):** Casting Road Blocker (`E` / Skill button) when ready and not EMP-jammed opens `#full-map-overlay` in Target Mode without pausing Solo or MP and without starting cooldown. Clicking/tapping a valid avenue segment places/moves a pulsing snapped barrier preview and enables the bottom confirm bar (`PLACE BARRIER [ENTER]` / `CANCEL [ESC]`); clicking deep off-road/Pagoda shows an inline hint instead of casting; canceling (`CANCEL`, `Esc`, `M`, backdrop click, or EMP/wreck/pause interrupt) closes Target Mode with zero cooldown spent.
- **AC-3 (Synced 5s Jump-Proof Road Blocker & Wall Physics):** Confirming Road Blocker starts a `25.0s` cooldown (still reduced by Fare `-25%` and Laphet Yay `-40%`), spawns a tall `5.0s` 3D chevron barrier (`14.4m` wide across the lane, `2.4m` deep, un-jumpable at any airborne height) on both local client and all MP clients via `road_blocker_spawned`, displays live barrier bars on both the rotating minimap and full map, deals standard solid-wall impact damage to slamming Sike-Kars, blocks/jukes chasing police on client and server, bounces Rolling Barrels, and despawns cleanly after `5.0s`.
- **AC-4 (Hold-to-Accelerate Input & Gas Mechanics):** Holding the Skill input (`KeyE`, desktop `#hud-skill-slot` pointer hold, gamepad skill button, or mobile `#joy-skill` / `#btn-skill` pointer hold) while Accelerate is equipped, gas `> 0`, and not EMP-jammed or wrecked grants `1.5×` max speed (stacking multiplicatively with Rocket up to `2.25×` without wall/barrier tunneling), preserves steering/drifting/braking, broadcasts turbo visual state (`boostActive`) in MP, drains full gas over `10.0s` (`10%/s`), waits `5.0s` idle after release/depletion, and recharges full gas over `20.0s` (`5%/s`). Fare drop-offs (`+25%`) and Laphet Yay (`+40%`) refill gas and clear idle delay.
- **AC-5 (Conditional Bottom-Center Gas Bar & EMP Lockout):** `#hud-gas-meter` renders inside `#hud-bottom-center` directly beneath `.hp-meter` **only** when `selectedSkill === 'accelerate'` (hidden for all other 6 skills), clearly displaying fill level and burning / idle-wait / recharging / low / jammed states on both PC and mobile. Being hit by rival EMP (`3.0s` disable) immediately cuts active Accelerate boost (or closes open Road Blocker Target Mode without burning CD) and blocks skill activation/hold until `disabledRemaining === 0`.

## Technical Design

### Files & Module Layout
- `src/types.ts` — Add `'road_blocker' | 'accelerate'` to `SkillId` & `SKILLS_CATALOG`; add `skillHeld: boolean` to `InputState`; extend `SkillHudState` with `isHoldSkill`, `gasLevel`, `gasIdleRemaining`, `isAccelerating`, and `targetingActive`.
- `src/shared/townGeometry.ts` — Export `RoadBlockerSpanAxis`, `RoadBlockerPlacement`, barrier dimension/duration constants (`ROAD_BLOCKER_HALF_SPAN = 7.2`, `ROAD_BLOCKER_HALF_THICKNESS = 1.2`, `ROAD_BLOCKER_HEIGHT = 12.0`, `ROAD_BLOCKER_DURATION_SEC = 5.0`), and pure-math `snapWorldPointToRoadBlocker(wx, wz, maxSnapDist = 20)` + `buildRoadBlockerAABB(x, z, spanAxis)`.
- `src/shared/protocol.ts` — Add `'road_blocker' | 'accelerate'` to `MpSkillId` / `MP_SKILL_IDS`, `'road_blocker'` to `MpSkillAction` / `MP_SKILL_ACTIONS`, and `road_blocker_spawned` (`ownerId`, `x`, `z`, `spanAxis`, `durationSec`) to `ServerMessage`.
- `src/world/TownWorld.ts` — Manage `activeRoadBlockers` (`spawnRoadBlocker`, timed update/flash/fade/removal, `resetDynamicState` cleanup, `getActiveRoadBlockers` for radar/map), build tall un-jumpable 3D chevron barrier + flashing beacons (grounded on `getSurfaceHeight`, spanning up to `surfaceY + 5.8m`), and include active barrier AABBs in `resolveCircleCollision()` and `hasLineOfSight()`.
- `server/policeSim.ts` — Store `roadBlockers: ServerRoadBlocker[]`, validate `'road_blocker'` in `handleSkillAction` using `snapWorldPointToRoadBlocker` (with anti-spam floor `6000ms`), emit `cb.onRoadBlockerSpawned(...)`, tick expiration in `stepHazards`, and include active barrier AABBs in police and barrel `resolveTownCircleCollision` & `hasTownLineOfSight`.
- `server/roomManager.ts` — Wire `onRoadBlockerSpawned` callback to broadcast `road_blocker_spawned` to all room members; avoid echoing redundant `skill_used` for `road_blocker` (mirroring `tar_drop` / `tar_spawned` pattern) or handle cleanly without duplicate spawns.
- `src/net/MultiplayerClient.ts` — Add `onRoadBlockerSpawned` handler to `MultiplayerClientHandlers` and dispatch `msg.type === 'road_blocker_spawned'`.
- `src/skills/SkillManager.ts` — Add `road_blocker` (`25.0s` CD, target-mode callback, `confirmRoadBlocker(...)`, `cancelRoadBlockerTargeting()`) and `accelerate` (`gasLevel` `0..1`, `gasIdleRemaining` `0..5s`, `isAccelerating`, `10s` drain / `5s` idle / `20s` recharge, EMP cut/lock, Fare/Laphet Yay gas refill in `reduceCooldownByFraction`, reset on match start/respawn).
- `src/physics/SikeKarController.ts` — Add `accelerateActive` state (`setAccelerateActive(active: boolean)`, cleared on `reset()` and `setWreckedLocked(true)`), apply `1.5×` speed multiplier (stacking multiplicatively with Rocket `1.5×` up to `2.25×`) and `1.55×` forward accel (auto-forward throttle when holding Accelerate unless braking, preserving full steering/drifting/braking), include `this.accelerateActive` in `boostActive`, and add horizontal collision micro-substepping (`maxStep = 0.9m`, up to 4 substeps) + updated wall-graze speed clamp.
- `src/ui/TouchController.ts` — Track held pointer IDs on `#joy-skill` and `#btn-skill` (`skillPointers: Set<number>` with `setPointerCapture`), expose `skillHeld: boolean` in `TouchInputSnapshot`, and render Accelerate active/empty/jammed button states cleanly.
- `src/ui/UIManager.ts` —
  - Extend `#full-map-overlay` with mode `'view' | 'road_blocker'`: `openFullMapForRoadBlocker()`, `isRoadBlockerTargetMode()`, `closeFullMap()` (resets mode & pending preview), canvas pointer hover/tap snapping via `fullMapToWorld` + `snapWorldPointToRoadBlocker`, pulsing preview + confirm bar (`PLACE BARRIER [ENTER]` + `CANCEL [ESC]` + invalid-tap feedback), and active Road Blocker bars drawn on both minimap and full map.
  - Track pointer hold on `#hud-skill-slot` for desktop mouse hold of Accelerate (`isDesktopSkillHeld()`).
  - Add `#hud-gas-meter` (`#hud-gas-bar`, `#hud-gas-pct`, `#hud-gas-state`) inside `#hud-bottom-center` below `.hp-meter`, toggling `.hidden` strictly on `skill.skillId === 'accelerate'`.
- `src/style.css` — Style `#hud-gas-meter` (desktop, mobile landscape, narrow viewports, burning/idle/recharging/low/jammed states), `#full-map-overlay.is-target-mode` & `.full-map-confirm-bar`, `[data-skill='road_blocker']` and `[data-skill='accelerate']` accents, and responsive 7-skill `.skill-pick-grid` & `.mp-skill-grid`.
- `src/main.ts` — Wire `skillHeld` sampling (`KeyE`, desktop slot hold, gamepad, touch), `Enter` confirm & `Esc`/`M` cancel while Road Blocker target mode is open, `onConfirmRoadBlocker` / `onCancelRoadBlocker` UI actions, `onRoadBlockerSpawned` MP handler (skipping local owner duplicate spawn), `player.setAccelerateActive(...)`, and Accelerate turbo exhaust VFX/SFX feedback.

### Data Model / State Shape
- **`SkillId` / `MpSkillId`:** `'boom' | 'jump' | 'time_trace' | 'tar' | 'invisible' | 'road_blocker' | 'accelerate'`
- **`MpSkillAction`:** existing 7 actions + `'road_blocker'`
- **`road_blocker_spawned` (`ServerMessage`):**
  - `{ type: 'road_blocker_spawned'; ownerId: string; x: number; z: number; spanAxis: 'x' | 'z'; durationSec: number }`
- **`RoadBlockerPlacement` (`src/shared/townGeometry.ts`):**
  - `{ x: number; z: number; spanAxis: 'x' | 'z'; aabb: TownAABB }`
- **`SkillHudState` additions (`src/types.ts`):**
  - `isHoldSkill: boolean` (`true` for `'accelerate'`)
  - `gasLevel: number` (`0..1`, `1` default)
  - `gasIdleRemaining: number` (`0..5`, seconds left before recharge starts)
  - `isAccelerating: boolean`
  - `targetingActive: boolean` (`true` while Road Blocker full-map target mode is open)

### Interface Surface
- **Full Map Target Mode (`#full-map-overlay.is-target-mode`):**
  - Header title: `ROAD BLOCKER — SELECT ROAD` · hint: `TAP ROAD TO AIM · CONFIRM TO PLACE · ESC TO CANCEL`.
  - Canvas interaction: hover shows ghost snap preview (PC); click/tap snaps via `snapWorldPointToRoadBlocker` and locks/moves pulsing crimson/gold preview; tapping off-road displays inline warning (`CLICK CLOSER TO A ROAD`) without closing.
  - Bottom action bar (`.full-map-confirm-bar`): `PLACE BARRIER` button (disabled until a valid road spot is selected; also triggered by `Enter`), `CANCEL` button (also triggered by `Esc`, `M`, or clicking backdrop outside `.full-map-card`).
  - Normal `view` mode (`M` / tap `#minimap`) stays click-anywhere-to-close with `.full-map-confirm-bar` hidden.
- **Bottom-Center Gas Bar (`#hud-gas-meter` inside `#hud-bottom-center`):**
  - Hidden for all skills except `accelerate`.
  - Displays `GAS` label, bar track/fill (`0%–100%`), and compact status/percentage (`100%`, `BOOST`, `WAIT 4s`, `REFILL`, `EMPTY`, or `JAMMED`).

### Value Sourcing & Key Invariants
- **Road Blocker Snap Coordinates & AABB:** sourced from `snapWorldPointToRoadBlocker(wx, wz)` in `src/shared/townGeometry.ts`; invariant: both client and server produce identical `14.4m × 2.4m × 12m` `TownAABB` on an `AVENUE_COORDS` lane (`±196m` bounds, outside Pagoda radius `19.2m`).
- **Road Blocker Jump-Proof Invariant:** active barrier AABBs are resolved inside `resolveCircleCollision()` / `resolveTownCircleCollision()`, which runs unconditionally without `yHeight` filtering; invariant: neither Jump skill nor Ramps can pass over a Road Blocker.
- **Road Blocker Cooldown & Duration:** `cooldown = 25.0s` (only started upon confirmation, reduced by Fare `-25%` & Laphet Yay `-40%`), `duration = 5.0s`; canceling Target Mode never triggers cooldown.
- **Accelerate Gas Formula:** sourced from `SkillManager` (`gasLevel` in `[0, 1]`, `gasIdleRemaining` in `[0, 5]`):
  - Draining: `gasLevel = max(0, gasLevel - dt / 10.0)`, `gasIdleRemaining = 5.0`
  - Idle wait: when not draining and `gasLevel < 1` and `gasIdleRemaining > 0`, `gasIdleRemaining = max(0, gasIdleRemaining - dt)`
  - Recharging: when not draining and `gasLevel < 1` and `gasIdleRemaining === 0`, `gasLevel = min(1, gasLevel + dt / 20.0)`
  - Refill bonus: Fare (`+0.25`) / Laphet Yay (`+0.40`) adds to `gasLevel` (clamped `<= 1`) and resets `gasIdleRemaining = 0`.
- **Accelerate Speed & Anti-Tunneling:** `activeMaxSpeed` multiplies by `1.5` when `accelerateActive` and `1.5` when `rocketTimer > 0` (up to `2.25×` combined); `SikeKarController.update` substeps horizontal movement + `resolveCircleCollision` whenever `hypot(vx, vz) * dt > 0.9` so high-speed vehicles never tunnel through `2.4m` barriers or buildings.
- **Gas Bar Visibility Invariant:** `#hud-gas-meter` is visible **strictly** when `skillId === 'accelerate'` and hidden for all other skills on both Solo and MP.

### Security, Validation & Edge Cases
- **Server Validation:** `PoliceRoomSim.handleSkillAction` validates `'road_blocker'` via `snapWorldPointToRoadBlocker(x, z)` (rejecting out-of-bounds, off-road, or Pagoda-center placements), rejects respawning players, enforces a `6000ms` server-side anti-spam floor, and caps active room blockers (e.g. max 8 concurrent).
- **Target Mode Interrupt Safety:** EMP hit (`disableFor`), wreck/bust (`cancelActiveOnWreck`), pause, or gameover while Road Blocker Target Mode is open immediately closes Target Mode without burning cooldown.
- **Duplicate Spawn Prevention in MP:** Local caster spawns the Road Blocker immediately on confirm for zero-latency feedback; `onRoadBlockerSpawned` skips spawning a duplicate when `msg.ownerId === localPlayerId`.
- **Pointer Release Safety for Hold-to-Accelerate:** `window.blur`, visibility loss, `pointercancel`, `TouchController.reset()`, EMP jam, or wreck lock immediately clears `skillHeld` / `accelerateActive` so Boost never sticks on.

## Build Plan
- [x] 1. Extend shared types, multiplayer protocol (`MpSkillId`, `MpSkillAction`, `road_blocker_spawned`), and pure-math `snapWorldPointToRoadBlocker` / `buildRoadBlockerAABB` helpers (`src/types.ts`, `src/shared/protocol.ts`, `src/shared/townGeometry.ts`). *(satisfies AC-1, AC-2, AC-3)*
- [x] 2. Implement jump-proof 3D Road Blockers in `TownWorld` (mesh, beacons, collision, LOS, radar markers) and server-authoritative `5.0s` barriers + sync across `server/policeSim.ts`, `server/roomManager.ts`, and `src/net/MultiplayerClient.ts`. *(satisfies AC-3)*
- [x] 3. Add `#full-map-overlay` Road Blocker target-and-confirm mode (hover/tap snap preview, `PLACE BARRIER` / `CANCEL` bar, invalid-tap hint, live barrier rendering on radar & full map) and wire `road_blocker` (`25s` CD, safe cancel/interrupt) across `SkillManager`, `UIManager`, `main.ts`, and `style.css`. *(satisfies AC-2, AC-3, AC-5)*
- [x] 4. Add continuous `skillHeld` plumbing (keyboard `KeyE`, desktop HUD slot hold, gamepad, `TouchController` pointer set) and implement `accelerate` gas state machine (`10s` drain / `5s` idle / `20s` recharge, EMP cut/lock, Fare/Laphet gas refill) in `SkillManager`, `TouchController`, `UIManager`, and `main.ts`. *(satisfies AC-4, AC-5)*
- [x] 5. Wire `SikeKarController` `1.5×` Accelerate speed boost (stacking with Rocket up to `2.25×` with collision micro-substepping) and build the conditional bottom-center `#hud-gas-meter` below the HP bar (`SikeKarController.ts`, `UIManager.ts`, `style.css`, `main.ts`). *(satisfies AC-4, AC-5)*
- [x] 6. Update Solo Setup, MP Lobby, and Street Manual Guide skill grid layouts & `[data-skill]` accent tokens for all 7 active skills (`src/ui/UIManager.ts`, `src/style.css`). *(satisfies AC-1)*

## Implementation Notes
None — built strictly per plan.

## Verification Checklist
### Build & Static Checks
- [x] `npx tsc --noEmit` passes with zero errors.
- [x] `npx tsc -p tsconfig.server.json --noEmit` passes with zero errors.
- [x] `npm run build` succeeds cleanly.

### System Integration & Wiring
- [x] `src/types.ts`, `src/shared/protocol.ts`, `src/shared/townGeometry.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/net/MultiplayerClient.ts`, `src/world/TownWorld.ts`, `src/skills/SkillManager.ts`, `src/physics/SikeKarController.ts`, `src/ui/TouchController.ts`, `src/ui/UIManager.ts`, and `src/main.ts` agree on all 7 `SkillId` / `MpSkillId` values, `road_blocker_spawned` messages, and `skillHeld` / `SkillHudState` contracts with zero orphaned handlers.
- [x] Both PC (`KeyE`, `#hud-skill-slot`, `#full-map-overlay`) and Mobile (`#joy-skill`, `#btn-skill`, touch map tap + confirm) support Road Blocker target-confirm and Hold-to-Accelerate without stuck inputs or HUD overlap.

### Functional & Acceptance Checks
- [x] **AC-1:** Open Solo Setup, MP Lobby, and Street Manual Guide on desktop and mobile landscape — all 7 skills (including Road Blocker and Accelerate with their WebP icons) render cleanly, select properly, and sync in MP Lobby.
- [x] **AC-2:** Equip Road Blocker and press `E` (or tap Skill) — live Full Map opens in Target Mode; tapping off-road shows a hint; tapping an avenue places a pulsing snapped preview; tapping another road repositions it; pressing `Esc` / `CANCEL` closes with `0s` cooldown spent; normal `M` / minimap tap still closes on click-anywhere.
- [x] **AC-3:** Confirm a Road Blocker placement (`PLACE BARRIER` / `Enter`) in Solo and MP — `25s` cooldown starts, a tall `5.0s` barrier spawns across the lane on all clients and appears on minimap + full map, Jump skill and ramps cannot vault over it, high-speed slams deal wall damage, chasing police collide/juke against it, and it despawns after `5.0s`.
- [x] **AC-4:** Equip Accelerate and hold Skill — speed surges `1.5×` (and stacks with Rocket up to `2.25×` without tunneling through walls/barriers) while steering/drifting/braking remain responsive; full continuous hold empties gas in `10.0s`; releasing waits `5.0s` idle then recharges to full in `20.0s`; Fare/Laphet Yay refills gas.
- [x] **AC-5:** Verify `#hud-gas-meter` sits directly below `.hp-meter` in `#hud-bottom-center` **only** when Accelerate is equipped (hidden for Boom, Jump, Time Trace, Tar, Invisible, Road Blocker); hit an Accelerate or targeting Road Blocker rival with EMP in MP — Accelerate cuts immediately and locks for `3.0s`, and open Road Blocker Target Mode closes cleanly without spending cooldown.
