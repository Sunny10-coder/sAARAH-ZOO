// Procedurally generated textures (no external image files needed).
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-loop-statements -- pixel generation */
import { DynamicTexture, Texture, type Scene } from '@babylonjs/core';

type Ctx = CanvasRenderingContext2D;
const ctxOf = (t: DynamicTexture): Ctx => t.getContext() as unknown as Ctx;

function hash(x: number, y: number, seed = 0): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

export function valueNoise(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, seed);
  const b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed);
  const d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const fbm = (x: number, y: number, oct = 4, seed = 0): number => {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) { sum += amp * valueNoise(x * f, y * f, seed + i); amp *= 0.5; f *= 2; }
  return sum;
};

/** Tileable-ish grayscale detail texture, multiplied with terrain vertex colours. */
export function groundDetail(scene: Scene, size = 256): DynamicTexture {
  const t = new DynamicTexture('groundDetail', size, scene, true);
  const ctx = ctxOf(t);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / 16, y / 16, 4) * 0.6 + hash(x, y) * 0.4;
      const v = Math.floor(175 + n * 80);
      const i = (y * size + x) * 4;
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v * 0.97; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  t.update();
  t.wrapU = Texture.WRAP_ADDRESSMODE;
  t.wrapV = Texture.WRAP_ADDRESSMODE;
  return t;
}

/** Normal map derived from noise — used for animated water ripples and rock bumps. */
export function noiseNormalMap(scene: Scene, name: string, size = 256, scale = 8, strength = 2): DynamicTexture {
  const t = new DynamicTexture(name, size, scene, true);
  const ctx = ctxOf(t);
  const img = ctx.createImageData(size, size);
  const h = (x: number, y: number): number => fbm((x / size) * scale, (y / size) * scale, 3, 5);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength * 8;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength * 8;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  t.update();
  t.wrapU = Texture.WRAP_ADDRESSMODE;
  t.wrapV = Texture.WRAP_ADDRESSMODE;
  return t;
}

/** Soft round particle sprite. */
export function dotTexture(scene: Scene): DynamicTexture {
  const t = new DynamicTexture('dot', 64, scene, false);
  const ctx = ctxOf(t);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  t.hasAlpha = true;
  t.update();
  return t;
}

/** Zebra stripes on a sphere UV (u wraps around the body). */
export function stripeTexture(scene: Scene, hueShift = 0): DynamicTexture {
  const t = new DynamicTexture(`stripes${hueShift.toFixed(2)}`, { width: 512, height: 256 }, scene, true);
  const ctx = ctxOf(t);
  ctx.fillStyle = '#f2efe6';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#16130f';
  for (let i = 0; i < 26; i++) {
    const x = (i / 26) * 512;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= 256; y += 16) ctx.lineTo(x + Math.sin(y * 0.03 + i) * 6 + (y / 256) * 8, y);
    ctx.lineTo(x + 9 + 8, 256);
    for (let y = 256; y >= 0; y -= 16) ctx.lineTo(x + 9 + Math.sin(y * 0.03 + i) * 6 + (y / 256) * 4, y);
    ctx.closePath();
    ctx.fill();
  }
  t.update();
  return t;
}

/** Giraffe reticulated patches. */
export function patchTexture(scene: Scene, base = '#f3e3bd', patch = '#9a5a26'): DynamicTexture {
  const t = new DynamicTexture(`patches${patch}`, 512, scene, true);
  const ctx = ctxOf(t);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = patch;
  for (let gy = 0; gy < 9; gy++) {
    for (let gx = 0; gx < 9; gx++) {
      const cx = gx * 57 + (gy % 2) * 28 + hash(gx, gy) * 10;
      const cy = gy * 57 + hash(gy, gx) * 10;
      ctx.beginPath();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const r = 22 + hash(gx * 7 + k, gy) * 6;
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  t.update();
  return t;
}

/** Text sign texture. */
export function signTexture(scene: Scene, lines: Array<{ text: string; size: number; color: string; font?: string }>, w = 1024, h = 256, bg = '#3b2a17'): DynamicTexture {
  const t = new DynamicTexture(`sign-${lines[0]?.text}`, { width: w, height: h }, scene, true);
  const ctx = ctxOf(t);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  for (let y = 6; y < h; y += 18) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y + 4); ctx.stroke(); }
  const total = lines.reduce((s, l) => s + l.size * 1.15, 0);
  let y = (h - total) / 2;
  for (const l of lines) {
    ctx.font = `${l.font ?? '900'} ${l.size}px "Trebuchet MS", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineWidth = Math.max(4, l.size / 10);
    ctx.strokeStyle = '#1a0f05';
    ctx.strokeText(l.text, w / 2, y);
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, w / 2, y);
    y += l.size * 1.15;
  }
  t.update();
  return t;
}

/** Grass blade cluster with alpha (for thin-instanced tufts). */
export function grassTexture(scene: Scene): DynamicTexture {
  const t = new DynamicTexture('grass', { width: 128, height: 128 }, scene, true);
  const ctx = ctxOf(t);
  ctx.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 22; i++) {
    const x = 10 + hash(i, 1) * 108;
    const hgt = 60 + hash(i, 2) * 64;
    const lean = (hash(i, 3) - 0.5) * 30;
    const g = 120 + hash(i, 4) * 60;
    ctx.strokeStyle = `rgb(${g + 50},${g + 30},${60})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.quadraticCurveTo(x + lean * 0.3, 128 - hgt * 0.6, x + lean, 128 - hgt);
    ctx.stroke();
  }
  t.hasAlpha = true;
  t.update();
  return t;
}

/** Scrolling water-sheet streaks for the waterfall. */
export function fallTexture(scene: Scene): DynamicTexture {
  const t = new DynamicTexture('fall', { width: 128, height: 256 }, scene, true);
  const ctx = ctxOf(t);
  ctx.fillStyle = 'rgba(190,225,240,0.75)';
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.3 + hash(i, 9) * 0.6})`;
    ctx.fillRect(hash(i, 1) * 128, hash(i, 2) * 256, 2 + hash(i, 3) * 4, 30 + hash(i, 4) * 80);
  }
  t.hasAlpha = true;
  t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.update();
  return t;
}
