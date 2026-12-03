// DOM overlay UI: menus, HUD, panels, minimap. Pure presentation — the Game owns state
// and passes view models in; user actions come back through the `on` callbacks.
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-loop-statements -- layout pixels and minimap drawing */
import { lifeStage, type AnimalState } from '../sim/animal';
import { CATALOG, type BuildKind } from '../build/build';
import type { Economy } from '../sim/economy';
import { PATHS, POI, WORLD_HALF, ZONES } from '../sim/layout';
import { MISSIONS, type MissionProgress } from '../sim/missions';
import { ITEMS, SPECIES, speciesList, type ItemId } from '../sim/species';
import { getLang, t, type StringKey } from './i18n';

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T => root.querySelector(sel) as T;
// Matches any one HTML-special character: accepts "<" in "<b>", rejects "a".
// https://regex101.com/?flavor=javascript&regex=%5B%26%3C%3E%22'%5D&testString=%3Cb%3E%20a
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export interface MenuHandlers {
  continueGame(): void; newAdventure(): void; buildZoo(): void; explore(): void; rescue(): void; kids(): void; encyclopedia(): void; settings(): void;
}

export interface HudStats {
  economy: Economy; hours: number; day: number; weather: string; zoneName: string; fps: number; showFps: boolean; avgHappiness: number;
}

const WEATHER_ICON: Record<string, string> = { clear: '☀️', cloudy: '⛅', rain: '🌧️', storm: '⛈️' };

export class Hud {
  readonly root: HTMLElement;
  private toasts: HTMLElement;
  private mini: HTMLCanvasElement;
  private miniBg: HTMLCanvasElement | null = null;
  selectedItem: ItemId | null = null;
  onSelectItem: (i: ItemId | null) => void = () => undefined;

  constructor(host: HTMLElement) {
    this.root = host;
    host.insertAdjacentHTML('beforeend', `
      <div id="menu" class="screen" data-testid="main-menu">
        <div class="menu-card">
          <div class="logo"><span class="logo-top">SAARAH</span><span class="logo-zoo">ZOO<span class="paw">🐾</span></span></div>
          <div class="tagline" data-i18n="tagline"></div>
          <div class="menu-buttons"></div>
          <div class="menu-foot">v0.2 wildlife preview · <a href="#" data-act="credits">Credits &amp; licences</a></div>
        </div>
      </div>
      <div id="hud" class="hidden" data-testid="hud">
        <div class="topbar">
          <div class="stat" data-testid="money">💰 <b id="h-money"></b></div>
          <div class="stat">👥 <b id="h-visitors"></b></div>
          <div class="stat">😊 <b id="h-happy"></b></div>
          <div class="stat">🕒 <b id="h-time"></b></div>
          <div class="stat" id="h-weather"></div>
          <div class="stat zone" id="h-zone"></div>
          <div class="stat fps hidden" id="h-fps"></div>
        </div>
        <canvas id="minimap" width="180" height="180" data-testid="minimap" aria-label="Minimap"></canvas>
        <div id="missions" class="panel-sm" data-testid="missions"></div>
        <div id="prompt" class="prompt hidden" data-testid="prompt"></div>
        <div id="inventory" class="inventory" data-testid="inventory"></div>
        <div id="hintbar" class="hintbar"></div>
        <div id="crosshair" class="crosshair hidden"></div>
      </div>
      <div id="photo" class="photo hidden" data-testid="photo-mode"><div class="corners"></div><div class="photo-hint">📷 Wheel = zoom · Click / Space = take photo · P = exit</div></div>
      <div id="buildbar" class="buildbar hidden" data-testid="buildbar"></div>
      <div id="toasts" class="toasts" aria-live="polite"></div>
      <div id="modal" class="modal hidden" role="dialog"><div class="modal-card"><button class="x" aria-label="Close">✕</button><div class="modal-body"></div></div></div>
      <div id="loading" class="screen loading hidden"><div class="loader-paw">🐾</div><div id="loading-text">Loading the park…</div></div>
    `);
    this.toasts = $('#toasts');
    this.mini = $('#minimap') as HTMLCanvasElement;
    $('#modal .x').addEventListener('click', () => this.closeModal());
    $('#modal').addEventListener('pointerdown', (e) => { if (e.target === $('#modal')) this.closeModal(); });
  }

