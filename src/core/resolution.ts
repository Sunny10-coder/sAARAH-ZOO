// Pure adaptive resolution controller; higher hardware scaling renders fewer pixels.
export function nextResolutionScale(current: number, base: number, fps: number, target: number): number {
  const max = base + 1;
  if (!Number.isFinite(fps) || fps <= 0) return current;
  const change = fps < target - 6 ? 0.15 : fps > target + 12 ? -0.1 : 0;
  return Math.max(base, Math.min(max, current + change));
}
