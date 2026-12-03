// Species catalogue: simulation parameters + encyclopedia content.
// Pure data — no engine imports, so it is shared by the sim, the UI and unit tests.
/* eslint-disable ts-patterns/no-magic-numbers -- data table: every number is named by its field */

export type FoodId = 'hay' | 'browse' | 'meat' | 'pellets' | 'greens' | 'milk';
export type ItemId = FoodId | 'medkit';
export type ZoneId = 'safari' | 'lions' | 'farm' | 'rescue' | 'hub';
export type CallKind = 'trumpet' | 'roar' | 'grunt' | 'bray' | 'bleat' | 'quack' | 'squeak' | 'baa' | 'hum';

export interface SpeciesDef {
  id: string;
  name: string;
  nameMl: string; // Malayalam — needs native-speaker review (see DEVELOPMENT_STATUS.md)
  scientific: string;
  zone: ZoneId;
  diet: FoodId[];
  grazer: boolean; // can slowly graze anywhere in its habitat
  social: 'herd' | 'pride' | 'flock' | 'pair';
  skittish: number; // 0..1, flee tendency when a person is close
  walk: number; // m/s
  run: number; // m/s
  nocturnal: boolean;
  gestationDays: number; // in-game days (accelerated)
  adultAgeDays: number; // in-game days (accelerated)
  call: CallKind;
  iucn: string;
  habitat: string;
  range: string;
  dietText: string;
  fact: string;
}

