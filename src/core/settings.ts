// Player settings persisted in localStorage (small, synchronous; saves use IndexedDB).
import { defaultQuality, type QualityId } from './quality';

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
    return raw ? { ...defaultSettings(), ...(JSON.parse(raw) as Partial<Settings>) } : defaultSettings();
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked: settings last for this session only */ }
}
