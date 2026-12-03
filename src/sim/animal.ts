// Animal simulation: needs, utility-based action selection, movement intent,
// breeding and growth. Engine-free so it can be unit-tested and reused by a
// future native build. Time unit for rates: in-game minutes.
/* eslint-disable ts-patterns/no-param-reassign -- the sim mutates animal state in place every frame on purpose: no per-frame allocation in the hot loop */
import { SPECIES, type FoodId, type SpeciesDef, type ZoneId } from './species';
import { TUNING as T } from './tuning';

export type ActionKind = 'idle' | 'wander' | 'eat' | 'graze' | 'drink' | 'sleep' | 'socialize' | 'play' | 'flee' | 'shelter' | 'follow';
export type Stage = 'baby' | 'juvenile' | 'adult';

export interface Vec2 { x: number; z: number; }
export interface Rect { minX: number; maxX: number; minZ: number; maxZ: number; }

export interface Source {
  id: string;
  kind: 'food' | 'water';
  x: number;
  z: number;
  amount: number; // 0..100
  foods?: FoodId[]; // what a feeder currently holds
  natural?: boolean; // ponds never run dry
}

export interface Genes { size: number; hue: number; }

export interface AnimalState {
  id: string;
  species: string;
  home: ZoneId; // habitat the animal lives in (species default, or e.g. the rescue nursery)
  name: string;
  sex: 'F' | 'M';
  ageDays: number;
  x: number;
  z: number;
  heading: number; // radians, 0 = +z
  speed: number; // current m/s (drives walk animation)
  hunger: number; // 0 starving .. 100 full
  thirst: number; // 0 parched .. 100 hydrated
  energy: number;
  social: number;
  fun: number;
  health: number;
  stress: number;
  happiness: number;
  boldness: number; // temperament 0..1
  action: ActionKind;
  target: Vec2 | null;
  targetId: string | null;
  actionMinutes: number;
  injured: boolean;
  treated: boolean;
  examined: boolean;
  pregnantDays: number; // -1 when not pregnant
  mateId: string | null;
  motherId: string | null;
  fatherId: string | null;
  genes: Genes;
  controlled: boolean; // player is in animal-perspective mode
}

export interface SimWorld {
  habitat(zone: ZoneId): Rect;
  sources(zone: ZoneId): Source[];
  herdmates(a: AnimalState): AnimalState[];
  shelter(zone: ZoneId): Vec2 | null;
  playerPos(): Vec2 | null;
  isNight(): boolean;
  raining(): boolean;
  cleanliness(zone: ZoneId): number; // 0..100
}

export type Rng = () => number;

export type SimEvent =
  | { type: 'birth'; motherId: string; fatherId: string | null }
  | { type: 'recovered'; animalId: string };

const MAX = T.needMax;
const TWO_PI = Math.PI + Math.PI;
const HALF = 0.5;

export const clamp = (v: number, lo: number = 0, hi: number = MAX): number => Math.min(hi, Math.max(lo, v));
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
const lack = (v: number): number => (MAX - v) / MAX;

export const lifeStage = (a: AnimalState): Stage => {
  const adult = SPECIES[a.species].adultAgeDays;
  if (a.ageDays < adult * T.babyRatio) return 'baby';
  if (a.ageDays < adult * T.juvenileRatio) return 'juvenile';
  return 'adult';
};

export const bodyScale = (a: AnimalState): number => {
  const adult = SPECIES[a.species].adultAgeDays;
  return Math.min(1, T.newbornScale + (1 - T.newbornScale) * (a.ageDays / adult)) * a.genes.size;
};

export const accepts = (def: SpeciesDef, food: FoodId, stage: Stage): boolean =>
  food === 'milk' ? stage === 'baby' && def.diet.includes('milk') : def.diet.includes(food);

export function computeHappiness(a: AnimalState, world: SimWorld): number {
  const w = T.happinessWeights;
  const habitat = world.cleanliness(a.home);
  const weighted = w.hunger * a.hunger + w.thirst * a.thirst + w.energy * a.energy + w.social * a.social + w.fun * a.fun + w.health * a.health + w.habitat * habitat;
  return clamp(weighted - w.stress * a.stress);
}

const randIn = (r: Rect, rng: Rng, margin: number = T.wanderMargin): Vec2 => ({
  x: r.minX + margin + rng() * (r.maxX - r.minX - margin - margin),
  z: r.minZ + margin + rng() * (r.maxZ - r.minZ - margin - margin),
});

export function clampTo(r: Rect, p: Vec2, margin: number = T.edgeMargin): Vec2 {
  return { x: Math.min(r.maxX - margin, Math.max(r.minX + margin, p.x)), z: Math.min(r.maxZ - margin, Math.max(r.minZ + margin, p.z)) };
}

