// Local, licensed GLB upgrades. Animated assets are optional; procedural wildlife
// remains playable offline and is preserved for injured animals and nonmatching sexes.
import { SceneLoader, type AbstractMesh, type AnimationGroup, type Scene, Vector3 } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { bodyScale, lifeStage, type AnimalState } from '../sim/animal';
import { SPECIES } from '../sim/species';
import type { AnimalView } from '../world/animalModels';

interface ManifestEntry {
  file: string; scale?: number; yaw?: number; license: string; source: string;
  adultMaleOnly?: boolean;
}
type Manifest = Record<string, ManifestEntry>;
let manifest: Promise<Manifest> | null = null;
const failed = new Set<string>();
export const assetLog: string[] = [];
const localGlb = (file: string): boolean => /^[a-zA-Z0-9_-]+\.glb$/.test(file);

async function fetchManifest(): Promise<Manifest> {
  try {
    const res = await fetch('assets/manifest.json');
    const m = res.ok ? ((await res.json()) as Manifest) : {};
    if (new URLSearchParams(location.search).get('assetTest') === 'missing') m.zebra = { file: 'does-not-exist.glb', license: 'test', source: 'test' };
    return m;
  } catch { return {}; }
}

export async function tryUpgradeModel(scene: Scene, a: AnimalState, view: AnimalView, addCaster?: (mesh: AbstractMesh) => void): Promise<boolean> {
  manifest ??= fetchManifest();
  const entry = (await manifest)[a.species];
  if (!entry || !localGlb(entry.file) || failed.has(a.species) || view.root.isDisposed() || a.injured) return false;
  if (entry.adultMaleOnly && (a.sex !== 'M' || lifeStage(a) !== 'adult')) return false;
  try {
    const res = await SceneLoader.ImportMeshAsync('', 'assets/', entry.file, scene);
    const root = res.meshes[0];
    const groups = res.animationGroups;
    const cleanup = (): void => {
      groups.forEach((g) => g.dispose());
      res.skeletons.forEach((s) => s.dispose());
    };
    if (!root || view.root.isDisposed()) {
      cleanup(); root?.dispose(false, true);
      return false;
    }
    root.parent = view.root;
    root.scaling.scaleInPlace(entry.scale ?? 1);
    // The imported glTF root may carry a handedness conversion in its quaternion
    // and scaling. Preserve it; an extra yaw is optional for models with another facing.
    if (entry.yaw) root.rotate(Vector3.Up(), entry.yaw);
    res.meshes.forEach((m) => { m.metadata = { animalId: a.id }; m.isPickable = true; });
    addCaster?.(root);
    groups.forEach((g) => g.stop());
    const find = (name: string): AnimationGroup | undefined => groups.find((g) => g.name.toLowerCase().includes(name));
    const idle = find('idle') ?? groups[0];
    const walk = find('walk') ?? idle;
    const run = find('run') ?? walk;
    let active: AnimationGroup | undefined;
    const switchClip = (clip: AnimationGroup | undefined, speed: number): void => {
      if (!clip) return;
      if (clip !== active) {
        active?.stop();
        active = clip;
        clip.start(true, speed);
      } else clip.speedRatio = speed;
    };
    const original = view.update.bind(view);
    const dispose = view.dispose.bind(view);
    let upgraded = true;
    const setArt = (show: boolean): void => {
      root.setEnabled(show);
      view.meshes.forEach((m) => m.setEnabled(!show));
      upgraded = show;
      if (!show) { active?.stop(); active = undefined; }
    };
    setArt(true);
    switchClip(idle, 1);
    view.update = (s, dt): void => {
      // Preserve behaviour-specific poses and visible bandage until the model has
      // proper injury/eat/sleep clips. Keep the original view for these states.
      const useModel = !s.injured && (s.speed > 0.05 || !['eat','graze','drink','sleep'].includes(s.action));
      if (useModel !== upgraded) setArt(useModel);
      if (!useModel) { original(s, dt); return; }
      view.root.scaling.setAll(bodyScale(s));
      const def = SPECIES[s.species];
      if (s.speed > def.walk * 1.35) switchClip(run, Math.max(0.6, Math.min(1.8, s.speed / def.run)));
      else if (s.speed > 0.05) switchClip(walk, Math.max(0.5, Math.min(1.7, s.speed / def.walk)));
      else switchClip(idle, 1);
    };
    view.dispose = (): void => { cleanup(); dispose(); };
    assetLog.push(`loaded:${a.species}`);
    return true;
  } catch (err) {
    if (!failed.has(a.species)) {
      failed.add(a.species);
      assetLog.push(`fallback:${a.species}:${(err as Error).message}`);
      console.warn(`[assets] ${entry.file} unavailable — using placeholder model for ${a.species}`);
    }
    return false;
  }
}
