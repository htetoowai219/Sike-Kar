# 05. True Opponent Invisibility & Mobile Landscape Prompt

- **Date:** 2026-12-07
- **Phase:** 05 — True Opponent Invisibility & Mobile Landscape Prompt
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** TypeScript, Vite, Three.js, DOM/CSS overlays, Browser Fullscreen API (`requestFullscreen` / `webkitRequestFullscreen`), Browser Screen Orientation API (`screen.orientation.lock('landscape')`)

## Summary
Fix two post-multiplayer UX and gameplay issues without introducing new dependencies. First, make multiplayer Invisibility truly hide the invisible player's 3D Sike-Kar, floating nameplate, minimap/radar indicators, and remote damage-number leaks from rival clients while keeping local 25% opacity stealth feedback and physical car collisions intact. Second, add a strict mobile portrait-to-landscape gate and an opening dismissible fullscreen prompt so mobile players are encouraged into fullscreen and blocked from playing in portrait.

## Rationale & Trade-Offs
- **Chosen direction:** Enforce true invisibility on the client rendering/HUD projection layer (`RemotePlayerManager` + `UIManager`) while keeping `pose.invisible` relayed by the server and keeping `getRivalColliders()` active so ramming/AoE sabotage still works naturally; implement mobile gating inside `UIManager` + `style.css` driven by `platformMode === 'mobile'` and live viewport dimensions.
- **Runner-up considered:** Stripping invisible player poses completely on the server (`server/roomManager.ts`) or adding an ad-hoc `localStorage` flag for fullscreen dismissal. Server-side pose stripping would break physical collisions, interpolation continuity on re-entry, and AoE hits; `session`-scoped in-memory prompt dismissal ensures returning players on mobile still get the fullscreen prompt on opening the website.
- **Trade-off accepted:** Remote pose packets still reach clients while invisible (needed for collision & AoE hit sync), so visual hiding is enforced in client presentation rather than anti-cheat packet suppression (consistent with `SCOPE.md` non-goals).

## Requirements & Acceptance Criteria
- **AC-1:** When a player activates Invisibility in a multiplayer match, all rival clients hide that player's entire 3D Sike-Kar (`root.visible = false`, including driver/passenger/shadow), omit their floating nameplate, and omit both in-radar chevrons and off-radar rim markers for the full stealth duration.
- **AC-2:** The invisible player still sees their own Sike-Kar in 25% opacity ghosted stealth visual (`setStealthVisual(true)`), and when stealth ends (or on bust/respawn), rival clients immediately restore full opaque visibility (`root.visible = true`) and UI markers.
- **AC-3:** Physical vehicle-to-vehicle collisions (`resolveRivalCollisions`) and AoE item/skill hits remain active while a rival is invisible, without spawning remote floating damage/impact markers that leak a hidden rival's position.
- **AC-4:** On mobile (`platformMode === 'mobile'`), opening the website in portrait displays a full-screen `#mobile-landscape-gate` blocking all menus and gameplay until the viewport becomes landscape (`window.innerWidth >= window.innerHeight`), featuring a one-tap `"ENTER FULLSCREEN & ROTATE"` action and graceful fallback copy for browsers (such as iOS Safari) that block programmatic fullscreen/orientation lock.
- **AC-5:** On mobile (`platformMode === 'mobile'`), when in landscape on page load and not yet in fullscreen (on browsers supporting Fullscreen API), a dismissible `#mobile-fullscreen-prompt` appears once per page load (`"PLAY IN FULLSCREEN"` / `"NOT NOW"`); desktop (`platformMode === 'pc'`) never sees either mobile overlay.
- **AC-6:** Rotating back to portrait mid-match while in `platformMode === 'mobile'` re-engages `#mobile-landscape-gate`, suppresses touch input, and auto-pauses Solo runs (while Multiplayer keeps running live behind the gate).

## Technical Design

### Files & Module Layout
- `src/entities/RemotePlayerManager.ts` — Hide `rival.mesh.root.visible` when `rival.invisible`, skip invisible rivals in `getProjectedNameplates()` and `getRadarMarkers()`, and suppress remote hit-leak position lookups in `getRivalPosition()`.
- `src/ui/UIManager.ts` — Remove obsolete invisible-alpha branch in radar drawing; add `#mobile-landscape-gate` and `#mobile-fullscreen-prompt` DOM, orientation/fullscreen state machine, one-tap fullscreen + landscape lock helper, and `onPauseGame` trigger on mid-run Solo portrait rotation.
- `src/style.css` — Style `#mobile-landscape-gate` (animated/clear rotate-phone graphic, high `z-index` blocker, safe-area padding) and `#mobile-fullscreen-prompt` matching existing Burmese teak/amber UI theme.
- `src/main.ts` — Ensure `UIManager` receives live portrait/touch suppression state (zeroing touch input when gate is open, keeping `mpRivalsCount` debug accurate via `getRivalColliders().length`, and auto-pausing Solo runs if rotated to portrait).

### Data Model / State Shape
- `RemotePlayerManager`:
  - `RemoteRival.invisible: boolean` — drives `rival.mesh.root.visible = !invisible` (while `setStealthVisual(false)` remains untouched on remote meshes so reappearance is always crisp/opaque unless respawning/protected).
- `UIManager` mobile gate/prompt state:
  - `mobileGateOpen: boolean` — `isMobileMode && window.innerHeight > window.innerWidth`
  - `fullscreenPromptDismissed: boolean` — initialized `false` once per page load; set `true` when user clicks `"PLAY IN FULLSCREEN"` or `"NOT NOW"` (or when Fullscreen API is unsupported).
  - `supportsFullscreen(): boolean` — checks `document.documentElement.requestFullscreen` or vendor `webkitRequestFullscreen`.

