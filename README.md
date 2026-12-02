# Sike-Kar Drift

A 3D arcade driving and police-chase game inspired by Myanmar's iconic three-wheeled bicycle sidecar (**Sike-Kar / ဆိုက်ကား**), built with **TypeScript**, **Vite**, **Three.js**, and procedural **Web Audio**.

## Features

- **Asymmetric Side-Heavy Physics**: The heavy passenger sidecar on the right (`+X`) causes a natural rightward chassis lean and gentle rightward yaw pull while accelerating or cruising—feather left to hold straight, or pivot sharply into right-hand corners.
- **Drift & Mini-Boost**: Hold `Space` or `Shift` while turning at speed to swing the rear bicycle wheel out, leave skid marks, charge two tiers of drift sparks, and release for a speed burst.
- **Dynamic Town & Landmarks**: Explore around the Golden Pagoda roundabout, Grand Tea Shop (*Laphet Yay* pickups every 8s with a dedicated cruiser guard), Open Drift Arena, SW Repair Garage (5s full HP restore), 3D Flyover overpass, Police Station HQ, Market Plaza, Heritage Monument, and Banyan Park.
- **Passenger Fares, Road Items & Skills**: Press `F` inside pickup rings to board waiting passengers instantaneously (increasing sidecar weight/pull!) and drop them off for score + skill cooldown reduction; pick up Road Spikes, Rolling Barrels, Signal Jammers, or Firecracker Barrages (`Q`); and equip 1 of 5 signature Sike-Kar skills (`Boom!`, `Jump!`, `Time Trace`, `Tar Spill`, `Invisible` on `E`).
- **Survival & Infinite Modes**: Outlast 1m / 3m / 5m Survival runs (timer starts on first drive input after a 10s police dispatch head start) while completing your fare quota to unlock the Golden Pagoda extraction route, or push for high scores in Infinite mode.
- **Mobile Support**: Automatic device detection + Landing / Settings switcher with **Omni Joystick** (analog drive/steer + Drift, Skill & Item) or **Classic Buttons** (Front/Back pedals + `[↞ ◀ ▶ ↠]` 4-button Drift/Steer + Skill & Item), plus fullscreen toggle.
- **Procedural 3D & Web Audio**: Custom procedural 3D Sike-Kar with pedaling driver and sidecar passenger, synthesized bicycle freewheel ticks, tire screech, sirens, and *Tring-Tring!* brass bell.

## Controls

| Key / Input | Action |
| --- | --- |
| `W` / `↑` | Pedal forward |
| `S` / `↓` | Brake / Reverse |
| `A` / `D` or `←` / `→` | Steer left / right |
| `Space` / `Shift` | Drift (release when charged for boost) |
| `E` | Activate selected Skill |
| `Q` | Use equipped Road Item |
| `F` | Pickup / Dropoff Passenger |
| `B` | Ring brass bell |
| `C` | Look back |
| `Esc` / `P` | Pause |
| `M` | Toggle mute |

## Local Development

```bash
pnpm install
pnpm run dev
```

Build for production:

```bash
pnpm run build
```
