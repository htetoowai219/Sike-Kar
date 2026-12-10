# 09. Visual & Game Juice Improvements

- **Date:** 2026-12-10
- **Phase:** 09 — Visual & Game Juice Improvements
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** TypeScript, Vite, Three.js (`TextureLoader`, `CanvasTexture`, `Sprite`), DOM/CSS HUD overlays, procedural Web Audio, Node.js HTTP + `ws` (`server/index.ts`, `server/roomManager.ts`, `server/policeSim.ts`), browser `fetch` (`/healthz`) + `localStorage` settings. Reuses existing WebP icons in `public/assets/items/` and `public/assets/skills/` with zero new packages.

## Summary
Upgrade road-item readability, spell feedback, network/performance telemetry, and Accelerate ergonomics across Solo and Multiplayer: replace collectable item octahedrons with double-sided spinning icon coins, introduce sequential spell charges (`Road Blocker` max 3, `Jump` max 2, `Boom` max 2, starting at 1 charge and recharging sequentially to max) with corner charge and Active/Passive (`A`/`P`) badges, rework **Accelerate** into a Passive ability that turns Drift into **"Accelerate or Drift"** (with a dedicated `ACCEL` hold button for Mobile Classic Buttons), run background `/healthz` ping polling from boot with live Ping (MP screens + below radar in MP matches) and a Settings-toggleable FPS readout, and add distinct per-skill 3D VFX plus depth-tested 3D overhead skill icons synced in MP without leaking invisible opponents.

## Rationale & Trade-Offs
- **Chosen direction:** Reuse existing `public/assets/items/*.webp` and `public/assets/skills/*.webp` via cached Three.js textures (`TextureLoader` for item coins, composited `CanvasTexture` medallions for depth-tested `THREE.Sprite` overhead icons), keep `/healthz` HTTP RTT polling in a dedicated `PingMonitor` started on boot (waking Render cold-starts early and working uniformly before and during matches with zero WS protocol changes), and keep sequential charges client-enforced with relaxed server anti-spam floors in `server/policeSim.ts`.
- **Runner-up considered:** Screen-space DOM badges for overhead skill icons (rejected because DOM overlays float over buildings and would leak rivals behind walls) and WS-only ping packets (rejected because live ping must display on the Multiplayer Entry screen before opening a WebSocket).
- **Trade-off accepted:** HTTP `/healthz` RTT includes minimal HTTP framing overhead compared to raw WS ping/pong, and `Accelerate` passive gas refill still responds to Laphet Yay / Fare reductions so tea-cup synergy remains rewarding without turning Accelerate back into a clickable Active spell.

## Requirements & Acceptance Criteria
- **AC-1 (Double-Sided Spinning Item Coins):** Road item pickups in Solo and MP replace `OctahedronGeometry` crystals with vertical metallic coins whose front and back circular faces display the item's `.webp` icon (`spikes`, `barrel`, `jammer`, `rocket`), rotating smoothly on the Y axis (`~1.15 rad/s`) with a subtle hover bob above the item-colored ground glow ring. Textures and materials are cached once per `ItemId` (zero per-respawn leaks).
- **AC-2 (Sequential Spell Charges & Corner Badges):**
  - `Road Blocker` (`maxCharges: 3`, `25s`/charge), `Jump` (`maxCharges: 2`, `9s`/charge, `+9s` Escape Jump penalty when rammed), and `Boom` (`maxCharges: 2`, `18s`/charge) start matches at **`1` charge** and recharge **sequentially** (one charge at a time) up to max.
  - No mid-air double-jump (`!player.isAirborne` required to cast `Jump`); `Boom` waits until its `2.0s` active window ends before firing the next charge; `Road Blocker` Target Mode opens whenever `charges >= 1` and spends 1 charge on confirm (`0` on cancel). Charges & recharge timer persist across MP respawns. Fare (`-25%`) and Laphet Yay (`-40%`) shorten the currently recharging charge timer with overflow carry into the next charge if still `< maxCharges`.
  - Server anti-spam floors in `server/policeSim.ts` are relaxed for multi-charge spells (`road_blocker: 450ms`, `jump: 650ms`, `boom: 1600ms`) so rapid stored-charge casts never drop in MP.
  - Spell icons show an **Active/Passive corner badge** (`A` gold / `P` cyan) across HUD, Touch, Solo Setup, MP Lobby, and Street Manual, plus a **corner charge count** (`0..maxCharges`) on HUD & Touch for charged spells (and static `×3`/`×2` tag on pickers). Slots remain lit/castable whenever `charges >= 1` while subtly indicating next-charge recharge progress; full `.on-cooldown` sweep applies only when `charges === 0`.
