import { battleName, battleSpecies, toID } from './dex';
import { handledTypes } from './cores';
import { enables, teamEnabler, needsCondition, type Condition } from './synergy';
import type { TeamSet } from './sets';
import type { TypeKos } from './offense';
import { PIVOT_SLOW_BELOW } from './pivotBonus';
import { REDIRECT_MOVES } from './clashRules';
import { defensiveMultiplier, TYPES, type TypeName } from './types';

/**
 * I due core del doppio (2026-12-08, utente), al posto del core difensivo e di quello offensivo del singolo.
 * Misurati sui banchi da torneo (Gen 9 Doubles OU 126 team, National Dex Doubles 106) contro team mescolati coi loro set.
 *
 * Core di sinergia (Synergy core), la base che un team da torneo deve avere. Regola del 2026-12-24 (utente), tutta sulla
 * stessa coppia: ognuno batte (KO in due colpi senza esserne debole) almeno un terzo dei tipi che minacciano l'altro;
 * contro ogni tipo almeno uno dei due ha un credito d'Attacco di 0,33; per ogni tipo, fisico e speciale, almeno uno dei
 * due ha un credito di Difesa di 0,05. Gen 9: 98% dei team veri contro 88% dei mescolati; National Dex 98% contro 90%.
 * La regola di prima (si parano a vicenda, 14 tipi attaccati insieme) perdeva il 12 e il 6% dei veri.
 *
 * Core di controllo (Mode core, la "modalità" delle guide del doppio): uno prepara e un altro ne approfitta. Regola del
 * 2026-12-24 (utente):
 *  - un meteo o un campo portato da un membro + un compagno che ne ha bisogno (needsCondition: abilità, mossa o Seme;
 *    prima nei campi bastava un attacco del tipo potenziato, che lo dava a molti mescolati e a nessun vero in più);
 *  - Trick Room + un attaccante lento, che supera meno di metà dei rivali (la soglia dei pivot lenti);
 *  - Fake Out, Follow Me o Rage Powder su un membro + Tailwind o Trick Room su un altro;
 *  - Follow Me o Rage Powder + un attaccante con una mossa di potenziamento.
 * Gen 9: 93% dei veri contro 81%; National Dex 98% contro 77%. Fake Out + potenziamento provato e scartato: in Gen 9
 * aggiungeva solo mescolati.
 *
 * I due core devono avere almeno 3 Pokémon diversi (possono condividere un membro, mai la stessa coppia due volte).
 */
export const SYNERGY_CORE_POINTS = 2;
export const CONTROL_CORE_POINTS = 2;
/** Quota dei tipi che minacciano un membro che il compagno deve battere, nei due versi. */
const SYNERGY_THREATS = 1 / 3;
/** Credito minimo d'Attacco (0–1) contro ogni tipo, e di Difesa per ogni tipo e lato, del migliore dei due. */
export const SYNERGY_MIN_ATTACK = 0.33;
export const SYNERGY_MIN_DEFENSE = 0.05;
const EPS = 1e-9;

/** I tipi che minacciano `to` e che `from` batte (per il disegno: una freccia per verso). */
interface SynergyWay { from: string; to: string; types: TypeName[] }

export interface SynergyCore {
  /** Nomi di battaglia, nell'ordine del team. */
  members: [string, string];
  /** Chi batte cosa per chi, i due versi. */
  sides: [SynergyWay, SynergyWay];
  /** Tipi che almeno uno dei due attacca (su 18). */
  attacked: number;
}

type ControlKind = 'condition' | 'fakeOut' | 'redirect';

export interface ControlCore {
  kind: ControlKind;
  /** Chi apre (porta il meteo/campo, usa Fake Out o Follow Me) e chi ne approfitta. */
  members: [string, string];
  /** Meteo, campo o Trick Room (solo `condition`). */
  condition?: Condition;
  /** La mossa o l'abilità di chi apre (Drought, Fake Out, Follow Me…) e di chi ne approfitta (Tailwind, Swords Dance…). */
  via: string;
  uses: string;
}

const SPEED = new Set(['tailwind', 'trickroom']);
const FAKE_OUT = new Set(['fakeout']);
const moveOf = (set: TeamSet, ids: ReadonlySet<string>) => set.moves.find(m => ids.has(toID(m)));

/** Quello che serve dell'Attacco: la mossa di potenziamento, i KO in due colpi e il credito, tipo per tipo. */
type SynergyOffense = { members: { setupMove: string | null; hits: (TypeKos['members'][number]['hits'][number] & { credit: number })[] }[] };
/** Quello che serve della Difesa: i 36 crediti di ogni membro. */
type SynergyDefense = { typed: { credits: number[] }[] };

