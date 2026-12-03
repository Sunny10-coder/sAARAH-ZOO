// Procedural, articulated placeholder animal models (clearly identified as such in
// ASSET_LICENSES.md). They are built from primitives with a simple rig (leg / neck /
// tail pivots) so the AI's walk, run, graze, drink and sleep states are readable.
// A licensed rigged glTF can replace any species via public/assets/manifest.json.
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-param-reassign -- model proportions in metres, per-frame pose updates */
import { Color3, Mesh, MeshBuilder, StandardMaterial, TransformNode, type Scene } from '@babylonjs/core';
import { bodyScale, lifeStage, type AnimalState } from '../sim/animal';
import { patchTexture, stripeTexture } from './textures';

type Extra = 'trunk' | 'tusks' | 'mane' | 'horns' | 'ossicones' | 'goatHorns' | 'beard' | 'wool' | 'tuft' | 'crestMane';

interface QuadSpec {
  bodyLen: number; bodyH: number; bodyW: number;
  legLen: number; legD: number;
  neckLen: number; neckD: number; neckTilt: number;
  head: [number, number, number];
  color: [number, number, number];
  headColor?: [number, number, number];
  pattern?: 'stripes' | 'patches';
  ear: [number, number];
  tail: number;
  extras: Extra[];
}

const SPECS: Record<string, QuadSpec> = {
  elephant: { bodyLen: 3.3, bodyH: 2.1, bodyW: 1.9, legLen: 1.5, legD: 0.6, neckLen: 0.5, neckD: 1.1, neckTilt: 1.25, head: [1.1, 1.3, 1.05], color: [0.5, 0.48, 0.46], ear: [1.5, 1.7], tail: 1, extras: ['trunk', 'tusks'] },
  giraffe: { bodyLen: 2.1, bodyH: 1.25, bodyW: 0.9, legLen: 1.9, legD: 0.18, neckLen: 2.4, neckD: 0.34, neckTilt: 0.33, head: [0.62, 0.32, 0.26], color: [1, 1, 1], pattern: 'patches', ear: [0.12, 0.25], tail: 1, extras: ['ossicones', 'crestMane', 'tuft'] },
  zebra: { bodyLen: 1.9, bodyH: 0.95, bodyW: 0.62, legLen: 0.85, legD: 0.13, neckLen: 0.85, neckD: 0.34, neckTilt: 0.62, head: [0.62, 0.3, 0.24], color: [1, 1, 1], pattern: 'stripes', ear: [0.1, 0.22], tail: 0.75, extras: ['crestMane', 'tuft'] },
  rhino: { bodyLen: 3, bodyH: 1.45, bodyW: 1.35, legLen: 0.75, legD: 0.34, neckLen: 0.45, neckD: 0.95, neckTilt: 1.35, head: [0.95, 0.62, 0.55], color: [0.56, 0.54, 0.51], ear: [0.14, 0.25], tail: 0.5, extras: ['horns', 'tuft'] },
  lion: { bodyLen: 1.9, bodyH: 0.78, bodyW: 0.62, legLen: 0.66, legD: 0.17, neckLen: 0.42, neckD: 0.48, neckTilt: 0.95, head: [0.48, 0.42, 0.42], color: [0.78, 0.6, 0.36], ear: [0.12, 0.12], tail: 0.95, extras: ['tuft'] },
  goat: { bodyLen: 1, bodyH: 0.52, bodyW: 0.4, legLen: 0.46, legD: 0.08, neckLen: 0.36, neckD: 0.18, neckTilt: 0.5, head: [0.36, 0.2, 0.17], color: [0.92, 0.9, 0.85], ear: [0.08, 0.16], tail: 0.18, extras: ['goatHorns', 'beard'] },
  sheep: { bodyLen: 1.1, bodyH: 0.7, bodyW: 0.66, legLen: 0.42, legD: 0.08, neckLen: 0.22, neckD: 0.2, neckTilt: 0.7, head: [0.32, 0.22, 0.19], color: [0.94, 0.92, 0.86], headColor: [0.18, 0.16, 0.15], ear: [0.12, 0.08], tail: 0.15, extras: ['wool'] },
};

