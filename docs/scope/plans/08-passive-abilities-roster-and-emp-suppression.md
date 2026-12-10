# 08. Passive Abilities Roster & EMP Suppression

- **Date:** 2026-12-10
- **Phase:** 08 — Passive Abilities Roster & EMP Suppression
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** TypeScript, Vite, Three.js, Canvas 2D, DOM/CSS HUD overlays, procedural Web Audio, Node.js + `ws` (`server/roomManager.ts`, `server/policeSim.ts`), shared pure-TS modules (`src/shared/protocol.ts`, `src/shared/townGeometry.ts`). Uses pre-staged WebP icons in `public/assets/skills/` (`guardian.webp`, `godlike-drifter.webp`, `role-model.webp`, `brute.webp`, `flash.webp`).

## Summary
Extend the shared 1-slot Spell loadout (1 Active OR 1 Passive per player) across Solo Setup, Multiplayer Lobby, Street Manual Guide, and the in-match HUD to support non-clickable Passive Abilities whose perks are also suppressed for `3.0s` by rival EMP in Multiplayer, and implement all five passives: **The Guardian** (*Iron Ward*), **God-Like Drifter** (*Apex Drifter*), **The Role Model** (*Model Citizen*, MP Exclusive), **The Brute** (*Heavy Rig*), and **The Flash** (*Blitz Pedal*).

## Rationale & Trade-Offs
- **Chosen direction:** Mirror EMP suppression (`empSuppressedUntil`) and passive state (`skillId`, `apexDrifterUntil`, `roleModelWantedSec`) authoritatively on `server/policeSim.ts` in lockstep with client `SkillManager` / `SikeKarController`, so MP-critical rules (Role Model police ignore/Wanted, Brute `2×` post-speed ram damage, Apex Drifter `1.5×` ram & immunity, Flash spike immunity) cannot desync across clients. Render Guardian's `0–20` shield inline on `.hp-meter` and passive status inside the existing non-clickable Skill slot to keep mobile landscape HUD clean.
- **Runner-up considered:** Pure client-side passive enforcement or adding a second dedicated passive status bar beneath `.hp-meter`. Client-only enforcement would break server-simulated police targeting, spikes, and PvP rams, and extra bottom-center meter rows would crowd small mobile screens.
- **Trade-off accepted:** EMP suppresses passive advantages for `3.0s` while preserving current HP, Brute's `150` max HP cap, Brute's `50%` Lat Phat Yay rate, and Flash's `1.5×` incoming damage—preventing EMP from permanently deleting Brute's earned HP or accidentally buffing Flash's survivability.

## Requirements & Acceptance Criteria
- **AC-1 (Shared 1-Slot Roster, Two-Section UI & Non-Clickable Passive Slot):** `SkillId` / `MpSkillId` expand to 12 spells (`7` Active + `5` Passive) with pre-staged icons (`guardian.webp`, `godlike-drifter.webp`, `role-model.webp`, `brute.webp`, `flash.webp`). Solo Setup, MP Lobby, and Street Manual Guide group skills into two labeled sections (`Active Spells` and `Passive Abilities`). Solo Setup hides MP-exclusive **The Role Model** and auto-falls back to `'boom'` if `selectedSkill === 'role_model'`. In-match, passive slots ignore `KeyE`, desktop click, gamepad skill press, and mobile touch taps, displaying live passive status instead of a cooldown/keycap.
- **AC-2 (The Guardian — *Iron Ward*):** After `7.0s` continuously undamaged (timer starts at `0` on match start/respawn and resets on any incoming damage hit, even if fully absorbed by shield), regenerates `+1` shield/s up to `20` max shield. Shield absorbs incoming damage before HP (remaining damage spills to HP) and renders inline as a cyan shield bar + `+N` tag on the bottom-center `.hp-meter` (hidden for all non-Guardian skills).
- **AC-3 (God-Like Drifter — *Apex Drifter*):** Exiting a `GODLIKE SIKE-KAR!!` drift (`rank.tier === 4`, `>= 520` drift score) while not EMP-suppressed activates a unified `3.0s` Apex Drifter buff: `1.35×` speed burst, `3.0s` full damage immunity across all damage sources (walls, gates, cops, barrels, spikes, rams, boom — still strippable by EMP), and `1.5×` PvP crash damage synced via server `'apex_drifter'` skill action.
- **AC-4 (The Role Model — *Model Citizen*, MP Exclusive):** Ignored by server police detection, pursuit, and busted meter unless flagged **Wanted** or EMP-suppressed. Colliding with a police car, damaging a police car (spikes/barrels/EMP), or wrecking a rival (tracked via `4.5s` last-attacker attribution) while any active cop is within `42m` (`MP_POLICE_DETECT_RADIUS`) flags Wanted for `10.0s`. Staying within `42m` of any active cop refreshes the `10.0s` timer; staying outside `42m` of all cops for `10.0` continuous seconds clears Wanted and returns pursuing cops to patrol. Synced `roleModelWantedSec` displays `SAFE` vs `WANTED Ns` on the passive HUD slot.
- **AC-5 (The Brute — *Heavy Rig* & The Flash — *Blitz Pedal*):**
  - **The Brute:** `0.75×` movement speed, `150` max/starting/respawn/full-repair HP, `50%` Lat Phat Yay healing (`+12.5` HP instead of `+25`), and `2×` PvP crash damage multiplied *after* closing-speed calculation (`16..44` damage on primary ram and `2×` head-on counter-ram with lowered `5.0 m/s` counter threshold).
  - **The Flash:** `1.25×` movement speed (with `1.15×` accel scaling and existing collision micro-substepping), `1.5×` damage taken from all sources, complete immunity to rival Road Spikes (drives over without triggering, taking damage, or slowing), and `50%` reduced tar slowdown (`10%–40%` slow instead of `20%–80%`).
