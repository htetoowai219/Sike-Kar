# Code Review: `feat/multiplayer` — Sike-Kar Drift Multiplayer (`2026-12-07`)

- **Project Mode:** `Prototype / MVP` (`Tracer Bullet` build approach per `docs/scope/SCOPE.md`)
- **Scope:** 29 files (16 modified, 13 untracked across `server/`, `src/shared/`, `src/net/`, client gameplay/UI, and `docs/scope/`, excluding `pnpm-lock.yaml` and build outputs)
- **Reviewer:** Read-only `research` subagent (`pro` model) + targeted verification spot-checks (read-only typecheck `./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/tsc -p tsconfig.server.json` exited `0`)
- **Initial Verdict:** **Blocked**
- **Post-Fix Verdict:** **Approved (All 5 Blockers & 5 Majors Resolved & Re-Verified)**

## Resolution Update (`2026-12-07`)
All 5 Blockers and 5 Majors below were fixed and re-verified with exit code `0`:
- Client & Server Builds: `npm run build` (`tsc --noEmit && vite build`, `dist/assets/index-JqubXdd6.js` `729.34 kB`) & `npm run build:server` (`dist-server/index.mjs` `88.5kb`) -> exit `0`.
- Targeted Review-Fix WS/HTTP Suite (`verify_review_fixes.mjs` on port `4397`): exit `0` (verified malformed `Host` HTTP/WS & NUL byte `%00` rejection without crash, stacked skill cooldown re-use at `2.2s`, inverted `pvp_ram` rejection from stationary victim, `report_score` `>1500` clamping, and stale pre-respawn pose rejection preserving spawn protection).
- Full 2-Client WS Suite (`verify_mp_ws.mjs` on port `4399`): exit `0` (`AC-1`–`AC-5`, including backward-rolling `-fwd` Rolling Barrel impact on rival & cop).
- Headless Chrome WebGL 2-Tab + Solo Suite (`verify_browser_ac6.mjs` on port `4398`): exit `0` (verified Solo Mode `speed = 2.94`, `#cop-hp-layer` visible in MP, `#hud-heat-stars` Heat `1`, `POLICE DISPATCH IN 15s`, `2` synced cruisers in Tab 1 & Tab 2, minimap markers, clean exit, `0` console/runtime errors).

## Summary
The multiplayer implementation establishes a solid shared-geometry foundation (`src/shared/townGeometry.ts`), clean XSS-safe DOM rendering (`src/ui/UIManager.ts`), and cohesive server-authoritative room/police management (`server/roomManager.ts`, `server/policeSim.ts`). However, the diff currently has **5 confirmed Blockers**—an unauthenticated server crash DoS on malformed HTTP/WS URLs or NUL bytes, opposite-direction Barrel physics between server and clients, dropped legitimate skills after cooldown reductions, discarded knockback impulses on the client controller, and a permanently hidden multiplayer police HP bar layer—alongside **5 Major** integration/race bugs that should be resolved before merging.

## Blockers

### 🔴 1. Rolling Barrel rolls in opposite directions on server vs. clients — `server/policeSim.ts:432-441` / `src/gameplay/ItemManager.ts:358-380`
- **Problem:** `ItemManager.spawnItemDeployment` spawns `barrel` behind the rider (`originX - this.tmpFwd.x * 2.0`, `originZ - this.tmpFwd.z * 2.0`) and rolls it backward (`this.tmpFwd.clone().multiplyScalar(-19.5)`), whereas `PoliceRoomSim.spawnItem` spawns the authoritative server barrel in front (`x + fwd.x * 2.0`, `z + fwd.z * 2.0`) and rolls it forward (`fwd * 19.5`), despite both sharing the same `(-sin(yaw), -cos(yaw))` forward basis.
- **Impact:** In multiplayer, clients see the barrel roll behind the thrower while the authoritative server barrel invisibly hits cops and rivals in front of the thrower.
- **Suggested Fix:** Negate `fwd` for barrel spawn position and velocity in `server/policeSim.ts:436-437` (`pos: { x: x - fwd.x * 2.0, y: y + 0.55, z: z - fwd.z * 2.0 }`, `vel: { x: -fwd.x * speed, y: 0, z: -fwd.z * speed }`).

