// Analytic terrain height + walkable surfaces + 2D collision. Engine-free.
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-loop-statements, ts-patterns/no-param-reassign -- geometry & collision maths: hot path, coordinates in metres */
import { DECK, GATES, PATHS, PONDS, POI, WORLD_HALF, ZONES } from '../sim/layout';

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

export function pathDistance(x: number, z: number): { d: number; w: number } {
  let best = { d: Infinity, w: 0 };
  for (const p of PATHS) {
    for (let i = 0; i < p.pts.length - 1; i++) {
      const d = distToSegment(x, z, p.pts[i][0], p.pts[i][1], p.pts[i + 1][0], p.pts[i + 1][1]);
      if (d < best.d) best = { d, w: p.w };
    }
  }
  return best;
}

/** Natural ground height before flattening. */
function rawHeight(x: number, z: number): number {
  const rolling = 1.6 * Math.sin(x * 0.021) * Math.cos(z * 0.018) + 0.9 * Math.sin(x * 0.053 + 1.3) * Math.sin(z * 0.047 + 0.4) + 0.35 * Math.sin(x * 0.13 + z * 0.11);
  const r = Math.max(Math.abs(x), Math.abs(z));
  const rim = r > WORLD_HALF - 25 ? (r - (WORLD_HALF - 25)) ** 1.35 * 0.9 : 0;
  const kopje = 7 * Math.exp(-((x + 160) ** 2 + (z - 150) ** 2) / 500); // rocky hill in the lion area
  const ridge = 7 * Math.exp(-((x - 126) ** 2 + (z - 110) ** 2) / 110); // waterfall cliff
  return rolling + rim + kopje + ridge;
}

export const WATER_LEVEL = -1.2;

/** Height of the ground at (x, z). Paths and the plaza are flattened; ponds are carved. */
export function terrainHeight(x: number, z: number): number {
  let h = rawHeight(x, z);
  const { d, w } = pathDistance(x, z);
  const hub = ZONES.hub.rect;
  const inHub = x > hub.minX && x < hub.maxX && z > hub.minZ && z < hub.maxZ ? 1 : 0;
  const flatten = Math.max(1 - smooth(w * 0.5, w * 0.5 + 6, d), inHub * 0.75);
  h = h * (1 - flatten * 0.8);
  for (const p of PONDS) {
    const pd = Math.hypot(x - p.x, z - p.z);
    h -= 3.2 * (1 - smooth(p.r * 0.55, p.r * 1.15, pd));
  }
  return h;
}

/** Height a person stands at: ground or the raised lion-viewing deck/ramp. */
export function walkHeight(x: number, z: number): number {
  const g = terrainHeight(x, z);
  if (x >= DECK.minX && x <= DECK.maxX) {
    if (z >= DECK.minZ && z <= DECK.maxZ) return Math.max(g, terrainHeight(DECK.minX, DECK.minZ) + DECK.height);
    if (z >= DECK.rampMinZ && z < DECK.minZ && x <= DECK.minX + 6) {
      const t = (z - DECK.rampMinZ) / (DECK.minZ - DECK.rampMinZ);
      return Math.max(g, g + t * DECK.height);
    }
  }
  return g;
}

export interface Segment { ax: number; az: number; bx: number; bz: number; tag?: string; }
export interface Circle { x: number; z: number; r: number; tag?: string; }

/** Static + dynamic colliders. Build mode adds/removes entries by tag. */
export class Colliders {
  segments: Segment[] = [];
  circles: Circle[] = [];

  addBox(cx: number, cz: number, w: number, d: number, rot = 0, tag?: string): void {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([px, pz]) => [cx + px * c + pz * s, cz - px * s + pz * c]);
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      this.segments.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], tag });
    }
  }

  removeTag(tag: string): void {
    this.segments = this.segments.filter((s) => s.tag !== tag);
    this.circles = this.circles.filter((c) => c.tag !== tag);
  }

  /** Push a circle of `radius` at pos out of all colliders. Returns true if it hit something. */
  resolve(pos: { x: number; z: number }, radius: number): boolean {
    let hit = false;
    for (const s of this.segments) {
      if (Math.abs(pos.x - (s.ax + s.bx) / 2) > Math.abs(s.ax - s.bx) / 2 + radius + 1) continue;
      if (Math.abs(pos.z - (s.az + s.bz) / 2) > Math.abs(s.az - s.bz) / 2 + radius + 1) continue;
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((pos.x - s.ax) * dx + (pos.z - s.az) * dz) / len2));
      const qx = s.ax + t * dx;
      const qz = s.az + t * dz;
      const d = Math.hypot(pos.x - qx, pos.z - qz);
      if (d < radius && d > 1e-6) {
        pos.x = qx + ((pos.x - qx) / d) * radius;
        pos.z = qz + ((pos.z - qz) / d) * radius;
        hit = true;
      }
    }
    for (const c of this.circles) {
      const d = Math.hypot(pos.x - c.x, pos.z - c.z);
      const min = c.r + radius;
      if (d < min && d > 1e-6) {
        pos.x = c.x + ((pos.x - c.x) / d) * min;
        pos.z = c.z + ((pos.z - c.z) / d) * min;
        hit = true;
      }
    }
    const lim = WORLD_HALF - 8;
    pos.x = Math.max(-lim, Math.min(lim, pos.x));
    pos.z = Math.max(-lim, Math.min(lim, pos.z));
    return hit;
  }
}

/** Fence segments for every habitat perimeter, leaving gate gaps. */
export function habitatFenceSegments(): Array<Segment & { zone: string; glass: boolean }> {
  const out: Array<Segment & { zone: string; glass: boolean }> = [];
  for (const zone of ['safari', 'lions', 'farm', 'rescue'] as const) {
    const r = ZONES[zone].rect;
    const sides = [
      { side: 'minZ', a: [r.minX, r.minZ], b: [r.maxX, r.minZ], axis: 0 },
      { side: 'maxX', a: [r.maxX, r.minZ], b: [r.maxX, r.maxZ], axis: 1 },
      { side: 'maxZ', a: [r.maxX, r.maxZ], b: [r.minX, r.maxZ], axis: 0 },
      { side: 'minX', a: [r.minX, r.maxZ], b: [r.minX, r.minZ], axis: 1 },
    ];
    for (const s of sides) {
      const gate = (GATES[zone] ?? []).find((g) => g.side === s.side);
      const glass = zone === 'lions' && s.side === 'minZ';
      if (!gate) { out.push({ ax: s.a[0], az: s.a[1], bx: s.b[0], bz: s.b[1], zone, glass }); continue; }
      const lo = Math.min(gate.from, gate.to);
      const hi = Math.max(gate.from, gate.to);
      const along = (p: number[]): number => p[s.axis];
      const at = (v: number): [number, number] => (s.axis === 0 ? [v, s.a[1]] : [s.a[0], v]);
      const [p0, p1] = along(s.a) < along(s.b) ? [s.a, s.b] : [s.b, s.a];
      const g0 = at(lo);
      const g1 = at(hi);
      out.push({ ax: p0[0], az: p0[1], bx: g0[0], bz: g0[1], zone, glass });
      out.push({ ax: g1[0], az: g1[1], bx: p1[0], bz: p1[1], zone, glass });
    }
  }
  return out;
}

export const nearPoi = (x: number, z: number, id: keyof typeof POI, radius: number): boolean => Math.hypot(x - POI[id].x, z - POI[id].z) < radius;
