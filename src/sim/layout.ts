// Park layout: one source of truth shared by the renderer, minimap, sim and missions.
/* eslint-disable ts-patterns/no-magic-numbers -- level layout table: world coordinates in metres */
import type { Rect } from './animal';
import type { FoodId, ZoneId } from './species';

export const WORLD_HALF = 230;
export const SPAWN = { x: 0, z: -178, heading: 0 };
export const JEEP_SPAWN = { x: 40, z: -24, heading: 0 };

export interface ZoneDef { id: ZoneId; name: string; nameMl: string; rect: Rect; color: string; }

/** Animal habitats (fenced). The hub is the visitor area. */
export const ZONES: Record<ZoneId, ZoneDef> = {
  safari: { id: 'safari', name: 'African Safari', nameMl: 'ആഫ്രിക്കൻ സഫാരി', rect: { minX: 22, maxX: 195, minZ: -8, maxZ: 190 }, color: '#c9a55a' },
  lions: { id: 'lions', name: 'Lion Kopje', nameMl: 'സിംഹ മേഖല', rect: { minX: -190, maxX: -78, minZ: 72, maxZ: 185 }, color: '#b9893f' },
  farm: { id: 'farm', name: "Children's Discovery Farm", nameMl: 'കുട്ടികളുടെ ഫാം', rect: { minX: -178, maxX: -72, minZ: -150, maxZ: -42 }, color: '#7fae4b' },
  rescue: { id: 'rescue', name: 'Rescue Nursery', nameMl: 'രക്ഷാ നഴ്സറി', rect: { minX: 98, maxX: 140, minZ: -152, maxZ: -112 }, color: '#86b07a' },
  hub: { id: 'hub', name: 'Visitor Plaza', nameMl: 'സന്ദർശക പ്ലാസ', rect: { minX: -45, maxX: 45, minZ: -195, maxZ: 40 }, color: '#d8c7a0' },
};

/** Fence gaps (gates) on each habitat side: [side, from, to]. Lions have none — viewing is from the deck. */
export const GATES: Partial<Record<ZoneId, Array<{ side: 'minX' | 'maxX' | 'minZ' | 'maxZ'; from: number; to: number }>>> = {
  safari: [{ side: 'minZ', from: 32, to: 48 }],
  farm: [{ side: 'maxX', from: -100, to: -92 }],
  rescue: [{ side: 'minX', from: -136, to: -130 }],
};

export const POI = {
  gate: { x: 0, z: -196, label: 'Main Gate' },
  store: { x: -16, z: -118, label: 'Food & Supply Store' },
  lodge: { x: -24, z: -52, label: 'Safari Lodge' },
  jeep: { x: JEEP_SPAWN.x, z: JEEP_SPAWN.z, label: 'Safari Jeep' },
  wateringHole: { x: 105, z: 82, r: 17, label: 'Watering Hole' },
  waterfall: { x: 119, z: 101, label: 'Waterfall' },
  lionDeck: { x: -128, z: 62, label: 'Lion Viewing Deck' },
  farm: { x: -100, z: -96, label: 'Discovery Farm' },
  duckPond: { x: -105, z: -128, r: 9, label: 'Duck Pond' },
  barn: { x: -158, z: -62, label: 'Barn' },
  vet: { x: 158, z: -100, label: 'Veterinary Hospital' },
  nursery: { x: 118, z: -132, label: 'Rescue Nursery' },
  safari: { x: 100, z: 60, label: 'African Safari' },
  safariFeeder: { x: 68, z: 38, label: 'Safari Feeder' },
} as const;

export type PoiId = keyof typeof POI;

/** Lion viewing deck: raised platform outside the lion fence with a ramp on its south side. */
export const DECK = { minX: -146, maxX: -110, minZ: 56, maxZ: 70, height: 3.6, rampMinZ: 44 };

export interface FixtureDef { id: string; kind: 'feeder' | 'trough'; zone: ZoneId; x: number; z: number; foods?: FoodId[]; }
export const FIXTURES: FixtureDef[] = [
  { id: 'feeder-safari-1', kind: 'feeder', zone: 'safari', x: 68, z: 38, foods: ['hay'] },
  { id: 'feeder-safari-2', kind: 'feeder', zone: 'safari', x: 150, z: 150, foods: ['browse'] },
  { id: 'trough-safari-1', kind: 'trough', zone: 'safari', x: 58, z: 18 },
  { id: 'feeder-lions-1', kind: 'feeder', zone: 'lions', x: -100, z: 75.5, foods: ['meat'] },
  { id: 'trough-lions-1', kind: 'trough', zone: 'lions', x: -160, z: 75.5 },
  { id: 'feeder-farm-1', kind: 'feeder', zone: 'farm', x: -118, z: -78, foods: ['hay', 'greens'] },
  { id: 'trough-farm-1', kind: 'trough', zone: 'farm', x: -140, z: -90 },
  { id: 'feeder-rescue-1', kind: 'feeder', zone: 'rescue', x: 112, z: -142, foods: ['hay'] },
  { id: 'trough-rescue-1', kind: 'trough', zone: 'rescue', x: 128, z: -142 },
];

export const PONDS = [
  { id: 'pond-safari', zone: 'safari' as ZoneId, x: POI.wateringHole.x, z: POI.wateringHole.z, r: POI.wateringHole.r },
  { id: 'pond-farm', zone: 'farm' as ZoneId, x: POI.duckPond.x, z: POI.duckPond.z, r: POI.duckPond.r },
];

export const SHELTERS: Partial<Record<ZoneId, { x: number; z: number }>> = {
  safari: { x: 160, z: 30 }, lions: { x: -165, z: 160 }, farm: { x: -158, z: -70 }, rescue: { x: 132, z: -122 },
};

/** Paths: polylines with width. Used for terrain tint and the minimap. */
export const PATHS: Array<{ pts: Array<[number, number]>; w: number }> = [
  { pts: [[0, -205], [0, -120], [0, -40]], w: 7 },
  { pts: [[0, -120], [-40, -105], [-70, -96]], w: 5 },
  { pts: [[0, -120], [50, -126], [98, -133]], w: 5 },
  { pts: [[50, -126], [150, -112]], w: 4 },
  { pts: [[0, -40], [40, -20], [40, -8]], w: 6 },
  { pts: [[0, -40], [-60, 10], [-128, 40], [-128, 44]], w: 5 },
  // jeep track inside the safari
  { pts: [[40, -8], [45, 40], [80, 60], [85, 105], [120, 125], [170, 110], [175, 40], [120, 15], [60, 5], [40, -8]], w: 5 },
];

export const zoneAt = (x: number, z: number): ZoneId | null => {
  const inside = (r: Rect): boolean => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
  const order: ZoneId[] = ['rescue', 'safari', 'lions', 'farm', 'hub'];
  return order.find((id) => inside(ZONES[id].rect)) ?? null;
};
