import type { Archetype } from '../../engine/archetype';
import type { FormatRules } from '../../engine/formatRules';
import { ESSENTIAL_POINTS, IMPORTANT_POINTS } from '../../engine/rolesArea';
import { levelFor, levelKeysFor, type Level } from '../../engine/roleLevels';
import { useT } from '../../i18n/react';
import { keyLabel, LevelTag } from './RoleParts';
import { FAMILY_ORDER, familyOf } from './rolesRows';

type Key = Parameters<ReturnType<typeof useT>>[0];

const ARCHETYPES: { key: Archetype; short: string }[] = [
  { key: 'hyperOffense', short: 'HO' }, { key: 'bulkyOffense', short: 'BO' }, { key: 'balance', short: 'Balance' },
  { key: 'semiStall', short: 'Semi-stall' }, { key: 'stall', short: 'Stall' },
];
type Shown = 'essential' | 'important';
const LEVEL_TILES: Shown[] = ['essential', 'important'];
/** Il livello come lo mostra la guida: un minore non dà e non toglie punti, per chi legge non conta (2026-11-22, utente). */
const shownLevel = (level: Level): Shown | 'ignored' => (level === 'minor' ? 'ignored' : level);

/**
 * La guida dei Ruoli (schematica, senza i valori del team), una pagina sola: quanto tolgono un essenziale e un importante
 * che mancano, poi i livelli di ogni voce per tipo di team (la colonna del team in evidenza).
 */
export function RolesGuideSection({ archetype, typeRule }: { archetype: Archetype; typeRule?: FormatRules['typeRule'] }) {
  const t = useT();
  const g = (key: string, params?: Record<string, string | number>) => t(`guide.roles.${key}` as Key, params);
  // Solo i due livelli che tolgono punti (2026-12-03, utente): quanto vale ognuno, sopra la tabella
  const tile: Record<Shown, string> = { essential: `−${ESSENTIAL_POINTS}`, important: `−${IMPORTANT_POINTS}` };

  // Ruoli per tipo di team: le voci che contano almeno in un tipo di team, per famiglia (quelle che non contano mai non si
  // elencano più, 2026-12-03, utente). In doppio c'è un tipo solo: una colonna, con le sole voci del doppio
  const types = typeRule === 'oneType' ? [{ key: 'doubles' as const, short: t('archetype.doubles') }] : ARCHETYPES;
  const counts = levelKeysFor(typeRule).filter(key => types.some(a => shownLevel(levelFor(a.key, key, typeRule)) !== 'ignored'));
  return (
    <>
      <ul className="guide-tiles rl-guide-tiles">
        {LEVEL_TILES.map(level => (
          <li key={level} className={level}>
            <span className="guide-tile-head"><LevelTag level={level} t={t} /><b className="rl-tile-val">{tile[level]}</b></span>
            <small>{g(`${level}.rule`)}</small>
          </li>
        ))}
      </ul>
      <table className="rl-types">
        <thead>
          <tr>
            <th scope="col">{t('rdetail.role')}</th>
            {types.map(a => (
              <th key={a.key} scope="col" title={t(`archetype.${a.key}`)} className={a.key === archetype ? 'now' : undefined}>{a.short}</th>
            ))}
          </tr>
        </thead>
        {FAMILY_ORDER.map(family => {
          const rows = counts.filter(key => familyOf(key) === family);
          if (!rows.length) return null;
          return (
            <tbody key={family}>
              <tr className="rl-fam"><th scope="rowgroup" colSpan={types.length + 1}>{t(`family.${family}`)}</th></tr>
              {rows.map(key => (
                <tr key={key}>
                  <th scope="row">{keyLabel(key, t)}</th>
                  {types.map(a => {
                    const level = shownLevel(levelFor(a.key, key, typeRule));
                    return (
                      <td key={a.key} className={a.key === archetype ? 'now' : undefined}>
                        {level === 'ignored' ? <span className="rl-dash" aria-label={t('rdetail.level.ignored')}>—</span> : <LevelTag level={level} t={t} />}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </>
  );
}
