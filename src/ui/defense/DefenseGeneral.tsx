import { useState } from 'react';
import type { HoldBand, TeamDefense } from '../../engine/defense';
import { defenseShares } from '../../engine/defenseShares';
import { useLang, useT } from '../../i18n/react';
import { signed } from '../../i18n';
import { familyAt, type AreaContext } from '../AreaDetail';
import { MemberMon, setOf } from './MemberMon';
import { TYPES } from '../../engine/types';
import { attackerCols, HOLD_LEGEND, HoldBars, teamHolds, typeHolds, TypeAttackers, WorstHits, worstOf } from './HoldBars';
import { Ask, BarHead, typeStatText } from '../offense/TargetsTip';
import { DEFAULT_FORMAT } from '../../engine/format';
import { battleName, battleSpecies } from '../../engine/dex';
import type { TypeName } from '../../engine/types';
import { Sprite, typeColor } from '../Sprite';
import { DefenseHitTip } from './DefenseTypes';
import { useRoving } from '../useRoving';
import { FLIP_TABLES_QUERY, useMediaQuery } from '../useMediaQuery';
import { gradeFor } from '../../engine/rating';
import { AnalysisSheet } from '../AnalysisSheet';
import { CardsLegend } from '../CardsLegend';
import { AreaHero } from '../AreaHero';
import { MemberShare } from '../MemberShare';
import { PedanaCard } from '../PedanaCard';

/** Il colore di un valore (le barre della Velocità): buono da 80, medio da 50, scarso sotto. */
export const tone = (value: number) => (value >= 80 ? 'good' : value >= 50 ? 'warn' : 'bad');