export function nearestSource(a: AnimalState, world: SimWorld, kind: 'food' | 'water'): Source | null {
  const def = SPECIES[a.species];
  const stage = lifeStage(a);
  const usable = world.sources(a.home).filter((s) => s.kind === kind && s.amount > 1 && (kind === 'water' || (s.foods ?? []).some((f) => accepts(def, f, stage))));
  return usable.reduce<Source | null>((best, s) => (best === null || dist(a, s) < dist(a, best) ? s : best), null);
}

interface Choice { action: ActionKind; score: number; target: Vec2 | null; targetId: string | null; }

/** Utility scoring — each need maps to a score; the highest wins. */
export function chooseAction(a: AnimalState, world: SimWorld, rng: Rng): Choice {
  const def = SPECIES[a.species];
  const hab = world.habitat(a.home);
  const sleepy = world.isNight() !== def.nocturnal;
  const s = T.scores;
  const choices: Choice[] = [];

  const player = world.playerPos();
  const fleeRadius = T.fleeRadius * (HALF + def.skittish);
  if (player && dist(a, player) < fleeRadius && def.skittish * (T.boldnessCeiling - a.boldness) > T.fleeThreshold) {
    const away = Math.atan2(a.x - player.x, a.z - player.z);
    const target = clampTo(hab, { x: a.x + Math.sin(away) * T.fleeDistance, z: a.z + Math.cos(away) * T.fleeDistance });
    choices.push({ action: 'flee', score: s.flee, target, targetId: null });
  }

  const food = nearestSource(a, world, 'food');
  const hungerNeed = lack(a.hunger) ** T.needCurve;
  if (food) choices.push({ action: 'eat', score: s.eat * hungerNeed + s.feederBonus, target: { x: food.x, z: food.z }, targetId: food.id });
  else if (def.grazer) choices.push({ action: 'graze', score: s.graze * hungerNeed, target: randIn(hab, rng), targetId: null });

  const water = nearestSource(a, world, 'water');
  if (water) choices.push({ action: 'drink', score: s.drink * lack(a.thirst) ** T.needCurve + s.waterBonus, target: { x: water.x, z: water.z }, targetId: water.id });

  choices.push({ action: 'sleep', score: s.sleep * lack(a.energy) ** T.sleepCurve + (sleepy ? s.nightBonus : 0), target: null, targetId: null });

  const shelter = world.raining() ? world.shelter(a.home) : null;
  if (shelter) choices.push({ action: 'shelter', score: s.shelter, target: shelter, targetId: null });

  const mates = world.herdmates(a);
  const mother = a.motherId && lifeStage(a) === 'baby' ? mates.find((m) => m.id === a.motherId) : undefined;
  if (mother) choices.push({ action: 'follow', score: s.follow, target: { x: mother.x, z: mother.z }, targetId: mother.id });
  if (mates.length > 0) {
    const cx = mates.reduce((t, m) => t + m.x, 0) / mates.length;
    const cz = mates.reduce((t, m) => t + m.z, 0) / mates.length;
    const strayed = dist(a, { x: cx, z: cz }) > T.herdRadius ? s.strayBonus : 0;
    const jitter = (): number => (rng() - HALF) * T.herdJitter;
    choices.push({ action: 'socialize', score: s.social * lack(a.social) + strayed, target: { x: cx + jitter(), z: cz + jitter() }, targetId: null });
  }
  choices.push({ action: 'play', score: s.play * lack(a.fun) + (lifeStage(a) === 'adult' ? 0 : s.youngPlayBonus), target: randIn(hab, rng), targetId: null });
  choices.push({ action: 'wander', score: s.wander + rng() * s.wanderNoise, target: randIn(hab, rng), targetId: null });

  return choices.reduce((best, c) => (c.score > best.score ? c : best));
}

const DONE: Record<ActionKind, (a: AnimalState) => boolean> = {
  eat: (a) => a.hunger >= T.sated,
  graze: (a) => a.hunger >= T.sated,
  drink: (a) => a.thirst >= T.sated,
  sleep: (a) => a.energy >= T.rested,
  socialize: (a) => a.social >= T.sated,
  play: (a) => a.fun >= T.sated,
  flee: (a) => a.target === null,
  idle: () => true,
  wander: (a) => a.target === null && a.actionMinutes > T.minAction,
  shelter: (a) => a.target === null && a.actionMinutes > T.minAction,
  follow: (a) => a.target === null && a.actionMinutes > T.minAction,
};

