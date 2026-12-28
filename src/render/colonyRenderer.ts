import { BUILDINGS, ORES, ROCK_TYPES, SHIPS, WARHEADS } from '../data/catalog';
import { canPlaceBuilding } from '../engine/commands';
import type { Asteroid, BuildingInstance, BuildingType, GameState, ShipClass } from '../types/game';

export interface ColonyCamera {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export const ORBITAL_SHIP_ORDER: readonly ShipClass[] = [
  'cruiser',
  'frigate',
  'bomber',
  'assault_pod',
  'interceptor',
  'freighter',
  'colony_ship',
  'scout',
];

export const MAX_VISIBLE_ORBITAL_SHIPS_PER_CLASS = 8;
const ORBIT_ALTITUDE = 80;

export interface OrbitalShipPlacement {
  shipClass: ShipClass;
  sx: number;
  sy: number;
  groundX: number;
  groundY: number;
  screenAngle: number;
  depth: number;
}

export interface OrbitalShipCluster {
  shipClass: ShipClass;
  count: number;
  centerX: number;
  centerY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  badgeX: number;
  badgeY: number;
  shipRadius: number;
  ships: OrbitalShipPlacement[];
}

const BASE_TILE_W = 74;
const BASE_TILE_H = 38;

export function tileToIsoScreen(
  tx: number,
  ty: number,
  gridSize: number,
  width: number,
  height: number,
  camera: ColonyCamera
): { x: number; y: number } {
  const tw = BASE_TILE_W * camera.zoom;
  const th = BASE_TILE_H * camera.zoom;
  const originX = width / 2 + camera.offsetX;
  const originY = height / 2 - (gridSize * th) / 2 + 24 * camera.zoom + camera.offsetY;
  return {
    x: originX + (tx - ty) * (tw / 2),
    y: originY + (tx + ty) * (th / 2),
  };
}

export function screenToIsoTile(
  sx: number,
  sy: number,
  gridSize: number,
  width: number,
  height: number,
  camera: ColonyCamera
): { x: number; y: number } | null {
  const tw = BASE_TILE_W * camera.zoom;
  const th = BASE_TILE_H * camera.zoom;
  const originX = width / 2 + camera.offsetX;
  const originY = height / 2 - (gridSize * th) / 2 + 24 * camera.zoom + camera.offsetY;

  const dx = sx - originX;
  const dy = sy - originY;
  const fx = (dx / (tw / 2) + dy / (th / 2)) / 2;
  const fy = (dy / (th / 2) - dx / (tw / 2)) / 2;

  const tx = Math.floor(fx);
  const ty = Math.floor(fy);
  if (tx < 0 || ty < 0 || tx >= gridSize || ty >= gridSize) return null;
  return { x: tx, y: ty };
}

function drawIsoDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tw: number,
  th: number
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + tw / 2, cy + th / 2);
  ctx.lineTo(cx, cy + th);
  ctx.lineTo(cx - tw / 2, cy + th / 2);
  ctx.closePath();
}

function drawIsoPrism(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tw: number,
  th: number,
  heightPx: number,
  topColor: string,
  leftColor: string,
  rightColor: string,
  scale = 0.72
): void {
  const w = tw * scale;
  const h = th * scale;
  const baseCy = cy + (th - h) / 2;
  const topCy = baseCy - heightPx;

  // Left face
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, topCy + h / 2);
  ctx.lineTo(cx, topCy + h);
  ctx.lineTo(cx, baseCy + h);
  ctx.lineTo(cx - w / 2, baseCy + h / 2);
  ctx.closePath();
  ctx.fillStyle = leftColor;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Right face
  ctx.beginPath();
  ctx.moveTo(cx + w / 2, topCy + h / 2);
  ctx.lineTo(cx, topCy + h);
  ctx.lineTo(cx, baseCy + h);
  ctx.lineTo(cx + w / 2, baseCy + h / 2);
  ctx.closePath();
  ctx.fillStyle = rightColor;
  ctx.fill();
  ctx.stroke();

  // Top face
  drawIsoDiamond(ctx, cx, topCy, w, h);
  ctx.fillStyle = topColor;
  ctx.fill();
  ctx.stroke();
}

