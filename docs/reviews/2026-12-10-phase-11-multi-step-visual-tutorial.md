# Code Review: Phase 11 — Multi-Step Visual Tutorial (`2026-12-10`)

- **Project Mode:** Prototype / MVP
- **Scope:** 3 modified source files (`src/main.ts`, `src/ui/UIManager.ts`, `src/style.css`) + 10 new WebP assets under `public/assets/tutorial/` + Phase 11 plan & `SCOPE.md` docs (uncommitted working tree on `main`)
- **Reviewer:** Inline session review (DeepSeek V4.1 Flash Free)
- **Verdict:** Approve with nits

## Summary
Phase 11 adds a 6-slide `#screen-tutorial` overlay with Landing/HUD entry points, `localStorage` first-visit gating, invite-link bypass, mobile-prompt deferral, Solo freeze/resume, MP live-underneath behavior, and keyboard/swipe/dot navigation. The state handling is clean and the integration is complete: a live smoke test on the built app confirmed auto-open, fullscreen-prompt deferral, persistence, Escape/SKIP/GOT IT, dot/keyboard navigation, working `onerror` image fallbacks, and a correctly frozen-and-resumed Solo simulation. `npm run build` passes with zero errors; no Blockers or Majors were found. Two Minor issues remain: a flex-centering edge case that clips the top of slides on very short visual viewports, and Slide 5 copy that contradicts the Phase 10 Solo lives/respawn rules.

## Minor
### 🟡 Centered flex slides clip their top on short visual viewports — `src/style.css:3993-3999`
- **Problem:** `.tut-slide` is `display:flex; flex-direction:column; justify-content:center` inside the scrollable `.tut-stage` (`src/style.css:3983-3991`). When a slide's content is taller than the stage, centering pushes the first child *above* the scroll origin, so the top of the slide is not reachable by scrolling. At the required viewports (`667×375`, `844×390`, `932×430`, `1280×720`) every slide fits, but at `667×320` (a realistic height once browser chrome shrinks `100dvh`) slides 2, 4, and 5 lose 3–9 px of unreachable top content, and at a forced `300px` stage the loss measured 39–86 px.
- **Impact:** First-run tutorial copy (e.g., the slide lead line) can be partially clipped with no way to scroll it back into view on small phones/zoomed browsers. Below AC-7's stated minimum, so it is a resilience issue rather than a spec failure.
- **Suggested Fix:** Use `justify-content: safe center` (modern Chromium) or switch `.tut-slide` to `justify-content: flex-start` with an inner wrapper using `margin-block: auto`, so overflow always stays scroll-reachable.

### 🟡 Slide 5 "INFINITE" copy contradicts Solo lives/respawn — `src/ui/UIManager.ts:1452`
- **Problem:** The slide says "No timer. Rack up fares until you're **WRECKED** or **BUSTED**." Since Phase 10, Easy/Normal runs respawn while lives remain, so a single wreck/bust no longer ends the run.
- **Impact:** The first-run tutorial misstates the current Solo rules, which is exactly the audience that needs them.
- **Suggested Fix:** Reword to "…until you run out of lives." (and optionally note Hard = one life, no respawn).

## Minor & Nits
- ⚪ `src/ui/UIManager.ts:1500-1506`, `src/style.css:4741-4760` — Dialog accessibility: `#screen-tutorial` is `aria-modal="true"` but never receives focus and has no focus trap, and the `role="tablist"` container is filled with plain `<button>` dots (no `role="tab"`/`aria-controls`). Progress-dot targets are 10 px (8 px compact), well under the 44 px touch guidance. NEXT/BACK/swipe still provide full navigation, so this is polish.
- ⚪ `src/ui/UIManager.ts:3168`, `src/main.ts:1506-1514` — Closing the tutorial through `setGameState()` (e.g., an MP match ending while the tutorial is open) calls `ui.closeTutorial()` directly and skips `markTutorialSeen()`, so a first-time player whose match ends under the tutorial can be auto-shown it again on the next visit. Route that close through the `UIActions.onCloseTutorial` path (or call the persistence helper) if that is undesired.
- ⚪ `src/main.ts:1492-1504` — `openTutorial()` clears live keys and right-click drift but not the queued one-shot inputs (`skillQueued`, `itemQueued`, `interactQueued`, `bellQueued`). A skill/item pressed in the same frame as opening the tutorial stays queued and fires on resume (Solo) or on the next live MP frame.
- ⚪ `src/ui/UIManager.ts:731` — The HUD `?` button relies on `title="How to Play"` only; add an explicit `aria-label` for consistent screen-reader naming.

## Verification Performed
- `npm run build` (`tsc --noEmit && vite build`): exits `0`.
- Built-app smoke test (Vite preview, fresh `localStorage`): tutorial auto-opened at Slide 1; after `Enter` on Slide 6, `sike_kar_tutorial_seen_v1 = "1"` and `/` reload did not auto-open; `?room=ABCD` landed on Multiplayer Entry with the tutorial closed; dismissing the mobile fullscreen prompt auto-opened the tutorial; dot/`ArrowRight` navigation, `Esc`, and image `onerror` fallback all worked.
- Solo freeze/resume: `survivalTime` advanced to `0.81`, held at `0.81` for 1 s with the tutorial open (`tutorialPausedSolo = true`), then continued `0.81 → 1.31` over 500 ms after Escape with no `dt` spike.
- Iframe viewport sweep: all 6 slides fit `667×375`, `844×390`, `932×430`, and `1280×720` with zero horizontal overflow and no clipped `NEXT`/`BACK`/footer; all 10 `/assets/tutorial/*.webp` files exist and load (only expected `/healthz` 500s from static preview).

## Strengths
- **Solo pause without a state-machine detour (`src/main.ts:1492-1514`, `src/main.ts:1797-1806`):** `tutorialPausedSolo` freezes the Solo loop (and zeroes continuous audio) without touching `state` or flashing the pause screen, cleanly resets `lastTimestamp`, and defers to the mobile gate when the portal rotates mid-tutorial.
- **First-visit gating done right (`src/main.ts:59-76`, `src/main.ts:439-443`, `src/ui/UIManager.ts:2327-2337`):** storage access is guarded, invite links bypass the queue, and `pendingFirstVisitTutorial` drains only after both mobile prompts clear — all verified at runtime.
- **Theme-consistent, resilient visuals (`src/ui/UIManager.ts:1207-1510`, `src/style.css:3905-4770`):** every tutorial WebP sits inside a `.tut-media` container with a styled fallback card/label, the compact media query is scoped to `.tut-*` classes with no global leakage, and all slides measure cleanly at the required Desktop/Mobile Landscape sizes.
