# 11. Multi-Step Visual Tutorial

- **Date:** 2026-12-10
- **Phase:** 11 — Multi-Step Visual Tutorial
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** Existing TypeScript + Vite + vanilla DOM/CSS (`src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`), browser `localStorage`, and static WebP assets under `public/assets/tutorial/`. Zero new runtime dependencies.

## Summary
Adds a responsive 6-slide visual onboarding modal (`#screen-tutorial`) styled in Sike-Kar Drift's teak/ochre `ticket-shell` aesthetic, covering Controls, Game Objective, Abilities, On The Map, Singleplayer, and Multiplayer while preserving the existing Street Manual (`#screen-guide`) as the detailed reference. The tutorial auto-opens once for first-time players (persisted in `localStorage`, skipped on `?room=` invite links, and deferred behind mobile entry prompts) and can be re-opened anytime from a Landing `TUTORIAL` button or an in-game `?` HUD utility button. Visual slots combine the 5 newly generated control icons in `Assets/` (converted to WebP), existing skill/item/UI icons, CSS mini-UI mockups for Slide 6, and 5 live 3D gameplay screenshots captured via a browser playtest subagent during `/develop`.

## Rationale & Trade-Offs
- **Chosen direction:** Render `#screen-tutorial` as a dedicated modal overlay controlled by `UIManager` + `main.ts` rather than adding a new `GameState` enum variant. This keeps `#screen-landing` and `#hud` mounted cleanly underneath, lets Solo runs pause/resume directly without flashing `#screen-pause`, and lets Multiplayer stay live underneath just like `#full-map-overlay`.
- **Runner-up considered:** Adding `'tutorial'` to `GameState` and routing through `setGameState()` like `'guide'`. Skipped because `'guide'` hides the HUD and forces returning through `'paused'`/`'landing'`, whereas the in-game `?` button needs to return straight to driving on close.
- **Trade-off accepted:** Tutorial content is static English copy and static WebP visuals (no interactive playable driving sandbox or per-step localization) to keep Prototype/MVP scope lean and fast to ship.

## Requirements & Acceptance Criteria
- **AC-1 (First-Visit Auto-Open & Persistence):** First-time visitors without `sike_kar_tutorial_seen_v1` in `localStorage` automatically see Slide 1 of the tutorial on Landing. Clicking `SKIP`, `GOT IT!`, or pressing `Esc` marks `sike_kar_tutorial_seen_v1 = "1"` so subsequent visits/reloads never auto-open it.
- **AC-2 (Invite Link & Mobile Prompt Gating):** Opening the app with a valid `?room=XXXX` invite link skips tutorial auto-open so the player goes straight to Multiplayer Entry. On mobile viewports, first-visit auto-open waits until both `#mobile-landscape-gate` and `#mobile-fullscreen-prompt` are cleared rather than rendering underneath or clobbering them.
- **AC-3 (Landing & In-Game Entry Points):** Landing (`#screen-landing`) displays a `TUTORIAL` button (`#btn-landing-tutorial`) positioned between `.landing-play-row` (`PLAY`/`MULTIPLAYER`) and `.ticket-sub-btns` (`GUIDE`/`SETTINGS`). In-match HUD displays a `?` button (`#btn-hud-tutorial`) in `.hud-util-row` beside Mute and Pause. Both open the tutorial at Slide 1. Existing Street Manual (`#screen-guide`) stays intact and reachable from Landing and Pause.
- **AC-4 (In-Game Solo Pause & MP Live Behavior):** Opening the tutorial via `?` during a Solo match (`state === 'playing'`) pauses simulation, continuous engine/siren audio, right-click drift, and any open full-map overlay; closing the tutorial resumes directly into `playing` (unless the mobile portrait gate opened in the meantime). In Multiplayer (`state === 'playing'`), the world stays live underneath while the tutorial is open and closing returns immediately to driving.
- **AC-5 (6-Slide Wireframe Fidelity & Visual Assets):** All 6 slides faithfully match the user's wireframe structure and copy:
  1. **Controls:** PC (`WASD` + `SPACE`/`RIGHT CLICK` icons) | Mobile (`Joystick` vs `Buttons` icons) + `"Drifting Gives a Speed Boost!"` footer.
  2. **Game Objective:** `"PICK UP passengers and DROP them OFF to earn FAREs"` + side-by-side `PASSENGER` and `DROP-OFF ZONE` gameplay screenshots.
  3. **Abilities:** `"Pick 1 ABILITY before each match"` + split `Active` (`'E'` / tap icon, cyan accent border, existing active skill icons) | `Passive` (auto/conditional, gold accent border, existing passive skill icons).
  4. **On The Map:** 3 horizontal rows (`POLICE`, `ITEMS` with `'Q'` / tap icon + 4 existing item icons, `TEA & Obstacles` with `laphet-yay.webp` + screenshot).
  5. **Singleplayer:** Left stacked `Survival` (`mode-survival.webp`) & `Infinite` (`mode-infinite.webp`) cards + right tall `Pagoda Portal` screenshot.
  6. **Multiplayer!:** Hero tagline + 2-column CSS mini-UI mockups (`Create a room` / share code `YGN7` | `Enter a ROOM CODE and JOIN`).
  Every `/assets/tutorial/*.webp` image includes a clean in-theme `onerror` fallback so broken image icons never appear.
