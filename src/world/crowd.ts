// Lightweight visual visitors and staff following public paths. Staff appearances
// represent management headcount; actual staff work remains in the simulation.
import { Color3, MeshBuilder, StandardMaterial, TransformNode, type Scene, type Vector3 } from '@babylonjs/core';
import type { Quality } from '../core/quality';
import type { Economy } from '../sim/economy';
import { populationFor, route, sampleRoute, type Role, type Route } from '../sim/crowd';
import { terrainHeight } from './terrain';

const ROUTES: Route[] = [
  route([[-2,-190],[-2,-120],[-2,-45]]),
  route([[2,-180],[2,-122],[-40,-107],[-66,-98]]),
  route([[3,-173],[3,-118],[50,-124],[92,-131]]),
  route([[1,-120],[1,-40],[-60,8],[-125,39]]),
  route([[3,-113],[3,-42],[36,-22]]),
];
const STAFF_ROUTES: Record<Exclude<Role,'visitor'>, Route> = {
  keeper: ROUTES[4], vet: route([[52,-124],[91,-131],[147,-114]]), cleaner: ROUTES[0],
};
interface Person {
  root: TransformNode; legs: TransformNode[]; role: Role; route: Route;
  progress: number; pace: number; phase: number; scale: number;
}
type Budget = Record<Role, number>;
const LIMITS: Record<Quality['id'], Budget> = {
  low: { visitor: 8, keeper: 1, vet: 1, cleaner: 1 },
  medium: { visitor: 12, keeper: 2, vet: 1, cleaner: 1 },
  high: { visitor: 18, keeper: 2, vet: 2, cleaner: 2 },
  ultra: { visitor: 24, keeper: 3, vet: 2, cleaner: 2 },
};
const COLORS: [number, number, number][] = [[0.8,0.34,0.22],[0.22,0.48,0.7],[0.7,0.58,0.22],[0.55,0.28,0.5],[0.23,0.58,0.37]];
export class Crowd {
  private readonly people: Person[] = [];
  private readonly limits: Budget;
  private readonly materials: StandardMaterial[];
  private readonly skin: StandardMaterial;
  private readonly pants: StandardMaterial;
  private readonly uniform: Record<Exclude<Role,'visitor'>, StandardMaterial>;
  constructor(private readonly scene: Scene, quality: Quality) {
    this.limits = LIMITS[quality.id];
    const material = (name: string, rgb: [number,number,number]): StandardMaterial => {
      const m = new StandardMaterial('crowd-' + name, scene);
      m.diffuseColor = new Color3(...rgb); m.specularColor = Color3.Black();
      return m;
    };
    this.materials = COLORS.map((c,i) => material('visitor-' + i, c));
    this.skin = material('skin', [0.74,0.48,0.32]);
    this.pants = material('pants', [0.18,0.24,0.29]);
    this.uniform = { keeper: material('keeper',[0.52,0.54,0.28]), vet: material('vet',[0.9,0.94,0.93]), cleaner: material('cleaner',[0.96,0.54,0.13]) };
  }
  private make(role: Role, index: number): Person {
    const root = new TransformNode(`crowd-${role}-${index}`, this.scene);
    const shirt = role === 'visitor' ? this.materials[index % this.materials.length] : this.uniform[role];
    const body = MeshBuilder.CreateCapsule('crowd-torso', { height: 0.67, radius: 0.19, tessellation: 6 }, this.scene);
    body.parent = root; body.position.y = 1.13; body.material = shirt; body.isPickable = false;
    const head = MeshBuilder.CreateSphere('crowd-head', { diameter: 0.26, segments: 6 }, this.scene);
    head.parent = root; head.position.y = 1.63; head.material = this.skin; head.isPickable = false;
    const legs = [-1,1].map(side => {
      const hip = new TransformNode('crowd-hip', this.scene);
      hip.parent = root; hip.position.set(side * 0.105, 0.83, 0);
      const leg = MeshBuilder.CreateCylinder('crowd-leg',{height:0.77,diameter:0.13,tessellation:5},this.scene);
      leg.parent = hip; leg.position.y = -0.38; leg.material = this.pants; leg.isPickable = false;
      return hip;
    });
    const walk = role === 'visitor' ? ROUTES[index % ROUTES.length] : STAFF_ROUTES[role];
    const scale = role === 'visitor' && index % 5 === 4 ? 0.68 : 0.93 + (index % 4) * 0.04;
    root.scaling.setAll(scale);
    root.setEnabled(false);
    return { root, legs, role, route: walk, progress: (index * 17.3 + 5) % (walk.total * 2), pace: 0.8 + (index % 4) * 0.12, phase: index, scale };
  }
  update(dt: number, economy: Economy, camera: Vector3, playing: boolean): void {
    const counts: Budget = {
      visitor: playing ? populationFor(economy.visitors, this.limits.visitor, 4) : 0,
      keeper: playing ? populationFor(economy.staff.keepers, this.limits.keeper) : 0,
      vet: playing ? populationFor(economy.staff.vets, this.limits.vet) : 0,
      cleaner: playing ? populationFor(economy.staff.cleaners, this.limits.cleaner) : 0,
    };
    (Object.keys(counts) as Role[]).forEach(role => {
      const people = this.people.filter(p => p.role === role);
      for (let i = people.length; i < counts[role]; i++) {
        const p = this.make(role, i); this.people.push(p); people.push(p);
      }
      people.forEach((p,i) => {
        if (i >= counts[role]) { p.root.setEnabled(false); return; }
        p.progress += dt * p.pace;
        const point = sampleRoute(p.route, p.progress);
        const visible = Math.hypot(point.x - camera.x, point.z - camera.z) < 100;
        p.root.setEnabled(visible);
        if (!visible) return;
        p.phase += dt * 7;
        p.root.position.set(point.x, terrainHeight(point.x, point.z), point.z);
        p.root.rotation.y = point.heading;
        p.legs[0].rotation.x = Math.sin(p.phase) * 0.45;
        p.legs[1].rotation.x = -p.legs[0].rotation.x;
      });
    });
  }
}
