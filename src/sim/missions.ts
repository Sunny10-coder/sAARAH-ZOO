// Event-driven missions. The game emits GameEvents; missions advance when a
// step's matcher accepts one. Engine-free and serialisable.
/* eslint-disable ts-patterns/no-magic-numbers -- mission content table: counts and rewards are named by their fields */
import type { FoodId } from './species';

export type GameEvent =
  | { type: 'pickup'; item: string }
  | { type: 'feed'; species: string; food: FoodId; animalId: string }
  | { type: 'refill'; kind: 'feeder' | 'trough'; zone: string }
  | { type: 'examine'; species: string; animalId: string }
  | { type: 'treat'; species: string; animalId: string }
  | { type: 'recovered'; species: string; animalId: string }
  | { type: 'enterVehicle' }
  | { type: 'reach'; place: string }
  | { type: 'photo'; species: string[] }
  | { type: 'build'; kind: string; zone: string }
  | { type: 'clean'; zone: string };

export interface MissionStep { text: string; textMl: string; count: number; match: (e: GameEvent) => boolean; place?: string; }
export interface MissionDef { id: string; title: string; titleMl: string; brief: string; reward: { money: number; xp: number }; steps: MissionStep[]; }
export interface MissionProgress { id: string; step: number; count: number; done: boolean; }

export const MISSIONS: MissionDef[] = [
  {
    id: 'rescue-calf',
    title: 'Rescue the Elephant Calf',
    titleMl: 'ആനക്കുട്ടിയെ രക്ഷിക്കുക',
    brief: 'A young elephant was found alone with an injured leg. Help the sanctuary team nurse her back to health.',
    reward: { money: 1500, xp: 200 },
    steps: [
      { text: 'Collect a vet kit and milk bottles at the Food & Supply Store', textMl: 'സ്റ്റോറിൽ നിന്ന് ചികിത്സാ കിറ്റും പാലും എടുക്കുക', count: 1, place: 'store', match: (e) => e.type === 'pickup' && e.item === 'medkit' },
      { text: 'Examine the calf in the Rescue Nursery', textMl: 'ആനക്കുട്ടിയെ പരിശോധിക്കുക', count: 1, place: 'nursery', match: (e) => e.type === 'examine' && e.species === 'elephant' },
      { text: 'Treat her injured leg', textMl: 'കാലിലെ മുറിവ് ചികിത്സിക്കുക', count: 1, place: 'nursery', match: (e) => e.type === 'treat' && e.species === 'elephant' },
      { text: 'Bottle-feed the calf (2 bottles)', textMl: 'കുട്ടിക്ക് പാൽ കൊടുക്കുക (2)', count: 2, place: 'nursery', match: (e) => e.type === 'feed' && e.food === 'milk' },
      { text: 'Wait for her to recover', textMl: 'സുഖം പ്രാപിക്കുന്നതുവരെ കാത്തിരിക്കുക', count: 1, place: 'nursery', match: (e) => e.type === 'recovered' && e.species === 'elephant' },
    ],
  },
  {
    id: 'safari-supper',
    title: 'Safari Supper',
    titleMl: 'സഫാരി അത്താഴം',
    brief: 'The safari herds are hungry. Restock the feeders, then take the jeep out and photograph the giraffes.',
    reward: { money: 1200, xp: 150 },
    steps: [
      { text: 'Refill a Safari feeder', textMl: 'സഫാരി തീറ്റത്തൊട്ടി നിറയ്ക്കുക', count: 1, place: 'safariFeeder', match: (e) => e.type === 'refill' && e.kind === 'feeder' && e.zone === 'safari' },
      { text: 'Hand-feed 3 safari animals the right food', textMl: '3 സഫാരി മൃഗങ്ങൾക്ക് ശരിയായ തീറ്റ കൊടുക്കുക', count: 3, place: 'safari', match: (e) => e.type === 'feed' && ['elephant', 'giraffe', 'zebra', 'rhino'].includes(e.species) },
      { text: 'Get into the safari jeep', textMl: 'സഫാരി ജീപ്പിൽ കയറുക', count: 1, place: 'jeep', match: (e) => e.type === 'enterVehicle' },
      { text: 'Drive to the watering hole', textMl: 'ജലാശയത്തിലേക്ക് ഓടിക്കുക', count: 1, place: 'wateringHole', match: (e) => e.type === 'reach' && e.place === 'wateringHole' },
      { text: 'Photograph a giraffe (press P, then click / Space)', textMl: 'ജിറാഫിന്റെ ഫോട്ടോ എടുക്കുക', count: 1, place: 'safari', match: (e) => e.type === 'photo' && e.species.includes('giraffe') },
    ],
  },
  {
    id: 'farm-upgrade',
    title: 'Discovery Farm Makeover',
    titleMl: 'ഫാം നവീകരണം',
    brief: 'Children love the farm. Give the goats and sheep more room and shade using Build mode (press B).',
    reward: { money: 1000, xp: 120 },
    steps: [
      { text: 'Build 4 fence sections in the Farm', textMl: 'ഫാമിൽ 4 വേലി ഭാഗങ്ങൾ നിർമ്മിക്കുക', count: 4, place: 'farm', match: (e) => e.type === 'build' && e.kind === 'fence' && e.zone === 'farm' },
      { text: 'Plant 2 shade trees in the Farm', textMl: 'ഫാമിൽ 2 തണൽമരങ്ങൾ നടുക', count: 2, place: 'farm', match: (e) => e.type === 'build' && e.kind === 'tree' && e.zone === 'farm' },
      { text: 'Add a water trough in the Farm', textMl: 'ഫാമിൽ ഒരു വെള്ളത്തൊട്ടി സ്ഥാപിക്കുക', count: 1, place: 'farm', match: (e) => e.type === 'build' && e.kind === 'trough' && e.zone === 'farm' },
      { text: 'Clean up the Farm paddock', textMl: 'ഫാം വൃത്തിയാക്കുക', count: 1, place: 'farm', match: (e) => e.type === 'clean' && e.zone === 'farm' },
    ],
  },
];

export const newProgress = (): MissionProgress[] => MISSIONS.map((m) => ({ id: m.id, step: 0, count: 0, done: false }));

export interface Advance { missionId: string; stepDone: boolean; missionDone: boolean; }

/** Apply an event to all missions. Pure: returns the next progress and what advanced. */
export function applyEvent(progress: readonly MissionProgress[], event: GameEvent): { progress: MissionProgress[]; advances: Advance[] } {
  const advances: Advance[] = [];
  const next = progress.map((p) => {
    const def = MISSIONS.find((m) => m.id === p.id);
    const step = def?.steps[p.step];
    if (!def || !step || p.done || !step.match(event)) return p;
    const count = p.count + 1;
    if (count < step.count) { advances.push({ missionId: p.id, stepDone: false, missionDone: false }); return { ...p, count }; }
    const done = p.step + 1 >= def.steps.length;
    advances.push({ missionId: p.id, stepDone: true, missionDone: done });
    return { ...p, step: p.step + 1, count: 0, done };
  });
  return { progress: next, advances };
}

export const currentStep = (p: MissionProgress): MissionStep | undefined => MISSIONS.find((m) => m.id === p.id)?.steps[p.step];
