# 06. Bottom-Center HUD, Full Map & Item Rework

- **Date:** 2026-12-10
- **Phase:** 06 — Bottom-Center HUD, Full Map & Item Rework
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** TypeScript, Vite, Three.js, Canvas 2D, DOM/CSS HUD overlays, procedural Web Audio, Node.js + `ws` (`server/policeSim.ts`), shared pure-TS contracts (`src/shared/protocol.ts`, `src/shared/townGeometry.ts`)

## Summary
Relocate the HP bar to bottom-center (leaving clean space below it for Phase 07's Accelerate gas bar), add extra screen-edge padding to mobile skill controls, place the `"F to pickup"` / interact prompt directly above the skills cluster, and add a live north-up full-town map overlay (`M` on PC, tap `#minimap` on mobile, click anywhere to close; mute rebound to `N`). Across both Solo and Multiplayer, rework road items: remove Firecrackers completely, fix Barrel horizontal rolling/bouncing physics, rebalance EMP (`jammer`) to stun police only while disabling rival active spells for `3s`, and introduce the Rocket item (`1.5×` speed for `5s`, cannot brake/stop).

## Rationale & Trade-Offs
- **Chosen direction:** Consolidate the HP meter into a single bottom-center `#hud-bottom-center` container shared by PC and mobile; render the full-town map on a dedicated `#full-map-overlay` north-up Canvas 2D with reusable `worldToFullMap` / `fullMapToWorld` transforms (directly reusable by Phase 07 Road Blocker); orient barrels via a heading-aligned `THREE.Group` + inner horizontal cylinder (`rotation.z = Math.PI / 2`, spinning `rotation.x` by `speed / radius`) with gravity/bounce/road-hop kinematics matched on `server/policeSim.ts`; carry EMP's `3s` rival silence via optional `disableSkillSec` on `player_hit` (`damage: 0, slowSec: 0`) so existing MP hit plumbing handles it cleanly.
- **Runner-up considered:** Pausing Solo when the full map opens, keeping `20` chip damage on EMP, or hard-locking Rocket speed without drifting. Keeping the world live matches Multiplayer consistency and arcade tension; pure `3s` EMP silence (interrupting active Tar/Invisibility) cleanly separates tactical disruption from damage; forcing forward throttle while allowing steering/drifting and brief wall-bump deceleration prevents wall softlocks.
- **Trade-off accepted:** Rocket icon points to `/assets/items/rocket.webp` with graceful CSS/badge fallback until the generated `.webp` asset is added; server-side barrel physics uses a lightweight vertical bounce envelope matching client trajectories rather than full rigid-body physics.

## Requirements & Acceptance Criteria
- **AC-1 (Bottom-Center HP Bar):** The HP bar renders centered near the bottom edge on both PC and mobile (`#hud-bottom-center`), displays live HP fill and numeric value from `healthChanged`, never overlaps touch controls or the interact prompt, and reserves vertical stack structure for Phase 07's gas bar below it.
- **AC-2 (Mobile Spacing & Interact Prompt Above Skills):** On mobile (`platformMode === 'mobile'`), `.touch-right-slot` and `.touch-left-slot` have extra screen-edge breathing room (`>= 20–24px` + safe-area inset); `.hud-interact-btn` (`[F] PICKUP / DROPOFF`) renders directly above the right-side skills/item cluster on both Desktop (above `.desktop-abilities`) and Mobile (above `.mobile-ability-row`).
- **AC-3 (Live Full-Town Map & Mute Rebind):** Pressing `M` on PC or tapping `#minimap` on mobile opens `#full-map-overlay` showing the entire town grid (`[-WORLD_HALF_SIZE, +WORLD_HALF_SIZE]`) live without pausing Solo or Multiplayer, with markers for the local player (directional arrow), active fare pickup/dropoff/extraction pins, police, item crates, and visible rivals (respecting Phase 05 opponent invisibility). Clicking/tapping anywhere on the overlay (or pressing `M` / `Escape`) closes it (`Escape` closes the map first before pausing). Audio mute hotkey is rebound from `KeyM` to `KeyN` (`btn-hud-mute` title `Mute Sound (N)`).
- **AC-4 (Firecracker Removal):** `firecrackers` is completely removed from `ItemId`, `ITEMS_CATALOG`, `MpItemId`, `MP_ITEM_IDS`, `MP_ITEM_AMMO`, `HitSourceKind`, item drop tables, `ItemManager`, `server/policeSim.ts`, CSS item selectors, Guide/UI copy, and `public/assets/items/firecrackers.webp` is deleted.
- **AC-5 (Natural Rolling & Bouncing Barrel):** Deploying a Barrel releases it behind the Sike-Kar oriented horizontally perpendicular to travel direction (`THREE.Group` `rotation.y = atan2(vel.x, vel.z)`, inner cylinder `rotation.z = Math.PI / 2`) and rolls its cylinder around its horizontal axle (`rotation.x += (speed / radius) * dt`) with a natural drop arc, gravity (`-22 m/s²`), damped ground bounces, and periodic small road hops as it travels down the street (and bounces off walls/colliders) in both Solo and Multiplayer.
- **AC-6 (EMP Police-Only Stun & 3s Rival Ability Disable):** Firing EMP (`jammer`) stuns and damages Police Cars within `24m` (`4.5s` stun, `0.2×` speed, `35` dmg) as before, while in Multiplayer rival players within `24m` receive `0` damage, `0` slow, and `disableSkillSec: 3.0` (`label: 'ABILITIES DISABLED!'`). On the hit rival client, `SkillManager.disableFor(3.0, player)` immediately interrupts active `tar` or `invisible` (cleaning up stealth/tar + syncing `tar_stop`), blocks `tryActivate()` for `3.0s`, and displays a clear `JAMMED` countdown state on both Desktop `#hud-skill-slot` and Mobile `.t-skill-btn`.
- **AC-7 (Rocket Item — 1.5× Speed for 5s, No Stopping):** Collecting and using `rocket` (`ammo: 1`, icon `/assets/items/rocket.webp` with graceful fallback) activates `rocketTimer = 5.0` on `SikeKarController`: multiplies `activeMaxSpeed` by `1.5×`, forces forward throttle (`1.0`), ignores brake/reverse inputs so the player cannot stop while keeping steering and drifting active, allows brief wall-bump deceleration before re-accelerating, resets on wreck/respawn, and broadcasts rocket exhaust VFX/SFX in Multiplayer.

## Technical Design

### Files & Module Layout
- `src/types.ts` — Replace `'firecrackers'` with `'rocket'` in `ItemId` and `ITEMS_CATALOG` (icon `/assets/items/rocket.webp`, `ammo: 1`, color/description); extend HUD skill state (`HudSkillState` / `skillChanged`) with `disabledRemaining: number`.
- `src/shared/protocol.ts` — Replace `'firecrackers'` with `'rocket'` in `MpItemId`, `MP_ITEM_IDS`, `MP_ITEM_AMMO` (`rocket: 1`), `HitSourceKind`, and `rollMpItemId()`; add optional `disableSkillSec?: number` to the `player_hit` server message.
- `src/ui/UIManager.ts` — Move HP meter into unified bottom-center `#hud-bottom-center` (removing `#m-health-bar` duplication); reposition `#hud-interact-btn` above right-side skills; add `#full-map-overlay` + `#full-map-canvas` with `toggleFullMap()`, `closeFullMap()`, `isFullMapOpen()`, reusable `worldToFullMap()` / `fullMapToWorld()` helpers, and `renderFullMap(...)` called from `updateMinimap(...)` when open; wire `#minimap` click/tap to open full map and overlay click to close; update `btn-hud-mute` tooltip to `Mute Sound (N)`; render `JAMMED` lockout countdown on Desktop/Mobile skill buttons; update Guide item list (`rocket` instead of `firecrackers`, updated EMP description).
- `src/ui/TouchController.ts` — Support `JAMMED` skill disabled styling/countdown on `#joy-skill` and `#btn-skill`, and ensure mobile interact prompt aligns cleanly above `.mobile-ability-row` in both Joystick and Buttons touch schemes.
- `src/style.css` — Style `#hud-bottom-center`, extra mobile edge padding on `.touch-right-slot` & `.touch-left-slot`, `.hud-interact-btn` positioned above `.desktop-abilities` (PC) and `.mobile-ability-row` (mobile), `#full-map-overlay` & `#full-map-canvas`, `.is-jammed` skill lockout visual, replace `[data-item='firecrackers']` with `[data-item='rocket']` (including fallback badge styling if `rocket.webp` is absent).
- `src/gameplay/ItemManager.ts` — Remove `firecrackers` and `activeBarrages`; replace with `rocket` item handling (calling `player.activateRocket(5.0)` + VFX/SFX, and remote rival rocket exhaust bursts); upgrade `ActiveBarrel` to `{ group, cylinder, pos, vel, vy, hopCooldown, radius, life }` with heading-aligned horizontal rolling, drop arc, gravity bounces, and micro-hops.
- `src/physics/SikeKarController.ts` — Add `rocketTimer` (`activateRocket(duration = 5.0)`, cleared in `reset()` / wreck); when `rocketTimer > 0`, multiply `activeMaxSpeed` by `1.5`, force forward throttle (`1.0`), ignore `input.brake`, keep steering & drifting, and expose flame/boost visual state (`boostActive: this.boostTimer > 0 || this.rocketTimer > 0`).
- `src/skills/SkillManager.ts` — Add `disabledRemaining` timer + `disableFor(seconds, player)` that interrupts active `tar`/`invisible` (preserving `tar_stop` MP sync and `setStealthVisual(false)`), blocks `tryActivate()` while `disabledRemaining > 0`, ticks down in `update(dt)`, clears on `reset()` / `cancelActiveOnWreck()`, and emits `disabledRemaining` in HUD state.
- `server/policeSim.ts` — Remove `firecrackers` / `barrages` simulation; add `case 'rocket'` (broadcast via `item_use`, no server hazard entity); update `ServerBarrel` with matching drop/bounce/hop vertical envelope & speed; update `case 'jammer'` rival hit to send `damage: 0, slowSec: 0, stunSec: 0, disableSkillSec: 3.0, label: 'ABILITIES DISABLED!'`.
- `src/main.ts` — Rebind `KeyM` to toggle Full Map (when `state === 'playing'`), bind `KeyN` to `toggleMute()`, intercept `Escape` to close Full Map first if open; pass `disableSkillSec` from `onPlayerHit` to `this.skills.disableFor(...)` and skip damage/knockback/slow when `damage === 0 && slowSec === 0 && disableSkillSec > 0`; trigger rocket VFX/SFX on remote `item_use` with `itemId === 'rocket'`.
- `public/assets/items/firecrackers.webp` — Delete obsolete asset file.

### Data Model / State Shape
- **`ItemId` / `MpItemId`:** `'spikes' | 'barrel' | 'jammer' | 'rocket'` with `MP_ITEM_AMMO = { spikes: 2, barrel: 3, jammer: 1, rocket: 1 }`.
- **`player_hit` message (`src/shared/protocol.ts`):** Existing fields plus `disableSkillSec?: number` (set to `3.0` on EMP rival hit with `damage: 0, stunSec: 0, slowSec: 0`).
- **`ActiveBarrel` (`src/gameplay/ItemManager.ts`):** `{ group: THREE.Group; cylinder: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; vy: number; hopCooldown: number; radius: number; life: number }`, with matching `ServerBarrel` vertical bounce state (`vy`, `hopCooldown`) in `server/policeSim.ts`.
- **Player & Skill Timers:** `SikeKarController.rocketTimer: number` (`0` default, set to `5.0` on Rocket use, cleared on `reset()`); `SkillManager.disabledRemaining: number` (`0` default, set via `disableFor(sec, player)`, included in `skillChanged` HUD events).

### Interface Surface
- **HUD Elements:**
  - `#hud-bottom-center`: unified bottom-center wrapper containing `.hp-meter` (`#hud-health-bar`, `#hud-health-pct`) and reserving a vertical stack slot below it for Phase 07's gas bar.
  - `#hud-interact-btn`: anchored above `.desktop-abilities` (desktop) and `.mobile-ability-row` (mobile) instead of bottom-center.
  - `#full-map-overlay` + `#full-map-canvas`: north-up full-town live map toggled via `KeyM` (desktop) or tapping `#minimap` (mobile), closed on overlay click/tap, `KeyM`, or `Escape`.
  - `.skill-slot.is-jammed` / `.t-skill-btn.is-jammed`: displays lock/EMP countdown (`3.0s`) while `disabledRemaining > 0`.

### Value Sourcing & Key Invariants
- **HP Bar Value:** sourced from `healthChanged` (`health`, `maxHealth`) emitted by `SikeKarController`; invariant: single `#hud-bottom-center` meter updates on both PC and mobile.
- **Full Map Transform:** north-up linear scale mapping `[-WORLD_HALF_SIZE, +WORLD_HALF_SIZE]` onto `#full-map-canvas` inner bounds via reusable `worldToFullMap(wx, wz)` and inverse `fullMapToWorld(cx, cy)`; invariant: world stays live and invisible MP rivals (`rival.invisible === true`) remain hidden on the full map.
- **Barrel Kinematics:** spawned behind Sike-Kar at `originY + 0.85` with release `vel = -fwd * 19.5` and slight upward impulse `vy`; cylinder oriented horizontal (`rotation.z = Math.PI / 2`) inside heading-aligned group (`rotation.y = Math.atan2(vel.x, vel.z)`); angular roll `Δrx = (Math.hypot(vel.x, vel.z) / 0.55) * dt`, gravity `-22 m/s²`, ground restitution `~0.42`, and periodic small road hops when grounded.
- **EMP Rival Hit:** sourced from `server/policeSim.ts` (`case 'jammer'`): police within `24m` take `4.5s` stun + `0.2×` speed + `35` dmg; MP rivals within `24m` receive `damage: 0, slowSec: 0, stunSec: 0, disableSkillSec: 3.0`.
- **Rocket Speed & Control:** `rocketTimer = 5.0` in `SikeKarController`; multiplies `activeMaxSpeed` by `1.5×`, overrides throttle to `1.0`, ignores `input.brake` while preserving `input.steer` and `input.drift`.
- **Rocket Asset Fallback:** `/assets/items/rocket.webp` with CSS/text fallback (`[data-item='rocket']`) if the image fails to load before generation.

### Security, Validation & Edge Cases
- **Protocol Validation:** `MP_ITEM_IDS` rejects any stale `'firecrackers'` value at runtime so old/malformed packets cannot inject removed items.
- **Full Map Input Priority:** Pressing `Escape` while `#full-map-overlay` is open closes the map without toggling Pause; clicking anywhere on `#full-map-overlay` closes it cleanly without triggering mobile touch controls beneath.
- **EMP Interrupt Cleanup:** If a rival has `tar` or `invisible` active when hit by EMP, `SkillManager.disableFor(3.0, player)` resets stealth visuals (`setStealthVisual(false)`), stops tar drops (`tar_stop`), and starts cooldown cleanly before locking for `3.0s`.
- **Rocket State Safety:** Wrecking or respawning resets `rocketTimer = 0` so players do not respawn flying uncontrollably.

## Build Plan
- [x] 1. Update shared types and multiplayer protocol to replace `firecrackers` with `rocket` and add `disableSkillSec` to `player_hit` (`src/types.ts`, `src/shared/protocol.ts`). *(satisfies AC-4, AC-6, AC-7)*
- [x] 2. Relocate HP bar to `#hud-bottom-center`, add mobile screen-edge padding on `.touch-left-slot` / `.touch-right-slot`, and position `#hud-interact-btn` above the skills cluster (`src/ui/UIManager.ts`, `src/ui/TouchController.ts`, `src/style.css`). *(satisfies AC-1, AC-2)*
- [x] 3. Implement `#full-map-overlay` with north-up live town rendering and `worldToFullMap` / `fullMapToWorld` helpers, wire `M` / `#minimap` tap / click-anywhere close / `Escape` close priority, and rebind audio mute to `KeyN` (`src/ui/UIManager.ts`, `src/main.ts`, `src/style.css`). *(satisfies AC-3)*
- [x] 4. Remove all Firecracker code/assets and upgrade Barrel release orientation, horizontal rolling, gravity bounces, and small road hops across client and server (`src/gameplay/ItemManager.ts`, `server/policeSim.ts`, `src/style.css`, `src/ui/UIManager.ts`, delete `public/assets/items/firecrackers.webp`). *(satisfies AC-4, AC-5)*
- [x] 5. Wire EMP (`jammer`) police-only stun and `3s` rival ability silence (`SkillManager.disableFor`, `JAMMED` HUD badge on desktop & mobile, and `main.ts` hit handling) (`server/policeSim.ts`, `src/skills/SkillManager.ts`, `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, `src/main.ts`, `src/style.css`). *(satisfies AC-6)*
- [x] 6. Implement Rocket item (`1.5×` speed for `5s` without stopping, steering/drifting preserved, exhaust VFX/SFX, wreck reset, and MP rival visual broadcast) (`src/physics/SikeKarController.ts`, `src/gameplay/ItemManager.ts`, `server/policeSim.ts`, `src/main.ts`, `src/style.css`). *(satisfies AC-7)*

## Implementation Notes
- Optimized all 8 newly added `2048×2048 RGBA` PNG icons from `Assets/` to `256×256 RGBA` WebP (quality 88, zeroed RGB on transparent pixels): `public/assets/items/rocket.webp` (used in Phase 06) and `public/assets/skills/{road-blocker,accelerate,guardian,godlike-drifter,role-model,brute,flash}.webp` (pre-staged for Phases 07–08).
- Removed unused `SoundEngine.playFirecrackerPop()` (`src/audio/SoundEngine.ts`) and added `ItemManager.getActiveCrateMarkers()` (`src/gameplay/ItemManager.ts`) so active road crates also appear on `#full-map-overlay`.
- Used CSS custom properties (`--touch-edge-x`, `--touch-edge-r`, `--touch-edge-b`, `--touch-cluster-h`) on `body.platform-mobile` so `.hud-interact-btn` stays aligned directly above `.mobile-ability-row` across landscape and narrow viewports.

## Verification Checklist
### Build & Static Checks
- [x] `npx tsc --noEmit` passes with zero errors across client and shared modules.
- [x] `npm run build` succeeds cleanly.
- [x] Zero remaining `firecrackers` references in `src/`, `server/`, or `public/assets/items/`.

### System Integration & Wiring
- [x] `src/shared/protocol.ts`, `src/types.ts`, `server/policeSim.ts`, `src/gameplay/ItemManager.ts`, `src/skills/SkillManager.ts`, `src/ui/UIManager.ts`, and `src/main.ts` agree on `ItemId` / `MpItemId` (`spikes | barrel | jammer | rocket`) and `player_hit.disableSkillSec`.
- [x] Both Desktop (`#hud-skill-slot`) and Mobile (`#joy-skill`, `#btn-skill`) render `JAMMED` lockout countdowns and keep `#hud-interact-btn` aligned above skills.

### Functional & Acceptance Checks
- [x] **AC-1:** Inspect HUD on Desktop and Mobile — single HP bar appears at bottom-center with clear space underneath and no overlap with touch pads or interact prompt.
- [x] **AC-2:** Inspect Mobile Joystick & Buttons layouts — `.touch-right-slot` / `.touch-left-slot` have extra edge breathing room and `"F to pickup"` / interact prompt sits above the skills row when inside a fare zone.
- [x] **AC-3:** Press `M` on PC (or tap minimap on mobile) — live full-town map opens showing grid, player heading, fares, cops, crates, and visible rivals (hiding invisible MP rivals); click anywhere closes it; pressing `N` toggles mute cleanly.
- [x] **AC-4:** Confirm `public/assets/items/firecrackers.webp` is deleted, Firecracker never spawns from crates, and Guide lists Rocket instead of Firecracker.
- [x] **AC-5:** Deploy a Barrel behind a moving Sike-Kar in Solo and MP — barrel releases horizontally across the road lane, rolls smoothly around its axle, bounces, and hops gently down the street.
- [x] **AC-6:** Trigger EMP near a Police Car and an MP Rival — cop takes `4.5s` stun + `35` dmg; rival takes `0` dmg / `0` slow, loses any active Tar/Invisibility, and cannot cast their spell for `3.0s` while seeing the `JAMMED` timer.
- [x] **AC-7:** Collect and fire Rocket — speed jumps to `1.5×` for `5.0s`, braking/reversing does not stop the car, steering and drifting remain responsive, and wrecking/respawning clears the Rocket timer.
