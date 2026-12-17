import type { MemberRole } from '../../engine/breakthrough';
import { useT } from '../../i18n/react';
import { Rows } from '../guideParts';
import { cap, roleHint, roleName } from './roleText';

/** I ruoli nell'ordine in cui la guida li spiega: prima i verdi (la fermano), poi Revenge, chi aiuta e lo sconsigliato in fondo. */
const ROLES: MemberRole[] = ['counter', 'wall', 'check', 'revenge', 'inPlay', 'chip', 'avoid'];

/** Gli esiti delle carte del doppio (PairBoard), dal migliore: in grassetto come là. */
const RESULTS = [['meta.pairs.two', 'two'], ['meta.pairs.one', 'one'], ['meta.pairs.barely', 'barely'], ['meta.pairs.none', 'none']] as const;

/**
 * La guida della scheda Meta ("Come funziona"), come quelle di Offesa e Difesa: come entra chi la ferma e cosa vuol dire
 * ogni ruolo. Schematica (2026-12-05, utente): ogni ruolo col suo badge delle carte e una regola corta; la Generale non si spiega più. Generica, senza valori del team.
 * Il doppio con lo stesso schema (2026-12-17, utente): una frase sulla prova, poi gli esiti delle carte con la loro regola.
 */
export function MetaGuide({ doubles = false }: { doubles?: boolean }) {
  const t = useT();
  if (doubles) return (
    <>
      <ul className="guide-lines"><li>{t('guide.meta.pairs')}</li></ul>
      <h4>{t('guide.meta.result')}</h4>
      <ul className="guide-lines"><li>{t('guide.meta.result.lead')}</li></ul>
      <Rows compact rows={RESULTS.map(([label, rule]) => [<b>{t(label)}</b>, cap(t(`guide.meta.result.${rule}`))])} />
    </>
  );
  return (
    <>
      {/* Al posto della giocata (2026-12-05, utente): una frase sola su come entra chi la ferma */}
      <ul className="guide-lines"><li>{t('guide.meta.entry')}</li></ul>
      <h4>{t('guide.meta.roles')}</h4>
      <ul className="guide-lines"><li>{t('guide.meta.roles.lead')}</li></ul>
      <Rows compact rows={ROLES.map(role => [
        <span className={`ma-role role-${role}`} {...roleHint(role, t)}>{roleName(role, t)}</span>,
        cap(t(`guide.meta.role.${role}`)),
      ])} />
    </>
  );
}
