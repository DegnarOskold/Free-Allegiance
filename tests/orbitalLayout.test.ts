import { describe, expect, it } from 'vitest';
import { emptyShipBag } from '../src/data/catalog';
import { createNewGame } from '../src/engine/generator';
import {
  MAX_VISIBLE_ORBITAL_SHIPS_PER_CLASS,
  computeStationedOrbitalLayout,
  pickOrbitalShipAtScreen,
  type ColonyCamera,
} from '../src/render/colonyRenderer';
import { renderSelectedOrbitalShipCard } from '../src/ui/overlays';

describe('Orbital ship clustering, hit-testing, and info card', () => {
  const cam: ColonyCamera = { offsetX: 0, offsetY: 0, zoom: 1.0 };

  it('includes only available ship classes in orbit and omits empty or unowned asteroids', () => {
    const state = createNewGame({ difficulty: 'commander', sectorSize: 'compact', seed: 42 });
    const home = state.asteroids.find((a) => a.owner === 'player')!;
    home.stationedShips = {
      ...emptyShipBag(),
      interceptor: 4,
      frigate: 2,
      scout: 1,
    };

    const clusters = computeStationedOrbitalLayout(home, 920, 720, cam, 1.5);
    expect(clusters.map((c) => c.shipClass).sort()).toEqual(['frigate', 'interceptor', 'scout']);
    expect(clusters.find((c) => c.shipClass === 'interceptor')?.count).toBe(4);
    expect(clusters.find((c) => c.shipClass === 'frigate')?.count).toBe(2);
    expect(clusters.find((c) => c.shipClass === 'scout')?.count).toBe(1);

    home.stationedShips = emptyShipBag();
    expect(computeStationedOrbitalLayout(home, 920, 720, cam, 1.5)).toEqual([]);

    const neutral = state.asteroids.find((a) => a.owner === null)!;
    neutral.stationedShips = { ...emptyShipBag(), scout: 2 };
    expect(computeStationedOrbitalLayout(neutral, 920, 720, cam, 1.5)).toEqual([]);
  });

  it('clusters same-type ships tightly together and separates distinct ship classes', () => {
    const state = createNewGame({ difficulty: 'commander', sectorSize: 'compact', seed: 77 });
    const home = state.asteroids.find((a) => a.owner === 'player')!;
    home.stationedShips = {
      ...emptyShipBag(),
      cruiser: 3,
      frigate: 4,
      interceptor: 6,
      scout: 3,
    };

    const clusters = computeStationedOrbitalLayout(home, 960, 720, cam, 2.0);
    expect(clusters).toHaveLength(4);

    for (const cluster of clusters) {
      for (const ship of cluster.ships) {
        const distOwn = Math.hypot(ship.sx - cluster.centerX, ship.sy - cluster.centerY);
        for (const other of clusters) {
          if (other.shipClass === cluster.shipClass) continue;
          const distOther = Math.hypot(ship.sx - other.centerX, ship.sy - other.centerY);
          expect(distOwn).toBeLessThan(distOther);
        }
      }
    }
  });

  it('caps visible sprites per class at 8 while preserving total stationed count', () => {
    const state = createNewGame({ difficulty: 'commander', sectorSize: 'compact', seed: 101 });
    const home = state.asteroids.find((a) => a.owner === 'player')!;
    home.stationedShips = {
      ...emptyShipBag(),
      interceptor: 19,
    };

    const clusters = computeStationedOrbitalLayout(home, 920, 720, cam, 0.5);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].count).toBe(19);
    expect(clusters[0].ships).toHaveLength(MAX_VISIBLE_ORBITAL_SHIPS_PER_CLASS);
  });

  it('hits the matching ship class on ship sprites and cluster count badges, and misses empty space', () => {
    const state = createNewGame({ difficulty: 'commander', sectorSize: 'compact', seed: 123 });
    const home = state.asteroids.find((a) => a.owner === 'player')!;
    home.stationedShips = {
      ...emptyShipBag(),
      cruiser: 2,
      bomber: 3,
      interceptor: 5,
      freighter: 2,
      scout: 2,
    };

    const clusters = computeStationedOrbitalLayout(home, 960, 720, cam, 3.2);
    expect(clusters).toHaveLength(5);

    for (const cluster of clusters) {
      // Direct hit on first ship sprite
      const first = cluster.ships[0];
      expect(pickOrbitalShipAtScreen(home, first.sx, first.sy, 960, 720, cam, 3.2)).toBe(cluster.shipClass);
      // Hit on compact ×N badge beneath cluster
      expect(pickOrbitalShipAtScreen(home, cluster.badgeX, cluster.badgeY, 960, 720, cam, 3.2)).toBe(cluster.shipClass);
    }

    // Far top-left empty space should miss
    expect(pickOrbitalShipAtScreen(home, 10, 10, 960, 720, cam, 3.2)).toBeNull();
  });

  it('renders a purely informational ship card for both player and enemy colonies', () => {
    const state = createNewGame({ difficulty: 'commander', sectorSize: 'compact', seed: 55 });
    const home = state.asteroids.find((a) => a.owner === 'player')!;
    home.stationedShips = { ...emptyShipBag(), bomber: 3 };

    const playerCard = renderSelectedOrbitalShipCard(state, home, 'bomber');
    expect(playerCard).toContain('Valkyrie Bomber');
    expect(playerCard).toContain('×3');
    expect(playerCard).toContain('SIEGE BONUS');
    expect(playerCard).toContain('data-action="clear-orbital-ship"');
    // Purely informational: no dispatch or build action buttons
    expect(playerCard).not.toContain('data-action="queue-ship"');
    expect(playerCard).not.toContain('data-action="start-fleet-target"');
    expect(playerCard).not.toContain('data-action="open-cargo-composer"');

    const enemy = state.asteroids.find((a) => a.owner && a.owner !== 'player')!;
    enemy.stationedShips = { ...emptyShipBag(), frigate: 2 };
    const enemyCard = renderSelectedOrbitalShipCard(state, enemy, 'frigate');
    expect(enemyCard).toContain('Aegis Assault Frigate');
    expect(enemyCard).toContain('GARRISON');
    expect(enemyCard).toContain('×2');
  });
});