  // ---------- Menu ----------
  showMenu(h: MenuHandlers, hasSave: boolean): void {
    const items: Array<[StringKey, () => void, boolean]> = [
      ['continue', h.continueGame, hasSave], ['newAdventure', h.newAdventure, true], ['buildZoo', h.buildZoo, true], ['explore', h.explore, true],
      ['rescue', h.rescue, true], ['kids', h.kids, true], ['encyclopedia', h.encyclopedia, true], ['settings', h.settings, true],
    ];
    const box = $('.menu-buttons');
    box.innerHTML = '';
    items.forEach(([k, fn, enabled]) => {
      const b = document.createElement('button');
      b.className = 'menu-btn';
      b.textContent = t(k);
      b.dataset.testid = `menu-${k}`;
      b.disabled = !enabled;
      b.addEventListener('click', fn);
      box.appendChild(b);
    });
    $('[data-i18n="tagline"]').textContent = t('tagline');
    $('.menu-foot a').onclick = (e): void => { e.preventDefault(); this.credits(); };
    $('#menu').classList.remove('hidden');
    $('#hud').classList.add('hidden');
  }

  hideMenu(): void { $('#menu').classList.add('hidden'); $('#hud').classList.remove('hidden'); }
  menuVisible(): boolean { return !$('#menu').classList.contains('hidden'); }
  setLoading(text: string | null): void {
    $('#loading').classList.toggle('hidden', text === null);
    if (text) $('#loading-text').textContent = text;
  }

