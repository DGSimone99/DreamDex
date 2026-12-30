import type { CoachProblem } from './coach';
import { battleName, battleSpecies, getSpecies, isMega, isSelectable, withinGen } from './dex';
import type { Format } from './format';
import { bannedParts, formatLabel, illegalReason, isLegalIn, pokedexOf } from './formats';
import { illegalParts } from './learnsets';
import { duplicateSpecies, missingFormeItem } from './legalTeam';
import type { TeamSet } from './sets';
import { EV_TOTAL, evTotal } from './statCalc';
import { t, type Lang } from '../i18n';
import { gameName } from '../i18n/game';

/** Mosse, abilità e strumento del set vietati dal formato, come testi. */
export const bannedTexts = (set: TeamSet, format: Format, lang: Lang = 'it'): string[] => bannedEntries(set, format, lang).map(x => x.text);
function bannedEntries(set: TeamSet, format: Format, lang: Lang): { kind: string; text: string; n?: number }[] {
  const banned = bannedParts(set, format);
  const where = formatLabel(format, lang);
  return [
    banned.moves.length ? { kind: 'bannedMoves', n: banned.moves.length, text: t(lang, 'team.bannedMoves', { list: banned.moves.map(m => gameName('move', m, lang)).join(', '), format: where }) } : null,
    banned.ability ? { kind: 'bannedAbility', text: t(lang, 'team.bannedAbility', { name: gameName('ability', banned.ability, lang), format: where }) } : null,
    banned.item ? { kind: 'bannedItem', text: t(lang, 'team.bannedItem', { name: gameName('item', banned.item, lang), format: where }) } : null,
  ].filter(x => x !== null);
}

const issue = (key: string, text: string, more: Partial<CoachProblem> = {}): CoachProblem => ({ severity: 'serious', category: 'rules', text, fixes: [], key, ...more });

/** I problemi di regole di un team nel formato (specie, mosse, abilità, strumenti, EV, Mega): vuoto = si può giocare. */
export function rulesIssues(team: TeamSet[], format: Format, lang: Lang): CoachProblem[] {
  const found: CoachProblem[] = [];
  const repeated = duplicateSpecies(team, format.formatId);
  for (const [index, set] of team.entries()) {
    const species = getSpecies(set.species);
    if (!species) continue;
    const forme = battleSpecies(set) ?? species;
    // Problema di regole di questo membro
    const rule = (kind: string, text: string, size?: number, moves?: string[]) =>
      found.push(issue(`rules:${kind}:${battleName(set)}`, text, { ...(size === undefined ? {} : { size }), subjects: [battleName(set)], ...(moves ? { moves } : {}) }));
    // Cose che il voto non accetta così: EV oltre il massimo (voto bloccato), forma senza il suo strumento (contata base)
    if (evTotal(set.evs) > EV_TOTAL) rule('ev', t(lang, 'coach.problem.evOver', { name: battleName(set), n: evTotal(set.evs) }));
    if (repeated.includes(index)) rule('duplicate', t(lang, 'coach.problem.duplicateSpecies', { name: battleName(set) }));
    const missing = missingFormeItem(set);
    if (missing) rule('forme', t(lang, 'coach.problem.formeItem', { name: missing.forme.name, item: gameName('item', missing.item, lang), base: missing.base.name }));
    if (!isSelectable(species) || !isLegalIn(forme, format)) {
      // Col motivo, come sulla carta del membro: tier troppo alto, bannato per nome o fuori dal Pokédex del formato
      const reason = isSelectable(species) ? illegalReason(forme, format) : null;
      const key = reason?.kind === 'tier' ? 'coach.problem.illegalTier' : reason?.kind === 'banned' ? 'coach.problem.illegalBanned'
        : reason?.kind === 'notInPokedex' ? 'coach.problem.illegalPokedex' : 'coach.problem.illegal';
      rule('species', t(lang, key, { species: battleName(set), format: formatLabel(format, lang) }));
    }
    else if (!withinGen(species, format)) rule('gen', t(lang, 'coach.problem.gen', { species: battleName(set), gen: format.genLimit }));
    // Mosse e abilità che il Pokémon non può avere (senza Custom Skillset)
    const illegal = illegalParts(set, format.genLimit, pokedexOf(format));
    if (illegal.moves.length) {
      rule('moves', `${battleName(set)}: ${t(lang, 'team.illegalMoves', { list: illegal.moves.map(m => gameName('move', m, lang)).join(', ') })}`, illegal.moves.length, illegal.moves);
    }
    if (illegal.ability) rule('ability', `${battleName(set)}: ${t(lang, 'team.illegalAbility', { name: gameName('ability', illegal.ability, lang) })}`);
    // Mosse, abilità e strumenti vietati dal formato (Shed Tail, Moody, King's Rock…)
    for (const { kind, text, n } of bannedEntries(set, format, lang)) rule(kind, `${battleName(set)}: ${text}`, n, kind === 'bannedMoves' ? bannedParts(set, format).moves : undefined);
  }

  const megas = team.filter(set => !missingFormeItem(set) && isMega(set));
  if (!format.allowMultipleMegas && megas.length > 1) {
    found.push(issue('rules:megas', t(lang, 'coach.problem.megas', { list: megas.map(battleName).join(', '), first: battleName(megas[0]) })));
  }
  return found;
}
