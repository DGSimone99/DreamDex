import type { Lang } from '../i18n';
import { LOST_FOR_ZERO, teamBreakthrough } from './breakthrough';
import { rankedReplacements, type CoachFix } from './coachFixes';
import type { Proposal } from './coachProposals';
import type { EngineData } from './data';
import { battleName, battleSpecies } from './dex';
import type { Format } from './format';
import { rulesOf } from './formatRules';
import type { MoveFix } from './moveFixes';
import type { TeamSet } from './sets';
import { isCollectingGains, netGain, swapsPerMember } from './teamGain';

/**
 * Da qui in su una minaccia del Meta è "sistemata": esce dalle Difficili (la fascia Gestibile, BAND_OK della scheda Meta).
 * "Chi la ferma?" (2026-12-04, utente) propone solo i cambi che la portano qui.
 */
export const THREAT_FIXED = 70;

/** Un cambio che porta una minaccia a `score`; `also`: le altre minacce difficili che lo stesso cambio porta sopra la soglia. */
export interface ThreatFix { proposal: Proposal; score: number; also: { species: string; from: number; to: number; none: boolean }[] }

/**
 * I cambi per una minaccia difficile (o senza risposta): `from` il suo punteggio oggi; `fixes` quelli che la portano sopra
 * THREAT_FIXED, una riga per Pokémon (per i cambi di mossa una per membro e mossa) dal voto più alto; `best` il migliore
 * sotto la soglia, per dire quanto si arriva vicino quando nessun cambio basta (null se nessuno la alza).
 */
export interface ThreatAdvice { species: string; from: number; fixes: ThreatFix[]; best: ThreatFix | null }

const isHard = (row: { score: number; lost: number }) => row.score < THREAT_FIXED || row.lost >= LOST_FOR_ZERO;
/** La fascia per confrontare due cambi sotto la soglia: Senza risposta (0) sotto Difficile (1). */
const rank = (x: { lost: number } | number) => ((typeof x === 'number' ? x : x.lost) >= LOST_FOR_ZERO ? 0 : 1);
/** Dal voto in più (senza i ruoli d'aiuto persi), a pari voto da chi regge meglio la minaccia. */
const better = (a: ThreatFix, b: ThreatFix) => netGain(b.proposal.fix) - netGain(a.proposal.fix) || b.score - a.score;
/** Una riga per Pokémon; i cambi di mossa per membro e mossa nuova. */
const rowKey = (p: Proposal) => (p.kind === 'fix' ? `fix|${p.fix.species}` : `move|${p.fix.index}|${p.fix.to}`);

/**
 * "Chi la ferma?": per ogni minaccia difficile o senza risposta del team, i cambi che la sistemano. I candidati sono quelli
 * che il Coaching prova già (i sostituti della classifica di Sostituisci per membro, col voto in memoria, e i cambi di mossa
 * `moves`): il punteggio della minaccia col cambio viene dal voto del cambio (after.threats), già calcolato anche quando
 * i voti si fanno in altri worker: niente prove nuove. Vuoto senza Meta a sé, sotto i due membri e mentre i voti si
 * raccolgono.
 */
export function threatAdvice(team: TeamSet[], format: Format, data: EngineData, lang: Lang, moves: MoveFix[]): Record<string, ThreatAdvice> {
  // Nella prima fase del worker i voti dei cambi non ci sono ancora (si raccolgono): niente da leggere
  if (!data.stats || team.length < 2 || isCollectingGains()) return {};
  const rows = teamBreakthrough(team, data)?.rows;
  const hard = (rows ?? []).filter(isHard);
  if (!hard.length) return {};
  const base = (set: TeamSet) => battleSpecies(set)?.baseSpecies ?? set.species;
  const forme = (set: TeamSet) => battleSpecies(set)?.name ?? set.species;

  // I candidati, come coachFixes: niente preferiti da sostituire, niente doppioni né la stessa forma
  const proposals: Proposal[] = [];
  team.forEach((member, index) => {
    if (member.favorite) return;
    const others = new Set(team.filter((_, i) => i !== index).map(base));
    for (const c of rankedReplacements(team, index, format, data, swapsPerMember(rulesOf(data)), lang)) {
      if (others.has(base(c.set)) || forme(c.set) === forme(member)) continue;
      const fix: CoachFix = { kind: 'swap', species: c.species, set: c.set, index, member: battleName(member), gain: c.teamGain?.gain ?? 0, solves: [], reduces: [],
        ...(c.teamGain?.after && { after: c.teamGain.after }),
        ...(c.teamGain?.lostHelpers && { lostHelpers: c.teamGain.lostHelpers, penalty: c.teamGain.penalty }) };
      proposals.push({ kind: 'fix', fix });
    }
  });
  for (const fix of moves) proposals.push({ kind: 'move', fix });

  // Le minacce col cambio fatto: dal voto del cambio (after.threats), già calcolato; un cambio senza voto non conta
  const after = proposals.map(p => new Map(Object.entries(p.fix.after?.threats ?? {})));
  const out: Record<string, ThreatAdvice> = {};
  for (const row of hard) {
    const fixes = new Map<string, ThreatFix>();
    let best: { item: ThreatFix; lost: number } | null = null as { item: ThreatFix; lost: number } | null;
    proposals.forEach((proposal, i) => {
      const now = after[i].get(row.species);
      if (!now) return;
      const score = now.score;
      // Sistemata: fuori dalle Difficili e dalle Senza risposta (la stessa fascia della scheda, threatBand)
      const fixed = (x: { score: number; lost: number } | undefined) => !!x && !isHard(x);
      const also = hard.filter(o => o.species !== row.species && fixed(after[i].get(o.species)))
        .map(o => ({ species: o.species, from: o.score, to: after[i].get(o.species)!.score, none: o.lost >= LOST_FOR_ZERO }));
      const item: ThreatFix = { proposal, score, also };
      if (fixed(now)) {
        const key = rowKey(proposal);
        const was = fixes.get(key);
        if (!was || better(item, was) < 0) fixes.set(key, item);
        return;
      }
      // Il migliore sotto la soglia: deve alzarla (di fascia, o di punteggio nella stessa fascia); fra questi prima la
      // fascia più alta, poi il punteggio, poi il voto
      if ((rank(now) - rank(row) || score - row.score) <= 0) return;
      if (!best || (rank(now) - rank(best.lost) || score - best.item.score || -better(item, best.item)) > 0) best = { item, lost: now.lost };
    });
    out[row.species] = { species: row.species, from: row.score, fixes: [...fixes.values()].sort(better), best: best?.item ?? null };
  }
  return out;
}