- **AC-3 (Accelerate Rework → Passive & "Accelerate or Drift"):**
  - `SKILLS_CATALOG.accelerate.kind` becomes `'passive'` (`passiveSubtitle: 'Nitro Pedal'`). Pickers balance to `6` Active Spells and `5` Solo / `6` MP Passive Abilities. In-match skill slot is non-clickable with the `P` badge while still showing the bottom-center `#hud-gas-meter` exclusively for Accelerate users and refilling gas on Laphet Yay / Fare.
  - Holding Drift (`Space` / Gamepad A·B / `#joy-drift`) while driving straight (`|steer| <= 0.12`, `brake <= 0.05`, `!player.isDrifting`, `!empSuppressed`, `gasLevel > 0`) activates `1.5×` Accelerate and drains gas (`10s` drain / `5s` idle / `20s` recharge). Steering left/right (`|steer| > 0.12`) while holding Drift enters Drift without draining gas; while already drifting (`player.isDrifting`), gas does not drain until Drift is released.
  - Mobile Joystick relabels `#joy-drift` to `ACCEL / DRIFT` when Accelerate is equipped. Mobile Classic Buttons shows a dedicated `ACCEL` hold button directly above the 4-steer row ONLY when Accelerate is equipped.
- **AC-4 (Background `/healthz` Ping, Live Ping Readout & Toggleable FPS):**
  - `server/index.ts` serves `/healthz` with `Cache-Control: no-store` and `Access-Control-Allow-Origin: *` (plus `OPTIONS` 204 preflight).
  - `PingMonitor` starts automatically on game entry, immediately pings `/healthz` (derived from `VITE_WS_URL` origin or relative `/healthz`) and polls every `4s` while `document.visibilityState === 'visible'` (plus immediate refresh when entering MP Entry), exposing `{ status: 'probing' | 'online' | 'offline', rttMs, emaMs }`.
  - Live color-coded Ping pill (`<80ms` green, `<180ms` gold, `>=180ms`/offline red, or `WAKING...`) appears on Multiplayer Entry (before host/join), MP Lobby, and in a compact `#hud-telemetry` pill **below `.radar-frame`** during MP matches (Ping hidden in Solo).
  - `GameSettings` adds persisted `showFps: boolean` (default `false`) with a Settings toggle (`OFF` / `ON`). When ON, smoothed rolling-window FPS renders in `#hud-telemetry` across Solo & MP; `#hud-telemetry` hides completely when neither Ping nor FPS is shown.
- **AC-5 (Skill-Activation 3D VFX & Depth-Tested Overhead Skill Icons):**
  - Casting any Active skill or triggering a reactive Passive proc (`godlike_drifter` Apex Drifter, `role_model` Wanted transition `0 -> >0`, `guardian` Shield reaching `20/20`, plus subtle nitro burst on `accelerate` engage without spamming overhead icons every tap) plays distinct per-skill 3D VFX around the Sike-Kar (themed expanding ground/air rings + particle bursts) and spawns a **depth-tested 3D overhead icon sprite** (`THREE.Sprite`, `depthTest: true`) using a framed `CanvasTexture` medallion of the skill's `.webp` icon that pops, floats upward, and fades over `~1.35s` while tracking the Sike-Kar.
  - **Stealth safety:** `server/roomManager.ts` does NOT broadcast `skill_used` for `'invisible'` (or when caster `pose.invisible === true`) to other clients. Client remote skill VFX and overhead icons (`onSkillUsed`, `onRoadBlockerSpawned`, and `raceState` Role Model Wanted transitions) check `RemotePlayerManager.getRivalPosition(playerId)` (which returns `null` if invisible) and immediately hide any active overhead sprite if a rival turns invisible.

