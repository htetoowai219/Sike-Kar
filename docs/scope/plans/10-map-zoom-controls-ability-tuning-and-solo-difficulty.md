# 10. Map Zoom, Controls, Ability Tuning & Solo Difficulty

- **Date:** 2026-12-10
- **Phase:** 10 — Map Zoom, Controls, Ability Tuning & Solo Difficulty
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** Existing TypeScript, Vite, Three.js, procedural Web Audio client; Node.js HTTP + `ws` WebSockets server; shared TS modules (`src/shared/protocol.ts`, `src/shared/townGeometry.ts`). No new dependencies.

## Summary
Upgrades full-map navigation, PC and mobile controls, ability balance, and Solo replayability in a single cohesive pass. Adds Canvas-2D zoom (`1.0×–3.2×`) and pan to the Full Map while removing the `"YANGON STREET GRID"` header, adds PC right-click drift, overhauls Road Blocker targeting (player-centered auto-zoom, mobile instant-close fix, double-click/double-tap quick-place, and PC `Space` confirm), and replaces corner `A`/`P` badges with distinct Active vs. Passive border colors. Tunes **Apex Drifter** to hold `2` charges across all three drift tiers (`3s / 5s / 8s` boost with `5s / 10s / 15s` sequential cooldowns) and reworks **Accelerate** into **"Accelerate and Drift"** (active during drifts). Finally, suppresses mobile long-press browser image menus on all hold buttons, relocates mobile Bell & Rear View controls between the left touch controls and HP bar, and adds Solo **Easy** (`3` lives), **Normal** (`2` lives), and **Hard** (`1` life) difficulties with multiplayer-style `3.0s` respawn while lives remain.

## Rationale & Trade-Offs
- **Chosen direction:** Render the Full Map viewport camera transform (`mapZoom`, `mapCenterX`, `mapCenterZ`) directly inside Canvas 2D coordinate projection helpers (`worldToFullMap` / `fullMapToWorld`), manage Apex Drifter's tiered charges with a sequential FIFO cooldown queue in `SkillManager`, guard Road Blocker backdrop dismissal via backdrop-originated `pointerdown` + `250ms` open-debounce, and reuse `MP_RESPAWN_SPOTS` + the shared respawn banner for Solo extra lives.
- **Runner-up considered:** CSS `transform: scale()` on the `<canvas>` (causes blurry vector roads/icons and complicates hit-testing) or parallel independent timers per Apex Drifter slot.
- **Trade-off accepted:** Keeps crisp vector/canvas rendering at every zoom level, avoids extra server-only state duplication, and keeps charge recharging sequential and readable.