/** Le coppie del Core di sinergia, migliori prima (la quota di minacce battute nel verso più debole, più tipi attaccati, i nomi). */
function synergyPairs(team: TeamSet[], offense: SynergyOffense, defense: SynergyDefense): SynergyCore[] {
  const present = team.filter(set => battleSpecies(set) !== null);
  if (offense.members.length !== present.length || defense.typed.length !== present.length) return [];
  const names = present.map(battleName);
  const weak = present.map(set => TYPES.filter(t => defensiveMultiplier(t, set) > 1));
  const handles = handledTypes(present, offense);
  const beats = present.map((_, i) => new Set(offense.members[i].hits.filter((_, t) => handles[i][t]).map(hit => hit.label)));
  const attack = offense.members.map(m => m.hits.map(hit => hit.credit));
  const hold = defense.typed.map(m => m.credits);
  const covered = (credits: number[][], a: number, b: number, min: number) => credits[a].every((v, i) => Math.max(v, credits[b][i]) >= min - EPS);
  const share = (types: TypeName[], to: number) => (weak[to].length ? types.length / weak[to].length : 1);
  const out: { core: SynergyCore; share: number }[] = [];
  for (let a = 0; a < present.length; a++) {
    for (let b = a + 1; b < present.length; b++) {
      const ab = weak[b].filter(t => beats[a].has(t));
      const ba = weak[a].filter(t => beats[b].has(t));
      const least = Math.min(share(ab, b), share(ba, a));
      if (least < SYNERGY_THREATS - EPS) continue;
      if (!covered(attack, a, b, SYNERGY_MIN_ATTACK) || !covered(hold, a, b, SYNERGY_MIN_DEFENSE)) continue;
      out.push({ share: least, core: {
        members: [names[a], names[b]], sides: [{ from: names[a], to: names[b], types: ab }, { from: names[b], to: names[a], types: ba }],
        attacked: new Set([...beats[a], ...beats[b]]).size,
      } });
    }
  }
  const key = (c: SynergyCore) => [...c.members].sort().join('/');
  return out.sort((x, y) => (Math.abs(x.share - y.share) > EPS ? y.share - x.share : y.core.attacked - x.core.attacked || (key(x.core) < key(y.core) ? -1 : 1))).map(x => x.core);
}

/** Un membro per il Core di controllo: se il suo ruolo principale è l'attacco, quanti rivali supera (0–1), la mossa di potenziamento. */
interface ControlMember { attacker: boolean; speed: number; setup: string | null }

/** Le coppie del Core di controllo, nell'ordine del team. `members`: uno per ogni specie riconosciuta. */
export function controlPairs(team: TeamSet[], members: ControlMember[]): ControlCore[] {
  const present = team.filter(set => battleSpecies(set) !== null);
  if (members.length !== present.length) return [];
  const names = present.map(battleName);
  const out: ControlCore[] = [];
  present.forEach((a, i) => present.forEach((b, k) => {
    if (i === k) return;
    for (const link of enables(a).filter(teamEnabler)) {
      const uses = link.condition === 'trickroom' ? members[k].attacker && members[k].speed < PIVOT_SLOW_BELOW : needsCondition(b, link.condition);
      if (uses) out.push({ kind: 'condition', members: [names[i], names[k]], condition: link.condition, via: link.via, uses: '' });
    }
    const speed = moveOf(b, SPEED);
    const fake = moveOf(a, FAKE_OUT);
    if (fake && speed) out.push({ kind: 'fakeOut', members: [names[i], names[k]], via: fake, uses: speed });
    const redirect = moveOf(a, REDIRECT_MOVES);
    if (redirect && speed) out.push({ kind: 'redirect', members: [names[i], names[k]], via: redirect, uses: speed });
    else if (redirect && members[k].attacker && members[k].setup) out.push({ kind: 'redirect', members: [names[i], names[k]], via: redirect, uses: members[k].setup });
  }));
  // Una coppia per meteo/campo e per verso: niente doppioni dello stesso legame
  const seen = new Set<string>();
  return out.filter(c => { const k = `${c.kind}|${c.condition ?? ''}|${c.members.join('/')}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * I core del doppio che il voto conta: il miglior Core di sinergia e un Core di controllo, scelti in modo che insieme
 * abbiano almeno 3 Pokémon diversi. Se ogni scelta di controllo usa la stessa coppia della sinergia, conta solo la sinergia.
 * `attackers`: per ogni set del team, se il suo ruolo principale è l'attacco.
 */
export function doublesCores(
  team: TeamSet[], offense: SynergyOffense, defense: SynergyDefense, speed: { members: { raw: number }[] }, attackers: boolean[],
): { synergy: SynergyCore | null; control: ControlCore | null } {
  const synergies = synergyPairs(team, offense, defense);
  const attacks = attackers.filter((_, i) => battleSpecies(team[i]) !== null);
  const controls = offense.members.length === speed.members.length
    ? controlPairs(team, speed.members.map((m, i) => ({ attacker: attacks[i], speed: m.raw, setup: offense.members[i].setupMove }))) : [];
  const apart = (s: SynergyCore, c: ControlCore) => new Set([...s.members, ...c.members]).size >= 3;
  for (const s of synergies) {
    const c = controls.find(x => apart(s, x));
    if (c) return { synergy: s, control: c };
  }
  return { synergy: synergies[0] ?? null, control: synergies.length ? null : controls[0] ?? null };
}
