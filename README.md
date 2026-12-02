# Sike-Kar Drift

A 3D arcade driving and police-chase game inspired by Myanmar's iconic three-wheeled bicycle sidecar (**Sike-Kar / ဆိုက်ကား**), built with **TypeScript**, **Vite**, **Three.js**, and procedural **Web Audio**.

## Features

- **Asymmetric Side-Heavy Physics**: The heavy passenger sidecar on the right (`+X`) causes a natural rightward chassis lean and gentle rightward yaw pull while accelerating or cruising—feather left to hold straight, or pivot sharply into right-hand corners.
- **Drift & Mini-Boost**: Hold `Space` or `Shift` while turning at speed to swing the rear bicycle wheel out, leave skid marks, charge two tiers of drift sparks, and release for a speed burst.
- **Burmese Town & Shortcut Alleys**: Race around the central Golden Pagoda roundabout, dodge pastel colonial shophouses, knock over tea stools and market baskets, collect glowing *Laphet Yay* tea pickups (`+25%` sturdiness + burst), and thread narrow 5.2 m lantern-lit shortcut alleys.
- **Police Pursuit & Cop Jukes**: Outsmart escalating Heat Levels (1–5) of patrol cruisers that route around blocks and try to box you in—or bait them into hard wall/pileup crashes to score **Cop Jukes**.
- **Mobile Support**: Automatic device detection + Title Screen / Settings chooser with **Virtual Joystick** (analog steering + right-hand Gas/Brake/Drift) or **Classic Buttons** (left Front/Back pedals + right Left/Right turns & Drift bar), plus a mobile **Toggle Fullscreen** button.
- **Procedural 3D & Web Audio**: Custom procedural 3D Sike-Kar with pedaling driver and swaying passenger, plus synthesized bicycle freewheel ticks, tire screech, proximity sirens, and the classic *Tring-Tring!* brass bell.

## Controls

| Key / Input | Action |
| --- | --- |
| `W` / `↑` | Pedal forward |
| `S` / `↓` | Brake / Reverse |
| `A` / `D` or `←` / `→` | Steer left / right |
| `Space` / `Shift` | Drift (release when charged for boost) |
| `B` | Ring brass bell |
| `C` | Look back |
| `Esc` / `P` | Pause / Settings |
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