export function DefenseGeneral({ defense, ctx }: { defense: TeamDefense; ctx: AreaContext }) {
  const t = useT();
  const lang = useLang();
  const { members } = defense;
  const roomy = !!ctx.roomy;
  // Il "?" delle testate apre la guida della Difesa (la pagina "Come funziona" di Generale e Coverage)
  const openGuide = ctx.guide && (() => ctx.guide!('general'));
  // Quanto porta ogni membro alla Difesa del team (sommati fanno la Difesa del team)
  const shares = defenseShares(defense);
  // Le fasce di ogni membro, e del team (chi regge meglio ogni lato del tipo)
  const typeBars = members.map((_, i) => typeHolds(defense.typed[i]?.cells ?? []));
  const teamBar = teamHolds(defense.typed.map(m => m.cells));
  const ofTypes = t('kob.ofTypes');
  const teamName = t('odetail.gen.total');
  // Tutti i pezzi della tabella (barre, colpi peggiori, quanto porta) sono un posto solo nel giro del Tab, poi le frecce
  const nav = useRoving<HTMLTableElement>();
  // Telefono e tablet: i membri come carte Pedana, come nell'Offesa (OffenseGeneral)
  const cards = useMediaQuery(FLIP_TABLES_QUERY);
  const [sheet, setSheet] = useState<number | null>(null);

  // Squadra chiusa: sotto le barre i tre colpi che fanno più male (il lato peggiore), col tooltip delle caselle di Coverage tipi
  const slotOf = (i: number) => ctx.team.findIndex(set => battleName(set) === members[i].species);
  // Un attaccante: "· attacca" accanto al membro (reggere poco non è il suo lavoro)
  const quiet = (i: number) => familyAt(ctx, slotOf(i)) === 'attack';
  // Clic su un pezzo: apre Coverage tipi con la riga del membro e quei tipi accesi, come nell'Offesa
  const pick = (i: number) => (ctx.openFocus ? (band: HoldBand) => ctx.openFocus!('coverageTypes', { kind: 'dtypes', slot: slotOf(i), band }) : undefined);
  const multipliers = new Map(ctx.analysis.weakness.map(row => [row.type, row.multipliers]));
  const worstTypes = (i: number) => worstOf((defense.typed[i]?.cells ?? []).map((c, k) => ({ label: TYPES[k], pct: c.pct, band: c.band, cell: { ...c, ...defense.typed[i]?.ranges?.[k] } })))
    .map(h => ({ ...h, color: typeColor(h.label),
      tip: <DefenseHitTip type={h.label} species={members[i].species} cell={h.cell} mult={multipliers.get(h.label as TypeName)?.[slotOf(i)] ?? 1} /> }));
  const share = (i: number) => (
    <MemberShare who={members[i].species} points={shares[i]} text={signed(shares[i])} label={t('ddetail.shareTitle', { n: signed(shares[i]) })} sub={t('ddetail.shareSub')} />
  );

  if (cards) {
    const grade = gradeFor(defense.value, lang);
    // Come nell'Offesa: nelle carte le barre si guardano soltanto, nel foglio portano alla sottoscheda
    const typesBar = (i: number, tap = false) => <HoldBars targets={typeBars[i]} who={members[i].species} mon={members[i].species} of={ofTypes}
      onPick={tap && ctx.openFocus ? ((band: HoldBand) => { setSheet(null); pick(i)!(band); }) : undefined} pickPlace={t('detail.coverageTypes')} />;
    const open = sheet === null ? null : members[sheet] ?? null;
    return (
      <div className="def-general og-cards-frame">
        <AreaHero label={teamName} grade={grade}>
          <div className="og-card-row"><span className="og-card-label">{t('kob.headTypes')}</span><HoldBars targets={teamBar} who={teamName} of={ofTypes} alarm /></div>
        </AreaHero>
        <CardsLegend side="def" pieces={HOLD_LEGEND} />
        <ul className="og-cards" aria-label={t('detail.member')}>
          {members.map((m, i) => {
            const set = setOf(ctx.team, m.species);
            const types = (set && battleSpecies(set)?.types) || [];
            const calm = quiet(i);
            return (
              <PedanaCard key={`${m.species}-${i}`} className={calm ? 'wall' : undefined} types={types} name={m.species} species={set?.species ?? m.species} item={set?.item}
                openLabel={t('odetail.cards.open', { name: m.species })} onOpen={() => setSheet(i)}
                tag={(
                  <span className={`og-card-tag${shares[i] === 0 ? ' zero' : ''}`}>
                    {share(i)}
                    {calm && <small>· {t('ddetail.cards.attacker')}</small>}
                  </span>
                )}>
                <div className="og-card-row"><span className="og-card-label">{t('kob.headTypes')}</span>{typesBar(i)}</div>
              </PedanaCard>
            );
          })}
        </ul>
        {open && sheet !== null && (() => {
          const set = setOf(ctx.team, open.species);
          return (
            <AnalysisSheet title={open.species} lead={<Sprite species={set?.species ?? open.species} item={set?.item} size={56} />} onClose={() => setSheet(null)}
              sub={t('ddetail.shareTitle', { n: signed(shares[sheet]) })} className="og-sheet">
              <section className="og-sheet-sec">
                <h4>{t('detail.coverageTypes')}</h4>
                {typesBar(sheet, true)}
                <WorstHits hits={worstTypes(sheet)} />
              </section>
            </AnalysisSheet>
          );
        })()}
      </div>
    );
  }

  return (
    <div className={`def-frame def-general${roomy ? ' roomy' : ''}`}>
      <div className="ad-scroll">
        <table ref={nav.ref} className="def-grid def-members" aria-label={`${t('area.defense')}: ${t('detail.tab.general')}`} onKeyDown={nav.onKeyDown} onFocus={nav.onFocus}>
          {/* Come l'Offesa: i nomi in una colonna, poi Tipi e l'ultima stretta col solo "+N" (quanto porta), così
              Tipi sta nello stesso posto nelle due Generali */}
          <colgroup><col className="def-col-mon" /><col /><col /></colgroup>
          <thead>
            <tr>
              <th scope="col" className="def-mon-h">{t('detail.member')}</th>
              <th scope="col"><BarHead icon="shield" word={t('kob.headTypes')} /><Ask label={t('hold.attackersTitle')} guide={openGuide} describe={typeStatText(attackerCols(ctx.formatId ?? DEFAULT_FORMAT.formatId, t), lang)}><TypeAttackers formatId={ctx.formatId ?? DEFAULT_FORMAT.formatId} /></Ask></th>
              <th scope="col" className="og-share-col">{t('area.defense')} <small className="og-share-unit">{t('odetail.gen.shareUnit')}</small></th>
            </tr>
          </thead>
          <tbody>
            {members.map((m, i) => (
              <tr key={`${m.species}-${i}`}>
                <th scope="row">
                  <MemberMon name={m.species} set={setOf(ctx.team, m.species)} stats>{quiet(i) ? <span className="role-note">· {t('ddetail.cards.attacker')}</span> : undefined}</MemberMon>
                </th>
                {/* Quanti colpi di tipo regge (i due lati nel suggerimento) */}
                <td><HoldBars targets={typeBars[i]} who={m.species} mon={m.species} of={ofTypes} onPick={pick(i)} pickPlace={t('detail.coverageTypes')} />{roomy && <WorstHits hits={worstTypes(i)} />}</td>
                <td>
                  {/* Quanto porta alla Difesa del team, solo il numero: i pezzi nel tooltip */}
                  {share(i)}
                </td>
              </tr>
            ))}
            {/* Riempie lo spazio che resta: la riga Team Coverage sta sempre in fondo, con 1 o con 6 membri */}
            <tr className="og-fill" aria-hidden="true"><td colSpan={3} /></tr>
          </tbody>
          {/* In fondo la squadra intera, come la riga Team Coverage dell'Offesa: per ogni tipo chi regge meglio ogni lato; nella colonna Difesa niente */}
          <tfoot>
            <tr className="og-total">
              <th scope="row"><span className="og-plate">{t('odetail.gen.total')}</span></th>
              <td><HoldBars targets={teamBar} who={teamName} of={ofTypes} alarm /></td>
              {/* Nella colonna Difesa niente: il voto della Difesa sta nella testata dell'area */}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {/* In alto a destra la chiave dei quattro pezzi (4HKO+, 3HKO, 2HKO, OHKO): quando la
          riga è stretta i pezzi perdono l'etichetta e restano numero e colore */}
      <div className="rob-legend og-legend" aria-hidden="true"><CardsLegend side="def" pieces={HOLD_LEGEND} /></div>
    </div>
  );
}