- **AC-6 (Navigation & Input Isolation):** Players can navigate slides via `BACK`, `NEXT` (becomes `GOT IT!` on Slide 6), clickable 6-dot progress indicators, `SKIP` (top-right), keyboard (`ArrowRight`/`Enter`, `ArrowLeft`, `Escape`), and horizontal touch swipe (`>= 44px`). While the tutorial is open, gameplay hotkeys (`Space`, `M`, `E`, `Q`, `F`, `P`, `B`, right-click drift) are suppressed.
- **AC-7 (Desktop & Mobile Landscape Responsiveness):** All 6 slides fit cleanly within both Desktop (`1280×720`+) and Mobile Landscape (`667×375`–`932×430`) viewports with zero horizontal overflow, zero clipped buttons, and no overlap with touch controls (touch controls hide while the tutorial is open).

## Technical Design

### Files & Module Layout
- `public/assets/tutorial/wasd-keys.webp`, `spacebar-key.webp`, `right-click-mouse.webp`, `mobile-joystick.webp`, `mobile-buttons.webp` *(new)* — Converted & optimized WebP control icons sourced from `Assets/*.png`.
- `public/assets/tutorial/passenger.webp`, `dropoff.webp`, `police.webp`, `tea-obstacles.webp`, `pagoda-portal.webp` *(new)* — Cropped WebP in-game 3D screenshots captured via browser subagent playtest during `/develop`.
- `src/ui/UIManager.ts` *(modified)* — Add `#screen-tutorial` markup, `#btn-landing-tutorial`, `#btn-hud-tutorial`, `UIActions` callbacks (`onOpenTutorial`, `onCloseTutorial`), slide state/navigation, swipe listeners, touch-control suppression while open, and mobile-prompt coordination hook.
- `src/main.ts` *(modified)* — Add `TUTORIAL_SEEN_STORAGE_KEY`, first-visit auto-open logic (skip `?room=`, defer behind mobile prompts), `tutorialPausedSolo` simulation pause/resume flag, keyboard routing (`ArrowLeft`/`ArrowRight`/`Enter`/`Escape`), and right-click drift suppression while tutorial is open.
- `src/style.css` *(modified)* — Add `.tutorial-overlay`, `.tutorial-shell`, slide-specific responsive grids (`.tut-controls-grid`, `.tut-obj-grid`, `.tut-abilities-grid`, `.tut-map-rows`, `.tut-sp-grid`, `.tut-mp-grid`), progress dots, fallback card styling, and Mobile Landscape compact media queries.

### Data Model / State Shape
- **Persistence (`localStorage`):**
  - Key: `sike_kar_tutorial_seen_v1`
  - Value: `'1'` once dismissed/completed; absent or any other value = unseen. Wrapped in `try/catch` for restricted storage contexts.
- **Runtime UI State (`UIManager`):**
  - `tutorialOpen: boolean` (default `false`)
  - `tutorialSlideIndex: number` (`0..5`, default `0`)
  - `pendingFirstVisitTutorial: boolean` (set by `main.ts` when unseen and no `?room=`, drained by `evaluateMobilePrompts()` once `!mobileGateOpen && !showFullscreenPrompt && currentState === 'landing'`)
- **Runtime Match State (`main.ts`):**
  - `tutorialPausedSolo: boolean` (default `false`; set `true` when `?` opens tutorial while `state === 'playing' && sessionMode === 'solo'`; freezes simulation loop tick just like `paused` without switching `state` to `'paused'` or showing `#screen-pause`).