- **AC-6 (EMP `3.0s` Passive Suppression):** Rival EMP (`jammer`, `24m` radius) sets both client `disabledRemaining = 3.0s` and server `empSuppressedUntil = now + 3000`, displaying `JAM Ns` on the passive slot and pausing passive perks for `3.0s`:
  - Guardian: pauses shield regen and bypasses shield (damage hits HP directly; stored shield remains intact and resumes after `3.0s`).
  - God-Like Drifter: immediately cancels active `3.0s` buff and blocks re-triggering for `3.0s`.
  - Role Model: police can detect, chase, and bust them for `3.0s` (drops target when EMP ends unless a crime triggered Wanted).
  - Brute: loses `2×` PvP crash damage and reverts speed to `1.0×` for `3.0s` (keeps `150` max HP, current HP, and `50%` Lat Phat Yay).
  - Flash: loses `1.25×` speed, spike immunity, and `50%` tar resistance for `3.0s` (keeps `1.5×` incoming damage).

## Technical Design

### Files & Module Layout
- `src/types.ts` — Add the 5 passive `SkillId` values, `SkillKind`, `SkillMeta` (`kind`, `mpOnly`, `passiveSubtitle`), `isPassiveSkill()` / `isMpOnlySkill()` helpers, `SkillHudState` passive/shield fields, and `GameEvents['healthChanged']` shield fields.
- `src/shared/protocol.ts` — Add the 5 passive IDs to `MpSkillId` / `MP_SKILL_IDS`, `'apex_drifter'` to `MpSkillAction` / `MP_SKILL_ACTIONS`, and `roleModelWantedSec?: number` to `PlayerRaceState`.
- `src/physics/SikeKarController.ts` — Support passive configuration (`configurePassive`, `setPassiveSuppressed`, `setApexDrifterActive`, `resetGuardianUndamaged`), `150` maxHealth for Brute, Guardian `0–20` shield absorption before HP, `0.75×` / `1.25×` / `1.35×` speed modifiers, Flash `1.5×` incoming damage & `50%` reduced tar slow, Brute `50%` Lat Phat Yay healing, and `onGodlikeDriftExit` callback.
- `src/skills/SkillManager.ts` — Ignore `tryActivate()` for passives; manage Guardian `7.0s` undamaged timer & `+1/s` shield regen up to `20`, Apex Drifter `3.0s` trigger/timer, Role Model `wantedSec` sync, and EMP `disableFor()` passive perk suppression.
- `server/policeSim.ts` — Add `skillId` to `SimPlayerInput` and passive tracking (`empSuppressedUntil`, `apexDrifterUntil`, `roleModelWantedSec`, `lastAttackerId`, `lastAttackedAt`) to `PlayerCombatTrack`; enforce Role Model police ignore/Wanted (`42m` / `10.0s`), Brute `2×` post-speed PvP ram damage (`16..44`), Apex Drifter `3.0s` `1.5×` PvP ram & immunity, Flash spike immunity, and EMP `3.0s` perk suppression.
- `server/roomManager.ts` — Pass `m.state.skillId` in `toSimPlayers`, relay `roleModelWantedSec` in `toRaceStateSnapshot`, record `onPlayerWrecked` crime attribution for Role Model, and validate `'apex_drifter'` in `handleUseSkill`.
- `src/main.ts` — Enforce Solo fallback for `role_model`, wire `onGodlikeDriftExit` to `SkillManager` + `mp.useSkill('apex_drifter', ...)`, sync `roleModelWantedSec` from `raceState`, and clear passive state on EMP/wreck/respawn.
- `src/ui/UIManager.ts` — Split Solo Setup, MP Lobby, and Street Manual Guide into `Active Spells` and `Passive Abilities` sections (hiding `role_model` in Solo Setup), style non-clickable `.is-passive` skill slots with status badges, and render Guardian's inline cyan shield bar + `+N` tag inside `.hp-meter`.
- `src/ui/TouchController.ts` — Render non-clickable `.is-passive` mobile skill button state (hiding `t-skill-cd` sweep, ignoring taps/holds for passives, showing passive status & `JAM Ns`).
- `src/style.css` — Style two-section skill grids, `.is-passive` HUD/touch slots, Guardian inline cyan shield bar/tag inside `.hp-meter`, and `[data-skill]` accent tokens for all 5 passives.