## Technical Design

### Files & Module Layout
- `src/types.ts` — Add `maxCharges?: number` to `SkillMeta` (`road_blocker: 3`, `jump: 2`, `boom: 2`), flip `accelerate.kind` to `'passive'` with `passiveSubtitle: 'Nitro Pedal'` and updated copy, add `kind`, `charges`, `maxCharges` to `SkillHudState`, and add `showFps: boolean` to `GameSettings`.
- `src/net/PingMonitor.ts` *(new)* — Boot-time `/healthz` background RTT poller (derives origin from `VITE_WS_URL` or same-origin `/healthz`, `4s` interval, Page Visibility pause/resume, EMA smoothing, listener subscription).
- `server/index.ts` — Add `Cache-Control: no-store`, `Access-Control-Allow-Origin: *`, and `OPTIONS` `204` preflight support on `/healthz`.
- `server/policeSim.ts` — Relax anti-spam `minCooldownMs` for multi-charge skills (`road_blocker: 450`, `jump: 650`, `boom: 1600`).
- `server/roomManager.ts` — Suppress broadcasting `skill_used` to rivals when `msg.action === 'invisible'` or `member.pose?.invisible === true`.
- `src/gameplay/ItemManager.ts` — Replace octahedron crate meshes with cached double-sided textured spinning coins (`CylinderGeometry` rim + 2× `CircleGeometry` icon faces + slow Y spin & bob).
- `src/skills/SkillManager.ts` — Implement sequential charge state machine (start at 1 charge, sequential recharge, no mid-air double-jump, Escape Jump `+9s` penalty, Fare/Laphet Yay overflow reduction + Accelerate gas refill before passive early-return), passive `updateAccelerate(dt, driftHeld, steer, brake, player)` ("Accelerate or Drift"), and VFX + overhead icon triggers on Active casts and reactive Passive procs (`godlike_drifter`, `guardian` full shield, `role_model` Wanted, `accelerate` burst).
- `src/fx/EffectsManager.ts` — Add cached skill icon `CanvasTexture` medallion generator, depth-tested tracking overhead `THREE.Sprite` manager (`spawnOverheadSkillIcon`, visibility predicate for stealth safety), and `spawnSkillVfx(skillId, pos, opts)` with distinct expanding ring + particle effects per skill.
- `src/entities/RemotePlayerManager.ts` — Expose `isRivalVisible(playerId)` alongside `getRivalPosition(playerId)` for safe overhead sprite tracking & immediate hide on stealth.
- `src/ui/TouchController.ts` — Add `accelHeld: boolean` to `TouchInputSnapshot`; relabel `#joy-drift` to `ACCEL / DRIFT` when Accelerate is equipped; add conditional `#btn-accel` hold pad above `#btn-steer-row` in Classic Buttons when Accelerate is equipped; render corner `A`/`P` kind badge and corner charge count badge on `#joy-skill` / `#btn-skill` without greying out when `charges >= 1`.
- `src/ui/UIManager.ts` — Render `A`/`P` corner badges across HUD, Setup, MP Lobby, and Street Manual; render corner charge counts (`0..3`) and non-blocking recharge indicator on `#hud-skill-slot`; update `#hud-drift-status` and controls legend for "Accelerate or Drift"; add Settings `FPS COUNTER` toggle; add live Ping pills on MP Entry & MP Lobby and compact `#hud-telemetry` (Ping + FPS) below `.radar-frame`.
- `src/style.css` — Style corner `A`/`P` badges, corner charge count pills, partial-recharge vs zero-charge slot states, balanced 6-Active / 5–6-Passive skill picker grids, `#btn-accel` pad & `#joy-drift.is-accel-drift`, MP ping pill, and `#hud-telemetry` below `.radar-frame`.
- `src/main.ts` — Instantiate and start `PingMonitor` on boot; persist `showFps` in `loadSavedSettings()`/`saveSettings()`; compute rolling FPS in the RAF loop and feed `#hud-telemetry`; route `drift || touch.accelHeld` + `steer` + `brake` into `skills.updateAccelerate(...)`; wire `onSkillUsed`, `onRoadBlockerSpawned`, and `raceState` Role Model Wanted transitions into `fx.spawnSkillVfx` + `fx.spawnOverheadSkillIcon` with strict stealth filtering.