  // ---------- HUD ----------
  update(s: HudStats): void {
    const e = s.economy;
    $('#h-money').textContent = e.sandbox ? '∞' : `$${Math.floor(e.money).toLocaleString()}`;
    $('#h-visitors').textContent = `${Math.round(e.visitors)}`;
    $('#h-happy').textContent = `${Math.round(s.avgHappiness)}%`;
    const hh = Math.floor(s.hours);
    const mm = Math.floor((s.hours - hh) * 60);
    $('#h-time').textContent = `Day ${s.day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    $('#h-weather').textContent = WEATHER_ICON[s.weather] ?? '';
    $('#h-weather').title = s.weather;
    $('#h-zone').textContent = s.zoneName;
    $('#h-fps').classList.toggle('hidden', !s.showFps);
    $('#h-fps').textContent = `${Math.round(s.fps)} fps`;
  }

  prompt(text: string | null): void {
    const p = $('#prompt');
    p.classList.toggle('hidden', !text);
    if (text) p.innerHTML = text;
  }

  hints(text: string): void { $('#hintbar').innerHTML = text; }

  toast(text: string, kind: 'info' | 'good' | 'bad' | 'mission' = 'info', ms = 3200): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    this.toasts.appendChild(el);
    setTimeout(() => el.classList.add('out'), ms);
    setTimeout(() => el.remove(), ms + 500);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild?.remove();
  }

  missions(progress: MissionProgress[], focus: string | null): void {
    const ml = getLang() === 'ml';
    const rows = progress.map((p) => {
      const def = MISSIONS.find((m) => m.id === p.id);
      if (!def) return '';
      const step = def.steps[p.step];
      const title = ml ? def.titleMl : def.title;
      if (p.done) return `<div class="m done">✅ ${esc(title)}</div>`;
      const count = step && step.count > 1 ? ` (${p.count}/${step.count})` : '';
      return `<div class="m ${p.id === focus ? 'focus' : ''}"><b>${esc(title)}</b><span>▸ ${esc(ml ? step.textMl : step.text)}${count}</span></div>`;
    });
    $('#missions').innerHTML = `<h4>${t('missions')}</h4>${rows.join('')}`;
  }

  inventory(inv: Partial<Record<ItemId, number>>): void {
    const el = $('#inventory');
    const items = (Object.keys(ITEMS) as ItemId[]).filter((k) => (inv[k] ?? 0) > 0);
    if (this.selectedItem && !items.includes(this.selectedItem)) this.selectedItem = null;
    el.innerHTML = items.length === 0 ? `<span class="empty">🎒 ${t('inventory')}: — <small>(visit the Food &amp; Supply Store)</small></span>` : items.map((k, i) =>
      `<button class="chip ${this.selectedItem === k ? 'sel' : ''}" data-item="${k}" data-testid="item-${k}" title="${ITEMS[k].name} (key ${i + 1})">${ITEM_ICON[k]} ${getLang() === 'ml' ? ITEMS[k].nameMl : ITEMS[k].name} <b>×${inv[k]}</b></button>`).join('');
    el.querySelectorAll<HTMLButtonElement>('button[data-item]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.item as ItemId;
      this.selectedItem = this.selectedItem === k ? null : k;
      this.onSelectItem(this.selectedItem);
      this.inventory(inv);
    }));
  }

  // ---------- Minimap ----------
  private drawMiniBg(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 360; c.height = 360;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    const k = 360 / (WORLD_HALF * 2);
    const X = (x: number): number => (x + WORLD_HALF) * k;
    const Z = (z: number): number => (WORLD_HALF - z) * k;
    g.fillStyle = '#5d7a3b';
    g.fillRect(0, 0, 360, 360);
    Object.values(ZONES).forEach((zd) => {
      g.fillStyle = zd.color;
      g.fillRect(X(zd.rect.minX), Z(zd.rect.maxZ), (zd.rect.maxX - zd.rect.minX) * k, (zd.rect.maxZ - zd.rect.minZ) * k);
      g.strokeStyle = '#3b2a17';
      g.lineWidth = 2;
      g.strokeRect(X(zd.rect.minX), Z(zd.rect.maxZ), (zd.rect.maxX - zd.rect.minX) * k, (zd.rect.maxZ - zd.rect.minZ) * k);
    });
    g.strokeStyle = '#ead9b0';
    g.lineCap = 'round';
    for (const p of PATHS) {
      g.lineWidth = p.w * k;
      g.beginPath();
      p.pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
      g.stroke();
    }
    g.fillStyle = '#3d8fb8';
    [POI.wateringHole, POI.duckPond].forEach((p) => { g.beginPath(); g.arc(X(p.x), Z(p.z), p.r * k, 0, Math.PI * 2); g.fill(); });
    return c;
  }

  minimap(player: { x: number; z: number; heading: number }, animals: AnimalState[], jeep: { x: number; z: number }, target: { x: number; z: number } | null, builds: Array<{ x: number; z: number }>): void {
    if (!this.miniBg) this.miniBg = this.drawMiniBg();
    const g = this.mini.getContext('2d') as CanvasRenderingContext2D;
    const view = 140; // metres across
    const k = this.mini.width / view;
    const bgk = 360 / (WORLD_HALF * 2);
    g.save();
    g.clearRect(0, 0, 180, 180);
    g.beginPath();
    g.arc(90, 90, 88, 0, Math.PI * 2);
    g.clip();
    const sx = (player.x - view / 2 + WORLD_HALF) * bgk;
    const sz = (WORLD_HALF - player.z - view / 2) * bgk;
    g.drawImage(this.miniBg, sx, sz, view * bgk, view * bgk, 0, 0, 180, 180);
    const P = (x: number, z: number): [number, number] => [90 + (x - player.x) * k, 90 - (z - player.z) * k];
    g.fillStyle = '#9c7a4c';
    builds.forEach((b) => { const [x, y] = P(b.x, b.z); g.fillRect(x - 2, y - 2, 4, 4); });
    animals.forEach((a) => {
      const [x, y] = P(a.x, a.z);
      g.fillStyle = a.injured ? '#ff5252' : '#fff3c9';
      g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill();
    });
    const [jx, jy] = P(jeep.x, jeep.z);
    g.fillStyle = '#ffc928';
    g.fillRect(jx - 3.5, jy - 3.5, 7, 7);
    if (target) {
      const [tx, ty] = P(target.x, target.z);
      const dx = tx - 90;
      const dy = ty - 90;
      const d = Math.hypot(dx, dy);
      const [mx, my] = d > 80 ? [90 + (dx / d) * 78, 90 + (dy / d) * 78] : [tx, ty];
      g.fillStyle = '#ff9f1c';
      g.beginPath(); g.arc(mx, my, 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#3b2a17'; g.lineWidth = 2; g.stroke();
    }
    g.translate(90, 90);
    g.rotate(player.heading);
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill();
    g.restore();
    g.strokeStyle = 'rgba(255,201,40,0.9)';
    g.lineWidth = 3;
    g.beginPath(); g.arc(90, 90, 88, 0, Math.PI * 2); g.stroke();
  }

  // ---------- Modals ----------
  modal(html: string, cls = ''): HTMLElement {
    const m = $('#modal');
    m.className = `modal ${cls}`;
    $('.modal-body', m).innerHTML = html;
    return $('.modal-body', m);
  }
  closeModal(): void { $('#modal').classList.add('hidden'); this.onModalClose?.(); }
  modalOpen(): boolean { return !$('#modal').classList.contains('hidden'); }
  onModalClose: (() => void) | null = null;

  animalPanel(a: AnimalState, actions: Array<{ id: string; label: string; enabled: boolean }>, onAction: (id: string) => void, family: string): void {
    const def = SPECIES[a.species];
    const bar = (k: StringKey, v: number): string => `<div class="bar"><span>${t(k)}</span><div class="track"><div class="fill ${v < 30 ? 'low' : ''}" style="width:${Math.round(v)}%"></div></div><em>${Math.round(v)}</em></div>`;
    const stage = lifeStage(a);
    const statusKey = [
      [a.injured && a.treated, '🩹 Recovering'], [a.injured, '🤕 Injured — needs a vet'], [a.pregnantDays >= 0, '🤰 Expecting'], [true, '✔️ Healthy'],
    ] as Array<[boolean, string]>;
    const status = statusKey.find(([cond]) => cond)?.[1] ?? '';
    const temperament = [[a.boldness > 0.6, 'bold'], [a.boldness < 0.3, 'shy'], [true, 'calm']].find(([c]) => c)?.[1] as string;
    const body = this.modal(`
      <div class="animal-head"><div class="animal-ico">${SPECIES_ICON[a.species] ?? '🐾'}</div><div>
        <h2>${esc(a.name)} <small>${a.sex === 'F' ? '♀' : '♂'} · ${stage}</small></h2>
        <div class="sub">${esc(def.name)} · <i>${esc(def.scientific)}</i> · ${esc(def.nameMl)}</div>
        <div class="sub">${status} · doing: <b>${a.action}</b></div></div></div>
      ${bar('hunger', a.hunger)}${bar('thirst', a.thirst)}${bar('energy', a.energy)}${bar('social', a.social)}${bar('health', a.health)}${bar('happiness', a.happiness)}
      ${a.examined ? `<div class="vet">🩺 Exam: temperament ${temperament}, size gene ${a.genes.size.toFixed(2)}, stress ${Math.round(a.stress)}${a.injured ? ', <b>soft-tissue injury on front-left leg</b> — clean, dress and rest' : ''}.</div>` : ''}
      <div class="family">🌳 ${family}</div>
      <div class="actions">${actions.map((x) => `<button data-act="${x.id}" data-testid="act-${x.id}" ${x.enabled ? '' : 'disabled'}>${x.label}</button>`).join('')}</div>
    `, 'animal');
    body.querySelectorAll<HTMLButtonElement>('button[data-act]').forEach((b) => b.addEventListener('click', () => onAction(b.dataset.act as string)));
    $('#modal').classList.remove('hidden');
  }

  shop(inv: Partial<Record<ItemId, number>>, free: boolean, onBuy: (i: ItemId, n: number) => void): void {
    const render = (): void => {
      const body = this.modal(`<h2>🛒 Food &amp; Supply Store</h2><p class="sub">Every species has a special diet — check the encyclopedia if unsure.</p>
        <div class="shop">${(Object.keys(ITEMS) as ItemId[]).map((k) => `<div class="shop-row"><span>${ITEM_ICON[k]} ${ITEMS[k].name}</span><em>${free ? 'free' : `$${ITEMS[k].cost}`}</em><b>×${inv[k] ?? 0}</b>
        <button data-buy="${k}" data-n="1" data-testid="buy-${k}">+1</button><button data-buy="${k}" data-n="5">+5</button></div>`).join('')}</div>`, 'shop');
      body.querySelectorAll<HTMLButtonElement>('button[data-buy]').forEach((b) => b.addEventListener('click', () => { onBuy(b.dataset.buy as ItemId, Number(b.dataset.n)); render(); }));
    };
    render();
    $('#modal').classList.remove('hidden');
  }

  encyclopedia(lang: 'en' | 'ml', speak: (s: string) => void): void {
    const cards = speciesList().map((s) => `<div class="enc-card"><div class="enc-ico">${SPECIES_ICON[s.id]}</div><div>
      <h3>${esc(lang === 'ml' ? `${s.nameMl} · ${s.name}` : s.name)} <button class="speak" data-say="${esc(s.name)}" aria-label="Say name">🔊</button></h3>
      <div class="sub"><i>${esc(s.scientific)}</i> · <span class="iucn">${esc(s.iucn)}</span></div>
      <p><b>Habitat:</b> ${esc(s.habitat)}<br><b>Range:</b> ${esc(s.range)}<br><b>Diet:</b> ${esc(s.dietText)}</p><p class="fact">💡 ${esc(s.fact)}</p></div></div>`).join('');
    const body = this.modal(`<h2>📖 Wildlife Encyclopedia</h2><p class="sub">Conservation status from the IUCN Red List (species level).</p><div class="enc">${cards}</div>`, 'wide');
    body.querySelectorAll<HTMLButtonElement>('.speak').forEach((b) => b.addEventListener('click', () => speak(b.dataset.say as string)));
    $('#modal').classList.remove('hidden');
  }

  credits(): void {
    this.modal(`<h2>Credits &amp; licences</h2>
      <p>SAARAH ZOO is built with <b>Babylon.js</b> (Apache-2.0) and Vite (MIT).</p>
      <p>All 3D models, textures and sounds in this build are generated procedurally in code by the project. The animal models are
      <b>temporary placeholders</b> unless optional local wildlife models are installed. Optional animated wildlife: vinish.dev, CC BY 4.0 (<a href="https://vinish.dev/free-3d-models/wildlife" target="_blank" rel="noopener noreferrer">source</a>). See <code>ASSET_LICENSES.md</code>.</p>`);
    $('#modal').classList.remove('hidden');
  }

  buildBar(selected: BuildKind, deleteMode: boolean, onPick: (k: BuildKind | 'delete' | 'undo' | 'redo' | 'exit') => void, err: string | null): void {
    const bar = $('#buildbar');
    bar.classList.remove('hidden');
    bar.innerHTML = `<div class="bb-items">${(Object.keys(CATALOG) as BuildKind[]).map((k) => `<button data-k="${k}" data-testid="build-${k}" class="${k === selected && !deleteMode ? 'sel' : ''}">
      <span>${CATALOG[k].icon}</span>${CATALOG[k].label}<em>$${CATALOG[k].cost}</em></button>`).join('')}</div>
      <div class="bb-tools"><button data-k="delete" data-testid="build-delete" class="${deleteMode ? 'sel' : ''}">🗑️ Delete</button><button data-k="undo" data-testid="build-undo">↶ Undo</button><button data-k="redo" data-testid="build-redo">↷ Redo</button><button data-k="exit" data-testid="build-exit">✔ Done</button></div>
      <div class="bb-status">${err ? `⚠️ ${esc(err)}` : 'Click to place · R rotate · WASD pan · wheel zoom · X delete · Ctrl+Z / Ctrl+Y'}</div>`;
    bar.querySelectorAll<HTMLButtonElement>('button[data-k]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); onPick(b.dataset.k as BuildKind); }));
  }
  buildStatus(err: string | null): void {
    const st = document.querySelector('#buildbar .bb-status');
    if (st) st.textContent = err ? `⚠️ ${err}` : 'Click to place · R rotate · WASD pan · wheel zoom · X delete · Ctrl+Z / Ctrl+Y';
  }
  hideBuildBar(): void { $('#buildbar').classList.add('hidden'); }

  photoMode(on: boolean): void {
    $('#photo').classList.toggle('hidden', !on);
    $('#hud').classList.toggle('hidden', on);
  }

  flash(): void {
    const f = document.createElement('div');
    f.className = 'flash';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 400);
  }

  crosshair(on: boolean): void { $('#crosshair').classList.toggle('hidden', !on); }
}

export const SPECIES_ICON: Record<string, string> = {
  elephant: '🐘', giraffe: '🦒', zebra: '🦓', rhino: '🦏', lion: '🦁', goat: '🐐', sheep: '🐑', rabbit: '🐇', duck: '🦆',
};
export const ITEM_ICON: Record<ItemId, string> = { hay: '🌾', browse: '🌿', meat: '🥩', pellets: '🟤', greens: '🥬', milk: '🍼', medkit: '🩺' };
