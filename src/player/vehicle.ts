// Drivable safari jeep: arcade bicycle-model steering, acceleration/braking,
// collision response, terrain-following suspension, passenger seats, lights.
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-param-reassign -- vehicle dimensions (m) and handling constants; scene-graph wiring sets mesh.parent/material */
import { Color3, Mesh, MeshBuilder, StandardMaterial, TransformNode, Vector3, type Scene } from '@babylonjs/core';
import { terrainHeight, type Colliders } from '../world/terrain';
import { signTexture } from '../world/textures';

const H = {
  accel: 7, brake: 14, drag: 0.6, roll: 1.2, maxFwd: 17, maxRev: 5, wheelBase: 2.7, maxSteer: 0.55, steerSpeed: 2.6, radius: 2.1, wheelR: 0.45,
};

export interface JeepState { x: number; z: number; heading: number; speed: number; }

export class Jeep {
  readonly root: TransformNode;
  readonly meshes: Mesh[] = [];
  private wheels: TransformNode[] = [];
  private lights: StandardMaterial;
  private steer = 0;
  state: JeepState;
  occupied = false;

  constructor(scene: Scene, start: { x: number; z: number; heading: number }) {
    this.state = { ...start, speed: 0 };
    this.root = new TransformNode('jeep', scene);
    const m = (n: string, c: [number, number, number], spec = 0.1): StandardMaterial => {
      const mm = new StandardMaterial(n, scene);
      mm.diffuseColor = new Color3(...c);
      mm.specularColor = new Color3(spec, spec, spec);
      return mm;
    };
    const paint = m('jeepPaint', [0.78, 0.68, 0.45], 0.25);
    const canvas = m('jeepCanvas', [0.62, 0.52, 0.34]);
    const black = m('jeepBlack', [0.08, 0.08, 0.08]);
    const steel = m('jeepSteel', [0.35, 0.35, 0.33], 0.5);
    const seat = m('jeepSeat', [0.3, 0.2, 0.12]);
    this.lights = m('jeepLights', [1, 1, 0.9]);
    const tail = m('jeepTail', [0.9, 0.1, 0.05]);
    tail.emissiveColor = new Color3(0.5, 0.02, 0);
    const add = (mesh: Mesh, mat: StandardMaterial, parent: TransformNode = this.root): Mesh => { mesh.parent = parent; mesh.material = mat; this.meshes.push(mesh); return mesh; };
    const body = add(MeshBuilder.CreateBox('jBody', { width: 2, height: 0.75, depth: 4.4 }, scene), paint);
    body.position.y = 0.95;
    const hood = add(MeshBuilder.CreateBox('jHood', { width: 1.9, height: 0.35, depth: 1.3 }, scene), paint);
    hood.position.set(0, 1.45, 1.5);
    const side = new StandardMaterial('jSide', scene);
    side.diffuseTexture = signTexture(scene, [{ text: 'SAARAH SAFARI', size: 120, color: '#3a2a12' }], 1024, 160, '#c8b07a');
    side.specularColor = new Color3(0.1, 0.1, 0.1);
    [-1, 1].forEach((s) => {
      const panel = add(MeshBuilder.CreatePlane('jPanel', { width: 2.6, height: 0.4 }, scene), side);
      panel.position.set(s * 1.005, 1.0, -0.4);
      panel.rotation.y = s * -Math.PI / 2;
    });
    // roll cage + canvas roof
    [[-0.92, 0.6], [0.92, 0.6], [-0.92, -2], [0.92, -2], [-0.92, -0.7], [0.92, -0.7]].forEach(([x, z]) => {
      add(MeshBuilder.CreateCylinder('jBar', { height: 1.5, diameter: 0.08 }, scene), steel).position.set(x, 2.05, z);
    });
    const roof = add(MeshBuilder.CreateBox('jRoof', { width: 2.1, height: 0.1, depth: 3 }, scene), canvas);
    roof.position.set(0, 2.82, -0.7);
    const screen = add(MeshBuilder.CreateBox('jScreen', { width: 1.9, height: 0.7, depth: 0.05 }, scene), steel);
    screen.position.set(0, 1.95, 0.75);
    screen.visibility = 0.35;
    [[-0.5, 0.1], [0.5, 0.1], [-0.5, -1.1], [0.5, -1.1], [0, -1.9]].forEach(([x, z]) => {
      add(MeshBuilder.CreateBox('jSeat', { width: 0.7, height: 0.6, depth: 0.6 }, scene), seat).position.set(x, 1.55, z);
    });
    const spare = add(MeshBuilder.CreateCylinder('jSpare', { height: 0.3, diameter: 0.95, tessellation: 16 }, scene), black);
    spare.rotation.x = Math.PI / 2;
    spare.position.set(0, 1.25, -2.4);
    [-0.65, 0.65].forEach((x) => {
      const hl = add(MeshBuilder.CreateSphere('jHead', { diameter: 0.25 }, scene), this.lights);
      hl.position.set(x, 1.4, 2.2);
      add(MeshBuilder.CreateBox('jTail', { width: 0.2, height: 0.15, depth: 0.05 }, scene), tail).position.set(x * 1.2, 1.05, -2.21);
    });
    [[-1.02, 1.45], [1.02, 1.45], [-1.02, -1.35], [1.02, -1.35]].forEach(([x, z], i) => {
      const pivot = new TransformNode(`wheelPivot${i}`, scene);
      pivot.parent = this.root;
      pivot.position.set(x, H.wheelR, z);
      const spin = new TransformNode(`wheelSpin${i}`, scene);
      spin.parent = pivot;
      const tyre = add(MeshBuilder.CreateCylinder('jTyre', { height: 0.38, diameter: H.wheelR * 2, tessellation: 16 }, scene), black, spin);
      tyre.rotation.z = Math.PI / 2;
      const hub = add(MeshBuilder.CreateCylinder('jHub', { height: 0.4, diameter: 0.4, tessellation: 8 }, scene), steel, spin);
      hub.rotation.z = Math.PI / 2;
      this.wheels.push(pivot);
    });
    this.meshes.forEach((mm) => { mm.metadata = { vehicle: 'jeep' }; });
    this.place(0);
  }

