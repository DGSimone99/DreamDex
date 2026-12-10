import { battleName, battleSpecies, toID } from './dex';
import { parries, type HeldBy } from './cores';
import { enables, teamEnabler, usesCondition, type Condition } from './synergy';
import type { TeamSet } from './sets';
import { REDIRECT_MOVES } from './clashRules';
import { defensiveMultiplier, TYPES, type TypeName } from './types';

/**
 * I due core del doppio (2026-12-08, utente), al posto del core difensivo e di quello offensivo del singolo.
 * Misurati sui banchi da torneo (Gen 9 Doubles OU 126 team, National Dex Doubles 110) contro team mescolati coi loro set.
 *
 * Core di sinergia (Synergy core), la base: una coppia che si copre le debolezze a vicenda (ognuno para almeno un tipo
 * all'altro reggendolo davvero), con al massimo una debolezza in comune, e che insieme attacca almeno 14 tipi su 18
 * (KO in due colpi senza esserne debole). Gen 9: 98% dei team veri contro 83-87% dei mescolati; National Dex 100%
 * contro 92-94%. La regola di prima (nessuna debolezza in comune + un terzo dei tipi dell'altro) perdeva l'8% dei veri.
 *
 * Core di controllo (Mode core, la "modalità" delle guide del doppio): una coppia che prende in mano la partita.
 *  - un meteo o un campo portato da un membro + un compagno che lo sfrutta;
 *  - Fake Out su un membro + Tailwind o Trick Room su un altro;
 *  - Follow Me o Rage Powder su un membro + Tailwind o Trick Room su un altro.
 * Gen 9: 90% dei veri contro 68-79%; National Dex 93% contro 71-77%.
 *
 * I due core devono avere almeno 3 Pokémon diversi (possono condividere un membro, mai la stessa coppia due volte).
 */
export const SYNERGY_CORE_POINTS = 2;
export const CONTROL_CORE_POINTS = 2;
/** Tipi che la coppia del Core di sinergia attacca insieme, su 18. */
export const SYNERGY_MIN_ATTACKED = 14;
/** Debolezze in comune ammesse nel Core di sinergia. */
export const SYNERGY_MAX_SHARED = 1;
/** Un membro "attacca" un tipo se manda KO in due colpi il bersaglio di quel tipo dell'Offesa e non gli è debole. */
const BREAK = 50;

/** `from` para a `to` questi tipi reggendoli davvero (per il disegno: una freccia per verso). */
export interface SynergyParry { from: string; to: string; types: TypeName[] }

export interface SynergyCore {
  /** Nomi di battaglia, nell'ordine del team. */
  members: [string, string];
  /** Chi para cosa a chi, i due versi. */
  sides: [SynergyParry, SynergyParry];
  /** Debolezze in comune (0 o 1). */
  shared: TypeName[];
  /** Tipi che almeno uno dei due attacca (su 18). */
  attacked: number;
}

export type ControlKind = 'condition' | 'fakeOut' | 'redirect';

export interface ControlCore {
  kind: ControlKind;
  /** Chi apre (porta il meteo/campo, usa Fake Out o Follow Me) e chi ne approfitta. */
  members: [string, string];
  /** Meteo o campo (solo `condition`). */
  condition?: Condition;
  /** La mossa o l'abilità di chi apre (Drought, Fake Out, Follow Me…) e di chi ne approfitta (Tailwind, Swift Swim…). */
  via: string;
  uses: string;
}

const SPEED = new Set(['tailwind', 'trickroom']);
const FAKE_OUT = new Set(['fakeout']);
const moveOf = (set: TeamSet, ids: ReadonlySet<string>) => set.moves.find(m => ids.has(toID(m)));

/** Le coppie del Core di sinergia, migliori prima (più tipi attaccati, meno debolezze in comune, i nomi). */
export function synergyPairs(team: TeamSet[], held: HeldBy, offense: { members: { hits: { label: string; pct: number }[] }[] }): SynergyCore[] {
  const present = team.filter(set => battleSpecies(set) !== null);
  if (offense.members.length !== present.length) return [];
  const names = present.map(battleName);
  const holds = (i: number, type: TypeName) => !!held.get(type)?.has(names[i]);
  const weak = present.map(set => TYPES.filter(t => defensiveMultiplier(t, set) > 1));
  const handles = present.map((set, k) => offense.members[k].hits.map(hit => hit.pct >= BREAK && defensiveMultiplier(hit.label as TypeName, set) <= 1));
  const out: SynergyCore[] = [];
  for (let a = 0; a < present.length; a++) {
    for (let b = a + 1; b < present.length; b++) {
      const ab = parries(present[a], present[b]).filter(t => holds(a, t));
      const ba = parries(present[b], present[a]).filter(t => holds(b, t));
      if (!ab.length || !ba.length) continue;
      const shared = weak[a].filter(t => weak[b].includes(t));
      if (shared.length > SYNERGY_MAX_SHARED) continue;
      const attacked = handles[a].filter((v, i) => v || handles[b][i]).length;
      if (attacked < SYNERGY_MIN_ATTACKED) continue;
      out.push({ members: [names[a], names[b]], sides: [{ from: names[a], to: names[b], types: ab }, { from: names[b], to: names[a], types: ba }], shared, attacked });
    }
  }
  const key = (c: SynergyCore) => [...c.members].sort().join('/');
  return out.sort((x, y) => y.attacked - x.attacked || x.shared.length - y.shared.length || (key(x) < key(y) ? -1 : 1));
}

/** Le coppie del Core di controllo, nell'ordine: meteo/campo, Fake Out, Follow Me (a parità i nomi). */
export function controlPairs(team: TeamSet[]): ControlCore[] {
  const present = team.filter(set => battleSpecies(set) !== null);
  const names = present.map(battleName);
  const out: ControlCore[] = [];
  present.forEach((a, i) => present.forEach((b, k) => {
    if (i === k) return;
    for (const link of enables(a).filter(teamEnabler)) {
      if (usesCondition(b, link.condition)) out.push({ kind: 'condition', members: [names[i], names[k]], condition: link.condition, via: link.via, uses: '' });
    }
    const speed = moveOf(b, SPEED);
    const fake = moveOf(a, FAKE_OUT);
    if (fake && speed) out.push({ kind: 'fakeOut', members: [names[i], names[k]], via: fake, uses: speed });
    const redirect = moveOf(a, REDIRECT_MOVES);
    if (redirect && speed) out.push({ kind: 'redirect', members: [names[i], names[k]], via: redirect, uses: speed });
  }));
  // Una coppia per meteo/campo e per verso: niente doppioni dello stesso legame
  const seen = new Set<string>();
  return out.filter(c => { const k = `${c.kind}|${c.condition ?? ''}|${c.members.join('/')}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * I core del doppio che il voto conta: il miglior Core di sinergia e un Core di controllo, scelti in modo che insieme
 * abbiano almeno 3 Pokémon diversi. Se ogni scelta di controllo usa la stessa coppia della sinergia, conta solo la sinergia.
 */
export function doublesCores(team: TeamSet[], held: HeldBy, offense: { members: { hits: { label: string; pct: number }[] }[] }): { synergy: SynergyCore | null; control: ControlCore | null } {
  const synergies = synergyPairs(team, held, offense);
  const controls = controlPairs(team);
  const apart = (s: SynergyCore, c: ControlCore) => new Set([...s.members, ...c.members]).size >= 3;
  for (const s of synergies) {
    const c = controls.find(x => apart(s, x));
    if (c) return { synergy: s, control: c };
  }
  return { synergy: synergies[0] ?? null, control: synergies.length ? null : controls[0] ?? null };
}
