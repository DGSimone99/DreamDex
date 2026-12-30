import type { Species } from '@pkmn/dex';
import { battleSpecies, dex, effectiveStats, isLegal } from './dex';
import { attackStyle } from './roles';
import type { TeamSet } from './sets';

/** Quanto pesa il lato forte (offesa o robustezza) nella forza del membro. */
const STRONG_SIDE = 0.65;

type Stats = Species['baseStats'];

/** Potenza offensiva: soprattutto la statistica d'attacco, con una quota per la velocità. */
const offenseIndex = (bs: Stats, attack = Math.max(bs.atk, bs.spa)) => 0.7 * attack + 0.3 * bs.spe;
/** Robustezza: PS combinati con la media delle due difese. */
const bulkIndex = (bs: Stats) => (bs.hp * (bs.def + bs.spd)) / 2;

interface Reference { offense: number[]; bulk: number[]; attack: number[] }
let reference: Reference | null = null;

/** Riferimento: tutti i Pokémon completamente evoluti legali in National Dex (Mega incluse). */
function referencePool(): Reference {
  if (reference) return reference;
  const pool = dex.species.all().filter(s => s.exists && !s.nfe && isLegal(s));
  const sorted = (f: (s: Species) => number) => pool.map(f).sort((a, b) => a - b);
  return reference = {
    offense: sorted(s => offenseIndex(s.baseStats)),
    bulk: sorted(s => bulkIndex(s.baseStats)),
    attack: sorted(s => Math.max(s.baseStats.atk, s.baseStats.spa)),
  };
}

/** Percentile 0–100: quota del riferimento sotto il valore (i pari contano a metà). */
function percentile(sorted: number[], value: number): number {
  // Il riferimento è ordinato: due ricerche binarie al posto di due passate sull'intera lista
  const firstAtLeast = (strict: boolean) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (strict ? sorted[mid] <= value : sorted[mid] < value) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const below = firstAtLeast(false);
  const equal = firstAtLeast(true) - below;
  return Math.round((100 * (below + equal / 2)) / sorted.length);
}

interface MemberPower {
  offense: number;
  bulk: number;
  power: number;
}

/** Statistica d'attacco che il set sfrutta: Attacco se fisico, Attacco Speciale se speciale, altrimenti la migliore. */
function usedAttack(set: TeamSet, bs: Stats): number {
  const style = attackStyle(set);
  return style === 'physical' ? bs.atk : style === 'special' ? bs.spa : Math.max(bs.atk, bs.spa);
}

/** Sotto questa potenza un attacco non conta accanto al danno fisso (Infestation 20, Rapid Spin 50). */
const WEAK_ATTACK = 60;
/** Il suo attacco è il danno fisso (pari al livello: Night Shade, Seismic Toss): gli altri attacchi, se ci sono, sono deboli. */
function fixedDamageOnly(set: TeamSet): boolean {
  const attacks = set.moves.map(m => dex.moves.get(m)).filter(m => m.exists && m.category !== 'Status');
  return attacks.some(m => !!m.damage) && attacks.every(m => !!m.damage || m.basePower < WEAK_ATTACK);
}

/**
 * Forza di un membro dalle statistiche base della forma in battaglia (la Mega se tiene la pietra) e dal tipo dei suoi attacchi.
 */
export function memberPower(set: TeamSet): MemberPower | null {
  const species = battleSpecies(set);
  if (!species) return null;
  const ref = referencePool();
  // Statistiche effettive: Huge Power raddoppia l'Attacco di Azumarill, Fur Coat la Difesa…
  const stats = effectiveStats(set);
  // Solo danno fisso (Night Shade, Seismic Toss, 2026-12-03): non dipende dalla statistica, conta come un attacco medio
  const attack = fixedDamageOnly(set) ? ref.attack[ref.attack.length >> 1] : usedAttack(set, stats);
  const offense = percentile(ref.offense, offenseIndex(stats, attack));
  const bulk = percentile(ref.bulk, bulkIndex(stats));
  const power = Math.round(STRONG_SIDE * Math.max(offense, bulk) + (1 - STRONG_SIDE) * Math.min(offense, bulk));
  return { offense, bulk, power };
}