### Data Model / State Shape
- **`SkillId` / `MpSkillId`:** `'boom' | 'jump' | 'time_trace' | 'tar' | 'invisible' | 'road_blocker' | 'accelerate' | 'guardian' | 'godlike_drifter' | 'role_model' | 'brute' | 'flash'`
- **`SkillKind` & `SkillMeta` (`src/types.ts`):**
  - `SkillKind = 'active' | 'passive'`
  - `SkillMeta` gains `kind: SkillKind`, `mpOnly?: boolean`, and `passiveSubtitle?: string` (e.g., *Iron Ward*, *Apex Drifter*, *Model Citizen*, *Heavy Rig*, *Blitz Pedal*).
- **`MpSkillAction` (`src/shared/protocol.ts`):** existing 8 actions + `'apex_drifter'`.
- **`PlayerRaceState` (`src/shared/protocol.ts`):** optional `roleModelWantedSec?: number` (`0..10`, present/non-zero when Wanted in MP).
- **`SkillHudState` (`src/types.ts`):** adds `isPassive: boolean`, `passiveStatusText: string`, `shield: number`, `maxShield: number`.
- **`GameEvents['healthChanged']` (`src/types.ts`):** `{ health: number; maxHealth: number; shield?: number; maxShield?: number; shieldJammed?: boolean }`.
- **`SimPlayerInput` (`server/policeSim.ts`):** adds `skillId: MpSkillId`.
- **`PlayerCombatTrack` (`server/policeSim.ts`):** adds `empSuppressedUntil: number`, `apexDrifterUntil: number`, `roleModelWantedSec: number`, `lastAttackerId: string | null`, `lastAttackedAt: number`.

### Interface Surface
- **Two-Section Skill Pickers (Solo Setup, MP Lobby, Street Manual Guide):**
  - Section 1 (`ACTIVE SPELLS`): `boom`, `jump`, `time_trace`, `tar`, `invisible`, `road_blocker`, `accelerate`.
  - Section 2 (`PASSIVE ABILITIES`): `guardian`, `godlike_drifter`, `role_model` *(hidden in Solo Setup; shown in MP Lobby & Guide with `MP ONLY` tag)*, `brute`, `flash`.
  - Selecting any passive updates the caption hero card with its `passiveSubtitle` badge and full description; only one skill (Active or Passive) may be equipped at a time.