### Interface Surface (UI Screens & Actions)
| Surface / Hook | Location | Behavior / States |
|---|---|---|
| `#btn-landing-tutorial` | `#screen-landing` `.ticket-actions` (between `.landing-play-row` and `.ticket-sub-btns`) | Full-width subtle ochre-bordered secondary button (`TUTORIAL`); calls `actions.onOpenTutorial()`. |
| `#btn-hud-tutorial` | `#hud` `.hud-util-row` (left of `#btn-hud-mute`) | Compact square `.util-btn` showing `?` SVG/glyph with `title="How to Play"`; calls `actions.onOpenTutorial()`. |
| `#screen-tutorial` | Overlay modal (`z-index: 42`, above Landing/HUD/Full-Map, below `#mobile-fullscreen-prompt` & `#mobile-landscape-gate`) | Header (slide title + `SKIP` button), swipeable slide stage (`.tut-slide[data-slide="0..5"]`), footer (`BACK` hidden/disabled on Slide 1, 6 clickable dots, `NEXT` / `GOT IT!`). |
| `UIActions.onOpenTutorial` / `onCloseTutorial` | `src/ui/UIManager.ts` ↔ `src/main.ts` | Coordinates Solo pause/resume, audio silencing, `localStorage` persistence, and input suppression. |
| `UIManager.openTutorial(slide = 0)` / `closeTutorial()` / `isTutorialOpen()` / `stepTutorial(delta)` | `src/ui/UIManager.ts` | Manages DOM visibility, active slide & dot state, button label (`NEXT` vs `GOT IT!`), and `syncTouchVisibility()`. |

### Value Sourcing & Key Invariants
- **First-visit status:** Sourced from `window.localStorage.getItem('sike_kar_tutorial_seen_v1') === '1'` · invariant: reading/writing storage never throws in private browsing.
- **Invite-link bypass:** Sourced from existing `inviteRoomCode.length === 4` in `src/main.ts` boot · invariant: if a room invite is present, `pendingFirstVisitTutorial` is never queued.
- **Mobile entry ordering:** Sourced from `UIManager.evaluateMobilePrompts()` (`!nextGateOpen && !showFullscreenPrompt`) · invariant: tutorial never renders over or fights `#mobile-landscape-gate` or `#mobile-fullscreen-prompt`, and auto-opens automatically right after the user dismisses them on Landing.
- **Solo pause invariant:** When `tutorialPausedSolo` is `true`, `main.ts`'s `animate()` loop skips physics/police/timer stepping and zeroes continuous engine/siren sound; closing the tutorial clears `tutorialPausedSolo`, resets `lastTimestamp = performance.now()` to prevent a giant `dt` spike, and resumes immediately (unless `isMobileGateOpen()` triggered `pauseGame()` while open).
- **Touch control visibility invariant:** `UIManager.syncTouchVisibility()` hides `#touch-controls` whenever `this.tutorialOpen` is `true`, preventing accidental steering taps behind the modal.
- **Asset paths & fallbacks:**
  - Control icons: `/assets/tutorial/{wasd-keys,spacebar-key,right-click-mouse,mobile-joystick,mobile-buttons}.webp`
  - Gameplay screenshots: `/assets/tutorial/{passenger,dropoff,police,tea-obstacles,pagoda-portal}.webp`
  - Reused existing icons: `/assets/skills/{boom,jump,invisible,road-blocker,guardian,godlike-drifter,accelerate,flash}.webp`, `/assets/items/{spikes,barrel,jammer,rocket}.webp`, `/assets/ui/{laphet-yay,mode-survival,mode-infinite,drift,passenger,heat-badge}.webp`.
  - Invariant: every tutorial `<img>` attaches an `onerror` handler that swaps its container into a styled `.is-fallback` state showing a crisp label + existing icon so no broken image icon can ever render.

### Validation & Edge Cases
- **Closing via Escape / Back / Skip:** Pressing `Escape` while `isTutorialOpen()` closes the tutorial *before* triggering `pauseGame()` or `resumeGame()`.
- **Opening `?` while Full Map or Road Blocker Target Mode is active:** `onOpenTutorial()` cancels Road Blocker targeting and closes `#full-map-overlay` first so overlays never stack confusingly.
- **Mobile portrait rotation while tutorial is open in Solo:** `#mobile-landscape-gate` sits at higher z-index (`z-index` above `42`) and `evaluateMobilePrompts()` auto-pauses Solo; when returning to landscape, the player is cleanly in `paused` or resumes without getting stuck.
- **Swipe vs vertical scroll / button tap:** Horizontal swipe navigation only fires when `|dx| >= 44` and `|dx| > |dy| * 1.4`, ignoring taps on buttons/dots.
- **MP match ending while tutorial is open:** `setGameState('gameover')` automatically calls `closeTutorial()` so the Match Over standings screen is never obscured.

