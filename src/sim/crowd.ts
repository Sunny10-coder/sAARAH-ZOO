// Render-only crowd sampling: no impact on economy, collision or animal AI.
export type Waypoint = readonly [number, number];
export type Role = 'visitor' | 'keeper' | 'vet' | 'cleaner';
export interface RouteSample { x: number; z: number; heading: number }
export interface Route { points: readonly Waypoint[]; lengths: number[]; total: number }

export function route(points: readonly Waypoint[]): Route {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  return { points, lengths, total: lengths.reduce((sum, x) => sum + x, 0) };
}
export function sampleRoute(r: Route, distance: number): RouteSample {
  if (r.total <= 0) return { x: r.points[0]?.[0] ?? 0, z: r.points[0]?.[1] ?? 0, heading: 0 };
  const wrapped = ((distance % (r.total * 2)) + r.total * 2) % (r.total * 2);
  const reverse = wrapped >= r.total;
  let left = reverse ? r.total * 2 - wrapped : wrapped;
  for (let i = 0; i < r.lengths.length; i++) {
    const len = r.lengths[i];
    if (len <= 0) continue;
    if (left <= len || i === r.lengths.length - 1) {
      const a = r.points[i], b = r.points[i + 1];
      const t = Math.max(0, Math.min(1, left / len));
      return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t,
        heading: Math.atan2(b[0] - a[0], b[1] - a[1]) + (reverse ? Math.PI : 0) };
    }
    left -= len;
  }
  return { x: r.points[0][0], z: r.points[0][1], heading: 0 };
}
export const populationFor = (count: number, cap: number, compression = 1): number =>
  Number.isFinite(count) ? Math.max(0, Math.min(cap, Math.round(count / compression))) : 0;
