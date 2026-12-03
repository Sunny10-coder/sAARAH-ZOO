// Builds and animates the park environment: terrain, sky, sun, water, waterfall,
// vegetation, fences, buildings, weather. Rendering code only — park rules live in /sim.
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-loop-statements, ts-patterns/no-param-reassign -- scene construction: dimensions/colours in metres & RGB, per-vertex loops */
import {
  Color3, Color4, DirectionalLight, HemisphericLight, Matrix, Mesh, MeshBuilder, ParticleSystem, Quaternion,
  Scene, ShadowGenerator, StandardMaterial, Texture, TransformNode, Vector3, VertexBuffer, VertexData, FresnelParameters, type AbstractMesh,
} from '@babylonjs/core';
import { SkyMaterial } from '@babylonjs/materials/sky/skyMaterial';
import { DECK, FIXTURES, PONDS, POI, WORLD_HALF, ZONES, zoneAt, type FixtureDef } from '../sim/layout';
import { seededRng } from '../sim/animal';
import type { Quality } from '../core/quality';
import { Colliders, habitatFenceSegments, pathDistance, terrainHeight } from './terrain';
import { dotTexture, fallTexture, grassTexture, groundDetail, noiseNormalMap, patchTexture, signTexture } from './textures';

export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm';

export const mat = (scene: Scene, name: string, color: [number, number, number], spec = 0.05): StandardMaterial => {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = new Color3(...color);
  m.specularColor = new Color3(spec, spec, spec);
  return m;
};

const RAIL_HEIGHTS: Record<'glass' | 'tall' | 'low', number[]> = { glass: [0.4], tall: [0.8, 1.7, 2.6], low: [0.55, 1.15] };
const FILL_MAT: Record<string, string> = { meat: 'meat', browse: 'acacia', hay: 'hay', greens: 'leaf', pellets: 'hay' };
const OVERCAST: Record<Weather, number> = { clear: 0, cloudy: 0.45, rain: 0.7, storm: 0.85 };

interface FixtureView { def: FixtureDef; fill: Mesh; maxScale: number; }

const SUNRISE = 6;
const SUNSET = 19.5;
const SUNRISE_DIR = new Vector3(0.75, 0, -0.66);
const SUNSET_DIR = new Vector3(-0.42, 0, 0.91);

export class World {
  readonly colliders = new Colliders();
  sun!: DirectionalLight;
  hemi!: HemisphericLight;
  shadow: ShadowGenerator | null = null;
  terrain!: Mesh;
  private skyMat!: SkyMaterial;
  private waterMat!: StandardMaterial;
  private fallMat!: StandardMaterial;
  private rain!: ParticleSystem;
  private flash = 0;
  private fixtures = new Map<string, FixtureView>();
  private lampMat!: StandardMaterial;
  readonly mats: Record<string, StandardMaterial> = {};
  readonly root: TransformNode;
  private rng = seededRng(2024);
  weather: Weather = 'clear';
  /** Meshes that should cast shadows when created later (animals, vehicles, builds). */
  addCaster = (m: AbstractMesh): void => { this.shadow?.addShadowCaster(m, true); };

  constructor(readonly scene: Scene, readonly quality: Quality) {
    this.root = new TransformNode('world', scene);
    this.makeMaterials();
    this.buildSky();
    this.buildLights();
    this.buildTerrain();
    this.buildWater();
    this.buildWaterfall();
    this.buildFences();
    this.buildBuildings();
    this.buildFixtures();
    this.buildVegetation();
    this.buildRain();
  }

  private makeMaterials(): void {
    const s = this.scene;
    const m = this.mats;
    m.wood = mat(s, 'wood', [0.45, 0.31, 0.18]);
    m.darkWood = mat(s, 'darkWood', [0.3, 0.2, 0.12]);
    m.stone = mat(s, 'stone', [0.62, 0.56, 0.48]);
    m.rock = mat(s, 'rock', [0.55, 0.47, 0.38]);
    m.rock.bumpTexture = noiseNormalMap(s, 'rockN', 128, 6, 3);
    m.thatch = mat(s, 'thatch', [0.66, 0.53, 0.3]);
    m.white = mat(s, 'white', [0.92, 0.91, 0.86]);
    m.green = mat(s, 'roofGreen', [0.22, 0.42, 0.28]);
    m.red = mat(s, 'barnRed', [0.62, 0.16, 0.12]);
    m.hay = mat(s, 'hay', [0.86, 0.72, 0.35]);
    m.meat = mat(s, 'meat', [0.62, 0.18, 0.16]);
    m.leaf = mat(s, 'leaf', [0.3, 0.5, 0.18]);
    m.acacia = mat(s, 'acacia', [0.36, 0.44, 0.17]);
    m.bark = mat(s, 'bark', [0.35, 0.26, 0.18]);
    m.metal = mat(s, 'metal', [0.55, 0.57, 0.6], 0.4);
    m.glass = mat(s, 'glass', [0.6, 0.8, 0.9], 0.8);
    m.glass.alpha = 0.25;
    m.dung = mat(s, 'dung', [0.3, 0.22, 0.12]);
    m.flower = mat(s, 'flower', [0.95, 0.32, 0.12]);
    m.flower.emissiveColor = new Color3(0.2, 0.05, 0);
    this.lampMat = mat(s, 'lamp', [1, 0.9, 0.6]);
    m.lamp = this.lampMat;
  }