export const SPECIES: Record<string, SpeciesDef> = {
  elephant: {
    id: 'elephant', name: 'African Bush Elephant', nameMl: 'ആന', scientific: 'Loxodonta africana',
    zone: 'safari', diet: ['hay', 'browse', 'greens', 'milk'], grazer: true, social: 'herd', skittish: 0.1,
    walk: 1.3, run: 4.5, nocturnal: false, gestationDays: 6, adultAgeDays: 12, call: 'trumpet',
    iucn: 'Endangered', habitat: 'Savanna, grassland and woodland', range: 'Sub-Saharan Africa',
    dietText: 'Grasses, leaves, bark, fruit — up to 150 kg of plants a day',
    fact: 'Elephants talk with low rumbles that can travel several kilometres through the ground.',
  },
  giraffe: {
    id: 'giraffe', name: 'Giraffe', nameMl: 'ജിറാഫ്', scientific: 'Giraffa camelopardalis',
    zone: 'safari', diet: ['browse', 'pellets'], grazer: false, social: 'herd', skittish: 0.35,
    walk: 1.5, run: 6, nocturnal: false, gestationDays: 5, adultAgeDays: 10, call: 'hum',
    iucn: 'Vulnerable', habitat: 'Open woodland and savanna', range: 'Eastern and southern Africa',
    dietText: 'Leaves of acacia and other trees, reached with a 45 cm tongue',
    fact: 'A giraffe\'s neck has seven vertebrae — the same number as a human neck.',
  },
  zebra: {
    id: 'zebra', name: 'Plains Zebra', nameMl: 'സീബ്ര', scientific: 'Equus quagga',
    zone: 'safari', diet: ['hay', 'pellets'], grazer: true, social: 'herd', skittish: 0.6,
    walk: 1.4, run: 7, nocturnal: false, gestationDays: 4, adultAgeDays: 8, call: 'bray',
    iucn: 'Near Threatened', habitat: 'Grassland and savanna', range: 'Eastern and southern Africa',
    dietText: 'Mostly grasses, some leaves and shoots',
    fact: 'Every zebra\'s stripe pattern is unique, like a fingerprint.',
  },
  rhino: {
    id: 'rhino', name: 'White Rhinoceros', nameMl: 'കാണ്ടാമൃഗം', scientific: 'Ceratotherium simum',
    zone: 'safari', diet: ['hay', 'greens'], grazer: true, social: 'pair', skittish: 0.25,
    walk: 1.1, run: 5, nocturnal: false, gestationDays: 6, adultAgeDays: 11, call: 'grunt',
    iucn: 'Near Threatened', habitat: 'Grassland and savanna with water nearby', range: 'Southern and eastern Africa',
    dietText: 'Short grasses, cropped with a wide square lip',
    fact: '"White" rhino probably comes from a word meaning "wide", for its broad mouth.',
  },
  lion: {
    id: 'lion', name: 'Lion', nameMl: 'സിംഹം', scientific: 'Panthera leo',
    zone: 'lions', diet: ['meat'], grazer: false, social: 'pride', skittish: 0.05,
    walk: 1.2, run: 8, nocturnal: true, gestationDays: 4, adultAgeDays: 9, call: 'roar',
    iucn: 'Vulnerable', habitat: 'Savanna and open woodland', range: 'Sub-Saharan Africa; a small population in India (Gir)',
    dietText: 'Carnivore — in the zoo, prepared meat on a strict feeding schedule',
    fact: 'Lions rest for up to 20 hours a day. A roar can be heard 8 km away.',
  },
  goat: {
    id: 'goat', name: 'Domestic Goat', nameMl: 'ആട്', scientific: 'Capra hircus',
    zone: 'farm', diet: ['hay', 'pellets', 'greens'], grazer: true, social: 'herd', skittish: 0.15,
    walk: 1.1, run: 3.5, nocturnal: false, gestationDays: 3, adultAgeDays: 5, call: 'bleat',
    iucn: 'Domesticated', habitat: 'Farms worldwide', range: 'Worldwide',
    dietText: 'Hay, leafy greens and goat pellets',
    fact: 'Goats have rectangular pupils that give them a very wide field of view.',
  },
  sheep: {
    id: 'sheep', name: 'Domestic Sheep', nameMl: 'ചെമ്മരിയാട്', scientific: 'Ovis aries',
    zone: 'farm', diet: ['hay', 'pellets', 'greens'], grazer: true, social: 'flock', skittish: 0.3,
    walk: 1.0, run: 3.5, nocturnal: false, gestationDays: 3, adultAgeDays: 5, call: 'baa',
    iucn: 'Domesticated', habitat: 'Farms worldwide', range: 'Worldwide',
    dietText: 'Grass and hay',
    fact: 'Sheep can recognise the faces of other sheep — and of people — for years.',
  },
  rabbit: {
    id: 'rabbit', name: 'Domestic Rabbit', nameMl: 'മുയൽ', scientific: 'Oryctolagus cuniculus',
    zone: 'farm', diet: ['hay', 'greens', 'pellets'], grazer: true, social: 'flock', skittish: 0.5,
    walk: 0.8, run: 4, nocturnal: false, gestationDays: 2, adultAgeDays: 3, call: 'squeak',
    iucn: 'Domesticated (wild European rabbit: Endangered)', habitat: 'Farms and homes', range: 'Worldwide',
    dietText: 'Mostly hay, plus leafy greens',
    fact: 'A rabbit\'s teeth never stop growing — chewing hay keeps them healthy.',
  },
  duck: {
    id: 'duck', name: 'Domestic Duck', nameMl: 'താറാവ്', scientific: 'Anas platyrhynchos domesticus',
    zone: 'farm', diet: ['greens', 'pellets'], grazer: true, social: 'flock', skittish: 0.4,
    walk: 0.6, run: 2, nocturnal: false, gestationDays: 2, adultAgeDays: 3, call: 'quack',
    iucn: 'Domesticated (wild mallard: Least Concern)', habitat: 'Ponds and farms', range: 'Worldwide',
    dietText: 'Leafy greens, grains and duck pellets — never bread',
    fact: 'Ducks\' feathers are waterproof thanks to oil from a gland near the tail.',
  },
};

export interface ItemDef { id: ItemId; name: string; nameMl: string; cost: number; }
export const ITEMS: Record<ItemId, ItemDef> = {
  hay: { id: 'hay', name: 'Hay', nameMl: 'വൈക്കോൽ', cost: 5 },
  browse: { id: 'browse', name: 'Acacia browse', nameMl: 'ഇലക്കമ്പുകൾ', cost: 8 },
  meat: { id: 'meat', name: 'Meat', nameMl: 'മാംസം', cost: 20 },
  pellets: { id: 'pellets', name: 'Pellets', nameMl: 'ഉരുളകൾ', cost: 4 },
  greens: { id: 'greens', name: 'Leafy greens', nameMl: 'ഇലക്കറികൾ', cost: 4 },
  milk: { id: 'milk', name: 'Milk bottle', nameMl: 'പാൽക്കുപ്പി', cost: 10 },
  medkit: { id: 'medkit', name: 'Vet kit', nameMl: 'ചികിത്സാ കിറ്റ്', cost: 40 },
};

export const speciesList = (): SpeciesDef[] => Object.values(SPECIES);