export interface AnimalView {
  root: TransformNode;
  meshes: Mesh[];
  update(a: AnimalState, dt: number): void;
  setVisible(v: boolean): void;
  dispose(): void;
}

const matCache = new Map<string, StandardMaterial>();
function speciesMat(scene: Scene, key: string, color: [number, number, number], hue: number, pattern?: 'stripes' | 'patches'): StandardMaterial {
  const bucket = Math.round(hue * 3); // 7 coat variants per species keeps draw state small
  const id = `${key}-${bucket}`;
  const cached = matCache.get(id);
  if (cached) return cached;
  const m = new StandardMaterial(`am-${id}`, scene);
  const v = bucket * 0.035;
  m.diffuseColor = new Color3(Math.min(1, color[0] + v), Math.min(1, color[1] + v * 0.6), Math.min(1, color[2] - v * 0.4));
  m.specularColor = new Color3(0.06, 0.06, 0.06);
  if (pattern === 'stripes') m.diffuseTexture = stripeTexture(scene);
  if (pattern === 'patches') m.diffuseTexture = patchTexture(scene, '#f2e2bc', bucket > 0 ? '#8a4a1c' : '#a3622a');
  matCache.set(id, m);
  return m;
}
const plain = (scene: Scene, name: string, c: [number, number, number]): StandardMaterial => {
  const hit = matCache.get(name);
  if (hit) return hit;
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = new Color3(...c);
  m.specularColor = new Color3(0.05, 0.05, 0.05);
  matCache.set(name, m);
  return m;
};

const PACE_EAT = new Set(['eat', 'graze', 'drink']);