function drawBuildingSprite(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  cx: number,
  cy: number,
  tw: number,
  th: number,
  zoom: number,
  nowSec: number,
  thrusterActive: boolean
): void {
  const buildingUnderConstruction = b.buildProgress < 1;

  if (buildingUnderConstruction) {
    // Wireframe construction scaffolding
    const h = 18 * zoom * Math.max(0.25, b.buildProgress);
    drawIsoPrism(
      ctx,
      cx,
      cy,
      tw,
      th,
      h,
      'rgba(240, 168, 48, 0.3)',
      'rgba(180, 118, 28, 0.45)',
      'rgba(130, 82, 20, 0.45)',
      0.74
    );
    // Progress bar above tile
    const bw = 34 * zoom;
    const bh = 4 * zoom;
    ctx.fillStyle = '#090d12';
    ctx.fillRect(cx - bw / 2, cy - h - 10 * zoom, bw, bh);
    ctx.fillStyle = '#f0a830';
    ctx.fillRect(cx - bw / 2, cy - h - 10 * zoom, bw * b.buildProgress, bh);
    return;
  }

  ctx.save();
  if (!b.enabled || b.empDisabledTimer > 0) {
    ctx.globalAlpha = 0.6;
  }

  const centerY = cy + th / 2;

  switch (b.type) {
    case 'command_hub': {
      drawIsoPrism(ctx, cx, cy, tw, th, 18 * zoom, '#5d738a', '#394959', '#273340', 0.84);
      drawIsoPrism(ctx, cx, cy - 14 * zoom, tw, th, 10 * zoom, '#7997b2', '#475c70', '#314252', 0.5);
      // Glowing cyan core beacon
      ctx.beginPath();
      ctx.arc(cx, cy - 15 * zoom, 4.5 * zoom, 0, Math.PI * 2);
      ctx.fillStyle = '#38d6d6';
      ctx.fill();
      // Rotating radar bar
      const ang = nowSec * 2.2;
      ctx.strokeStyle = '#f0a830';
      ctx.lineWidth = 2 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(ang) * 9 * zoom, cy - 22 * zoom);
      ctx.lineTo(cx + Math.cos(ang) * 9 * zoom, cy - 22 * zoom);
      ctx.stroke();
      break;
    }
    case 'solar_array': {
      // Twin angled solar collector wings
      drawIsoPrism(ctx, cx, cy, tw, th, 5 * zoom, '#465463', '#2e3842', '#202830', 0.55);
      drawIsoPrism(ctx, cx, cy - 4 * zoom, tw, th, 3 * zoom, '#2375b8', '#154d7d', '#0f3a5e', 0.84);
      ctx.strokeStyle = 'rgba(130, 220, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - tw * 0.35, cy + th * 0.42 - 6 * zoom);
      ctx.lineTo(cx + tw * 0.35, cy + th * 0.42 - 6 * zoom);
      ctx.stroke();
      break;
    }
    case 'fusion_reactor': {
      drawIsoPrism(ctx, cx, cy, tw, th, 10 * zoom, '#4e5d6b', '#333e48', '#232b33', 0.8);
      // Pulsing emerald plasma sphere
      const pulse = 0.85 + 0.15 * Math.sin(nowSec * 6);
      ctx.beginPath();
      ctx.arc(cx, centerY - 14 * zoom, 10.5 * zoom * pulse, 0, Math.PI * 2);
      ctx.fillStyle = '#3ee08e';
      ctx.fill();
      ctx.strokeStyle = '#d1fae5';
      ctx.lineWidth = 1.6 * zoom;
      ctx.stroke();
      break;
    }
    case 'habitat_dome': {
      drawIsoPrism(ctx, cx, cy, tw, th, 5 * zoom, '#5a6875', '#3c4752', '#2b343d', 0.82);
      // Geodesic glass dome
      ctx.beginPath();
      ctx.arc(cx, centerY - 5 * zoom, 13 * zoom, Math.PI, 0);
      ctx.closePath();
      const domeGrad = ctx.createRadialGradient(
        cx - 4 * zoom,
        centerY - 14 * zoom,
        2 * zoom,
        cx,
        centerY - 5 * zoom,
        14 * zoom
      );
      domeGrad.addColorStop(0, '#c7f2ff');
      domeGrad.addColorStop(0.55, '#5ca8c9');
      domeGrad.addColorStop(1, '#2a5870');
      ctx.fillStyle = domeGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Lit amber window strip
      ctx.fillStyle = '#f8c555';
      ctx.fillRect(cx - 7 * zoom, centerY - 9 * zoom, 14 * zoom, 2.2 * zoom);
      break;
    }
    case 'hydro_farm': {
      drawIsoPrism(ctx, cx, cy, tw, th, 5 * zoom, '#465c52', '#2e4038', '#202e28', 0.8);
      // Green greenhouse bay
      ctx.beginPath();
      ctx.ellipse(cx, centerY - 8 * zoom, 13 * zoom, 8 * zoom, 0, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#48c774';
      ctx.fill();
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 1;
      ctx.stroke();
      break;
    }
    case 'ore_mine': {
      drawIsoPrism(ctx, cx, cy, tw, th, 9 * zoom, '#7d6140', '#543f29', '#3b2b1a', 0.72);
      // Industrial amber derrick crane & reciprocating drill
      const drillBob = Math.sin(nowSec * 9) * 3 * zoom;
      ctx.strokeStyle = '#e09b3d';
      ctx.lineWidth = 2.4 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx - 8 * zoom, centerY - 6 * zoom);
      ctx.lineTo(cx, centerY - 26 * zoom);
      ctx.lineTo(cx + 8 * zoom, centerY - 6 * zoom);
      ctx.stroke();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 24 * zoom);
      ctx.lineTo(cx, centerY - 6 * zoom + drillBob);
      ctx.stroke();
      break;
    }
    case 'ore_refinery': {
      drawIsoPrism(ctx, cx, cy, tw, th, 15 * zoom, '#8f6b36', '#5e4522', '#423017', 0.84);
      // Twin smokestacks with amber glow
      for (const ox of [-7, 7]) {
        ctx.fillStyle = '#475569';
        ctx.fillRect(cx + ox * zoom - 2.5 * zoom, centerY - 28 * zoom, 5 * zoom, 14 * zoom);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(cx + ox * zoom - 2 * zoom, centerY - 29 * zoom, 4 * zoom, 2.5 * zoom);
      }
      break;
    }
    case 'defense_laser': {
      drawIsoPrism(ctx, cx, cy, tw, th, 8 * zoom, '#6b474b', '#472e31', '#301e20', 0.68);
      // Rotating twin-barrel turret
      const rot = Math.sin(nowSec * 1.4 + b.x) * 0.8;
      ctx.beginPath();
      ctx.arc(cx, centerY - 12 * zoom, 7.5 * zoom, 0, Math.PI * 2);
      ctx.fillStyle = '#94a3b8';
      ctx.fill();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.4 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 12 * zoom);
      ctx.lineTo(cx + Math.cos(rot - 0.7) * 14 * zoom, centerY - 12 * zoom + Math.sin(rot - 0.7) * 10 * zoom);
      ctx.stroke();
      break;
    }
    case 'shield_gen': {
      drawIsoPrism(ctx, cx, cy, tw, th, 10 * zoom, '#3b6478', '#254252', '#192e3a', 0.76);
      // Glowing cyan emitter spire
      ctx.strokeStyle = '#38d6f0';
      ctx.lineWidth = 3 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 8 * zoom);
      ctx.lineTo(cx, centerY - 28 * zoom);
      ctx.stroke();
      const r = (5 + Math.sin(nowSec * 5) * 1.5) * zoom;
      ctx.beginPath();
      ctx.arc(cx, centerY - 29 * zoom, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 214, 240, 0.85)';
      ctx.fill();
      break;
    }
    case 'missile_silo': {
      drawIsoPrism(ctx, cx, cy, tw, th, 12 * zoom, '#754e3c', '#4f3326', '#38231a', 0.78);
      // Recessed silo hatch & warhead tip
      ctx.beginPath();
      ctx.ellipse(cx, centerY - 11 * zoom, 8 * zoom, 4.5 * zoom, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#111827';
      ctx.fill();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 21 * zoom);
      ctx.lineTo(cx - 3.5 * zoom, centerY - 11 * zoom);
      ctx.lineTo(cx + 3.5 * zoom, centerY - 11 * zoom);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'shipyard': {
      drawIsoPrism(ctx, cx, cy, tw, th, 9 * zoom, '#5b6c7d', '#3a4654', '#27303b', 0.88);
      // Gantry cranes
      ctx.strokeStyle = '#f0a830';
      ctx.lineWidth = 2.2 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx - 12 * zoom, centerY - 7 * zoom);
      ctx.lineTo(cx - 12 * zoom, centerY - 24 * zoom);
      ctx.lineTo(cx + 12 * zoom, centerY - 24 * zoom);
      ctx.lineTo(cx + 12 * zoom, centerY - 7 * zoom);
      ctx.stroke();
      // Miniature hull inside gantry
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(cx + 8 * zoom, centerY - 15 * zoom);
      ctx.lineTo(cx - 7 * zoom, centerY - 19 * zoom);
      ctx.lineTo(cx - 7 * zoom, centerY - 11 * zoom);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'spy_uplink': {
      drawIsoPrism(ctx, cx, cy, tw, th, 10 * zoom, '#5a4e73', '#3b324d', '#282136', 0.7);
      // Parabolic dish
      ctx.strokeStyle = '#c4b5fd';
      ctx.lineWidth = 2 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 8 * zoom);
      ctx.lineTo(cx, centerY - 22 * zoom);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 3 * zoom, centerY - 24 * zoom, 8 * zoom, Math.PI * 0.7, Math.PI * 1.65);
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 2.5 * zoom;
      ctx.stroke();
      break;
    }
    case 'asteroid_engine': {
      drawIsoPrism(ctx, cx, cy, tw, th, 14 * zoom, '#7d5336', '#543520', '#382314', 0.82);
      // Massive thruster bell
      ctx.beginPath();
      ctx.arc(cx, centerY - 15 * zoom, 8 * zoom, 0, Math.PI * 2);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = '#ff9640';
      ctx.lineWidth = 2 * zoom;
      ctx.stroke();
      if (thrusterActive) {
        const f = 0.8 + Math.sin(nowSec * 30) * 0.25;
        ctx.beginPath();
        ctx.arc(cx, centerY - 15 * zoom, 6 * zoom * f, 0, Math.PI * 2);
        ctx.fillStyle = '#ffb74d';
        ctx.fill();
      }
      break;
    }
    case 'trade_beacon': {
      drawIsoPrism(ctx, cx, cy, tw, th, 9 * zoom, '#7a6c35', '#524822', '#383116', 0.72);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 8 * zoom);
      ctx.lineTo(cx, centerY - 28 * zoom);
      ctx.stroke();
      const blink = Math.sin(nowSec * 7) > 0;
      ctx.beginPath();
      ctx.arc(cx, centerY - 29 * zoom, 3.8 * zoom, 0, Math.PI * 2);
      ctx.fillStyle = blink ? '#fde047' : '#ca8a04';
      ctx.fill();
      break;
    }
    case 'repair_bay': {
      drawIsoPrism(ctx, cx, cy, tw, th, 10 * zoom, '#3b6e61', '#264b42', '#19332d', 0.82);
      const armSwing = Math.sin(nowSec * 4.5 + b.x) * 5 * zoom;
      ctx.strokeStyle = '#46d9a8';
      ctx.lineWidth = 2.2 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx - 9 * zoom, centerY - 10 * zoom);
      ctx.lineTo(cx - 2 * zoom + armSwing * 0.5, centerY - 23 * zoom);
      ctx.lineTo(cx + 6 * zoom + armSwing, centerY - 16 * zoom);
      ctx.stroke();
      ctx.fillStyle = '#4ce07a';
      ctx.fillRect(cx - 5 * zoom, centerY - 12 * zoom, 10 * zoom, 3 * zoom);
      ctx.fillRect(cx - 1.5 * zoom, centerY - 15.5 * zoom, 3 * zoom, 10 * zoom);
      const spark = 0.5 + 0.5 * Math.sin(nowSec * 16 + b.y);
      ctx.beginPath();
      ctx.arc(cx + 6 * zoom + armSwing, centerY - 16 * zoom, (1.8 + spark * 1.4) * zoom, 0, Math.PI * 2);
      ctx.fillStyle = '#a7f3d0';
      ctx.fill();
      break;
    }
    case 'antimatter_core': {
      drawIsoPrism(ctx, cx, cy, tw, th, 13 * zoom, '#583b75', '#3b2552', '#261736', 0.84);
      const pulse = 0.85 + 0.2 * Math.sin(nowSec * 9);
      ctx.beginPath();
      ctx.arc(cx, centerY - 18 * zoom, 11 * zoom * pulse, 0, Math.PI * 2);
      ctx.fillStyle = '#c084fc';
      ctx.fill();
      ctx.strokeStyle = '#f3e8ff';
      ctx.lineWidth = 2 * zoom;
      ctx.stroke();
      break;
    }
    case 'security_hq': {
      drawIsoPrism(ctx, cx, cy, tw, th, 13 * zoom, '#3b577d', '#243954', '#18273b', 0.78);
      ctx.fillStyle = '#60a5fa';
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 25 * zoom);
      ctx.lineTo(cx + 7 * zoom, centerY - 20 * zoom);
      ctx.lineTo(cx + 5 * zoom, centerY - 11 * zoom);
      ctx.lineTo(cx, centerY - 8 * zoom);
      ctx.lineTo(cx - 5 * zoom, centerY - 11 * zoom);
      ctx.lineTo(cx - 7 * zoom, centerY - 20 * zoom);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'medical_bay': {
      drawIsoPrism(ctx, cx, cy, tw, th, 8 * zoom, '#7d4c68', '#543245', '#38202e', 0.8);
      ctx.fillStyle = '#f9a8d4';
      ctx.fillRect(cx - 6 * zoom, centerY - 15 * zoom, 12 * zoom, 3.5 * zoom);
      ctx.fillRect(cx - 1.75 * zoom, centerY - 19.25 * zoom, 3.5 * zoom, 12 * zoom);
      break;
    }
    case 'deep_drill': {
      drawIsoPrism(ctx, cx, cy, tw, th, 12 * zoom, '#8f4f28', '#5e3218', '#40210f', 0.8);
      const beamPulse = 0.65 + 0.35 * Math.sin(nowSec * 14);
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 3 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx - 9 * zoom, centerY - 8 * zoom);
      ctx.lineTo(cx, centerY - 30 * zoom);
      ctx.lineTo(cx + 9 * zoom, centerY - 8 * zoom);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 220, 120, ${beamPulse})`;
      ctx.lineWidth = 2.6 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 28 * zoom);
      ctx.lineTo(cx, centerY - 4 * zoom);
      ctx.stroke();
      break;
    }
    case 'ore_silo': {
      drawIsoPrism(ctx, cx, cy, tw, th, 15 * zoom, '#8a5d29', '#5e3f1a', '#3d280f', 0.84);
      // Twin cylindrical storage tanks
      for (const ox of [-6, 6]) {
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.ellipse(cx + ox * zoom, centerY - 17 * zoom, 5 * zoom, 3 * zoom, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      break;
    }
    case 'flak_battery': {
      drawIsoPrism(ctx, cx, cy, tw, th, 10 * zoom, '#7d4a2d', '#54301c', '#381f11', 0.78);
      const rot = Math.sin(nowSec * 2.1 + b.y) * 0.7;
      ctx.beginPath();
      ctx.arc(cx, centerY - 13 * zoom, 8.5 * zoom, 0, Math.PI * 2);
      ctx.fillStyle = '#64748b';
      ctx.fill();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.6 * zoom;
      for (const off of [-2.4, 2.4]) {
        ctx.beginPath();
        ctx.moveTo(cx + off * zoom, centerY - 13 * zoom);
        ctx.lineTo(
          cx + off * zoom + Math.cos(rot - 0.8) * 14 * zoom,
          centerY - 13 * zoom + Math.sin(rot - 0.8) * 10 * zoom
        );
        ctx.stroke();
      }
      break;
    }
    case 'sensor_array': {
      drawIsoPrism(ctx, cx, cy, tw, th, 9 * zoom, '#2c6875', '#1b454f', '#122f36', 0.74);
      const sweep = nowSec * 2.4;
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.2 * zoom;
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 8 * zoom);
      ctx.lineTo(cx, centerY - 28 * zoom);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, centerY - 26 * zoom, 8 * zoom, sweep, sweep + Math.PI * 0.9);
      ctx.strokeStyle = '#a5f3fc';
      ctx.lineWidth = 2 * zoom;
      ctx.stroke();
      break;
    }
    case 'cloak_gen': {
      drawIsoPrism(ctx, cx, cy, tw, th, 11 * zoom, '#43407d', '#2b2854', '#1b1938', 0.78);
      const shimmer = 0.5 + 0.5 * Math.sin(nowSec * 7);
      ctx.strokeStyle = `rgba(129, 140, 248, ${0.45 + shimmer * 0.5})`;
      ctx.lineWidth = 2 * zoom;
      ctx.beginPath();
      ctx.arc(cx, centerY - 18 * zoom, (7 + shimmer * 3) * zoom, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'troop_barracks': {
      drawIsoPrism(ctx, cx, cy, tw, th, 12 * zoom, '#2f6b55', '#1d4738', '#122e24', 0.84);
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.moveTo(cx, centerY - 23 * zoom);
      ctx.lineTo(cx + 6 * zoom, centerY - 13 * zoom);
      ctx.lineTo(cx - 6 * zoom, centerY - 13 * zoom);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }

  // Damage HP bar if damaged
  if (b.hp < b.maxHp) {
    const ratio = Math.max(0, b.hp / b.maxHp);
    const bw = 32 * zoom;
    const bh = 4 * zoom;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(cx - bw / 2, cy - 28 * zoom, bw, bh);
    ctx.fillStyle = ratio > 0.5 ? '#4ce07a' : ratio > 0.25 ? '#f0a830' : '#ef4444';
    ctx.fillRect(cx - bw / 2, cy - 28 * zoom, bw * ratio, bh);
  }

  ctx.restore();
}

function drawBattleShipSprite(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  screenAngle: number,
  shipClass: ShipClass,
  color: string,
  accent: string,
  hpRatio: number,
  zoom: number,
  nowSec: number,
  showHpBar = true,
  thrusterBoost = false
): void {
  const scale =
    zoom *
    (shipClass === 'cruiser'
      ? 1.7
      : shipClass === 'frigate'
        ? 1.35
        : shipClass === 'bomber' || shipClass === 'colony_ship' || shipClass === 'freighter'
          ? 1.15
          : shipClass === 'assault_pod'
            ? 1.05
            : shipClass === 'interceptor'
              ? 0.98
              : 0.78);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(screenAngle);

  const flicker = 0.75 + 0.25 * Math.sin(nowSec * 36 + sx);
  if (thrusterBoost) {
    ctx.strokeStyle = accent || '#38d6d6';
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 4 * scale;
    ctx.beginPath();
    ctx.moveTo(-9 * scale, 0);
    ctx.lineTo(-26 * scale * flicker, 0);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.moveTo(-9 * scale, 0);
    ctx.lineTo(-19 * scale * flicker, 0);
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else {
    ctx.fillStyle = accent || '#38d6d6';
    ctx.globalAlpha = showHpBar ? 0.85 : 0.45;
    ctx.beginPath();
    ctx.arc(-10 * scale, 0, (showHpBar ? 3.6 : 2.3) * scale * flicker, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = color;
  ctx.strokeStyle = '#090e14';
  ctx.lineWidth = Math.max(1, 1.3 * zoom);

  if (shipClass === 'cruiser') {
    // Dreadnought twin-nacelle cruiser
    ctx.beginPath();
    ctx.moveTo(15 * scale, 0);
    ctx.lineTo(7 * scale, -4.5 * scale);
    ctx.lineTo(2 * scale, -9 * scale);
    ctx.lineTo(-11 * scale, -9 * scale);
    ctx.lineTo(-8 * scale, -3 * scale);
    ctx.lineTo(-11 * scale, 0);
    ctx.lineTo(-8 * scale, 3 * scale);
    ctx.lineTo(-11 * scale, 9 * scale);
    ctx.lineTo(2 * scale, 9 * scale);
    ctx.lineTo(7 * scale, 4.5 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-2 * scale, -2.5 * scale, 8 * scale, 5 * scale);
  } else if (shipClass === 'frigate') {
    ctx.beginPath();
    ctx.moveTo(13 * scale, 0);
    ctx.lineTo(4 * scale, -5 * scale);
    ctx.lineTo(-4 * scale, -9 * scale);
    ctx.lineTo(-10 * scale, -6 * scale);
    ctx.lineTo(-8 * scale, 0);
    ctx.lineTo(-10 * scale, 6 * scale);
    ctx.lineTo(-4 * scale, 9 * scale);
    ctx.lineTo(4 * scale, 5 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e2f1ff';
    ctx.fillRect(-1 * scale, -2 * scale, 6 * scale, 4 * scale);
  } else if (shipClass === 'bomber') {
    // Broad twin-boom strike bomber
    ctx.beginPath();
    ctx.moveTo(10 * scale, 0);
    ctx.lineTo(2 * scale, -9 * scale);
    ctx.lineTo(-8 * scale, -8 * scale);
    ctx.lineTo(-5 * scale, 0);
    ctx.lineTo(-8 * scale, 8 * scale);
    ctx.lineTo(2 * scale, 9 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(3 * scale, 0, 2.2 * scale, 0, Math.PI * 2);
    ctx.fill();
  } else if (shipClass === 'interceptor') {
    ctx.beginPath();
    ctx.moveTo(12 * scale, 0);
    ctx.lineTo(-7 * scale, -7.5 * scale);
    ctx.lineTo(-4 * scale, 0);
    ctx.lineTo(-7 * scale, 7.5 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(3 * scale, 0, 1.8 * scale, 0, Math.PI * 2);
    ctx.fill();
  } else if (shipClass === 'assault_pod') {
    // Armored hexagonal boarding craft
    ctx.beginPath();
    ctx.moveTo(10 * scale, -3 * scale);
    ctx.lineTo(10 * scale, 3 * scale);
    ctx.lineTo(3 * scale, 7 * scale);
    ctx.lineTo(-8 * scale, 5 * scale);
    ctx.lineTo(-8 * scale, -5 * scale);
    ctx.lineTo(3 * scale, -7 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#34d399';
    ctx.fillRect(-3 * scale, -2.5 * scale, 7 * scale, 5 * scale);
  } else if (shipClass === 'freighter' || shipClass === 'colony_ship') {
    ctx.beginPath();
    ctx.rect(-9 * scale, -5.5 * scale, 18 * scale, 11 * scale);
    ctx.fill();
    ctx.stroke();
    if (shipClass === 'freighter') {
      ctx.fillStyle = '#f0a830';
      ctx.fillRect(-6 * scale, -3.5 * scale, 5 * scale, 7 * scale);
      ctx.fillRect(1 * scale, -3.5 * scale, 5 * scale, 7 * scale);
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(10 * scale, 0);
    ctx.lineTo(-6 * scale, -5 * scale);
    ctx.lineTo(-3 * scale, 0);
    ctx.lineTo(-6 * scale, 5 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();

  if (showHpBar) {
    const bw = (shipClass === 'cruiser' ? 34 : shipClass === 'frigate' ? 28 : 20) * zoom;
    const bh = Math.max(2.5, 3.2 * zoom);
    const clamped = Math.max(0, Math.min(1, hpRatio));
    ctx.fillStyle = 'rgba(7, 11, 16, 0.85)';
    ctx.fillRect(sx - bw / 2, sy - 15 * zoom, bw, bh);
    ctx.fillStyle = clamped > 0.55 ? '#4ce07a' : clamped > 0.25 ? '#f0a830' : '#ef4444';
    ctx.fillRect(sx - bw / 2, sy - 15 * zoom, bw * clamped, bh);
  }
}

const ORBITAL_SHIP_METRICS: Record<ShipClass, { colGap: number; rowGap: number; shipRadius: number }> = {
  cruiser: { colGap: 25, rowGap: 18, shipRadius: 15 },
  frigate: { colGap: 21, rowGap: 15, shipRadius: 13 },
  bomber: { colGap: 19, rowGap: 14, shipRadius: 11.5 },
  colony_ship: { colGap: 19, rowGap: 13.5, shipRadius: 11 },
  freighter: { colGap: 19, rowGap: 13.5, shipRadius: 11 },
  assault_pod: { colGap: 17, rowGap: 13, shipRadius: 10 },
  interceptor: { colGap: 16, rowGap: 12, shipRadius: 9.5 },
  scout: { colGap: 14.5, rowGap: 11, shipRadius: 8.5 },
};

const WING_FORMATIONS: Record<number, readonly [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-0.52, 0],
    [0.52, 0],
  ],
  3: [
    [0, -0.45],
    [-0.6, 0.45],
    [0.6, 0.45],
  ],
  4: [
    [-0.55, -0.48],
    [0.55, -0.48],
    [-0.55, 0.48],
    [0.55, 0.48],
  ],
  5: [
    [-0.95, -0.48],
    [0, -0.48],
    [0.95, -0.48],
    [-0.5, 0.52],
    [0.5, 0.52],
  ],
  6: [
    [-0.95, -0.48],
    [0, -0.48],
    [0.95, -0.48],
    [-0.95, 0.52],
    [0, 0.52],
    [0.95, 0.52],
  ],
  7: [
    [-1.26, -0.5],
    [-0.42, -0.5],
    [0.42, -0.5],
    [1.26, -0.5],
    [-0.85, 0.52],
    [0, 0.52],
    [0.85, 0.52],
  ],
  8: [
    [-1.26, -0.5],
    [-0.42, -0.5],
    [0.42, -0.5],
    [1.26, -0.5],
    [-1.26, 0.52],
    [-0.42, 0.52],
    [0.42, 0.52],
    [1.26, 0.52],
  ],
};

function getClusterOrbitAngles(clusterCount: number): number[] {
  if (clusterCount <= 0) return [];
  if (clusterCount === 1) return [-Math.PI * 0.5];
  if (clusterCount === 2) return [-Math.PI * 0.72, -Math.PI * 0.28];
  if (clusterCount === 3) return [-Math.PI * 0.78, -Math.PI * 0.5, -Math.PI * 0.22];
  if (clusterCount === 4) return [-Math.PI * 0.86, -Math.PI * 0.62, -Math.PI * 0.38, -Math.PI * 0.14];
  const angles: number[] = [];
  const start = -Math.PI * 0.82;
  const step = (Math.PI * 2) / clusterCount;
  for (let i = 0; i < clusterCount; i++) {
    angles.push(start + i * step);
  }
  return angles;
}

export function computeStationedOrbitalLayout(
  asteroid: Asteroid,
  width: number,
  height: number,
  camera: ColonyCamera,
  nowSec: number
): OrbitalShipCluster[] {
  if (!asteroid.owner) return [];

  const activeClasses = ORBITAL_SHIP_ORDER.filter((cls) => (asteroid.stationedShips[cls] ?? 0) > 0);
  if (activeClasses.length === 0) return [];

  const tw = BASE_TILE_W * camera.zoom;
  const th = BASE_TILE_H * camera.zoom;
  const centerGrid = (asteroid.gridSize - 1) / 2;
  const orbitIsoR = asteroid.gridSize * 0.86;
  const angles = getClusterOrbitAngles(activeClasses.length);

  const clusters: OrbitalShipCluster[] = [];

  for (let ci = 0; ci < activeClasses.length; ci++) {
    const cls = activeClasses[ci];
    const totalCount = asteroid.stationedShips[cls] ?? 0;
    const visibleCount = Math.min(MAX_VISIBLE_ORBITAL_SHIPS_PER_CLASS, totalCount);
    const phi = angles[ci];

    // Map screen-even angle phi onto the concentric isometric orbital ellipse
    const u = Math.cos(phi) * orbitIsoR;
    const v = Math.sin(phi) * orbitIsoR;
    const gx = centerGrid + (u + v) / 2;
    const gy = centerGrid + (v - u) / 2;
    const anchorGround = tileToIsoScreen(gx, gy, asteroid.gridSize, width, height, camera);
    const anchorCenterX = anchorGround.x;
    const anchorCenterY = anchorGround.y + th * 0.4 - ORBIT_ALTITUDE * camera.zoom;

    // Shared clockwise orbital tangent heading for every ship in this squadron
    const tanX = -Math.sin(phi) * (tw / 2);
    const tanY = Math.cos(phi) * (th / 2);
    const screenAngle = Math.atan2(tanY, tanX);

    const metrics = ORBITAL_SHIP_METRICS[cls];
    const formation = WING_FORMATIONS[visibleCount] ?? WING_FORMATIONS[MAX_VISIBLE_ORBITAL_SHIPS_PER_CLASS];

    const ships: OrbitalShipPlacement[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let si = 0; si < visibleCount; si++) {
      const [fx, fy] = formation[si];
      const dx = fx * metrics.colGap * camera.zoom;
      const dy = fy * metrics.rowGap * camera.zoom;
      const bob = Math.sin(nowSec * 1.6 + ci * 1.7 + si * 0.45) * 1.4 * camera.zoom;
      const sx = anchorCenterX + dx;
      const sy = anchorCenterY + dy + bob;
      const groundX = anchorCenterX + dx;
      const groundY = anchorGround.y + th * 0.45 + dy * 0.65;

      ships.push({
        shipClass: cls,
        sx,
        sy,
        groundX,
        groundY,
        screenAngle,
        depth: groundY,
      });

      const pad = metrics.shipRadius * camera.zoom;
      if (sx - pad < minX) minX = sx - pad;
      if (sx + pad > maxX) maxX = sx + pad;
      if (sy - pad < minY) minY = sy - pad;
      if (sy + pad > maxY) maxY = sy + pad;
    }

    ships.sort((a, b) => a.depth - b.depth);

    const badgeX = (minX + maxX) / 2;
    const badgeY = maxY + Math.max(9, 11 * camera.zoom);

    clusters.push({
      shipClass: cls,
      count: totalCount,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      minX,
      maxX,
      minY,
      maxY,
      badgeX,
      badgeY,
      shipRadius: metrics.shipRadius,
      ships,
    });
  }

  clusters.sort((a, b) => a.centerY - b.centerY);
  return clusters;
}

export function pickOrbitalShipAtScreen(
  asteroid: Asteroid,
  sx: number,
  sy: number,
  width: number,
  height: number,
  camera: ColonyCamera,
  nowSec: number,
  touchPadding = 12
): ShipClass | null {
  const clusters = computeStationedOrbitalLayout(asteroid, width, height, camera, nowSec);
  if (clusters.length === 0) return null;

  let bestClass: ShipClass | null = null;
  let bestDist = Infinity;

  for (const cluster of clusters) {
    const shipHitR = Math.max(16, cluster.shipRadius * camera.zoom + touchPadding);
    let clusterHit = false;
    let minD = Infinity;

    for (const ship of cluster.ships) {
      const d = Math.hypot(sx - ship.sx, sy - ship.sy);
      if (d < minD) minD = d;
      if (d <= shipHitR) {
        clusterHit = true;
      }
    }

    // Also allow tapping anywhere inside the cluster's padded bounding box or its ×N badge pill
    const boxPad = Math.max(8, touchPadding * 0.75);
    const inClusterBox =
      sx >= cluster.minX - boxPad &&
      sx <= cluster.maxX + boxPad &&
      sy >= cluster.minY - boxPad &&
      sy <= cluster.badgeY + 10 + boxPad * 0.6;

    if (inClusterBox) {
      clusterHit = true;
      const centerDist = Math.hypot(sx - cluster.centerX, sy - cluster.centerY);
      if (centerDist < minD) minD = centerDist;
    }

    if (clusterHit && minD < bestDist) {
      bestDist = minD;
      bestClass = cluster.shipClass;
    }
  }

  return bestClass;
}

export function renderColonySurface(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: GameState,
  asteroid: Asteroid,
  camera: ColonyCamera,
  selectedTile: { x: number; y: number } | null,
  hoverTile: { x: number; y: number } | null,
  buildMode: BuildingType | null,
  nowSec: number,
  highlightTiles: { x: number; y: number }[] = [],
  selectedOrbitalShipClass: ShipClass | null = null,
  hoverOrbitalShipClass: ShipClass | null = null
): void {
  // Deep-space star backdrop
  ctx.fillStyle = '#070b10';
  ctx.fillRect(0, 0, width, height);

  const grad = ctx.createRadialGradient(
    width / 2,
    height / 2,
    30,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.72
  );
  grad.addColorStop(0, 'rgba(30, 52, 68, 0.25)');
  grad.addColorStop(1, 'rgba(7, 11, 16, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Static subtle stars
  ctx.fillStyle = 'rgba(220, 238, 255, 0.48)';
  for (let i = 0; i < 75; i++) {
    const sx = ((i * 197 + asteroid.shapeSeed * 7) % 1000) / 1000 * width;
    const sy = ((i * 353 + asteroid.shapeSeed * 13) % 1000) / 1000 * height;
    ctx.fillRect(sx, sy, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1);
  }

  const tw = BASE_TILE_W * camera.zoom;
  const th = BASE_TILE_H * camera.zoom;
  const cliffH = 18 * camera.zoom;
  const rock = ROCK_TYPES[asteroid.rockType];
  const buildingById = new Map(asteroid.buildings.map((b) => [b.id, b]));
  const activeBattle = (state.battles ?? []).find((b) => b.asteroidId === asteroid.id) ?? null;

  // Draw isometric tiles back-to-front (painter's order: x + y ascending)
  for (let sum = 0; sum <= (asteroid.gridSize - 1) * 2; sum++) {
    for (let x = 0; x < asteroid.gridSize; x++) {
      const y = sum - x;
      if (y < 0 || y >= asteroid.gridSize) continue;
      const tile = asteroid.tiles[y * asteroid.gridSize + x];
      if (!tile || tile.terrain === 'void') continue;

      const pos = tileToIsoScreen(x, y, asteroid.gridSize, width, height, camera);
      const cx = pos.x;
      const cy = pos.y;

      // Cliff skirts underneath exposed front edges
      const southVoid = y + 1 >= asteroid.gridSize || asteroid.tiles[(y + 1) * asteroid.gridSize + x].terrain === 'void';
      const eastVoid = x + 1 >= asteroid.gridSize || asteroid.tiles[y * asteroid.gridSize + (x + 1)].terrain === 'void';

      if (southVoid) {
        ctx.beginPath();
        ctx.moveTo(cx - tw / 2, cy + th / 2);
        ctx.lineTo(cx, cy + th);
        ctx.lineTo(cx, cy + th + cliffH);
        ctx.lineTo(cx - tw / 2, cy + th / 2 + cliffH);
        ctx.closePath();
        ctx.fillStyle = rock.edgeColor;
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (eastVoid) {
        ctx.beginPath();
        ctx.moveTo(cx + tw / 2, cy + th / 2);
        ctx.lineTo(cx, cy + th);
        ctx.lineTo(cx, cy + th + cliffH);
        ctx.lineTo(cx + tw / 2, cy + th / 2 + cliffH);
        ctx.closePath();
        ctx.fillStyle = '#1c2128';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Top diamond surface
      drawIsoDiamond(ctx, cx, cy, tw, th);
      const checker = (x + y) % 2 === 0;
      ctx.fillStyle =
        tile.terrain === 'crater'
          ? '#202226'
          : checker
            ? rock.surfaceColor
            : rock.highlightColor;
      ctx.fill();
      ctx.strokeStyle = 'rgba(10, 14, 20, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Crater ring
      if (tile.terrain === 'crater') {
        ctx.beginPath();
        ctx.ellipse(cx, cy + th / 2, tw * 0.24, th * 0.24, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#111317';
        ctx.fill();
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Glowing ore vein crystal cluster
      if (tile.terrain === 'vein' && tile.veinOre) {
        const oreDef = ORES[tile.veinOre];
        const glow = 0.65 + 0.35 * Math.sin(nowSec * 3.2 + x * 2 + y);
        ctx.save();
        ctx.fillStyle = oreDef.color;
        ctx.globalAlpha = glow;
        ctx.beginPath();
        ctx.moveTo(cx, cy + th * 0.22);
        ctx.lineTo(cx + 6 * camera.zoom, cy + th * 0.56);
        ctx.lineTo(cx, cy + th * 0.72);
        ctx.lineTo(cx - 6 * camera.zoom, cy + th * 0.56);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.font = `700 ${Math.round(8.5 * camera.zoom)}px "Share Tech Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.fillStyle = oreDef.color;
        if (!tile.buildingId) {
          ctx.fillText(oreDef.short, cx, cy + th * 0.88);
        }
        ctx.restore();
      }

      // Hover or build ghost highlight
      const isHover = hoverTile && hoverTile.x === x && hoverTile.y === y;
      const isSelected = selectedTile && selectedTile.x === x && selectedTile.y === y;

      if (buildMode && asteroid.owner === 'player') {
        const check = canPlaceBuilding(state, asteroid.id, buildMode, x, y, 'player');
        if (isHover || (tile.buildingId === null && tile.terrain !== 'crater')) {
          drawIsoDiamond(ctx, cx, cy, tw, th);
          if (isHover) {
            ctx.fillStyle = check.ok ? 'rgba(76, 224, 122, 0.38)' : 'rgba(239, 68, 68, 0.38)';
            ctx.fill();
            ctx.strokeStyle = check.ok ? '#4ce07a' : '#ef4444';
            ctx.lineWidth = 2;
            ctx.stroke();
          } else if (check.ok) {
            ctx.strokeStyle =
              (buildMode === 'ore_mine' || buildMode === 'deep_drill') && tile.terrain === 'vein'
                ? 'rgba(240, 168, 48, 0.85)'
                : 'rgba(56, 214, 214, 0.28)';
            ctx.lineWidth = (buildMode === 'ore_mine' || buildMode === 'deep_drill') && tile.terrain === 'vein' ? 2 : 1;
            ctx.stroke();
          }
        }
      } else if (isSelected || isHover) {
        drawIsoDiamond(ctx, cx, cy, tw, th);
        ctx.fillStyle = isSelected ? 'rgba(240, 168, 48, 0.24)' : 'rgba(56, 214, 214, 0.16)';
        ctx.fill();
        ctx.strokeStyle = isSelected ? '#f0a830' : '#38d6d6';
        ctx.lineWidth = isSelected ? 2.2 : 1.4;
        ctx.stroke();
      }

      // Building on tile
      if (tile.buildingId) {
        const b = buildingById.get(tile.buildingId);
        if (b) {
          drawBuildingSprite(
            ctx,
            b,
            cx,
            cy,
            tw,
            th,
            camera.zoom,
            nowSec,
            asteroid.thrusterTarget !== null
          );
        }
      }

      // Demo / training tile beacon
      if (highlightTiles.length > 0 && highlightTiles.some((ht) => ht.x === x && ht.y === y)) {
        const pulse = 0.5 + 0.5 * Math.sin(nowSec * 7);
        ctx.save();
        drawIsoDiamond(ctx, cx, cy, tw, th);
        ctx.fillStyle = `rgba(240, 168, 48, ${0.14 + pulse * 0.2})`;
        ctx.fill();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Clean top-pass building labels so neighboring sprites never clip tags
  if (camera.zoom >= 0.72) {
    const fontSize = Math.max(8, Math.round(9 * camera.zoom));
    ctx.font = `700 ${fontSize}px "Share Tech Mono", monospace`;
    ctx.textAlign = 'center';
    for (const b of asteroid.buildings) {
      if (b.buildProgress < 1) continue;
      const pos = tileToIsoScreen(b.x, b.y, asteroid.gridSize, width, height, camera);
      const label = BUILDINGS[b.type].short;
      const bw = ctx.measureText(label).width + 6;
      const bh = fontSize + 3;
      const lx = pos.x;
      const ly = pos.y + th - 2 * camera.zoom;
      ctx.fillStyle = 'rgba(7, 11, 16, 0.82)';
      ctx.fillRect(lx - bw / 2, ly - bh + 2, bw, bh);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(label, lx, ly);
    }
  }

  // Colony-wide Aegis shield energy dome shimmer (pulses intensely when absorbing orbital fire or missile hits!)
  if (asteroid.shieldCurrent > 0 && asteroid.empStormTimer <= 0) {
    const mid = tileToIsoScreen(
      (asteroid.gridSize - 1) / 2,
      (asteroid.gridSize - 1) / 2,
      asteroid.gridSize,
      width,
      height,
      camera
    );
    const rx = (asteroid.gridSize * tw) / 2.2;
    const ry = (asteroid.gridSize * th) / 1.85;
    const hitFlash = Math.max(activeBattle?.shieldHitFlash ?? 0, asteroid.shieldHitFlash ?? 0);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(mid.x, mid.y + th * 0.35, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(56, 214, 240, ${Math.min(1, 0.32 + 0.15 * Math.sin(nowSec * 3.5) + hitFlash * 0.55)})`;
    ctx.lineWidth = 2.4 + hitFlash * 2.5;
    ctx.stroke();
    ctx.fillStyle = `rgba(56, 214, 240, ${0.045 + hitFlash * 0.16})`;
    ctx.fill();
    ctx.restore();
  }

  // Bio-plague haze indicator if colony is infected
  if ((asteroid.plagueTimer ?? 0) > 0) {
    const mid = tileToIsoScreen(
      (asteroid.gridSize - 1) / 2,
      (asteroid.gridSize - 1) / 2,
      asteroid.gridSize,
      width,
      height,
      camera
    );
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(mid.x, mid.y + th * 0.35, (asteroid.gridSize * tw) / 2.4, (asteroid.gridSize * th) / 2.1, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(163, 230, 53, ${0.06 + 0.04 * Math.sin(nowSec * 4)})`;
    ctx.fill();
    ctx.restore();
  }

  // Stationed ships sitting still in high orbit over the asteroid, clustered by ship class
  if (asteroid.owner) {
    const ownerFaction = state.factions[asteroid.owner];
    const clusters = computeStationedOrbitalLayout(asteroid, width, height, camera, nowSec);

    for (const cluster of clusters) {
      const isSelected = selectedOrbitalShipClass === cluster.shipClass;
      const isHovered = !isSelected && hoverOrbitalShipClass === cluster.shipClass;

      // 1. Soft ground drop-shadows beneath the orbiting squadron
      const sr = (cluster.shipClass === 'cruiser' ? 11.5 : cluster.shipClass === 'frigate' ? 8.5 : 5.5) * camera.zoom;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
      for (const ps of cluster.ships) {
        ctx.beginPath();
        ctx.ellipse(ps.groundX, ps.groundY, sr, sr * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 2. Tactical selection / hover reticle enclosing the cluster
      if (isSelected || isHovered) {
        const pad = Math.max(6, 7 * camera.zoom);
        const rx = cluster.minX - pad;
        const ry = cluster.minY - pad;
        const rw = cluster.maxX - cluster.minX + pad * 2;
        const rh = cluster.maxY - cluster.minY + pad * 2;
        const pulse = isSelected ? 0.72 + 0.28 * Math.sin(nowSec * 6.5) : 0.75;
        const strokeCol = isSelected ? '#f0a830' : '#38d6d6';
        const fillCol = isSelected
          ? `rgba(240, 168, 48, ${0.1 + 0.08 * pulse})`
          : 'rgba(56, 214, 214, 0.09)';

        ctx.save();
        ctx.fillStyle = fillCol;
        ctx.strokeStyle = strokeCol;
        ctx.globalAlpha = pulse;
        ctx.lineWidth = isSelected ? 2 : 1.4;
        ctx.setLineDash(isSelected ? [] : [4, 3]);
        ctx.beginPath();
        ctx.roundRect(rx, ry, rw, rh, 6);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        // Corner ticks for crisp military-HUD feel when selected
        if (isSelected) {
          const tick = Math.min(8, rw * 0.22, rh * 0.35);
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = '#fde047';
          ctx.beginPath();
          // Top-left
          ctx.moveTo(rx, ry + tick);
          ctx.lineTo(rx, ry);
          ctx.lineTo(rx + tick, ry);
          // Top-right
          ctx.moveTo(rx + rw - tick, ry);
          ctx.lineTo(rx + rw, ry);
          ctx.lineTo(rx + rw, ry + tick);
          // Bottom-left
          ctx.moveTo(rx, ry + rh - tick);
          ctx.lineTo(rx, ry + rh);
          ctx.lineTo(rx + tick, ry + rh);
          // Bottom-right
          ctx.moveTo(rx + rw - tick, ry + rh);
          ctx.lineTo(rx + rw, ry + rh);
          ctx.lineTo(rx + rw, ry + rh - tick);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 3. Draw every visible ship in the cluster wing
      for (const ps of cluster.ships) {
        drawBattleShipSprite(
          ctx,
          ps.sx,
          ps.sy,
          ps.screenAngle,
          ps.shipClass,
          ownerFaction.color,
          ownerFaction.accent,
          1,
          camera.zoom,
          nowSec,
          false,
          false
        );
      }

      // 4. Compact ×N squadron count badge tucked beneath the cluster
      const fontSize = Math.max(9, Math.round(10 * Math.min(1.15, Math.max(0.85, camera.zoom))));
      const label =
        isSelected || isHovered
          ? `${SHIPS[cluster.shipClass].short} ×${cluster.count}`
          : `×${cluster.count}`;
      ctx.save();
      ctx.font = `700 ${fontSize}px "Share Tech Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const padX = 5;
      const bw = ctx.measureText(label).width + padX * 2;
      const bh = fontSize + 5;
      const bx = cluster.badgeX - bw / 2;
      const by = cluster.badgeY - bh / 2;
      ctx.fillStyle = isSelected ? 'rgba(48, 34, 15, 0.94)' : 'rgba(7, 11, 16, 0.84)';
      ctx.strokeStyle = isSelected ? '#f0a830' : isHovered ? '#38d6d6' : ownerFaction.color;
      ctx.globalAlpha = isSelected || isHovered ? 1 : 0.86;
      ctx.lineWidth = isSelected ? 1.5 : 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isSelected ? '#fff3d6' : '#e2e8f0';
      ctx.fillText(label, cluster.badgeX, cluster.badgeY + 0.5);
      ctx.restore();
    }
  }

  // Departing ships breaking orbit and accelerating off-screen when dispatched!
  const departingHere = (state.departingShips ?? []).filter((d) => d.asteroidId === asteroid.id);
  for (const dep of departingHere) {
    const pos = tileToIsoScreen(dep.x, dep.y, asteroid.gridSize, width, height, camera);
    const sx = pos.x;
    const sy = pos.y + th * 0.4 - dep.z * camera.zoom;
    const isoVx = (dep.vx - dep.vy) * (tw / 2);
    const isoVy = (dep.vx + dep.vy) * (th / 2) - dep.vz * 0.25 * camera.zoom;
    const f = state.factions[dep.owner];
    ctx.save();
    ctx.globalAlpha = Math.max(0.15, 1 - dep.age / Math.max(0.2, dep.duration));
    drawBattleShipSprite(
      ctx,
      sx,
      sy,
      Math.atan2(isoVy, isoVx),
      dep.shipClass,
      f.color,
      f.accent,
      1,
      camera.zoom,
      nowSec,
      false,
      true
    );
    ctx.restore();
  }

  // Real-time orbital battle: laser/plasma beams & dogfighting ships above the colony surface!
  if (activeBattle) {
    // 1. Ground drop-shadows directly beneath orbiting ships
    for (const ship of activeBattle.ships) {
      if (ship.hp <= 0) continue;
      const ground = tileToIsoScreen(ship.x, ship.y, asteroid.gridSize, width, height, camera);
      const sr = (ship.shipClass === 'frigate' ? 11 : 7) * camera.zoom;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.beginPath();
      ctx.ellipse(ground.x, ground.y + th * 0.45, sr, sr * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Active laser / plasma beams (air-to-air, air-to-ground, and ground Point-Defense upward!)
    for (const beam of activeBattle.beams) {
      const p = Math.min(1, beam.age / Math.max(0.05, beam.duration));
      const alpha = 1 - p;
      const fromPos = tileToIsoScreen(beam.fromX, beam.fromY, asteroid.gridSize, width, height, camera);
      const toPos = tileToIsoScreen(beam.toX, beam.toY, asteroid.gridSize, width, height, camera);
      const fx = fromPos.x;
      const fy = fromPos.y + th * 0.4 - beam.fromZ * camera.zoom;
      const tx = toPos.x;
      const ty = toPos.y + th * 0.4 - beam.toZ * camera.zoom;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = beam.color;
      ctx.globalAlpha = alpha * 0.55;
      ctx.lineWidth = 5 * camera.zoom;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = alpha * 0.95;
      ctx.lineWidth = 1.8 * camera.zoom;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Orbiting & descending combat starships sorted back-to-front by isometric depth
    const sortedShips = activeBattle.ships
      .filter((s) => s.hp > 0)
      .sort((a, b) => a.x + a.y - (b.x + b.y));

    for (const ship of sortedShips) {
      const pos = tileToIsoScreen(ship.x, ship.y, asteroid.gridSize, width, height, camera);
      const hoverBob = Math.sin(nowSec * 3.4 + ship.orbitSeed * 5) * 3.5 * camera.zoom;
      const alt = ship.z ?? 54;
      const sx = pos.x;
      const sy = pos.y + th * 0.4 - alt * camera.zoom + hoverBob;
      const isoVx = (ship.vx - ship.vy) * (tw / 2);
      const isoVy = (ship.vx + ship.vy) * (th / 2);
      const screenAngle = Math.atan2(isoVy, isoVx);
      const f = state.factions[ship.owner];
      drawBattleShipSprite(
        ctx,
        sx,
        sy,
        screenAngle,
        ship.shipClass,
        f.color,
        f.accent,
        ship.hp / Math.max(1, ship.maxHp),
        camera.zoom,
        nowSec,
        true,
        false
      );
    }
  }

  // Surface Point-Defense Laser beams firing upward at descending missiles!
  const surfaceBeamsHere = (state.surfaceBeams ?? []).filter((b) => b.asteroidId === asteroid.id);
  for (const beam of surfaceBeamsHere) {
    const p = Math.min(1, beam.age / Math.max(0.05, beam.duration));
    const alpha = 1 - p;
    const fromPos = tileToIsoScreen(beam.fromX, beam.fromY, asteroid.gridSize, width, height, camera);
    const toPos = tileToIsoScreen(beam.toX, beam.toY, asteroid.gridSize, width, height, camera);
    const fx = fromPos.x;
    const fy = fromPos.y + th * 0.4 - beam.fromZ * camera.zoom;
    const tx = toPos.x;
    const ty = toPos.y + th * 0.4 - beam.toZ * camera.zoom;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = beam.color;
    ctx.globalAlpha = alpha * 0.65;
    ctx.lineWidth = 5.5 * camera.zoom;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2 * camera.zoom;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.restore();
  }

  // Descending incoming missiles plunging toward the colony surface (original Fragile Allegiance style!)
  const surfaceMissilesHere = (state.surfaceMissiles ?? []).filter((m) => m.asteroidId === asteroid.id);
  for (const sm of surfaceMissilesHere) {
    const def = WARHEADS[sm.warhead];
    const mPos = tileToIsoScreen(sm.x, sm.y, asteroid.gridSize, width, height, camera);
    const tPos = tileToIsoScreen(sm.targetX, sm.targetY, asteroid.gridSize, width, height, camera);
    const mx = mPos.x;
    const my = mPos.y + th * 0.4 - sm.z * camera.zoom;
    const tx = tPos.x;
    const ty = tPos.y + th * 0.45;

    // 1. Pulsing ground impact target reticle
    const pulse = 0.5 + 0.5 * Math.sin(nowSec * 14);
    ctx.save();
    ctx.strokeStyle = def.color;
    ctx.globalAlpha = 0.45 + pulse * 0.45;
    ctx.lineWidth = 1.8 * camera.zoom;
    ctx.beginPath();
    ctx.ellipse(tx, ty, (11 + pulse * 4) * camera.zoom, (6 + pulse * 2) * camera.zoom, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Dashed descent vector to target tile
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(tx, ty);
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1.2 * camera.zoom;
    ctx.setLineDash([4 * camera.zoom, 4 * camera.zoom]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 2. Plunging warhead body & bright exhaust trail
    const fallAngle = Math.atan2(ty - my, tx - mx);
    ctx.save();
    // Smoke/fire exhaust trail behind the plunging missile
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 3.2 * camera.zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(mx - Math.cos(fallAngle) * 26 * camera.zoom, my - Math.sin(fallAngle) * 26 * camera.zoom);
    ctx.stroke();

    ctx.strokeStyle = '#fff5d6';
    ctx.lineWidth = 1.4 * camera.zoom;
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(mx - Math.cos(fallAngle) * 14 * camera.zoom, my - Math.sin(fallAngle) * 14 * camera.zoom);
    ctx.stroke();

    // Warhead nose cone
    ctx.translate(mx, my);
    ctx.rotate(fallAngle);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 1.2 * camera.zoom;
    ctx.beginPath();
    ctx.moveTo(8 * camera.zoom, 0);
    ctx.lineTo(-5 * camera.zoom, -3.5 * camera.zoom);
    ctx.lineTo(-3 * camera.zoom, 0);
    ctx.lineTo(-5 * camera.zoom, 3.5 * camera.zoom);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Warhead badge & armor pips (for multi-HP warheads like EMP/Cluster/Nuke)
    ctx.save();
    ctx.font = `700 ${Math.max(8, Math.round(9 * camera.zoom))}px "Share Tech Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillStyle = def.color;
    const hpTag = sm.maxHp > 1 ? `${def.short} ${sm.hp}/${sm.maxHp}` : def.short;
    ctx.fillText(hpTag, mx, my - 10 * camera.zoom);
    ctx.restore();
  }

  // Colony surface & mid-air combat visual effects
  for (const fx of state.effects) {
    if (fx.scope !== 'colony' || fx.asteroidId !== asteroid.id) continue;
    const pos = tileToIsoScreen(fx.x, fx.y, asteroid.gridSize, width, height, camera);
    const p = Math.min(1, fx.age / fx.duration);
    const alpha = 1 - p;
    const zLift = (fx.z ?? 0) * camera.zoom;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y + th * 0.3 - zLift, (14 + p * 28) * camera.zoom, 0, Math.PI * 2);
    ctx.fillStyle = fx.color;
    ctx.fill();
    ctx.restore();
  }
}
