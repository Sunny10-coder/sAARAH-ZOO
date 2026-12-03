// SAARAH ZOO — game orchestrator. Wires simulation (src/sim), world rendering
// (src/world), player/vehicle (src/player), construction (src/build), saves, audio and UI.
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-loop-statements, ts-patterns/no-param-reassign -- real-time game loop: camera/physics constants in metres & radians; per-frame state is mutated in place */
import {
  Color3, CreateScreenshotUsingRenderTarget, FreeCamera, Matrix, Mesh, MeshBuilder, PointerEventTypes, Scene, StandardMaterial, Vector3, type AbstractEngine,
} from '@babylonjs/core';
import { AudioSys } from './audio/audio';
import { BuildSystem, type BuildKind } from './build/build';
import { QUALITY, type Quality } from './core/quality';
import { nextResolutionScale } from './core/resolution';
import { loadSettings, saveSettings, type Settings } from './core/settings';
import { tryUpgradeModel } from './core/assets';
import { Input, mountTouchControls } from './player/input';
import { Jeep } from './player/vehicle';
import { listSlots, loadSlot, saveSlot, exportSave, importSave, SAVE_VERSION, type BuildItem, type SaveData } from './save/save';
import {
  accepts, bodyScale, clampTo, createAnimal, handFeed, inheritGenes, lifeStage, tickAnimal, type AnimalState, type SimEvent, type SimWorld, type Source,
} from './sim/animal';
import { newEconomy, spend, tickEconomy, type Economy } from './sim/economy';
import { FIXTURES, JEEP_SPAWN, PONDS, POI, SHELTERS, SPAWN, ZONES, zoneAt, type PoiId } from './sim/layout';
import { applyEvent, currentStep, MISSIONS, newProgress, type GameEvent, type MissionProgress } from './sim/missions';
import { ITEMS, SPECIES, type FoodId, type ItemId, type ZoneId } from './sim/species';
import { Hud, ITEM_ICON, SPECIES_ICON } from './ui/hud';
import { getLang, setLang, t } from './ui/i18n';
import { buildAnimalView, buildRanger, type AnimalView } from './world/animalModels';
import { walkHeight, terrainHeight } from './world/terrain';
import { World, type Weather } from './world/world';
import { Crowd } from './world/crowd';

export type Mode = 'adventure' | 'explore' | 'build' | 'rescue' | 'kids';
type View = 'third' | 'first' | 'photo' | 'build' | 'follow' | 'animal';
type Interactable =
  | { kind: 'animal'; id: string; d: number }
  | { kind: 'fixture'; id: string; zone: ZoneId; d: number }
  | { kind: 'store'; d: number }
  | { kind: 'dung'; idx: number; d: number }
  | { kind: 'jeep'; d: number };

interface AnimalEntry { s: AnimalState; v: AnimalView; acc: number; }
interface Dung { zone: ZoneId; x: number; z: number; mesh: Mesh; }

const NAMES: Record<string, string[]> = {
  elephant: ['Tembo', 'Nala', 'Kibo', 'Ammini'], giraffe: ['Twiga', 'Zuri', 'Jabari', 'Lofty'], zebra: ['Punda', 'Milia', 'Zola', 'Kito', 'Imani', 'Dash'],
  rhino: ['Faru', 'Duma'], lion: ['Simba', 'Asali', 'Kesi'], goat: ['Billy', 'Mittu', 'Chakki', 'Unni'], sheep: ['Woolly', 'Pinky', 'Daisy', 'Mallu'],
  rabbit: ['Thumper', 'Mollu', 'Kunju', 'Pinku', 'Cotton'], duck: ['Quacky', 'Thara', 'Puddle', 'Kuku', 'Dolly'],
};
const INTERACT_R: Record<string, number> = { elephant: 4.6, rhino: 4, giraffe: 3.6, zebra: 3.2, lion: 3, goat: 2.6, sheep: 2.6, rabbit: 2.2, duck: 2.2 };
const SPAWNS: Array<[string, ZoneId, number, number, number]> = [
  ['elephant', 'safari', 3, 92, 52], ['giraffe', 'safari', 3, 140, 138], ['zebra', 'safari', 6, 80, 104], ['rhino', 'safari', 2, 160, 62],
  ['lion', 'lions', 3, -128, 112], ['goat', 'farm', 4, -118, -86], ['sheep', 'farm', 4, -150, -108], ['rabbit', 'farm', 5, -95, -66], ['duck', 'farm', 5, -105, -118],
];
/** Golden hour behind the main menu, as in the concept art. */
const MENU_HOUR = 18.95;
const WALK = 4.2;
const RUN = 8.5;
const PLAYER_R = 0.45;
/** How far beyond an animal's body edge the ranger can reach (animals keep moving). */
const ANIMAL_REACH = 2.2;
/** Metres of extra cost for a target directly behind the ranger (half for one to the side). */
const FACING_PENALTY = 2;
const REFILL_BELOW = 90;
const FIXTURE_PRIORITY = 3;

export class Game {
  readonly scene: Scene;
  readonly camera: FreeCamera;
  readonly world: World;
  private readonly crowd: Crowd;
  readonly input: Input;
  readonly audio = new AudioSys();
  readonly hud: Hud;
  readonly build: BuildSystem;
  readonly jeep: Jeep;
  readonly quality: Quality;
  settings: Settings;
  private ranger: ReturnType<typeof buildRanger>;
  readonly animals = new Map<string, AnimalEntry>();
  readonly sources = new Map<ZoneId, Source[]>();
  private dung: Dung[] = [];
  readonly player = { x: SPAWN.x, z: SPAWN.z, y: 0, heading: 0, yaw: 0, pitch: 0.25, speed: 0 };
  private camDist = 6.5;
  view: View = 'third';
  inVehicle = false;
  private followId: string | null = null;
  private controlledId: string | null = null;
  minutes = 15 * 60;
  private weatherLeft = 240;
  economy: Economy = newEconomy();
  inventory: Partial<Record<ItemId, number>> = {};
  missions: MissionProgress[] = newProgress();
  stats = { xp: 0, photos: 0, fed: 0, achievements: [] as string[] };
  mode: Mode = 'adventure';
  started = false;
  private paused = false;
  private reached = new Set<string>();
  readonly photos: string[] = [];
  private marker: Mesh;
  private focusInteract: Interactable | null = null;
  private fps = 60;
  private dynScale: number;
  private resolutionTimer = 0;
  private hudTimer = 0;
  private autosaveTimer = 0;
  private staffTimer = 0;
  private dungTimer = 0;
  private sessionSeconds = 0;
  private buildCam = { x: 0, z: -90, dist: 70, yaw: 0 };
  private buildErr: string | null = null;
  private menuAngle = 0;
  private herds = new Map<string, AnimalState[]>();
  private warnedSpeed = 0;
  private photoFov = 0.9;
  private vehicleCamYaw = 0;
  private driven = 0;

  constructor(readonly engine: AbstractEngine, readonly canvas: HTMLCanvasElement, uiHost: HTMLElement) {
    this.settings = loadSettings();
    setLang(this.settings.lang);
    this.quality = QUALITY[this.settings.quality];
    this.dynScale = this.quality.scaling;
    engine.setHardwareScalingLevel(this.quality.scaling);
    this.scene = new Scene(engine);
    this.scene.skipPointerMovePicking = true;
    this.camera = new FreeCamera('cam', new Vector3(0, 10, -200), this.scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 2000;
    this.camera.fov = 0.9;
    this.camera.inputs.clear();
    this.world = new World(this.scene, this.quality);
    this.crowd = new Crowd(this.scene, this.quality);
    this.input = new Input(canvas);
    this.hud = new Hud(uiHost);
    this.hud.onSelectItem = (): void => undefined;
    this.ranger = buildRanger(this.scene);
    this.ranger.meshes.forEach((m) => this.world.addCaster(m));
    this.jeep = new Jeep(this.scene, JEEP_SPAWN);
    this.jeep.meshes.forEach((m) => this.world.addCaster(m));
    this.world.colliders.circles.push({ x: 0, z: 0, r: 0, tag: 'jeep' });
    this.marker = MeshBuilder.CreateTorus('marker', { diameter: 2, thickness: 0.12, tessellation: 32 }, this.scene);
    const mm = new StandardMaterial('markerM', this.scene);
    mm.emissiveColor = new Color3(1, 0.79, 0.16);
    mm.disableLighting = true;
    this.marker.material = mm;
    this.marker.isPickable = false;
    this.marker.setEnabled(false);
    this.build = new BuildSystem(this.scene, this.world, {
      canAfford: (c) => this.economy.sandbox || this.economy.money >= c,
      charge: (c) => { this.economy = spend(this.economy, c) ?? this.economy; },
      refund: (c) => { if (!this.economy.sandbox) this.economy = { ...this.economy, money: this.economy.money + c }; },
      onPlaced: (item, byUser) => this.onBuildPlaced(item, byUser),
      onRemoved: (item) => this.onBuildRemoved(item),
    });
    this.resetSources();
    this.populate();
    if (this.isTouch()) mountTouchControls(this.input, uiHost, canvas);
    this.setupPointer();
    this.audio.setVolume(this.settings.volume);
    this.audio.narration = this.settings.narration;
    document.body.classList.toggle('touch-ui', this.isTouch());
  }

  isTouch(): boolean { return new URLSearchParams(location.search).has('touch') || matchMedia('(pointer: coarse)').matches; }

  // ------------------------------------------------------------ setup
  private resetSources(): void {
    this.sources.clear();
    const add = (zone: ZoneId, s: Source): void => { this.sources.set(zone, [...(this.sources.get(zone) ?? []), s]); };
    FIXTURES.forEach((f) => add(f.zone, { id: f.id, kind: f.kind === 'trough' ? 'water' : 'food', x: f.x, z: f.z, amount: f.kind === 'trough' ? 100 : 60, foods: f.foods }));
    PONDS.forEach((p) => [0, 1, 2, 3].forEach((k) => add(p.zone, { id: `${p.id}-${k}`, kind: 'water', natural: true, amount: 100, x: p.x + Math.cos(k * 1.57 + 0.4) * (p.r + 1.5), z: p.z + Math.sin(k * 1.57 + 0.4) * (p.r + 1.5) })));
  }

  private populate(): void {
    this.animals.forEach((e) => e.v.dispose());
    this.animals.clear();
    const rng = Math.random;
    for (const [species, zone, n, cx, cz] of SPAWNS) {
      for (let i = 0; i < n; i++) {
        const p = clampTo(ZONES[zone].rect, { x: cx + (rng() - 0.5) * 22, z: cz + (rng() - 0.5) * 22 });
        const sex = i % 2 === 1 || (i === 0 && species === 'lion') ? 'M' : 'F';
        this.addAnimal(createAnimal(species, p.x, p.z, rng, { name: NAMES[species][i % NAMES[species].length], sex }));
      }
    }
    this.addAnimal(createAnimal('elephant', 116, -128, rng, {
      home: 'rescue', name: 'Asha', sex: 'F', ageDays: 1.2, injured: true, health: 38, hunger: 30, thirst: 60, boldness: 0.2,
    }));
  }

  addAnimal(s: AnimalState): AnimalEntry {
    const v = buildAnimalView(this.scene, s);
    v.meshes.forEach((m) => this.world.addCaster(m));
    const e = { s, v, acc: 0 };
    this.animals.set(s.id, e);
    void tryUpgradeModel(this.scene, s, v, this.world.addCaster);
    return e;
  }

  private simWorld(): SimWorld {
    const night = this.hours() < 6 || this.hours() >= 19.5;
    const raining = this.world.weather === 'rain' || this.world.weather === 'storm';
    const jeepLoud = Math.abs(this.jeep.state.speed) > 3;
    const jeepPos = jeepLoud ? { x: this.jeep.state.x, z: this.jeep.state.z } : null;
    const pp = this.inVehicle ? jeepPos : { x: this.player.x, z: this.player.z };
    return {
      habitat: (z) => ZONES[z].rect,
      sources: (z) => this.sources.get(z) ?? [],
      herdmates: (a) => (this.herds.get(`${a.species}|${a.home}`) ?? []).filter((b) => b !== a),
      shelter: (z) => SHELTERS[z] ?? null,
      playerPos: () => (this.view === 'animal' ? null : pp),
      isNight: () => night,
      raining: () => raining,
      cleanliness: (z) => Math.max(0, 100 - this.dung.filter((d) => d.zone === z).length * 7),
    };
  }

  private setupPointer(): void {
    this.scene.onPointerObservable.add((pi) => {
      if (!this.started || this.paused) return;
      if (pi.type === PointerEventTypes.POINTERDOWN && (pi.event as PointerEvent).pointerType === 'mouse' && ['third', 'first', 'follow', 'animal'].includes(this.view) && !this.hud.modalOpen()) {
        void this.input.requestLock();
      }
      if (this.view === 'photo' && pi.type === PointerEventTypes.POINTERTAP) this.takePhoto();
      if (this.view !== 'build') return;
      if (pi.type === PointerEventTypes.POINTERMOVE) {
        const hit = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m === this.world.terrain);
        this.buildErr = this.build.updateGhost(hit?.pickedPoint?.x ?? null, hit?.pickedPoint?.z ?? null);
        this.hud.buildStatus(this.buildErr);
      }
      if (pi.type === PointerEventTypes.POINTERTAP && (pi.event as PointerEvent).button === 0) this.buildClick();
    });
  }