function buildQuad(scene: Scene, a: AnimalState, spec: QuadSpec): AnimalView {
  const root = new TransformNode(`animal-${a.id}`, scene);
  const meshes: Mesh[] = [];
  const add = <T extends Mesh>(m: T, parent: TransformNode, material: StandardMaterial): T => {
    m.parent = parent;
    m.material = material;
    m.metadata = { animalId: a.id };
    meshes.push(m);
    return m;
  };
  const coat = speciesMat(scene, a.species, spec.color, a.genes.hue, spec.pattern);
  const dark = plain(scene, 'am-dark', [0.12, 0.1, 0.09]);
  const ivory = plain(scene, 'am-ivory', [0.95, 0.92, 0.82]);
  const headMat = spec.headColor ? plain(scene, `am-head-${a.species}`, spec.headColor) : coat;
  const { bodyLen: L, bodyH: H, bodyW: W, legLen } = spec;

  const body = new TransformNode('body', scene);
  body.parent = root;
  body.position.y = legLen + H * 0.42;
  const torso = add(MeshBuilder.CreateSphere('torso', { diameter: 1, segments: 12 }, scene), body, coat);
  torso.scaling.set(W, H, L);
  if (spec.extras.includes('wool')) {
    Array.from({ length: 6 }, (_, i) => i).forEach((i) => {
      const puff = add(MeshBuilder.CreateSphere('wool', { diameter: 1, segments: 6 }, scene), body, coat);
      puff.scaling.set(W * 0.7, H * 0.6, L * 0.45);
      puff.position.set(((i % 2) - 0.5) * W * 0.35, H * 0.15, (Math.floor(i / 2) - 1) * L * 0.28);
    });
  }
  if (a.species === 'lion' && a.sex === 'M' && lifeStage(a) === 'adult') spec = { ...spec, extras: [...spec.extras, 'mane'] };

  // Legs: front pair at +z.
  const legs: TransformNode[] = [];
  const legX = W * 0.3;
  const legZ = L * 0.32;
  [[-legX, legZ], [legX, legZ], [-legX, -legZ], [legX, -legZ]].forEach(([lx, lz], i) => {
    const hip = new TransformNode(`hip${i}`, scene);
    hip.parent = root;
    hip.position.set(lx, legLen + H * 0.1, lz);
    const leg = add(MeshBuilder.CreateCylinder('leg', { height: legLen + H * 0.15, diameterTop: spec.legD * 1.15, diameterBottom: spec.legD * 0.85, tessellation: 8 }, scene), hip, coat);
    leg.position.y = -(legLen + H * 0.15) / 2;
    const hoof = add(MeshBuilder.CreateCylinder('hoof', { height: spec.legD * 0.6, diameter: spec.legD * 0.95, tessellation: 8 }, scene), hip, dark);
    hoof.position.y = -(legLen + H * 0.1) + spec.legD * 0.3;
    legs.push(hip);
  });
  const bandage = add(MeshBuilder.CreateCylinder('bandage', { height: legLen * 0.35, diameter: spec.legD * 1.3, tessellation: 10 }, scene), legs[0], ivory);
  bandage.position.y = -legLen * 0.55;

  // Neck & head
  const neckPivot = new TransformNode('neckPivot', scene);
  neckPivot.parent = body;
  neckPivot.position.set(0, H * 0.25, L * 0.42);
  neckPivot.rotation.x = spec.neckTilt;
  const neck = add(MeshBuilder.CreateCylinder('neck', { height: spec.neckLen, diameterTop: spec.neckD * 0.75, diameterBottom: spec.neckD, tessellation: 10 }, scene), neckPivot, coat);
  neck.position.y = spec.neckLen / 2;
  const headNode = new TransformNode('head', scene);
  headNode.parent = neckPivot;
  headNode.position.y = spec.neckLen;
  headNode.rotation.x = Math.PI / 2 - spec.neckTilt - 0.15;
  const [hl, hh, hw] = spec.head;
  const skull = add(MeshBuilder.CreateSphere('skull', { diameter: 1, segments: 16 }, scene), headNode, headMat);
  skull.scaling.set(hw, hh, hl);
  skull.position.z = hl * 0.3;
  const ears: Mesh[] = [];
  const trunkJoints: TransformNode[] = [];
  const headRest = headNode.rotation.x;
  // Rounded muzzle, nostrils and eye highlights make silhouettes readable close up.
  if (a.species !== 'elephant') {
    const muzzle = add(MeshBuilder.CreateSphere('muzzle', { diameter: 1, segments: 12 }, scene), headNode, headMat);
    muzzle.scaling.set(hw * 0.72, hh * 0.56, hl * 0.5);
    muzzle.position.set(0, -hh * 0.13, hl * 0.69);
    [-1, 1].forEach((side) => {
      const nostril = add(MeshBuilder.CreateSphere('nostril', { diameter: Math.max(0.015, hw * 0.12), segments: 6 }, scene), headNode, dark);
      nostril.position.set(side * hw * 0.17, -hh * 0.02, hl * 0.9);
    });
  }
  [-1, 1].forEach((side) => {
    const eye = add(MeshBuilder.CreateSphere('eye', { diameter: Math.max(0.04, hh * 0.16), segments: 6 }, scene), headNode, dark);
    eye.position.set(side * hw * 0.42, hh * 0.18, hl * 0.42);
    const ear = add(MeshBuilder.CreateSphere('ear', { diameter: 1, segments: 6 }, scene), headNode, headMat);
    ear.scaling.set(spec.ear[0] * (a.species === 'elephant' ? 0.18 : 1), spec.ear[1], spec.ear[0] * (a.species === 'elephant' ? 1 : 0.5));
    if (a.species === 'elephant') ear.position.set(side * hw * 0.55, 0, -hl * 0.05);
    else ear.position.set(side * hw * 0.4, hh * 0.55, -hl * 0.05);
    ear.rotation.z = side * (a.species === 'elephant' ? 0.1 : 0.5);
    ears.push(ear);
  });
  const ex = spec.extras;
  if (ex.includes('trunk')) {
    let parent: TransformNode = headNode;
    [0.45, 0.38, 0.3].forEach((d, i) => {
      const seg = new TransformNode(`trunk${i}`, scene);
      seg.parent = parent;
      seg.position.set(0, i === 0 ? -hh * 0.15 : -0.55, i === 0 ? hl * 0.7 : 0);
      seg.rotation.x = 0.35;
      trunkJoints.push(seg);
      const c = add(MeshBuilder.CreateCylinder('trunkSeg', { height: 0.6, diameterTop: d * 0.85, diameterBottom: d, tessellation: 8 }, scene), seg, coat);
      c.position.y = -0.28;
      parent = seg;
    });
  }
  if (ex.includes('tusks')) {
    [-1, 1].forEach((side) => {
      const t = add(MeshBuilder.CreateCylinder('tusk', { height: 0.9, diameterTop: 0.02, diameterBottom: 0.12, tessellation: 6 }, scene), headNode, ivory);
      t.position.set(side * hw * 0.22, -hh * 0.42, hl * 0.62);
      t.rotation.x = 2.2;
    });
  }
  if (ex.includes('horns')) {
    [[0.62, 0.55], [0.35, 0.3]].forEach(([z, h], i) => {
      const t = add(MeshBuilder.CreateCylinder(`horn${i}`, { height: h, diameterTop: 0.01, diameterBottom: 0.2, tessellation: 6 }, scene), headNode, plain(scene, 'am-horn', [0.42, 0.38, 0.32]));
      t.position.set(0, hh * 0.35, hl * z);
      t.rotation.x = 0.35;
    });
  }
  if (ex.includes('ossicones')) {
    [-1, 1].forEach((side) => {
      const o = add(MeshBuilder.CreateCylinder('ossicone', { height: 0.2, diameter: 0.06, tessellation: 6 }, scene), headNode, dark);
      o.position.set(side * 0.08, hh * 0.6, -hl * 0.05);
    });
  }
  if (ex.includes('goatHorns')) {
    [-1, 1].forEach((side) => {
      const g = add(MeshBuilder.CreateCylinder('goatHorn', { height: 0.22, diameterTop: 0.01, diameterBottom: 0.05, tessellation: 5 }, scene), headNode, plain(scene, 'am-ghorn', [0.5, 0.44, 0.36]));
      g.position.set(side * 0.05, hh * 0.55, -hl * 0.1);
      g.rotation.x = -0.6;
    });
  }
  if (ex.includes('beard')) {
    const b = add(MeshBuilder.CreateCylinder('beard', { height: 0.12, diameterTop: 0.05, diameterBottom: 0.01, tessellation: 5 }, scene), headNode, coat);
    b.position.set(0, -hh * 0.5, hl * 0.45);
  }
  if (ex.includes('mane')) {
    const mane = add(MeshBuilder.CreateSphere('mane', { diameter: 1, segments: 8 }, scene), headNode, plain(scene, 'am-mane', [0.42, 0.26, 0.12]));
    mane.scaling.set(hw * 2.1, hh * 2.1, hl * 1.2);
    mane.position.z = -hl * 0.15;
  }
  if (ex.includes('crestMane')) {
    const crest = add(MeshBuilder.CreateBox('crest', { width: 0.06, height: spec.neckLen * 0.95, depth: 0.12 }, scene), neckPivot, a.species === 'zebra' ? dark : plain(scene, 'am-crest', [0.5, 0.3, 0.15]));
    crest.position.set(0, spec.neckLen / 2, -spec.neckD * 0.45);
  }

  // Tail
  const tailPivot = new TransformNode('tailPivot', scene);
  tailPivot.parent = body;
  tailPivot.position.set(0, H * 0.2, -L * 0.48);
  tailPivot.rotation.x = 2.7;
  const tail = add(MeshBuilder.CreateCylinder('tail', { height: spec.tail, diameterTop: 0.08 * W, diameterBottom: 0.03, tessellation: 5 }, scene), tailPivot, coat);
  tail.position.y = spec.tail / 2;
  if (ex.includes('tuft')) {
    const tuft = add(MeshBuilder.CreateSphere('tuft', { diameter: 0.14 + W * 0.05, segments: 5 }, scene), tailPivot, dark);
    tuft.position.y = spec.tail;
  }

  let phase = Math.random() * 10;
  let idlePhase = phase;
  let lie = 0;
  const baseNeck = spec.neckTilt;
  const view: AnimalView = {
    root, meshes,
    update(s, dt) {
      const k = bodyScale(s);
      root.scaling.setAll(k);
      const moving = s.speed > 0.05;
      idlePhase += dt;
      const stride = Math.min(1, s.speed / 2);
      phase += dt * (moving ? (2.2 + s.speed * 2.2) / Math.max(0.5, legLen) : 0);
      const swing = Math.sin(phase) * (0.25 + stride * 0.35);
      const sleeping = s.action === 'sleep' && !moving;
      lie += ((sleeping ? 1 : 0) - lie) * Math.min(1, dt * 2);
      legs.forEach((leg, i) => {
        const diag = i === 0 || i === 3 ? 1 : -1;
        leg.rotation.x = moving ? swing * diag : leg.rotation.x * 0.85;
        if (lie > 0.01) leg.rotation.x = (i < 2 ? -1.3 : 1.3) * lie;
      });
      body.position.y = (legLen + H * 0.42) * (1 - lie * 0.55) + (moving ? Math.abs(Math.cos(phase)) * 0.03 * legLen : Math.sin(phase * 0.3 + performance.now() * 0.0015) * 0.01);
      const lowered = PACE_EAT.has(s.action) && !moving ? 1 : 0;
      const targetNeck = baseNeck + lowered * (a.species === 'giraffe' ? 0.9 : 1.1) - (lie > 0.5 ? 0.2 : 0);
      neckPivot.rotation.x += (targetNeck - neckPivot.rotation.x) * Math.min(1, dt * 3);
      tailPivot.rotation.z = Math.sin(idlePhase * 2 + phase) * (sleeping ? 0.04 : 0.35);
      headNode.rotation.x = headRest + (lowered ? Math.sin(idlePhase * 4) * 0.07 : Math.sin(idlePhase * 1.2) * 0.045);
      ears.forEach((ear, i) => {
        const side = i === 0 ? -1 : 1;
        ear.rotation.y = side * Math.sin(idlePhase * (a.species === 'elephant' ? 2.6 : 1.7) + i) * (sleeping ? 0.025 : a.species === 'elephant' ? 0.26 : 0.13);
      });
      trunkJoints.forEach((joint, i) => {
        const reach = lowered ? (s.action === 'drink' ? -0.08 : 0.7) : 0.35;
        joint.rotation.x += (reach + Math.sin(idlePhase * 2 - i * 0.6) * (sleeping ? 0.04 : 0.13) - joint.rotation.x) * Math.min(1, dt * 4);
      });
      bandage.setEnabled(s.injured);
    },
    setVisible(v) { root.setEnabled(v); },
    dispose() { root.dispose(); },
  };
  return view;
}

