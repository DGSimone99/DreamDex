import { onForget } from './memory';
import type { TargetPlan, AllyHitPlan, SidePlan, ClashSetup } from './clashTypes';
import { type Fighter, lastIn, fourKey, arenaFor } from './clashArena';

/** I piani che ogni lato può provare in uno scontro del Meta (pairClash.ts): chi colpire, quali aiuti usare, quando uscire. */

/** Quanti piani al massimo prova un lato (oltre, si tolgono i meno sensati: vedi plansOf). */
export const PLAN_LIMIT = 24;

/** Quante mosse di stato diverse prova ognuno nei piani. */
const STATUS_TRIES = 2;

const planStore = new WeakMap<ClashSetup, [SidePlan[] | null, SidePlan[] | null]>();
/** I piani di un lato, 0 = mine, 1 = il meta (tenuti per scontro: la regia del singolo li chiede a ogni scontro giocato). */
export function plansOf(setup: ClashSetup, side: 0 | 1): SidePlan[] {
  let both = planStore.get(setup);
  if (!both) { both = [null, null]; planStore.set(setup, both); }
  return (both[side] ??= sharedPlans(setup, side));
}
/**
 * I piani dipendono solo da chi è in campo (e da quanti in panchina): fra gli scontri con gli stessi quattro si
 * riusano (2026-12-14, velocità). Per contenuto, con un limite.
 */
const planShare = new Map<string, SidePlan[]>();
const PLAN_SHARE_LIMIT = 50_000;
onForget(() => planShare.clear());
function sharedPlans(setup: ClashSetup, side: 0 | 1): SidePlan[] {
  const key = `${side}|${setup.helps ? 1 : 0}|${lastIn(setup)}|${setup.tera ? 1 : 0}|${fourKey(setup)}|${side === 0 ? setup.bench?.length ?? 0 : ''}|${setup.duo ? 1 : 0}`;
  let plans = planShare.get(key);
  if (!plans) {
    if (planShare.size >= PLAN_SHARE_LIMIT) planShare.clear();
    plans = plansFor(setup, side);
    planShare.set(key, plans);
  }
  return plans;
}
/**
 * Bersaglio × mossa ad area sul compagno × (con `helps`) ogni aiuto acceso o spento. Lo stesso Pokémon non fa due cose al
 * turno 1. Sopra PLAN_LIMIT si tolgono prima i piani 'hurt', poi quelli 'second' e 'split' con aiuti; i piani senza aiuti
 * restano sempre.
 */