  // ------------------------------------------------------------ menu / modes
  async showMainMenu(): Promise<void> {
    this.started = false;
    this.paused = false;
    this.input.releaseLock();
    this.hud.closeModal();
    this.hud.hideBuildBar();
    this.hud.photoMode(false);
    document.body.classList.remove('kids');
    const slots = await listSlots();
    this.hud.showMenu({
      continueGame: () => void this.continueGame(),
      newAdventure: () => this.startNew('adventure'),
      buildZoo: () => this.startNew('build'),
      explore: () => this.startNew('explore'),
      rescue: () => this.startNew('rescue'),
      kids: () => this.startNew('kids'),
      encyclopedia: () => this.hud.encyclopedia(getLang(), (s) => this.audio.speak(s, 'en')),
      settings: () => this.openSettings(),
    }, slots.length > 0);
  }

  startNew(mode: Mode): void {
    this.audio.start();
    this.mode = mode;
    this.economy = newEconomy(mode === 'kids' || mode === 'build');
    this.inventory = mode === 'rescue' ? { medkit: 1, milk: 2 } : { hay: 3, greens: 2 };
    if (mode === 'kids') this.inventory = { hay: 10, greens: 10, pellets: 10, browse: 5, milk: 3 };
    this.missions = newProgress();
    this.stats = { xp: 0, photos: 0, fed: 0, achievements: [] };
    this.minutes = 15 * 60;
    this.world.weather = 'clear';
    this.weatherLeft = 240;
    this.reached.clear();
    this.dung.forEach((d) => d.mesh.dispose());
    this.dung = [];
    this.build.restore([]);
    this.resetSources();
    this.populate();
    [[-120, -100], [-135, -75], [-150, -125]].forEach(([x, z]) => this.addDung('farm', x, z));
    this.inVehicle = false;
    this.jeep.state = { ...JEEP_SPAWN, speed: 0 };
    this.jeep.occupied = false;
    const spawnAt: Record<Mode, { x: number; z: number; yaw: number }> = {
      adventure: { x: SPAWN.x, z: SPAWN.z, yaw: 0 }, explore: { x: SPAWN.x, z: SPAWN.z, yaw: 0 }, build: { x: -10, z: -100, yaw: 0 },
      rescue: { x: POI.store.x + 3, z: POI.store.z, yaw: Math.PI / 2 }, kids: { x: -62, z: -96, yaw: -Math.PI / 2 },
    };
    const sp = spawnAt[mode];
    Object.assign(this.player, { x: sp.x, z: sp.z, yaw: sp.yaw, heading: sp.yaw, pitch: 0.25 });
    this.beginPlay();
    if (mode === 'rescue') {
      this.missions = applyEvent(this.missions, { type: 'pickup', item: 'medkit' }).progress;
      this.hud.toast('🚑 Emergency! An injured elephant calf needs you at the Rescue Nursery.', 'mission', 5000);
    }
    if (mode === 'build') { this.enterBuild(); this.hud.toast('🔨 Sandbox build mode — unlimited funds.', 'info'); }
    if (mode === 'kids') this.hud.toast('🧒 Welcome to Kids World! Walk up to an animal and press ✋ to meet it.', 'good', 5000);
    if (mode === 'adventure') this.hud.toast('Welcome to SAARAH ZOO! Follow the orange marker on the map.', 'good', 4500);
  }

  private beginPlay(): void {
    this.started = true;
    this.paused = false;
    this.view = 'third';
    this.hud.hideMenu();
    document.body.classList.toggle('kids', this.mode === 'kids');
    this.hud.inventory(this.inventory);
    this.refreshHints();
  }

  async continueGame(): Promise<void> {
    const slots = await listSlots();
    const latest = slots.sort((a, b) => b.savedAt - a.savedAt)[0];
    if (latest) await this.loadGame(latest.slot);
  }

