// Entry point: create the engine (WebGL 2 by default, WebGPU when opted in and
// available), start the game loop, expose the test surface, register the PWA worker.
import { Engine, WebGPUEngine, type AbstractEngine } from '@babylonjs/core';
import { Game } from './game';
import { loadSettings } from './core/settings';
import { assetLog } from './core/assets';
import './style.css';

const MS_PER_S = 1000;
const WEBGL2 = 2;

declare global { interface Window { __SZ?: Record<string, unknown>; } }

async function createEngine(canvas: HTMLCanvasElement): Promise<{ engine: AbstractEngine; kind: string }> {
  const wantGpu = loadSettings().renderer === 'webgpu' || new URLSearchParams(location.search).get('renderer') === 'webgpu';
  if (wantGpu && (await WebGPUEngine.IsSupportedAsync)) {
    try {
      const engine = new WebGPUEngine(canvas, { antialias: true, stencil: true });
      await engine.initAsync();
      return { engine, kind: 'webgpu' };
    } catch (err) {
      console.warn('[engine] WebGPU init failed, falling back to WebGL', err);
    }
  }
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true, powerPreference: 'high-performance' }, true);
  return { engine, kind: engine.webGLVersion >= WEBGL2 ? 'webgl2' : 'webgl1' };
}

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#renderCanvas');
  const ui = document.querySelector<HTMLElement>('#ui');
  if (!canvas || !ui) throw new Error('Page shell missing #renderCanvas or #ui');
  const { engine, kind } = await createEngine(canvas);
  const game = new Game(engine, canvas, ui);
  await game.showMainMenu();
  document.querySelector('#boot')?.remove();
  engine.runRenderLoop(() => {
    game.update(engine.getDeltaTime() / MS_PER_S);
    game.scene.render();
  });
  window.addEventListener('resize', () => engine.resize());
  const params = new URLSearchParams(location.search);
  if (params.has('test') || import.meta.env.DEV) {
    window.__SZ = { game, renderer: kind, assetLog, state: () => game.debugState() };
  }
  if ('serviceWorker' in navigator && import.meta.env.PROD && !params.has('test')) {
    try { await navigator.serviceWorker.register('sw.js'); } catch (err) { console.warn('[pwa] service worker not registered', err); }
  }
}

boot().catch((err: Error) => {
  const el = document.querySelector('#boot');
  if (el) el.textContent = `SAARAH ZOO could not start: ${err.message}. A browser with WebGL 2 is required.`;
  console.error(err);
});
