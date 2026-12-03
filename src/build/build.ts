// Construction: placement preview (ghost), rotation, grid snapping, validation,
// deletion, undo/redo. Placed troughs/feeders become real food/water sources.
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-param-reassign -- object footprints in metres; scene-graph wiring */
import { Color3, Mesh, MeshBuilder, StandardMaterial, TransformNode, type Scene } from '@babylonjs/core';
import { PONDS, WORLD_HALF, zoneAt } from '../sim/layout';
import type { BuildItem } from '../save/save';
import { terrainHeight } from '../world/terrain';
import type { World } from '../world/world';
import { signTexture } from '../world/textures';

export type BuildKind = 'fence' | 'glass' | 'path' | 'tree' | 'rock' | 'trough' | 'feeder' | 'shelter' | 'bench' | 'kiosk' | 'toilet';

export interface CatalogEntry { label: string; icon: string; cost: number; w: number; d: number; facility: boolean; }
export const CATALOG: Record<BuildKind, CatalogEntry> = {
  fence: { label: 'Fence', icon: '🪵', cost: 60, w: 4, d: 0.4, facility: false },
  glass: { label: 'Glass barrier', icon: '🪟', cost: 150, w: 4, d: 0.3, facility: false },
  path: { label: 'Path', icon: '🟫', cost: 20, w: 4, d: 4, facility: true },
  tree: { label: 'Shade tree', icon: '🌳', cost: 80, w: 2, d: 2, facility: true },
  rock: { label: 'Rock', icon: '🪨', cost: 40, w: 2, d: 2, facility: false },
  trough: { label: 'Water trough', icon: '💧', cost: 120, w: 2.6, d: 1.2, facility: false },
  feeder: { label: 'Feeder', icon: '🌾', cost: 140, w: 2.6, d: 1.2, facility: false },
  shelter: { label: 'Animal shelter', icon: '🛖', cost: 400, w: 6, d: 6, facility: false },
  bench: { label: 'Bench', icon: '🪑', cost: 50, w: 2, d: 0.7, facility: true },
  kiosk: { label: 'Snack kiosk', icon: '🍦', cost: 600, w: 4, d: 3, facility: true },
  toilet: { label: 'Toilets', icon: '🚻', cost: 500, w: 4, d: 3, facility: true },
};

export interface BuildHooks {
  canAfford(cost: number): boolean;
  charge(cost: number): void;
  refund(cost: number): void;
  onPlaced(item: BuildItem, byUser: boolean): void;
  onRemoved(item: BuildItem): void;
}

type Op = { kind: 'place' | 'remove'; item: BuildItem };

const GRID = 2;
let seq = 0;

export class BuildSystem {
  items: BuildItem[] = [];
  private undoStack: Op[] = [];
  private redoStack: Op[] = [];
  selected: BuildKind = 'fence';
  rot = 0;
  deleteMode = false;
  private ghost: Mesh | null = null;
  private ghostOk!: StandardMaterial;
  private ghostBad!: StandardMaterial;
  private roots = new Map<string, TransformNode>();
  private pathMat: StandardMaterial;

  constructor(private scene: Scene, private world: World, private hooks: BuildHooks) {
    this.ghostOk = new StandardMaterial('ghostOk', scene);
    this.ghostOk.diffuseColor = new Color3(0.2, 1, 0.4);
    this.ghostOk.emissiveColor = new Color3(0.1, 0.5, 0.2);
    this.ghostOk.alpha = 0.45;
    this.ghostBad = this.ghostOk.clone('ghostBad');
    this.ghostBad.diffuseColor = new Color3(1, 0.2, 0.2);
    this.ghostBad.emissiveColor = new Color3(0.5, 0.1, 0.1);
    this.pathMat = new StandardMaterial('buildPath', scene);
    this.pathMat.diffuseColor = new Color3(0.78, 0.68, 0.5);
    this.pathMat.specularColor = Color3.Black();
  }

  snap(v: number): number { return Math.round(v / GRID) * GRID; }