## Build Plan
- [x] 1. **Prepare Tutorial Visual Assets** — Convert the 5 control PNGs in `Assets/` (`wasd-keys.png`, `spacebar-key.png`, `right-click-mouse.png`, `mobile-joystick.png`, `mobile-buttons.png`) to WebP in `public/assets/tutorial/`. Start the local dev server and delegate a `browser` subagent to playtest the 3D game and capture the 5 gameplay screenshots (`passenger.webp`, `dropoff.webp`, `police.webp`, `tea-obstacles.webp`, `pagoda-portal.webp`), cropping and converting them to optimized WebP in `public/assets/tutorial/`. *(satisfies AC-5)*
- [x] 2. **Wire Modal Shell, Persistence & Gating (Tracer Bullet)** — Add `#screen-tutorial` shell markup, `onOpenTutorial`/`onCloseTutorial` in `UIActions`, `openTutorial`/`closeTutorial`/`stepTutorial`/`isTutorialOpen` in `src/ui/UIManager.ts`, and `sike_kar_tutorial_seen_v1` persistence + `?room=` skip + `evaluateMobilePrompts()` deferral in `src/main.ts`. *(satisfies AC-1, AC-2)*
- [x] 3. **Add Entry Points, In-Game Pause & Input Handling** — Insert `#btn-landing-tutorial` between `.landing-play-row` and `.ticket-sub-btns`, add `#btn-hud-tutorial` (`?`) to `.hud-util-row`, wire `tutorialPausedSolo` freeze/resume (and MP live-underneath), close tutorial on `gameover`, suppress touch controls + driving/hotkey/right-click inputs while open, and add keyboard (`ArrowLeft`/`ArrowRight`/`Enter`/`Escape`) + touch swipe navigation. *(satisfies AC-3, AC-4, AC-6)*
- [x] 4. **Build All 6 Wireframe Slides & Responsive CSS** — Populate all 6 slide layouts in `src/ui/UIManager.ts` (including reused skill/item/mode/tea icons, Slide 6 CSS room-code cards, and `onerror` fallback handlers) and add Desktop + Mobile Landscape responsive styles in `src/style.css`. *(satisfies AC-5, AC-7)*
- [x] 5. **Build & Viewport Verification Pass** — Run `npm run build` and `npm run build:server`, and verify zero layout overflow or clipping across Desktop and Mobile Landscape viewports. *(satisfies AC-7)*

## Implementation Notes
- The 5 live 3D gameplay screenshots (`passenger.png`, `dropoff.png`, `police.png`, `tea.png`, `pagoda-portal.png`) were captured manually by the user, converted to optimized WebP in `public/assets/tutorial/` (`tea.png` → `tea-obstacles.webp`), and archived to `Assets/`.

## Verification Checklist
### Build & Static Checks
- [x] `npm run build` (`tsc --noEmit && vite build`) passes with zero errors.
- [x] `npm run build:server` passes with zero errors.
- [x] All 10 files exist in `public/assets/tutorial/` (`wasd-keys.webp`, `spacebar-key.webp`, `right-click-mouse.webp`, `mobile-joystick.webp`, `mobile-buttons.webp`, `passenger.webp`, `dropoff.webp`, `police.webp`, `tea-obstacles.webp`, `pagoda-portal.webp`) and are valid WebP assets.

### System Integration & Wiring
- [x] `#btn-landing-tutorial`, `#btn-hud-tutorial`, and `#screen-tutorial` are wired end-to-end through `UIActions` with zero dead handlers; `#screen-guide` (Street Manual) still opens and closes normally from Landing and Pause.
- [x] `setGameState('gameover')` closes the tutorial if open, and `syncTouchVisibility()` hides `#touch-controls` while the tutorial is open.

### Functional & Acceptance Checks
- [x] **AC-1:** Clearing `sike_kar_tutorial_seen_v1` and loading `/` auto-opens Slide 1 on Landing; clicking `SKIP`, `GOT IT!`, or `Esc` writes `sike_kar_tutorial_seen_v1 = "1"`, and reloading `/` does not auto-open the tutorial.
- [x] **AC-2:** Loading `/?room=ABCD` with cleared `localStorage` lands directly on Multiplayer Entry without auto-opening the tutorial; on mobile viewport, auto-open waits until landscape gate and fullscreen prompt are cleared.
- [x] **AC-3:** Landing displays `TUTORIAL` between `PLAY`/`MULTIPLAYER` and `GUIDE`/`SETTINGS`; HUD displays `?` in `.hud-util-row` beside Mute/Pause; both open Slide 1.
- [x] **AC-4:** Clicking `?` during Solo pauses timers/physics/audio and closing resumes immediately with no `dt` jump; clicking `?` during Multiplayer keeps the match live underneath and closing returns to driving.
- [x] **AC-5:** All 6 slides display their wireframe structure, copy, control icons, existing skill/item/mode/tea icons, captured gameplay screenshots, and Slide 6 room-code mini-UI cards with working `onerror` fallback behavior.
- [x] **AC-6:** `BACK`, `NEXT`/`GOT IT!`, 6 progress dots, `SKIP`, `ArrowLeft`/`ArrowRight`/`Enter`/`Escape`, and horizontal touch swipe all work while blocking driving/ability/map/right-click inputs.
- [x] **AC-7:** All 6 slides render with zero horizontal/vertical clipping or overflow on Desktop (`1280×720`) and Mobile Landscape (`844×390` / `667×375`).