  // ------------------------------------------------------------ frame
  update(dtRaw: number): void {
    const dt = Math.min(0.1, dtRaw);
    this.fps = this.fps * 0.95 + (1 / Math.max(1e-3, dtRaw)) * 0.05;
    if (!this.started) { this.menuFrame(dt); this.input.endFrame(); return; }
    this.handleGlobalInput();
    if (this.paused) { this.input.endFrame(); return; }
    const gameMinutes = dt * this.settings.timeScale;
    this.minutes += gameMinutes;
    this.sessionSeconds += dt;
    this.updateWeather(gameMinutes);
    const viewUpdate: Record<View, (d: number) => void> = {
      third: (d) => (this.inVehicle ? this.driveFrame(d) : this.walkFrame(d)),
      first: (d) => (this.inVehicle ? this.driveFrame(d) : this.walkFrame(d)),
      photo: (d) => this.photoFrame(d),
      build: (d) => this.buildFrame(d),
      follow: (d) => this.followFrame(d),
      animal: (d) => this.animalFrame(d),
    };
    viewUpdate[this.view](dt);
    this.simulate(dt, gameMinutes);
    this.crowd.update(dt, this.economy, this.camera.position, true);
    this.findInteractable();
    const focus = this.inVehicle ? this.jeep.root.position : new Vector3(this.player.x, this.player.y, this.player.z);
    const { daylight } = this.world.update(dt, this.hours(), focus);
    if (this.world.lightningFlashed()) this.audio.thunder();
    this.updateAudio(dt, daylight);
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) { this.hudTimer = 0.12; this.updateHud(); }
    this.dynamicResolution(dt);
    this.autosaveTimer += dt;
    if (this.autosaveTimer > 180) { this.autosaveTimer = 0; void this.save('auto', true); }
    if (this.settings.parentalMinutes > 0 && this.sessionSeconds > this.settings.parentalMinutes * 60) {
      this.sessionSeconds = 0;
      this.paused = true;
      this.hud.modal(`<h2>⏰ Time for a break!</h2><p>You've been playing for ${this.settings.parentalMinutes} minutes. Stretch, drink some water and come back later. 🐘</p><div class="actions"><button data-testid="break-ok" id="break-ok">OK</button></div>`);
      document.querySelector('#modal')?.classList.remove('hidden');
      document.querySelector('#break-ok')?.addEventListener('click', () => { this.hud.closeModal(); this.paused = false; });
    }
    this.input.endFrame();
  }

  hours(): number { return (this.minutes / 60) % 24; }
  day(): number { return Math.floor(this.minutes / 1440) + 1; }

  private menuFrame(dt: number): void {
    this.menuAngle += dt * 0.04;
    const c = new Vector3(POI.wateringHole.x, 4, POI.wateringHole.z);
    this.camera.position.set(c.x + Math.cos(this.menuAngle) * 55, terrainHeight(c.x, c.z) + 14, c.z + Math.sin(this.menuAngle) * 55 - 10);
    this.camera.setTarget(c);
    this.simulate(dt, dt);
    this.crowd.update(dt, this.economy, this.camera.position, false);
    this.world.update(dt, MENU_HOUR, c);
  }

  private handleGlobalInput(): void {
    const I = this.input;
    if (I.took('menu')) {
      if (this.hud.modalOpen()) { this.hud.closeModal(); this.paused = false; return; }
      if (this.view === 'photo') { this.exitPhoto(); return; }
      if (this.view === 'build') { this.exitBuild(); return; }
      if (this.view === 'follow' || this.view === 'animal') { this.exitAnimalViews(); return; }
      void this.openPause();
      return;
    }
    if (this.paused || this.hud.modalOpen()) return;
    if (I.took('help')) this.openHelp();
    if (I.took('build') && this.mode !== 'kids' && !this.inVehicle) { if (this.view === 'build') this.exitBuild(); else this.enterBuild(); }
    if (this.view === 'build') return;
    if (I.took('photo')) { if (this.view === 'photo') this.exitPhoto(); else this.enterPhoto(); }
    if (I.took('camera') && (this.view === 'third' || this.view === 'first')) { this.view = this.view === 'third' ? 'first' : 'third'; this.refreshHints(); }
    if (I.took('vehicle')) this.toggleVehicle();
    if (I.took('manager') && this.mode !== 'kids') this.openManager();
    if (I.took('quiz')) this.openQuiz();
    if (I.took('interact')) this.interact();
    if (I.took('shutter') && this.view === 'photo') this.takePhoto();
    const items = (Object.keys(ITEMS) as ItemId[]).filter((k) => (this.inventory[k] ?? 0) > 0);
    items.forEach((k, i) => {
      if (I.isDown(`Digit${i + 1}`)) { this.hud.selectedItem = k; this.hud.inventory(this.inventory); }
    });
  }

  // ------------------------------------------------------------ movement & cameras
  private lookDelta(dt: number): void {
    const sens = 0.0024 * this.settings.sensitivity;
    const kl = this.input.keyLook();
    this.player.yaw += this.input.lookDX * sens + kl.x * dt * 1.8;
    this.player.pitch += (this.input.lookDY * sens + kl.y * dt * 1.2) * (this.settings.invertY ? -1 : 1);
    const [lo, hi] = this.view === 'first' ? [-1.2, 1.2] : [-0.35, 1.15];
    this.player.pitch = Math.max(lo, Math.min(hi, this.player.pitch));
  }

  private walkFrame(dt: number): void {
    this.lookDelta(dt);
    if (this.input.wheel) this.camDist = Math.max(2.5, Math.min(16, this.camDist + this.input.wheel * 0.8));
    const mv = this.input.move();
    const speed = (this.input.running() && this.mode !== 'kids' ? RUN : WALK) * Math.min(1, Math.hypot(mv.x, mv.y));
    const p = this.player;
    if (speed > 0.01) {
      const ang = p.yaw + Math.atan2(mv.x, mv.y);
      const next = { x: p.x + Math.sin(ang) * speed * dt, z: p.z + Math.cos(ang) * speed * dt };
      this.world.colliders.circles[this.jeepCircle()] = { x: this.jeep.state.x, z: this.jeep.state.z, r: 1.9, tag: 'jeep' };
      this.world.colliders.resolve(next, PLAYER_R);
      p.x = next.x; p.z = next.z;
      const diff = Math.atan2(Math.sin(ang - p.heading), Math.cos(ang - p.heading));
      p.heading += diff * Math.min(1, dt * 10);
    }
    if (this.view === 'first') p.heading = p.yaw;
    p.speed = speed;
    const ground = walkHeight(p.x, p.z);
    p.y += (ground - p.y) * Math.min(1, dt * 15);
    this.ranger.root.setEnabled(this.view === 'third');
    this.ranger.root.position.set(p.x, p.y, p.z);
    this.ranger.root.rotation.y = p.heading;
    this.ranger.animate(speed, dt);
    this.placeCamera(new Vector3(p.x, p.y + 1.62, p.z), this.view === 'first' ? 0 : this.camDist);
    this.checkPlaces(p.x, p.z);
  }

  private jeepCircle(): number { return this.world.colliders.circles.findIndex((c) => c.tag === 'jeep'); }

  private placeCamera(eye: Vector3, dist: number): void {
    const p = this.player;
    const fwd = new Vector3(Math.sin(p.yaw) * Math.cos(p.pitch), -Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch));
    if (dist <= 0) {
      this.camera.position.copyFrom(eye);
      this.camera.setTarget(eye.add(fwd));
      return;
    }
    const pos = eye.subtract(fwd.scale(dist));
    pos.y = Math.max(pos.y, walkHeight(pos.x, pos.z) + 0.5);
    this.camera.position.copyFrom(pos);
    this.camera.setTarget(eye);
  }

  private driveFrame(dt: number): void {
    const mv = this.input.move();
    this.world.colliders.circles[this.jeepCircle()] = { x: 0, z: 9999, r: 0, tag: 'jeep' };
    const before = { x: this.jeep.state.x, z: this.jeep.state.z };
    const { bumped } = this.jeep.update(dt, mv, this.world.colliders, this.hours() > 6 && this.hours() < 19 ? 1 : 0);
    this.driven += Math.hypot(this.jeep.state.x - before.x, this.jeep.state.z - before.z);
    if (this.driven > 1000) this.unlock('safari-driver', '🚙 Safari Driver — 1 km driven!');
    if (bumped) this.audio.ui('error');
    const s = this.jeep.state;
    this.player.x = s.x; this.player.z = s.z;
    this.player.y = this.jeep.root.position.y;
    this.lookDelta(dt);
    this.vehicleCamYaw += (s.heading - this.vehicleCamYaw) * Math.min(1, dt * 2.5);
    if (this.view === 'first') {
      const seat = this.jeep.seatPosition();
      // Driver's view: the mouse/arrows turn the head relative to the jeep's heading.
      const yaw = s.heading + this.player.yaw;
      const fwd = new Vector3(Math.sin(yaw), -Math.sin(this.player.pitch) * 0.5, Math.cos(yaw));
      this.camera.position.copyFrom(seat.add(new Vector3(Math.sin(s.heading) * 0.2, 0, Math.cos(s.heading) * 0.2)));
      this.camera.setTarget(this.camera.position.add(fwd));
    } else {
      const yaw = this.vehicleCamYaw + this.player.yaw * 0.35;
      const target = this.jeep.root.position.add(new Vector3(0, 2.2, 0));
      const pos = target.add(new Vector3(-Math.sin(yaw) * 10, 3.2 + this.player.pitch * 5, -Math.cos(yaw) * 10));
      pos.y = Math.max(pos.y, terrainHeight(pos.x, pos.z) + 1);
      this.camera.position = Vector3.Lerp(this.camera.position, pos, Math.min(1, dt * 6));
      this.camera.setTarget(target);
    }
    // Animals near a moving jeep: slow down and startle them.
    for (const e of this.animals.values()) {
      const d = Math.hypot(e.s.x - s.x, e.s.z - s.z);
      if (d < 3 + (INTERACT_R[e.s.species] ?? 3) * 0.4 && Math.abs(s.speed) > 2) {
        s.speed *= 0.5;
        e.s.stress = Math.min(100, e.s.stress + 25);
        if (performance.now() - this.warnedSpeed > 4000) { this.warnedSpeed = performance.now(); this.hud.toast('⚠️ Slow down near animals!', 'bad'); }
      }
    }
    this.checkPlaces(s.x, s.z);
  }

  private toggleVehicle(): void {
    if (this.view !== 'third' && this.view !== 'first') return;
    if (this.inVehicle) {
      if (Math.abs(this.jeep.state.speed) > 2) { this.hud.toast('Stop the jeep before getting out.', 'bad'); return; }
      const ex = this.jeep.exitPosition();
      this.world.colliders.circles[this.jeepCircle()] = { x: this.jeep.state.x, z: this.jeep.state.z, r: 1.9, tag: 'jeep' };
      this.world.colliders.resolve(ex, PLAYER_R);
      Object.assign(this.player, { x: ex.x, z: ex.z, yaw: this.jeep.state.heading });
      this.inVehicle = false;
      this.jeep.occupied = false;
      this.jeep.state.speed = 0;
      this.refreshHints();
      return;
    }
    if (Math.hypot(this.player.x - this.jeep.state.x, this.player.z - this.jeep.state.z) < 5) {
      this.inVehicle = true;
      this.jeep.occupied = true;
      this.ranger.root.setEnabled(false);
      this.vehicleCamYaw = this.jeep.state.heading;
      this.player.yaw = 0;
      this.emit({ type: 'enterVehicle' });
      this.audio.ui('click');
      this.refreshHints();
    }
  }

  private followFrame(dt: number): void {
    const e = this.followId ? this.animals.get(this.followId) : undefined;
    if (!e) { this.exitAnimalViews(); return; }
    this.lookDelta(dt);
    if (this.input.wheel) this.camDist = Math.max(3, Math.min(30, this.camDist + this.input.wheel));
    this.player.yaw += dt * 0.15;
    const h = terrainHeight(e.s.x, e.s.z) + 1.5 * bodyScale(e.s) + (e.s.species === 'giraffe' ? 2 : 0);
    const save = { x: this.player.x, z: this.player.z };
    this.placeCamera(new Vector3(e.s.x, h, e.s.z), this.camDist + 4);
    Object.assign(this.player, save);
  }

  private animalFrame(dt: number): void {
    const e = this.controlledId ? this.animals.get(this.controlledId) : undefined;
    if (!e) { this.exitAnimalViews(); return; }
    this.lookDelta(dt);
    const def = SPECIES[e.s.species];
    const mv = this.input.move();
    const sp = (this.input.running() ? def.run * 0.8 : def.walk * 1.5) * Math.min(1, Math.hypot(mv.x, mv.y));
    if (sp > 0.01) {
      const ang = this.player.yaw + Math.atan2(mv.x, mv.y);
      const next = clampTo(ZONES[e.s.home].rect, { x: e.s.x + Math.sin(ang) * sp * dt, z: e.s.z + Math.cos(ang) * sp * dt }, 1);
      e.s.x = next.x; e.s.z = next.z;
      e.s.heading = ang;
    }
    e.s.speed = sp;
    // Graze/drink by standing still near food or water
    e.s.action = sp > 0.01 ? 'wander' : 'graze';
    const eye = { elephant: 2.9, giraffe: 4.8, zebra: 1.6, rhino: 1.6, lion: 1.1, goat: 0.8, sheep: 0.8, rabbit: 0.3, duck: 0.35 }[e.s.species] ?? 1.2;
    const y = terrainHeight(e.s.x, e.s.z) + eye * bodyScale(e.s);
    this.placeCamera(new Vector3(e.s.x, y, e.s.z), e.s.species === 'rabbit' || e.s.species === 'duck' ? 2 : 0);
    e.v.setVisible(e.s.species === 'rabbit' || e.s.species === 'duck');
  }

  private exitAnimalViews(): void {
    if (this.controlledId) {
      const e = this.animals.get(this.controlledId);
      if (e) { e.s.controlled = false; e.s.action = 'idle'; e.v.setVisible(true); }
    }
    this.controlledId = null;
    this.followId = null;
    this.view = 'third';
    this.camDist = 6.5;
    this.refreshHints();
  }

  // ------------------------------------------------------------ photo mode
  private enterPhoto(): void {
    this.view = 'photo';
    this.photoFov = 0.9;
    this.hud.photoMode(true);
    // From the jeep, hide the vehicle so neither bonnet nor canopy blocks the shot.
    if (this.inVehicle) this.jeep.root.setEnabled(false);
    this.input.releaseLock();
  }
  private exitPhoto(): void {
    this.camera.fov = 0.9;
    this.view = 'third';
    this.hud.photoMode(false);
    this.jeep.root.setEnabled(true);
  }
  private photoFrame(dt: number): void {
    this.lookDelta(dt);
    if (this.input.wheel) this.photoFov = Math.max(0.2, Math.min(1.1, this.photoFov + this.input.wheel * 0.05));
    this.camera.fov += (this.photoFov - this.camera.fov) * Math.min(1, dt * 8);
    // In the jeep the photographer stands up through the roof hatch, clear of the bonnet.
    const base = this.inVehicle ? this.jeep.seatPosition().add(new Vector3(0, 0.9, 0)) : new Vector3(this.player.x, this.player.y + 1.62, this.player.z);
    const p = this.player;
    const fwd = new Vector3(Math.sin(p.yaw) * Math.cos(p.pitch), -Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch));
    this.camera.position.copyFrom(base);
    this.camera.setTarget(base.add(fwd));
    this.ranger.root.setEnabled(false);
  }

  /** Which species are actually framed in the shot right now. */
  speciesInView(): string[] {
    const eng = this.engine;
    const w = eng.getRenderWidth();
    const h = eng.getRenderHeight();
    const vm = this.scene.getTransformMatrix();
    const out = new Set<string>();
    for (const e of this.animals.values()) {
      const d = Vector3.Distance(this.camera.position, new Vector3(e.s.x, this.camera.position.y, e.s.z));
      if (d > 90 * (0.9 / this.camera.fov) || !e.v.root.isEnabled()) continue;
      const p = Vector3.Project(new Vector3(e.s.x, terrainHeight(e.s.x, e.s.z) + 1.2 * bodyScale(e.s), e.s.z), Matrix.Identity(), vm, this.camera.viewport.toGlobal(w, h));
      if (p.z > 0 && p.z < 1 && p.x > w * 0.08 && p.x < w * 0.92 && p.y > h * 0.08 && p.y < h * 0.92) out.add(e.s.species);
    }
    return [...out];
  }

  takePhoto(): void {
    if (this.view !== 'photo') return;
    const species = this.speciesInView();
    this.audio.ui('shutter');
    this.hud.flash();
    CreateScreenshotUsingRenderTarget(this.engine, this.camera, { width: 640, height: 360 }, (data) => { this.photos.unshift(data); if (this.photos.length > 24) this.photos.pop(); });
    this.stats.photos += 1;
    this.emit({ type: 'photo', species });
    this.unlock('first-photo', '📷 Wildlife Photographer — first photo!');
    this.hud.toast(species.length ? `📷 Photo saved: ${species.map((s) => SPECIES_ICON[s]).join(' ')} ${species.map((s) => SPECIES[s].name).join(', ')}` : '📷 Photo saved (no animals in frame)', species.length ? 'good' : 'info');
  }

  // ------------------------------------------------------------ build mode
  private enterBuild(): void {
    this.view = 'build';
    this.input.releaseLock();
    this.buildCam = { x: this.player.x, z: this.player.z + 20, dist: 70, yaw: 0 };
    this.ranger.root.setEnabled(true);
    this.renderBuildBar();
    this.refreshHints();
  }
  private exitBuild(): void {
    this.build.hideGhost();
    this.build.deleteMode = false;
    this.hud.hideBuildBar();
    this.view = 'third';
    this.refreshHints();
  }
  private renderBuildBar(): void {
    this.hud.buildBar(this.build.selected, this.build.deleteMode, (k) => {
      const tools: Record<string, () => void> = {
        delete: () => { this.build.deleteMode = !this.build.deleteMode; },
        undo: () => { if (this.build.undo()) this.audio.ui('click'); },
        redo: () => { if (this.build.redo()) this.audio.ui('click'); },
        exit: () => this.exitBuild(),
      };
      if (tools[k]) tools[k]();
      else { this.build.selected = k as BuildKind; this.build.deleteMode = false; }
      if (this.view === 'build') this.renderBuildBar();
    }, this.buildErr);
  }
  private buildFrame(dt: number): void {
    const I = this.input;
    const c = this.buildCam;
    const mv = I.move();
    const pan = c.dist * 0.9 * dt;
    c.x += (Math.cos(c.yaw) * mv.x + Math.sin(c.yaw) * mv.y) * pan;
    c.z += (-Math.sin(c.yaw) * mv.x + Math.cos(c.yaw) * mv.y) * pan;
    c.yaw += I.keyLook().x * dt * 1.2;
    if (I.wheel) c.dist = Math.max(15, Math.min(160, c.dist + I.wheel * 5));
    if (I.took('rotate')) { this.build.rot = (this.build.rot + Math.PI / 4) % (Math.PI * 2); }
    if (I.took('delete')) { this.build.deleteMode = !this.build.deleteMode; this.renderBuildBar(); }
    if (I.took('undo') && this.build.undo()) { this.audio.ui('click'); this.hud.toast('↶ Undo', 'info', 900); }
    if (I.took('redo') && this.build.redo()) { this.audio.ui('click'); this.hud.toast('↷ Redo', 'info', 900); }
    const target = new Vector3(c.x, terrainHeight(c.x, c.z), c.z);
    this.camera.position.set(c.x - Math.sin(c.yaw) * c.dist * 0.6, target.y + c.dist, c.z - Math.cos(c.yaw) * c.dist * 0.6);
    this.camera.setTarget(target);
  }
  private buildClick(): void {
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
    if (this.build.deleteMode) {
      let id = pick?.pickedMesh?.metadata?.buildId as string | undefined;
      if (!id && pick?.pickedPoint) {
        const pp = pick.pickedPoint;
        id = this.build.items.find((i) => Math.hypot(i.x - pp.x, i.z - pp.z) < 2.5)?.id;
      }
      if (id && this.build.remove(id)) { this.audio.ui('click'); this.hud.toast('🗑️ Removed (50% refund)', 'info', 1200); }
      return;
    }
    const tp = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m === this.world.terrain);
    if (!tp?.pickedPoint) return;
    const r = this.build.place(this.build.selected, tp.pickedPoint.x, tp.pickedPoint.z, this.build.rot);
    if (typeof r === 'string') { this.audio.ui('error'); this.hud.toast(`⚠️ ${r}`, 'bad', 1500); return; }
    this.audio.ui('click');
  }
  /** Programmatic placement (used by the e2e harness and the Kids tutorial). */
  placeBuild(kind: BuildKind, x: number, z: number): string | BuildItem { return this.build.place(kind, x, z, this.build.rot); }

  private onBuildPlaced(item: BuildItem, byUser: boolean): void {
    const zone = zoneAt(item.x, item.z) ?? 'hub';
    if (item.kind === 'trough' || item.kind === 'feeder') {
      const src: Source = { id: item.id, kind: item.kind === 'trough' ? 'water' : 'food', x: item.x, z: item.z, amount: item.kind === 'trough' ? 100 : 0, foods: item.kind === 'feeder' ? this.zoneFoods(zone) : undefined };
      this.sources.set(zone, [...(this.sources.get(zone) ?? []), src]);
      this.world.setFixtureLevel(item.id, src.amount);
    }
    if (byUser) {
      this.emit({ type: 'build', kind: item.kind, zone });
      this.unlock('first-build', '🔨 Park Architect — first construction!');
    }
  }
  private onBuildRemoved(item: BuildItem): void {
    this.sources.forEach((list, z) => this.sources.set(z, list.filter((s) => s.id !== item.id)));
  }
  private zoneFoods(zone: ZoneId): FoodId[] {
    const foods: Record<ZoneId, FoodId[]> = { safari: ['hay'], lions: ['meat'], farm: ['hay', 'greens'], rescue: ['hay'], hub: ['hay'] };
    return foods[zone];
  }

  // ------------------------------------------------------------ simulation
  private simulate(dt: number, gameMinutes: number): void {
    this.herds.clear();
    for (const e of this.animals.values()) {
      const k = `${e.s.species}|${e.s.home}`;
      const list = this.herds.get(k);
      if (list) list.push(e.s); else this.herds.set(k, [e.s]);
    }
    const world = this.simWorld();
    const cam = this.camera.position;
    const events: SimEvent[] = [];
    const drawDist = this.quality.animalDrawDistance;
    for (const e of this.animals.values()) {
      const d = Math.hypot(e.s.x - cam.x, e.s.z - cam.z);
      const near = d < 90;
      e.acc += dt;
      // Distant animals tick at 2 Hz with accumulated time (accelerated far simulation).
      if (near || e.acc >= 0.5) {
        const step = e.acc;
        events.push(...tickAnimal(e.s, world, gameMinutes * (step / Math.max(dt, 1e-4)), step, Math.random));
        e.acc = 0;
      }
      const visible = d < drawDist || e.s.controlled;
      if (!(this.view === 'animal' && e.s.controlled && e.s.species !== 'rabbit' && e.s.species !== 'duck')) e.v.setVisible(visible);
      if (visible) {
        e.v.root.position.set(e.s.x, terrainHeight(e.s.x, e.s.z), e.s.z);
        e.v.root.rotation.y = e.s.heading;
        e.v.update(e.s, dt);
      }
      if (near && Math.random() < dt * 0.012) this.audio.call(SPECIES[e.s.species].call, { x: e.s.x, y: 1.5, z: e.s.z }, bodyScale(e.s));
    }
    events.forEach((ev) => this.onSimEvent(ev));
    this.sources.forEach((list) => list.forEach((s) => { if (!s.natural) this.world.setFixtureLevel(s.id, s.amount); }));
    if (!this.started) return;
    this.dungTimer += gameMinutes;
    if (this.dungTimer > 30) {
      this.dungTimer = 0;
      (['safari', 'lions', 'farm', 'rescue'] as ZoneId[]).forEach((zone) => {
        const pop = [...this.animals.values()].filter((e) => e.s.home === zone);
        if (pop.length && Math.random() < pop.length * 0.05 && this.dung.filter((d) => d.zone === zone).length < 10) {
          const a = pop[Math.floor(Math.random() * pop.length)].s;
          this.addDung(zone, a.x + (Math.random() - 0.5) * 2, a.z + (Math.random() - 0.5) * 2);
        }
      });
    }
    this.staffTimer += gameMinutes;
    if (this.staffTimer > 60) { this.staffTimer = 0; this.staffWork(); }
    const avg = this.avgHappiness();
    this.economy = tickEconomy(this.economy, gameMinutes, avg, this.build.facilities() + 6, this.hours());
    if (this.hours() >= 21 || this.hours() < 5) this.unlock('night-owl', '🌙 Night Owl — explored the zoo after dark.');
  }

  avgHappiness(): number {
    const all = [...this.animals.values()];
    return all.reduce((s, e) => s + e.s.happiness, 0) / Math.max(1, all.length);
  }

  private onSimEvent(ev: SimEvent): void {
    if (!this.started) return;
    if (ev.type === 'recovered') {
      const a = this.animals.get(ev.animalId)?.s;
      if (!a) return;
      this.emit({ type: 'recovered', species: a.species, animalId: a.id });
      this.hud.toast(`🎉 ${a.name} has recovered!`, 'good', 4500);
      this.audio.call(SPECIES[a.species].call, { x: a.x, y: 1.5, z: a.z }, bodyScale(a));
      return;
    }
    const mother = this.animals.get(ev.motherId)?.s;
    if (!mother) return;
    const father = ev.fatherId ? this.animals.get(ev.fatherId)?.s ?? null : null;
    const baby = createAnimal(mother.species, mother.x + 1, mother.z + 1, Math.random, {
      home: mother.home, ageDays: 0, motherId: mother.id, fatherId: father?.id ?? null, genes: inheritGenes(mother.genes, father?.genes ?? null, Math.random),
      name: `${mother.name} Jr`, hunger: 80, thirst: 80, energy: 80,
    });
    this.addAnimal(baby);
    this.hud.toast(`🍼 A baby ${SPECIES[mother.species].name.toLowerCase()} was born to ${mother.name}!`, 'good', 5000);
    this.unlock('first-birth', '🍼 New Life — your first zoo birth!');
  }

  addDung(zone: ZoneId, x: number, z: number): void {
    const p = clampTo(ZONES[zone].rect, { x, z }, 2);
    this.dung.push({ zone, x: p.x, z: p.z, mesh: this.world.makeDung(p.x, p.z) });
  }

  private staffWork(): void {
    const st = this.economy.staff;
    const all = [...this.sources.values()].flat();
    for (let i = 0; i < st.keepers; i++) {
      const low = all.filter((s) => !s.natural && s.amount < 50).sort((a, b) => a.amount - b.amount)[0];
      if (!low) break;
      low.amount = Math.min(100, low.amount + 40);
      if (!this.economy.sandbox) this.economy = { ...this.economy, money: this.economy.money - 8 };
    }
    for (let i = 0; i < st.cleaners * 2; i++) {
      const d = this.dung.shift();
      if (!d) break;
      d.mesh.dispose();
    }
    if (st.vets > 0) this.animals.forEach((e) => { if (!e.s.injured && e.s.health < 80) e.s.health = Math.min(100, e.s.health + 4 * st.vets); });
  }

  private updateWeather(gameMinutes: number): void {
    this.weatherLeft -= gameMinutes;
    if (this.weatherLeft > 0) return;
    this.weatherLeft = 180 + Math.random() * 300;
    const r = Math.random();
    const table: Array<[number, Weather]> = [[0.5, 'clear'], [0.75, 'cloudy'], [0.93, 'rain'], [1, 'storm']];
    let w = table.find(([p]) => r < p)?.[1] ?? 'clear';
    if (this.mode === 'kids' && w === 'storm') w = 'rain';
    if (w !== this.world.weather) {
      this.world.weather = w;
      const msg: Record<Weather, string> = { clear: '☀️ The sky is clearing.', cloudy: '⛅ Clouds rolling in.', rain: '🌧️ Rain! Animals will head for shelter.', storm: '⛈️ Storm warning — animals are seeking shelter.' };
      this.hud.toast(msg[w], 'info');
    }
  }

  // ------------------------------------------------------------ interaction
  private findInteractable(): void {
    this.focusInteract = null;
    if (this.view !== 'third' && this.view !== 'first') { this.hud.prompt(null); this.marker.setEnabled(false); return; }
    const px = this.player.x;
    const pz = this.player.z;
    const cands: Interactable[] = [];
    if (this.inVehicle) {
      this.hud.prompt(`<kbd>F</kbd> Leave the jeep · <kbd>W A S D</kbd> drive · <kbd>V</kbd> camera · <kbd>P</kbd> photo`);
      this.marker.setEnabled(false);
      return;
    }
    for (const e of this.animals.values()) {
      const d = Math.hypot(e.s.x - px, e.s.z - pz) - (INTERACT_R[e.s.species] ?? 3) * bodyScale(e.s);
      if (d < ANIMAL_REACH) cands.push({ kind: 'animal', id: e.s.id, d });
    }
    this.sources.forEach((list, zone) => list.forEach((s) => {
      if (s.natural) return;
      const d = Math.hypot(s.x - px, s.z - pz);
      if (d < (zone === 'lions' ? 6.5 : 4)) cands.push({ kind: 'fixture', id: s.id, zone, d: d - 0.5 });
    }));
    const ds = Math.hypot(POI.store.x - px, POI.store.z - pz);
    if (ds < 6) cands.push({ kind: 'store', d: ds - 2 });
    this.dung.forEach((g, idx) => { const d = Math.hypot(g.x - px, g.z - pz); if (d < 2.6) cands.push({ kind: 'dung', idx, d: d - 1 }); });
    const dj = Math.hypot(this.jeep.state.x - px, this.jeep.state.z - pz);
    if (dj < 5) cands.push({ kind: 'jeep', d: dj - 1.5 });
    // Prefer what the ranger is looking at: distance plus a penalty for targets off to the side or behind.
    const fx = Math.sin(this.player.yaw);
    const fz = Math.cos(this.player.yaw);
    const facingCost = (c: Interactable): number => {
      const p = this.interactPos(c);
      if (!p) return c.d;
      const len = Math.hypot(p.x - px, p.z - pz) || 1;
      return c.d + (1 - ((p.x - px) * fx + (p.z - pz) * fz) / len) * FACING_PENALTY - this.refillPriority(c);
    };
    const best = cands.map((c) => ({ c, cost: facingCost(c) })).sort((a, b) => a.cost - b.cost)[0]?.c ?? null;
    this.focusInteract = best;
    this.hud.prompt(best ? this.promptFor(best) : null);
    const pos = best ? this.interactPos(best) : null;
    this.marker.setEnabled(!!pos);
    if (pos) this.marker.position.set(pos.x, terrainHeight(pos.x, pos.z) + 0.08, pos.z);
  }

  private interactPos(i: Interactable): { x: number; z: number } | null {
    const fns: Record<Interactable['kind'], () => { x: number; z: number } | null> = {
      animal: () => { const a = this.animals.get((i as { id: string }).id)?.s; return a ? { x: a.x, z: a.z } : null; },
      fixture: () => this.findSource((i as { id: string }).id) ?? null,
      store: () => ({ x: POI.store.x, z: POI.store.z }),
      dung: () => this.dung[(i as { idx: number }).idx] ?? null,
      jeep: () => ({ x: this.jeep.state.x, z: this.jeep.state.z }),
    };
    return fns[i.kind]();
  }

  /** A feeder or trough that needs topping up and that the ranger can top up wins over animals crowding it. */
  private refillPriority(c: Interactable): number {
    if (c.kind !== 'fixture') return 0;
    const src = this.findSource(c.id);
    if (!src || src.amount >= REFILL_BELOW) return 0;
    return src.kind === 'water' || this.feederFood(src, c.zone) ? FIXTURE_PRIORITY : 0;
  }

  private findSource(id: string): Source | undefined { return [...this.sources.values()].flat().find((s) => s.id === id); }

  private promptFor(i: Interactable): string {
    const key = this.isTouch() ? '✋' : '<kbd>E</kbd>';
    const sel = this.hud.selectedItem;
    if (i.kind === 'animal') {
      const a = (this.animals.get(i.id) as AnimalEntry).s;
      const def = SPECIES[a.species];
      if (sel && sel !== 'medkit' && a.species !== 'lion') return `${key} Feed ${a.name} the ${def.name.toLowerCase()} — ${ITEM_ICON[sel]} ${ITEMS[sel].name}`;
      if (sel === 'medkit' && a.injured) return `${key} ${a.examined ? 'Treat' : 'Examine'} ${a.name}`;
      return `${key} Meet ${a.name} ${SPECIES_ICON[a.species]} <small>${def.name}${a.injured ? ' · 🤕 injured' : ''}</small>`;
    }
    if (i.kind === 'fixture') {
      const s = this.findSource(i.id) as Source;
      if (s.kind === 'water') return `${key} Refill water trough <small>(${Math.round(s.amount)}%)</small>`;
      const food = this.feederFood(s, i.zone);
      return food ? `${key} Refill feeder with ${ITEM_ICON[food]} ${ITEMS[food].name} <small>(${Math.round(s.amount)}%)</small>` : `🌾 Feeder ${Math.round(s.amount)}% — needs ${(s.foods ?? []).map((f) => ITEMS[f].name).join(' / ')} (buy at the store)`;
    }
    if (i.kind === 'store') return `${key} Open the Food &amp; Supply Store`;
    if (i.kind === 'dung') return `${key} Clean up 🧹`;
    return `<kbd>F</kbd> / ${key} Drive the safari jeep 🚙`;
  }

  /** Which held food would go into this feeder. */
  private feederFood(s: Source, zone: ZoneId): FoodId | null {
    const residents = [...this.animals.values()].filter((e) => e.s.home === zone).map((e) => SPECIES[e.s.species]);
    const ok = (f: FoodId): boolean => (s.foods ?? []).includes(f) || residents.some((d) => accepts(d, f, 'adult'));
    const sel = this.hud.selectedItem;
    if (sel && sel !== 'medkit' && sel !== 'milk' && ok(sel) && (this.inventory[sel] ?? 0) > 0) return sel;
    return (Object.keys(this.inventory) as ItemId[]).find((k): k is FoodId => k !== 'medkit' && k !== 'milk' && (this.inventory[k] ?? 0) > 0 && ok(k as FoodId)) ?? null;
  }

  interact(): void {
    const i = this.focusInteract;
    if (!i || this.inVehicle) return;
    const handlers: Record<Interactable['kind'], () => void> = {
      animal: () => this.interactAnimal((i as { id: string }).id),
      fixture: () => this.refill((i as { id: string }).id, (i as { zone: ZoneId }).zone),
      store: () => this.openShop(),
      dung: () => {
        const d = this.dung.splice((i as { idx: number }).idx, 1)[0];
        d.mesh.dispose();
        this.audio.ui('click');
        this.stats.xp += 2;
        this.emit({ type: 'clean', zone: d.zone });
        this.hud.toast('🧹 Cleaned up — the habitat is fresher!', 'good', 1500);
      },
      jeep: () => this.toggleVehicle(),
    };
    handlers[i.kind]();
  }

  private interactAnimal(id: string): void {
    const a = this.animals.get(id)?.s;
    if (!a) return;
    const sel = this.hud.selectedItem;
    if (sel === 'medkit' && a.injured) { if (a.examined) this.treat(a); else this.examine(a); return; }
    if (sel && sel !== 'medkit') { this.feed(a, sel); return; }
    this.openAnimalPanel(a);
  }

  feed(a: AnimalState, food: FoodId): void {
    const def = SPECIES[a.species];
    if (a.species === 'lion') { this.hud.toast('🦁 For everyone\'s safety, lions are fed through the feeder chute by the fence.', 'bad', 4000); return; }
    if ((this.inventory[food] ?? 0) <= 0) { this.hud.toast(`You have no ${ITEMS[food].name}. Visit the Food & Supply Store.`, 'bad'); return; }
    const r = handFeed(a, food);
    if (!r.ok) {
      this.audio.ui('error');
      if (r.reason === 'wrong-food') {
        const hint = food === 'milk' ? 'Only babies drink milk.' : `${def.dietText}.`;
        this.hud.toast(`🙅 ${def.name}s ${t('wrongFood')} ${ITEMS[food].name.toLowerCase()}. ${hint}`, 'bad', 4500);
      } else this.hud.toast(`${a.name} isn't hungry right now.`, 'info');
      return;
    }
    if (this.mode !== 'kids') this.inventory[food] = (this.inventory[food] ?? 0) - 1;
    this.hud.inventory(this.inventory);
    this.audio.call(def.call, { x: a.x, y: 1.5, z: a.z }, bodyScale(a));
    this.audio.ui('success');
    this.stats.fed += 1;
    this.stats.xp += 5;
    this.hud.toast(`😋 ${a.name} enjoyed the ${ITEMS[food].name.toLowerCase()}!`, 'good', 1800);
    if (this.mode === 'kids') this.audio.speak(`${def.name}. Yum!`, getLang());
    this.emit({ type: 'feed', species: a.species, food, animalId: a.id });
    this.unlock('first-feed', '🥕 Helping Hand — fed your first animal!');
  }

  examine(a: AnimalState): void {
    a.examined = true;
    this.audio.ui('click');
    this.hud.toast(`🩺 Examined ${a.name}: ${a.injured ? 'soft-tissue leg injury — needs cleaning and a dressing.' : 'healthy!'}`, a.injured ? 'bad' : 'good', 4000);
    this.emit({ type: 'examine', species: a.species, animalId: a.id });
  }

  treat(a: AnimalState): void {
    if (!a.injured) { this.hud.toast(`${a.name} doesn't need treatment.`, 'info'); return; }
    if (!a.examined) { this.hud.toast('Examine the animal first so you know what to treat.', 'bad'); return; }
    if ((this.inventory.medkit ?? 0) <= 0) { this.hud.toast('You need a vet kit from the store.', 'bad'); return; }
    if (a.treated) { this.hud.toast(`${a.name} is already treated and resting.`, 'info'); return; }
    a.treated = true;
    this.inventory.medkit = (this.inventory.medkit ?? 0) - 1;
    this.hud.inventory(this.inventory);
    this.audio.ui('success');
    this.hud.toast(`🩹 Leg cleaned and dressed. ${a.name} will heal with rest and milk.`, 'good', 4000);
    this.emit({ type: 'treat', species: a.species, animalId: a.id });
  }

  private refill(id: string, zone: ZoneId): void {
    const s = this.findSource(id);
    if (!s) return;
    if (s.kind === 'water') {
      s.amount = 100;
      this.audio.ui('success');
      this.hud.toast('💧 Trough refilled with fresh water.', 'good', 1500);
      this.emit({ type: 'refill', kind: 'trough', zone });
      return;
    }
    const food = this.feederFood(s, zone);
    if (!food) { this.audio.ui('error'); this.hud.toast(`This feeder needs ${(s.foods ?? []).map((f) => ITEMS[f].name).join(' or ')} — buy some at the store.`, 'bad', 3500); return; }
    if (this.mode !== 'kids') this.inventory[food] = (this.inventory[food] ?? 0) - 1;
    s.amount = Math.min(100, s.amount + 50);
    s.foods = [...new Set([...(s.foods ?? []), food])];
    this.hud.inventory(this.inventory);
    this.audio.ui('success');
    this.hud.toast(`${ITEM_ICON[food]} Feeder restocked (${Math.round(s.amount)}%).`, 'good', 1500);
    this.emit({ type: 'refill', kind: 'feeder', zone });
  }

  private openShop(): void {
    const free = this.mode === 'kids';
    this.hud.shop(this.inventory, free, (item, n) => {
      const cost = free ? 0 : ITEMS[item].cost * n;
      const after = spend(this.economy, cost);
      if (!after) { this.audio.ui('error'); this.hud.toast('Not enough money.', 'bad'); return; }
      this.economy = after;
      this.inventory[item] = (this.inventory[item] ?? 0) + n;
      this.hud.inventory(this.inventory);
      this.audio.ui('click');
      this.emit({ type: 'pickup', item });
    });
  }

  openAnimalPanel(a: AnimalState): void {
    const held = (Object.keys(this.inventory) as ItemId[]).filter((k): k is FoodId => k !== 'medkit' && (this.inventory[k] ?? 0) > 0);
    const actions = [
      ...held.map((f) => ({ id: `feed:${f}`, label: `${ITEM_ICON[f]} Feed ${ITEMS[f].name}`, enabled: a.species !== 'lion' })),
      { id: 'examine', label: '🩺 Examine', enabled: true },
      { id: 'treat', label: '🩹 Treat', enabled: a.injured && a.examined && !a.treated && (this.inventory.medkit ?? 0) > 0 },
      { id: 'follow', label: '🎥 Follow cam', enabled: true },
      { id: 'become', label: `${SPECIES_ICON[a.species]} See as ${a.name}`, enabled: true },
      { id: 'say', label: '🔊 Hear name', enabled: true },
    ];
    const mom = a.motherId ? this.animals.get(a.motherId)?.s.name : null;
    const dad = a.fatherId ? this.animals.get(a.fatherId)?.s.name : null;
    const kids = [...this.animals.values()].filter((e) => e.s.motherId === a.id || e.s.fatherId === a.id).map((e) => e.s.name);
    const family = [mom && `mother ${mom}`, dad && `father ${dad}`, kids.length ? `children: ${kids.join(', ')}` : null].filter(Boolean).join(' · ') || 'Founding member of the herd';
    this.input.releaseLock();
    this.hud.animalPanel(a, actions, (act) => {
      const [kind, arg] = act.split(':');
      const run: Record<string, () => void> = {
        feed: () => this.feed(a, arg as FoodId),
        examine: () => this.examine(a),
        treat: () => this.treat(a),
        follow: () => { this.hud.closeModal(); this.followId = a.id; this.view = 'follow'; this.camDist = 8; this.refreshHints(); },
        become: () => {
          this.hud.closeModal();
          this.controlledId = a.id;
          a.controlled = true;
          this.view = 'animal';
          this.player.yaw = a.heading;
          this.hud.toast(`You are ${a.name}! WASD to move · Shift to run · Esc to return`, 'info', 4000);
          this.refreshHints();
        },
        say: () => this.audio.speak(getLang() === 'ml' ? SPECIES[a.species].nameMl : `${a.name} the ${SPECIES[a.species].name}`, getLang()),
      };
      run[kind]?.();
      if (this.hud.modalOpen() && kind !== 'follow' && kind !== 'become') this.openAnimalPanel(a);
    }, family);
    if (this.mode === 'kids') this.audio.speak(getLang() === 'ml' ? SPECIES[a.species].nameMl : SPECIES[a.species].name, getLang());
    else this.audio.call(SPECIES[a.species].call, { x: a.x, y: 1.5, z: a.z }, bodyScale(a));
  }

  // ------------------------------------------------------------ missions & progress
  emit(e: GameEvent): void {
    const { progress, advances } = applyEvent(this.missions, e);
    this.missions = progress;
    advances.forEach((adv) => {
      const def = MISSIONS.find((m) => m.id === adv.missionId);
      if (!def) return;
      if (adv.missionDone) {
        this.audio.ui('mission');
        this.stats.xp += def.reward.xp;
        if (!this.economy.sandbox) this.economy = { ...this.economy, money: this.economy.money + def.reward.money };
        this.hud.toast(`🏆 Mission complete: ${def.title}! +$${def.reward.money} · +${def.reward.xp} XP`, 'mission', 6000);
        void this.save('auto', true);
      } else if (adv.stepDone) {
        this.audio.ui('success');
        const step = currentStep(this.missions.find((p) => p.id === def.id) as MissionProgress);
        if (step) this.hud.toast(`✔ ${def.title}: next — ${step.text}`, 'mission', 4000);
      }
    });
  }

  private checkPlaces(x: number, z: number): void {
    const places: Array<[PoiId, number]> = [['wateringHole', POI.wateringHole.r + 10], ['nursery', 25], ['lionDeck', 12], ['farm', 30]];
    places.forEach(([id, r]) => {
      const inside = Math.hypot(x - POI[id].x, z - POI[id].z) < r;
      const key = `poi:${id}`;
      if (inside && !this.reached.has(key)) { this.reached.add(key); this.emit({ type: 'reach', place: id }); }
      if (!inside && Math.hypot(x - POI[id].x, z - POI[id].z) > r + 15) this.reached.delete(key);
    });
  }

  private unlock(id: string, text: string): void {
    if (this.stats.achievements.includes(id)) return;
    this.stats.achievements.push(id);
    this.stats.xp += 25;
    this.hud.toast(`🏅 ${text}`, 'mission', 4000);
  }

  /** Where the active mission wants you to go (minimap marker). */
  missionTarget(): { x: number; z: number } | null {
    const active = this.missions.find((p) => !p.done && (this.mode !== 'rescue' || p.id === 'rescue-calf'));
    const place = active ? currentStep(active)?.place : undefined;
    if (!place) return null;
    if (place === 'jeep') return { x: this.jeep.state.x, z: this.jeep.state.z };
    const p = (POI as Record<string, { x: number; z: number }>)[place];
    return p ?? null;
  }

  // ------------------------------------------------------------ HUD & audio
  private updateHud(): void {
    const zone = zoneAt(this.player.x, this.player.z);
    const zoneLabel: Record<'en' | 'ml', (z: ZoneId) => string> = { en: (z) => ZONES[z].name, ml: (z) => ZONES[z].nameMl };
    const zoneName = zone ? zoneLabel[getLang()](zone) : 'Wild outskirts';
    this.hud.update({ economy: this.economy, hours: this.hours(), day: this.day(), weather: this.world.weather, zoneName, fps: this.fps, showFps: this.settings.showFps, avgHappiness: this.avgHappiness() });
    const focus = this.missions.find((p) => !p.done)?.id ?? null;
    this.hud.missions(this.mode === 'rescue' ? this.missions.filter((m) => m.id === 'rescue-calf') : this.missions, focus);
    this.hud.minimap({ x: this.player.x, z: this.player.z, heading: this.inVehicle ? this.jeep.state.heading : this.player.heading }, [...this.animals.values()].map((e) => e.s), this.jeep.state, this.missionTarget(), this.build.items);
    this.hud.crosshair(this.view === 'first');
  }

  refreshHints(): void {
    const touch = this.isTouch();
    const hints: Record<View, string> = {
      third: this.inVehicle ? 'W/S throttle · A/D steer · F exit · V camera · P photo' : 'WASD move · Shift run · Mouse/arrows look · E interact · F jeep · V camera · P photo · B build · M manager · N/Esc menu · F1 help',
      first: this.inVehicle ? 'W/S throttle · A/D steer · F exit · V camera' : 'WASD move · Mouse look · E interact · V third-person',
      photo: 'Wheel zoom · Click/Space shutter · P exit',
      build: 'Click place · R rotate · X delete · Ctrl+Z/Y undo/redo · WASD pan · ←/→ rotate view · B done',
      follow: 'Mouse orbit · wheel zoom · Esc exit',
      animal: 'WASD move · Shift run · Esc return to ranger',
    };
    this.hud.hints(touch ? '' : hints[this.view]);
  }

  private updateAudio(dt: number, daylight: number): void {
    const cam = this.camera;
    const fwd = cam.getForwardRay(1).direction;
    this.audio.setListener(cam.position, fwd);
    const rainLevel: Record<Weather, number> = { clear: 0, cloudy: 0, rain: 0.6, storm: 1 };
    const raining = rainLevel[this.world.weather];
    this.audio.update(dt, { daylight, raining, waterfall: { x: POI.waterfall.x, y: 3, z: POI.waterfall.z }, engineSpeed: this.inVehicle ? this.jeep.state.speed : null, muted: document.hidden });
  }

  private dynamicResolution(dt: number): void {
    if (!this.quality.dynamicResolution || document.hidden) return;
    this.resolutionTimer += dt;
    if (this.resolutionTimer < 1) return;
    this.resolutionTimer = 0;
    const target = this.isTouch() ? 30 : 55;
    const next = nextResolutionScale(this.dynScale, this.quality.scaling, this.fps, target);
    if (Math.abs(next - this.dynScale) > 0.01) {
      this.dynScale = next;
      this.engine.setHardwareScalingLevel(next);
    }
  }

  // ------------------------------------------------------------ panels
  private async openPause(): Promise<void> {
    this.paused = true;
    this.input.releaseLock();
    this.hud.onModalClose = (): void => { this.paused = false; this.hud.onModalClose = null; };
    const slots = await listSlots();
    {
      const lvl = Math.floor(Math.sqrt(this.stats.xp / 50)) + 1;
      const slotRow = (s: string): string => {
        const info = slots.find((x) => x.slot === s);
        return `<div class="slot"><b>${s === 'auto' ? 'Autosave' : `Slot ${s.slice(-1)}`}</b><span>${info ? new Date(info.savedAt).toLocaleString() : 'empty'}</span>
          ${s !== 'auto' ? `<button data-save="${s}" data-testid="save-${s}">💾 Save</button>` : ''}<button data-load="${s}" data-testid="load-${s}" ${info ? '' : 'disabled'}>📂 Load</button></div>`;
      };
      const body = this.hud.modal(`<h2>⏸ Paused</h2><p class="sub">Ranger level ${lvl} · ${this.stats.xp} XP · ${this.stats.fed} animals fed · ${this.stats.photos} photos · 🏅 ${this.stats.achievements.length}</p>
        <div class="actions"><button id="p-resume" data-testid="resume">▶ ${t('resume')}</button><button id="p-enc">📖 ${t('encyclopedia')}</button><button id="p-album">🖼️ Photo album</button><button id="p-set">⚙️ ${t('settings')}</button><button id="p-help">❓ Controls</button></div>
        <h3>Saves</h3>${['auto', 'slot1', 'slot2', 'slot3'].map(slotRow).join('')}
        <div class="actions"><button id="p-export" data-testid="export">⬇️ Export save</button><label class="filebtn">⬆️ Import save<input type="file" accept="application/json" id="p-import" data-testid="import"></label><button id="p-quit" data-testid="quit">🏠 ${t('quit')}</button></div>`);
      document.querySelector('#modal')?.classList.remove('hidden');
      body.querySelector('#p-resume')?.addEventListener('click', () => this.hud.closeModal());
      body.querySelector('#p-enc')?.addEventListener('click', () => this.hud.encyclopedia(getLang(), (s) => this.audio.speak(s, 'en')));
      body.querySelector('#p-album')?.addEventListener('click', () => this.openAlbum());
      body.querySelector('#p-set')?.addEventListener('click', () => this.openSettings());
      body.querySelector('#p-help')?.addEventListener('click', () => this.openHelp());
      body.querySelector('#p-quit')?.addEventListener('click', () => { void this.save('auto', true); void this.showMainMenu(); });
      body.querySelector('#p-export')?.addEventListener('click', () => exportSave(this.snapshot('Export')));
      body.querySelector<HTMLInputElement>('#p-import')?.addEventListener('change', (ev) => {
        const f = (ev.target as HTMLInputElement).files?.[0];
        if (!f) return;
        void this.importFile(f);
      });
      body.querySelectorAll<HTMLButtonElement>('[data-save]').forEach((b) => b.addEventListener('click', () => void this.saveAndReopen(b.dataset.save as string)));
      body.querySelectorAll<HTMLButtonElement>('[data-load]').forEach((b) => b.addEventListener('click', () => void this.loadGame(b.dataset.load as string)));
    }
  }

  private async importFile(f: File): Promise<void> {
    try {
      this.apply(await importSave(f));
      this.hud.closeModal();
      this.hud.toast(t('loaded'), 'good');
    } catch (err) {
      this.hud.toast(`Import failed: ${(err as Error).message}`, 'bad', 4000);
    }
  }

  private async saveAndReopen(slot: string): Promise<void> {
    await this.save(slot);
    await this.openPause();
  }

  private async saveAndReload(): Promise<void> {
    try { await this.save('auto', true); } finally { location.reload(); }
  }

  private openAlbum(): void {
    this.hud.modal(`<h2>🖼️ Photo album</h2>${this.photos.length ? `<div class="album">${this.photos.map((p) => `<img src="${p}" alt="Wildlife photo">`).join('')}</div>` : '<p>No photos yet — press P to enter photo mode.</p>'}`, 'wide');
    document.querySelector('#modal')?.classList.remove('hidden');
  }

  openHelp(): void {
    this.hud.modal(`<h2>❓ Controls</h2><table class="keys">
      <tr><td>WASD / joystick</td><td>Walk · drive</td></tr><tr><td>Mouse / arrows / drag</td><td>Look around (click the view to capture the mouse)</td></tr>
      <tr><td>Shift / 🏃</td><td>Run</td></tr><tr><td>E / ✋</td><td>Interact: feed, refill, clean, shop, meet animals</td></tr>
      <tr><td>1–7 or click a supply</td><td>Choose the item in your hand</td></tr><tr><td>F / 🚙</td><td>Enter / leave the safari jeep</td></tr>
      <tr><td>V / 🎥</td><td>First / third person</td></tr><tr><td>P / 📷</td><td>Photo mode (Space or click = shutter)</td></tr>
      <tr><td>B / 🔨</td><td>Build mode (R rotate, X delete, Ctrl+Z/Y)</td></tr><tr><td>M</td><td>Zoo manager</td></tr><tr><td>Q</td><td>Animal quiz</td></tr><tr><td>Esc</td><td>Pause · save · load</td></tr></table>`);
    document.querySelector('#modal')?.classList.remove('hidden');
  }

  openManager(): void {
    this.input.releaseLock();
    const e = this.economy;
    const zones = (['safari', 'lions', 'farm', 'rescue'] as ZoneId[]).map((z) => {
      const pop = [...this.animals.values()].filter((x) => x.s.home === z).map((x) => x.s);
      const happy = pop.reduce((s, a) => s + a.happiness, 0) / Math.max(1, pop.length);
      const food = (this.sources.get(z) ?? []).filter((s) => s.kind === 'food').map((s) => Math.round(s.amount));
      const water = (this.sources.get(z) ?? []).filter((s) => s.kind === 'water' && !s.natural).map((s) => Math.round(s.amount));
      const clean = Math.max(0, 100 - this.dung.filter((d) => d.zone === z).length * 7);
      return `<tr><td>${ZONES[z].name}</td><td>${pop.length}</td><td>${Math.round(happy)}%</td><td>${food.join('/') || '—'}%</td><td>${water.join('/') || 'pond'}${water.length ? '%' : ''}</td><td>${clean}%</td></tr>`;
    }).join('');
    const staffRow = (k: keyof Economy['staff'], label: string): string => `<div class="staff"><span>${label}</span><button data-staff="${k}" data-d="-1">−</button><b>${e.staff[k]}</b><button data-staff="${k}" data-d="1">+</button></div>`;
    const body = this.hud.modal(`<h2>📊 Zoo Manager</h2>
      <div class="kpis"><div>💰 <b>${e.sandbox ? '∞' : `$${Math.floor(e.money).toLocaleString()}`}</b><small>funds</small></div><div>📈 <b>$${Math.round(e.ledger.income).toLocaleString()}</b><small>income</small></div>
      <div>📉 <b>$${Math.round(e.ledger.expenses).toLocaleString()}</b><small>expenses</small></div><div>👥 <b>${Math.round(e.visitors)}</b><small>visitors</small></div><div>⭐ <b>${Math.round(e.satisfaction)}%</b><small>satisfaction</small></div></div>
      <label class="slider">🎟️ Ticket price: <b id="tp">$${e.ticketPrice}</b><input type="range" min="5" max="80" step="1" value="${e.ticketPrice}" id="ticket" data-testid="ticket"></label>
      <h3>Staff (daily wages)</h3>${staffRow('keepers', '🧑‍🌾 Keepers — refill feeders & troughs')}${staffRow('cleaners', '🧹 Cleaners — keep habitats clean')}${staffRow('vets', '🩺 Vets — improve animal health')}
      <h3>Habitats</h3><table class="grid"><tr><th>Habitat</th><th>Animals</th><th>Happy</th><th>Food</th><th>Water</th><th>Clean</th></tr>${zones}</table>
      <label class="check"><input type="checkbox" id="sandbox" ${e.sandbox ? 'checked' : ''}> Sandbox (unlimited money)</label>
      <label class="slider">⏩ Time speed: <select id="speed">${[1, 2, 5, 10].map((v) => `<option value="${v}" ${this.settings.timeScale === v ? 'selected' : ''}>${v}× (1 day = ${Math.round(24 / v)} min)</option>`).join('')}</select></label>`, 'wide');
    document.querySelector('#modal')?.classList.remove('hidden');
    body.querySelector<HTMLInputElement>('#ticket')?.addEventListener('input', (ev) => {
      const v = Number((ev.target as HTMLInputElement).value);
      this.economy = { ...this.economy, ticketPrice: v };
      (body.querySelector('#tp') as HTMLElement).textContent = `$${v}`;
    });
    body.querySelectorAll<HTMLButtonElement>('[data-staff]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.staff as keyof Economy['staff'];
      this.economy = { ...this.economy, staff: { ...this.economy.staff, [k]: Math.max(0, Math.min(10, this.economy.staff[k] + Number(b.dataset.d))) } };
      this.openManager();
    }));
    body.querySelector<HTMLInputElement>('#sandbox')?.addEventListener('change', (ev) => {
      const on = (ev.target as HTMLInputElement).checked;
      this.economy = { ...this.economy, sandbox: on, money: on ? Number.POSITIVE_INFINITY : 25000 };
    });
    body.querySelector<HTMLSelectElement>('#speed')?.addEventListener('change', (ev) => {
      this.settings = { ...this.settings, timeScale: Number((ev.target as HTMLSelectElement).value) };
      saveSettings(this.settings);
    });
  }

  openSettings(): void {
    const s = this.settings;
    const opt = (v: string, cur: string, label: string): string => `<option value="${v}" ${v === cur ? 'selected' : ''}>${label}</option>`;
    const body = this.hud.modal(`<h2>⚙️ ${t('settings')}</h2><div class="form">
      <label>Graphics <select id="s-q">${['low', 'medium', 'high', 'ultra'].map((q) => opt(q, s.quality, q[0].toUpperCase() + q.slice(1))).join('')}</select></label>
      <label>Language / ഭാഷ <select id="s-lang">${opt('en', s.lang, 'English')}${opt('ml', s.lang, 'മലയാളം (Malayalam)')}</select></label>
      <label>Volume <input type="range" id="s-vol" min="0" max="1" step="0.05" value="${s.volume}"></label>
      <label>Mouse sensitivity <input type="range" id="s-sens" min="0.3" max="2.5" step="0.1" value="${s.sensitivity}"></label>
      <label class="check"><input type="checkbox" id="s-inv" ${s.invertY ? 'checked' : ''}> Invert look</label>
      <label class="check"><input type="checkbox" id="s-narr" ${s.narration ? 'checked' : ''}> Spoken narration (device voice)</label>
      <label class="check"><input type="checkbox" id="s-fps" ${s.showFps ? 'checked' : ''}> Show FPS</label>
      <label>Parental control: break reminder <select id="s-par">${[0, 15, 30, 45, 60].map((m) => opt(String(m), String(s.parentalMinutes), m ? `every ${m} min` : 'off')).join('')}</select></label>
      <label>Renderer <select id="s-gpu">${opt('webgl', s.renderer, 'WebGL 2 (recommended)')}${opt('webgpu', s.renderer, 'WebGPU (experimental)')}</select></label>
      </div><p class="sub">Graphics and renderer changes apply after reloading.</p><div class="actions"><button id="s-apply" data-testid="settings-apply">Apply</button><button id="s-reload">Apply &amp; reload</button></div>`);
    document.querySelector('#modal')?.classList.remove('hidden');
    const read = (): Settings => ({
      ...this.settings,
      quality: (body.querySelector('#s-q') as HTMLSelectElement).value as Settings['quality'],
      lang: (body.querySelector('#s-lang') as HTMLSelectElement).value as Settings['lang'],
      volume: Number((body.querySelector('#s-vol') as HTMLInputElement).value),
      sensitivity: Number((body.querySelector('#s-sens') as HTMLInputElement).value),
      invertY: (body.querySelector('#s-inv') as HTMLInputElement).checked,
      narration: (body.querySelector('#s-narr') as HTMLInputElement).checked,
      showFps: (body.querySelector('#s-fps') as HTMLInputElement).checked,
      parentalMinutes: Number((body.querySelector('#s-par') as HTMLSelectElement).value),
      renderer: (body.querySelector('#s-gpu') as HTMLSelectElement).value as Settings['renderer'],
    });
    const apply = (): void => {
      this.settings = read();
      saveSettings(this.settings);
      setLang(this.settings.lang);
      this.audio.setVolume(this.settings.volume);
      this.audio.narration = this.settings.narration;
      this.hud.inventory(this.inventory);
      if (!this.started) void this.showMainMenu();
      this.hud.toast('Settings saved', 'good', 1200);
    };
    body.querySelector('#s-apply')?.addEventListener('click', apply);
    body.querySelector('#s-reload')?.addEventListener('click', () => { apply(); void this.saveAndReload(); });
  }

  openQuiz(): void {
    const pool = Object.values(SPECIES);
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const shuffle = <T,>(arr: T[]): T[] => arr.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    let score = 0;
    let n = 0;
    const ask = (): void => {
      if (n >= 3) {
        this.hud.modal(`<h2>🎉 Quiz done!</h2><p class="big">${'⭐'.repeat(score)}${'☆'.repeat(3 - score)}</p><p>You got ${score} of 3 right.</p>`);
        this.stats.xp += score * 10;
        if (this.mode === 'kids') this.audio.speak(score === 3 ? 'Amazing! Three stars!' : 'Well done!', 'en');
        return;
      }
      n += 1;
      const sp = pick(pool);
      const wrong = shuffle(pool.filter((p) => p.id !== sp.id)).slice(0, 2);
      const kinds = [
        { q: `Which animal is this? <span class="quiz-ico">${SPECIES_ICON[sp.id]}</span>`, spoken: 'Which animal is this?', a: sp.name, opts: shuffle([sp, ...wrong].map((p) => p.name)) },
        { q: `What does the ${sp.name.toLowerCase()} eat?`, spoken: `What does the ${sp.name.toLowerCase()} eat?`, a: sp.dietText, opts: shuffle([sp, ...wrong].map((p) => p.dietText)) },
        { q: `Where does the ${sp.name.toLowerCase()} live in the wild?`, spoken: `Where does the ${sp.name.toLowerCase()} live in the wild?`, a: sp.range, opts: shuffle([...new Set([sp, ...wrong].map((p) => p.range))]) },
      ];
      const k = pick(kinds);
      const body = this.hud.modal(`<h2>🧠 Animal quiz ${n}/3</h2><p class="quiz-q">${k.q}</p><div class="quiz">${k.opts.map((o, i) => `<button data-o="${i}">${o}</button>`).join('')}</div>`, 'quizm');
      document.querySelector('#modal')?.classList.remove('hidden');
      if (this.mode === 'kids') this.audio.speak(k.spoken, 'en');
      body.querySelectorAll<HTMLButtonElement>('[data-o]').forEach((b) => b.addEventListener('click', () => {
        const ok = k.opts[Number(b.dataset.o)] === k.a;
        if (ok) score += 1;
        b.classList.add(ok ? 'right' : 'wrong');
        this.audio.ui(ok ? 'success' : 'error');
        setTimeout(ask, 700);
      }));
    };
    this.input.releaseLock();
    ask();
  }

  // ------------------------------------------------------------ save/load
  snapshot(label: string): SaveData {
    return {
      version: SAVE_VERSION, savedAt: Date.now(), label, mode: this.mode, minutes: this.minutes, weather: this.world.weather,
      player: { x: this.player.x, z: this.player.z, heading: this.player.heading, firstPerson: this.view === 'first' },
      jeep: { x: this.jeep.state.x, z: this.jeep.state.z, heading: this.jeep.state.heading }, inVehicle: this.inVehicle,
      economy: this.economy, inventory: { ...this.inventory }, animals: [...this.animals.values()].map((e) => ({ ...e.s, controlled: false })),
      fixtures: [...this.sources.values()].flat().filter((s) => !s.natural).map((s) => ({ id: s.id, amount: s.amount, foods: s.foods })),
      builds: [...this.build.items], missions: this.missions.map((m) => ({ ...m })), dung: this.dung.map(({ zone, x, z }) => ({ zone, x, z })), stats: { ...this.stats, achievements: [...this.stats.achievements] },
    };
  }

  async save(slot: string, quiet = false): Promise<void> {
    if (!this.started) return;
    const where = await saveSlot(slot, this.snapshot(slot === 'auto' ? 'Autosave' : `Manual ${slot}`));
    if (!quiet) this.hud.toast(`💾 ${t('saved')}${where === 'memory' ? ' (session only — storage blocked)' : ''}`, 'good', 1500);
  }

  async loadGame(slot: string): Promise<void> {
    const d = await loadSlot(slot);
    if (!d) { this.hud.toast('That save slot is empty.', 'bad'); return; }
    this.apply(d);
    this.hud.closeModal();
    this.hud.toast(`📂 ${t('loaded')}`, 'good', 1500);
  }

  apply(d: SaveData): void {
    this.audio.start();
    this.mode = d.mode as Mode;
    this.minutes = d.minutes;
    this.world.weather = d.weather as Weather;
    this.economy = d.economy;
    this.inventory = { ...d.inventory };
    this.missions = d.missions;
    this.stats = d.stats;
    this.animals.forEach((e) => e.v.dispose());
    this.animals.clear();
    d.animals.forEach((a) => this.addAnimal({ ...a, controlled: false }));
    this.resetSources();
    this.build.restore(d.builds);
    d.fixtures.forEach((f) => { const s = this.findSource(f.id); if (s) { s.amount = f.amount; s.foods = f.foods as FoodId[] | undefined; } });
    this.dung.forEach((g) => g.mesh.dispose());
    this.dung = [];
    d.dung.forEach((g) => this.addDung(g.zone, g.x, g.z));
    this.jeep.state = { x: d.jeep.x, z: d.jeep.z, heading: d.jeep.heading, speed: 0 };
    Object.assign(this.player, { x: d.player.x, z: d.player.z, heading: d.player.heading, yaw: d.player.heading, y: walkHeight(d.player.x, d.player.z) });
    this.inVehicle = d.inVehicle;
    this.jeep.occupied = d.inVehicle;
    this.beginPlay();
    this.view = d.player.firstPerson ? 'first' : 'third';
    this.hud.inventory(this.inventory);
  }

  // ------------------------------------------------------------ test/debug surface
  debugState(): Record<string, unknown> {
    return {
      started: this.started, paused: this.paused, view: this.view, inVehicle: this.inVehicle, mode: this.mode,
      player: { ...this.player }, jeep: { ...this.jeep.state }, hours: this.hours(), weather: this.world.weather,
      money: this.economy.money, sandbox: this.economy.sandbox, inventory: { ...this.inventory }, missions: this.missions, builds: this.build.items.length,
      animals: [...this.animals.values()].map((e) => ({ id: e.s.id, species: e.s.species, name: e.s.name, home: e.s.home, x: e.s.x, z: e.s.z, hunger: e.s.hunger, thirst: e.s.thirst, action: e.s.action, injured: e.s.injured, treated: e.s.treated, examined: e.s.examined, health: e.s.health, stage: lifeStage(e.s) })),
      dung: this.dung.length, fps: this.fps, focus: this.focusInteract?.kind ?? null, photos: this.stats.photos, scaling: this.engine.getHardwareScalingLevel(),
    };
  }

  teleport(x: number, z: number, yaw?: number): void {
    if (this.inVehicle) { this.jeep.state.x = x; this.jeep.state.z = z; return; }
    Object.assign(this.player, { x, z, y: walkHeight(x, z) });
    if (yaw !== undefined) this.player.yaw = yaw;
  }

  setTime(hours: number): void { this.minutes = Math.floor(this.minutes / 1440) * 1440 + hours * 60; }
  setWeather(w: Weather): void { this.world.weather = w; this.weatherLeft = 600; }
}
