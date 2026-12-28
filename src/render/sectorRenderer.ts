import { ROCK_TYPES, SHIPS, WARHEADS, totalMissilesInBag, totalOreInBag, totalShipsInBag } from '../data/catalog';
import { getColonySensorRadius, isPointInPlayerSensors } from '../engine/commands';
import type { Asteroid, FleetInFlight, GameState } from '../types/game';

export interface Camera2D {
  x: number; // world center x
  y: number; // world center y
  zoom: number;
}

export interface TargetModeOverlay {
  kind: 'missile' | 'fleet' | 'thruster' | 'espionage' | 'redirect' | 'cargo';
  fromAsteroidId?: string;
  fleetId?: string;
  label: string;
}

interface Star {
  x: number;
  y: number;
  size: number;
  alpha: number;
  tint: string;
}

const STARS: Star[] = [];
{
  let s = 42913;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  const tints = ['#dbeafe', '#fde68a', '#bae6fd', '#e2e8f0', '#fed7aa'];
  for (let i = 0; i < 240; i++) {
    STARS.push({
      x: rand(),
      y: rand(),
      size: rand() < 0.15 ? 2 : 1.15,
      alpha: 0.25 + rand() * 0.7,
      tint: tints[Math.floor(rand() * tints.length)],
    });
  }
}

export function screenToWorld(
  sx: number,
  sy: number,
  width: number,
  height: number,
  camera: Camera2D
): { x: number; y: number } {
  return {
    x: (sx - width / 2) / camera.zoom + camera.x,
    y: (sy - height / 2) / camera.zoom + camera.y,
  };
}

export function worldToScreen(
  wx: number,
  wy: number,
  width: number,
  height: number,
  camera: Camera2D
): { x: number; y: number } {
  return {
    x: (wx - camera.x) * camera.zoom + width / 2,
    y: (wy - camera.y) * camera.zoom + height / 2,
  };
}

export function pickFleetAtScreen(
  state: GameState,
  sx: number,
  sy: number,
  width: number,
  height: number,
  camera: Camera2D,
  touchPaddingPx = 24
): FleetInFlight | null {
  const world = screenToWorld(sx, sy, width, height, camera);
  const hitR = touchPaddingPx / Math.max(0.25, camera.zoom);
  let best: FleetInFlight | null = null;
  let bestDist = Infinity;

  for (const flt of state.fleets) {
    if (flt.owner !== 'player') continue;
    const d = Math.hypot(flt.x - world.x, flt.y - world.y);
    if (d <= hitR && d < bestDist) {
      best = flt;
      bestDist = d;
    }
  }
  return best;
}

export function pickAsteroidAtScreen(
  state: GameState,
  sx: number,
  sy: number,
  width: number,
  height: number,
  camera: Camera2D,
  touchPaddingPx = 16
): Asteroid | null {
  const world = screenToWorld(sx, sy, width, height, camera);
  const padWorld = touchPaddingPx / Math.max(0.25, camera.zoom);
  let best: Asteroid | null = null;
  let bestDist = Infinity;

  for (const ast of state.asteroids) {
    const d = Math.hypot(ast.x - world.x, ast.y - world.y);
    if (d <= ast.radius + padWorld && d < bestDist) {
      best = ast;
      bestDist = d;
    }
  }
  return best;
}

