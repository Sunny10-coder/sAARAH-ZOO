// Park economy: visitors, ticket revenue, running costs. Pure functions.
/* eslint-disable ts-patterns/no-magic-numbers -- economy tuning table */
export interface Staff { keepers: number; vets: number; cleaners: number; }
export interface Economy {
  money: number;
  sandbox: boolean;
  ticketPrice: number;
  visitors: number;
  satisfaction: number; // 0..100
  staff: Staff;
  donations: number;
  ledger: { income: number; expenses: number };
}

export const ECON = {
  startMoney: 25000,
  baseVisitors: 40,
  visitorsPerHappy: 6,
  fairPrice: 25,
  priceSensitivity: 1.6,
  salary: { keepers: 120, vets: 200, cleaners: 80 }, // per in-game day
  donationRate: 0.02,
  openHour: 8,
  closeHour: 19,
} as const;

export const newEconomy = (sandbox = false): Economy => ({
  money: sandbox ? Number.POSITIVE_INFINITY : ECON.startMoney,
  sandbox, ticketPrice: ECON.fairPrice, visitors: 0, satisfaction: 70,
  staff: { keepers: 1, vets: 0, cleaners: 1 }, donations: 0, ledger: { income: 0, expenses: 0 },
});

/** Target visitor count from average animal happiness, facilities and price. */
export function targetVisitors(e: Economy, avgHappiness: number, facilities: number, hour: number): number {
  if (hour < ECON.openHour || hour >= ECON.closeHour) return 0;
  const appeal = ECON.baseVisitors + (avgHappiness / 10) * ECON.visitorsPerHappy + facilities * 3;
  const priceFactor = Math.max(0.1, 1 - ((e.ticketPrice - ECON.fairPrice) / ECON.fairPrice) * ECON.priceSensitivity * 0.5);
  return Math.round(appeal * priceFactor);
}

/** Advance the economy by `minutes` of game time. Returns a new Economy. */
export function tickEconomy(e: Economy, minutes: number, avgHappiness: number, facilities: number, hour: number): Economy {
  const target = targetVisitors(e, avgHappiness, facilities, hour);
  const visitors = e.visitors + (target - e.visitors) * Math.min(1, minutes / 30);
  const arrivals = Math.max(0, target - e.visitors) * Math.min(1, minutes / 30);
  const ticketIncome = arrivals * e.ticketPrice;
  const donation = visitors * ECON.donationRate * minutes * (avgHappiness / 100);
  const s = ECON.salary;
  const wages = ((e.staff.keepers * s.keepers + e.staff.vets * s.vets + e.staff.cleaners * s.cleaners) / 1440) * minutes;
  const income = ticketIncome + donation;
  const satisfaction = Math.max(0, Math.min(100, avgHappiness * 0.6 + Math.min(40, facilities * 4) - Math.max(0, e.ticketPrice - ECON.fairPrice)));
  return {
    ...e, visitors, satisfaction, donations: e.donations + donation,
    money: e.sandbox ? e.money : e.money + income - wages,
    ledger: { income: e.ledger.income + income, expenses: e.ledger.expenses + wages },
  };
}

export function spend(e: Economy, amount: number): Economy | null {
  if (e.sandbox) return e;
  if (e.money < amount) return null;
  return { ...e, money: e.money - amount, ledger: { ...e.ledger, expenses: e.ledger.expenses + amount } };
}
