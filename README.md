# Free Allegiance

A lightweight, browser-based tribute to the 1990s asteroid-colony strategy classic **Fragile Allegiance** — built with TypeScript, HTML5 Canvas, and Vite, and tuned for both **desktop** and **iPhone 17** screens.

## Features

- **Classic 90s Sci-Fi Isometric Colonies**: Build 14 distinct structures (Command Hub, Solar Collectors, Fusion Reactors, Habitat Domes, Hydroponics Bays, Automated Ore Mines, Ore Refineries, Point-Defense Lasers, Aegis Shield Generators, Missile Silos, Orbital Shipyards, Subspace Intel Arrays, Mass-Driver Engines, and TetraCorp Relays) across procedurally generated floating asteroids with glowing mineral veins and cratered terrain.
- **Drifting Asteroids & Mass-Driver Engines**: Asteroids drift across the sector in real time. Mount a Mass-Driver Engine to steer your colonies—or ram enemy asteroids for devastating kinetic impacts.
- **Real-Time Simulation with Pause & Variable Speed**: Play at `⏸`, `1×`, `2×`, or `4×` speed with configurable auto-pause on incoming threats, supply convoys, or diplomatic hails.
- **Missile & Fleet Warfare**: Fabricate Kestrel HE, Arc-Pulse EMP, Hydra Cluster, and Nova Thermonuclear warheads; build Scout Probes, Colony Transports, Viper Interceptors, and Aegis Assault Frigates; intercept enemy missiles with automated point-defense lasers and shields.
- **4 Alien Factions, Diplomacy & Espionage**: Negotiate trade pacts, non-aggression treaties, alliances, peace treaties, or tribute with the **Rigellian Combine**, **Mauna Brood**, **Brak Warclan**, and **Vexari Syndicate**—or run covert recon, grid sabotage, credit siphoning, blueprint theft, and mutiny ops.
- **TetraCorp Corporate Economy**: Sell 6 mined ore types during scheduled (or express) supply convoy dockings, license technology blueprints, and hire sector command advisors.
- **Save & Resume Anywhere**: Periodic autosave, 5 manual browser `localStorage` slots, quick-save (`F5`) / quick-load (`F9`), plus portable `.json` save file **Export & Import** for moving campaigns between desktop and iPhone.
- **Procedural Retro Sci-Fi Audio**: Zero-dependency Web Audio API sound effects and optional deep-space ambient drone with mute control.
- **iPhone 17 & Mobile Touch Ready**: Safe-area-aware responsive HUD (`100dvh`), single-finger drag panning, two-finger pinch-to-zoom, thumb-friendly horizontal build strip, and sticky bottom tab navigation.

## Running Locally

```bash
npm install
npm run dev
```

To test on an iPhone on the same Wi-Fi network, Vite binds to all interfaces (`server.host: true`), so open the printed `Network` URL (e.g. `http://<your-ip>:5173`) in Safari and optionally use **Share → Add to Home Screen** for full-screen play.

## Building & Testing

```bash
npm test        # Run Vitest simulation & save/load tests
npm run build   # Type-check and build production bundle to dist/
npm run preview # Preview production build locally
```

## Controls

- **Touch / iPhone**: Drag to pan, pinch with two fingers to zoom, tap asteroids/tiles to select or construct, use the bottom bar to switch views.
- **Desktop**: Mouse drag to pan, scroll wheel to zoom, `Space` pause, `1`/`2`/`3` speed, `M` Sector Map, `C` Colony Surface, `WASD`/Arrows pan, `F5` quick-save, `F9` quick-load, `Esc` cancel mode.
