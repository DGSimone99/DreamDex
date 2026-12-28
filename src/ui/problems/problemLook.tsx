import type { ReactNode } from 'react';
import { needBrief, needLabel, type Need } from '../../engine/needs';
import type { TeamProblem } from '../../engine/problems';
import { battleName } from '../../engine/dex';
import type { TeamSet } from '../../engine/sets';
import { defensiveMultiplier, effectiveness, TYPES, type TypeName } from '../../engine/types';
import type { Lang } from '../../i18n';
import { typeName } from '../../i18n/game';
import { useLang, useT } from '../../i18n/react';
import type { T } from '../AreaDetail';
import { Icon } from '../icons';
import { PokemonIcon } from '../PokemonName';
import { Sprite } from '../Sprite';
import { TypeIcons, TypeTile } from '../typeIcons';

/** Come si presenta un problema nella barra della lista e nei Consigli. */
export interface ProblemLook {
  /** Il nome da solo ("Ghiaccio", "Kingambit", "Controllo Hazard"). */
  name: string;
  /** Il nome dove i problemi stanno insieme: di un tipo dice anche il lato ("Ghiaccio in difesa"). */
  title: string;
  /** In poche parole cosa non va ("Nessuno lo regge"). */
  note: string;
  /** La spiegazione in una frase o due. */
  why: string;
  type?: TypeName;
  species?: string;
  /** Doppio: chi gioca in coppia con la minaccia. */
  partner?: string;
  /** I tipi che lo reggono (difesa) o che lo battono (attacco). */
  help: TypeName[];
  side?: 'defense' | 'offense';
}

