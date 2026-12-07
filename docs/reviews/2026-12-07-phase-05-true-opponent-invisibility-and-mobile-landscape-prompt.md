# Code Review: Phase 05 — True Opponent Invisibility & Mobile Landscape Prompt (`2026-12-07`)

- **Project Mode:** Prototype / MVP
- **Scope:** 4 source files (`src/entities/RemotePlayerManager.ts`, `src/main.ts`, `src/style.css`, `src/ui/UIManager.ts`) + Phase 05 plan & scope docs (uncommitted on `main`)
- **Reviewer:** `research` subagent (`pro`)
- **Verdict:** Changes requested

## Summary
Phase 05 cleanly hides invisible multiplayer opponents (`root.visible = !invisible`, omitted nameplates/radar markers, suppressed remote hit-leak lookups) while preserving physical collisions, and implements responsive mobile portrait gating and fullscreen prompting with defensive browser API fallbacks. However, a **Major** state-tracking bug causes the opening `#mobile-fullscreen-prompt` dialog to pop up over an active race if a player entered fullscreen via the portrait gate and later exits fullscreen, alongside a **Minor** HUD rider-count leak when a rival turns invisible and two minor dead-code cleanups.

## Major
### 🟠 Opening fullscreen prompt pops up mid-match after entering fullscreen from portrait gate — `src/ui/UIManager.ts:1215-1221`, `src/ui/UIManager.ts:1365-1371`
- **Problem:** `fullscreenPromptDismissed` (`src/ui/UIManager.ts:240`) is only set to `true` inside `#btn-mobile-fs-enter` (`src/ui/UIManager.ts:1224`) and `#btn-mobile-fs-dismiss` (`src/ui/UIManager.ts:1229`). When a mobile player opens the site in portrait, taps `"ENTER FULLSCREEN & ROTATE"` (`#btn-mobile-gate-fs` at `src/ui/UIManager.ts:1215`), enters gameplay, and later exits fullscreen (via `#btn-hud-fullscreen` or system Back/Esc), `onFullscreenChanged` runs `evaluateMobilePrompts()`, sees `!this.isFullscreenActive() && !this.fullscreenPromptDismissed`, and displays `#mobile-fullscreen-prompt`.
- **Impact:** The opening `"PLAY FULLSCREEN"` modal (`z-index: 80`) interrupts an active Solo or Multiplayer race, and unlike `#mobile-landscape-gate`, `#mobile-fullscreen-prompt` neither auto-pauses Solo runs nor suppresses gameplay inputs (`src/main.ts:1396`) or touch visibility (`src/ui/UIManager.ts:1302-1307`), leaving the car driving underneath the dialog.
- **Suggested Fix:** Set `this.fullscreenPromptDismissed = true` whenever fullscreen becomes active inside `evaluateMobilePrompts()` (before computing `showFullscreenPrompt`) and/or inside `#btn-mobile-gate-fs` once fullscreen activates, and gate `showFullscreenPrompt` so it only shows on non-gameplay screens (`this.currentState === 'landing' || this.currentState === 'mp_entry' || this.currentState === 'mp_lobby'`).

## Minor & Nits
- 🟡 `src/ui/UIManager.ts:2203-2207`, `src/main.ts:1752-1766` — `#hud-balance-sub` computes `FIRST TO ${this.mpFareTarget} FARES (${rivals.length + 1} RIDERS)` from `this.remotePlayers.getRadarMarkers()` (`rivals`), which drops by 1 whenever an opponent activates Invisibility (and prints `"1 RIDERS"`), leaking stealth activation on the HUD. Pass total active rider count from `this.remotePlayers.getRivalColliders().length + 1` instead.
- 🟡 `src/types.ts:16-23`, `src/entities/RemotePlayerManager.ts:317-331` — `RivalRadarMarker.invisible` is now dead (`getRadarMarkers()` skips `rival.invisible` and hardcodes `invisible: false`, and `drawCenteredRadar()` no longer reads it). Remove `invisible` from `RivalRadarMarker` and `getRadarMarkers()`.
- 🟡 `src/ui/UIManager.ts:1351` — `document.body.classList.toggle('mobile-gate-open', nextGateOpen)` toggles an unused class that is not referenced anywhere in `src/style.css` or `src/`.
- ⚪ `src/ui/UIManager.ts:1215-1221`, `src/ui/UIManager.ts:1240-1242`, `src/main.ts:469-470` — On browsers where `orient.lock('landscape')` or `orientationchange` resolves one tick before `window.innerWidth`/`innerHeight` update, `#btn-mobile-gate-fs` can briefly flash `#mlg-fallback-note` until `resize` closes the gate.
- ⚪ `src/ui/UIManager.ts:1343-1384` — Opening `#mobile-landscape-gate` or `#mobile-fullscreen-prompt` does not blur `document.activeElement`, so a connected hardware keyboard could press `Space`/`Enter` on a previously focused control behind the modal.

## Strengths
- **Clean separation of visual hiding vs physics/interpolation (`src/entities/RemotePlayerManager.ts:279-362`):** Hiding `mesh.root.visible` while keeping `getRivalColliders()` and pose interpolation active preserves physical collisions and smooth reappearance without interfering with `SikeKarMesh` spawn-protection opacity pulsing.
- **Defensive mobile browser handling (`src/ui/UIManager.ts:1280-1364`):** `orient?.lock` null-safety, `webkit*` fullscreen fallbacks, capability detection (`supportsFullscreen() || supportsOrientationLock()`), and preserving `#mlg-fallback-note` across portrait resizes handle iOS Safari and locked-orientation devices cleanly.

## Resolution (`2026-12-07`)
- **Fixed all Major, Minor, and Nit findings** across `src/ui/UIManager.ts`, `src/entities/RemotePlayerManager.ts`, `src/types.ts`, and `src/main.ts` (`fullscreenPromptDismissed` auto-marked when fullscreen becomes active + opening prompt gated to non-gameplay states; `#hud-balance-sub` sourced from `getRivalCount() + 1` with singular/plural `"RIDER"/"RIDERS"`; dead `RivalRadarMarker.invisible` and `body.mobile-gate-open` removed; `120ms` debounce on fallback note & `orientationchange` layout settle; background `document.activeElement` blurred when mobile modal opens).
- **Re-verified:** `npm run build && npm run build:server` passed (exit `0`), and all `11/11` checks in the live Chrome CDP suite (including exiting fullscreen mid-match after portrait-gate entry and stable `(2 RIDERS)` HUD counter during opponent invisibility) exited `0`.

