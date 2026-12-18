# Operation Sankalp

A 3D browser-based naval tactical action game built with Three.js, React, TypeScript, and Web Audio. Command the Indian Navy guided-missile destroyer **INS Kolkata (D63)** through a contested Strait of Hormuz across two sequential stages:

### Stage 1 — Break the Blockade
A 3-step Hunter-Killer mission to reopen the sea lane:
1. **Step 1 — Patrol Engagement:** Intercept and sink hostile patrol boats and harassing Shahed-136 drones.
2. **Step 2 — Minefield Breach:** Scan and clear submerged naval mines while destroying the 3 Relay Buoys powering the blockade shield.
3. **Step 3 — Mother-Craft Finisher:** Break the shielded Mother-Craft corvette's hull and deliver a supersonic **BrahMos** strike.

### Stage 2 — Convoy Escort *(Unlocked after clearing Stage 1)*
Protect merchant shipping through the newly opened strait:
- Escort **MT Desh Vaibhav** and **MT Swarna Jayanti** safely to the Extraction Zone.
- Sweep mines with `[4] SONAR` and intercept incoming patrol boats, Shahed-136 drones, and missiles before the convoy is sunk.

## Live Demo

- **Playable URL:** https://operation-sankalp-paradox.vercel.app/
## Local Setup

```bash
npm install
npm run dev
```

To build for production:

```bash
npm run build
```

## Controls

| Input | Action |
| :--- | :--- |
| `W A S D` / `Arrow Keys` | Helm & Throttle |
| `Mouse Move` | Aim 76mm OTO Melara Deck Gun |
| `Left-Click` | Fire 76mm Cannon |
| `Right-Click` or `F` | Launch Supersonic BrahMos Strike |
| `Space` | Evasive Dash / Boost |
| `1` | AK-630 CIWS Anti-Drone / Boat Burst |
| `2` | DRDO EW Jammer (4s Deflection) |
| `3` | Kavach Chaff (Break Missile Lock) |
| `4` | Sonar Ping (Reveal & Sweep Mines) |
| `V` | Cycle Camera (Chase / Bridge / Overview) |
| `T` | Cycle Optics (Daylight / Dusk / Night) |
| `M` | Mute / Unmute Audio |
| `ESC` / `P` | Pause / Resume Mission |

## Architecture Overview

- **`src/engine/playerController.ts`** — Responsive ship helm, throttle telegraph, wave bobbing, and evasive dash physics.
- **`src/engine/threats.ts`** — Multi-phase enemy AI (patrol boats, Shahed-136 drones, cruise missiles, mines, relay buoys, Mother-Craft boss), projectiles, countermeasures, hit-flashes, and explosions.
- **`src/engine/water.ts` & `src/engine/coastline.ts` & `src/engine/environment.ts`** — Custom GLSL coastal water shader, sculpted terrain with clustered shoreline rocks, sky dome, horizon fog, and lighting presets.
- **`src/engine/wakes.ts`** — Animated V-shaped Kelvin foam wake shader for player and enemy vessels.
- **`src/engine/audio.ts`** — Procedural Web Audio synthesizer for gas-turbine/ocean ambience, weapons, sonar pings, and VHF/UHF radio & reporting comms.
- **`src/components/ConvoyScene.tsx`, `src/components/TacticalHud.tsx`, `src/components/SonarRadar.tsx`, `src/App.tsx`** — 3D WebGL scene orchestration, 2D tactical overlay brackets, circular sonar radar, and mission state/HUD.

## Tech Stack

- **3D Rendering:** Three.js (`GLTFLoader`, `OrbitControls`, custom GLSL shaders)
- **UI & State:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Audio:** Web Audio API (procedural synthesis + dynamics compression)
- **Build Tooling:** Vite 6