## Requirements & Acceptance Criteria
- **AC-1 (Zoomable/Pannable Full Map & Clean Header):** Opening the full map does not display `"YANGON STREET GRID"`. Players can zoom (`1.0×–3.2×`) via mouse scroll wheel on PC (anchored toward cursor) and 2-finger pinch on mobile, and drag to pan while zoomed. In View mode, clicking/tapping the backdrop outside the map card, clicking the compact `×` close button, or pressing `M` / `Esc` closes the map while leaving canvas clicks/drags free for zoom and pan.
- **AC-2 (PC Right-Click Drift):** Holding the right mouse button (`button === 2`) while `state === 'playing'` and the full map is closed activates Drift identically to `Space`, with `contextmenu` prevented so no browser menu opens. Releasing, blurring the window, switching tabs, or opening the full map clears right-click drift.
- **AC-3 (Road Blocker Targeting Overhaul & Mobile Bug Fix):** Activating Road Blocker opens the full map auto-zoomed (`2.2×`) centered near the player's current `(x, z)`. Tapping the Road Blocker button on mobile keeps the map reliably open (backdrop dismissal only triggers when `pointerdown` starts on `#full-map-overlay` and after a `250ms` open guard). Double-clicking (PC) or double-tapping (mobile, `<320ms` and `<24px`) on a valid road segment immediately places the barrier. On PC, pressing `Space` confirms the pending barrier while Road Blocker target mode is open without activating drift (button label reflects `[SPACE]`).
- **AC-4 (Active vs. Passive Border Differentiation):** Remove all corner `A`/`P` `.skill-kind-badge` elements across Solo Setup, MP Lobby, Desktop HUD, and Mobile Touch slots. Differentiate Active spells (warm amber/gold border) from Passive abilities (cool cyan/teal border) via border color styling.
- **AC-5 (Apex Drifter Buff — 2 Charges & Tiered Boost/CD):** `godlike_drifter` starts with `2` charges (`maxCharges = 2`) and activates on drift cash-in for `Super Slide` (tier 2: `3s` boost, `5s` CD), `Monster Drift` (tier 3: `5s` boost, `10s` CD), and `God-Like Sike-Kar` (tier 4: `8s` boost, `15s` CD). Each trigger consumes 1 charge and queues its tier cooldown sequentially (FIFO); re-triggering while active extends `activeRemaining = Math.max(activeRemaining, duration)`. HUD and touch slots display charge count and recharge progress. In Multiplayer, `skill_use` / `server/policeSim.ts` syncs clamped duration (`3000 | 5000 | 8000` ms) for server immunity.
- **AC-6 (Accelerate and Drift):** Passive `accelerate` activates whenever the player holds Drift/Accelerate (or the dedicated mobile Accel pad) with gas > 0 and not braking, both when moving straight AND while drifting (removing `!player.isDrifting` and straight-steer-only gates). UI labels and Street Manual copy reflect `ACCEL + DRIFT`.
- **AC-7 (Mobile Hold-Button Context Menu Fix & Bell/Rear View Relocation):** Holding any mobile touch/HUD button containing an image (Rear View, Bell, Drift, Skill, Item, Pedals, Steer) never triggers browser long-press image popups (`contextmenu` prevented and `-webkit-touch-callout: none; user-select: none; pointer-events: none` applied to button `<img>` elements). On mobile layouts, `#btn-bell` and `#btn-rearview` are positioned cleanly between the left touch controls and the bottom-center `#hud-bottom-center` HP bar rather than the top-right utility row.
- **AC-8 (Solo Difficulty & Respawn Loop):** Solo Setup includes three difficulty presets persisted in `GameSettings`: **Easy** (`3` lives), **Normal** (`2` lives, default), and **Hard** (`1` life, no respawn) across both Survival (`1m / 3m / 5m`) and Infinite modes. Solo HUD displays remaining lives. When wrecked or busted with `soloLivesLeft > 1`, lives decrement, the vehicle locks, any onboard passenger is dropped, active skills cancel, police chase/busted progress resets, the Survival clock pauses during a `3.0s` respawn countdown banner, and the player respawns at the safest `MP_RESPAWN_SPOTS` intersection with full HP and `3.0s` spawn protection. When `soloLivesLeft <= 1`, normal Game Over triggers.

## Technical Design

### Files & Module Layout
- `src/types.ts` — Add `SoloDifficulty`, `livesForSoloDifficulty()`, `ApexDriftTier`, `GameSettings.soloDifficulty`, and updated `SKILLS_CATALOG` copy for `godlike_drifter` and `accelerate`.
- `src/shared/protocol.ts` — Extend `c2s` `skill_use` and `s2c` `skill_fx` messages with optional `durationMs?: number` for tiered `apex_drifter` immunity sync.
- `server/policeSim.ts` — Accept optional `durationMs` on `useSkill` for `apex_drifter`, clamped to valid tier durations (`3000 | 5000 | 8000` ms).
- `server/roomManager.ts` — Forward optional `durationMs` between `skill_use` validation (`policeSim.useSkill`) and `skill_fx` broadcast.
- `src/physics/SikeKarController.ts` — Emit `onApexDriftExit?.(tier: ApexDriftTier)` on `Super Slide` / `Monster Drift` / `God-Like` cash-in; preserve `accelerateActive` speed bonus during drifts; add `respawnAt(x, z, yaw)` reset helper for Solo lives.
- `src/skills/SkillManager.ts` — Implement `2`-charge `apexCooldownQueue` and tiered `3s/5s/8s` boost + `5s/10s/15s` cooldowns in `godlike_drifter`; remove `!player.isDrifting` & straight-steer blocks in `updateAccelerate`; forward `durationMs` via `mpSkillHook`.
- `src/ui/TouchController.ts` — Remove `.skill-kind-badge`, switch `ACCEL / DRIFT` label to `ACCEL + DRIFT`, display charge counts for `godlike_drifter`, and block `contextmenu` across touch buttons.
- `src/ui/UIManager.ts` — Implement zoom/pan camera in Full Map, hide `"YANGON STREET GRID"`, add `×` close button, fix mobile Road Blocker instant-close, add double-click/tap quick-place, update confirm button `[SPACE]`, remove corner `A`/`P` badges, add Solo Difficulty selector + Solo lives pill, and update mobile Bell/Rear View markup & hold guards.
- `src/style.css` — Style Active vs. Passive border tokens, Full Map close button & clean header, touch image hold-menu suppression (`-webkit-touch-callout: none`, `pointer-events: none`), mobile Bell & Rear View bottom-dock placement, Solo difficulty pills, and Solo lives HUD badge.
- `src/main.ts` — Add PC right-click drift + `contextmenu` suppression, rebind Road Blocker confirm from `Enter` to `Space`, pass `tier` + `durationMs` for Apex Drifter, and implement the Solo lives countdown & respawn loop.

