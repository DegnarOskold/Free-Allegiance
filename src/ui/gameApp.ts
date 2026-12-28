import { soundEngine } from '../audio/soundEngine';
import {
  BUILDING_ORDER,
  BUILDINGS,
  ORE_LIST,
  SHIPS,
  WARHEAD_LIST,
  WARHEADS,
  emptyMissileBag,
  emptyOreBag,
  emptyShipBag,
  totalMissilesInBag,
  totalOreInBag,
  totalShipsInBag,
} from '../data/catalog';
import {
  assignAgent,
  buyAlienBlueprint,
  buyBlueprint,
  clearAsteroidThruster,
  demolishBuilding,
  dismissAdvisor,
  dismissAgent,
  dispatchCargoShuttle,
  dispatchFleet,
  executeEspionage,
  getFactionColonies,
  getPlayerNetIncomePerDay,
  hireAdvisor,
  hireAgent,
  launchMissile,
  launchMissileWave,
  placeBuilding,
  queueMissile,
  queueShip,
  ransomAgent,
  redirectFleet,
  repairBuilding,
  respondDiplomaticMessage,
  retreatFromBattle,
  sellAllOres,
  sellOre,
  sendDiplomaticProposal,
  setAsteroidThrusterTarget,
  setColonyLogisticsRole,
  setColonyTaxRate,
  summonEmergencyConvoy,
  toggleBuildingEnabled,
  tradeWithAlien,
  type CommandResult,
} from '../engine/commands';
import { createNewGame } from '../engine/generator';
import {
  AUTOSAVE_SLOT,
  deleteSaveSlot,
  importSaveFromJson,
  loadGameFromSlot,
  markDemoCompleted,
  saveGameToSlot,
  triggerSaveDownload,
} from '../engine/saveSystem';
import {
  createDemoScenario,
  evaluateDemoSession,
  getDemoDef,
  type DemoEvalResult,
} from '../engine/demos';
import { tickGame } from '../engine/simulation';
import {
  ORBITAL_SHIP_ORDER,
  pickOrbitalShipAtScreen,
  renderColonySurface,
  screenToIsoTile,
  type ColonyCamera,
} from '../render/colonyRenderer';
import {
  pickAsteroidAtScreen,
  pickFleetAtScreen,
  renderSectorMap,
  screenToWorld,
  type Camera2D,
  type TargetModeOverlay,
} from '../render/sectorRenderer';
import {
  escapeHtml,
  renderAlienTradeModal,
  renderAsteroidInspector,
  renderAsteroidMineralsPanel,
  renderCargoComposerModal,
  renderColonySidebar,
  renderDemoBriefingModal,
  renderDemoHudBar,
  renderDemoOutcomeModal,
  renderDiplomacyOverlay,
  renderDiplomaticProposalModal,
  renderFleetComposerModal,
  renderFleetInspector,
  renderFleetsOverlay,
  renderHelpOverlay,
  renderLogAndSettingsOverlay,
  renderMissileSalvoModal,
  renderOutcomeOverlay,
  renderSaveLoadOverlay,
  renderSelectedBuildingCard,
  renderSelectedOrbitalShipCard,
  renderShipClassIconSvg,
  renderTetraCorpOverlay,
  renderTitleScreen,
  renderTrainingHubOverlay,
  type CargoComposerDraft,
  type FleetComposerDraft,
  type MissileSalvoDraft,
} from './overlays';
import type {
  ActiveDemoSession,
  AdvisorId,
  Asteroid,
  BlueprintId,
  BuildingType,
  DemoId,
  Difficulty,
  DiplomaticActionType,
  EspionageOpType,
  FactionId,
  GameSpeed,
  GameState,
  LogisticsRole,
  MissileChassis,
  OreBag,
  OreType,
  SectorSize,
  ShipClass,
  WarheadType,
} from '../types/game';

type ActiveTab = 'sector' | 'colony' | 'tetracorp' | 'diplomacy' | 'fleets' | 'log';

interface PendingTargetMode extends TargetModeOverlay {
  warhead?: WarheadType;
  warheads?: Record<WarheadType, number>;
  chassis?: MissileChassis;
  mission?: 'scout' | 'colonize' | 'attack' | 'reinforce';
  ships?: Record<ShipClass, number>;
  cargo?: OreBag;
}

interface ToastMessage {
  id: number;
  title: string;
  detail: string;
  severity: 'info' | 'success' | 'warning' | 'danger';
  expiresAt: number;
}

export class GameApp {
  private root: HTMLElement;
  private state: GameState | null = null;
  private savedCampaignState: GameState | null = null;

  // Title menu selections
  private newDifficulty: Difficulty = 'commander';
  private newSectorSize: SectorSize = 'standard';

  // Active view state
  private activeTab: ActiveTab = 'sector';
  private showSavesModal = false;
  private showHelpModal = false;
  private showTrainingHub = false;
  private activeDemo: ActiveDemoSession | null = null;
  private lastDemoEval: DemoEvalResult | null = null;
  private pendingDiploModal: { factionId: FactionId; action: DiplomaticActionType } | null = null;
  private fleetComposer: FleetComposerDraft | null = null;
  private missileComposer: MissileSalvoDraft | null = null;
  private cargoComposer: CargoComposerDraft | null = null;
  private alienTradeFactionId: FactionId | null = null;
  private selectedAsteroidId: string | null = null;
  private selectedFleetId: string | null = null;
  private colonyAsteroidId: string | null = null;
  private selectedTile: { x: number; y: number } | null = null;
  private hoverTile: { x: number; y: number } | null = null;
  private selectedOrbitalShipClass: ShipClass | null = null;
  private hoverOrbitalShipClass: ShipClass | null = null;
  private buildMode: BuildingType | null = null;
  private targetMode: PendingTargetMode | null = null;
  private spyTargetAsteroidId: string | null = null;
  private mobileDrawerExpanded = true;
  private showMobileMinerals = true;
  private showMobileColonyOres = false;

  // Cameras
  private sectorCam: Camera2D = { x: 780, y: 540, zoom: 0.72 };
  private colonyCam: ColonyCamera = { offsetX: 0, offsetY: 0, zoom: 1.0 };