function buildRabbit(scene: Scene, a: AnimalState): AnimalView {
  const root = new TransformNode(`animal-${a.id}`, scene);
  const fur = speciesMat(scene, 'rabbit', [0.68, 0.58, 0.48], a.genes.hue);
  const white = plain(scene, 'am-white', [0.95, 0.94, 0.92]);
  const meshes: Mesh[] = [];
  const mk = (m: Mesh, mat: StandardMaterial, parent: TransformNode = root): Mesh => { m.parent = parent; m.material = mat; m.metadata = { animalId: a.id }; meshes.push(m); return m; };
  const body = new TransformNode('rb', scene);
  body.parent = root;
  const torso = mk(MeshBuilder.CreateSphere('torso', { diameter: 1, segments: 10 }, scene), fur, body);
  torso.scaling.set(0.22, 0.22, 0.32);
  torso.position.y = 0.13;
  const head = mk(MeshBuilder.CreateSphere('head', { diameter: 0.17, segments: 8 }, scene), fur, body);
  head.position.set(0, 0.25, 0.15);
  const eyeMat = plain(scene, 'am-rabbit-eye', [0.08, 0.055, 0.035]);
  const noseMat = plain(scene, 'am-rabbit-nose', [0.58, 0.27, 0.29]);
  mk(MeshBuilder.CreateSphere('nose', { diameter: 0.035, segments: 8 }, scene), noseMat, body).position.set(0, 0.23, 0.228);
  [-1, 1].forEach((s) => {
    mk(MeshBuilder.CreateSphere('eye', { diameter: 0.032, segments: 8 }, scene), eyeMat, body).position.set(s * 0.067, 0.27, 0.19);
    const ear = mk(MeshBuilder.CreateSphere('ear', { diameter: 1, segments: 6 }, scene), fur, body);
    ear.scaling.set(0.04, 0.16, 0.025);
    ear.position.set(s * 0.04, 0.38, 0.12);
    ear.rotation.z = s * 0.15;
    const inner = mk(MeshBuilder.CreateSphere('inner-ear', { diameter: 1, segments: 6 }, scene), noseMat, ear);
    inner.scaling.set(0.56, 0.72, 0.18);
    inner.position.z = 0.45;
  });
  mk(MeshBuilder.CreateSphere('tail', { diameter: 0.07, segments: 5 }, scene), white, body).position.set(0, 0.16, -0.17);
  let phase = Math.random() * 6;
  return {
    root, meshes,
    update(s, dt) {
      root.scaling.setAll(bodyScale(s));
      const moving = s.speed > 0.05;
      phase += dt * (moving ? 9 : 0);
      body.position.y = moving ? Math.abs(Math.sin(phase)) * 0.12 : 0;
      body.rotation.x = moving ? -Math.cos(phase) * 0.15 : 0;
    },
    setVisible(v) { root.setEnabled(v); },
    dispose() { root.dispose(); },
  };
}