### Data Model / State Shape
- **`src/types.ts`:**
  - `export type SoloDifficulty = 'easy' | 'normal' | 'hard';`
  - `export type ApexDriftTier = 2 | 3 | 4;`
  - `GameSettings`: adds `soloDifficulty: SoloDifficulty` (default `'normal'`).
  - `livesForSoloDifficulty(diff: SoloDifficulty): number` -> `easy: 3`, `normal: 2`, `hard: 1`.
- **`src/shared/protocol.ts`:**
  - `c2s` `skill_use`: `{ type: 'skill_use'; action: MpSkillAction; x: number; y: number; z: number; yaw: number; durationMs?: number }`.
- **`SkillManager` (Apex Drifter charges):**
  - `maxCharges = 2`, `charges = 2` on reset (Solo respawn preserves or resets charges cleanly alongside `activeRemaining = 0`).
  - `apexCooldownQueue: number[]` — pushes `5.0`, `10.0`, or `15.0` on trigger; if `cooldownRemaining <= 0`, pops head into `cooldownRemaining` / `maxCooldown`.
- **`UIManager` Full Map camera state:**
  - `mapZoom: number` (`1.0` default View, `2.2` default Road Blocker target mode; clamped `1.0..3.2`), `mapCenterX: number`, `mapCenterZ: number` (clamped so viewport stays within town bounds).
  - `fullMapOpenedAt: number` (`performance.now()`), `overlayBackdropPointerDown: boolean`.
  - `activeMapPointers: Map<number, { x: number; y: number }>` + `lastTapAt: number`, `lastTapX: number`, `lastTapY: number`, `didMapDrag: boolean`.
- **`SikeKarGame` Solo lives & PC right-click state:**
  - `rightMouseDrift = false;`
  - `soloLivesLeft = 2;`, `soloRespawning = false;`, `soloRespawnSecLeft = 0;`, `soloRespawnReasonLabel = '';`.

### Interface Surface (API / CLI / UI Screens)
- **Full Map Overlay (`#full-map-overlay`):**
  - Header title hidden (`#full-map-title` removed/hidden); View mode displays hint + compact `×` close button (`#btn-map-close`).
  - Wheel on `#full-map-canvas`: zooms smoothly around cursor world coordinate.
  - Drag on `#full-map-canvas`: 1-pointer drag > `6px` pans `mapCenterX/Z`; 2-pointer move pinches zoom and pans midpoint.
  - Road Blocker mode: opens at `mapZoom = 2.2` centered on `(playerX, playerZ)`; tap (`didMapDrag === false`) snaps `pendingBlocker` and enables Confirm (`PLACE BARRIER [SPACE]`); second click/tap within `320ms` & `24px` on the road calls `confirmPendingRoadBlocker()` immediately.