  private buildSky(): void {
    const sky = MeshBuilder.CreateBox('sky', { size: 1800 }, this.scene);
    this.skyMat = new SkyMaterial('skyMat', this.scene);
    this.skyMat.backFaceCulling = false;
    this.skyMat.useSunPosition = true;
    this.skyMat.turbidity = 6;
    this.skyMat.rayleigh = 2.2;
    this.skyMat.mieCoefficient = 0.006;
    this.skyMat.mieDirectionalG = 0.85;
    this.skyMat.luminance = 1;
    sky.material = this.skyMat;
    sky.infiniteDistance = true;
    sky.isPickable = false;
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = 0.0028;
  }

  private buildLights(): void {
    this.hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), this.scene);
    this.hemi.groundColor = new Color3(0.35, 0.3, 0.22);
    this.sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.3), this.scene);
    this.sun.position = new Vector3(100, 150, -60);
    if (this.quality.shadows) {
      this.sun.autoUpdateExtends = false;
      this.sun.orthoLeft = -70; this.sun.orthoRight = 70; this.sun.orthoTop = 70; this.sun.orthoBottom = -70;
      this.sun.shadowMinZ = 1; this.sun.shadowMaxZ = 400;
      const sg = new ShadowGenerator(this.quality.shadowSize, this.sun);
      sg.usePercentageCloserFiltering = true;
      sg.bias = 0.0008;
      sg.normalBias = 0.02;
      sg.darkness = 0.35;
      this.shadow = sg;
    }
  }

  private buildTerrain(): void {
    const size = WORLD_HALF * 2;
    const ground = MeshBuilder.CreateGround('terrain', { width: size, height: size, subdivisions: this.quality.terrainSubdiv, updatable: true }, this.scene);
    const pos = ground.getVerticesData(VertexBuffer.PositionKind) as Float32Array;
    const colors = new Float32Array((pos.length / 3) * 4);
    const zoneColor: Record<string, [number, number, number]> = {
      safari: [0.74, 0.63, 0.36], lions: [0.72, 0.57, 0.33], farm: [0.42, 0.6, 0.26], rescue: [0.46, 0.6, 0.3], hub: [0.44, 0.58, 0.28],
    };
    const outside: [number, number, number] = [0.47, 0.55, 0.3];
    const pathCol: [number, number, number] = [0.78, 0.68, 0.5];
    const mud: [number, number, number] = [0.42, 0.34, 0.24];
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i];
      const z = pos[i + 2];
      const y = terrainHeight(x, z);
      pos[i + 1] = y;
      const zone = zoneAt(x, z);
      let c = [...(zone ? zoneColor[zone] : outside)] as [number, number, number];
      // blend toward neighbour zones softly using noise
      const n = Math.sin(x * 0.11) * Math.cos(z * 0.09) * 0.05 + Math.sin(x * 0.37 + z * 0.29) * 0.03;
      c = [c[0] + n, c[1] + n, c[2] + n * 0.5];
      const { d, w } = pathDistance(x, z);
      const pt = Math.max(0, Math.min(1, (w * 0.5 + 0.8 - d) / 1.6));
      c = c.map((v, k) => v * (1 - pt) + pathCol[k] * pt) as [number, number, number];
      for (const p of PONDS) {
        const pd = Math.hypot(x - p.x, z - p.z);
        const mt = Math.max(0, Math.min(1, (p.r * 1.35 - pd) / (p.r * 0.5)));
        c = c.map((v, k) => v * (1 - mt) + mud[k] * mt) as [number, number, number];
      }
      if (y > 4) c = c.map((v, k) => v * 0.8 + [0.5, 0.45, 0.38][k] * 0.2) as [number, number, number];
      const j = (i / 3) * 4;
      colors[j] = c[0]; colors[j + 1] = c[1]; colors[j + 2] = c[2]; colors[j + 3] = 1;
    }
    ground.updateVerticesData(VertexBuffer.PositionKind, pos);
    ground.setVerticesData(VertexBuffer.ColorKind, colors);
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, ground.getIndices() as number[], normals);
    ground.updateVerticesData(VertexBuffer.NormalKind, normals);
    ground.refreshBoundingInfo();
    const m = new StandardMaterial('terrainMat', this.scene);
    const detail = groundDetail(this.scene);
    detail.uScale = 90; detail.vScale = 90;
    m.diffuseTexture = detail;
    m.specularColor = Color3.Black();
    ground.material = m;
    ground.receiveShadows = true;
    ground.freezeWorldMatrix();
    this.terrain = ground;
  }

  private buildWater(): void {
    const m = new StandardMaterial('water', this.scene);
    m.diffuseColor = new Color3(0.12, 0.3, 0.33);
    m.specularColor = new Color3(1, 0.95, 0.85);
    m.specularPower = 96;
    m.alpha = 0.86;
    const bump = noiseNormalMap(this.scene, 'waterN', 256, 10, 1.4);
    bump.uScale = 6; bump.vScale = 6;
    m.bumpTexture = bump;
    m.emissiveFresnelParameters = new FresnelParameters();
    m.emissiveFresnelParameters.bias = 0.3;
    m.emissiveFresnelParameters.power = 3;
    m.emissiveFresnelParameters.leftColor = new Color3(0.55, 0.62, 0.66);
    m.emissiveFresnelParameters.rightColor = Color3.Black();
    this.waterMat = m;
    for (const p of PONDS) {
      const level = Math.min(...[0, 1, 2, 3, 4, 5].map((k) => terrainHeight(p.x + Math.cos(k) * p.r * 1.05, p.z + Math.sin(k) * p.r * 1.05))) - 0.35;
      const disc = MeshBuilder.CreateDisc(`pond-${p.id}`, { radius: p.r * 1.25, tessellation: 48 }, this.scene);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(p.x, level, p.z);
      disc.material = m;
      disc.isPickable = false;
    }
    // Drinking troughs share the same material via fixture meshes.
  }

  private buildWaterfall(): void {
    const s = this.scene;
    const { x, z } = POI.waterfall;
    const top = terrainHeight(x + 5, z + 6) + 4.5;
    const bottom = terrainHeight(x - 3, z - 4);
    const rocks: Array<[number, number, number, number]> = [
      [x + 6, z + 7, 7, 6], [x - 4, z + 8, 6, 5], [x + 10, z + 1, 5, 4], [x - 8, z + 2, 4.5, 3.5], [x + 1, z + 11, 8, 6.5], [x + 13, z + 9, 5, 5],
    ];
    rocks.forEach(([rx, rz, size, h], i) => {
      const r = MeshBuilder.CreateIcoSphere(`fallRock${i}`, { radius: 1, subdivisions: 2, flat: true }, s);
      r.scaling.set(size, h, size * 0.8);
      r.rotation.y = i * 1.3;
      r.position.set(rx, terrainHeight(rx, rz) + h * 0.35, rz);
      r.material = this.mats.rock;
      this.addCaster(r);
      r.receiveShadows = true;
      this.colliders.circles.push({ x: rx, z: rz, r: size * 0.8 });
    });
    const sheet = MeshBuilder.CreatePlane('waterfall', { width: 4.5, height: top - bottom }, s);
    sheet.position.set(x + 1, (top + bottom) / 2, z + 3.4);
    sheet.rotation.y = Math.PI + 0.35;
    const fm = new StandardMaterial('fallMat', s);
    const ft = fallTexture(s);
    fm.diffuseTexture = ft;
    fm.opacityTexture = ft;
    fm.emissiveColor = new Color3(0.45, 0.5, 0.55);
    fm.backFaceCulling = false;
    sheet.material = fm;
    this.fallMat = fm;
    const spray = new ParticleSystem('spray', 600, s);
    spray.particleTexture = dotTexture(s);
    spray.emitter = new Vector3(x + 1, bottom + 0.3, z + 2.2);
    spray.minEmitBox = new Vector3(-2, 0, -0.5);
    spray.maxEmitBox = new Vector3(2, 0.3, 0.5);
    spray.color1 = new Color4(1, 1, 1, 0.5);
    spray.color2 = new Color4(0.85, 0.95, 1, 0.3);
    spray.colorDead = new Color4(1, 1, 1, 0);
    spray.minSize = 0.4; spray.maxSize = 1.4;
    spray.minLifeTime = 0.6; spray.maxLifeTime = 1.6;
    spray.emitRate = 220;
    spray.direction1 = new Vector3(-1, 2, -1.5);
    spray.direction2 = new Vector3(1, 3.5, -0.5);
    spray.gravity = new Vector3(0, -4, 0);
    spray.minEmitPower = 0.5; spray.maxEmitPower = 1.5;
    spray.start();
  }

  private buildFences(): void {
    const s = this.scene;
    const post = MeshBuilder.CreateCylinder('fencePost', { height: 1, diameter: 0.18, tessellation: 6 }, s);
    post.material = this.mats.darkWood;
    const rail = MeshBuilder.CreateBox('fenceRail', { size: 1 }, s);
    rail.material = this.mats.wood;
    const postM: number[] = [];
    const railM: number[] = [];
    const push = (arr: number[], m: Matrix): void => { arr.push(...m.toArray()); };
    for (const seg of habitatFenceSegments()) {
      this.colliders.segments.push({ ax: seg.ax, az: seg.az, bx: seg.bx, bz: seg.bz, tag: 'fence' });
      const len = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
      if (len < 0.5) continue;
      const tall = seg.zone === 'lions';
      const h = tall ? 3.2 : 1.4;
      const n = Math.max(1, Math.ceil(len / 3));
      const ang = Math.atan2(seg.bx - seg.ax, seg.bz - seg.az);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const px = seg.ax + (seg.bx - seg.ax) * t;
        const pz = seg.az + (seg.bz - seg.az) * t;
        const y = terrainHeight(px, pz);
        push(postM, Matrix.Compose(new Vector3(1, h + 0.2, 1), Quaternion.Identity(), new Vector3(px, y + (h + 0.2) / 2 - 0.1, pz)));
        if (i === n) continue;
        const qx = seg.ax + (seg.bx - seg.ax) * (t + 0.5 / n);
        const qz = seg.az + (seg.bz - seg.az) * (t + 0.5 / n);
        const qy = terrainHeight(qx, qz);
        const railKind = seg.glass ? 'glass' : (tall ? 'tall' : 'low');
        const rails = RAIL_HEIGHTS[railKind];
        for (const ry of rails) push(railM, Matrix.Compose(new Vector3(0.07, 0.12, len / n), Quaternion.RotationYawPitchRoll(ang, 0, 0), new Vector3(qx, qy + ry, qz)));
      }
      if (seg.glass) {
        const g = MeshBuilder.CreatePlane('lionGlass', { width: len, height: 2.6 }, s);
        g.position.set((seg.ax + seg.bx) / 2, terrainHeight((seg.ax + seg.bx) / 2, seg.az) + 1.9, (seg.az + seg.bz) / 2);
        g.rotation.y = ang + Math.PI / 2;
        g.material = this.mats.glass;
        g.isPickable = false;
      }
    }
    post.thinInstanceSetBuffer('matrix', new Float32Array(postM), 16, true);
    rail.thinInstanceSetBuffer('matrix', new Float32Array(railM), 16, true);
    this.addCaster(post);
    this.addCaster(rail);
  }

  /** A simple building: box walls + roof, with a collider. */
  private building(name: string, x: number, z: number, w: number, d: number, h: number, wall: StandardMaterial, roof: StandardMaterial, rot = 0, roofStyle: 'gable' | 'hip' | 'flat' = 'gable'): TransformNode {
    const s = this.scene;
    const node = new TransformNode(name, s);
    const y = terrainHeight(x, z);
    node.position.set(x, y, z);
    node.rotation.y = rot;
    const walls = MeshBuilder.CreateBox(`${name}-walls`, { width: w, depth: d, height: h }, s);
    walls.position.y = h / 2;
    walls.material = wall;
    walls.parent = node;
    let r: Mesh;
    if (roofStyle === 'gable') {
      r = MeshBuilder.CreateCylinder(`${name}-roof`, { diameter: d * 1.35, height: w * 1.08, tessellation: 3 }, s);
      r.rotation.z = Math.PI / 2;
      r.rotation.x = Math.PI / 2;
      r.scaling.set(1, 1, 0.55);
      r.position.y = h + d * 0.2;
    } else if (roofStyle === 'hip') {
      r = MeshBuilder.CreateCylinder(`${name}-roof`, { diameterTop: 0, diameterBottom: Math.max(w, d) * 1.5, height: h * 0.7, tessellation: 4 }, s);
      r.rotation.y = Math.PI / 4;
      r.scaling.set(w / Math.max(w, d), 1, d / Math.max(w, d));
      r.position.y = h + h * 0.35;
    } else {
      r = MeshBuilder.CreateBox(`${name}-roof`, { width: w * 1.1, depth: d * 1.1, height: 0.4 }, s);
      r.position.y = h + 0.2;
    }
    r.material = roof;
    r.parent = node;
    [walls, r].forEach((mm) => { this.addCaster(mm); mm.receiveShadows = true; });
    // Decorative facade stays inside the existing building footprint/collision.
    const detail = (suffix: string, width: number, height: number, depth: number, px: number, py: number, pz: number, material: StandardMaterial): void => {
      const part = MeshBuilder.CreateBox(`${name}-${suffix}`, { width, height, depth }, s);
      part.parent = node; part.position.set(px, py, pz); part.material = material;
      part.isPickable = false; part.receiveShadows = true;
    };
    if (w >= 4 && h >= 2.2) {
      const front = -d / 2 - 0.025;
      detail('door', Math.min(1.35, w * 0.25), h * 0.72, 0.08, 0, h * 0.36, front, this.mats.darkWood);
      [-1, 1].forEach((side) => {
        const wx = side * w * 0.28;
        detail(`window-${side}`, Math.min(1.6, w * 0.21), h * 0.35, 0.06, wx, h * 0.57, front, this.mats.darkWood);
        detail(`window-cross-${side}`, 0.07, h * 0.35, 0.08, wx, h * 0.57, front - 0.025, this.mats.white);
      });
      detail('base-trim', w, 0.18, 0.1, 0, 0.14, front, this.mats.stone);
    }
    this.colliders.addBox(x, z, w, d, rot, name);
    return node;
  }

  private sign(name: string, lines: Parameters<typeof signTexture>[1], x: number, y: number, z: number, w: number, h: number, rotY: number, bg?: string): Mesh {
    const plane = MeshBuilder.CreatePlane(name, { width: w, height: h, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    const m = new StandardMaterial(`${name}-m`, this.scene);
    m.diffuseTexture = signTexture(this.scene, lines, 1024, Math.round((1024 * h) / w), bg);
    m.emissiveColor = new Color3(0.35, 0.35, 0.35);
    m.specularColor = Color3.Black();
    plane.material = m;
    plane.position.set(x, y, z);
    plane.rotation.y = rotY;
    return plane;
  }

  private buildBuildings(): void {
    const s = this.scene;
    const M = this.mats;
    // Main gate
    const gz = POI.gate.z + 6;
    const gy = terrainHeight(0, gz);
    [-9, 9].forEach((gx, i) => {
      const p = MeshBuilder.CreateBox(`gatePillar${i}`, { width: 3, depth: 3, height: 9 }, s);
      p.position.set(gx, gy + 4.5, gz);
      p.material = M.rock;
      this.addCaster(p);
      this.colliders.addBox(gx, gz, 3, 3, 0, 'gate');
      const leaves = MeshBuilder.CreateSphere(`gateVines${i}`, { diameter: 3.6, segments: 6 }, s);
      leaves.scaling.set(1, 0.6, 1);
      leaves.position.set(gx, gy + 9, gz);
      leaves.material = M.leaf;
    });
    const beam = MeshBuilder.CreateBox('gateBeam', { width: 22, depth: 2.4, height: 1.2 }, s);
    beam.position.set(0, gy + 8.6, gz);
    beam.material = M.darkWood;
    this.sign('gateSign', [
      { text: 'SAARAH ZOO', size: 150, color: '#ffc928' },
      { text: 'Explore · Care · Discover', size: 56, color: '#f6ecd2', font: '700' },
    ], 0, gy + 6.6, gz - 1.25, 16, 4.2, 0);
    // Lodge (visitor centre)
    this.building('lodge', POI.lodge.x, POI.lodge.z, 18, 11, 4.5, M.stone, M.thatch, 0.2, 'hip');
    this.sign('lodgeSign', [{ text: 'SAFARI LODGE', size: 120, color: '#ffe7a8' }], POI.lodge.x + 1.2, terrainHeight(POI.lodge.x, POI.lodge.z) + 3.2, POI.lodge.z - 5.7, 8, 1.6, 0.2);
    // Food & supply store
    this.building('store', POI.store.x - 5, POI.store.z, 8, 6, 3.4, M.wood, M.green, Math.PI / 2, 'gable');
    this.sign('storeSign', [{ text: 'FOOD & SUPPLY', size: 110, color: '#fff2c4' }], POI.store.x - 0.8, terrainHeight(POI.store.x, POI.store.z) + 3, POI.store.z, 6.5, 1.3, -Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const c = MeshBuilder.CreateBox(`crate${i}`, { size: 0.9 }, s);
      const cx = POI.store.x + (i % 3) * 1.1 - 0.5;
      const cz = POI.store.z - 3 + Math.floor(i / 3) * 1.1;
      c.position.set(cx, terrainHeight(cx, cz) + 0.45, cz);
      c.material = i % 2 ? M.hay : M.wood;
      this.addCaster(c);
    }
    // Veterinary hospital
    this.building('vet', POI.vet.x, POI.vet.z, 22, 13, 5, M.white, M.green, 0, 'gable');
    this.sign('vetSign', [{ text: '✚ WILDLIFE HOSPITAL', size: 100, color: '#ffffff' }], POI.vet.x, terrainHeight(POI.vet.x, POI.vet.z) + 4, POI.vet.z - 6.6, 12, 1.8, 0, '#1f6b3a');
    this.sign('rescueSign', [{ text: 'RESCUE NURSERY', size: 110, color: '#fff3c9' }], 97, terrainHeight(97, -128) + 2.4, -128, 6, 1.2, -Math.PI / 2);
    // Barn
    this.building('barn', POI.barn.x, POI.barn.z, 14, 10, 5, M.red, M.darkWood, 0, 'gable');
    this.sign('farmSign', [{ text: "KIDS' DISCOVERY FARM", size: 90, color: '#fff3c9' }], -71, terrainHeight(-71, -96) + 2.4, -96, 8, 1.2, Math.PI / 2);
    // Open shelters (posts + thatch) — safari, rescue
    const shelter = (name: string, x: number, z: number, w: number): void => {
      const y = terrainHeight(x, z);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz], i) => {
        const p = MeshBuilder.CreateCylinder(`${name}-p${i}`, { height: 3.6, diameter: 0.3 }, s);
        p.position.set(x + sx * w * 0.45, y + 1.8, z + sz * w * 0.45);
        p.material = M.darkWood;
      });
      const roof = MeshBuilder.CreateCylinder(`${name}-roof`, { diameterTop: 0, diameterBottom: w * 1.5, height: 2.2, tessellation: 10 }, s);
      roof.position.set(x, y + 4.6, z);
      roof.material = M.thatch;
      this.addCaster(roof);
    };
    shelter('safariShelter', 160, 30, 9);
    shelter('rescueShelter', 132, -122, 7);
    // Lion kopje rocks
    for (let i = 0; i < 7; i++) {
      const rx = -168 + Math.cos(i * 0.9) * 8;
      const rz = 156 + Math.sin(i * 1.3) * 7;
      const r = MeshBuilder.CreateIcoSphere(`kopje${i}`, { radius: 2 + (i % 3), subdivisions: 2, flat: true }, s);
      r.scaling.y = 0.7;
      r.position.set(rx, terrainHeight(rx, rz) + 0.8, rz);
      r.material = M.rock;
      this.addCaster(r);
    }
    this.buildDeck();
    // Signpost at the hub junction
    const sy = terrainHeight(4, -112);
    const pole = MeshBuilder.CreateCylinder('signPole', { height: 4.2, diameter: 0.25 }, s);
    pole.position.set(4, sy + 2.1, -112);
    pole.material = M.darkWood;
    const boards: Array<[string, number]> = [['SAFARI ZONE ➜', -0.6], ['⬅ KIDS FARM', 0.4], ['RESCUE ➜', 2.4], ['LIONS ⬆', 1.4]];
    boards.forEach(([t, rot], i) => this.sign(`board${i}`, [{ text: t, size: 120, color: '#fff2c4' }], 4, sy + 3.6 - i * 0.6, -112, 3.2, 0.5, rot));
    // Lamps along the main path (emissive bulbs light up at night)
    for (let lz = -190; lz < -40; lz += 14) {
      [-4.5, 4.5].forEach((lx) => {
        const y = terrainHeight(lx, lz);
        const p = MeshBuilder.CreateCylinder('lampPost', { height: 3.4, diameter: 0.14 }, s);
        p.position.set(lx, y + 1.7, lz);
        p.material = M.metal;
        const b = MeshBuilder.CreateSphere('lampBulb', { diameter: 0.45, segments: 6 }, s);
        b.position.set(lx, y + 3.5, lz);
        b.material = this.lampMat;
      });
    }
    // Benches
    for (let i = 0; i < 8; i++) {
      const bz = -170 + i * 16;
      const bx = i % 2 ? -6.5 : 6.5;
      const b = MeshBuilder.CreateBox(`bench${i}`, { width: 0.6, depth: 2, height: 0.5 }, s);
      b.position.set(bx, terrainHeight(bx, bz) + 0.45, bz);
      b.material = M.wood;
    }
  }

  private buildDeck(): void {
    const s = this.scene;
    const base = terrainHeight(DECK.minX, DECK.minZ);
    const w = DECK.maxX - DECK.minX;
    const d = DECK.maxZ - DECK.minZ;
    const top = MeshBuilder.CreateBox('deck', { width: w, depth: d, height: 0.4 }, s);
    top.position.set((DECK.minX + DECK.maxX) / 2, base + DECK.height - 0.2, (DECK.minZ + DECK.maxZ) / 2);
    top.material = this.mats.wood;
    this.addCaster(top);
    top.receiveShadows = true;
    for (let i = 0; i < 6; i++) {
      const p = MeshBuilder.CreateBox('deckLeg', { width: 0.4, depth: 0.4, height: DECK.height + 2 }, s);
      const px = DECK.minX + 1 + (i % 3) * ((w - 2) / 2);
      const pz = i < 3 ? DECK.minZ + 0.5 : DECK.maxZ - 0.5;
      p.position.set(px, base + DECK.height / 2 - 1, pz);
      p.material = this.mats.darkWood;
    }
    const rampLen = DECK.minZ - DECK.rampMinZ;
    const ramp = MeshBuilder.CreateBox('deckRamp', { width: 6, depth: Math.hypot(rampLen, DECK.height), height: 0.3 }, s);
    ramp.position.set(DECK.minX + 3, base + DECK.height / 2 - 0.1, DECK.rampMinZ + rampLen / 2);
    ramp.rotation.x = -Math.atan2(DECK.height, rampLen);
    ramp.material = this.mats.wood;
    // Railings: deck edges block the player except where the ramp meets it.
    const rail = (ax: number, az: number, bx: number, bz: number): void => {
      const len = Math.hypot(bx - ax, bz - az);
      const r = MeshBuilder.CreateBox('deckRail', { width: 0.1, depth: len, height: 1 }, s);
      r.position.set((ax + bx) / 2, base + DECK.height + 0.5, (az + bz) / 2);
      r.rotation.y = Math.atan2(bx - ax, bz - az);
      r.material = this.mats.darkWood;
      this.colliders.segments.push({ ax, az, bx, bz, tag: 'deck' });
    };
    rail(DECK.minX + 6, DECK.minZ, DECK.maxX, DECK.minZ);
    rail(DECK.maxX, DECK.minZ, DECK.maxX, DECK.maxZ);
    rail(DECK.minX, DECK.minZ, DECK.minX, DECK.maxZ);
    rail(DECK.minX + 6, DECK.rampMinZ, DECK.minX + 6, DECK.minZ);
    this.sign('deckSign', [{ text: 'LION VIEWING DECK', size: 100, color: '#fff3c9' }], DECK.minX + 3, base + 2.6, DECK.rampMinZ - 0.5, 6, 1, Math.PI);
  }

  private buildFixtures(): void {
    for (const f of FIXTURES) this.addFixture(f);
  }

  /** Feeder or trough mesh whose fill level shows the source amount. */
  addFixture(f: FixtureDef): void {
    const s = this.scene;
    const y = terrainHeight(f.x, f.z);
    const tall = f.foods?.includes('browse');
    const box = MeshBuilder.CreateBox(`${f.id}-box`, { width: 2.6, depth: 1.2, height: 0.7 }, s);
    box.position.set(f.x, y + (tall ? 3.2 : 0.35), f.z);
    box.material = f.kind === 'trough' ? this.mats.metal : this.mats.wood;
    box.metadata = { fixtureId: f.id };
    this.addCaster(box);
    if (tall) {
      const pole = MeshBuilder.CreateCylinder(`${f.id}-pole`, { height: 3, diameter: 0.25 }, s);
      pole.position.set(f.x, y + 1.5, f.z);
      pole.material = this.mats.darkWood;
    }
    const fill = MeshBuilder.CreateBox(`${f.id}-fill`, { width: 2.4, depth: 1, height: 0.5 }, s);
    fill.position.set(f.x, box.position.y + 0.15, f.z);
    const firstFood = f.foods?.[0] ?? 'hay';
    fill.material = f.kind === 'trough' ? this.waterMat : (FILL_MAT[firstFood] ? this.mats[FILL_MAT[firstFood]] : this.mats.hay);
    fill.isPickable = false;
    this.fixtures.set(f.id, { def: f, fill, maxScale: 1 });
    this.colliders.addBox(f.x, f.z, 2.6, 1.2, 0, f.id);
  }

  removeFixture(id: string): void {
    this.scene.meshes.filter((m) => m.name.startsWith(`${id}-`)).forEach((m) => m.dispose());
    this.fixtures.delete(id);
    this.colliders.removeTag(id);
  }

  setFixtureLevel(id: string, amount: number): void {
    const v = this.fixtures.get(id);
    if (!v) return;
    const k = Math.max(0.02, amount / 100);
    v.fill.scaling.y = k;
    v.fill.setEnabled(amount > 1);
  }

  private buildVegetation(): void {
    const s = this.scene;
    const q = this.quality;
    const rng = this.rng;
    // Base meshes
    const acaciaTrunk = MeshBuilder.CreateCylinder('acaciaTrunk', { height: 4.2, diameterTop: 0.2, diameterBottom: 0.45, tessellation: 6 }, s);
    acaciaTrunk.position.y = 2.1;
    acaciaTrunk.material = this.mats.bark;
    const acaciaTop = MeshBuilder.CreateSphere('acaciaTop', { diameter: 1, segments: 8 }, s);
    acaciaTop.scaling.set(7, 1.3, 6.5);
    acaciaTop.position.y = 4.5;
    acaciaTop.material = this.mats.acacia;
    const acacia = Mesh.MergeMeshes([acaciaTrunk, acaciaTop], true, true, undefined, false, true) as Mesh;
    acacia.name = 'acacia';
    const roundTrunk = MeshBuilder.CreateCylinder('rtTrunk', { height: 3, diameterTop: 0.3, diameterBottom: 0.5, tessellation: 6 }, s);
    roundTrunk.position.y = 1.5;
    roundTrunk.material = this.mats.bark;
    const crowns = [[0, 4.2, 0, 4.4], [1.1, 3.6, 0.4, 3], [-0.9, 3.8, -0.5, 3.2]].map(([cx, cy, cz, d], i) => {
      const c = MeshBuilder.CreateSphere(`crown${i}`, { diameter: d, segments: 7 }, s);
      c.position.set(cx, cy, cz);
      c.material = this.mats.leaf;
      return c;
    });
    const roundTree = Mesh.MergeMeshes([roundTrunk, ...crowns], true, true, undefined, false, true) as Mesh;
    roundTree.name = 'roundTree';
    const bush = MeshBuilder.CreateSphere('bush', { diameter: 1.8, segments: 6 }, s);
    bush.scaling.y = 0.65;
    bush.material = this.mats.leaf;
    const rock = MeshBuilder.CreateIcoSphere('rock', { radius: 1, subdivisions: 1, flat: true }, s);
    rock.material = this.mats.rock;
    const flower = MeshBuilder.CreateCylinder('flower', { height: 0.9, diameterTop: 0.05, diameterBottom: 0.16, tessellation: 5 }, s);
    flower.material = this.mats.flower;

    const free = (x: number, z: number, clearance: number): boolean => {
      const { d, w } = pathDistance(x, z);
      if (d < w / 2 + clearance) return false;
      if (PONDS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + clearance + 2)) return false;
      if (Math.hypot(x - POI.waterfall.x, z - POI.waterfall.z) < 16) return false;
      if (FIXTURES.some((f) => Math.hypot(x - f.x, z - f.z) < 5)) return false;
      if (this.colliders.segments.some((sg) => sg.tag !== 'fence' && Math.hypot(x - (sg.ax + sg.bx) / 2, z - (sg.az + sg.bz) / 2) < 12)) return false;
      return true;
    };
    const scatter = (mesh: Mesh, count: number, area: () => [number, number], scale: () => number, clearance: number, collide: number): void => {
      const out: number[] = [];
      let placed = 0;
      for (let tries = 0; placed < count && tries < count * 20; tries++) {
        const [x, z] = area();
        if (!free(x, z, clearance)) continue;
        const sc = scale();
        out.push(...Matrix.Compose(new Vector3(sc, sc * (0.85 + rng() * 0.3), sc), Quaternion.RotationYawPitchRoll(rng() * 6.28, 0, 0), new Vector3(x, terrainHeight(x, z) - 0.1, z)).toArray());
        if (collide > 0) this.colliders.circles.push({ x, z, r: collide * sc, tag: 'tree' });
        placed++;
      }
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(out), 16, true);
      mesh.receiveShadows = true;
      this.addCaster(mesh);
    };
    const inRect = (id: keyof typeof ZONES) => (): [number, number] => {
      const r = ZONES[id].rect;
      return [r.minX + 4 + rng() * (r.maxX - r.minX - 8), r.minZ + 4 + rng() * (r.maxZ - r.minZ - 8)];
    };
    const anywhere = (): [number, number] => [(rng() - 0.5) * (WORLD_HALF * 2 - 20), (rng() - 0.5) * (WORLD_HALF * 2 - 20)];
    const outsideHabitats = (): [number, number] => {
      for (;;) {
        const p = anywhere();
        const z = zoneAt(p[0], p[1]);
        if (z === null || z === 'hub') return p;
      }
    };
    const D = q.treeDensity;
    // Acacias in safari & lions — instanced
    const acaciaArea = (): [number, number] => (rng() < 0.78 ? inRect('safari')() : inRect('lions')());
    scatter(acacia, Math.round(55 * D), acaciaArea, () => 0.8 + rng() * 0.6, 4, 0.5);
    scatter(roundTree, Math.round(150 * D), () => (rng() < 0.25 ? inRect('farm')() : outsideHabitats()), () => 0.8 + rng() * 0.7, 3, 0.5);
    scatter(bush, Math.round(220 * D), anywhere, () => 0.6 + rng() * 0.9, 1.5, 0);
    scatter(rock, Math.round(90 * D), () => (rng() < 0.5 ? inRect('lions')() : anywhere()), () => 0.4 + rng() * 1.4, 1.5, 0);
    scatter(flower, Math.round(260 * D), () => [(rng() - 0.5) * 30, -200 + rng() * 170], () => 0.8 + rng() * 0.6, 0.5, 0);

    if (q.grass > 0) {
      const blade = MeshBuilder.CreatePlane('grassTuft', { width: 1.4, height: 0.9 }, s);
      blade.position.y = 0.42;
      const b2 = blade.clone('g2');
      b2.rotation.y = Math.PI / 2;
      blade.bakeCurrentTransformIntoVertices();
      b2.bakeCurrentTransformIntoVertices();
      const tuft = Mesh.MergeMeshes([blade, b2], true, true) as Mesh;
      tuft.name = 'grass';
      const gm = new StandardMaterial('grassMat', s);
      const gt = grassTexture(s);
      gm.diffuseTexture = gt;
      gm.useAlphaFromDiffuseTexture = true;
      gm.transparencyMode = 1; // ALPHATEST
      gm.backFaceCulling = false;
      gm.specularColor = Color3.Black();
      tuft.material = gm;
      const out: number[] = [];
      for (let i = 0; i < q.grass; i++) {
        const [x, z] = rng() < 0.7 ? inRect('safari')() : anywhere();
        if (!free(x, z, 0.5)) continue;
        const sc = 0.7 + rng() * 0.8;
        out.push(...Matrix.Compose(new Vector3(sc, sc, sc), Quaternion.RotationYawPitchRoll(rng() * 6.28, 0, 0), new Vector3(x, terrainHeight(x, z) - 0.05, z)).toArray());
      }
      tuft.thinInstanceSetBuffer('matrix', new Float32Array(out), 16, true);
      tuft.isPickable = false;
    }
    [acacia, roundTree, bush, rock, flower].forEach((m) => { m.isPickable = false; m.freezeWorldMatrix(); });
    // Giraffe-pattern lodge totem as a small landmark near the safari gate
    const totem = MeshBuilder.CreateCylinder('totem', { height: 5, diameter: 0.9 }, s);
    const tm = new StandardMaterial('totemM', s);
    tm.diffuseTexture = patchTexture(s);
    totem.material = tm;
    totem.position.set(30, terrainHeight(30, -16) + 2.5, -16);
  }

  private buildRain(): void {
    const s = this.scene;
    const ps = new ParticleSystem('rain', this.quality.rainParticles, s);
    ps.particleTexture = dotTexture(s);
    ps.emitter = new Vector3(0, 30, 0);
    ps.minEmitBox = new Vector3(-45, 0, -45);
    ps.maxEmitBox = new Vector3(45, 0, 45);
    ps.color1 = new Color4(0.75, 0.8, 0.9, 0.55);
    ps.color2 = new Color4(0.7, 0.75, 0.85, 0.4);
    ps.colorDead = new Color4(0.7, 0.75, 0.85, 0);
    ps.minScaleX = 0.06; ps.maxScaleX = 0.08;
    ps.minScaleY = 0.9; ps.maxScaleY = 1.4;
    ps.minLifeTime = 1.2; ps.maxLifeTime = 1.6;
    ps.direction1 = new Vector3(-1, -25, 0);
    ps.direction2 = new Vector3(1, -28, 1);
    ps.minEmitPower = 1; ps.maxEmitPower = 1.1;
    ps.emitRate = 0;
    ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    ps.start();
    this.rain = ps;
  }

  /** Per-frame: sun/sky from time of day, weather, water animation, shadow frustum follow. */
  update(dt: number, hours: number, focus: Vector3): { daylight: number } {
    // Daylight 06:00–19:30 (matches the sim's night boundary). The sun rises in the south-east and
    // sets in the north-west, i.e. behind the safari as seen from the visitor plaza.
    const dayLen = SUNSET - SUNRISE;
    const isDay = hours >= SUNRISE && hours < SUNSET;
    const t = isDay ? (hours - SUNRISE) / dayLen : 0;
    const nightT = ((hours - SUNSET + 24) % 24) / (24 - dayLen);
    const elevation = isDay ? Math.sin(Math.PI * t) : -Math.sin(Math.PI * nightT) * 0.6;
    const sweep = isDay ? t : 1 - nightT;
    const flat = Vector3.Lerp(SUNRISE_DIR, SUNSET_DIR, sweep);
    const dir = new Vector3(flat.x, elevation * 2.2, flat.z).normalize();
    this.skyMat.sunPosition = dir.scale(100);
    const overcast = OVERCAST[this.weather];
    this.skyMat.turbidity = 5 + overcast * 15;
    this.skyMat.luminance = 1 - overcast * 0.45;
    const day = Math.max(0, Math.min(1, elevation * 3 + 0.35));
    // Golden hour: strongest with the sun just above the horizon, fading by ~20° elevation.
    const golden = Math.max(0, Math.min(1, 1 - (elevation - 0.04) * 3.4)) * Math.min(1, Math.max(0, (elevation + 0.12) * 8)) * (1 - overcast);
    this.sun.direction = dir.scale(-1);
    this.sun.position = focus.subtract(this.sun.direction.scale(180));
    this.sun.intensity = Math.max(0, elevation) * 1.9 * (1 - overcast * 0.6) + golden * 0.9;
    this.sun.diffuse = Color3.Lerp(new Color3(1, 0.97, 0.9), new Color3(1, 0.55, 0.25), golden);
    this.skyMat.rayleigh = 2.2 + golden * 1.6;
    this.skyMat.mieCoefficient = 0.006 + golden * 0.01;
    this.hemi.intensity = 0.3 + day * 0.45 * (1 - overcast * 0.3);
    const hemiDay = Color3.Lerp(new Color3(0.95, 0.95, 1), new Color3(1, 0.78, 0.6), golden);
    this.hemi.diffuse = Color3.Lerp(new Color3(0.42, 0.5, 0.78), hemiDay, day);
    if (this.flash > 0) { this.flash -= dt; this.hemi.intensity += 1.5 * Math.max(0, this.flash); }
    const fogDay = Color3.Lerp(new Color3(0.74, 0.82, 0.9), new Color3(1, 0.62, 0.36), golden);
    const fog = Color3.Lerp(new Color3(0.07, 0.1, 0.18), fogDay, day);
    this.scene.fogColor = Color3.Lerp(fog, new Color3(0.55, 0.58, 0.62), overcast * day);
    this.scene.fogDensity = 0.0022 + overcast * 0.004;
    this.scene.clearColor = new Color4(this.scene.fogColor.r, this.scene.fogColor.g, this.scene.fogColor.b, 1);
    this.lampMat.emissiveColor = day < 0.4 ? new Color3(1, 0.85, 0.5) : Color3.Black();
    // Weather
    const raining = this.weather === 'rain' || this.weather === 'storm';
    this.rain.emitRate = raining ? this.quality.rainParticles * (this.weather === 'storm' ? 0.9 : 0.55) : 0;
    (this.rain.emitter as Vector3).copyFromFloats(focus.x, focus.y + 28, focus.z);
    if (this.weather === 'storm' && Math.random() < dt * 0.08) this.flash = 0.35;
    // Water + waterfall animation
    const wb = this.waterMat.bumpTexture as Texture;
    wb.uOffset += dt * 0.012;
    wb.vOffset += dt * 0.008;
    (this.fallMat.diffuseTexture as Texture).vOffset += dt * 1.4;
    return { daylight: day };
  }

  lightningFlashed(): boolean { return this.flash > 0.3; }

  /** Small brown dung piles keep the cleanliness loop visible. */
  makeDung(x: number, z: number): Mesh {
    const d = MeshBuilder.CreateSphere('dung', { diameter: 0.5, segments: 4 }, this.scene);
    d.scaling.y = 0.45;
    d.position.set(x, terrainHeight(x, z) + 0.08, z);
    d.material = this.mats.dung;
    return d;
  }
}