### Interface Surface (UI Screens & Helpers)
- **`#mobile-landscape-gate`** (root-level overlay inside `#ui-root`, `z-index: 90`):
  - Shown when `platformMode === 'mobile'` and viewport is portrait.
  - Displays rotate-phone icon, `"ROTATE TO LANDSCAPE"`, concise guidance text, and `"ENTER FULLSCREEN & ROTATE"` button (hidden if neither Fullscreen nor `screen.orientation.lock` is supported, showing manual rotate instruction instead).
- **`#mobile-fullscreen-prompt`** (modal overlay inside `#ui-root`, `z-index: 80`):
  - Shown once per load when `platformMode === 'mobile'`, viewport is landscape (`!mobileGateOpen`), `!document.fullscreenElement`, `!fullscreenPromptDismissed`, and `supportsFullscreen()`.
  - Actions: `"PLAY IN FULLSCREEN"` (calls `enterFullscreenAndLandscape()`, dismisses prompt) and `"NOT NOW"` (dismisses prompt for this session).
- **Orientation & Fullscreen Helper (`enterFullscreenAndLandscape()`):**
  - Calls `requestFullscreen()` (awaiting promise safely with `.catch(() => {})`), then attempts `screen.orientation?.lock?.('landscape').catch(() => {})` inside the same user gesture.

### Value Sourcing & Key Invariants
- **Rival invisibility state:** Sourced from `RemotePoseEntry.invisible` (originating in `SkillManager.isInvisible()`, relayed at 20Hz via `server/roomManager.ts`, cleared on bust/respawn). Invariant: `rival.mesh.root.visible === !rival.invisible`, `getProjectedNameplates()` and `getRadarMarkers()` never include `rival.invisible === true`.
- **Rival physical collision:** Sourced from `getRivalColliders()` (all non-respawning, non-protected rivals regardless of `invisible`). Invariant: `getRivalPosition(id)` returns `null` when `rival.invisible` so `onPlayerHit` does not spawn mid-air floating damage numbers on hidden opponents.
- **Mobile detection & orientation:** Sourced from `settings.platformMode === 'mobile'` and `window.innerHeight > window.innerWidth` (re-evaluated on `resize`, `orientationchange`, `fullscreenchange`, and `applySettings()`). Invariant: `platformMode === 'pc'` never activates `#mobile-landscape-gate` or `#mobile-fullscreen-prompt`.

## Build Plan
- [x] 1. Update `src/entities/RemotePlayerManager.ts` so `rival.invisible` hides `rival.mesh.root.visible`, excludes rivals from `getProjectedNameplates()` and `getRadarMarkers()`, and returns `null` from `getRivalPosition()` while keeping `getRivalColliders()` active; update `src/ui/UIManager.ts` radar loop and `src/main.ts` debug counter (`getRivalColliders().length`). *(satisfies AC-1, AC-2, AC-3)*
- [x] 2. Add `#mobile-landscape-gate` and `#mobile-fullscreen-prompt` templates and responsive styling in `src/ui/UIManager.ts` and `src/style.css` above all screens/HUD/touch layers. *(satisfies AC-4, AC-5)*
- [x] 3. Implement `evaluateMobilePrompts()`, `enterFullscreenAndLandscape()` (with `requestFullscreen` + `screen.orientation.lock('landscape')` fallback), touch-layer suppression (`isMobileGateOpen`), and mid-match Solo auto-pause in `src/ui/UIManager.ts` and `src/main.ts`. *(satisfies AC-4, AC-5, AC-6)*

## Implementation Notes
- Added `webkitRequestFullscreen` / `webkitExitFullscreen` / `webkitFullscreenElement` / `webkitfullscreenchange` vendor fallbacks alongside standard Fullscreen API checks, plus an `orientationchange` viewport listener in `src/main.ts` and an `isMobileGateOpen()` guard on `resumeGame()` / keyboard gameplay actions so portrait gating blocks all inputs cleanly while keeping Multiplayer active underneath.

## Verification Checklist
### Build & Static Checks
- [x] `npm run build` (`tsc --noEmit && vite build`) passes with zero errors.
- [x] `npm run build:server` passes with zero errors.

### System Integration & Wiring
- [x] `RemotePlayerManager` cleanly hides and restores `mesh.root.visible` across `invisible: false -> true -> false` and respawn/bust transitions without leaving ghosted opacity stuck.
- [x] `UIManager` orientation/fullscreen listeners update `#mobile-landscape-gate`, `#mobile-fullscreen-prompt`, and `TouchController` visibility cleanly across `resize`, `orientationchange`, `fullscreenchange`, and `applySettings`.

### Functional & Acceptance Checks
- [x] **AC-1 & AC-2:** Two-client MP test confirms activating Invisibility hides the opponent's 3D Sike-Kar, nameplate, and radar/rim marker on the rival screen while the caster still sees their own ghosted car, and all visuals return when stealth ends.
- [x] **AC-3:** Driving into an invisible opponent still triggers physical vehicle collision without rendering remote floating damage text over empty air.
- [x] **AC-4 & AC-5:** Mobile viewport in portrait shows `#mobile-landscape-gate` blocking landing/lobby/HUD; rotating to landscape clears the gate and shows `#mobile-fullscreen-prompt` once (dismissible via `"NOT NOW"` or `"PLAY IN FULLSCREEN"`); PC mode shows neither overlay.
- [x] **AC-6:** Rotating a mobile viewport back to portrait during an active Solo run opens `#mobile-landscape-gate` and pauses the Solo match; during Multiplayer, the gate blocks portrait play while the live match continues underneath.
