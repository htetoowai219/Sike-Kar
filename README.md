# Sike-Kar Drift

A 3D arcade driving and police-chase game inspired by Myanmar's iconic three-wheeled bicycle sidecar (**Sike-Kar / ဆိုက်ကား**), built with **TypeScript**, **Vite**, **Three.js**, procedural **Web Audio**, and **Node.js + WebSockets**.

## Features

- **Asymmetric Side-Heavy Physics**: The heavy passenger sidecar on the right (`+X`) causes a natural rightward chassis lean and gentle rightward yaw pull while accelerating or cruising—feather left to hold straight, or pivot sharply into right-hand corners.
- **Drift & Mini-Boost**: Hold `Space`, `Shift`, or `Right-Click` while turning at speed to swing the rear bicycle wheel out, leave skid marks, charge drift sparks, and release for a speed burst.
- **Dynamic Town, Landmarks & Live Map**: Explore around the Golden Pagoda roundabout, Grand Tea Shop (*Laphet Yay* pickups), Open Drift Arena, SW Repair Garage (5s full HP restore), 3D Flyover overpass, Police Station HQ, Market Plaza, Heritage Monument, and Banyan Park, with map-wide patrolling police (10s chase persistence) and a zoomable/pannable live full-town map (`M` on PC, tap minimap on mobile).
- **Solo Modes & Difficulty**: Outlast 1m / 3m / 5m Survival runs (timer starts on first drive input after a 10s police dispatch head start) while completing your fare quota to unlock the Golden Pagoda extraction route, or push for high scores in Infinite mode across **Easy** (3 lives), **Normal** (2 lives), and **Hard** (1 life, no respawn) with timed respawns while lives remain.
- **2–4 Player Online Multiplayer**: Host or join room-code / invite-link lobbies with custom name/color and a configurable fare target; contest shared passenger fares and road items, evade synced map-wide police, lure chases onto rivals, sabotage opponents with PvP rams, items, and spells, and race to reach the fare target first with timed respawns on wreck or bust.
- **Passenger Fares & Road Items**: Press `F` inside pickup rings to board waiting passengers (increasing sidecar weight/pull) and drop them off for score + cooldown reduction; collect spinning icon coins for **Road Spikes**, **Rolling Barrels**, **Signal Jammers** (EMP that stuns cops and disables rival spells for 3s), or **Rocket Boosters** (5s unstoppable `1.5×` speed boost) on `Q`.
- **Active Spells & Passive Abilities**: Equip 1 Active Spell or 1 Passive Ability per match—**Active** (`E`): `Boom!` (×2 charges), `Jump!` (×2), `Time Trace`, `Tar Spill`, `Invisible` (true opponent stealth in MP), and `Road Blocker` (×3, targetable on the live map to drop 5s jump-proof barricades); **Passive**: `Accelerate` (hold Drift for `1.5×` speed), `The Guardian`, `God-Like Drifter` (×2 tiered drift boosts), `The Role Model` *(MP exclusive)*, `The Brute`, and `The Flash`.
- **Visual Tutorial & Telemetry**: 6-slide interactive visual tutorial (auto-shown once for first-time players and re-openable from Landing or HUD `?`) alongside the Street Manual, overhead skill-activation VFX, live Ping readout, and Settings-toggleable FPS counter.
- **Mobile Support**: Automatic device detection with landscape rotation gate and fullscreen prompt, Landing / Settings switcher for **Omni Joystick** (analog drive/steer + Drift, Skill & Item) or **Classic Buttons** (Front/Back pedals + `[↞ ◀ ▶ ↠]` 4-button Drift/Steer + Skill & Item), plus dedicated Bell and Rear View buttons.
- **Procedural 3D & Web Audio**: Custom procedural 3D Sike-Kar with pedaling driver and sidecar passenger, synthesized bicycle freewheel ticks, tire screech, sirens, and *Tring-Tring!* brass bell.

## Controls

| Key / Input | Action |
| --- | --- |
| `W` / `↑` | Pedal forward |
| `S` / `↓` | Brake / Reverse |
| `A` / `D` or `←` / `→` | Steer left / right |
| `Space` / `Shift` / `Right-Click` | Drift (release when charged for boost; confirm Road Blocker on `Space`; hold for `Accelerate`) |
| `E` | Activate selected Active Spell |
| `Q` | Use equipped Road Item |
| `F` | Pickup / Dropoff Passenger |
| `M` | Toggle zoomable Full Map |
| `B` | Ring brass bell |
| `C` | Look back |
| `Esc` / `P` | Pause |
| `N` | Toggle mute |

## Local Development

```bash
pnpm install
pnpm run dev
```

To run the local multiplayer WebSocket server alongside Vite (which proxies `/ws` and `/healthz` to `localhost:3001`):

```bash
pnpm run dev:server
```

Build and run for production:

```bash
pnpm run build
pnpm run build:server
pnpm run start
```