function buildDuck(scene: Scene, a: AnimalState): AnimalView {
  const root = new TransformNode(`animal-${a.id}`, scene);
  const feathers = speciesMat(scene, 'duck', [0.95, 0.94, 0.9], a.genes.hue);
  const orange = plain(scene, 'am-orange', [0.95, 0.55, 0.12]);
  const meshes: Mesh[] = [];
  const mk = (m: Mesh, mat: StandardMaterial, parent: TransformNode = root): Mesh => { m.parent = parent; m.material = mat; m.metadata = { animalId: a.id }; meshes.push(m); return m; };
  const body = new TransformNode('db', scene);
  body.parent = root;
  const torso = mk(MeshBuilder.CreateSphere('torso', { diameter: 1, segments: 10 }, scene), feathers, body);
  torso.scaling.set(0.22, 0.2, 0.36);
  torso.position.y = 0.2;
  const head = mk(MeshBuilder.CreateSphere('head', { diameter: 0.14, segments: 8 }, scene), feathers, body);
  head.position.set(0, 0.38, 0.14);
  const bill = mk(MeshBuilder.CreateBox('bill', { width: 0.06, height: 0.025, depth: 0.09 }, scene), orange, body);
  bill.position.set(0, 0.37, 0.23);
  const eyeMat = plain(scene, 'am-duck-eye', [0.07, 0.055, 0.035]);
  [-1, 1].forEach((side) => {
    mk(MeshBuilder.CreateSphere('eye', { diameter: 0.025, segments: 6 }, scene), eyeMat, head).position.set(side * 0.058, 0.018, 0.035);
    const wing = mk(MeshBuilder.CreateSphere('wing', { diameter: 1, segments: 10 }, scene), feathers, body);
    wing.scaling.set(0.075, 0.13, 0.25);
    wing.position.set(side * 0.095, 0.22, -0.015);
  });
  const legs = [-1, 1].map((s) => {
    const l = mk(MeshBuilder.CreateCylinder('leg', { height: 0.12, diameter: 0.025 }, scene), orange, body);
    l.position.set(s * 0.05, 0.06, 0);
    return l;
  });
  let phase = Math.random() * 6;
  return {
    root, meshes,
    update(s, dt) {
      root.scaling.setAll(bodyScale(s));
      const moving = s.speed > 0.05;
      phase += dt * (moving ? 10 : 0);
      body.rotation.z = moving ? Math.sin(phase) * 0.18 : 0;
      legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(phase + i * Math.PI) * 0.6 : 0; });
      head.position.y = PACE_EAT.has(s.action) && !moving ? 0.22 : 0.38;
      bill.position.y = head.position.y - 0.01;
    },
    setVisible(v) { root.setEnabled(v); },
    dispose() { root.dispose(); },
  };
}