### 🔴 2. Server skill cooldown guard drops legitimate skills after Fare Delivery (-25%) or Laphet Yay (-40%) — `server/policeSim.ts:498-515`
- **Problem:** Delivering a fare reduces active skill cooldown by 25% (`src/main.ts:598`) and collecting Laphet Yay tea reduces it by 40% (`src/main.ts:1485`), legitimately shortening cooldowns on `boom` (18s), `jump` (9s), `time_trace` (20s), and `invisible` (20s) below the hardcoded server `minCooldownMs` floors (`16000`, `7000`, `18000`, `18000` in `server/policeSim.ts:500-507`). Additionally, `server/roomManager.ts:715-717` sets `member.pose.invisible = true` before checking whether `handleSkillAction` returned `true`.
- **Impact:** Using a skill immediately after a fare delivery or tea pickup consumes the client cooldown while the server silently rejects `use_skill`, resulting in 0 damage / missing rival FX / missed cop stealth redirection.
- **Suggested Fix:** Lower `minCooldownMs` in `server/policeSim.ts` to allow legitimate stacked reductions (or subtract cooldown credit on `lastSkillAt` in `server/roomManager.ts` on fare delivery), and set `member.pose.invisible = true` only after `if (!ok) return;`.

### 🔴 3. All PvP / Cop / Item knockback impulses are overwritten before moving the car — `src/physics/SikeKarController.ts:265-275`, `320-325`, `515-518`
- **Problem:** `applyMpSabotageHit` (`266-267`) and `resolveRivalCollisions` (`322-323`) write knockback/bounce velocity into `this.velocity.x` / `this.velocity.z`, but every frame `SikeKarController.update()` executes `this.velocity.copy(this.tmpFwd).multiplyScalar(this.speed)` (`516`) before integrating `this.velocity * dt` (`517-518`).
- **Impact:** Server knockback impulses (`Boom!` 14 m/s, `Barrel` 12 m/s, `Firecrackers` 11 m/s, `PvP Ram` up to 16 m/s, `Cop Ram` 9.5 m/s) and rival bounce impulses are discarded every frame except for the initial `0.25m` position nudge.
- **Suggested Fix:** Track a separate decaying `knockbackVel` vector integrated into `this.position` each frame alongside `this.velocity * dt` before world collider resolution.

### 🔴 4. Police HP bars (`#cop-hp-layer`) remain permanently hidden in Multiplayer — `src/ui/UIManager.ts:1755`
- **Problem:** While `src/main.ts:1681` projects `copBars` for both Solo and Multiplayer and calls `ui.syncCopHealthBars(copBars)`, `UIManager.setGameState()` (`src/ui/UIManager.ts:1755`) sets `this.copHpLayerEl.classList.toggle('hidden', state !== 'playing' || this.sessionMode === 'multiplayer')`, where `.hidden` enforces `display: none !important`.
- **Impact:** Damaged and stunned police cruisers never display floating HP or stun bars in multiplayer matches (violating Phase 04 `AC-2`).
- **Suggested Fix:** Change `src/ui/UIManager.ts:1755` to `this.copHpLayerEl.classList.toggle('hidden', state !== 'playing');`.

### 🔴 5. Uncaught `new URL` and `fs.stat` NUL-byte throws crash the Node server — `server/index.ts:39`, `67-86`, `106`
- **Problem:** `new URL(req.url ?? '/', \`http://${req.headers.host ?? 'localhost'}\`)` on lines `39` and `106` is unguarded against malformed `Host` headers or malformed URLs (`ERR_INVALID_URL`), and a `%00` path segment (`decodeURIComponent('/foo%00bar')`) passes prefix validation on line `76` and causes `fs.stat(resolved, ...)` (`82`) to throw synchronously (`ERR_INVALID_ARG_VALUE`).
- **Impact:** Any unauthenticated malformed HTTP or WebSocket upgrade request crashes the Node process and drops all active multiplayer rooms.
- **Suggested Fix:** Wrap both `new URL(...)` calls in `try/catch` (returning `400` on HTTP / `socket.destroy()` on `upgrade`) and reject `decodedPath.includes('\0')` with `400 Bad Request` before path resolution.

## Major

