import type { MemberRole } from '../../engine/breakthrough';
import { useT } from '../../i18n/react';
import { Rows } from '../guideParts';
import { cap, roleHint, roleName } from './roleText';

/** I ruoli nell'ordine in cui la guida li spiega: prima i verdi (la fermano), poi Revenge, chi aiuta e lo sconsigliato in fondo. */
const ROLES: MemberRole[] = ['counter', 'wall', 'check', 'revenge', 'inPlay', 'chip', 'avoid'];

/**
 * La guida della scheda Meta ("Come funziona"), come quelle di Offesa e Difesa: come entra chi la ferma e cosa vuol dire
 * ogni ruolo. Schematica (2026-12-05, utente): ogni ruolo col suo badge delle carte e una regola corta; la Generale non si spiega più. Generica, senza valori del team.
 */
export function MetaGuide({ doubles = false }: { doubles?: boolean }) {
  const t = useT();
  return (
    <>
      {/* Al posto della giocata (2026-12-05, utente): una frase sola su come entra chi la ferma */}
      {/* In doppio (2026-12-05) la prova è la stessa del singolo; cambia solo il danno delle mosse a più bersagli */}
      {/* Doppio (2026-12-06): due contro due, tutti già in campo; niente ingressi e niente ruoli */}
      <ul className="guide-lines">
        {doubles ? <><li>{t('guide.meta.pairs')}</li><li>{t('guide.meta.pairs.helps')}</li><li>{t('guide.meta.pairs.score')}</li></> : <li>{t('guide.meta.entry')}</li>}
        {doubles && <li>{t('guide.off.doubles.spread')}</li>}
      </ul>
      {doubles ? null : <>
      <h4>{t('guide.meta.roles')}</h4>
      <ul className="guide-lines"><li>{t('guide.meta.roles.lead')}</li></ul>
      <Rows compact rows={ROLES.map(role => [
        <span className={`ma-role role-${role}`} {...roleHint(role, t)}>{roleName(role, t)}</span>,
        cap(t(`guide.meta.role.${role}`)),
      ])} />
      </>}
    </>
  );
}