- **In-Match Passive Skill Slot (`#hud-skill-slot` on PC, `#joy-skill` / `#btn-skill` on Mobile):**
  - Tagged with `.is-passive`; hides `[E]` keycap and cooldown sweep fill, ignores pointer clicks/holds and `KeyE` / gamepad activation, and shows live status in the badge:
    - Guardian: `SHD 14` (or `WAIT 4s` / `MAX 20`)
    - God-Like Drifter: `READY` or `APEX 2.4s` (lit active state)
    - Role Model: `SAFE` or `WANTED 8s` (alert highlight)
    - Brute: `HEAVY`
    - Flash: `BLITZ`
    - Any EMP'd passive: `JAM 2.8s` (`.is-jammed` state)
- **Inline Guardian Shield on `.hp-meter` (`#hud-bottom-center`):**
  - Shown strictly when `skillId === 'guardian'`; renders a cyan shield fill overlay (`#hud-shield-bar`, `0%–100%` of `20` max shield) and `+N` tag (`#hud-shield-num`) inline on `.hp-meter` (dimmed/marked jammed during EMP suppression), without adding any extra meter rows.

### Value Sourcing & Key Invariants
- **Guardian (*Iron Ward*):** `undamagedTimer` starts at `0` on reset/respawn and resets to `0` on every `applyDamage` call where raw damage `> 0`; once `undamagedTimer >= 7.0` and `!passiveSuppressed`, `shield = min(20, shield + 1 * dt)`. Damage hits shield first (`absorbed = min(shield, finalDmg)`, `shield -= absorbed`, `hpDmg = finalDmg - absorbed`); when EMP-suppressed (`passiveSuppressed === true`), shield regen pauses and `absorbed = 0` so damage hits HP directly while stored `shield` is preserved.
- **God-Like Drifter (*Apex Drifter*):** Triggered strictly when `releaseDrift` reaches `rank.tier === 4` (`scoreEarned >= 520` OR live `rank.tier === 4` on release) while `skillId === 'godlike_drifter'` and `disabledRemaining <= 0`. Grants a unified `3.0s` window: `speedMult = 1.35`, `damageImmune = true` (blocks `applyDamage` except zero-damage EMP), and server `apexDrifterUntil = now + 3000` multiplying outgoing PvP ram damage by `1.5`.
- **The Role Model (*Model Citizen*, MP Only):** `isPlayerEligibleTarget(p, copY)` returns `false` when `p.skillId === 'role_model'`, `now >= track.empSuppressedUntil`, and `track.roleModelWantedSec <= 0`. Wanted triggers (`roleModelWantedSec = 10.0`) when any active cop (`!destroyed`) is within `42m` (`MP_POLICE_DETECT_RADIUS`) of the Role Model at the time of: (a) physical cop-player collision (`dist < hitDist`), (b) `damageCop(..., attackerId)` with `attackerId === roleModelId`, or (c) a rival wreck (`handlePlayerWrecked` / `onPlayerBusted`) whose `lastAttackerId === roleModelId` within `4.5s`. While Wanted, proximity `<= 42m` to any active cop refreshes `roleModelWantedSec = 10.0`; otherwise `roleModelWantedSec = max(0, roleModelWantedSec - dt)`. When it hits `0` (and not EMP-suppressed), cops targeting this player drop target and return to patrol.
- **The Brute (*Heavy Rig*):** `maxHealth = 150`, `speedMult = passiveSuppressed ? 1.0 : 0.75`, `laphetYayHeal = 25 * 0.5 = 12.5` (always `50%`, unaffected by EMP), Repair Shop heals to full `150`. On server `handlePvpRam`, primary ram `dmg = clamp(round(clamp(8 + (clampedClosing - 5.5) * 0.8, 8, 22)) * mult, ...)` -> Brute `mult = 2` (when `now >= empSuppressedUntil`) yields `16..44`; head-on counter-ram triggers when `abs(target.pose.speed) >= (target.skillId === 'brute' ? 5.0 : 8.0)` and also applies Brute `2×` multiplier when `target` is an un-suppressed Brute.
- **The Flash (*Blitz Pedal*):** `speedMult = passiveSuppressed ? 1.0 : 1.25` (plus `1.15×` accel force when active so high top speed is reachable), `damageTakenMult = 1.5` applied to all incoming damage (always `1.5×`, kept during EMP), `tarSlowReduction = passiveSuppressed ? 1.0 : 0.5` (converting `20%–80%` tar slow to `10%–40%`), and rival Road Spikes skip Flash in `stepHazards` when `now >= track.empSuppressedUntil`.
- **EMP `3.0s` Lockstep Suppression Invariant:** Rival `jammer` hit sets server `track.empSuppressedUntil = now + 3000` + `disableSkillSec: 3.0`, and client `SkillManager.disableFor(3.0, player)` sets `disabledRemaining = 3.0`, clears `apexDrifterRemaining = 0`, and sets `player.setPassiveSuppressed(true)` until `disabledRemaining === 0`.
- **Solo Role Model Fallback Invariant:** `SikeKarSettings` / Solo launch checks `isMpOnlySkill(selectedSkill)`; if `'role_model'`, Solo Setup and Solo start resolve to `'boom'` without overwriting the player's MP preference until they explicitly change skill in Solo Setup.