### Data Model / State Shape
- **`SkillMeta` (`src/types.ts`):**
  - `accelerate`: `kind: 'passive'`, `passiveSubtitle: 'Nitro Pedal'`, `cooldownLabel: 'Passive · Drift Hold'`.
  - Charged actives: `road_blocker.maxCharges = 3`, `jump.maxCharges = 2`, `boom.maxCharges = 2`; all other actives default to `maxCharges = 1`.
- **`SkillHudState` (`src/types.ts`):**
  - Adds `kind: SkillKind`, `charges: number`, `maxCharges: number` (replaces `isHoldSkill` usage for Accelerate activation; `gasLevel` / `gasIdleRemaining` / `isAccelerating` remain for Accelerate HUD & gas meter).
- **`GameSettings` (`src/types.ts`):**
  - Adds `showFps: boolean` (default `false`).
- **`PingSnapshot` (`src/net/PingMonitor.ts`):**
  - `{ status: 'probing' | 'online' | 'offline'; rttMs: number | null; emaMs: number | null; lastOkAt: number }`.
- **`TouchInputSnapshot` (`src/ui/TouchController.ts`):**
  - Adds `accelHeld: boolean` (driven by `#btn-accel` in Classic Buttons when Accelerate is equipped).

### Interface Surface (HUD, Pickers & Telemetry)
- **Corner Badges on All Spell Icons (`A`/`P` + Charge Count):**
  - Top-left corner pill on Setup medallions, MP Lobby pills, Street Manual thumbs, Desktop `#hud-skill-slot`, and Mobile `#joy-skill` / `#btn-skill`: `A` (gold) for Active, `P` (cyan) for Passive.
  - Bottom-right / top-right corner charge pill on charged spells (`road_blocker` `×3`, `jump` `×2`, `boom` `×2`): static `×3`/`×2` on pickers; live `0`..`3` count in-match (`charges >= 1` keeps slot lit & castable with subtle recharge ring/fill; `charges === 0` shows full `.on-cooldown` sweep).
- **Accelerate or Drift Controls:**
  - **PC / Gamepad:** Hold Drift (`Space` / A·B) straight (`|steer| <= 0.12`, no brake) → `1.5×` Accelerate (drains gas). Hold Drift + Steer (`|steer| > 0.12`) → Drift (no gas drain).
  - **Mobile Joystick:** `#joy-drift` label becomes `ACCEL / DRIFT` (`is-accel-drift` highlight) when Accelerate is equipped.
  - **Mobile Classic Buttons:** Conditional `#btn-accel` (`▲ ACCEL`) hold pad appears directly above `#btn-steer-row` only when `skillId === 'accelerate'`.
- **Telemetry Readout (`#hud-telemetry` below `.radar-frame` + MP Entry/Lobby Ping Pill):**
  - MP Entry & MP Lobby: live Ping pill (`PING 42ms` / `WAKING...` / `OFFLINE`) wired to `PingMonitor`.
  - In-Match `#hud-telemetry` (positioned cleanly under `.radar-frame`): shows `PING XXms` in MP (hidden in Solo) and `FPS XX` when `settings.showFps === true` (hidden completely when neither metric applies).

