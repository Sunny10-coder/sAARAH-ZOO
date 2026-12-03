// Player settings persisted in localStorage (small, synchronous; saves use IndexedDB).
import { defaultQuality, QUALITY, type QualityId } from './quality';

export interface Settings {
  quality: QualityId;
  lang: 'en' | 'ml';
  volume: number;
  sensitivity: number;
  invertY: boolean;
  narration: boolean;
  showFps: boolean;
  /** Kids-mode break reminder in minutes; 0 = off. */
  parentalMinutes: number;
  renderer: 'webgl' | 'webgpu';
  /** Game minutes per real second. */
  timeScale: number;
}

const KEY = 'saarah-zoo-settings';
const DEFAULT_VOLUME = 0.7;

export const defaultSettings = (): Settings => ({
  quality: defaultQuality(),
  lang: 'en',
  volume: DEFAULT_VOLUME,
  sensitivity: 1,
  invertY: false,
  narration: true,
  showFps: false,
  parentalMinutes: 0,
  renderer: 'webgl',
  timeScale: 1,
});

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    const defaults = defaultSettings();
    if (!raw) return defaults;
    const s = { ...defaults, ...(JSON.parse(raw) as Partial<Settings>) };
    const bounded = (v: number, fallback: number, min: number, max: number): number =>
      Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
    return {
      quality: Object.hasOwn(QUALITY, s.quality) ? s.quality : defaults.quality,
      lang: s.lang === 'ml' ? 'ml' : 'en',
      volume: bounded(s.volume, defaults.volume, 0, 1),
      sensitivity: bounded(s.sensitivity, defaults.sensitivity, 0.1, 4),
      invertY: s.invertY === true, narration: s.narration !== false, showFps: s.showFps === true,
      parentalMinutes: bounded(s.parentalMinutes, 0, 0, 180),
      renderer: s.renderer === 'webgpu' ? 'webgpu' : 'webgl',
      timeScale: bounded(s.timeScale, 1, 1, 10),
    };
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked: settings last for this session only */ }
}
