# Scope: Sike-Kar Drift Multiplayer

Adds a 2–4 player hosted-server multiplayer race mode to the existing Sike-Kar Drift 3D arcade driving game where players share the town map with patrolling police, contest scaled fares and road items, sabotage rivals, respawn on wreck or bust, and race to be the first to hit the fare target.

- **Project Mode:** Prototype / MVP — Solid 2–4 player hosted core loop in 3 net-new phases, skipping heavy matchmaking and ops ceremony (Cap: 2–4 phases)
- **Build Approach:** Tracer Bullet (Connect hosted rooms and live synced driving across clients first, then layer shared fares/win rules and synced police + PvP sabotage)
- **Source Idea:** `docs/scope/idea.md`
- **Tech Stack:** Client uses TypeScript, Vite, Three.js, procedural Web Audio (established by existing repo); hosted multiplayer server uses Node.js HTTP + `ws` WebSockets (`tsx`/`esbuild`), Vite `/ws` dev proxy, and pure-TS shared modules (`src/shared/protocol.ts`, `src/shared/townGeometry.ts`) in a single-port Render-ready bundle

## Non-Goals & Deferred
Out of scope for the current roadmap so phases stay focused:
- **Last-One-Standing Elimination Rule:** Explicitly dropped; wrecked or busted players respawn and only the first player to reach the fare target wins.
- **New Dual-Target Tools & Items:** Saved for later (`Nice-to-Haves / Later` in `docs/scope/idea.md`); MVP sabotages rivals using collisions, police luring, and existing road items/skills.
- **Public Server Browser, Matchmaking & Accounts:** Deferred; MVP uses room codes or invite links with per-match display name/color and no persistent accounts or stats.
- **In-Match Chat & Competitive Anti-Cheat Hardening:** Out of scope for Prototype/MVP.

## At a Glance

| # | Phase | Status | Plan |
|---|---|---|---|
| A | Core Sike-Kar Driving, Town Map & Pursuit Loop | Existing | — |
| 01 | Map-Wide Police Patrol & 10s Chase Persistence | Verified | [01-map-wide-police-patrol-and-10s-chase-persistence.md](plans/01-map-wide-police-patrol-and-10s-chase-persistence.md) |
| 02 | Hosted Room Lobby & Synced Driving | Verified | [02-hosted-room-lobby-and-synced-driving.md](plans/02-hosted-room-lobby-and-synced-driving.md) |
| 03 | Shared Fares, Respawn Loop & Match Win | Verified | [03-shared-fares-respawn-loop-and-match-win.md](plans/03-shared-fares-respawn-loop-and-match-win.md) |
| 04 | Synced Police & PvP Sabotage | Verified | [04-synced-police-and-pvp-sabotage.md](plans/04-synced-police-and-pvp-sabotage.md) |
| 05 | True Opponent Invisibility & Mobile Landscape Prompt | Verified | [05-true-opponent-invisibility-and-mobile-landscape-prompt.md](plans/05-true-opponent-invisibility-and-mobile-landscape-prompt.md) |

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

### 02. Hosted Room Lobby & Synced Driving · Verified
Stand up the hosted multiplayer server and room-code/invite-link lobby for 2–4 players (with display name/color, ready state, and host-configurable fare target) while preserving Solo Mode on the start screen, and stream live player Sike-Kar driving state across clients on the shared town map and minimap.
**Done when:** Solo Mode still launches and plays as before; 2–4 players can host or join a room by code/link, configure a fare target, start a match together, drive simultaneously seeing rival Sike-Kars and minimap markers in real time, and leave/disconnect cleanly without breaking the room.
- [x] Architect plan: `/architect Hosted Room Lobby & Synced Driving`
- [x] Build phase: `/develop Hosted Room Lobby & Synced Driving`
  - [x] Set up `Node.js + ws` server scripts, Vite `/ws` proxy, and `src/shared/protocol.ts` contracts
  - [x] Implement `server/roomManager.ts` & `server/index.ts` (4-char rooms, 2–4 slots, host migration, 20Hz pose relay, static `dist/` + `/healthz`)
  - [x] Build `MultiplayerClient`, Landing `MULTIPLAYER` entry (`?room=XXXX`), and Room Lobby UI while keeping Solo Mode untouched
  - [x] Wire color-tinted `RemotePlayerManager`, 20Hz pose sync, rival minimap chevrons, nameplates, and clean disconnect handling in `main.ts`
- [x] Verify phase: `/check verify Hosted Room Lobby & Synced Driving`
Plan: [02-hosted-room-lobby-and-synced-driving.md](plans/02-hosted-room-lobby-and-synced-driving.md) · Code: `server/`, `src/shared/protocol.ts`, `src/net/MultiplayerClient.ts`, `src/entities/RemotePlayerManager.ts`, `src/entities/SikeKarMesh.ts`, `src/ui/UIManager.ts`, `src/main.ts`