### Value Sourcing & Key Invariants
- **Sequential Charge State Machine (`SkillManager`):**
  - `maxCharges = meta.maxCharges ?? 1`; match start sets `charges = 1` and `cooldownRemaining = charges < maxCharges ? baseCooldown : 0`.
  - Casting spends `charges -= 1`; if `cooldownRemaining <= 0`, starts `cooldownRemaining = castCooldown` (`baseCooldown`, or `18.0s` if Escape Jump while `isBeingRammed` and `cooldownRemaining` was `0`; if already recharging on Jump Escape, adds `+9.0s` capped at `18.0s`).
  - Each tick when `charges < maxCharges && cooldownRemaining > 0`: decrement `cooldownRemaining`; when `<= 0`, `charges += 1`, and if `charges < maxCharges`, carry overflow into `cooldownRemaining = baseCooldown + overflow`.
  - `reduceCooldownByFraction(fraction)` applies `reduction = baseCooldown * fraction` to `cooldownRemaining` with overflow carry across sequential charges when `charges < maxCharges` (and refills `gasLevel` by `fraction` when `skillId === 'accelerate'`).
  - MP respawn preserves `charges` and `cooldownRemaining` (never resets charges to 1 on death).
- **Accelerate Passive ("Accelerate or Drift") Invariant:**
  - `updateAccelerate(dt, driftOrAccelHeld, steer, brake, player)` checks `skillId === 'accelerate'`, `!disabled`, `!player.wreckedLocked`, `gasLevel > 0.001`, `driftOrAccelHeld`, `brake <= 0.05`, `!player.isDrifting`, and `Math.abs(steer) <= 0.12`. Once `player.isDrifting` becomes `true`, gas cannot drain until Drift is released.
- **Spinning Coin Texture Cache (`ItemManager`):**
  - `Map<ItemId, { rimMat, faceMat }>` loads each `/assets/items/<id>.webp` once via `THREE.TextureLoader`; coin geometry (`CylinderGeometry` + front/back `CircleGeometry`) is shared across all 11 crates and mutated by swapping materials on item change.
- **`/healthz` Origin & Polling Invariant (`PingMonitor`):**
  - If `VITE_WS_URL` is non-empty, derive HTTP(S) origin (`wss:` → `https:`, `ws:` → `http:`) + `/healthz`; otherwise use `/healthz` (proxied by Vite in dev, same-origin in prod). Poll every `4000ms` with `2500ms` abort timeout only when `document.visibilityState === 'visible'`.
- **Overhead Icon & Stealth Safety Invariant (`EffectsManager`, `roomManager.ts`, `main.ts`):**
  - `roomManager.ts` returns before broadcasting `skill_used` when `msg.action === 'invisible'` or `member.pose?.invisible === true`.
  - Every active `THREE.Sprite` overhead icon stores a `getAnchor: () => THREE.Vector3 | null` callback; for remote players this resolves via `remotePlayers.getRivalPosition(playerId)` (which returns `null` whenever `rival.invisible`), immediately hiding/removing the sprite if the caster turns invisible mid-pop.
  - Depth-tested (`depthTest: true`, `depthWrite: false`) `CanvasTexture` medallion (`128×128`) rises from `anchor.y + 2.45` to `+3.15` over `1.35s` with pop scale-in and smooth fade-out.

### Security, Validation & Edge Cases
- **Server Charge Anti-Spam:** `server/policeSim.ts` checks `minCooldownMs` (`road_blocker: 450`, `jump: 650`, `boom: 1600`) plus existing world bounds and `respawningUntil` checks so stored charges cast back-to-back in MP without desync or abuse.
- **CORS & Cold-Start Handling:** `/healthz` returns `Access-Control-Allow-Origin: *`, `Cache-Control: no-store`, and `204` on `OPTIONS` so split-origin `VITE_WS_URL` deployments probe cleanly without cached stale RTTs; offline/timeout states surface cleanly as `WAKING...` / `OFFLINE` without throwing unhandled rejections.
- **No Mid-Air Double Jump & Active Boom Gate:** `Jump` requires `!player.isAirborne`; `Boom` requires `activeRemaining <= 0` before spending the 2nd charge; `Road Blocker` Target Mode closes cleanly on cancel without spending a charge.