/** What an animal does on arrival, per game-minute. */
const AT_TARGET: Partial<Record<ActionKind, (a: AnimalState, world: SimWorld, minutes: number) => void>> = {
  eat: (a, world, minutes) => {
    const src = world.sources(a.home).find((s) => s.id === a.targetId);
    if (!src || src.amount <= 0) { a.actionMinutes = T.actionTimeout + 1; return; }
    a.hunger = clamp(a.hunger + T.eatRate * minutes);
    src.amount = clamp(src.amount - T.feederDrain * minutes);
  },
  graze: (a, _w, minutes) => { a.hunger = clamp(a.hunger + T.grazeRate * minutes); },
  drink: (a, world, minutes) => {
    const src = world.sources(a.home).find((s) => s.id === a.targetId);
    if (!src || src.amount <= 0) { a.actionMinutes = T.actionTimeout + 1; return; }
    a.thirst = clamp(a.thirst + T.drinkRate * minutes);
    if (!src.natural) src.amount = clamp(src.amount - T.troughDrain * minutes);
  },
  sleep: (a, _w, minutes) => { a.energy = clamp(a.energy + T.sleepGain * minutes); },
  socialize: (a, _w, minutes) => { a.social = clamp(a.social + T.socialGain * minutes); },
  play: (a, _w, minutes) => { a.fun = clamp(a.fun + T.playGain * minutes); },
  shelter: (a, _w, minutes) => { a.stress = clamp(a.stress - T.shelterCalm * minutes); },
};

function decayNeeds(a: AnimalState, minutes: number): void {
  a.ageDays += minutes / T.minutesPerDay;
  a.hunger = clamp(a.hunger - T.hungerDecay * minutes);
  a.thirst = clamp(a.thirst - T.thirstDecay * minutes);
  a.social = clamp(a.social - T.socialDecay * minutes);
  a.fun = clamp(a.fun - T.funDecay * minutes);
  if (a.action !== 'sleep') a.energy = clamp(a.energy - T.energyDecay * minutes);
  a.stress = clamp(a.stress - T.stressRecovery * minutes);
}

function updateHealth(a: AnimalState, minutes: number, events: SimEvent[]): void {
  if (a.hunger < T.starving || a.thirst < T.starving) { a.health = clamp(a.health - T.healthLoss * minutes); return; }
  if (a.injured && !a.treated) { a.health = clamp(a.health - T.healthLoss * T.untreatedFactor * minutes, T.injuryFloor); return; }
  if (a.injured && a.treated) {
    a.health = clamp(a.health + T.treatedHeal * minutes);
    if (a.health >= T.recoveredAt) { a.injured = false; events.push({ type: 'recovered', animalId: a.id }); }
    return;
  }
  if (a.hunger > HALF * MAX && a.thirst > HALF * MAX) a.health = clamp(a.health + T.healthGain * minutes);
}

function decide(a: AnimalState, world: SimWorld, rng: Rng): void {
  const finished = DONE[a.action](a) || a.actionMinutes > T.actionTimeout;
  if (finished) {
    const c = chooseAction(a, world, rng);
    a.action = c.action; a.target = c.target; a.targetId = c.targetId; a.actionMinutes = 0;
    return;
  }
  if (a.action === 'flee') return;
  const c = chooseAction(a, world, rng);
  if (c.action === 'flee') { a.action = 'flee'; a.target = c.target; a.targetId = null; a.actionMinutes = 0; }
  else if (a.action === 'follow' && c.action === 'follow') a.target = c.target;
}

function steer(a: AnimalState, def: SpeciesDef, hab: Rect, dtReal: number): void {
  if (!a.target) { a.speed = 0; return; }
  const dx = a.target.x - a.x;
  const dz = a.target.z - a.z;
  const d = Math.hypot(dx, dz);
  const arrive = a.action === 'eat' || a.action === 'drink' ? T.arriveFeeder : T.arriveDist;
  if (d < arrive) { a.target = null; a.speed = 0; return; }
  const diff = Math.atan2(Math.sin(Math.atan2(dx, dz) - a.heading), Math.cos(Math.atan2(dx, dz) - a.heading));
  a.heading = (a.heading + Math.sign(diff) * Math.min(Math.abs(diff), T.turnRate * dtReal)) % TWO_PI;
  const base = a.action === 'flee' ? def.run * T.fleeSpeedFactor : def.walk;
  const sp = base * (lifeStage(a) === 'baby' ? T.babySpeed : 1) * (a.health < T.weakHealth ? HALF : 1);
  const step = Math.min(d, sp * dtReal);
  const next = clampTo(hab, { x: a.x + Math.sin(a.heading) * step, z: a.z + Math.cos(a.heading) * step }, T.hardMargin);
  a.x = next.x; a.z = next.z; a.speed = sp;
}