### 🟠 1. `resolveRivalCollisions` reverses attacker/target roles when a stationary victim has a lower `playerId` — `src/physics/SikeKarController.ts:327-335` / `server/policeSim.ts:640-668`
- **Problem:** `isInitiator` evaluates `Math.abs(this.speed) >= Math.abs(rival.speed) - 1.0 || localId < rival.id`. Because `|| localId < rival.id` is unconditional, a parked player A (`0 m/s`) with a lexicographically smaller ID than a fast rammer B (`20 m/s`) becomes the initiator and emits `pvp_ram` with A as attacker and B as target.
- **Impact:** The faster rammer takes full incoming ram damage while the stationary victim avoids damage or gets hit with counter-damage when speeds differ.
- **Suggested Fix:** Gate the `localId < rival.id` tie-breaker strictly on near-equal speeds (`<= 1.0 m/s` difference), and cross-check attacker/target velocities on the server.

### 🟠 2. Active skills (`Invisible`, `Tar`, `Time Trace`) persist across wreck/bust/respawn and desync visibility — `src/main.ts:727-740`, `793-806`, `1614`; `src/skills/SkillManager.ts:101-103`, `285-358`
- **Problem:** Entering `mpRespawning` does not clear active skills, and `skills.update()` keeps running during respawn. On respawn, `player.resetAt()` restores opaque car materials while `skills.isInvisible()` can still return `true` (sending `invisible: true` in poses), and `Time Trace` continues recording the death coordinates during the 3s cooldown.
- **Impact:** Players can appear opaque locally while staying invisible in server poses/rivals, or Time Trace back onto their death location after respawning.
- **Suggested Fix:** Cancel active skill effects (`activeRemaining`, stealth visual, `tar_stop`, `traceHistory`, and `traceAnchorMesh.visible`) upon wreck/bust, and pause `traceHistory` sampling while `mpRespawning` is active.

### 🟠 3. `onFareAssigned` drops passenger drop-off assignment if Pause/Settings is open during RTT — `src/main.ts:591-594`
- **Problem:** `onFareAssigned` early-returns when `this.state !== 'playing'`, unlike `onRaceState`, `onFareDelivered`, and `onPlayerRespawned`.
- **Impact:** Pressing `F` and immediately opening Pause/Settings during network round-trip leaves the server with an active `carriedFare` while the client never receives the drop-off destination.
- **Suggested Fix:** Align the guard with `onRaceState` (`this.state !== 'playing' && this.state !== 'paused'`).

### 🟠 4. Post-respawn stale-pose race (`protected` lost) & `mpPendingUse` permanent `Q` lock — `server/roomManager.ts:490-503`, `1210-1238`; `src/gameplay/ItemManager.ts:270-282`
- **Problem:** In-flight `pose` packets sent milliseconds before server respawn (`respawning: true, protected: false`) overwrite the newly spawned `member.pose` (`protected: true`) until the next client packet arrives. Separately, if a `use_item` request is rejected server-side (e.g., player busted mid-flight), `item_inventory` is never sent back and `ItemManager.mpPendingUse` stays `true` permanently until a new crate pickup.
- **Impact:** Spawn protection can lapse for a tick after respawn, and `Q` item usage can permanently wedge after a race with bust/wreck.
- **Suggested Fix:** Track `protectedUntil` server-side so stale `respawning: true` poses immediately after respawn cannot strip protection, and reset `mpPendingUse = false` on bust/wreck/respawn.

### 🟠 5. `handleReportScore` drops valid high-combo drifts (`> 1500`) and concurrent score events (`< 150ms`) — `server/roomManager.ts:803-820`
- **Problem:** `handleReportScore` discards (`return;`) any `delta > 1500` instead of clamping, and silently drops any packet arriving within `150ms` of the previous `report_score`.
- **Impact:** High-multiplier drifts (`10×`) or smashing props + finishing a drift within `150ms` award 0 server points while incrementing local HUD `this.score`, desyncing the HUD scoreboard from standings.
- **Suggested Fix:** Clamp `delta` to `MP_DRIFT_SCORE_REPORT_MAX` (`1500`) rather than rejecting, and batch/throttle `report_score` deltas client-side over `~160ms`.