export function buildAnimalView(scene: Scene, a: AnimalState): AnimalView {
  if (a.species === 'rabbit') return buildRabbit(scene, a);
  if (a.species === 'duck') return buildDuck(scene, a);
  return buildQuad(scene, a, SPECS[a.species] ?? SPECS.goat);
}

/** Simple ranger figure for the player (placeholder). */
export function buildRanger(scene: Scene): { root: TransformNode; meshes: Mesh[]; animate(speed: number, dt: number): void } {
  const root = new TransformNode('ranger', scene);
  const khaki = plain(scene, 'r-khaki', [0.64, 0.58, 0.42]);
  const olive = plain(scene, 'r-olive', [0.36, 0.38, 0.24]);
  const skin = plain(scene, 'r-skin', [0.78, 0.6, 0.45]);
  const boots = plain(scene, 'r-boots', [0.25, 0.18, 0.12]);
  const meshes: Mesh[] = [];
  const mk = (m: Mesh, mat: StandardMaterial, parent: TransformNode = root): Mesh => { m.parent = parent; m.material = mat; meshes.push(m); return m; };
  const torso = mk(MeshBuilder.CreateCapsule('torso', { height: 0.75, radius: 0.22 }, scene), khaki);
  torso.position.y = 1.18;
  const head = mk(MeshBuilder.CreateSphere('head', { diameter: 0.28, segments: 10 }, scene), skin);
  head.position.y = 1.7;
  const brim = mk(MeshBuilder.CreateCylinder('brim', { height: 0.03, diameter: 0.5 }, scene), olive);
  brim.position.y = 1.8;
  const crown = mk(MeshBuilder.CreateCylinder('crown', { height: 0.14, diameter: 0.28 }, scene), olive);
  crown.position.y = 1.88;
  const pack = mk(MeshBuilder.CreateBox('pack', { width: 0.32, height: 0.4, depth: 0.16 }, scene), olive);
  pack.position.set(0, 1.25, -0.24);
  const limbs = [[-0.12, 0.8, 0.13, olive], [0.12, 0.8, 0.13, olive], [-0.3, 1.3, 0.09, khaki], [0.3, 1.3, 0.09, khaki]].map(([x, y, d, m], i) => {
    const p = new TransformNode(`limb${i}`, scene);
    p.parent = root;
    p.position.set(x as number, y as number, 0);
    const len = i < 2 ? 0.8 : 0.6;
    const c = mk(MeshBuilder.CreateCylinder('limb', { height: len, diameter: (d as number) * 1.4 }, scene), m as StandardMaterial, p);
    c.position.y = -len / 2;
    if (i < 2) mk(MeshBuilder.CreateBox('boot', { width: 0.14, height: 0.1, depth: 0.24 }, scene), boots, p).position.set(0, -len, 0.04);
    return p;
  });
  let phase = 0;
  return {
    root, meshes,
    animate(speed, dt) {
      phase += dt * speed * 2.6;
      const sw = speed > 0.1 ? Math.sin(phase) * Math.min(0.8, 0.25 + speed * 0.1) : 0;
      limbs[0].rotation.x = sw; limbs[1].rotation.x = -sw; limbs[2].rotation.x = -sw * 0.8; limbs[3].rotation.x = sw * 0.8;
    },
  };
}