### 03. Shared Fares, Respawn Loop & Match Win · Verified
Synchronize shared contested passenger pickups and road items across the map—scaled up slightly for multiplayer (such as 2 concurrent passengers)—along with a live fare-target scoreboard, timed respawn on wreck/bust so nobody waits idle, and an end-of-match winner/rematch flow when the first player reaches the fare target.
**Done when:** All 2–4 players see and contest the same scaled passenger spawns and road pickups, drop-offs update a live shared HUD scoreboard, wrecked/reset players respawn back onto town roads after a brief cooldown, and the match ends cleanly for everyone as soon as the first player reaches the target fare.
- [x] Architect plan: `/architect Shared Fares, Respawn Loop & Match Win`
- [x] Build phase: `/develop Shared Fares, Respawn Loop & Match Win`
  - [x] Export shared landmarks, 11 crate spots, respawn intersections & Phase 03 WS contracts in `src/shared/protocol.ts`
  - [x] Implement server-authoritative 2-pickup fares, consistent 4–7 block drop-offs, 11 crates, item FX relay, `3.0s` respawn, and win/rematch state in `server/roomManager.ts`
  - [x] Update `MultiplayerClient`, `ObjectiveManager`, `ItemManager`, `SikeKarController`, `SikeKarMesh`, and `RemotePlayerManager` for synced MP state & spawn protection
  - [x] Add live `#mp-scoreboard`, `#mp-respawn-banner`, multi-pin radar, and MP `Match Over` standings + `BACK TO LOBBY` rematch in `UIManager`, `style.css`, and `main.ts`
- [x] Verify phase: `/check verify Shared Fares, Respawn Loop & Match Win`
Plan: [03-shared-fares-respawn-loop-and-match-win.md](plans/03-shared-fares-respawn-loop-and-match-win.md) · Code: `src/shared/protocol.ts`, `server/roomManager.ts`, `src/net/MultiplayerClient.ts`, `src/gameplay/ObjectiveManager.ts`, `src/gameplay/ItemManager.ts`, `src/physics/SikeKarController.ts`, `src/entities/SikeKarMesh.ts`, `src/entities/RemotePlayerManager.ts`, `src/types.ts`, `src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`

### 04. Synced Police & PvP Sabotage · Verified
Synchronize patrolling and chasing police cruisers across the room, enable player-vs-player vehicle collisions and existing road items/skills to disrupt rivals (and police), wire police busts into the respawn loop, and support luring chasing police into a rival's vicinity before escaping (such as with invisibility) so cops switch targets.
**Done when:** All clients see consistent police patrol and pursuit behavior, rivals can ram each other and trigger existing road items/skills against other players, getting busted respawns the player rather than eliminating them, and a player can lure police onto a rival and escape with invisibility to redirect pursuit during a full 2–4 player match.
- [x] Architect plan: `/architect Synced Police & PvP Sabotage`
- [x] Build phase: `/develop Synced Police & PvP Sabotage`
  - [x] Extract pure-math `src/shared/townGeometry.ts` shared by `TownWorld` and server police AI
  - [x] Implement `server/policeSim.ts` and wire `15s` dispatch, fare-scaled heat `1..5`, `42m` lure/invisibility target switching, hazards & `busted -> respawn` in `server/roomManager.ts`
  - [x] Sync cruiser rendering, rival collisions, EMP/puncture slows, items/skills FX, and dispatch/heat/busted HUD across client modules
- [x] Verify phase: `/check verify Synced Police & PvP Sabotage`
Plan: [04-synced-police-and-pvp-sabotage.md](plans/04-synced-police-and-pvp-sabotage.md) · Code: `src/shared/townGeometry.ts`, `src/shared/protocol.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/world/TownWorld.ts`, `src/entities/PoliceManager.ts`, `src/entities/RemotePlayerManager.ts`, `src/physics/SikeKarController.ts`, `src/gameplay/ItemManager.ts`, `src/skills/SkillManager.ts`, `src/net/MultiplayerClient.ts`, `src/audio/SoundEngine.ts`, `src/main.ts`

### 05. True Opponent Invisibility & Mobile Landscape Prompt · Verified
Ensure players using the Invisibility skill are completely hidden from rival clients (3D vehicle, nameplate, and minimap/radar markers) while preserving local ghosted stealth feedback, and show a mobile entry overlay on page load that prompts for fullscreen and enforces landscape rotation.
**Done when:** Activating Invisibility in multiplayer hides that player's Sike-Kar, nameplate, and minimap/radar marker from all opponents until stealth ends (while the invisible player still sees their own ghosted car), and opening the site on mobile prompts for fullscreen (optional) and blocks gameplay/menus in portrait until the device is rotated to landscape.
- [x] Architect plan: `/architect True Opponent Invisibility & Mobile Landscape Prompt`
- [x] Build phase: `/develop True Opponent Invisibility & Mobile Landscape Prompt`
  - [x] Hide invisible opponent 3D meshes, nameplates, radar markers, and hit-leak VFX in `RemotePlayerManager` & `UIManager`
  - [x] Build `#mobile-landscape-gate` and `#mobile-fullscreen-prompt` overlays & responsive styling in `UIManager` & `style.css`
  - [x] Wire orientation/fullscreen listeners, one-tap lock helper, and Solo portrait auto-pause across `UIManager` & `main.ts`
- [x] Verify phase: `/check verify True Opponent Invisibility & Mobile Landscape Prompt`
Plan: [05-true-opponent-invisibility-and-mobile-landscape-prompt.md](plans/05-true-opponent-invisibility-and-mobile-landscape-prompt.md) · Code: `src/entities/RemotePlayerManager.ts`, `src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`
