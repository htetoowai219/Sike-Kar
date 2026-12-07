# Scope: Sike-Kar Drift — Police Patrol & Chase AI

Updates police cruiser AI in the Sike-Kar Drift 3D arcade driving game so every spawned police car immediately fans out across the whole town road network and chases the player with a strict 10-second out-of-radius pursuit window.

- **Project Mode:** Casual / Hobby — Single-phase gameplay AI fix for an existing arcade game (Cap: 1–3 phases)
- **Build Approach:** Skateboard (Deliver the complete map-wide patrol and 10-second chase persistence loop in one clean pass)
- **Tech Stack:** TypeScript, Vite, Three.js, procedural Web Audio (established by existing repo)

## Non-Goals & Deferred
Out of scope for the current roadmap so the fix stays focused:
- **Dedicated Tea Shop Guard Role:** Removed; all police cruisers share unified map-wide patrol and chase rules.
- **Visible Detection Rings & Escape Countdown UI:** Excluded; chase state continues to communicate through existing flashing sirens and minimap indicators.
- **Map Layout & Player Physics Changes:** Out of scope; town geometry, road graph, and Sike-Kar handling stay unchanged.

## At a Glance

| # | Phase | Status | Plan |
|---|---|---|---|
| A | Core Sike-Kar Driving, Town Map & Pursuit Loop | Existing | — |
| 01 | Map-Wide Police Patrol & 10s Chase Persistence | Verified | [01-map-wide-police-patrol-and-10s-chase-persistence.md](plans/01-map-wide-police-patrol-and-10s-chase-persistence.md) |

---

## Existing Capabilities (Pre-Workflow)

### A. Core Sike-Kar Driving, Town Map & Pursuit Loop · Existing
Town map, road nodes, and Police HQ spawn (`src/world/TownWorld.ts`), asymmetric sidecar physics (`src/physics/SikeKarController.ts`), police heat/busted/chase loop (`src/entities/PoliceManager.ts`), skills/items/objectives (`src/skills/`, `src/gameplay/`), and HUD/minimap (`src/ui/UIManager.ts`).

## Phases

### 01. Map-Wide Police Patrol & 10s Chase Persistence · Verified
Unify all police cruisers (removing the dedicated Tea Shop Guard behavior) so units spawning at Police HQ immediately disperse across the entire map road network, trigger chase mode when the player enters their detection radius, and continue chasing until the player stays outside that radius for more than 10 continuous seconds.
**Done when:** Every spawned police car leaves Police HQ onto distinct whole-map patrol routes without clustering; entering a unit's detection radius triggers pursuit, leaving starts a 10-second chase timer (resetting if the player re-enters), and staying outside for >10 seconds returns the unit to patrol while existing sirens, minimap colors, heat escalation, and invisibility keep working.
- [x] Architect plan: `/architect Map-Wide Police Patrol & 10s Chase Persistence`
- [x] Build phase: `/develop Map-Wide Police Patrol & 10s Chase Persistence`
  - [x] Fix `TownWorld.getNextRoadWaypoint()` corridor progression so units never U-turn back to HQ
  - [x] Remove `isTeaGuard`, `PATROL_ANCHORS`, and leftover UI/debug references across `PoliceManager`, `UIManager`, and `main`
  - [x] Implement whole-map patrol node routing, HQ dispersal, and `42m` / `10.0s` chase persistence
- [x] Verify phase: `/check verify Map-Wide Police Patrol & 10s Chase Persistence`
Plan: [01-map-wide-police-patrol-and-10s-chase-persistence.md](plans/01-map-wide-police-patrol-and-10s-chase-persistence.md) · Code: `src/world/TownWorld.ts`, `src/entities/PoliceManager.ts`, `src/ui/UIManager.ts`, `src/main.ts`