## Minor & Nits
- 🟡 `src/net/MultiplayerClient.ts:98-150` — Socket drop between `open` and `room_joined` does not trigger `onDisconnected` (leaving `#screen-mp-entry` buttons disabled), and stale socket handlers do not check `this.ws === ws`.
- 🟡 `src/gameplay/ObjectiveManager.ts:440-459` — `mpClaimSentForSlot` / `mpDropoffSent` latch until leaving the 6m/7m zone, locking `F` if the 20Hz server pose lags slightly outside range.
- 🟡 `src/entities/PoliceManager.ts:148`, `208-216` — `mpTargets` allocates a new `{ x, y, z, yaw, speed }` object per cop every frame only to read it immediately in the same loop.
- 🟡 `server/roomManager.ts:1246-1260` — After `bustedProgress` decays to `0`, `anyBustedActive` stops broadcasting `race_state`, leaving `#busted-banner` stuck at a low percentage until the `2s` periodic sync.
- 🟡 `src/gameplay/ItemManager.ts:578-627`, `159-169` — In MP, `spikes`/`barrels` only disappear on `police.units` contact (lingering after hitting a rival) and expire without `.dispose()` on Three.js geometry/material.
- 🟡 `src/main.ts:808-843`, `1016-1086` — Exiting or returning to lobby does not call `skills.reset(...)` (leaving the Time Trace ring in-scene), and `onMatchEnded` freezes lingering hazards behind Match Over.
- 🟡 `src/entities/RemotePlayerManager.ts:238-241`, `329-357` — Respawning rivals lerp across town for one snapshot instead of snapping, and floating nameplates remain visible on `invisible` and `respawning` rivals.
- 🟡 `src/ui/UIManager.ts:1015-1023` — On non-HTTPS LAN origins where `navigator.clipboard` is undefined, optional chaining skips `.catch()`, showing `COPIED!` without revealing the fallback URL input.
- 🟡 Dead code: `PoliceRoomSim.getPlayerTarSlowFactor()` (`server/policeSim.ts:342-354`), `ItemManager.clearMpInventoryOnWreck()` (`src/gameplay/ItemManager.ts:246-254`), and `TownWorld.getMainAvenueSpawnPoints()` (`src/world/TownWorld.ts:1556-1569`, duplicating `TOWN_MAIN_AVENUE_SPAWNS`).
- ⚪ `server/roomManager.ts:574-591` — Triggers two back-to-back `race_state` broadcasts when a fare drop-off also triggers `heat_up`.
- ⚪ `server/index.ts:31-36`, `182-189` — `fs.createReadStream(filePath)` lacks an `.on('error')` handler, and `shutdown()` waits on open WS connections instead of closing them cleanly.
- ⚪ `server/policeSim.ts:519-522` — `tar_stop` leaves `tarWindowStartAt` set, and `tar_drop`'s `150ms` check vs client `220ms` interval can drop puddles under WS jitter.
- ⚪ `src/main.ts:301-304` & `src/ui/UIManager.ts:1569` — Updating name in lobby updates `this.mpName` in memory, while returning to `mp_entry` leaves the previous value in `#mp-name-input`.
- ⚪ `src/types.ts:295-297` — `WORLD_HALF_SIZE`, `SIKE_KAR_RADIUS`, and `POLICE_RADIUS` remain duplicated alongside `src/shared/townGeometry.ts:39-41` and `src/shared/protocol.ts:38`.

## Strengths
- **Zero-dependency shared geometry (`src/shared/townGeometry.ts` & `src/world/TownWorld.ts`):** Cleanly shares exact building colliders, flyover ramp height, line-of-sight checks, and road-graph BFS between Three.js and the Node server without pulling Three.js into the backend or disrupting Solo Mode.
- **XSS-safe DOM & protocol validation (`src/ui/UIManager.ts`, `src/shared/protocol.ts`, `server/roomManager.ts`):** User-controlled strings (`name`, `code`, notices) are mounted strictly via `.textContent`/`createElement`, and colors, skills, and fare indices are checked against allowlists.
- **Cohesive room & police pursuit state (`server/roomManager.ts`, `server/policeSim.ts`):** Host migration, slot reuse, forfeit handling (`opponents_left`), rematch resets, `192m–336m` landmark drop-off banding, and `42m` invisibility target switching are cleanly structured.