  /** Drive with throttle/steer in [-1,1]. */
  update(dt: number, input: { x: number; y: number } | null, colliders: Colliders, daylight: number): { bumped: boolean } {
    const s = this.state;
    const throttle = input?.y ?? 0;
    const steerIn = input?.x ?? 0;
    this.steer += (steerIn * H.maxSteer - this.steer) * Math.min(1, dt * H.steerSpeed);
    if (throttle > 0) s.speed += (s.speed < 0 ? H.brake : H.accel) * throttle * dt;
    else if (throttle < 0) s.speed += (s.speed > 0 ? H.brake : H.accel) * throttle * dt;
    else s.speed -= Math.sign(s.speed) * Math.min(Math.abs(s.speed), (H.roll + Math.abs(s.speed) * H.drag * 0.1) * dt);
    s.speed = Math.max(-H.maxRev, Math.min(H.maxFwd, s.speed));
    s.heading += (s.speed / H.wheelBase) * Math.tan(this.steer) * dt;
    const next = { x: s.x + Math.sin(s.heading) * s.speed * dt, z: s.z + Math.cos(s.heading) * s.speed * dt };
    const bumped = colliders.resolve(next, H.radius);
    if (bumped && Math.abs(s.speed) > 1) s.speed *= -0.25;
    s.x = next.x;
    s.z = next.z;
    this.place(dt);
    this.lights.emissiveColor = daylight < 0.45 && this.occupied ? new Color3(1, 0.95, 0.75) : Color3.Black();
    return { bumped };
  }

  private place(dt: number): void {
    const s = this.state;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    const hf = terrainHeight(s.x + fx * 1.4, s.z + fz * 1.4);
    const hb = terrainHeight(s.x - fx * 1.4, s.z - fz * 1.4);
    const hl = terrainHeight(s.x - fz * 1, s.z + fx * 1);
    const hr = terrainHeight(s.x + fz * 1, s.z - fx * 1);
    const y = (hf + hb + hl + hr) / 4;
    this.root.position.set(s.x, y, s.z);
    this.root.rotation.set(-Math.atan2(hf - hb, 2.8), s.heading, Math.atan2(hl - hr, 2));
    const spinDelta = (s.speed * dt) / H.wheelR;
    this.wheels.forEach((w, i) => {
      if (i < 2) w.rotation.y = this.steer;
      const spin = w.getChildren()[0] as TransformNode;
      spin.rotation.x += spinDelta;
    });
  }

  seatPosition(): Vector3 {
    return new Vector3(this.state.x, this.root.position.y + 2.1, this.state.z);
  }

  exitPosition(): { x: number; z: number } {
    const s = this.state;
    return { x: s.x - Math.cos(s.heading) * 2.6, z: s.z + Math.sin(s.heading) * 2.6 };
  }
}