## Build Plan
- [x] 1. Update shared types (`src/types.ts`) and server `/healthz` headers + charge/stealth guards (`server/index.ts`, `server/policeSim.ts`, `server/roomManager.ts`). *(satisfies AC-2, AC-3, AC-4, AC-5)*
- [x] 2. Implement sequential spell charges and Passive Accelerate ("Accelerate or Drift") logic in `src/skills/SkillManager.ts` and `src/main.ts`. *(satisfies AC-2, AC-3)*
- [x] 3. Replace road item crystals with cached double-sided spinning icon coins in `src/gameplay/ItemManager.ts`. *(satisfies AC-1)*
- [x] 4. Build distinct per-skill 3D VFX and depth-tested overhead skill icon sprites with MP stealth filtering across `src/fx/EffectsManager.ts`, `src/entities/RemotePlayerManager.ts`, `src/skills/SkillManager.ts`, and `src/main.ts`. *(satisfies AC-5)*
- [x] 5. Add boot-time `PingMonitor`, Settings FPS toggle, `#hud-telemetry` below radar, MP Ping pills, corner `A`/`P` & charge badges, balanced skill grids, and Mobile Touch Accelerate controls across `src/net/PingMonitor.ts`, `src/ui/TouchController.ts`, `src/ui/UIManager.ts`, `src/style.css`, and `src/main.ts`. *(satisfies AC-2, AC-3, AC-4)*

## Implementation Notes
- Added `body.has-accel-pad` layout offset in `src/style.css` / `src/ui/TouchController.ts` so `#hud-interact-btn` clears `#btn-accel` cleanly on Mobile Classic Buttons, and replaced `InputState.skillHeld` with `InputState.accelHeld` across `src/types.ts`, `src/ui/TouchController.ts`, `src/ui/UIManager.ts`, and `src/main.ts`.

## Verification Checklist
### Build & Static Checks
- [x] `npx tsc --noEmit` passes with zero errors.
- [x] `npx tsc -p tsconfig.server.json --noEmit` passes with zero errors.
- [x] `npm run build` succeeds cleanly.
- [x] `npm run build:server` succeeds cleanly.

### System Integration & Wiring
- [x] No stale `isHoldSkill` or active-`accelerate` activation branches remain across `src/types.ts`, `src/skills/SkillManager.ts`, `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, and `src/main.ts`.
- [x] `/healthz` responds `200 OK` with `Cache-Control: no-store` and CORS headers both directly on server port and through Vite `/healthz` proxy.
- [x] Cached coin/skill textures and overhead sprites clean up properly on match reset/clear with zero stealth leaks for invisible opponents.

### Functional & Acceptance Checks
- [x] **AC-1:** Launch Solo & MP — confirm all 11 road item spots render double-sided spinning coins displaying `spikes`, `barrel`, `jammer`, and `rocket` icons on both faces, rotating smoothly above their ground rings.
- [x] **AC-2:** Equip `Road Blocker` (3), `Jump` (2), and `Boom` (2) — confirm match starts at `1` charge, recharges sequentially to max, prevents mid-air double-jump, persists charges across MP respawns, displays corner `A`/`P` and charge count badges across pickers and HUD/Touch, and syncs back-to-back casts in MP.
- [x] **AC-3:** Equip `Accelerate` from `Passive Abilities` — confirm HUD slot is non-clickable with `P` badge, holding Drift straight forward engages `1.5×` speed + drains gas, holding Drift + steering drifts without draining gas, Mobile Joystick shows `ACCEL / DRIFT`, and Mobile Classic Buttons shows the `ACCEL` button above the steer row.
- [x] **AC-4:** Open the game — confirm `/healthz` is pinged automatically on boot, MP Entry/Lobby and MP in-match HUD (below radar) display live Ping (hidden in Solo), and toggling `FPS COUNTER` in Settings persists and toggles live FPS below the radar.
- [x] **AC-5:** Cast every Active skill and trigger reactive Passives (`Apex Drifter`, `Role Model Wanted`, `Guardian Max Shield`) in Solo & MP — confirm distinct 3D VFX and depth-tested overhead skill icons pop above the caster, occlude behind buildings, and never appear for invisible rivals.