function updateBreeding(a: AnimalState, def: SpeciesDef, world: SimWorld, minutes: number, rng: Rng, events: SimEvent[]): void {
  if (a.pregnantDays >= 0) {
    a.pregnantDays += minutes / T.minutesPerDay;
    if (a.pregnantDays < def.gestationDays) return;
    a.pregnantDays = -1;
    events.push({ type: 'birth', motherId: a.id, fatherId: a.mateId });
    a.mateId = null;
    return;
  }
  if (a.sex !== 'F' || lifeStage(a) !== 'adult' || a.happiness <= T.breedHappiness || a.injured) return;
  const male = world.herdmates(a).find((m) => m.sex === 'M' && lifeStage(m) === 'adult' && dist(a, m) < T.herdRadius);
  if (male && rng() < T.breedChancePerDay * (minutes / T.minutesPerDay)) { a.pregnantDays = 0; a.mateId = male.id; }
}

/**
 * Advance one animal by `minutes` of game time; `dtReal` is real seconds for movement.
 * Returns events (birth, recovery) for the game layer.
 */
export function tickAnimal(a: AnimalState, world: SimWorld, minutes: number, dtReal: number, rng: Rng): SimEvent[] {
  const events: SimEvent[] = [];
  const def = SPECIES[a.species];
  decayNeeds(a, minutes);
  updateHealth(a, minutes, events);
  if (!a.controlled) {
    a.actionMinutes += minutes;
    decide(a, world, rng);
    steer(a, def, world.habitat(a.home), dtReal);
    if (!a.target) AT_TARGET[a.action]?.(a, world, minutes);
  }
  updateBreeding(a, def, world, minutes, rng, events);
  a.happiness = computeHappiness(a, world);
  return events;
}

let idCounter = 0;
const ID_RADIX = 36;
export const newId = (species: string): string => `${species}-${Date.now().toString(ID_RADIX)}-${(idCounter++).toString(ID_RADIX)}`;

export function createAnimal(species: string, x: number, z: number, rng: Rng, over: Partial<AnimalState> = {}): AnimalState {
  const def = SPECIES[species];
  const roll = (lo: number, span: number): number => lo + rng() * span;
  const n = T.spawnNeeds;
  const base: AnimalState = {
    id: newId(species), species, home: def.zone, name: def.name.split(' ').pop() ?? species, sex: rng() < HALF ? 'F' : 'M',
    ageDays: def.adultAgeDays * roll(T.spawnAgeMin, 1), x, z, heading: rng() * TWO_PI, speed: 0,
    hunger: roll(n.lo, n.span), thirst: roll(n.lo, n.span), energy: roll(n.lo, n.span), social: roll(n.lo, n.span), fun: roll(n.lo, n.span),
    health: roll(T.spawnHealth, MAX - T.spawnHealth), stress: 0, happiness: T.spawnHappiness, boldness: rng(), action: 'idle', target: null, targetId: null,
    actionMinutes: 0, injured: false, treated: false, examined: false, pregnantDays: -1, mateId: null, motherId: null, fatherId: null,
    genes: { size: roll(T.genes.sizeMin, T.genes.sizeSpan), hue: (rng() - HALF) / HALF }, controlled: false,
  };
  return { ...base, ...over };
}

/** Child genes: parents' average plus a small mutation. */
export function inheritGenes(mother: Genes, father: Genes | null, rng: Rng): Genes {
  const f = father ?? mother;
  const mutate = (scale: number): number => (rng() - HALF) * T.genes.mutation * scale;
  return {
    size: clamp((mother.size + f.size) * HALF + mutate(1), T.genes.sizeMin, T.genes.sizeMin + T.genes.sizeSpan + T.genes.mutation),
    hue: clamp((mother.hue + f.hue) * HALF + mutate(T.genes.hueMutationScale), -1, 1),
  };
}

export type FeedResult = { ok: boolean; reason: 'ok' | 'wrong-food' | 'full' };

/** Hand-feed an animal. Wrong food is refused (an educational moment, not a penalty). */
export function handFeed(a: AnimalState, food: FoodId): FeedResult {
  const def = SPECIES[a.species];
  if (!accepts(def, food, lifeStage(a))) return { ok: false, reason: 'wrong-food' };
  if (a.hunger >= T.sated) return { ok: false, reason: 'full' };
  a.hunger = clamp(a.hunger + (food === 'milk' ? T.handFeed.milk : T.handFeed.food));
  a.fun = clamp(a.fun + T.handFeed.fun);
  a.health = clamp(a.health + (food === 'milk' && a.injured && a.treated ? T.handFeed.milkHeal : T.handFeed.heal));
  return { ok: true, reason: 'ok' };
}

/** Mulberry32 — a small seeded PRNG so simulations are reproducible in tests. */
export function seededRng(seed: number): Rng {
  /* eslint-disable ts-patterns/no-magic-numbers -- published Mulberry32 constants */
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  /* eslint-enable ts-patterns/no-magic-numbers */
}