### Security, Validation & Edge Cases
- **Server Authority & Validation:** `create_room`, `join_room`, and `update_member` accept all 12 `MpSkillId` values via `isValidSkillId`. `handleSkillAction` accepts `'apex_drifter'` only if `member.state.skillId === 'godlike_drifter'`, `now >= track.empSuppressedUntil`, and `now - lastAt >= 2800` ms.
- **Server-Side Immunity & EMP Stripping:** When a `jammer` (`24m`) hits an Apex Drifter player, `empSuppressedUntil = now + 3000` and `apexDrifterUntil = 0` are applied immediately before any subsequent damage ticks, ensuring EMP strips Apex Drifter immunity reliably. Non-jammer server hits (`ram`, `barrel`, `spikes`, `boom`, `cop`) skip damage & impulse when `target` has active un-suppressed Apex Drifter immunity (`now < track.apexDrifterUntil && now >= track.empSuppressedUntil`).
- **Role Model Patrolling Cop Collision:** Even when Role Model is not `isPlayerEligibleTarget`, the cop-vs-player physical bump check still detects `dist < hitDist` against Role Model; if a Role Model slams into a patrolling cop, it triggers `roleModelWantedSec = 10.0` (and cop chase + normal bump damage).
- **Wreck / Respawn / Match Reset Cleanup:** `reset()`, `onRespawn()`, and `cancelActiveOnWreck()` zero `guardianUndamagedTimer`, `guardianShield`, `apexDrifterRemaining`, `roleModelWantedSec`, `disabledRemaining`, and server `track.empSuppressedUntil` / `apexDrifterUntil` / `roleModelWantedSec` / `lastAttackerId`.
- **Brute HP Integrity Under EMP:** EMP never alters `maxHealth` (`150`) or current `health`, so a Brute with `130/150` HP keeps `130/150` HP when EMP hits and resumes `0.75×` speed + `2×` ram damage cleanly once `3.0s` expires.

## Build Plan
- [x] 1. Extend shared types and MP protocol (`SkillId`, `MpSkillId`, `SkillKind`, `isPassiveSkill`, `isMpOnlySkill`, `'apex_drifter'` `MpSkillAction`, `PlayerRaceState.roleModelWantedSec`, `SkillHudState` & `healthChanged` passive/shield fields) in `src/types.ts` and `src/shared/protocol.ts`. *(satisfies AC-1, AC-2, AC-3, AC-4)*
- [x] 2. Implement passive modifiers, Guardian inline shield (`7s` → `+1/s` up to `20`), Apex Drifter (`3s` `1.35×` speed + full immunity + drift-exit trigger), Brute (`150` HP, `0.75×` speed, `50%` Lat Phat Yay), Flash (`1.25×` speed, `1.5×` dmg taken, `50%` tar slow), non-clickable passive slot, and EMP `3s` suppression in `src/physics/SikeKarController.ts` and `src/skills/SkillManager.ts`. *(satisfies AC-1, AC-2, AC-3, AC-5, AC-6)*
- [x] 3. Implement authoritative server passive simulation (`SimPlayerInput.skillId`, `empSuppressedUntil`, `'apex_drifter'` `1.5×` ram & immunity, Brute `2×` post-speed PvP ram, Flash spike immunity, Role Model police-ignore / `42m` crime detection / `10s` Wanted decay & `4.5s` wreck attribution) in `server/policeSim.ts` and `server/roomManager.ts`. *(satisfies AC-3, AC-4, AC-5, AC-6)*
- [x] 4. Wire Solo `role_model` fallback, `onGodlikeDriftExit` → `SkillManager` + `mp.useSkill('apex_drifter', ...)`, `raceState` `roleModelWantedSec` sync, and EMP/respawn resets in `src/main.ts`. *(satisfies AC-1, AC-3, AC-4, AC-6)*
- [x] 5. Build two-section Active/Passive skill pickers (hiding Role Model in Solo Setup), non-clickable `.is-passive` HUD/touch slots, Guardian inline cyan shield bar inside `.hp-meter`, and `[data-skill]` accent tokens across `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, and `src/style.css`. *(satisfies AC-1, AC-2, AC-4, AC-6)*

## Implementation Notes
- Added a compact `#mp-skill-caption` description bar below the two-section MP Lobby Spell Loadout grid (matching Solo Setup's caption strip) so players can preview passive mechanics and MP-only tags in the lobby before readying up.