- **Mobile HUD Dock:**
  - Desktop/non-mobile keeps Bell & Rear View accessible; mobile portrait/landscape HUD moves `#btn-bell` & `#btn-rearview` into the bottom bar cluster between the left joystick/pedals and `#hud-bottom-center`.
- **Solo Setup & HUD:**
  - `#setup-difficulty-row` below duration row with `EASY (3 LIVES)`, `NORMAL (2 LIVES)`, `HARD (1 LIFE)` buttons.
  - `#hud-solo-lives` badge inside Solo HUD showing remaining lives (`♥♥♥`).

### Value Sourcing & Key Invariants
- **Apex Drifter tier mapping:** Sourced from `SikeKarController.rankForDriftScore(scoreEarned)` -> Tier `2` (`>= 180` `SUPER SLIDE!`) => `3.0s` boost / `5.0s` CD; Tier `3` (`>= 320` `MONSTER DRIFT!`) => `5.0s` boost / `10.0s` CD; Tier `4` (`>= 520` `GODLIKE SIKE-KAR!!`) => `8.0s` boost / `15.0s` CD. Re-triggering while active sets `activeRemaining = Math.max(activeRemaining, durationSec)` and still consumes 1 charge and queues the tier cooldown.
- **Server Apex Drifter duration clamp:** Sourced from `msg.durationMs` in `server/policeSim.ts`; clamped strictly to `msg.durationMs === 8000 ? 8000 : msg.durationMs === 5000 ? 5000 : 3000`.
- **Full Map camera bounds:** Sourced from `WORLD_HALF_SIZE` (`180`); `halfSpan = WORLD_HALF_SIZE / mapZoom`; `mapCenterX` and `mapCenterZ` clamped to `[-(WORLD_HALF_SIZE - halfSpan), WORLD_HALF_SIZE - halfSpan]` when `mapZoom > 1`, and `(0, 0)` when `mapZoom === 1`.
- **Road Blocker mobile instant-close invariant:** `#full-map-overlay` backdrop `click` closes/cancels only if `e.target === fullMapOverlayEl && overlayBackdropPointerDown && performance.now() - fullMapOpenedAt > 250`.
- **Solo difficulty & Survival timer:** Sourced from `settings.soloDifficulty` (`easy=3`, `normal=2`, `hard=1`); during `soloRespawning`, `survivalTime` and `graceTimer` do not advance, police chases reset via `police.onPlayerRespawn()` / cleared busted meter, and `out_of_bounds`, `wrecked`, or `busted` consume 1 life cleanly when `soloLivesLeft > 1` (while `quota_missed` and `survived` always end the run).

### Security, Validation & Edge Cases
- **Server validation:** `server/policeSim.ts` continues validating `actor.skillId === 'godlike_drifter'`, EMP suppression, and anti-spam cooldown floors; unknown `durationMs` values fall back safely to `3000`.
- **Input safety & focus edge cases:** Right-click drift (`button === 2`) prevents `contextmenu` only when `state === 'playing'` and full map is closed, and resets on `mouseup`, `blur`, `visibilitychange`, pause, or map open. While `ui.isRoadBlockerTargetMode()` is true, `Space` confirms the barrier and `canUseControls` suppresses drift/accel/driving inputs so Space never drifts accidentally.
- **Hold-button image safety:** All interactive HUD/touch `<button>` containers with nested `<img>` elements disable pointer hit-testing on child `<img>` (`pointer-events: none; -webkit-user-drag: none; -webkit-touch-callout: none; user-select: none`) plus `contextmenu` `preventDefault()`.

