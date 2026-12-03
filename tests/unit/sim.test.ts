/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-loop-statements -- test fixtures; fixed-step time loops drive the sim */
import { describe, expect, it } from 'vitest';
import { createAnimal, handFeed, inheritGenes, seededRng, tickAnimal, type AnimalState, type SimWorld, type Source } from '../../src/sim/animal';
import { applyEvent, newProgress } from '../../src/sim/missions';
import { newEconomy, spend, tickEconomy } from '../../src/sim/economy';

const hab = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };

function makeWorld(animals: AnimalState[], sources: Source[], player: { x: number; z: number } | null = null): SimWorld {
  return {
    habitat: () => hab,
    sources: () => sources,
    herdmates: (a) => animals.filter((b) => b !== a && b.species === a.species),
    shelter: () => null,
    playerPos: () => player,
    isNight: () => false,
    raining: () => false,
    cleanliness: () => 90,
  };
}

const run = (a: AnimalState, w: SimWorld, seconds: number): void => {
  const rng = seededRng(7);
  for (let i = 0; i < seconds * 10; i++) tickAnimal(a, w, 0.1, 0.1, rng);
};

describe('animal simulation', () => {
  it('a hungry animal walks to a feeder that holds its food and eats', () => {
    const rng = seededRng(1);
    const zebra = createAnimal('zebra', 0, 0, rng, { hunger: 10, thirst: 100, energy: 100, social: 100, fun: 100 });
    const feeder: Source = { id: 'f1', kind: 'food', x: 20, z: 0, amount: 100, foods: ['hay'] };
    const w = makeWorld([zebra], [feeder]);
    run(zebra, w, 60);
    expect(zebra.hunger).toBeGreaterThan(50);
    expect(feeder.amount).toBeLessThan(100);
  });

  it('ignores a feeder holding the wrong food (lion vs hay)', () => {
    const lion = createAnimal('lion', 0, 0, seededRng(2), { hunger: 10 });
    const w = makeWorld([lion], [{ id: 'f', kind: 'food', x: 10, z: 0, amount: 100, foods: ['hay'] }]);
    run(lion, w, 5);
    expect(lion.action).not.toBe('eat');
  });

  it('a skittish animal flees from a nearby person', () => {
    const zebra = createAnimal('zebra', 0, 0, seededRng(3), { boldness: 0, hunger: 100, thirst: 100, energy: 100, social: 100, fun: 100 });
    const w = makeWorld([zebra], [], { x: 1, z: 0 });
    run(zebra, w, 0.5);
    expect(zebra.action).toBe('flee');
    run(zebra, w, 3);
    expect(Math.hypot(zebra.x - 1, zebra.z)).toBeGreaterThan(4);
  });

  it('injured animals recover only after treatment', () => {
    const calf = createAnimal('elephant', 0, 0, seededRng(4), { injured: true, health: 35, ageDays: 1, hunger: 90, thirst: 90 });
    const w = makeWorld([calf], [{ id: 'pond', kind: 'water', x: 0, z: 0, amount: 100, natural: true }]);
    run(calf, w, 30);
    expect(calf.injured).toBe(true);
    calf.treated = true;
    calf.hunger = 100;
    const events = [] as string[];
    for (let i = 0; i < 9000 && calf.injured; i++) events.push(...tickAnimal(calf, w, 0.1, 0.1, seededRng(i)).map((e) => e.type));
    expect(calf.injured).toBe(false);
    expect(events).toContain('recovered');
  });

  it('refuses the wrong food and accepts the right one', () => {
    const giraffe = createAnimal('giraffe', 0, 0, seededRng(5), { hunger: 40 });
    expect(handFeed(giraffe, 'meat').reason).toBe('wrong-food');
    expect(handFeed(giraffe, 'browse').ok).toBe(true);
    expect(giraffe.hunger).toBe(65);
  });

  it('only babies of milk-drinking species accept milk', () => {
    const adult = createAnimal('elephant', 0, 0, seededRng(6), { hunger: 40 });
    const calf = createAnimal('elephant', 0, 0, seededRng(6), { hunger: 40, ageDays: 1 });
    expect(handFeed(adult, 'milk').ok).toBe(false);
    expect(handFeed(calf, 'milk').ok).toBe(true);
  });

  it('genes inherit within bounds', () => {
    const g = inheritGenes({ size: 1.1, hue: 1 }, { size: 0.9, hue: -1 }, seededRng(9));
    expect(g.size).toBeGreaterThan(0.85);
    expect(g.size).toBeLessThan(1.2);
    expect(Math.abs(g.hue)).toBeLessThanOrEqual(1);
  });
});

describe('missions', () => {
  it('advances step by step and completes', () => {
    let p = newProgress();
    const send = (e: Parameters<typeof applyEvent>[1]) => { const r = applyEvent(p, e); p = r.progress; return r.advances; };
    send({ type: 'pickup', item: 'medkit' });
    send({ type: 'examine', species: 'elephant', animalId: 'a' });
    send({ type: 'treat', species: 'elephant', animalId: 'a' });
    send({ type: 'feed', species: 'elephant', food: 'milk', animalId: 'a' });
    expect(p[0].step).toBe(3);
    send({ type: 'feed', species: 'elephant', food: 'milk', animalId: 'a' });
    const adv = send({ type: 'recovered', species: 'elephant', animalId: 'a' });
    expect(adv[0].missionDone).toBe(true);
    expect(p[0].done).toBe(true);
  });

  it('ignores events for a later step', () => {
    const { progress } = applyEvent(newProgress(), { type: 'treat', species: 'elephant', animalId: 'a' });
    expect(progress[0].step).toBe(0);
  });
});

describe('economy', () => {
  it('earns ticket money when open and animals are happy', () => {
    let e = newEconomy();
    const start = e.money;
    for (let i = 0; i < 120; i++) e = tickEconomy(e, 1, 85, 5, 12);
    expect(e.visitors).toBeGreaterThan(10);
    expect(e.money).toBeGreaterThan(start);
  });

  it('has no visitors at night and refuses unaffordable purchases', () => {
    const e = tickEconomy(newEconomy(), 60, 85, 5, 23);
    expect(e.visitors).toBe(0);
    expect(spend({ ...e, money: 10 }, 50)).toBeNull();
    expect(spend(newEconomy(true), 1e9)).not.toBeNull();
  });
});