const listOf = (names: string[], t: T) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${t('suggest.and')} ${names[names.length - 1]}`);

/** Chi è debole a un tipo e chi prende danni quadrupli. */
function weakText(type: TypeName, team: TeamSet[], t: T): string {
  const weak = team.filter(set => defensiveMultiplier(type, set) > 1);
  const quad = team.filter(set => defensiveMultiplier(type, set) >= 4).map(battleName);
  return [
    !weak.length ? t('prob.why.noWeak') : weak.length === team.length ? t('prob.why.weakAll', { n: weak.length })
      : weak.length === 1 ? t('prob.why.weakOne', { name: battleName(weak[0]) }) : t('prob.why.weakMany', { n: weak.length, total: team.length }),
    quad.length ? t(quad.length === 1 ? 'prob.why.quadOne' : 'prob.why.quadMany', { list: listOf(quad, t) }) : '',
  ].filter(Boolean).join(' ');
}

export function problemLook({ id, problem, subject }: TeamProblem, team: TeamSet[], t: T, lang: Lang): ProblemLook {
  const kind = id.slice(0, id.indexOf(':'));
  if (kind === 'defense' && subject) {
    const type = subject as TypeName, name = typeName(type, lang);
    return { name, title: t('prob.inDefense', { type: name }), note: t('prob.note.defense'), why: weakText(type, team, t), type, side: 'defense', help: TYPES.filter(x => effectiveness(type, [x]) < 1) };
  }
  if (kind === 'coverage' && subject) {
    const type = subject as TypeName, name = typeName(type, lang);
    return { name, title: t('prob.inOffense', { type: name }), note: t('prob.note.coverage'), why: t('prob.why.coverage'), type, side: 'offense', help: TYPES.filter(x => effectiveness(x, [type]) > 1) };
  }
  if ((kind === 'meta' || kind === 'threat') && subject) {
    return { name: subject, title: subject, note: t(kind === 'meta' ? 'prob.note.meta' : 'prob.note.threat'), why: t(kind === 'meta' ? 'prob.why.meta' : 'prob.why.threat'), species: subject, help: [] };
  }
  if (kind === 'role' && subject) {
    const name = needLabel(subject as Need, lang);
    return { name, title: name, note: t('prob.note.role'), why: `${needBrief(subject as Need, lang)}.`.replace(/([.!?])\.$/, '$1'), help: [] };
  }
  // Il resto (regole, mosse inutili, doppioni): il membro di cui parla, col testo del problema
  const text = problem?.text ?? id;
  const member = problem?.members?.[0] ?? (problem?.category === 'rules' ? subject : undefined);
  const name = member ?? t(`prob.kind.${problem?.category ?? 'conditions'}`);
  return { name, title: name, note: text, why: text, species: member, help: [] };
}

/** Il disegno di un problema: la tessera del tipo, lo sprite del Pokémon o il segno d'avviso. */
export function ProblemIcon({ look, size = 40 }: { look: ProblemLook; size?: number }): ReactNode {
  if (look.type) return <TypeTile type={look.type} />;
  if (look.species) return <Sprite species={look.species} size={size} />;
  return <span className="prob-sign" aria-hidden="true"><Icon name="warning" /></span>;
}

/** I tipi che aiutano: "Lo reggono" (difesa) o "Servono colpi" (attacco) con le icone, il nome nel fumetto. */
export function HelpTypes({ look }: { look: ProblemLook }) {
  const t = useT();
  const lang = useLang();
  if (!look.help.length) return null;
  return (
    <span className="prob-help">
      <span>{t(look.side === 'defense' ? 'prob.help.defense' : 'prob.help.offense')}</span>
      <TypeIcons types={look.help} hints />
      <span className="visually-hidden">{look.help.map(type => typeName(type, lang)).join(', ')}</span>
    </span>
  );
}

/**
 * Quali altri problemi risolve un cambio: i tipi con le loro icone (scudo davanti a quelli in difesa, spada a quelli in
 * attacco), poi i nomi; quelli che non stanno in `max` diventano "+N". Il testo intero agli screen reader e nel fumetto.
 */
export function AlsoSolves({ ids, looks, max, names: byName = false, tiny = false }: { ids: string[]; looks: Map<string, ProblemLook>; max: number;
  /** Prima i nomi (nel Meta contano gli altri Pokémon che ferma), i tipi nel "+N". */
  names?: boolean;
  /** Non c'è posto nemmeno per un nome: la prima cosa col suo disegno, poi "+N". */
  tiny?: boolean }) {
  const known = ids.map(id => ({ id, look: looks.get(id) })).filter((x): x is { id: string; look: ProblemLook } => !!x.look);
  const typed = (side: ProblemLook['side']) => known.filter(x => x.look.side === side);
  const groups = [typed('defense'), typed('offense')].filter(g => g.length);
  const words = known.filter(x => !x.look.side);
  const first = known[0];
  if (tiny && first && (first.look.type || first.look.species)) {
    return (
      <span className="also-solves" aria-hidden="true">
        {first.look.type ? <span className="also-group"><Icon name={first.look.side === 'defense' ? 'shield' : 'sword'} /><TypeTile type={first.look.type} /></span> : <AlsoMons look={first.look} />}
        {known.length > 1 && <span className="more-n">+{known.length - 1}</span>}
      </span>
    );
  }
  let room = max;
  const take = <X,>(list: X[]) => { const own = list.slice(0, Math.max(0, room)); room -= own.length; return own; };
  const icons = byName && words.length ? [] : groups.map(take).filter(g => g.length);
  // Un nome vale come due icone; il primo c'è sempre se non ci sono tipi
  const names = words.slice(0, max <= 0 ? 0 : icons.length ? Math.floor(room / 2) : 1);
  const rest = known.length - icons.reduce((n, g) => n + g.length, 0) - names.length;
  return (
    <span className="also-solves" aria-hidden="true">
      {icons.map(group => (
        <span key={group[0].look.side} className="also-group">
          <Icon name={group[0].look.side === 'defense' ? 'shield' : 'sword'} />
          {group.map(({ id, look }) => <TypeTile key={id} type={look.type!} />)}
        </span>
      ))}
      {names.length > 0 && <span className="also-names">{names.map((x, i) => <span key={x.id}>{i > 0 && ', '}{x.look.partner ? <AlsoMons look={x.look} /> : x.look.name}</span>)}</span>}
      {rest > 0 && <span className="more-n">+{rest}</span>}
    </span>
  );
}

/** Una minaccia con le sue icone (del doppio anche il compagno): dice quale coppia in poco spazio. */
const AlsoMons = ({ look }: { look: ProblemLook }) => <span className="also-mons"><PokemonIcon name={look.species!} />{look.partner && <PokemonIcon name={look.partner} />}</span>;

/** "Risolve anche: Drago in difesa, Kingambit". */
export const alsoText = (ids: string[], looks: Map<string, ProblemLook>, t: T): string => {
  const names = ids.flatMap(id => looks.get(id)?.title ?? []);
  return names.length ? t('prob.alsoAria', { list: names.join(', ') }) : t('prob.onlyThis');
};