## Build Plan
- [x] 1. Extend shared types, protocol contracts & server `apex_drifter` tiered duration sync (`src/types.ts`, `src/shared/protocol.ts`, `server/policeSim.ts`, `server/roomManager.ts`) *(satisfies AC-5, AC-8)*
- [x] 2. Implement 2-charge tiered Apex Drifter (`3s/5s/8s` boost, `5s/10s/15s` sequential CD) and "Accelerate and Drift" active-while-drifting mechanics (`src/physics/SikeKarController.ts`, `src/skills/SkillManager.ts`, `src/main.ts`) *(satisfies AC-5, AC-6)*
- [x] 3. Overhaul Full Map zoom/pan/header removal and Road Blocker targeting (player-centered auto-zoom, mobile instant-close fix, double-click/tap quick-place, PC `Space` confirm) (`src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`) *(satisfies AC-1, AC-3)*
- [x] 4. Add PC Right-Click drift, replace corner `A`/`P` badges with Active/Passive border colors, prevent mobile hold-button image popups, and relocate mobile Bell & Rear View controls (`src/main.ts`, `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, `src/style.css`) *(satisfies AC-2, AC-4, AC-7)*
- [x] 5. Add Solo Easy/Normal/Hard difficulty selection, lives HUD, and multiplayer-style `3.0s` respawn loop on wreck/bust (`src/ui/UIManager.ts`, `src/physics/SikeKarController.ts`, `src/entities/PoliceManager.ts`, `src/style.css`, `src/main.ts`) *(satisfies AC-8)*

## Implementation Notes
- Protocol messages extend the existing `use_skill` / `skill_used` union variants with optional `durationMs` (and `MultiplayerClient.sendSkillAction` forwards it), while Solo respawn reuses `MP_RESPAWN_POINTS` and `WORLD_HALF_SIZE` (`216`).
- Added `ObjectiveManager.dropSoloPassengerOnWreck()` alongside `PoliceManager.onPlayerRespawn()` and `SikeKarController.respawnAt()` (preserving `bestDriftScore`) for clean Solo extra-lives respawns.
- Verified static types and production bundles with `npm run build` (`tsc --noEmit && vite build`) and `npm run build:server` (`tsc -p tsconfig.server.json && esbuild`).

## Verification Checklist
### Build & Static Checks
- [x] `npm run typecheck` passes cleanly with zero TypeScript errors.
- [x] `npm run build` completes cleanly with zero bundle or asset errors.

### System Integration & Wiring
- [x] Shared `SoloDifficulty`, `ApexDriftTier`, and `skill_use.durationMs` flow end-to-end across client UI, `SkillManager`, `SikeKarController`, `MultiplayerClient` (if used via `mpSkillHook`), and `server/policeSim.ts`.
- [x] No leftover `.skill-kind-badge` (`A`/`P`), `"YANGON STREET GRID"` map title, or `Enter`-confirm Road Blocker handlers remain in HUD/UI code.

### Functional & Acceptance Checks
- [x] **AC-1:** Full map opens without `"YANGON STREET GRID"`, supports scroll-wheel & pinch zoom (`1.0×–3.2×`) plus drag pan, and closes via backdrop click, `×` button, `M`, or `Esc`.
- [x] **AC-2:** Holding Right-Click while driving in PC mode triggers Drift with no browser context menu, and releasing/opening map/blurring stops drift cleanly.
- [x] **AC-3:** Road Blocker opens zoomed near the player (`2.2×`), stays open when tapped on mobile, supports double-click / double-tap quick placement, and confirms with `Space` on PC without triggering drift.
- [x] **AC-4:** Active vs. Passive abilities display distinct border colors instead of corner `A`/`P` badges across Setup, MP Lobby, Desktop HUD, and Touch slots.
- [x] **AC-5:** Apex Drifter starts with 2 charges, activates on `Super Slide` (`3s` / `5s` CD), `Monster Drift` (`5s` / `10s` CD), and `God-Like Sike-Kar` (`8s` / `15s` CD), recharges sequentially, and syncs boost immunity duration in MP.
- [x] **AC-6:** Accelerate boosts speed and drains gas while holding Drift/Accel both straight forward and during active drifts (`ACCEL + DRIFT`).
- [x] **AC-7:** Holding Rear View / Bell / Drift / Skill / Item / Pedal / Steer buttons on mobile never opens a browser image context menu, and mobile Bell + Rear View buttons sit between the left controls and HP bar.
- [x] **AC-8:** Solo Survival (`1m / 3m / 5m`) and Infinite modes support Easy (`3`), Normal (`2`), and Hard (`1`) lives, display lives on HUD, and perform a `3.0s` safe-intersection respawn on wreck/bust when lives remain.