  // Canvas & pointer gesture tracking
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private fileInput: HTMLInputElement;
  private activePointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number; moved: boolean } | null = null;
  private lastPinchDist: number | null = null;
  private keysDown = new Set<string>();

  // Toasts & loop timing
  private toasts: ToastMessage[] = [];
  private nextToastId = 1;
  private lastFrameMs = 0;
  private lastRenderNowSec = 0;
  private lastHudRefreshMs = 0;
  private rafId = 0;
  private lastOverlaySignature = '';
  private lastMobileDrawerSig = '';
  private lastSidePanelSig = '';
  private lastDemoHudSig = '';
  private lastTopBarSig = '';
  private lastStageControlsSig = '';

  constructor(root: HTMLElement) {
    this.root = root;
    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.json,application/json';
    this.fileInput.style.display = 'none';
    this.fileInput.addEventListener('change', () => this.handleImportFileSelected());
    document.body.appendChild(this.fileInput);

    this.mountShell();
    this.bindGlobalEvents();
    this.renderAllUi(true);

    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private mountShell(): void {
    this.root.innerHTML = `
      <div class="hud-shell">
        <header id="top-bar" class="top-bar"></header>
        <div id="demo-hud-root"></div>
        <div class="workspace">
          <main class="stage-wrap" id="stage-wrap">
            <canvas id="game-canvas" class="game-canvas"></canvas>
            <div id="stage-top-left" class="stage-top-left"></div>
            <div id="target-banner-root"></div>
            <div class="stage-zoom">
              <button class="btn zoom-btn" data-action="zoom-in" aria-label="Zoom In">+</button>
              <button class="btn zoom-btn" data-action="zoom-out" aria-label="Zoom Out">−</button>
              <button class="btn zoom-btn" data-action="zoom-reset" aria-label="Reset View" style="font-size:11px;">FIT</button>
            </div>
            <div id="toast-stack" class="toast-stack"></div>
          </main>
          <aside id="side-panel" class="side-panel steel-panel"></aside>
          <div id="overlay-root"></div>
        </div>
        <section id="mobile-drawer" class="mobile-drawer"></section>
        <nav id="mobile-bottom-nav" class="mobile-bottom-nav"></nav>
        <div id="modal-root"></div>
      </div>
    `;

    this.canvas = this.root.querySelector('#game-canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d');
    this.bindCanvasEvents();
    this.resizeCanvas();
  }

  private resizeCanvas(): void {
    if (!this.canvas) return;
    const wrap = this.root.querySelector('#stage-wrap') as HTMLElement | null;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
    }
  }

  private bindGlobalEvents(): void {
    let lastWasMobile = window.innerWidth < 860;
    window.addEventListener('resize', () => {
      this.resizeCanvas();
      const isMobile = window.innerWidth < 860;
      if (isMobile !== lastWasMobile && this.state) {
        lastWasMobile = isMobile;
        if (this.activeTab === 'colony') {
          this.resetColonyCamera();
        } else {
          const sel = this.state.asteroids.find((a) => a.id === this.selectedAsteroidId);
          if (sel) {
            this.sectorCam.x = sel.x;
            this.sectorCam.y = sel.y;
          } else {
            this.resetSectorCamera();
          }
        }
      }
    });

    // Unlock WebAudio on first user gesture (essential for iOS Safari)
    const unlockOnce = () => {
      soundEngine.unlock();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce);

    // Delegated UI click handler
    this.root.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      if (!action) return;
      this.handleAction(action, target);
    });

    // Dropdown changes (espionage target, agent assignment, & fleet/missile/cargo composer selects)
    this.root.addEventListener('change', (ev) => {
      const el = ev.target as HTMLElement | null;
      if (!el) return;
      if (el.id === 'spy-target-select') {
        this.spyTargetAsteroidId = (el as HTMLSelectElement).value;
        this.renderOverlay(true);
      } else if (el.classList.contains('agent-assign-select') && this.state) {
        const agentId = el.dataset.agent;
        const targetId = (el as HTMLSelectElement).value;
        if (agentId && targetId) {
          this.notifyCommand(assignAgent(this.state, agentId, targetId));
          this.renderAllUi(true);
        }
      } else if (el.id === 'fleet-draft-origin' && this.fleetComposer && this.state) {
        const nextOriginId = (el as HTMLSelectElement).value;
        this.fleetComposer.fromAsteroidId = nextOriginId;
        this.fleetComposer.ships = this.buildDefaultShipSelection(nextOriginId, this.fleetComposer.mission);
        this.renderModals();
      } else if (el.id === 'fleet-draft-target' && this.fleetComposer) {
        const val = (el as HTMLSelectElement).value;
        this.fleetComposer.targetAsteroidId = val || null;
        this.renderModals();
      } else if (el.id === 'missile-draft-origin' && this.missileComposer && this.state) {
        const nextOriginId = (el as HTMLSelectElement).value;
        this.missileComposer.fromAsteroidId = nextOriginId;
        this.missileComposer.warheads = this.buildDefaultMissileSelection(nextOriginId);
        this.renderModals();
      } else if (el.id === 'missile-draft-target' && this.missileComposer) {
        const val = (el as HTMLSelectElement).value;
        this.missileComposer.targetAsteroidId = val || null;
        this.renderModals();
      } else if (el.id === 'cargo-draft-target' && this.cargoComposer) {
        const val = (el as HTMLSelectElement).value;
        this.cargoComposer.targetAsteroidId = val || null;
        this.renderModals();
      }
    });

    // Desktop keyboard shortcuts
    window.addEventListener('keydown', (ev) => {
      this.keysDown.add(ev.key.toLowerCase());
      if (
        !this.state ||
        this.showSavesModal ||
        this.showHelpModal ||
        this.showTrainingHub ||
        this.pendingDiploModal ||
        this.fleetComposer ||
        this.missileComposer ||
        this.cargoComposer ||
        this.alienTradeFactionId ||
        this.activeDemo?.briefingOpen
      ) {
        if (ev.key === 'Escape') {
          this.showSavesModal = false;
          this.showHelpModal = false;
          this.showTrainingHub = false;
          this.pendingDiploModal = null;
          this.fleetComposer = null;
          this.missileComposer = null;
          this.cargoComposer = null;
          this.alienTradeFactionId = null;
          this.renderModals();
        }
        return;
      }

      if (ev.key === ' ') {
        ev.preventDefault();
        this.setSpeed(this.state.speed === 0 ? 1 : 0);
      } else if (ev.key === '1') {
        this.setSpeed(1);
      } else if (ev.key === '2') {
        this.setSpeed(2);
      } else if (ev.key === '3') {
        this.setSpeed(4);
      } else if (ev.key === '4') {
        this.setSpeed(8);
      } else if (ev.key === '5') {
        this.setSpeed(16);
      } else if (ev.key.toLowerCase() === 'm') {
        this.openTab('sector');
      } else if (ev.key.toLowerCase() === 'c') {
        this.openColonyView();
      } else if (ev.key === 'Escape') {
        if (this.targetMode) {
          this.targetMode = null;
          this.renderAllUi(true);
        } else if (this.buildMode) {
          this.buildMode = null;
          this.renderAllUi(true);
        } else if (this.activeTab !== 'sector' && this.activeTab !== 'colony') {
          this.activeTab = 'sector';
          this.renderAllUi(true);
        }
      } else if (ev.key === 'F5') {
        ev.preventDefault();
        if (this.state.isDemoMode) {
          this.pushToast('Training Mode', 'Campaign saves are disabled during training drills.', 'info');
          return;
        }
        const res = saveGameToSlot(this.state, AUTOSAVE_SLOT, 'Autosave');
        this.pushToast('Quick-Save', res.message, res.ok ? 'success' : 'warning');
      } else if (ev.key === 'F9') {
        ev.preventDefault();
        if (this.state.isDemoMode) {
          this.pushToast('Training Mode', 'Exit the drill to load a saved campaign.', 'info');
          return;
        }
        this.loadSlot(AUTOSAVE_SLOT);
      }
    });

    window.addEventListener('keyup', (ev) => {
      this.keysDown.delete(ev.key.toLowerCase());
    });
  }

  private bindCanvasEvents(): void {
    const canvas = this.canvas;
    if (!canvas) return;

    canvas.addEventListener('pointerdown', (ev) => {
      if (!this.state) return;
      canvas.setPointerCapture(ev.pointerId);
      const rect = canvas.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      this.activePointers.set(ev.pointerId, { x: px, y: py });

      if (this.activePointers.size === 1) {
        this.dragStart = { x: px, y: py, moved: false };
        this.lastPinchDist = null;
      } else if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.dragStart) this.dragStart.moved = true;
      }
    });

    canvas.addEventListener('pointermove', (ev) => {
      if (!this.state) return;
      const rect = canvas.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;

      // Hover orbital ship or tile preview on desktop mouse in Colony view
      if (this.activePointers.size === 0 && this.activeTab === 'colony' && ev.pointerType !== 'touch') {
        const ast = this.getActiveColony();
        if (ast) {
          const hitOrbital = !this.buildMode
            ? pickOrbitalShipAtScreen(ast, px, py, rect.width, rect.height, this.colonyCam, this.lastRenderNowSec, 6)
            : null;
          this.hoverOrbitalShipClass = hitOrbital;
          if (hitOrbital) {
            this.hoverTile = null;
            canvas.style.cursor = 'pointer';
          } else {
            this.hoverTile = screenToIsoTile(px, py, ast.gridSize, rect.width, rect.height, this.colonyCam);
            canvas.style.cursor = '';
          }
        }
        return;
      }

      const prev = this.activePointers.get(ev.pointerId);
      if (!prev) return;
      const dx = px - prev.x;
      const dy = py - prev.y;
      this.activePointers.set(ev.pointerId, { x: px, y: py });

      if (this.activePointers.size === 2) {
        // Two-finger pinch-to-zoom & pan (iPhone 17!)
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.lastPinchDist && this.lastPinchDist > 8) {
          const factor = dist / this.lastPinchDist;
          this.applyZoom(factor);
        }
        this.lastPinchDist = dist;
        return;
      }

      if (this.activePointers.size === 1 && this.dragStart) {
        if (Math.hypot(px - this.dragStart.x, py - this.dragStart.y) > 9) {
          this.dragStart.moved = true;
        }
        if (this.dragStart.moved) {
          if (this.activeTab === 'sector') {
            this.sectorCam.x -= dx / this.sectorCam.zoom;
            this.sectorCam.y -= dy / this.sectorCam.zoom;
            this.clampSectorCam();
          } else if (this.activeTab === 'colony') {
            this.colonyCam.offsetX += dx;
            this.colonyCam.offsetY += dy;
          }
        }
      }
    });

    const handleEnd = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      const wasSingleTap =
        this.activePointers.size === 1 && this.dragStart !== null && !this.dragStart.moved;
      this.activePointers.delete(ev.pointerId);
      if (this.activePointers.size < 2) {
        this.lastPinchDist = null;
      }
      if (this.activePointers.size === 0) {
        this.dragStart = null;
      }

      if (wasSingleTap && this.state) {
        this.handleCanvasTap(px, py, rect.width, rect.height);
      }
    };

    canvas.addEventListener('pointerup', handleEnd);
    canvas.addEventListener('pointercancel', handleEnd);
    canvas.addEventListener('pointerleave', () => {
      this.hoverTile = null;
      this.hoverOrbitalShipClass = null;
      canvas.style.cursor = '';
    });

    canvas.addEventListener(
      'wheel',
      (ev) => {
        if (!this.state) return;
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.12 : 0.89;
        this.applyZoom(factor);
      },
      { passive: false }
    );
  }

  private handleCanvasTap(sx: number, sy: number, width: number, height: number): void {
    if (!this.state) return;

    if (this.activeTab === 'sector') {
      // Handle thruster coordinate targeting
      if (this.targetMode?.kind === 'thruster' && this.targetMode.fromAsteroidId) {
        const world = screenToWorld(sx, sy, width, height, this.sectorCam);
        const res = setAsteroidThrusterTarget(this.state, this.targetMode.fromAsteroidId, world.x, world.y);
        this.notifyCommand(res);
        this.targetMode = null;
        this.renderAllUi(true);
        return;
      }

      const hit = pickAsteroidAtScreen(this.state, sx, sy, width, height, this.sectorCam, 18);

      // Handle missile, fleet, cargo, or redirect target selection
      if (this.targetMode && hit) {
        if (this.targetMode.kind === 'redirect' && this.targetMode.fleetId) {
          const res = redirectFleet(this.state, this.targetMode.fleetId, hit.id, 'player');
          this.notifyCommand(res);
          this.targetMode = null;
          this.renderAllUi(true);
          return;
        }
        if (this.targetMode.kind === 'cargo' && this.targetMode.fromAsteroidId && this.targetMode.cargo) {
          const res = dispatchCargoShuttle(
            this.state,
            this.targetMode.fromAsteroidId,
            hit.id,
            this.targetMode.cargo,
            'player'
          );
          this.notifyCommand(res);
          this.targetMode = null;
          this.renderAllUi(true);
          return;
        }
        if (this.targetMode.kind === 'missile' && this.targetMode.fromAsteroidId) {
          const ch = this.targetMode.chassis ?? 'standard';
          const res = this.targetMode.warheads
            ? launchMissileWave(this.state, this.targetMode.fromAsteroidId, hit.id, this.targetMode.warheads, 'player', ch)
            : launchMissile(this.state, this.targetMode.fromAsteroidId, hit.id, this.targetMode.warhead ?? 'standard', 'player', ch);
          this.notifyCommand(res);
          this.targetMode = null;
          this.renderAllUi(true);
          return;
        }
        if (this.targetMode.kind === 'fleet' && this.targetMode.fromAsteroidId) {
          const from = this.state.asteroids.find((a) => a.id === this.targetMode!.fromAsteroidId);
          if (from) {
            const mission = this.targetMode.mission ?? 'attack';
            const ships: Partial<Record<ShipClass, number>> =
              this.targetMode.ships ?? this.buildDefaultShipSelection(from.id, mission);
            const res = dispatchFleet(this.state, from.id, hit.id, mission, ships, 'player');
            this.notifyCommand(res);
          }
          this.targetMode = null;
          this.renderAllUi(true);
          return;
        }
      }

      // Check player fleets in transit first so players can tap & redirect flying fleets cleanly!
      const hitFleet = pickFleetAtScreen(this.state, sx, sy, width, height, this.sectorCam, 24);
      if (hitFleet) {
        this.selectedFleetId = hitFleet.id;
        this.selectedAsteroidId = null;
        this.mobileDrawerExpanded = true;
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }

      if (hit) {
        this.selectedFleetId = null;
        this.selectedAsteroidId = hit.id;
        this.mobileDrawerExpanded = true;
        soundEngine.play('click');
      } else {
        this.selectedFleetId = null;
        this.selectedAsteroidId = null;
      }
      this.renderAllUi(true);
      return;
    }

    if (this.activeTab === 'colony') {
      const ast = this.getActiveColony();
      if (!ast) return;

      const hitOrbitalShip = pickOrbitalShipAtScreen(
        ast,
        sx,
        sy,
        width,
        height,
        this.colonyCam,
        this.lastRenderNowSec,
        12
      );

      if (this.buildMode && ast.owner === 'player') {
        const tile = screenToIsoTile(sx, sy, ast.gridSize, width, height, this.colonyCam);
        if (tile) {
          const res = placeBuilding(this.state, ast.id, this.buildMode, tile.x, tile.y, 'player');
          this.notifyCommand(res);
          if (res.ok) {
            this.selectedTile = tile;
            this.selectedOrbitalShipClass = null;
            // Keep build mode active for rapid placement unless unique structure
            if (BUILDINGS[this.buildMode].uniquePerAsteroid) {
              this.buildMode = null;
            }
          }
          this.renderAllUi(true);
          return;
        }
        if (hitOrbitalShip) {
          this.buildMode = null;
          this.selectedTile = null;
          this.selectedOrbitalShipClass = hitOrbitalShip;
          this.mobileDrawerExpanded = true;
          soundEngine.play('click');
          this.renderAllUi(true);
          return;
        }
        this.selectedTile = null;
        this.selectedOrbitalShipClass = null;
        this.renderAllUi(true);
        return;
      }

      if (hitOrbitalShip) {
        this.selectedOrbitalShipClass = hitOrbitalShip;
        this.selectedTile = null;
        this.mobileDrawerExpanded = true;
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }

      const tile = screenToIsoTile(sx, sy, ast.gridSize, width, height, this.colonyCam);
      if (!tile) {
        this.selectedTile = null;
        this.selectedOrbitalShipClass = null;
        this.renderAllUi(true);
        return;
      }

      this.selectedTile = tile;
      this.selectedOrbitalShipClass = null;
      this.mobileDrawerExpanded = true;
      soundEngine.play('click');
      this.renderAllUi(true);
    }
  }

  private handleAction(action: string, el: HTMLElement): void {
    switch (action) {
      case 'set-new-difficulty':
        this.newDifficulty = el.dataset.val as Difficulty;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'set-new-size':
        this.newSectorSize = el.dataset.val as SectorSize;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'start-new-game':
        this.startNewCampaign();
        return;
      case 'continue-recent':
        if (el.dataset.slot) this.loadSlot(el.dataset.slot);
        return;
      case 'open-title-saves':
      case 'open-saves':
        this.showSavesModal = true;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'close-saves':
        this.showSavesModal = false;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'open-help':
        this.showHelpModal = true;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'close-help':
        this.showHelpModal = false;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'open-training-hub':
        if (this.state && !this.state.isDemoMode) {
          this.savedCampaignState = this.state;
          this.state.speed = 0;
          saveGameToSlot(this.state, AUTOSAVE_SLOT, 'Autosave');
        }
        this.showTrainingHub = true;
        this.showHelpModal = false;
        this.showSavesModal = false;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'close-training-hub':
        this.showTrainingHub = false;
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      case 'return-to-campaign':
        if (this.savedCampaignState) {
          this.state = this.savedCampaignState;
          this.savedCampaignState = null;
          this.activeDemo = null;
          this.lastDemoEval = null;
          this.showTrainingHub = false;
          this.buildMode = null;
          this.targetMode = null;
          this.selectedFleetId = null;
          this.fleetComposer = null;
          this.missileComposer = null;
          this.cargoComposer = null;
          this.alienTradeFactionId = null;
          const home = getFactionColonies(this.state, 'player')[0] ?? this.state.asteroids[0];
          this.selectedAsteroidId = home?.id ?? null;
          this.colonyAsteroidId = home?.id ?? null;
          this.activeTab = 'sector';
          this.resetSectorCamera();
          soundEngine.play('click');
          this.renderAllUi(true);
        } else {
          this.showTrainingHub = false;
          this.renderAllUi(true);
        }
        return;
      case 'start-demo':
        if (el.dataset.demo) {
          this.startDemo(el.dataset.demo as DemoId);
        }
        return;
      case 'begin-demo-drill':
        if (this.activeDemo && this.state) {
          this.activeDemo.briefingOpen = false;
          this.state.speed = 1;
          soundEngine.play('click');
          this.renderAllUi(true);
        }
        return;
      case 'demo-open-briefing':
        if (this.activeDemo && this.state) {
          this.state.speed = 0;
          this.activeDemo.briefingOpen = true;
          soundEngine.play('click');
          this.renderAllUi(true);
        }
        return;
      case 'demo-toggle-collapse':
        if (this.activeDemo) {
          this.activeDemo.collapsed = !this.activeDemo.collapsed;
          soundEngine.play('click');
          this.renderDemoHud(true);
        }
        return;
      case 'demo-locate':
        this.locateActiveDemoTarget();
        return;
      case 'demo-reset':
        if (this.activeDemo) {
          this.startDemo(this.activeDemo.demoId);
        }
        return;
      case 'exit-demo-to-hub':
        this.activeDemo = null;
        this.lastDemoEval = null;
        this.targetMode = null;
        this.buildMode = null;
        this.pendingDiploModal = null;
        this.selectedFleetId = null;
        this.fleetComposer = null;
        this.missileComposer = null;
        this.cargoComposer = null;
        this.alienTradeFactionId = null;
        this.state = this.savedCampaignState;
        this.showTrainingHub = true;
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      case 'open-import-file':
        this.fileInput.value = '';
        this.fileInput.click();
        return;
      case 'return-to-title':
        if (this.state && !this.state.isDemoMode) {
          saveGameToSlot(this.state, AUTOSAVE_SLOT, 'Autosave');
        }
        this.state = null;
        this.savedCampaignState = null;
        this.activeDemo = null;
        this.lastDemoEval = null;
        this.showTrainingHub = false;
        this.showSavesModal = false;
        this.pendingDiploModal = null;
        this.selectedFleetId = null;
        this.fleetComposer = null;
        this.missileComposer = null;
        this.cargoComposer = null;
        this.alienTradeFactionId = null;
        this.targetMode = null;
        this.buildMode = null;
        this.renderAllUi(true);
        return;
      case 'toggle-mute':
        soundEngine.toggleMute();
        this.renderTopBar();
        return;
      case 'toggle-ambient':
        soundEngine.toggleAmbient();
        this.renderOverlay(true);
        return;
      case 'zoom-in':
        this.applyZoom(1.22);
        return;
      case 'zoom-out':
        this.applyZoom(0.82);
        return;
      case 'zoom-reset':
        this.resetCamera();
        return;
    }

    if (!this.state) {
      if (action === 'load-slot' && el.dataset.slot) this.loadSlot(el.dataset.slot);
      if (action === 'delete-slot' && el.dataset.slot) {
        deleteSaveSlot(el.dataset.slot);
        this.renderModals();
      }
      return;
    }

    switch (action) {
      case 'set-speed':
        this.setSpeed(Number(el.dataset.speed) as GameSpeed);
        return;
      case 'open-tab': {
        const tab = el.dataset.tab as ActiveTab;
        if (tab === 'colony') {
          this.openColonyView();
        } else {
          this.openTab(tab);
        }
        return;
      }
      case 'close-overlay':
        this.activeTab = this.colonyAsteroidId && this.activeTab === 'colony' ? 'colony' : 'sector';
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      case 'enter-colony':
      case 'watch-battle': {
        const id = el.dataset.id;
        if (id) {
          this.colonyAsteroidId = id;
          this.selectedAsteroidId = id;
          this.selectedFleetId = null;
          this.selectedTile = null;
          this.selectedOrbitalShipClass = null;
          this.hoverOrbitalShipClass = null;
          this.buildMode = null;
          this.activeTab = 'colony';
          this.resetColonyCamera();
          soundEngine.play('click');
          this.renderAllUi(true);
        }
        return;
      }
      case 'retreat-battle': {
        const id = el.dataset.id;
        if (id) {
          this.notifyCommand(retreatFromBattle(this.state, id));
          this.renderAllUi(true);
        }
        return;
      }
      case 'cycle-colony': {
        const colonies = getFactionColonies(this.state, 'player');
        if (colonies.length === 0) return;
        const idx = colonies.findIndex((c) => c.id === this.colonyAsteroidId);
        const next = colonies[(idx + 1) % colonies.length];
        this.colonyAsteroidId = next.id;
        this.selectedAsteroidId = next.id;
        this.selectedTile = null;
        this.selectedOrbitalShipClass = null;
        this.hoverOrbitalShipClass = null;
        this.resetColonyCamera();
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }
      case 'select-orbital-ship': {
        const cls = el.dataset.ship as ShipClass | undefined;
        if (!cls) return;
        this.selectedOrbitalShipClass = this.selectedOrbitalShipClass === cls ? null : cls;
        if (this.selectedOrbitalShipClass) {
          this.selectedTile = null;
          this.buildMode = null;
          this.mobileDrawerExpanded = true;
        }
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }
      case 'clear-orbital-ship':
        this.selectedOrbitalShipClass = null;
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      case 'toggle-mobile-drawer':
        this.mobileDrawerExpanded = !this.mobileDrawerExpanded;
        this.renderMobileDrawer();
        return;
      case 'dismiss-selection':
        this.selectedAsteroidId = null;
        this.selectedFleetId = null;
        this.selectedTile = null;
        this.selectedOrbitalShipClass = null;
        this.hoverOrbitalShipClass = null;
        this.buildMode = null;
        this.renderAllUi(true);
        return;
      case 'focus-asteroid': {
        const ast = this.state.asteroids.find((a) => a.id === el.dataset.id);
        if (ast) {
          this.activeTab = 'sector';
          this.selectedAsteroidId = ast.id;
          this.selectedFleetId = null;
          this.selectedOrbitalShipClass = null;
          this.hoverOrbitalShipClass = null;
          this.sectorCam.x = ast.x;
          this.sectorCam.y = ast.y;
          this.sectorCam.zoom = Math.max(0.8, this.sectorCam.zoom);
          this.renderAllUi(true);
        }
        return;
      }
      case 'select-build': {
        const type = el.dataset.type as BuildingType;
        this.buildMode = this.buildMode === type ? null : type;
        if (this.buildMode) {
          this.selectedOrbitalShipClass = null;
          this.hoverOrbitalShipClass = null;
        }
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }
      case 'cancel-build':
        this.buildMode = null;
        this.renderAllUi(true);
        return;
      case 'repair-building':
        this.notifyCommand(repairBuilding(this.state, el.dataset.ast!, el.dataset.bld!));
        this.renderAllUi(true);
        return;
      case 'toggle-building':
        this.notifyCommand(toggleBuildingEnabled(this.state, el.dataset.ast!, el.dataset.bld!));
        this.renderAllUi(true);
        return;
      case 'demolish-building':
        this.notifyCommand(demolishBuilding(this.state, el.dataset.ast!, el.dataset.bld!));
        this.selectedTile = null;
        this.renderAllUi(true);
        return;
      case 'queue-missile':
        this.notifyCommand(queueMissile(this.state, el.dataset.id!, el.dataset.warhead as WarheadType));
        this.renderAllUi(true);
        return;
      case 'queue-ship':
        this.notifyCommand(queueShip(this.state, el.dataset.id!, el.dataset.ship as ShipClass));
        this.renderAllUi(true);
        return;
      case 'start-missile-target': {
        const fromId = el.dataset.id!;
        const from = this.state.asteroids.find((a) => a.id === fromId);
        if (!from) return;
        if (totalMissilesInBag(from.missiles) <= 0) {
          this.pushToast('No Missiles Ready', 'Fabricate warheads inside a Missile Silo first.', 'warning');
          return;
        }
        this.missileComposer = {
          fromAsteroidId: fromId,
          targetAsteroidId: null,
          chassis: 'standard',
          warheads: this.buildDefaultMissileSelection(fromId),
        };
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'set-target-warhead': {
        if (this.targetMode?.kind === 'missile') {
          const wh = el.dataset.warhead as WarheadType;
          this.targetMode.warhead = wh;
          this.targetMode.warheads = undefined;
          const from = this.state.asteroids.find((a) => a.id === this.targetMode!.fromAsteroidId);
          this.targetMode.label = `Tap target asteroid to fire ${WARHEADS[wh].short} from ${from?.name ?? 'Colony'}`;
          this.renderTargetBanner();
        }
        return;
      }
      case 'start-fleet-target': {
        const fromId = el.dataset.id!;
        const mission = el.dataset.mission as 'scout' | 'colonize' | 'attack' | 'reinforce';
        const from = this.state.asteroids.find((a) => a.id === fromId);
        if (!from) return;
        this.fleetComposer = {
          fromAsteroidId: fromId,
          targetAsteroidId: null,
          mission,
          ships: this.buildDefaultShipSelection(fromId, mission),
        };
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'start-redirect-fleet': {
        const fleetId = el.dataset.fleet!;
        const flt = this.state.fleets.find((f) => f.id === fleetId && f.owner === 'player');
        if (!flt) {
          this.pushToast('Fleet Arrived', 'That fleet is no longer in transit.', 'info');
          return;
        }
        this.activeTab = 'sector';
        this.selectedFleetId = flt.id;
        this.selectedAsteroidId = null;
        this.targetMode = {
          kind: 'redirect',
          fleetId: flt.id,
          label: `Tap destination asteroid to redirect ${flt.mission.toUpperCase()} fleet`,
        };
        this.sectorCam.x = flt.x;
        this.sectorCam.y = flt.y;
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }
      case 'close-fleet-composer':
        this.fleetComposer = null;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'fleet-draft-step': {
        if (!this.fleetComposer) return;
        const cls = el.dataset.ship as ShipClass;
        const delta = Number(el.dataset.delta ?? 0);
        const origin = this.state.asteroids.find((a) => a.id === this.fleetComposer!.fromAsteroidId);
        if (!origin) return;
        const cur = this.fleetComposer.ships[cls] ?? 0;
        this.fleetComposer.ships[cls] = Math.max(0, Math.min(origin.stationedShips[cls] ?? 0, cur + delta));
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'fleet-draft-set': {
        if (!this.fleetComposer) return;
        const cls = el.dataset.ship as ShipClass;
        const val = Number(el.dataset.val ?? 0);
        const origin = this.state.asteroids.find((a) => a.id === this.fleetComposer!.fromAsteroidId);
        if (!origin) return;
        this.fleetComposer.ships[cls] = Math.max(0, Math.min(origin.stationedShips[cls] ?? 0, val));
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'fleet-draft-all': {
        if (!this.fleetComposer) return;
        const origin = this.state.asteroids.find((a) => a.id === this.fleetComposer!.fromAsteroidId);
        if (!origin) return;
        this.fleetComposer.ships = { ...origin.stationedShips };
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'fleet-draft-clear': {
        if (!this.fleetComposer) return;
        this.fleetComposer.ships = emptyShipBag();
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'fleet-draft-pick-map': {
        if (!this.fleetComposer) return;
        const draft = this.fleetComposer;
        const origin = this.state.asteroids.find((a) => a.id === draft.fromAsteroidId);
        const total = totalShipsInBag(draft.ships);
        if (!origin || total <= 0) return;
        this.fleetComposer = null;
        this.activeTab = 'sector';
        this.targetMode = {
          kind: 'fleet',
          fromAsteroidId: origin.id,
          mission: draft.mission,
          ships: { ...draft.ships },
          label: `Tap destination asteroid for ${draft.mission.toUpperCase()} (${total} ships from ${origin.name})`,
        };
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }
      case 'fleet-draft-launch': {
        const draft = this.fleetComposer;
        if (!draft || !draft.targetAsteroidId) return;
        const targetId = draft.targetAsteroidId;
        const res = dispatchFleet(
          this.state,
          draft.fromAsteroidId,
          targetId,
          draft.mission,
          draft.ships,
          'player'
        );
        this.notifyCommand(res);
        if (res.ok) {
          this.fleetComposer = null;
          if (this.activeTab === 'fleets') this.activeTab = 'sector';
        }
        this.renderAllUi(true);
        return;
      }
      case 'close-missile-composer':
        this.missileComposer = null;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'missile-draft-chassis': {
        if (!this.missileComposer) return;
        this.missileComposer.chassis = el.dataset.chassis as MissileChassis;
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'missile-draft-step': {
        if (!this.missileComposer) return;
        const wh = el.dataset.warhead as WarheadType;
        const delta = Number(el.dataset.delta ?? 0);
        const origin = this.state.asteroids.find((a) => a.id === this.missileComposer!.fromAsteroidId);
        if (!origin) return;
        const cur = this.missileComposer.warheads[wh] ?? 0;
        this.missileComposer.warheads[wh] = Math.max(0, Math.min(origin.missiles[wh] ?? 0, cur + delta));
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'missile-draft-set': {
        if (!this.missileComposer) return;
        const wh = el.dataset.warhead as WarheadType;
        const val = Number(el.dataset.val ?? 0);
        const origin = this.state.asteroids.find((a) => a.id === this.missileComposer!.fromAsteroidId);
        if (!origin) return;
        this.missileComposer.warheads[wh] = Math.max(0, Math.min(origin.missiles[wh] ?? 0, val));
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'missile-draft-all': {
        if (!this.missileComposer) return;
        const origin = this.state.asteroids.find((a) => a.id === this.missileComposer!.fromAsteroidId);
        if (!origin) return;
        this.missileComposer.warheads = { ...origin.missiles };
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'missile-draft-clear': {
        if (!this.missileComposer) return;
        this.missileComposer.warheads = emptyMissileBag();
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'missile-draft-pick-map': {
        if (!this.missileComposer) return;
        const draft = this.missileComposer;
        const origin = this.state.asteroids.find((a) => a.id === draft.fromAsteroidId);
        const total = totalMissilesInBag(draft.warheads);
        if (!origin || total <= 0) return;
        this.missileComposer = null;
        this.activeTab = 'sector';
        this.targetMode = {
          kind: 'missile',
          fromAsteroidId: origin.id,
          chassis: draft.chassis,
          warheads: { ...draft.warheads },
          label: `Tap target asteroid to fire ${total}-missile wave from ${origin.name}`,
        };
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }
      case 'missile-draft-launch': {
        const draft = this.missileComposer;
        if (!draft || !draft.targetAsteroidId) return;
        const targetId = draft.targetAsteroidId;
        const res = launchMissileWave(
          this.state,
          draft.fromAsteroidId,
          targetId,
          draft.warheads,
          'player',
          draft.chassis
        );
        this.notifyCommand(res);
        if (res.ok) {
          this.missileComposer = null;
          if (this.activeTab === 'fleets') this.activeTab = 'sector';
        }
        this.renderAllUi(true);
        return;
      }
      case 'open-cargo-composer': {
        const fromId = el.dataset.id!;
        const origin = this.state.asteroids.find((a) => a.id === fromId && a.owner === 'player');
        if (!origin) return;
        const otherColonies = getFactionColonies(this.state, 'player').filter((c) => c.id !== fromId);
        if (otherColonies.length === 0) {
          this.pushToast('Need Second Colony', 'Establish a second colony to run inter-asteroid cargo shuttles.', 'warning');
          return;
        }
        if ((origin.stationedShips.freighter ?? 0) <= 0) {
          this.pushToast('No Cargo Freighter', `Build or station a Cargo Freighter at ${origin.name} first.`, 'warning');
          return;
        }
        const defaultTarget = otherColonies.find((c) => c.logisticsRole === 'depot') ?? otherColonies[0];
        this.cargoComposer = {
          fromAsteroidId: fromId,
          targetAsteroidId: defaultTarget?.id ?? null,
          cargo: this.buildDefaultCargoSelection(fromId),
        };
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'close-cargo-composer':
        this.cargoComposer = null;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'cargo-draft-step': {
        if (!this.cargoComposer) return;
        const ore = el.dataset.ore as OreType;
        const delta = Number(el.dataset.delta ?? 0);
        const origin = this.state.asteroids.find((a) => a.id === this.cargoComposer!.fromAsteroidId);
        if (!origin) return;
        const avail = Math.floor(origin.oreStock[ore] ?? 0);
        const cur = Math.floor(this.cargoComposer.cargo[ore] ?? 0);
        this.cargoComposer.cargo[ore] = Math.max(0, Math.min(avail, cur + delta));
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'cargo-draft-set': {
        if (!this.cargoComposer) return;
        const ore = el.dataset.ore as OreType;
        const val = Number(el.dataset.val ?? 0);
        const origin = this.state.asteroids.find((a) => a.id === this.cargoComposer!.fromAsteroidId);
        if (!origin) return;
        const avail = Math.floor(origin.oreStock[ore] ?? 0);
        this.cargoComposer.cargo[ore] = Math.max(0, Math.min(avail, val));
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'cargo-draft-max': {
        if (!this.cargoComposer) return;
        this.cargoComposer.cargo = this.buildDefaultCargoSelection(this.cargoComposer.fromAsteroidId);
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'cargo-draft-clear': {
        if (!this.cargoComposer) return;
        this.cargoComposer.cargo = emptyOreBag();
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'cargo-draft-pick-map': {
        if (!this.cargoComposer) return;
        const draft = this.cargoComposer;
        const origin = this.state.asteroids.find((a) => a.id === draft.fromAsteroidId);
        const total = Math.floor(totalOreInBag(draft.cargo));
        if (!origin || total <= 0) return;
        this.cargoComposer = null;
        this.activeTab = 'sector';
        this.targetMode = {
          kind: 'cargo',
          fromAsteroidId: origin.id,
          cargo: { ...draft.cargo },
          label: `Tap destination colony for Cargo Shuttle (${total}u ore from ${origin.name})`,
        };
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }
      case 'cargo-draft-launch': {
        const draft = this.cargoComposer;
        if (!draft || !draft.targetAsteroidId) return;
        const res = dispatchCargoShuttle(
          this.state,
          draft.fromAsteroidId,
          draft.targetAsteroidId,
          draft.cargo,
          'player'
        );
        this.notifyCommand(res);
        if (res.ok) {
          this.cargoComposer = null;
          if (this.activeTab === 'fleets') this.activeTab = 'sector';
        }
        this.renderAllUi(true);
        return;
      }
      case 'set-tax-rate': {
        const id = el.dataset.id!;
        const val = Number(el.dataset.rate ?? el.dataset.val ?? 10);
        this.notifyCommand(setColonyTaxRate(this.state, id, val));
        this.renderAllUi(true);
        return;
      }
      case 'set-logistics-role': {
        const id = el.dataset.id!;
        const role = el.dataset.role as LogisticsRole;
        this.notifyCommand(setColonyLogisticsRole(this.state, id, role));
        this.renderAllUi(true);
        return;
      }
      case 'hire-agent':
        this.notifyCommand(hireAgent(this.state, el.dataset.agent!));
        this.renderAllUi(true);
        return;
      case 'ransom-agent':
        this.notifyCommand(ransomAgent(this.state, el.dataset.agent!));
        this.renderAllUi(true);
        return;
      case 'dismiss-agent':
        this.notifyCommand(dismissAgent(this.state, el.dataset.agent!));
        this.renderAllUi(true);
        return;
      case 'open-alien-trade':
        this.alienTradeFactionId = el.dataset.faction as FactionId;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'close-alien-trade':
        this.alienTradeFactionId = null;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'alien-trade-ore':
        this.notifyCommand(
          tradeWithAlien(
            this.state,
            el.dataset.faction as FactionId,
            el.dataset.dir as 'sell' | 'buy',
            el.dataset.ore as OreType,
            Number(el.dataset.amt ?? 10)
          )
        );
        this.renderAllUi(true);
        return;
      case 'alien-buy-blueprint':
        this.notifyCommand(
          buyAlienBlueprint(
            this.state,
            el.dataset.faction as FactionId,
            el.dataset.bp as BlueprintId
          )
        );
        this.renderAllUi(true);
        return;
      case 'start-thruster-target': {
        const fromId = el.dataset.id!;
        const from = this.state.asteroids.find((a) => a.id === fromId);
        if (!from) return;
        this.activeTab = 'sector';
        this.targetMode = {
          kind: 'thruster',
          fromAsteroidId: fromId,
          label: `Tap anywhere on Sector Map to steer ${from.name} (ram an enemy rock for impact!)`,
        };
        soundEngine.play('click');
        this.renderAllUi(true);
        return;
      }
      case 'stop-thruster':
        this.notifyCommand(clearAsteroidThruster(this.state, el.dataset.id!));
        this.renderAllUi(true);
        return;
      case 'cancel-target':
        this.targetMode = null;
        this.renderAllUi(true);
        return;
      case 'quick-scout': {
        const targetId = el.dataset.id!;
        const origin = getFactionColonies(this.state, 'player').find((c) => c.stationedShips.scout > 0);
        if (!origin) {
          this.pushToast('No Scouts Available', 'Build a Scout Probe in an Orbital Shipyard.', 'warning');
          return;
        }
        this.notifyCommand(dispatchFleet(this.state, origin.id, targetId, 'scout', { scout: 1 }));
        this.renderAllUi(true);
        return;
      }
      case 'quick-colonize': {
        const targetId = el.dataset.id!;
        const origin = getFactionColonies(this.state, 'player').find((c) => c.stationedShips.colony_ship > 0);
        if (!origin) {
          this.pushToast('No Colony Transport', 'Build a Colony Transport in an Orbital Shipyard.', 'warning');
          return;
        }
        this.notifyCommand(
          dispatchFleet(this.state, origin.id, targetId, 'colonize', {
            colony_ship: 1,
            interceptor: Math.min(1, origin.stationedShips.interceptor),
          })
        );
        this.renderAllUi(true);
        return;
      }
      case 'quick-missile-menu': {
        const targetId = el.dataset.id!;
        const origin = getFactionColonies(this.state, 'player').find(
          (c) =>
            c.buildings.some((b) => b.type === 'missile_silo' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0) &&
            totalMissilesInBag(c.missiles) > 0
        );
        if (!origin) {
          this.pushToast('No Missiles Ready', 'Fabricate warheads inside an online Missile Silo.', 'warning');
          return;
        }
        this.missileComposer = {
          fromAsteroidId: origin.id,
          targetAsteroidId: targetId,
          chassis: 'standard',
          warheads: this.buildDefaultMissileSelection(origin.id),
        };
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'quick-attack': {
        const targetId = el.dataset.id!;
        const combatPower = (c: Asteroid) =>
          c.stationedShips.interceptor +
          c.stationedShips.bomber * 2 +
          c.stationedShips.frigate * 3 +
          c.stationedShips.cruiser * 6 +
          c.stationedShips.assault_pod * 1.5;
        const origin = getFactionColonies(this.state, 'player')
          .filter((c) => combatPower(c) > 0)
          .sort((a, b) => combatPower(b) - combatPower(a))[0];
        if (!origin) {
          this.pushToast('No Strike Fleet', 'Build warships in an Orbital Shipyard first.', 'warning');
          return;
        }
        this.fleetComposer = {
          fromAsteroidId: origin.id,
          targetAsteroidId: targetId,
          mission: 'attack',
          ships: this.buildDefaultShipSelection(origin.id, 'attack'),
        };
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'quick-reinforce': {
        const targetId = el.dataset.id!;
        const combatPower = (c: Asteroid) =>
          c.stationedShips.interceptor +
          c.stationedShips.bomber * 2 +
          c.stationedShips.frigate * 3 +
          c.stationedShips.cruiser * 6 +
          c.stationedShips.assault_pod;
        const origin = getFactionColonies(this.state, 'player')
          .filter((c) => c.id !== targetId && totalShipsInBag(c.stationedShips) > 0)
          .sort((a, b) => combatPower(b) - combatPower(a))[0];
        if (!origin) {
          this.pushToast(
            'No Reserve Ships',
            'No other colony currently has stationed ships to transfer.',
            'warning'
          );
          return;
        }
        this.fleetComposer = {
          fromAsteroidId: origin.id,
          targetAsteroidId: targetId,
          mission: 'reinforce',
          ships: this.buildDefaultShipSelection(origin.id, 'reinforce'),
        };
        soundEngine.play('click');
        this.renderModals();
        return;
      }
      case 'open-espionage-target':
        this.spyTargetAsteroidId = el.dataset.id ?? null;
        this.activeTab = 'diplomacy';
        this.renderAllUi(true);
        return;
      case 'sell-ore':
        this.notifyCommand(sellOre(this.state, el.dataset.ore as OreType, Number(el.dataset.amt)));
        this.renderAllUi(true);
        return;
      case 'sell-all-surplus':
        this.notifyCommand(sellAllOres(this.state, 12));
        this.renderAllUi(true);
        return;
      case 'summon-convoy':
        this.notifyCommand(summonEmergencyConvoy(this.state));
        this.renderAllUi(true);
        return;
      case 'buy-blueprint':
        this.notifyCommand(buyBlueprint(this.state, el.dataset.bp as BlueprintId));
        this.renderAllUi(true);
        return;
      case 'hire-advisor':
        this.notifyCommand(hireAdvisor(this.state, el.dataset.adv as AdvisorId));
        this.renderAllUi(true);
        return;
      case 'dismiss-advisor':
        this.notifyCommand(dismissAdvisor(this.state, el.dataset.adv as AdvisorId));
        this.renderAllUi(true);
        return;
      case 'toggle-mobile-minerals':
        this.showMobileMinerals = !this.showMobileMinerals;
        soundEngine.play('click');
        this.renderMobileDrawer(true);
        return;
      case 'toggle-mobile-colony-ores':
        this.showMobileColonyOres = !this.showMobileColonyOres;
        if (this.showMobileColonyOres) {
          this.mobileDrawerExpanded = true;
        }
        soundEngine.play('click');
        this.renderMobileDrawer(true);
        return;
      case 'open-diplo-proposal':
        this.pendingDiploModal = {
          factionId: el.dataset.faction as FactionId,
          action: el.dataset.act as DiplomaticActionType,
        };
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'close-diplo-proposal':
        this.pendingDiploModal = null;
        soundEngine.play('click');
        this.renderModals();
        return;
      case 'confirm-diplo-proposal':
        this.notifyCommand(
          sendDiplomaticProposal(
            this.state,
            el.dataset.faction as FactionId,
            el.dataset.act as DiplomaticActionType
          )
        );
        this.pendingDiploModal = null;
        this.renderAllUi(true);
        return;
      case 'respond-diplo':
        this.notifyCommand(respondDiplomaticMessage(this.state, el.dataset.msg!, el.dataset.accept === 'true'));
        this.renderAllUi(true);
        return;
      case 'run-espionage': {
        const select = this.root.querySelector('#spy-target-select') as HTMLSelectElement | null;
        const targetId = select?.value ?? this.spyTargetAsteroidId;
        if (!targetId) return;
        this.notifyCommand(executeEspionage(this.state, targetId, el.dataset.op as EspionageOpType));
        this.renderAllUi(true);
        return;
      }
      case 'toggle-setting': {
        const key = el.dataset.key as keyof GameState['settings'];
        this.state.settings[key] = !this.state.settings[key];
        soundEngine.play('click');
        this.renderOverlay(true);
        return;
      }
      case 'save-slot': {
        if (this.state.isDemoMode) {
          this.pushToast('Training Mode', 'Campaign saves are disabled during training drills.', 'info');
          return;
        }
        const res = saveGameToSlot(this.state, el.dataset.slot!);
        this.pushToast('Game Saved', res.message, res.ok ? 'success' : 'warning');
        if (res.ok) soundEngine.play('complete');
        this.renderModals();
        return;
      }
      case 'load-slot':
        this.loadSlot(el.dataset.slot!);
        return;
      case 'delete-slot':
        deleteSaveSlot(el.dataset.slot!);
        this.pushToast('Slot Cleared', 'Save slot removed.', 'info');
        this.renderModals();
        return;
      case 'export-save-file':
        triggerSaveDownload(this.state);
        this.pushToast('Save Exported', 'Downloaded portable .json save file.', 'success');
        soundEngine.play('complete');
        return;
      case 'continue-sandbox':
        this.state.outcome = { status: 'playing' };
        this.state.speed = 1;
        this.renderAllUi(true);
        return;
    }
  }

  private startNewCampaign(): void {
    this.activeDemo = null;
    this.lastDemoEval = null;
    this.savedCampaignState = null;
    this.showTrainingHub = false;
    this.selectedFleetId = null;
    this.fleetComposer = null;
    this.missileComposer = null;
    this.cargoComposer = null;
    this.alienTradeFactionId = null;
    this.state = createNewGame({
      difficulty: this.newDifficulty,
      sectorSize: this.newSectorSize,
    });
    const home = getFactionColonies(this.state, 'player')[0] ?? this.state.asteroids[0];
    this.selectedAsteroidId = home.id;
    this.colonyAsteroidId = home.id;
    this.activeTab = 'sector';
    this.buildMode = null;
    this.targetMode = null;
    this.resetSectorCamera();
    saveGameToSlot(this.state, AUTOSAVE_SLOT, 'Autosave');
    soundEngine.play('complete');
    this.pushToast(
      `Sector ${this.state.sectorName}`,
      `Tap ${home.name} → SURFACE VIEW to build mines, or dispatch Scouts to explore!`,
      'info'
    );
    this.renderAllUi(true);
  }

  private startDemo(demoId: DemoId): void {
    const def = getDemoDef(demoId);
    const { state, session } = createDemoScenario(demoId);
    this.state = state;
    this.activeDemo = session;
    this.lastDemoEval = null;
    this.showTrainingHub = false;
    this.showSavesModal = false;
    this.showHelpModal = false;
    this.pendingDiploModal = null;
    this.selectedFleetId = null;
    this.fleetComposer = null;
    this.missileComposer = null;
    this.cargoComposer = null;
    this.alienTradeFactionId = null;
    this.targetMode = null;
    this.buildMode = null;
    this.selectedTile = null;
    this.spyTargetAsteroidId = session.targetAsteroidId ?? null;
    this.selectedAsteroidId = session.primaryAsteroidId;
    this.colonyAsteroidId = session.primaryAsteroidId;
    this.activeTab = def.defaultTab;
    this.mobileDrawerExpanded = true;
    this.showMobileMinerals = true;
    this.showMobileColonyOres = false;
    this.lastDemoHudSig = '';

    this.resetSectorCamera();
    this.resetColonyCamera();
    this.evaluateActiveDemo(false);
    soundEngine.play('click');
    this.renderAllUi(true);
  }

  private buildDefaultShipSelection(
    asteroidId: string,
    mission: 'scout' | 'colonize' | 'attack' | 'reinforce'
  ): Record<ShipClass, number> {
    const ast = this.state?.asteroids.find((a) => a.id === asteroidId);
    const s = ast?.stationedShips ?? emptyShipBag();
    const res = emptyShipBag();
    if (mission === 'scout') {
      res.scout = Math.min(1, s.scout ?? 0);
      return res;
    }
    if (mission === 'colonize') {
      res.colony_ship = Math.min(1, s.colony_ship ?? 0);
      res.interceptor = Math.min(1, s.interceptor ?? 0);
      return res;
    }
    if (mission === 'attack') {
      res.interceptor = s.interceptor ?? 0;
      res.bomber = s.bomber ?? 0;
      res.frigate = s.frigate ?? 0;
      res.cruiser = s.cruiser ?? 0;
      res.assault_pod = s.assault_pod ?? 0;
      return res;
    }
    // Reinforce: prefer warships if present, otherwise include stationed support craft
    const warships = (s.interceptor ?? 0) + (s.bomber ?? 0) + (s.frigate ?? 0) + (s.cruiser ?? 0) + (s.assault_pod ?? 0);
    if (warships > 0) {
      res.interceptor = s.interceptor ?? 0;
      res.bomber = s.bomber ?? 0;
      res.frigate = s.frigate ?? 0;
      res.cruiser = s.cruiser ?? 0;
      res.assault_pod = s.assault_pod ?? 0;
      return res;
    }
    res.scout = s.scout ?? 0;
    res.colony_ship = s.colony_ship ?? 0;
    res.freighter = s.freighter ?? 0;
    return res;
  }

  private buildDefaultMissileSelection(asteroidId: string): Record<WarheadType, number> {
    const ast = this.state?.asteroids.find((a) => a.id === asteroidId);
    const m = ast?.missiles ?? emptyMissileBag();
    const result = emptyMissileBag();
    const order: WarheadType[] = ['nuclear', 'seismic', 'cluster', 'bio_plague', 'subverter', 'emp', 'standard'];
    for (const wh of order) {
      if ((m[wh] ?? 0) > 0) {
        result[wh] = 1;
        break;
      }
    }
    return result;
  }

  private buildDefaultCargoSelection(asteroidId: string): OreBag {
    const ast = this.state?.asteroids.find((a) => a.id === asteroidId);
    const bag = emptyOreBag();
    if (!ast) return bag;
    let remaining = (ast.stationedShips.freighter ?? 0) * (SHIPS.freighter.cargoCapacity ?? 80);
    for (const ore of ORE_LIST) {
      if (remaining <= 0) break;
      const avail = Math.floor(ast.oreStock[ore] ?? 0);
      const take = Math.min(avail, remaining);
      if (take > 0) {
        bag[ore] = take;
        remaining -= take;
      }
    }
    return bag;
  }

  private locateActiveDemoTarget(): void {
    if (!this.state || !this.activeDemo) return;
    this.evaluateActiveDemo(false);
    const ev = this.lastDemoEval;
    if (!ev) return;

    const targetTab = ev.locateTab ?? getDemoDef(this.activeDemo.demoId).defaultTab;
    if (targetTab === 'colony') {
      const colId = ev.locateAsteroidId ?? this.activeDemo.primaryAsteroidId;
      this.colonyAsteroidId = colId;
      this.selectedAsteroidId = colId;
      this.selectedFleetId = null;
      this.activeTab = 'colony';
      this.targetMode = null;
      this.resetColonyCamera();
    } else if (targetTab === 'sector') {
      this.activeTab = 'sector';
      const astId = ev.locateAsteroidId ?? ev.highlightAsteroidId ?? this.activeDemo.primaryAsteroidId;
      const ast = this.state.asteroids.find((a) => a.id === astId);
      if (ast) {
        this.selectedAsteroidId = ast.id;
        this.selectedFleetId = null;
        this.sectorCam.x = ast.x;
        this.sectorCam.y = ast.y;
        this.sectorCam.zoom = Math.max(0.68, this.sectorCam.zoom);
        this.mobileDrawerExpanded = true;
      }
    } else {
      this.activeTab = targetTab;
      this.targetMode = null;
      if (ev.locateAsteroidId) {
        this.selectedAsteroidId = ev.locateAsteroidId;
        this.spyTargetAsteroidId = ev.locateAsteroidId;
      }
    }

    soundEngine.play('click');
    this.renderAllUi(true);
  }

  private evaluateActiveDemo(triggerModalOnTransition = true): void {
    if (!this.state || !this.activeDemo) {
      this.lastDemoEval = null;
      return;
    }

    const prevStatus = this.activeDemo.status;
    const evalRes = evaluateDemoSession(this.state, this.activeDemo, {
      activeTab: this.activeTab,
      selectedAsteroidId: this.selectedAsteroidId,
      colonyAsteroidId: this.colonyAsteroidId,
    });
    this.lastDemoEval = evalRes;

    if (!this.activeDemo.briefingOpen && prevStatus === 'playing') {
      if (evalRes.status === 'completed') {
        this.activeDemo.status = 'completed';
        this.state.speed = 0;
        markDemoCompleted(this.activeDemo.demoId);
        soundEngine.play('complete');
        if (triggerModalOnTransition) {
          this.renderDemoHud(true);
          this.renderTopBar();
          this.renderModals();
        }
      } else if (evalRes.status === 'failed') {
        this.activeDemo.status = 'failed';
        this.activeDemo.failReason = evalRes.failReason;
        this.state.speed = 0;
        soundEngine.play('alert');
        if (triggerModalOnTransition) {
          this.renderDemoHud(true);
          this.renderTopBar();
          this.renderModals();
        }
      }
    }
  }

  private renderDemoHud(force = false): void {
    const el = this.root.querySelector('#demo-hud-root') as HTMLElement | null;
    if (!el) return;
    if (!this.activeDemo || !this.state || !this.lastDemoEval) {
      if (this.lastDemoHudSig !== '') {
        el.innerHTML = '';
        this.lastDemoHudSig = '';
      }
      return;
    }

    const sig = `${this.activeDemo.demoId}:${this.activeDemo.collapsed}:${this.activeDemo.status}:${this.lastDemoEval.tasks.map((t) => `${t.done ? '1' : '0'}:${t.label}`).join('|')}`;
    if (!force && sig === this.lastDemoHudSig) return;
    this.lastDemoHudSig = sig;

    const def = getDemoDef(this.activeDemo.demoId);
    el.innerHTML = renderDemoHudBar(def, this.activeDemo, this.lastDemoEval);
  }

  private applyDemoHighlights(): void {
    this.root.querySelectorAll('.tutorial-highlight').forEach((node) => {
      node.classList.remove('tutorial-highlight');
    });

    if (
      !this.activeDemo ||
      !this.state ||
      this.activeDemo.briefingOpen ||
      this.activeDemo.status !== 'playing' ||
      this.showTrainingHub ||
      this.showHelpModal ||
      this.showSavesModal ||
      this.pendingDiploModal ||
      this.fleetComposer ||
      this.missileComposer ||
      this.cargoComposer ||
      this.alienTradeFactionId
    ) {
      return;
    }

    const selector = this.lastDemoEval?.highlightSelector;
    if (!selector) return;

    this.root.querySelectorAll<HTMLElement>(selector).forEach((node) => {
      if ((node as HTMLButtonElement).disabled) return;
      node.classList.add('tutorial-highlight');
    });
  }

  private loadSlot(slotKey: string): void {
    const res = loadGameFromSlot(slotKey);
    if (!res.ok || !res.state) {
      this.pushToast('Load Failed', res.message, 'danger');
      return;
    }
    this.activateLoadedState(res.state, res.message);
  }

  private handleImportFileSelected(): void {
    const file = this.fileInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const res = importSaveFromJson(text);
      if (!res.ok || !res.state) {
        this.pushToast('Import Failed', res.message, 'danger');
        return;
      }
      this.activateLoadedState(res.state, res.message);
    };
    reader.readAsText(file);
  }

  private activateLoadedState(loaded: GameState, msg: string): void {
    this.activeDemo = null;
    this.lastDemoEval = null;
    this.savedCampaignState = null;
    this.showTrainingHub = false;
    this.selectedFleetId = null;
    this.selectedTile = null;
    this.selectedOrbitalShipClass = null;
    this.hoverOrbitalShipClass = null;
    this.fleetComposer = null;
    this.missileComposer = null;
    this.cargoComposer = null;
    this.alienTradeFactionId = null;
    this.state = loaded;
    const home = getFactionColonies(loaded, 'player')[0] ?? loaded.asteroids[0];
    this.selectedAsteroidId = home?.id ?? null;
    this.colonyAsteroidId = home?.id ?? null;
    this.activeTab = 'sector';
    this.showSavesModal = false;
    this.buildMode = null;
    this.targetMode = null;
    this.resetSectorCamera();
    soundEngine.play('complete');
    this.pushToast('Campaign Resumed', msg, 'success');
    this.renderAllUi(true);
  }

  private openTab(tab: ActiveTab): void {
    this.activeTab = tab;
    if (tab !== 'sector') {
      this.targetMode = null;
    }
    if (tab !== 'colony') {
      this.selectedOrbitalShipClass = null;
      this.hoverOrbitalShipClass = null;
    }
    soundEngine.play('click');
    this.renderAllUi(true);
  }

  private openColonyView(): void {
    if (!this.state) return;
    const prevColonyId = this.colonyAsteroidId;
    const selected = this.state.asteroids.find((a) => a.id === this.selectedAsteroidId);
    const selectedHasBattle = selected
      ? (this.state.battles ?? []).some(
          (b) => b.asteroidId === selected.id && (b.attackerFaction === 'player' || b.defenderFaction === 'player')
        )
      : false;
    const selectedHasSurfaceMissiles = selected
      ? (this.state.surfaceMissiles ?? []).some(
          (m) => m.asteroidId === selected.id && (m.owner === 'player' || selected.owner === 'player')
        )
      : false;
    if (
      selected &&
      (selected.owner === 'player' || selected.intelTimer > 0 || selectedHasBattle || selectedHasSurfaceMissiles)
    ) {
      this.colonyAsteroidId = selected.id;
    } else if (
      !this.colonyAsteroidId ||
      !this.state.asteroids.some(
        (a) =>
          a.id === this.colonyAsteroidId &&
          (a.owner === 'player' ||
            (this.state!.battles ?? []).some((b) => b.asteroidId === a.id) ||
            (this.state!.surfaceMissiles ?? []).some((m) => m.asteroidId === a.id))
      )
    ) {
      const home = getFactionColonies(this.state, 'player')[0];
      if (!home) return;
      this.colonyAsteroidId = home.id;
    }
    if (this.colonyAsteroidId !== prevColonyId) {
      this.selectedTile = null;
      this.selectedOrbitalShipClass = null;
      this.hoverOrbitalShipClass = null;
    }
    this.activeTab = 'colony';
    this.targetMode = null;
    this.resetColonyCamera();
    soundEngine.play('click');
    this.renderAllUi(true);
  }

  private setSpeed(speed: GameSpeed): void {
    if (!this.state) return;
    this.state.speed = speed;
    soundEngine.play('click');
    if (this.activeDemo) {
      this.evaluateActiveDemo(true);
      this.renderDemoHud(false);
    }
    this.renderTopBar();
    if (this.activeDemo) {
      this.applyDemoHighlights();
    }
  }

  private getActiveColony(): Asteroid | null {
    if (!this.state) return null;
    return (
      this.state.asteroids.find((a) => a.id === this.colonyAsteroidId) ??
      getFactionColonies(this.state, 'player')[0] ??
      null
    );
  }

  private applyZoom(factor: number): void {
    if (this.activeTab === 'sector') {
      this.sectorCam.zoom = Math.max(0.32, Math.min(2.2, this.sectorCam.zoom * factor));
    } else if (this.activeTab === 'colony') {
      this.colonyCam.zoom = Math.max(0.55, Math.min(2.1, this.colonyCam.zoom * factor));
    }
  }

  private resetCamera(): void {
    if (this.activeTab === 'sector') this.resetSectorCamera();
    else this.resetColonyCamera();
  }

  private resetSectorCamera(): void {
    if (!this.state || !this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const fitX = (Math.max(200, rect.width) - 36) / this.state.sectorWidth;
    const fitY = (Math.max(200, rect.height) - 36) / this.state.sectorHeight;

    if (this.state.isDemoMode) {
      // Compact training sectors fit cleanly in view on both iPhone 17 and Desktop
      this.sectorCam = {
        x: this.state.sectorWidth / 2,
        y: this.state.sectorHeight / 2,
        zoom: Math.max(0.36, Math.min(1.0, Math.min(fitX, fitY))),
      };
      return;
    }

    const home = getFactionColonies(this.state, 'player')[0];
    if (window.innerWidth < 860 && home) {
      // On iPhone, frame around home colony nicely so asteroids are easy to tap
      this.sectorCam = {
        x: Math.max(260, Math.min(this.state.sectorWidth - 260, home.x + 140)),
        y: Math.max(220, Math.min(this.state.sectorHeight - 220, home.y)),
        zoom: 0.65,
      };
    } else {
      this.sectorCam = {
        x: this.state.sectorWidth / 2,
        y: this.state.sectorHeight / 2,
        zoom: Math.max(0.42, Math.min(1.0, Math.min(fitX, fitY))),
      };
    }
  }

  private resetColonyCamera(): void {
    const ast = this.getActiveColony();
    if (!ast || !this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const idealW = ast.gridSize * 76 + 48;
    const idealH = ast.gridSize * 44 + 90;
    const fit = Math.min(rect.width / idealW, rect.height / idealH);
    this.colonyCam = {
      offsetX: 0,
      offsetY: 0,
      zoom: Math.max(0.58, Math.min(1.35, fit)),
    };
  }

  private clampSectorCam(): void {
    if (!this.state) return;
    this.sectorCam.x = Math.max(-100, Math.min(this.state.sectorWidth + 100, this.sectorCam.x));
    this.sectorCam.y = Math.max(-100, Math.min(this.state.sectorHeight + 100, this.sectorCam.y));
  }

  private notifyCommand(res: CommandResult): void {
    if (res.sound) soundEngine.play(res.sound);
    this.pushToast(res.ok ? 'Order Confirmed' : 'Command Rejected', res.message, res.ok ? 'success' : 'warning');
  }

  private pushToast(
    title: string,
    detail: string,
    severity: 'info' | 'success' | 'warning' | 'danger'
  ): void {
    this.toasts.unshift({
      id: this.nextToastId++,
      title,
      detail,
      severity,
      expiresAt: performance.now() + 4200,
    });
    if (this.toasts.length > 3) this.toasts.length = 3;
    this.renderToasts();
  }

  private loop = (nowMs: number): void => {
    const dt = Math.min(0.1, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;

    // Keyboard pan
    if (this.state && (this.activeTab === 'sector' || this.activeTab === 'colony')) {
      const panSpeed = 380 * dt;
      let kx = 0;
      let ky = 0;
      if (this.keysDown.has('w') || this.keysDown.has('arrowup')) ky -= 1;
      if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) ky += 1;
      if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) kx -= 1;
      if (this.keysDown.has('d') || this.keysDown.has('arrowright')) kx += 1;
      if (kx !== 0 || ky !== 0) {
        if (this.activeTab === 'sector') {
          this.sectorCam.x += (kx * panSpeed) / this.sectorCam.zoom;
          this.sectorCam.y += (ky * panSpeed) / this.sectorCam.zoom;
          this.clampSectorCam();
        } else {
          this.colonyCam.offsetX -= kx * panSpeed;
          this.colonyCam.offsetY -= ky * panSpeed;
        }
      }
    }

    if (this.state) {
      const prevAlertsTop = this.state.alerts[0]?.id;
      const tickRes = tickGame(this.state, dt);

      for (const cue of tickRes.sounds) {
        soundEngine.play(cue);
      }
      if (this.state.alerts[0] && this.state.alerts[0].id !== prevAlertsTop) {
        const top = this.state.alerts[0];
        this.pushToast(top.title, top.detail, top.severity);
      }
      if (tickRes.autosaveDue && !this.state.isDemoMode) {
        saveGameToSlot(this.state, AUTOSAVE_SLOT, 'Autosave');
      }

      // Render active Canvas
      this.drawCanvas(nowMs / 1000);

      // Throttled HUD refresh (~4Hz)
      if (nowMs - this.lastHudRefreshMs >= 260) {
        this.lastHudRefreshMs = nowMs;
        if (this.activeDemo) {
          this.evaluateActiveDemo(true);
          this.renderDemoHud(false);
        }
        this.renderTopBar();
        this.renderStageControls();
        this.renderSidePanel();
        this.renderMobileDrawer();
        this.renderMobileBottomNav();
        this.renderOverlay(false);
        this.renderOutcomeIfNeeded();
        this.applyDemoHighlights();
      }
    }

    // Expire toasts
    if (this.toasts.some((t) => nowMs >= t.expiresAt)) {
      this.toasts = this.toasts.filter((t) => nowMs < t.expiresAt);
      this.renderToasts();
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private drawCanvas(nowSec: number): void {
    if (!this.canvas || !this.ctx || !this.state) return;
    this.lastRenderNowSec = nowSec;
    this.resizeCanvas();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = this.canvas.width / dpr;
    const height = this.canvas.height / dpr;

    this.ctx.save();
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const demoActiveHighlight =
      this.activeDemo && !this.activeDemo.briefingOpen && this.activeDemo.status === 'playing'
        ? this.lastDemoEval
        : null;

    if (this.activeTab === 'colony') {
      const ast = this.getActiveColony();
      if (ast) {
        const activeOrbitalShip =
          this.selectedOrbitalShipClass && (ast.stationedShips[this.selectedOrbitalShipClass] ?? 0) > 0
            ? this.selectedOrbitalShipClass
            : null;
        renderColonySurface(
          this.ctx,
          width,
          height,
          this.state,
          ast,
          this.colonyCam,
          this.selectedTile,
          this.hoverTile,
          this.buildMode,
          nowSec,
          demoActiveHighlight?.highlightTiles ?? [],
          activeOrbitalShip,
          this.hoverOrbitalShipClass
        );
      }
    } else {
      renderSectorMap(
        this.ctx,
        width,
        height,
        this.state,
        this.sectorCam,
        this.selectedAsteroidId,
        this.targetMode,
        nowSec,
        demoActiveHighlight?.highlightAsteroidId ?? null,
        this.selectedFleetId
      );
    }

    this.ctx.restore();
  }

  private renderAllUi(forceOverlay = false): void {
    this.evaluateActiveDemo(true);
    this.renderTopBar();
    this.renderDemoHud(forceOverlay);
    this.renderStageControls();
    this.renderTargetBanner();
    this.renderSidePanel(forceOverlay);
    this.renderMobileDrawer(forceOverlay);
    this.renderMobileBottomNav();
    this.renderOverlay(forceOverlay);
    this.renderModals();
    this.renderToasts();
    this.applyDemoHighlights();
  }

  private renderTopBar(): void {
    const el = this.root.querySelector('#top-bar') as HTMLElement | null;
    if (!el) return;
    if (!this.state) {
      if (this.lastTopBarSig !== '') {
        el.innerHTML = '';
        this.lastTopBarSig = '';
      }
      return;
    }

    const s = this.state;
    const net = getPlayerNetIncomePerDay(s);
    const unreadDiplo = s.diplomaticInbox.filter((m) => !m.resolved).length;
    const convoyDocked = s.market.convoyDockedTimer > 0;
    const activeBattleCount = (s.battles ?? []).length;
    const activeSurfaceMissiles = (s.surfaceMissiles ?? []).length;
    const muted = soundEngine.isMuted();
    const sig = `${Boolean(s.isDemoMode)}:${this.activeTab}:${Math.round(s.factions.player.credits)}:${net}:${s.stardateDay}:${s.speed}:${unreadDiplo}:${convoyDocked}:${activeBattleCount}:${activeSurfaceMissiles}:${muted}`;
    if (sig === this.lastTopBarSig) return;
    this.lastTopBarSig = sig;

    el.innerHTML = `
      <div class="brand-block">
        <span class="brand-title">${s.isDemoMode ? 'TRAINING SIM' : 'FREE ALLEGIANCE'}</span>
        <div class="desktop-nav">
          <button class="btn nav-tab ${this.activeTab === 'sector' ? 'btn-active' : ''}" data-action="open-tab" data-tab="sector">SECTOR</button>
          <button class="btn nav-tab ${this.activeTab === 'colony' ? 'btn-active' : ''}" data-action="open-tab" data-tab="colony">COLONY</button>
          <button class="btn nav-tab ${this.activeTab === 'tetracorp' ? 'btn-active' : ''}" data-action="open-tab" data-tab="tetracorp">
            TETRACORP ${convoyDocked ? '<span class="badge-dot badge-green">!</span>' : ''}
          </button>
          <button class="btn nav-tab ${this.activeTab === 'diplomacy' ? 'btn-active' : ''}" data-action="open-tab" data-tab="diplomacy">
            DIPLOMACY ${unreadDiplo > 0 ? `<span class="badge-dot">${unreadDiplo}</span>` : ''}
          </button>
          <button class="btn nav-tab ${this.activeTab === 'fleets' ? 'btn-active' : ''}" data-action="open-tab" data-tab="fleets">
            FLEETS ${activeBattleCount > 0 ? `<span class="badge-dot">⚔</span>` : activeSurfaceMissiles > 0 ? `<span class="badge-dot">▼</span>` : ''}
          </button>
          <button class="btn nav-tab ${this.activeTab === 'log' ? 'btn-active' : ''}" data-action="open-tab" data-tab="log">LOG</button>
        </div>
      </div>

      <div class="telemetry-group">
        <div class="stat-pill inset-box" title="Credits and daily net income">
          <span class="stat-val amber">${Math.round(s.factions.player.credits).toLocaleString()}</span>
          <span class="stat-label">${net >= 0 ? '+' : ''}${net}/d</span>
        </div>

        <div class="stat-pill inset-box">
          <span class="stat-label">D</span>
          <span class="stat-val">${s.stardateDay}</span>
        </div>

        <div class="speed-cluster">
          <button class="btn speed-btn ${s.speed === 0 ? 'btn-active' : ''}" data-action="set-speed" data-speed="0" aria-label="Pause">⏸</button>
          <button class="btn speed-btn ${s.speed === 1 ? 'btn-active' : ''}" data-action="set-speed" data-speed="1">1×</button>
          <button class="btn speed-btn ${s.speed === 2 ? 'btn-active' : ''}" data-action="set-speed" data-speed="2">2×</button>
          <button class="btn speed-btn ${s.speed === 4 ? 'btn-active' : ''}" data-action="set-speed" data-speed="4">4×</button>
          <button class="btn speed-btn ${s.speed === 8 ? 'btn-active' : ''}" data-action="set-speed" data-speed="8">8×</button>
          <button class="btn speed-btn ${s.speed === 16 ? 'btn-active' : ''}" data-action="set-speed" data-speed="16">16×</button>
        </div>

        <button class="btn speed-btn" data-action="toggle-mute" aria-label="Toggle Audio">${muted ? '🔇' : '🔊'}</button>
        ${
          s.isDemoMode
            ? `<button class="btn speed-btn btn-primary" data-action="exit-demo-to-hub" aria-label="Training Hub">DRILLS</button>`
            : `<button class="btn speed-btn btn-primary" data-action="open-saves" aria-label="Save or Load">SAVE</button>`
        }
        <button class="btn speed-btn desktop-only" data-action="open-help" aria-label="Manual">?</button>
      </div>
    `;
  }

  private renderStageControls(): void {
    const el = this.root.querySelector('#stage-top-left') as HTMLElement | null;
    if (!el || !this.state) return;

    if (this.targetMode && this.activeTab === 'sector') {
      if (this.lastStageControlsSig !== 'empty') {
        el.innerHTML = '';
        this.lastStageControlsSig = 'empty';
      }
      return;
    }

    const colonies = getFactionColonies(this.state, 'player');
    const convoyDocked = this.state.market.convoyDockedTimer > 0;
    const activeCol = this.getActiveColony();
    const hazard = this.state.activeHazard;
    const hazardSig = hazard ? `${hazard.kind}:${Math.ceil(hazard.remainingSeconds)}` : 'none';
    const hazardPill = hazard
      ? `<div class="stat-pill steel-panel" style="border-color:var(--amber);" title="${escapeHtml(hazard.label)}">
          <span class="stat-label text-amber">⚠ ${escapeHtml(hazard.label.toUpperCase())}</span>
          <span class="stat-val amber">${Math.ceil(hazard.remainingSeconds)}s</span>
        </div>`
      : '';
    const playerBattles = (this.state.battles ?? []).filter(
      (b) => b.attackerFaction === 'player' || b.defenderFaction === 'player'
    );
    const playerSurfaceMissiles = (this.state.surfaceMissiles ?? []).filter((m) => {
      const target = this.state!.asteroids.find((a) => a.id === m.asteroidId);
      return m.owner === 'player' || target?.owner === 'player';
    });

    if (this.activeTab === 'colony' && activeCol) {
      if (this.selectedOrbitalShipClass && (activeCol.stationedShips[this.selectedOrbitalShipClass] ?? 0) <= 0) {
        this.selectedOrbitalShipClass = null;
      }
      const battleHere = (this.state.battles ?? []).find((b) => b.asteroidId === activeCol.id);
      const atkCnt = battleHere
        ? battleHere.ships.filter((s) => s.owner === battleHere.attackerFaction && s.hp > 0).length
        : 0;
      const defCnt = battleHere
        ? battleHere.ships.filter((s) => s.owner === battleHere.defenderFaction && s.hp > 0).length
        : 0;
      const canReinforceHere =
        Boolean(battleHere && battleHere.defenderFaction === 'player') &&
        colonies.some(
          (c) =>
            c.id !== activeCol.id &&
            c.stationedShips.interceptor +
              c.stationedShips.bomber +
              c.stationedShips.frigate +
              c.stationedShips.cruiser >
              0
        );
      const incomingHere = (this.state.surfaceMissiles ?? []).filter((m) => m.asteroidId === activeCol.id);

      const availableShips = activeCol.owner
        ? ORBITAL_SHIP_ORDER.filter((cls) => (activeCol.stationedShips[cls] ?? 0) > 0).map((cls) => ({
            cls,
            count: activeCol.stationedShips[cls] ?? 0,
          }))
        : [];
      const orbitalSig = availableShips.map((item) => `${item.cls}=${item.count}`).join(',');
      const sig = `col:${activeCol.id}:${activeCol.owner ?? 'none'}:${colonies.length}:${activeCol.powerProduced}/${activeCol.powerConsumed}:${battleHere?.id ?? 'none'}:${atkCnt}:${defCnt}:${canReinforceHere}:${incomingHere.length}:${hazardSig}:${orbitalSig}:${this.selectedOrbitalShipClass ?? 'none'}`;
      if (sig === this.lastStageControlsSig) return;
      this.lastStageControlsSig = sig;

      const prevLegendScroll = el.querySelector('.orbital-legend-bar')?.scrollLeft ?? 0;

      const battleBar = battleHere
        ? (() => {
            const atkF = this.state!.factions[battleHere.attackerFaction];
            const defF = this.state!.factions[battleHere.defenderFaction];
            return `<div class="battle-live-bar">
              <span>⚔ <strong style="color:${atkF.color}">${escapeHtml(atkF.name)} ${atkCnt}</strong> vs <strong style="color:${defF.color}">${escapeHtml(defF.name)} ${defCnt}</strong></span>
              ${battleHere.attackerFaction === 'player' ? `<button class="btn btn-sm btn-amber" data-action="retreat-battle" data-id="${activeCol.id}">RETREAT</button>` : ''}
              ${canReinforceHere ? `<button class="btn btn-sm btn-green" data-action="quick-reinforce" data-id="${activeCol.id}">REINFORCE</button>` : ''}
            </div>`;
          })()
        : '';

      const missileBar =
        incomingHere.length > 0
          ? `<div class="battle-live-bar">
              <span class="text-red">▼ <strong>${incomingHere.length} INCOMING WARHEAD${incomingHere.length > 1 ? 'S' : ''}</strong> — POINT-DEFENSE ACTIVE</span>
            </div>`
          : '';

      const orbitalLegendHtml =
        availableShips.length > 0 && activeCol.owner
          ? (() => {
              const ownerFaction = this.state!.factions[activeCol.owner];
              const totalInOrbit = availableShips.reduce((sum, item) => sum + item.count, 0);
              const chips = availableShips
                .map(({ cls, count }) => {
                  const def = SHIPS[cls];
                  const active = this.selectedOrbitalShipClass === cls;
                  return `<button class="orbital-legend-chip ${active ? 'selected' : ''}" data-action="select-orbital-ship" data-ship="${cls}" title="${escapeHtml(def.name)} (${count} in orbit)">
                    ${renderShipClassIconSvg(cls, ownerFaction.color, ownerFaction.accent, 14)}
                    <span class="orbital-chip-code">${def.short}</span>
                    <strong class="orbital-chip-count">×${count}</strong>
                  </button>`;
                })
                .join('');
              return `<div class="orbital-legend-bar" role="region" aria-label="Ships in orbit">
                <span class="orbital-legend-label">ORBIT <strong style="color:${ownerFaction.color}">${totalInOrbit}</strong></span>
                ${chips}
              </div>`;
            })()
          : '';

      el.innerHTML = `
        <div class="stage-top-row">
          <button class="btn btn-sm" data-action="open-tab" data-tab="sector">← SECTOR</button>
          ${colonies.length > 1 ? `<button class="btn btn-sm btn-primary" data-action="cycle-colony">NEXT COLONY (${colonies.length})</button>` : ''}
          <div class="stat-pill steel-panel">
            <span class="stat-val amber">${escapeHtml(activeCol.name)}</span>
            <span class="stat-label ${activeCol.powerProduced < activeCol.powerConsumed ? 'text-red' : 'text-cyan'}">${activeCol.powerProduced}/${activeCol.powerConsumed}MW</span>
          </div>
          ${hazardPill}
          ${battleBar}
          ${missileBar}
        </div>
        ${orbitalLegendHtml}
      `;

      const legendEl = el.querySelector('.orbital-legend-bar');
      if (legendEl && prevLegendScroll > 0) legendEl.scrollLeft = prevLegendScroll;
    } else {
      const sectorBadge =
        this.state.isDemoMode && this.activeDemo
          ? `SIM #${getDemoDef(this.activeDemo.demoId).number}`
          : this.state.sectorName;
      const firstBattle = playerBattles[0];
      const firstBattleAst = firstBattle
        ? this.state.asteroids.find((a) => a.id === firstBattle.asteroidId)
        : null;
      const firstMissile = playerSurfaceMissiles[0];
      const firstMissileAst = firstMissile
        ? this.state.asteroids.find((a) => a.id === firstMissile.asteroidId)
        : null;
      const convoySec = convoyDocked
        ? Math.ceil(this.state.market.convoyDockedTimer)
        : Math.ceil(this.state.market.convoyTimer);
      const sig = `sec:${sectorBadge}:${colonies.length}:${firstBattle?.id ?? 'none'}:${firstMissileAst?.id ?? 'none'}:${playerSurfaceMissiles.length}:${convoyDocked}:${convoySec}:${Boolean(this.state.isDemoMode)}:${hazardSig}`;
      if (sig === this.lastStageControlsSig) return;
      this.lastStageControlsSig = sig;

      el.innerHTML = `
        <div class="stage-top-row">
          <div class="stat-pill steel-panel">
            <span class="stat-val">${escapeHtml(sectorBadge)}</span>
            <span class="stat-label">${colonies.length} COL</span>
          </div>
          ${hazardPill}
          ${
            firstBattle && firstBattleAst
              ? `<button class="btn btn-sm btn-danger" data-action="watch-battle" data-id="${firstBattleAst.id}">⚔ WATCH BATTLE: ${escapeHtml(firstBattleAst.name)}</button>`
              : ''
          }
          ${
            firstMissile && firstMissileAst && firstMissileAst.id !== firstBattleAst?.id
              ? `<button class="btn btn-sm btn-danger" data-action="watch-battle" data-id="${firstMissileAst.id}">▼ ${firstMissileAst.owner === 'player' ? 'WATCH DEFENSE' : 'WATCH STRIKE'}: ${escapeHtml(firstMissileAst.name)} (${playerSurfaceMissiles.filter((m) => m.asteroidId === firstMissileAst.id).length})</button>`
              : ''
          }
          ${
            convoyDocked
              ? `<button class="btn btn-sm btn-green" data-action="open-tab" data-tab="tetracorp">CONVOY DOCKED (${convoySec}s)</button>`
              : this.state.isDemoMode
                ? ''
                : `<div class="stat-pill steel-panel desktop-only"><span class="stat-label">CONVOY</span><span class="stat-val amber">${convoySec}s</span></div>`
          }
        </div>
      `;
    }
  }

  private renderTargetBanner(): void {
    const el = this.root.querySelector('#target-banner-root') as HTMLElement | null;
    if (!el) return;
    if (!this.targetMode || !this.state) {
      el.innerHTML = '';
      return;
    }

    let warheadPicker = '';
    if (this.targetMode.kind === 'missile' && this.targetMode.fromAsteroidId && !this.targetMode.warheads) {
      const from = this.state.asteroids.find((a) => a.id === this.targetMode!.fromAsteroidId);
      if (from) {
        warheadPicker = WARHEAD_LIST
          .filter((w) => (from.missiles[w] ?? 0) > 0)
          .map(
            (w) =>
              `<button class="btn btn-sm ${this.targetMode?.warhead === w ? 'btn-active' : ''}" data-action="set-target-warhead" data-warhead="${w}">${WARHEADS[w].short}(${from.missiles[w]})</button>`
          )
          .join('');
      }
    }

    el.innerHTML = `
      <div class="target-banner">
        <span>${escapeHtml(this.targetMode.label)}</span>
        ${warheadPicker}
        <button class="btn btn-sm btn-danger" data-action="cancel-target">CANCEL</button>
      </div>
    `;
  }

  private renderSidePanel(force = false): void {
    const el = this.root.querySelector('#side-panel') as HTMLElement | null;
    if (!el || !this.state) return;

    const selectedFleet = this.selectedFleetId
      ? this.state.fleets.find((f) => f.id === this.selectedFleetId) ?? null
      : null;
    if (this.selectedFleetId && !selectedFleet) {
      this.selectedFleetId = null;
    }

    const activeAst =
      this.activeTab === 'colony'
        ? this.getActiveColony()
        : this.state.asteroids.find((a) => a.id === this.selectedAsteroidId) ?? null;
    if (
      this.activeTab === 'colony' &&
      activeAst &&
      this.selectedOrbitalShipClass &&
      (activeAst.stationedShips[this.selectedOrbitalShipClass] ?? 0) <= 0
    ) {
      this.selectedOrbitalShipClass = null;
    }
    const activeOrbitalShip =
      this.activeTab === 'colony' && activeAst && this.selectedOrbitalShipClass
        ? this.selectedOrbitalShipClass
        : null;
    const selBld = activeAst && this.activeTab === 'colony' ? this.getSelectedBuilding(activeAst) : null;
    const battleHere = activeAst ? (this.state.battles ?? []).find((b) => b.asteroidId === activeAst.id) : null;
    const battleSig = battleHere ? `${battleHere.id}:${battleHere.ships.filter((s) => s.hp > 0).length}` : '0';
    const surfaceMissileCnt = activeAst
      ? (this.state.surfaceMissiles ?? []).filter((m) => m.asteroidId === activeAst.id).length
      : 0;
    const fleetSig = selectedFleet
      ? `${selectedFleet.id}:${selectedFleet.targetAsteroidId}:${Math.round(selectedFleet.x / 8)}:${Math.round(selectedFleet.y / 8)}`
      : 'none';
    const queueSig = activeAst
      ? `${activeAst.shipQueue.length}:${Math.round((activeAst.shipQueue[0]?.progress ?? 0) * 20)}:${activeAst.missileQueue.length}:${Math.round((activeAst.missileQueue[0]?.progress ?? 0) * 20)}`
      : '0';
    const govSig = activeAst
      ? `${activeAst.taxRate}:${Math.round(activeAst.crimeLevel)}:${Math.ceil(activeAst.plagueTimer)}:${activeAst.logisticsRole}:${Math.floor(totalOreInBag(activeAst.oreStock))}/${activeAst.oreCapacity}:${totalShipsInBag(activeAst.stationedShips)}:${totalMissilesInBag(activeAst.missiles)}`
      : '0';
    const agentsSig = (this.state.agents ?? [])
      .filter((a) => a.asteroidId === activeAst?.id)
      .map((a) => `${a.id}:${a.status}`)
      .join(',');
    const sig = `${this.activeTab}:${fleetSig}:${activeAst?.id ?? 'none'}:${activeAst?.owner ?? 'null'}:${activeAst?.scannedByPlayer}:${activeAst?.powerProduced}/${activeAst?.powerConsumed}:${Math.floor(activeAst?.population ?? 0)}:${Math.round(activeAst?.shieldCurrent ?? 0)}:${activeAst?.buildings.length ?? 0}:${Math.floor(activeAst?.oreDeposits.ferrite ?? 0)}:${this.buildMode ?? 'none'}:${activeOrbitalShip ?? 'none'}:${selBld?.id ?? 'none'}:${selBld?.hp ?? 0}:${Math.round((selBld?.buildProgress ?? 0) * 10)}:${battleSig}:${surfaceMissileCnt}:${queueSig}:${govSig}:${agentsSig}:${this.state.factions.player.blueprints.length}:${getFactionColonies(this.state, 'player').length}`;
    if (!force && sig === this.lastSidePanelSig) return;
    this.lastSidePanelSig = sig;

    const scrollTop = el.scrollTop;

    if (this.activeTab === 'colony') {
      if (!activeAst) return;
      el.innerHTML = renderColonySidebar(this.state, activeAst, this.buildMode, selBld, activeOrbitalShip);
    } else {
      const colonies = getFactionColonies(this.state, 'player');
      el.innerHTML = `
        ${selectedFleet ? renderFleetInspector(this.state, selectedFleet) : renderAsteroidInspector(this.state, activeAst, false)}
        <div class="panel-section inset-box">
          <div class="section-header">
            <span class="section-title">Your Colonies (${colonies.length})</span>
          </div>
          <div class="col">
            ${colonies
              .map(
                (c) => `<div class="row-between">
                  <button class="btn btn-sm" style="flex:1;justify-content:space-between;" data-action="focus-asteroid" data-id="${c.id}">
                    <span>${escapeHtml(c.name)}</span>
                    <span class="${c.powerProduced < c.powerConsumed ? 'text-red' : 'text-cyan'}">${c.powerProduced}/${c.powerConsumed}MW</span>
                  </button>
                  <button class="btn btn-sm btn-primary" data-action="enter-colony" data-id="${c.id}">BUILD</button>
                </div>`
              )
              .join('')}
          </div>
        </div>
      `;
    }

    if (scrollTop > 0) el.scrollTop = scrollTop;
  }

  private renderMobileDrawer(force = false): void {
    const el = this.root.querySelector('#mobile-drawer') as HTMLElement | null;
    if (!el) return;
    if (!this.state || (this.activeTab !== 'sector' && this.activeTab !== 'colony')) {
      if (this.lastMobileDrawerSig !== '') {
        el.innerHTML = '';
        el.style.display = 'none';
        this.lastMobileDrawerSig = '';
      }
      return;
    }
    el.style.display = '';

    const selectedFleet = this.selectedFleetId
      ? this.state.fleets.find((f) => f.id === this.selectedFleetId) ?? null
      : null;
    if (this.selectedFleetId && !selectedFleet) {
      this.selectedFleetId = null;
    }

    const activeAst =
      this.activeTab === 'colony'
        ? this.getActiveColony()
        : this.state.asteroids.find((a) => a.id === this.selectedAsteroidId) ?? null;
    if (
      this.activeTab === 'colony' &&
      activeAst &&
      this.selectedOrbitalShipClass &&
      (activeAst.stationedShips[this.selectedOrbitalShipClass] ?? 0) <= 0
    ) {
      this.selectedOrbitalShipClass = null;
    }
    const activeOrbitalShip =
      this.activeTab === 'colony' && activeAst && this.selectedOrbitalShipClass
        ? this.selectedOrbitalShipClass
        : null;
    const selBld = activeAst && this.activeTab === 'colony' ? this.getSelectedBuilding(activeAst) : null;
    const battleHere = activeAst ? (this.state.battles ?? []).find((b) => b.asteroidId === activeAst.id) : null;
    const battleSig = battleHere ? `${battleHere.id}:${battleHere.ships.filter((s) => s.hp > 0).length}` : '0';
    const surfaceMissileCnt = activeAst
      ? (this.state.surfaceMissiles ?? []).filter((m) => m.asteroidId === activeAst.id).length
      : 0;
    const fleetSig = selectedFleet
      ? `${selectedFleet.id}:${selectedFleet.targetAsteroidId}:${Math.round(selectedFleet.x / 8)}:${Math.round(selectedFleet.y / 8)}`
      : 'none';
    const queueSig = activeAst
      ? `${activeAst.shipQueue.length}:${Math.round((activeAst.shipQueue[0]?.progress ?? 0) * 20)}:${activeAst.missileQueue.length}:${Math.round((activeAst.missileQueue[0]?.progress ?? 0) * 20)}`
      : '0';
    const govSig = activeAst
      ? `${activeAst.taxRate}:${Math.round(activeAst.crimeLevel)}:${Math.ceil(activeAst.plagueTimer)}:${activeAst.logisticsRole}:${Math.floor(totalOreInBag(activeAst.oreStock))}/${activeAst.oreCapacity}:${totalShipsInBag(activeAst.stationedShips)}:${totalMissilesInBag(activeAst.missiles)}`
      : '0';
    const sig = `${this.activeTab}:${fleetSig}:${activeAst?.id ?? 'none'}:${activeAst?.owner ?? 'null'}:${activeAst?.scannedByPlayer}:${activeAst?.powerProduced}/${activeAst?.powerConsumed}:${Math.floor(activeAst?.population ?? 0)}:${Math.round(activeAst?.shieldCurrent ?? 0)}:${activeAst?.buildings.length ?? 0}:${Math.floor(activeAst?.oreDeposits.ferrite ?? 0)}:${this.buildMode ?? 'none'}:${activeOrbitalShip ?? 'none'}:${selBld?.id ?? 'none'}:${selBld?.hp ?? 0}:${Math.round((selBld?.buildProgress ?? 0) * 10)}:${battleSig}:${surfaceMissileCnt}:${queueSig}:${govSig}:${this.mobileDrawerExpanded}:${this.showMobileMinerals}:${this.showMobileColonyOres}:${this.state.factions.player.blueprints.length}`;

    if (!force && sig === this.lastMobileDrawerSig) return;
    this.lastMobileDrawerSig = sig;

    const prevBodyScroll = el.querySelector('.mobile-drawer-body')?.scrollTop ?? 0;
    const prevStripScroll = el.querySelector('.mobile-build-strip')?.scrollLeft ?? 0;

    if (this.activeTab === 'colony') {
      if (!activeAst) {
        el.innerHTML = '';
        return;
      }
      const isPlayer = activeAst.owner === 'player';
      const faction = this.state.factions.player;

      const buildStrip = isPlayer
        ? `<div class="mobile-build-strip">
            ${BUILDING_ORDER.map((type) => {
              const def = BUILDINGS[type];
              const locked = Boolean(def.requiresBlueprint && !faction.blueprints.includes(def.requiresBlueprint));
              return `<button class="mobile-build-chip ${this.buildMode === type ? 'selected' : ''}" data-action="select-build" data-type="${type}" ${locked ? 'disabled' : ''}>
                <strong style="color:${def.color}">${def.short}</strong>
                <span style="font-size:10px;color:${locked ? '#64748b' : '#f0a830'}">${locked ? 'LOCKED' : `${def.costCredits}Cr`}</span>
              </button>`;
            }).join('')}
          </div>`
        : '';

      const headInfo = this.buildMode
        ? `<span class="mono text-amber" style="font-size:12px;">BUILD: ${BUILDINGS[this.buildMode].name} — TAP TILE</span>`
        : activeOrbitalShip
          ? `<span class="mono text-amber" style="font-size:12px;">ORBIT: ${escapeHtml(SHIPS[activeOrbitalShip].name.toUpperCase())} ×${activeAst.stationedShips[activeOrbitalShip]}</span>`
          : `<span class="mono" style="font-size:12px;">${escapeHtml(activeAst.name)} • POP ${Math.floor(activeAst.population)}/${activeAst.maxPopulation} • SHD ${Math.round(activeAst.shieldCurrent)}/${activeAst.shieldMax}</span>`;

      const hasInspector = Boolean(activeOrbitalShip || selBld);
      const showBody = (hasInspector && this.mobileDrawerExpanded) || this.showMobileColonyOres;
      const localOre = Math.floor(totalOreInBag(activeAst.oreStock));

      el.innerHTML = `
        ${buildStrip}
        <div class="mobile-drawer-head">
          ${headInfo}
          <div class="row" style="gap:4px;flex-wrap:nowrap;">
            ${this.buildMode ? `<button class="btn btn-sm btn-danger" data-action="cancel-build">CANCEL</button>` : ''}
            <button class="btn btn-sm ${this.showMobileColonyOres ? 'btn-active' : ''}" data-action="toggle-mobile-colony-ores">ORES / GOV</button>
            ${hasInspector ? `<button class="btn btn-sm" data-action="toggle-mobile-drawer">${this.mobileDrawerExpanded ? 'HIDE' : 'INFO'}</button>` : ''}
          </div>
        </div>
        ${
          showBody
            ? `<div class="mobile-drawer-body">
                ${
                  this.showMobileColonyOres
                    ? `<div class="panel-section inset-box">
                        <div class="section-header">
                          <span class="section-title">${escapeHtml(activeAst.name)} Vault (${localOre}/${activeAst.oreCapacity}u) &amp; Gov</span>
                          <button class="btn btn-sm" data-action="toggle-mobile-colony-ores">✕</button>
                        </div>
                        ${
                          isPlayer
                            ? `<div class="row-between mono" style="font-size:11px;gap:4px;">
                                <span class="text-dim">TAX ${activeAst.taxRate}% • CRIME ${Math.round(activeAst.crimeLevel)}%</span>
                                <div class="row" style="gap:3px;">
                                  ${([0, 5, 10, 15, 20] as number[])
                                    .map(
                                      (r) =>
                                        `<button class="btn btn-sm ${(activeAst.taxRate ?? 10) === r ? 'btn-active' : ''}" data-action="set-tax-rate" data-id="${activeAst.id}" data-rate="${r}">${r}%</button>`
                                    )
                                    .join('')}
                                </div>
                              </div>
                              <div class="row-between mono" style="font-size:11px;gap:4px;">
                                <span class="text-dim">SHUTTLE ROLE</span>
                                <div class="row" style="gap:3px;">
                                  ${(['exporter', 'balanced', 'depot'] as LogisticsRole[])
                                    .map(
                                      (role) =>
                                        `<button class="btn btn-sm ${activeAst.logisticsRole === role ? 'btn-active' : ''}" data-action="set-logistics-role" data-id="${activeAst.id}" data-role="${role}">${role.slice(0, 3).toUpperCase()}</button>`
                                    )
                                    .join('')}
                                </div>
                              </div>`
                            : ''
                        }
                        <div class="col">${renderAsteroidMineralsPanel(activeAst)}</div>
                      </div>`
                    : ''
                }
                ${
                  activeOrbitalShip && this.mobileDrawerExpanded
                    ? renderSelectedOrbitalShipCard(this.state, activeAst, activeOrbitalShip)
                    : selBld && this.mobileDrawerExpanded
                      ? renderSelectedBuildingCard(this.state, activeAst, selBld)
                      : ''
                }
              </div>`
            : ''
        }
      `;
    } else {
      // Sector Map mobile drawer: show when an in-transit fleet or asteroid is selected
      if (selectedFleet) {
        el.innerHTML = `
          <div class="mobile-drawer-head">
            <span class="mono text-amber" style="font-size:13px;">IN-TRANSIT ${selectedFleet.mission.toUpperCase()} FLEET</span>
            <div class="row" style="gap:4px;">
              <button class="btn btn-sm" data-action="toggle-mobile-drawer">${this.mobileDrawerExpanded ? 'MIN' : 'EXPAND'}</button>
              <button class="btn btn-sm" data-action="dismiss-selection">✕</button>
            </div>
          </div>
          ${this.mobileDrawerExpanded ? `<div class="mobile-drawer-body">${renderFleetInspector(this.state, selectedFleet)}</div>` : ''}
        `;
      } else {
        if (!activeAst) {
          el.innerHTML = '';
          return;
        }
        el.innerHTML = `
          <div class="mobile-drawer-head">
            <span class="mono text-amber" style="font-size:13px;">${escapeHtml(activeAst.name)}</span>
            <div class="row" style="gap:4px;">
              <button class="btn btn-sm" data-action="toggle-mobile-drawer">${this.mobileDrawerExpanded ? 'MIN' : 'EXPAND'}</button>
              <button class="btn btn-sm" data-action="dismiss-selection">✕</button>
            </div>
          </div>
          ${this.mobileDrawerExpanded ? `<div class="mobile-drawer-body">${renderAsteroidInspector(this.state, activeAst, true, this.showMobileMinerals)}</div>` : ''}
        `;
      }
    }

    const bodyEl = el.querySelector('.mobile-drawer-body');
    if (bodyEl && prevBodyScroll > 0) bodyEl.scrollTop = prevBodyScroll;
    const stripEl = el.querySelector('.mobile-build-strip');
    if (stripEl && prevStripScroll > 0) stripEl.scrollLeft = prevStripScroll;
  }

  private renderMobileBottomNav(): void {
    const el = this.root.querySelector('#mobile-bottom-nav') as HTMLElement | null;
    if (!el || !this.state) return;

    const unreadDiplo = this.state.diplomaticInbox.filter((m) => !m.resolved).length;
    const convoyDocked = this.state.market.convoyDockedTimer > 0;
    const activeBattles = (this.state.battles ?? []).length;
    const activeSurfaceMissiles = (this.state.surfaceMissiles ?? []).length;

    const tabs: { id: ActiveTab; icon: string; label: string; badge?: string; green?: boolean }[] = [
      { id: 'sector', icon: '✦', label: 'SECTOR' },
      { id: 'colony', icon: '⬡', label: 'COLONY' },
      { id: 'tetracorp', icon: '◈', label: 'TRADE', badge: convoyDocked ? '!' : undefined, green: true },
      { id: 'diplomacy', icon: '⚑', label: 'DIPLO', badge: unreadDiplo > 0 ? String(unreadDiplo) : undefined },
      { id: 'fleets', icon: '▲', label: 'FLEET', badge: activeBattles > 0 ? '⚔' : activeSurfaceMissiles > 0 ? '▼' : undefined },
      { id: 'log', icon: '≡', label: 'LOG' },
    ];

    el.innerHTML = tabs
      .map(
        (t) => `<button class="mobile-tab ${this.activeTab === t.id ? 'active' : ''}" data-action="open-tab" data-tab="${t.id}">
          <span class="mobile-tab-icon">${t.icon}</span>
          <span>${t.label}</span>
          ${t.badge ? `<span class="badge-dot ${t.green ? 'badge-green' : ''}">${t.badge}</span>` : ''}
        </button>`
      )
      .join('');
  }

  private renderOverlay(force: boolean): void {
    const el = this.root.querySelector('#overlay-root') as HTMLElement | null;
    if (!el) return;
    if (!this.state || this.activeTab === 'sector' || this.activeTab === 'colony') {
      if (this.lastOverlaySignature !== '') {
        el.innerHTML = '';
        this.lastOverlaySignature = '';
      }
      return;
    }

    const pendingSig = this.state.pendingProposals
      .map((p) => `${p.id}:${Math.ceil(p.remainingSeconds)}`)
      .join(',');
    const fleetsQueueSig =
      this.activeTab === 'fleets'
        ? getFactionColonies(this.state, 'player')
            .map(
              (c) =>
                `${c.id}:${totalShipsInBag(c.stationedShips)}/${totalMissilesInBag(c.missiles)}:${c.shipQueue.length}/${Math.round((c.shipQueue[0]?.progress ?? 0) * 20)}:${c.missileQueue.length}/${Math.round((c.missileQueue[0]?.progress ?? 0) * 20)}`
            )
            .join('|')
        : '';
    const agentsSig =
      this.activeTab === 'tetracorp' || this.activeTab === 'diplomacy'
        ? (this.state.agents ?? [])
            .map((a) => `${a.id}:${a.status}:${a.asteroidId ?? ''}:${Math.ceil(a.transitTimer)}:${Math.ceil(a.cooldown)}`)
            .join(',')
        : '';
    const battlesSig = (this.state.battles ?? [])
      .map((b) => `${b.id}:${b.ships.filter((s) => s.hp > 0).length}`)
      .join(',');
    const surfaceMissileSig = (this.state.surfaceMissiles ?? [])
      .map((m) => `${m.id}:${Math.round(m.z / 20)}`)
      .join(',');

    // Avoid tearing down scrollable overlays unnecessarily unless values changed
    const sig = `${this.activeTab}:${this.state.stardateDay}:${Math.round(this.state.factions.player.credits)}:${Math.ceil(this.state.market.convoyTimer)}:${Math.ceil(this.state.market.convoyDockedTimer)}:${this.state.diplomaticInbox.length}:${pendingSig}:${agentsSig}:${this.state.fleets.length}:${this.state.missiles.length}:${surfaceMissileSig}:${battlesSig}:${fleetsQueueSig}:${this.state.activeHazard?.kind ?? ''}:${this.state.alerts[0]?.id ?? ''}`;
    if (!force && sig === this.lastOverlaySignature) return;
    this.lastOverlaySignature = sig;

    const scrollTop = el.querySelector('.overlay-body')?.scrollTop ?? 0;

    if (this.activeTab === 'tetracorp') {
      el.innerHTML = renderTetraCorpOverlay(this.state);
    } else if (this.activeTab === 'diplomacy') {
      el.innerHTML = renderDiplomacyOverlay(this.state, this.spyTargetAsteroidId);
    } else if (this.activeTab === 'fleets') {
      el.innerHTML = renderFleetsOverlay(this.state);
    } else if (this.activeTab === 'log') {
      el.innerHTML = renderLogAndSettingsOverlay(this.state);
    }

    const body = el.querySelector('.overlay-body');
    if (body && scrollTop > 0) {
      body.scrollTop = scrollTop;
    }
  }

  private renderOutcomeIfNeeded(): void {
    if (!this.state || this.state.isDemoMode) return;
    if (this.state.outcome.status !== 'playing') {
      this.renderModals();
    }
  }

  private renderModals(): void {
    const el = this.root.querySelector('#modal-root') as HTMLElement | null;
    if (!el) return;

    let html = '';
    if (!this.state) {
      html += renderTitleScreen({
        difficulty: this.newDifficulty,
        sectorSize: this.newSectorSize,
      });
    } else if (!this.state.isDemoMode && this.state.outcome.status !== 'playing') {
      html += renderOutcomeOverlay(this.state);
    }

    if (this.showTrainingHub) {
      html += renderTrainingHubOverlay(this.savedCampaignState !== null);
    }

    if (this.activeDemo && this.state && this.lastDemoEval && !this.showTrainingHub) {
      const def = getDemoDef(this.activeDemo.demoId);
      if (this.activeDemo.briefingOpen) {
        html += renderDemoBriefingModal(def, this.lastDemoEval);
      } else if (this.activeDemo.status !== 'playing') {
        html += renderDemoOutcomeModal(def, this.activeDemo);
      }
    }

    if (this.state && this.pendingDiploModal) {
      html += renderDiplomaticProposalModal(
        this.state,
        this.pendingDiploModal.factionId,
        this.pendingDiploModal.action
      );
    }
    if (this.state && this.fleetComposer) {
      html += renderFleetComposerModal(this.state, this.fleetComposer);
    }
    if (this.state && this.missileComposer) {
      html += renderMissileSalvoModal(this.state, this.missileComposer);
    }
    if (this.state && this.cargoComposer) {
      html += renderCargoComposerModal(this.state, this.cargoComposer);
    }
    if (this.state && this.alienTradeFactionId) {
      html += renderAlienTradeModal(this.state, this.alienTradeFactionId);
    }
    if (this.showSavesModal) {
      html += renderSaveLoadOverlay(this.state);
    }
    if (this.showHelpModal) {
      html += renderHelpOverlay();
    }
    el.innerHTML = html;
  }

  private renderToasts(): void {
    const el = this.root.querySelector('#toast-stack') as HTMLElement | null;
    if (!el) return;
    el.innerHTML = this.toasts
      .map(
        (t) => `<div class="toast-item ${t.severity}">
          <div class="toast-title">${escapeHtml(t.title)}</div>
          <div class="toast-detail">${escapeHtml(t.detail)}</div>
        </div>`
      )
      .join('');
  }

  private getSelectedBuilding(ast: Asteroid) {
    if (!this.selectedTile) return null;
    const tile = ast.tiles[this.selectedTile.y * ast.gridSize + this.selectedTile.x];
    if (!tile || !tile.buildingId) return null;
    return ast.buildings.find((b) => b.id === tile.buildingId) ?? null;
  }

  public destroy(): void {
    cancelAnimationFrame(this.rafId);
  }
}
