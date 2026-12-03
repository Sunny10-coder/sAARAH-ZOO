// Unified input: keyboard + mouse (pointer lock) and touch (virtual joystick, look-drag, buttons).
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-param-reassign -- input dead-zones/sensitivities; touch handlers write into the shared Input instance by design */
export type Action = 'interact' | 'vehicle' | 'camera' | 'photo' | 'build' | 'manager' | 'map' | 'menu' | 'run' | 'undo' | 'redo' | 'rotate' | 'delete' | 'shutter' | 'quiz' | 'help';

const KEY_ACTIONS: Record<string, Action> = {
  KeyE: 'interact', KeyF: 'vehicle', KeyV: 'camera', KeyP: 'photo', KeyB: 'build', KeyM: 'manager', KeyN: 'map',
  Escape: 'menu', KeyR: 'rotate', KeyX: 'delete', Space: 'shutter', KeyQ: 'quiz', F1: 'help',
};

export class Input {
  readonly held = new Set<string>();
  private pressedQ = new Set<Action>();
  lookDX = 0;
  lookDY = 0;
  wheel = 0;
  joy = { x: 0, y: 0 };
  touchRun = false;
  pointerLocked = false;
  enabled = true;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.held.add(e.code);
      if (e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { this.pressedQ.add(e.shiftKey ? 'redo' : 'undo'); e.preventDefault(); return; }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { this.pressedQ.add('redo'); e.preventDefault(); return; }
      const act = KEY_ACTIONS[e.code];
      if (act) { this.pressedQ.add(act); if (e.code === 'Space' || e.code === 'F1') e.preventDefault(); }
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    const reset = (): void => {
      this.held.clear(); this.pressedQ.clear(); this.lookDX = 0; this.lookDY = 0;
      this.wheel = 0; this.joy = { x: 0, y: 0 }; this.touchRun = false;
    };
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });
    canvas.addEventListener('mousemove', (e) => {
      if (this.pointerLocked) { this.lookDX += e.movementX; this.lookDY += e.movementY; }
    });
    canvas.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === canvas; });
  }

  async requestLock(): Promise<void> {
    if (this.pointerLocked || !('requestPointerLock' in this.canvas)) return;
    try {
      await (this.canvas.requestPointerLock() as unknown);
    } catch { /* headless / unsupported: arrow keys still rotate the camera */ }
  }

  releaseLock(): void { if (document.pointerLockElement) document.exitPointerLock(); }

  isDown = (code: string): boolean => this.held.has(code);

  /** Edge-triggered action this frame. */
  took(a: Action): boolean {
    if (!this.pressedQ.has(a)) return false;
    this.pressedQ.delete(a);
    return true;
  }

  press(a: Action): void { this.pressedQ.add(a); }

  /** Movement axis in [-1,1]: x = strafe/steer, y = forward/throttle. */
  move(): { x: number; y: number } {
    const k = (c: string): number => (this.held.has(c) ? 1 : 0);
    const x = k('KeyD') - k('KeyA') + this.joy.x;
    const y = k('KeyW') - k('KeyS') + this.joy.y;
    const len = Math.hypot(x, y);
    return len > 1 ? { x: x / len, y: y / len } : { x, y };
  }

  running = (): boolean => this.held.has('ShiftLeft') || this.held.has('ShiftRight') || this.touchRun;

  /** Keyboard camera turning (arrows) for players without a mouse, and for automated tests. */
  keyLook(): { x: number; y: number } {
    const k = (c: string): number => (this.held.has(c) ? 1 : 0);
    return { x: k('ArrowRight') - k('ArrowLeft'), y: k('ArrowDown') - k('ArrowUp') };
  }

  endFrame(): void {
    this.lookDX = 0;
    this.lookDY = 0;
    this.wheel = 0;
    this.pressedQ.clear();
  }
}

/** On-screen joystick + look area + action buttons for touch devices. */
export function mountTouchControls(input: Input, host: HTMLElement, canvas: HTMLCanvasElement): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'touch';
  wrap.innerHTML = `
    <div class="joy" data-testid="joystick"><div class="joy-knob"></div></div>
    <div class="tbtns">
      <button data-a="interact" class="big" aria-label="Interact">✋</button>
      <button data-a="vehicle" aria-label="Enter or leave vehicle">🚙</button>
      <button data-a="camera" aria-label="Switch camera">🎥</button>
      <button data-a="photo" aria-label="Photo mode">📷</button>
      <button data-a="run" aria-label="Run" class="toggle">🏃</button>
      <button data-a="build" aria-label="Build mode">🔨</button>
    </div>`;
  host.appendChild(wrap);
  const joy = wrap.querySelector('.joy') as HTMLElement;
  const knob = wrap.querySelector('.joy-knob') as HTMLElement;
  let joyId: number | null = null;
  let center = { x: 0, y: 0 };
  const R = 55;
  joy.addEventListener('pointerdown', (e) => {
    joyId = e.pointerId;
    const r = joy.getBoundingClientRect();
    center = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    joy.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  joy.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyId) return;
    const dx = e.clientX - center.x;
    const dy = e.clientY - center.y;
    const len = Math.min(R, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    const kx = Math.cos(ang) * len;
    const ky = Math.sin(ang) * len;
    knob.style.transform = `translate(${kx}px, ${ky}px)`;
    const dead = 0.12;
    const nx = kx / R;
    const ny = -ky / R;
    input.joy = { x: Math.abs(nx) < dead ? 0 : nx, y: Math.abs(ny) < dead ? 0 : ny };
  });
  const endJoy = (e: PointerEvent): void => {
    if (e.pointerId !== joyId) return;
    joyId = null;
    input.joy = { x: 0, y: 0 };
    knob.style.transform = '';
  };
  joy.addEventListener('pointerup', endJoy);
  joy.addEventListener('pointercancel', endJoy);
  // Look by dragging anywhere on the canvas (not on controls)
  let lookId: number | null = null;
  let last = { x: 0, y: 0 };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || lookId !== null) return;
    lookId = e.pointerId;
    last = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId) return;
    input.lookDX += (e.clientX - last.x) * 1.6;
    input.lookDY += (e.clientY - last.y) * 1.6;
    last = { x: e.clientX, y: e.clientY };
  });
  const endLook = (e: PointerEvent): void => { if (e.pointerId === lookId) lookId = null; };
  canvas.addEventListener('pointerup', endLook);
  canvas.addEventListener('pointercancel', endLook);
  wrap.querySelectorAll<HTMLButtonElement>('.tbtns button').forEach((b) => {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const a = b.dataset.a as Action;
      if (a === 'run') { input.touchRun = !input.touchRun; b.classList.toggle('on', input.touchRun); return; }
      input.press(a);
    });
  });
  return wrap;
}