  /** Why an item can't go here, or null when it can. */
  validate(kind: BuildKind, x: number, z: number): string | null {
    const c = CATALOG[kind];
    if (Math.abs(x) > WORLD_HALF - 12 || Math.abs(z) > WORLD_HALF - 12) return 'Outside the park boundary';
    if (PONDS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 1)) return 'Cannot build on water';
    const blocking = this.world.colliders.segments.some((s) => s.tag && !['fence', 'tree', 'deck'].includes(s.tag) && !s.tag.startsWith('build-')
      && Math.hypot(x - (s.ax + s.bx) / 2, z - (s.az + s.bz) / 2) < Math.max(c.w, c.d) / 2 + 1.5);
    if (blocking) return 'Blocked by a building';
    const overlap = this.items.some((i) => {
      const o = CATALOG[i.kind as BuildKind];
      const linear = (k: string): boolean => k === 'fence' || k === 'glass' || k === 'path';
      if (linear(kind) && linear(i.kind)) return Math.hypot(x - i.x, z - i.z) < 0.5;
      return Math.hypot(x - i.x, z - i.z) < (Math.max(c.w, c.d) + Math.max(o.w, o.d)) / 2.6;
    });
    if (overlap) return 'Overlaps another object';
    if (!this.hooks.canAfford(c.cost)) return 'Not enough money';
    return null;
  }

  updateGhost(x: number | null, z: number | null): string | null {
    if (x === null || z === null || this.deleteMode) { this.ghost?.setEnabled(false); return null; }
    const c = CATALOG[this.selected];
    if (!this.ghost || this.ghost.metadata?.kind !== this.selected) {
      this.ghost?.dispose();
      this.ghost = MeshBuilder.CreateBox('ghost', { width: c.w, depth: c.d, height: this.selected === 'path' ? 0.2 : 1.6 }, this.scene);
      this.ghost.metadata = { kind: this.selected };
      this.ghost.isPickable = false;
    }
    const sx = this.snap(x);
    const sz = this.snap(z);
    const err = this.validate(this.selected, sx, sz);
    this.ghost.setEnabled(true);
    this.ghost.position.set(sx, terrainHeight(sx, sz) + (this.selected === 'path' ? 0.1 : 0.8), sz);
    this.ghost.rotation.y = this.rot;
    this.ghost.material = err ? this.ghostBad : this.ghostOk;
    return err;
  }

  hideGhost(): void { this.ghost?.setEnabled(false); }

  place(kind: BuildKind, x: number, z: number, rot: number, byUser = true): BuildItem | string {
    const sx = this.snap(x);
    const sz = this.snap(z);
    const err = this.validate(kind, sx, sz);
    if (err) return err;
    const item: BuildItem = { id: `build-${Date.now().toString(36)}-${(seq++).toString(36)}`, kind, x: sx, z: sz, rot };
    this.hooks.charge(CATALOG[kind].cost);
    this.add(item, byUser);
    this.undoStack.push({ kind: 'place', item });
    this.redoStack = [];
    return item;
  }

  private add(item: BuildItem, byUser: boolean): void {
    this.items.push(item);
    this.createVisual(item);
    this.hooks.onPlaced(item, byUser);
  }

  remove(id: string, record = true): BuildItem | null {
    const item = this.items.find((i) => i.id === id);
    if (!item) return null;
    this.items = this.items.filter((i) => i.id !== id);
    this.roots.get(id)?.dispose();
    this.roots.delete(id);
    this.world.colliders.removeTag(id);
    if (item.kind === 'trough' || item.kind === 'feeder') this.world.removeFixture(id);
    this.hooks.onRemoved(item);
    if (record) {
      this.hooks.refund(Math.round(CATALOG[item.kind as BuildKind].cost * 0.5));
      this.undoStack.push({ kind: 'remove', item });
      this.redoStack = [];
    }
    return item;
  }

  undo(): boolean {
    const op = this.undoStack.pop();
    if (!op) return false;
    if (op.kind === 'place') { this.remove(op.item.id, false); this.hooks.refund(CATALOG[op.item.kind as BuildKind].cost); }
    else { this.hooks.charge(Math.round(CATALOG[op.item.kind as BuildKind].cost * 0.5)); this.add(op.item, false); }
    this.redoStack.push(op);
    return true;
  }

  redo(): boolean {
    const op = this.redoStack.pop();
    if (!op) return false;
    if (op.kind === 'place') { this.hooks.charge(CATALOG[op.item.kind as BuildKind].cost); this.add(op.item, false); }
    else { this.remove(op.item.id, false); this.hooks.refund(Math.round(CATALOG[op.item.kind as BuildKind].cost * 0.5)); }
    this.undoStack.push(op);
    return true;
  }

  /** Recreate saved items without charging money or recording history. */
  restore(items: BuildItem[]): void {
    [...this.items].forEach((i) => this.remove(i.id, false));
    items.forEach((i) => this.add(i, false));
    this.undoStack = [];
    this.redoStack = [];
  }

  facilities(): number { return this.items.filter((i) => CATALOG[i.kind as BuildKind]?.facility).length; }

  private createVisual(item: BuildItem): void {
    const s = this.scene;
    const M = this.world.mats;
    const root = new TransformNode(item.id, s);
    const y = terrainHeight(item.x, item.z);
    root.position.set(item.x, y, item.z);
    root.rotation.y = item.rot;
    this.roots.set(item.id, root);
    const part = (m: Mesh, mat: StandardMaterial): Mesh => { m.parent = root; m.material = mat; m.metadata = { buildId: item.id }; this.world.addCaster(m); return m; };
    const c = CATALOG[item.kind as BuildKind];
    const cos = Math.cos(item.rot);
    const sin = Math.sin(item.rot);
    const seg = (): void => {
      this.world.colliders.segments.push({ ax: item.x - cos * c.w / 2, az: item.z + sin * c.w / 2, bx: item.x + cos * c.w / 2, bz: item.z - sin * c.w / 2, tag: item.id });
    };
    const kind = item.kind as BuildKind;
    const builders: Record<BuildKind, () => void> = {
      fence: () => {
        [-2, 0, 2].forEach((px) => part(MeshBuilder.CreateCylinder('bPost', { height: 1.6, diameter: 0.16, tessellation: 6 }, s), M.darkWood).position.set(px, 0.7, 0));
        [0.55, 1.15].forEach((ry) => part(MeshBuilder.CreateBox('bRail', { width: 4, height: 0.12, depth: 0.07 }, s), M.wood).position.set(0, ry, 0));
        seg();
      },
      glass: () => {
        part(MeshBuilder.CreateBox('bGlass', { width: 4, height: 2.2, depth: 0.08 }, s), M.glass).position.y = 1.2;
        part(MeshBuilder.CreateBox('bGlassBase', { width: 4, height: 0.3, depth: 0.25 }, s), M.stone).position.y = 0.1;
        seg();
      },
      path: () => { part(MeshBuilder.CreateBox('bPath', { width: 4, height: 0.12, depth: 4 }, s), this.pathMat).position.y = 0.05; },
      tree: () => {
        part(MeshBuilder.CreateCylinder('bTrunk', { height: 3, diameterTop: 0.3, diameterBottom: 0.5, tessellation: 6 }, s), M.bark).position.y = 1.5;
        part(MeshBuilder.CreateSphere('bCrown', { diameter: 4, segments: 7 }, s), M.leaf).position.y = 4;
        this.world.colliders.circles.push({ x: item.x, z: item.z, r: 0.5, tag: item.id });
      },
      rock: () => {
        const r = part(MeshBuilder.CreateIcoSphere('bRock', { radius: 1, subdivisions: 1, flat: true }, s), M.rock);
        r.scaling.set(1.2, 0.8, 1);
        r.position.y = 0.4;
        this.world.colliders.circles.push({ x: item.x, z: item.z, r: 1, tag: item.id });
      },
      trough: () => this.world.addFixture({ id: item.id, kind: 'trough', zone: zoneAt(item.x, item.z) ?? 'hub', x: item.x, z: item.z }),
      feeder: () => {
        const zone = zoneAt(item.x, item.z) ?? 'hub';
        const foods = { safari: ['hay'], lions: ['meat'], farm: ['hay', 'greens'], rescue: ['hay'], hub: ['hay'] }[zone] as Array<'hay'>;
        this.world.addFixture({ id: item.id, kind: 'feeder', zone, x: item.x, z: item.z, foods });
      },
      shelter: () => {
        [[-2.6, -2.6], [2.6, -2.6], [2.6, 2.6], [-2.6, 2.6]].forEach(([px, pz]) => part(MeshBuilder.CreateCylinder('bSp', { height: 3.4, diameter: 0.25 }, s), M.darkWood).position.set(px, 1.7, pz));
        part(MeshBuilder.CreateCylinder('bRoof', { diameterTop: 0, diameterBottom: 8.5, height: 2, tessellation: 8 }, s), M.thatch).position.y = 4.3;
      },
      bench: () => {
        part(MeshBuilder.CreateBox('bSeat', { width: 2, height: 0.1, depth: 0.5 }, s), M.wood).position.y = 0.45;
        part(MeshBuilder.CreateBox('bBack', { width: 2, height: 0.5, depth: 0.08 }, s), M.wood).position.set(0, 0.75, -0.22);
      },
      kiosk: () => this.smallBuilding(root, part, 'SNACKS', '#f2a93b', M.wood),
      toilet: () => this.smallBuilding(root, part, 'WC  🚻', '#4a8fd6', M.white),
    };
    builders[kind]();
    if (kind === 'kiosk' || kind === 'toilet') this.world.colliders.addBox(item.x, item.z, c.w, c.d, item.rot, item.id);
    if (kind === 'trough' || kind === 'feeder') {
      this.scene.meshes.filter((m) => m.name.startsWith(`${item.id}-`)).forEach((m) => { m.metadata = { ...(m.metadata ?? {}), buildId: item.id }; });
    }
  }

  private smallBuilding(root: TransformNode, part: (m: Mesh, mat: StandardMaterial) => Mesh, label: string, color: string, wall: StandardMaterial): void {
    const s = this.scene;
    part(MeshBuilder.CreateBox('bWalls', { width: 4, height: 2.8, depth: 3 }, s), wall).position.y = 1.4;
    const roofMat = new StandardMaterial(`roof-${root.name}`, s);
    roofMat.diffuseColor = Color3.FromHexString(color);
    part(MeshBuilder.CreateBox('bRoof', { width: 4.6, height: 0.3, depth: 3.6 }, s), roofMat).position.y = 2.95;
    const sign = MeshBuilder.CreatePlane('bSign', { width: 3, height: 0.7 }, s);
    const sm = new StandardMaterial(`sign-${root.name}`, s);
    sm.diffuseTexture = signTexture(s, [{ text: label, size: 120, color: '#ffffff' }], 512, 128, color);
    sm.emissiveColor = new Color3(0.3, 0.3, 0.3);
    sign.material = sm;
    sign.parent = root;
    sign.position.set(0, 2.2, -1.52);
    sign.metadata = { buildId: root.name };
  }
}