function plansFor(setup: ClashSetup, side: 0 | 1): SidePlan[] {
  const arena = arenaFor(setup);
  const own = [arena.fighters[side * 2], arena.fighters[side * 2 + 1]];
  const opp = [arena.fighters[(1 - side) * 2], arena.fighters[(1 - side) * 2 + 1]].filter(Boolean);
  const targets: TargetPlan[] = opp.length > 1 ? ['first', 'second', 'split'] : ['first'];
  const ally: AllyHitPlan[] = ['avoid'];
  const hurter = own.find(f => f && arena.hurtsAlly(f.at));
  if (hurter) {
    ally.push('hurt');
    if (own.some(f => f && f.protects && arena.hurtsAlly(f.at ^ 1))) ally.push('use');
  }
  const base: SidePlan[] = targets.flatMap(target => ally.map(allyHit => ({ target, allyHit })));
  if (!setup.helps) return base;
  const bench = side === 0 ? setup.bench?.length ?? 0 : 0;
  // Il meta non cambia mai. Coppia vera: Parting Shot senza nessuno che entri (abbassa le statistiche e resta)
  const stays = (f: Fighter) => side === 1 && !!setup.duo && f.pivotStatus === 'partingshot' && !f.attacks.some(a => a.pivot);
  const outs = (f: Fighter): number[] => (side === 0 ? Array.from({ length: bench }, (_, to) => to) : stays(f) ? [0] : []);
  // Si esce dal campo solo cadendo o col pivot (U-turn, Teleport, Parting Shot…), al turno 1 o 2
  // (2026-12-14, utente: "il cambio è solo se cade o in caso di pivot")
  const swaps: SidePlan[] = own.flatMap(f => (f && f.pivots ? outs(f).flatMap(to =>
    ([1, 2] as const).map((turn): SidePlan => ({ target: 'first', allyHit: 'avoid', swap: { slot: f.slot, to, turn } }))) : []));
  // Chi ha uno strumento Scelta resterebbe bloccato sulla mossa d'aiuto: attacca e basta
  const users = (test: (f: Fighter) => boolean) => own.filter((f): f is Fighter => !!f && !f.choice && test(f)).map(f => f.slot);
  // Fake Out solo al primo turno in campo: nel singolo, solo chi è appena entrato (2026-12-10)
  const newcomer = lastIn(setup);
  // Mai su chi non lo sente (tipo Spettro, Psychic Surge a parte): niente danno, niente tentennamento (2026-12-14, Rillaboom
  // tirava Fake Out a Flutter Mane)
  const fakeHits = (user: 0 | 1, o: Fighter) => arena.dmg(own[user]!.id, own[user]!.attacks.length, o.id, false, 0, true) > 0;
  const fake: (SidePlan['fakeOut'])[] = [undefined, ...users(f => f.fakeOut && (newcomer < 0 || f.at === newcomer)).flatMap(user => opp.map((o, on) => (fakeHits(user, o!) ? { user, on: on as 0 | 1 } : undefined)).filter(x => !!x))];
  const redirect: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.redirect)];
  const tailwind: (0 | 1 | undefined)[] = [undefined, ...users(f => f.tailwind)];
  const trickRoom: (0 | 1 | undefined)[] = [undefined, ...users(f => f.trickRoom)];
  const screen: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.screen)];
  const fields: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.fieldMove)];
  const setupBy: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.setup)];
  // Taunt solo su chi ha una mossa di stato che conta qui (Follow Me, Tailwind, Trick Room, schermi, potenziamento, Protect)
  const statusUser = (f: Fighter | null | undefined) => !!f && (!!f.redirect || !!f.fieldMove || f.tailwind || f.trickRoom || !!f.screen || !!f.setup || f.protects || f.heal > 0 || f.statuses.length > 0);
  const taunts: (SidePlan['taunt'])[] = [undefined, ...users(f => f.taunt).flatMap(user => opp.map((o, on) => (statusUser(o) ? { user, on: on as 0 | 1 } : undefined)).filter(x => !!x))];
  // La mossa di stato solo su chi la prende
  const statuses: (SidePlan['status'])[] = [undefined, ...users(f => f.statuses.length > 0).flatMap(user => own[user]!.statuses.slice(0, STATUS_TRIES).flatMap(st => opp.map((o, on) =>
    (o && o.takes(st.id, st.kind, own[user]!.types) > 0 ? { user, on: on as 0 | 1, id: st.id } : undefined))).filter(x => !!x))];
  const debuffs: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.debuff)];
  const wears: (0 | 1 | undefined)[] = [undefined, ...users(f => f.statuses.length > 0)];
  const knocks: (0 | 1 | undefined)[] = [undefined, ...users(f => f.attacks.some(a => a.knock) && opp.some(o => !!o && o.removable))];
  // Il supporto al compagno: solo in doppio
  const supports: (0 | 1 | undefined)[] = [undefined, ...(own[0] && own[1] ? users(f => f.helping || f.coach || !!f.mend || f.afterYou) : [])];
  // Wide Guard solo contro chi ha mosse ad area
  const wides: (0 | 1 | undefined)[] = [undefined, ...(opp.some(o => o && o.attacks.some(a => a.spread)) ? users(f => f.wide) : [])];
  // Encore solo contro chi ha una mossa che non attacca; Substitute per chi ce l'ha
  const encores: (0 | 1 | undefined)[] = [undefined, ...(opp.some(o => statusUser(o)) ? users(f => f.encore) : [])];
  const subs: (0 | 1 | undefined)[] = [undefined, ...users(f => f.sub)];
  const helped: SidePlan[] = [];
  // Ogni scelta con le sue possibilità (la prima è "niente"): si combinano tutte, nell'ordine dell'elenco. Si tengono solo
  // quelle che questo lato ha davvero (2026-12-17, velocità)
  const choices = ([['fakeOut', fake], ['redirect', redirect], ['tailwind', tailwind], ['trickRoom', trickRoom], ['screen', screen], ['field', fields], ['setup', setupBy], ['taunt', taunts], ['status', statuses],
    ['debuff', debuffs], ['wear', wears], ['knock', knocks], ['support', supports], ['wide', wides], ['encore', encores], ['sub', subs]] as [keyof SidePlan, (0 | 1 | { user: 0 | 1 } | undefined)[]][]).filter(([, list]) => list.length > 1);
  const combine = (plan: SidePlan, k: number, busy: number, any: boolean) => {
    if (k === choices.length) { if (any) helped.push(plan); return; }
    const [key, list] = choices[k];
    for (const x of list) {
      if (x === undefined) { combine(plan, k + 1, busy, any); continue; }
      // Un Pokémon, una cosa al turno 1 (chi devia i colpi lo fa a ogni turno e non fa altro); il logoramento viene dopo
      const bit = key === 'wear' ? 0 : 1 << (typeof x === 'object' ? x.user : x);
      if (!(busy & bit)) combine({ ...plan, [key]: x }, k + 1, busy | bit, true);
    }
  };
  for (const b of base) combine(b, 0, 0, false);
  // Prima i piani con un aiuto solo, poi quelli che ne combinano di più: se si taglia, restano i più semplici
  const count = (p: SidePlan) => Object.keys(p).length - 2; // senza target e allyHit, che ci sono sempre
  // Chi mette lo schermo o il meteo al turno 1 e poi esce al turno 2 (il campo si paga, dal singolo)
  const carried = helped.filter(p => count(p) === 1 && (p.screen ?? p.field) !== undefined);
  // Coppia vera: Fake Out al turno 1 e Parting Shot al turno 2 (Incineroar)
  const opened = helped.filter(p => p.fakeOut && count(p) === 1 && stays(own[p.fakeOut.user]!));
  helped.push(...opened.flatMap(p => swaps.filter(x => x.swap!.slot === p.fakeOut!.user && x.swap!.turn === 2).map(x => ({ ...p, swap: x.swap }))));
  helped.push(...swaps, ...carried.flatMap(p => swaps.filter(x => x.swap!.slot === (p.screen ?? p.field) && x.swap!.turn === 2).map(x => ({ ...p, swap: x.swap }))));
  let extra = helped.map((p, k) => ({ p, k, n: count(p) })).sort((x, y) => x.n - y.n || x.k - y.k).map(x => x.p);
  const room = PLAN_LIMIT - base.length;
  if (extra.length > room) extra = extra.filter(p => p.allyHit !== 'hurt');
  if (extra.length > room) extra = extra.filter(p => p.target !== 'second');
  if (extra.length > room) extra = extra.filter(p => p.target !== 'split');
  return [...base, ...extra.slice(0, Math.max(0, room))];
}
