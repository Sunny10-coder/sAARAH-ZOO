// Optional glTF upgrade path. public/assets/manifest.json maps a species id to a
// licensed .glb file; when present, the procedural placeholder is replaced by it.
// Missing or broken files fall back silently to the placeholder (logged once).
import { SceneLoader, type Scene } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type { AnimalState } from '../sim/animal';
import type { AnimalView } from '../world/animalModels';

interface ManifestEntry { file: string; scale?: number; license: string; source: string; }
type Manifest = Record<string, ManifestEntry>;

let manifest: Promise<Manifest> | null = null;
const failed = new Set<string>();
export const assetLog: string[] = [];

async function fetchManifest(): Promise<Manifest> {
  try {
    const res = await fetch('assets/manifest.json');
    const m = res.ok ? ((await res.json()) as Manifest) : {};
    // ?assetTest=missing injects a bogus entry to prove the fallback path in e2e tests.
    if (new URLSearchParams(location.search).get('assetTest') === 'missing') m.zebra = { file: 'does-not-exist.glb', license: 'test', source: 'test' };
    return m;
  } catch {
    return {};
  }
}

export async function tryUpgradeModel(scene: Scene, a: AnimalState, view: AnimalView): Promise<boolean> {
  manifest ??= fetchManifest();
  const entry = (await manifest)[a.species];
  if (!entry || failed.has(a.species)) return false;
  try {
    const res = await SceneLoader.ImportMeshAsync('', 'assets/', entry.file, scene);
    const root = res.meshes[0];
    root.parent = view.root;
    root.scaling.setAll(entry.scale ?? 1);
    view.meshes.forEach((m) => m.setEnabled(false));
    return true;
  } catch (err) {
    failed.add(a.species);
    assetLog.push(`fallback:${a.species}:${(err as Error).message}`);
    console.warn(`[assets] ${entry.file} unavailable — using placeholder model for ${a.species}`);
    return false;
  }
}
