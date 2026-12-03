// Graphics presets. Measured targets: 30 FPS mid-range Android (low/medium), 60 FPS desktop (high).
/* eslint-disable ts-patterns/no-magic-numbers -- preset table */
export type QualityId = 'low' | 'medium' | 'high' | 'ultra';
export interface Quality {
  id: QualityId;
  scaling: number; // hardware scaling level (1 = native resolution)
  terrainSubdiv: number;
  shadows: boolean;
  shadowSize: number;
  grass: number;
  treeDensity: number;
  rainParticles: number;
  animalDrawDistance: number;
  dynamicResolution: boolean;
}
export const QUALITY: Record<QualityId, Quality> = {
  low: { id: 'low', scaling: 1.6, terrainSubdiv: 90, shadows: false, shadowSize: 512, grass: 0, treeDensity: 0.5, rainParticles: 800, animalDrawDistance: 120, dynamicResolution: true },
  medium: { id: 'medium', scaling: 1.25, terrainSubdiv: 140, shadows: true, shadowSize: 1024, grass: 1500, treeDensity: 0.8, rainParticles: 2000, animalDrawDistance: 170, dynamicResolution: true },
  high: { id: 'high', scaling: 1, terrainSubdiv: 200, shadows: true, shadowSize: 2048, grass: 3500, treeDensity: 1, rainParticles: 4000, animalDrawDistance: 230, dynamicResolution: true },
  ultra: { id: 'ultra', scaling: 1 / Math.min(2, Math.max(1, globalThis.devicePixelRatio ?? 1)), terrainSubdiv: 260, shadows: true, shadowSize: 4096, grass: 6000, treeDensity: 1.25, rainParticles: 7000, animalDrawDistance: 320, dynamicResolution: false },
};
export const defaultQuality = (): QualityId => {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(globalThis.navigator?.userAgent ?? '');
  return mobile ? 'low' : 'high';
};
