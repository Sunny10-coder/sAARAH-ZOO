// English + Malayalam UI strings. Malayalam strings are a first pass and need
// review by a native speaker before release (tracked in DEVELOPMENT_STATUS.md).
export type Lang = 'en' | 'ml';

const STRINGS = {
  continue: { en: 'Continue Game', ml: 'കളി തുടരുക' },
  newAdventure: { en: 'New Adventure', ml: 'പുതിയ സാഹസികത' },
  buildZoo: { en: 'Build Your Zoo', ml: 'നിങ്ങളുടെ മൃഗശാല നിർമ്മിക്കുക' },
  explore: { en: 'Explore Zoo', ml: 'മൃഗശാല കാണുക' },
  rescue: { en: 'Animal Rescue', ml: 'മൃഗ രക്ഷാപ്രവർത്തനം' },
  kids: { en: 'Kids World', ml: 'കുട്ടികളുടെ ലോകം' },
  encyclopedia: { en: 'Wildlife Encyclopedia', ml: 'വന്യജീവി വിജ്ഞാനകോശം' },
  settings: { en: 'Settings', ml: 'ക്രമീകരണങ്ങൾ' },
  tagline: { en: 'Explore · Care · Discover', ml: 'കാണുക · പരിപാലിക്കുക · കണ്ടെത്തുക' },
  missions: { en: 'Missions', ml: 'ദൗത്യങ്ങൾ' },
  inventory: { en: 'Supplies', ml: 'സാധനങ്ങൾ' },
  feed: { en: 'Feed', ml: 'തീറ്റ കൊടുക്കുക' },
  examine: { en: 'Examine', ml: 'പരിശോധിക്കുക' },
  treat: { en: 'Treat', ml: 'ചികിത്സിക്കുക' },
  hunger: { en: 'Fed', ml: 'വിശപ്പ്' },
  thirst: { en: 'Water', ml: 'ദാഹം' },
  energy: { en: 'Energy', ml: 'ഊർജ്ജം' },
  health: { en: 'Health', ml: 'ആരോഗ്യം' },
  happiness: { en: 'Happiness', ml: 'സന്തോഷം' },
  social: { en: 'Social', ml: 'കൂട്ട്' },
  visitors: { en: 'Visitors', ml: 'സന്ദർശകർ' },
  saved: { en: 'Game saved', ml: 'സേവ് ചെയ്തു' },
  loaded: { en: 'Game loaded', ml: 'ലോഡ് ചെയ്തു' },
  wrongFood: { en: "doesn't eat", ml: 'കഴിക്കില്ല' },
  close: { en: 'Close', ml: 'അടയ്ക്കുക' },
  back: { en: 'Back', ml: 'തിരികെ' },
  resume: { en: 'Resume', ml: 'തുടരുക' },
  quit: { en: 'Main Menu', ml: 'പ്രധാന മെനു' },
} as const;

export type StringKey = keyof typeof STRINGS;
let lang: Lang = 'en';
export const setLang = (l: Lang): void => { lang = l; };
export const getLang = (): Lang => lang;
export const t = (k: StringKey): string => STRINGS[k][lang];
