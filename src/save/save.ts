// Persistent saves in IndexedDB (with an in-memory fallback when IDB is blocked),
// plus JSON export/import so players can move saves between devices.
import type { AnimalState } from '../sim/animal';
import type { Economy } from '../sim/economy';
import type { MissionProgress } from '../sim/missions';
import type { ItemId, ZoneId } from '../sim/species';

export const SAVE_VERSION = 1;

export interface BuildItem { id: string; kind: string; x: number; z: number; rot: number; }

export interface SaveData {
  version: number;
  savedAt: number;
  label: string;
  mode: string;
  minutes: number; // total in-game minutes since day 1, 00:00
  weather: string;
  player: { x: number; z: number; heading: number; firstPerson: boolean };
  jeep: { x: number; z: number; heading: number };
  inVehicle: boolean;
  economy: Economy;
  inventory: Partial<Record<ItemId, number>>;
  animals: AnimalState[];
  fixtures: Array<{ id: string; amount: number; foods?: string[] }>;
  builds: BuildItem[];
  missions: MissionProgress[];
  dung: Array<{ zone: ZoneId; x: number; z: number }>;
  stats: { xp: number; photos: number; fed: number; achievements: string[] };
}

const DB = 'saarah-zoo';
const ISO_DATE_LEN = 10;
const REVOKE_DELAY_MS = 1000;
const STORE = 'saves';
const memory = new Map<string, SaveData>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = (): void => { req.result.createObjectStore(STORE); };
    req.onsuccess = (): void => resolve(req.result);
    req.onerror = (): void => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const r = run(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = (): void => resolve(r.result);
    r.onerror = (): void => reject(r.error ?? new Error('IndexedDB request failed'));
  });
}

/** JSON round-trip strips Infinity (sandbox money) — encode it explicitly. */
const encode = (d: SaveData): SaveData => JSON.parse(JSON.stringify(d, (_k, v) => (v === Number.POSITIVE_INFINITY ? '∞' : v))) as SaveData;
const decode = (d: SaveData): SaveData => JSON.parse(JSON.stringify(d), (_k, v) => (v === '∞' ? Number.POSITIVE_INFINITY : v)) as SaveData;

export async function saveSlot(slot: string, data: SaveData): Promise<'idb' | 'memory'> {
  const enc = encode(data);
  try {
    await tx('readwrite', (s) => s.put(enc, slot));
    return 'idb';
  } catch {
    memory.set(slot, enc);
    return 'memory';
  }
}

export async function loadSlot(slot: string): Promise<SaveData | null> {
  try {
    const d = await tx<SaveData | undefined>('readonly', (s) => s.get(slot));
    return d ? migrate(decode(d)) : null;
  } catch {
    const m = memory.get(slot);
    return m ? migrate(decode(m)) : null;
  }
}

export async function listSlots(): Promise<Array<{ slot: string; savedAt: number; label: string }>> {
  const slots = ['auto', 'slot1', 'slot2', 'slot3'];
  const all = await Promise.all(slots.map(async (slot) => ({ slot, data: await loadSlot(slot) })));
  return all.flatMap(({ slot, data }) => (data ? [{ slot, savedAt: data.savedAt, label: data.label }] : []));
}

/** Future-proofing: upgrade older save versions here. */
export function migrate(d: SaveData): SaveData {
  if (d.version > SAVE_VERSION) throw new Error(`Save is from a newer version (${d.version})`);
  return { ...d, stats: d.stats ?? { xp: 0, photos: 0, fed: 0, achievements: [] }, dung: d.dung ?? [] };
}

export function exportSave(data: SaveData): void {
  const blob = new Blob([JSON.stringify(encode(data), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `saarah-zoo-${new Date(data.savedAt).toISOString().slice(0, ISO_DATE_LEN)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), REVOKE_DELAY_MS);
}

export async function importSave(file: File): Promise<SaveData> {
  const parsed = JSON.parse(await file.text()) as SaveData;
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray(parsed.animals) || typeof parsed.version !== 'number') {
    throw new Error('Not a SAARAH ZOO save file');
  }
  return migrate(decode(parsed));
}