function drawPolygonAsteroid(ctx: CanvasRenderingContext2D, ast: Asteroid): void {
  const rock = ROCK_TYPES[ast.rockType];
  const points = 11;
  let s = ast.shapeSeed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };

  ctx.beginPath();
  for (let i = 0; i < points; i++) {
    const angle = (i / points) * Math.PI * 2;
    const r = ast.radius * (0.78 + rand() * 0.3);
    const px = ast.x + Math.cos(angle) * r;
    const py = ast.y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const grad = ctx.createRadialGradient(
    ast.x - ast.radius * 0.3,
    ast.y - ast.radius * 0.3,
    ast.radius * 0.12,
    ast.x,
    ast.y,
    ast.radius * 1.1
  );
  grad.addColorStop(0, rock.highlightColor);
  grad.addColorStop(0.65, rock.surfaceColor);
  grad.addColorStop(1, rock.edgeColor);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(12, 16, 22, 0.85)';
  ctx.stroke();

  // Subtle surface craters
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  for (let c = 0; c < 3; c++) {
    const ca = rand() * Math.PI * 2;
    const cr = rand() * ast.radius * 0.48;
    const cx = ast.x + Math.cos(ca) * cr;
    const cy = ast.y + Math.sin(ca) * cr;
    ctx.beginPath();
    ctx.arc(cx, cy, 2 + rand() * 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function renderSectorMap(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: GameState,
  camera: Camera2D,
  selectedAsteroidId: string | null,
  targetMode: TargetModeOverlay | null,
  nowSec: number,
  highlightAsteroidId: string | null = null,
  selectedFleetId: string | null = null
): void {
  // Deep space background
  ctx.fillStyle = '#070b10';
  ctx.fillRect(0, 0, width, height);

  // Subtle industrial blue-slate dust band
  const bgGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    20,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  bgGrad.addColorStop(0, 'rgba(22, 46, 62, 0.22)');
  bgGrad.addColorStop(0.55, 'rgba(12, 22, 32, 0.12)');
  bgGrad.addColorStop(1, 'rgba(5, 8, 12, 0)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Parallax starfield
  for (const st of STARS) {
    const sx = ((st.x * 1800 - camera.x * 0.16) % width + width) % width;
    const sy = ((st.y * 1200 - camera.y * 0.16) % height + height) % height;
    ctx.globalAlpha = st.alpha;
    ctx.fillStyle = st.tint;
    ctx.fillRect(sx, sy, st.size, st.size);
  }
  ctx.globalAlpha = 1;

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  // Sector boundary & subtle tactical grid
  ctx.strokeStyle = 'rgba(56, 214, 214, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, state.sectorWidth, state.sectorHeight);

  ctx.strokeStyle = 'rgba(56, 214, 214, 0.05)';
  ctx.lineWidth = 1;
  const gridStep = 160;
  for (let gx = gridStep; gx < state.sectorWidth; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, state.sectorHeight);
    ctx.stroke();
  }
  for (let gy = gridStep; gy < state.sectorHeight; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(state.sectorWidth, gy);
    ctx.stroke();
  }

  // Draw player sensor coverage rings first (underneath territory & asteroids)
  if (state.settings.showSensorRings && (!state.isDemoMode || state.enforceSensorFogInDemo)) {
    const flare = state.activeHazard?.kind === 'solar_flare';
    for (const ast of state.asteroids) {
      if (ast.owner !== 'player') continue;
      const rad = getColonySensorRadius(state, ast);
      ctx.save();
      ctx.beginPath();
      ctx.arc(ast.x, ast.y, rad, 0, Math.PI * 2);
      ctx.fillStyle = flare ? 'rgba(245, 158, 11, 0.035)' : 'rgba(34, 211, 238, 0.035)';
      ctx.fill();
      ctx.strokeStyle = flare ? 'rgba(245, 158, 11, 0.24)' : 'rgba(34, 211, 238, 0.2)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.restore();
    }
    for (const flt of state.fleets) {
      if (flt.owner !== 'player' || (flt.ships.scout ?? 0) <= 0) continue;
      const scoutR = (SHIPS.scout.sensorRange ?? 160) * (flare ? 0.55 : 1);
      ctx.save();
      ctx.beginPath();
      ctx.arc(flt.x, flt.y, scoutR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.16)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Draw territory rings & thruster lines first
  for (const ast of state.asteroids) {
    if (ast.owner && state.settings.showTerritoryRings) {
      const f = state.factions[ast.owner];
      ctx.save();
      ctx.beginPath();
      ctx.arc(ast.x, ast.y, ast.radius + 13, 0, Math.PI * 2);
      ctx.strokeStyle = f.color;
      ctx.globalAlpha = ast.id === selectedAsteroidId ? 0.95 : 0.45;
      ctx.lineWidth = ast.id === selectedAsteroidId ? 2.5 : 1.5;
      if (ast.owner !== 'player' && f.treatyWithPlayer === 'war') {
        ctx.setLineDash([6, 4]);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Velocity vector or active thruster course
    if (ast.thrusterTarget) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ast.x, ast.y);
      ctx.lineTo(ast.thrusterTarget.x, ast.thrusterTarget.y);
      ctx.strokeStyle = '#ff9640';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 5]);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ast.thrusterTarget.x, ast.thrusterTarget.y, 7, 0, Math.PI * 2);
      ctx.strokeStyle = '#ff9640';
      ctx.setLineDash([]);
      ctx.stroke();
      ctx.restore();
    } else if (state.settings.showVelocityVectors && Math.hypot(ast.vx, ast.vy) > 0.6) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ast.x, ast.y);
      ctx.lineTo(ast.x + ast.vx * 6, ast.y + ast.vy * 6);
      ctx.strokeStyle = 'rgba(180, 210, 230, 0.25)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Draw asteroids
  for (const ast of state.asteroids) {
    if (ast.thrusterTarget) {
      const ang = Math.atan2(ast.vy, ast.vx) + Math.PI;
      const ex = ast.x + Math.cos(ang) * (ast.radius + 6);
      const ey = ast.y + Math.sin(ang) * (ast.radius + 6);
      const flicker = 0.75 + Math.sin(nowSec * 28 + ast.shapeSeed) * 0.25;
      ctx.beginPath();
      ctx.arc(ex, ey, 8 * flicker, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 148, 56, 0.72)';
      ctx.fill();
    }

    drawPolygonAsteroid(ctx, ast);

    // Shield halo
    if (ast.owner && ast.shieldCurrent > 0 && ast.empStormTimer <= 0) {
      ctx.beginPath();
      ctx.arc(ast.x, ast.y, ast.radius + 6, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(56, 214, 240, 0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Plague outbreak green bio-ring
    if (ast.owner && (ast.plagueTimer ?? 0) > 0) {
      ctx.beginPath();
      ctx.arc(ast.x, ast.y, ast.radius + 4 + Math.sin(nowSec * 8) * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = '#a3e635';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // EMP storm static
    if (ast.empStormTimer > 0) {
      ctx.beginPath();
      ctx.arc(ast.x, ast.y, ast.radius + 5 + Math.sin(nowSec * 20) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = '#38d6f0';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Selection corner brackets
    if (ast.id === selectedAsteroidId) {
      const r = ast.radius + 18 + Math.sin(nowSec * 5) * 2;
      ctx.strokeStyle = '#f0a830';
      ctx.lineWidth = 2.2;
      const len = 9;
      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
      for (const [cx, cy] of corners) {
        const bx = ast.x + cx * r;
        const by = ast.y + cy * r;
        ctx.beginPath();
        ctx.moveTo(bx, by - cy * len);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx - cx * len, by);
        ctx.stroke();
      }
    }

    // Stationed ships sitting visibly in stationary orbit around owned / reconnoitered asteroids
    if (ast.owner && (ast.owner === 'player' || ast.intelTimer > 0)) {
      const totalStationed = totalShipsInBag(ast.stationedShips);
      if (totalStationed > 0) {
        const pips = Math.min(7, totalStationed);
        const fColor = state.factions[ast.owner].color;
        const orbitR = ast.radius + 9;
        for (let p = 0; p < pips; p++) {
          const theta = (p / pips) * Math.PI * 2 - Math.PI / 2;
          const sx = ast.x + Math.cos(theta) * orbitR;
          const sy = ast.y + Math.sin(theta) * orbitR;
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(theta + Math.PI / 2);
          ctx.fillStyle = fColor;
          ctx.strokeStyle = '#070b10';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(4.2, 0);
          ctx.lineTo(-2.8, -2.6);
          ctx.lineTo(-1.4, 0);
          ctx.lineTo(-2.8, 2.6);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Target mode pulsing ring on valid targets
    if (targetMode && ast.id !== targetMode.fromAsteroidId) {
      const valid =
        (targetMode.kind === 'espionage' && ast.owner !== null && ast.owner !== 'player') ||
        (targetMode.kind === 'cargo' && ast.owner === 'player') ||
        targetMode.kind === 'missile' ||
        targetMode.kind === 'fleet' ||
        targetMode.kind === 'redirect';
      if (valid) {
        const pulse = 0.5 + 0.5 * Math.sin(nowSec * 7);
        ctx.beginPath();
        ctx.arc(ast.x, ast.y, ast.radius + 11 + pulse * 4, 0, Math.PI * 2);
        ctx.strokeStyle =
          targetMode.kind === 'missile'
            ? 'rgba(239, 83, 80, 0.8)'
            : targetMode.kind === 'espionage'
              ? 'rgba(176, 133, 245, 0.85)'
              : targetMode.kind === 'redirect' || targetMode.kind === 'cargo'
                ? 'rgba(56, 214, 214, 0.85)'
                : 'rgba(240, 168, 48, 0.8)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    // Active orbital battle or descending surface missiles indicator
    const battleHere = (state.battles ?? []).find((b) => b.asteroidId === ast.id);
    const fallingMissilesHere = (state.surfaceMissiles ?? []).filter((m) => m.asteroidId === ast.id);
    if (battleHere || fallingMissilesHere.length > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 9);
      ctx.save();
      ctx.beginPath();
      ctx.arc(ast.x, ast.y, ast.radius + 14 + pulse * 6, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(239, 83, 80, ${0.65 + pulse * 0.35})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.font = '700 10px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      const tag = battleHere ? '⚔ BATTLE' : `▼ MISSILE×${fallingMissilesHere.length}`;
      const tw = ctx.measureText(tag).width + 8;
      const ty = ast.y - ast.radius - 12 - pulse * 2;
      ctx.fillStyle = 'rgba(64, 14, 14, 0.92)';
      ctx.fillRect(ast.x - tw / 2, ty - 10, tw, 13);
      ctx.strokeStyle = '#ef5350';
      ctx.lineWidth = 1;
      ctx.strokeRect(ast.x - tw / 2, ty - 10, tw, 13);
      ctx.fillStyle = '#fecaca';
      ctx.fillText(tag, ast.x, ty);
      ctx.restore();
    }

    // Demo / training drill target beacon
    if (highlightAsteroidId && ast.id === highlightAsteroidId) {
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 6.5);
      ctx.save();
      ctx.beginPath();
      ctx.arc(ast.x, ast.y, ast.radius + 16 + pulse * 8, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(240, 168, 48, ${0.55 + pulse * 0.45})`;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([7, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '700 10px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      const tag = '▼ DRILL TARGET';
      const tw = ctx.measureText(tag).width + 8;
      const ty = ast.y - ast.radius - (battleHere || fallingMissilesHere.length > 0 ? 28 : 16) - pulse * 3;
      ctx.fillStyle = 'rgba(34, 22, 6, 0.9)';
      ctx.fillRect(ast.x - tw / 2, ty - 10, tw, 13);
      ctx.fillStyle = '#fde047';
      ctx.fillText(tag, ast.x, ty);
      ctx.restore();
    }

    // Label beneath asteroid
    const labelColor = ast.owner ? state.factions[ast.owner].color : ast.scannedByPlayer ? '#cbd5e1' : '#7b8c9d';
    ctx.font = '600 12px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(7, 11, 16, 0.78)';
    const labelY = ast.y + ast.radius + 22;
    const roleTag = ast.owner === 'player' ? (ast.logisticsRole === 'depot' ? ' [DEP]' : ast.logisticsRole === 'exporter' ? ' [EXP]' : '') : '';
    const fullName = ast.name + roleTag;
    const textW = ctx.measureText(fullName).width + 10;
    ctx.fillRect(ast.x - textW / 2, labelY - 11, textW, 15);
    ctx.fillStyle = labelColor;
    ctx.fillText(fullName, ast.x, labelY);

    if (!ast.owner && !ast.scannedByPlayer) {
      ctx.font = '700 10px "Share Tech Mono", monospace';
      ctx.fillStyle = '#64748b';
      ctx.fillText('UNSCANNED', ast.x, labelY + 12);
    } else if (ast.owner === 'player') {
      const shipsTotal = totalShipsInBag(ast.stationedShips);
      const mslTotal = totalMissilesInBag(ast.missiles);
      const orePct = Math.round((totalOreInBag(ast.oreStock) / Math.max(1, ast.oreCapacity)) * 100);
      ctx.font = '600 10px "Share Tech Mono", monospace';
      ctx.fillStyle = (ast.plagueTimer ?? 0) > 0 ? '#a3e635' : orePct >= 95 ? '#f59e0b' : '#94a3b8';
      ctx.fillText(
        `${(ast.plagueTimer ?? 0) > 0 ? 'BIO! ' : ''}S:${shipsTotal} M:${mslTotal} ORE:${orePct}%`,
        ast.x,
        labelY + 12
      );
    }
  }

  // Draw missiles in flight (filtered by Sensor Coverage & Stealth for enemy missiles!)
  for (const m of state.missiles) {
    if (m.owner !== 'player' && !isPointInPlayerSensors(state, m.x, m.y, Boolean(m.cloaked))) {
      continue;
    }
    const def = WARHEADS[m.warhead];
    const target = state.asteroids.find((a) => a.id === m.targetAsteroidId);
    if (target) {
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(target.x, target.y);
      ctx.strokeStyle = m.cloaked ? 'rgba(129, 140, 248, 0.28)' : 'rgba(239, 83, 80, 0.2)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const ang = Math.atan2(m.vy, m.vx);
    ctx.save();
    if (m.cloaked) ctx.globalAlpha = 0.62;
    ctx.beginPath();
    ctx.moveTo(m.x, m.y);
    ctx.lineTo(m.x - Math.cos(ang) * 18, m.y - Math.sin(ang) * 18);
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.translate(m.x, m.y);
    ctx.rotate(ang);
    ctx.fillStyle = m.cloaked ? '#a5b4fc' : '#ffffff';
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-4, -3);
    ctx.lineTo(-4, 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Draw fleets in flight (filtered by Sensor Coverage & Stealth for enemy fleets!)
  for (const flt of state.fleets) {
    if (flt.owner !== 'player' && !isPointInPlayerSensors(state, flt.x, flt.y, Boolean(flt.cloaked))) {
      continue;
    }
    const f = state.factions[flt.owner];
    const target = state.asteroids.find((a) => a.id === flt.targetAsteroidId);
    const ang = target ? Math.atan2(target.y - flt.y, target.x - flt.x) : 0;
    const isSelFleet = selectedFleetId !== null && flt.id === selectedFleetId;
    const isCargo = flt.mission === 'cargo';

    if (target) {
      ctx.beginPath();
      ctx.moveTo(flt.x, flt.y);
      ctx.lineTo(target.x, target.y);
      ctx.strokeStyle = isSelFleet ? '#f0a830' : isCargo ? '#f59e0b' : f.color;
      ctx.globalAlpha = isSelFleet ? 0.85 : 0.28;
      ctx.lineWidth = isSelFleet ? 2.2 : 1.4;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    if (isSelFleet) {
      const r = 15 + Math.sin(nowSec * 6) * 2;
      ctx.save();
      ctx.strokeStyle = '#f0a830';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(flt.x, flt.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    if (flt.cloaked) ctx.globalAlpha = 0.62;
    ctx.translate(flt.x, flt.y);
    ctx.rotate(ang);
    ctx.fillStyle = isCargo ? '#f0a830' : f.color;
    ctx.strokeStyle = isSelFleet ? '#fde047' : flt.cloaked ? '#818cf8' : '#070b10';
    ctx.lineWidth = isSelFleet ? 1.8 : 1.2;
    if (isCargo) {
      ctx.fillRect(-7, -4.5, 14, 9);
      ctx.strokeRect(-7, -4.5, 14, 9);
    } else {
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7.5, -7);
      ctx.lineTo(-3.5, 0);
      ctx.lineTo(-7.5, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    const count = totalShipsInBag(flt.ships);
    ctx.font = '700 10px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = isSelFleet ? '#fde047' : isCargo ? '#f59e0b' : f.color;
    const tag = isCargo
      ? `ORE ${Math.round(totalOreInBag(flt.cargo ?? {}))}u`
      : `${flt.cloaked ? 'CLK ' : ''}${flt.mission.slice(0, 3).toUpperCase()}×${count}`;
    ctx.fillText(tag, flt.x, flt.y - 12);
  }

  // Visual effects in sector scope
  for (const fx of state.effects) {
    if (fx.scope !== 'sector') continue;
    const p = Math.min(1, fx.age / fx.duration);
    const alpha = 1 - p;

    if (fx.kind === 'laser' && fx.tx !== undefined && fx.ty !== undefined) {
      ctx.save();
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(fx.x, fx.y);
      ctx.lineTo(fx.tx, fx.ty);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.radius * (0.25 + p * 0.9), 0, Math.PI * 2);
      if (fx.kind === 'scan' || fx.kind === 'emp') {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      } else {
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = alpha * 0.45;
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#fff5d6';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  ctx.restore();
}