## Verification Checklist
### Build & Static Checks
- [x] `npx tsc --noEmit` passes with zero errors.
- [x] `npx tsc -p tsconfig.server.json --noEmit` passes with zero errors.
- [x] `npm run build` succeeds cleanly.
- [x] `npm run build:server` succeeds cleanly.

### System Integration & Wiring
- [x] `src/types.ts`, `src/shared/protocol.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/physics/SikeKarController.ts`, `src/skills/SkillManager.ts`, `src/ui/TouchController.ts`, `src/ui/UIManager.ts`, and `src/main.ts` agree on all 12 `SkillId` / `MpSkillId` values, `'apex_drifter'`, `roleModelWantedSec`, and passive HUD/shield events with zero orphaned handlers.
- [x] Both PC (`#hud-skill-slot`, `KeyE`, gamepad) and Mobile (`#joy-skill`, `#btn-skill`) ignore manual activation for all 5 passives and display live status / `JAM Ns` accurately.

### Functional & Acceptance Checks
- [x] **AC-1:** Open Solo Setup, MP Lobby, and Street Manual Guide — `Active Spells` (7) and `Passive Abilities` (5 in MP/Guide, 4 in Solo with Role Model hidden) render with their WebP icons; equipping Role Model in MP then launching Solo safely falls back to `'boom'`; pressing `E` or tapping the passive HUD slot does nothing.
- [x] **AC-2:** Equip The Guardian — avoid damage for `7.0s` and observe shield filling `+1/s` up to `20` inline on `.hp-meter`; take a hit and verify shield absorbs damage before HP and resets the `7.0s` timer.
- [x] **AC-3:** Equip God-Like Drifter — complete a `GODLIKE SIKE-KAR!!` (`tier 4`, `>= 520` pts) drift and verify `3.0s` `1.35×` speed burst, full damage immunity (walls/cops/items), and `1.5×` PvP ram damage in MP.
- [x] **AC-4:** Equip The Role Model in MP — drive past patrolling cops (`< 42m`) without triggering chase or busted meter (`SAFE`); collide with/damage a cop or wreck a rival within `42m` of a cop to trigger `WANTED 10s`; stay outside `42m` of all cops for `10.0s` and confirm cops return to patrol (`SAFE`).
- [x] **AC-5:** Equip The Brute and verify `150` HP, `0.75×` speed, `+12.5` HP (`50%`) Lat Phat Yay heal, and `2×` post-speed PvP ram damage (`16..44`); equip The Flash and verify `1.25×` speed, `1.5×` incoming damage, spike-strip immunity, and `50%` reduced tar slowdown (`10%–40%`).
- [x] **AC-6:** Hit each passive user with rival EMP (`jammer`) in MP — verify `JAM 3.0s` disables Guardian shield regen/absorption (hitting HP directly), strips active Apex Drifter immunity/speed, makes Role Model targetable by cops for `3s`, drops Brute to `1.0×` speed & `1×` ram while preserving `150` HP cap/current HP, and drops Flash to `1.0×` speed & normal spike/tar vulnerability while preserving `1.5×` damage taken.
