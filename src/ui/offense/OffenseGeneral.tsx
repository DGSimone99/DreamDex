import { battleSpecies } from '../../engine/dex';
import { signed } from '../../i18n';
import { DEFAULT_FORMAT } from '../../engine/format';
import type { KoBand, MemberOffense, MemberShare, TeamOffense } from '../../engine/offense';
import { useLang, useT } from '../../i18n/react';
import { familyAt, type AreaContext } from '../AreaDetail';
import { MemberMon } from '../defense/MemberMon';
import { KoBadges, koBands, koRank, type KoTarget } from './KoBadges';
import { onceName } from './onceName';
import { offenseSlots } from './slots';
import { Ask, averageCols, BarHead, TypeAverages, typeStatText } from './TargetsTip';
import { MoveChips, moveShares } from './MoveChips';
import { linkTeamCard } from '../teamLink';
import { useEffect, useId, useState } from 'react';
import { FLIP_TABLES_QUERY, useMediaQuery } from '../useMediaQuery';
import { gradeFor } from '../../engine/rating';
import { AnalysisSheet } from '../AnalysisSheet';
import { Sprite } from '../Sprite';
import { CardsLegend } from '../CardsLegend';
import { FloatTip, HiddenText, useFloatAnchor } from '../FloatTip';
import { signTone, TIP_NEUTRAL, TipHead, TipRow, TipRows, TipSec } from '../TipHead';
import { useRoving } from '../useRoving';
import { AreaHero } from '../AreaHero';
import { PedanaCard } from '../PedanaCard';

/** I 18 tipi di un membro come bersagli: la giocata base del voto, dopo una danza, con Tera/Z. */
const typeTargets = (m: MemberOffense): KoTarget[] =>
  m.hits.map(h => ({ label: h.label, kind: 'type', plain: h.ko.base, setup: h.ko.setup, once: h.ko.once }));

/** Il team su ogni tipo: il membro migliore, con tutta la giocata del voto (gli scoperti sono quelli del voto), e dopo una danza. */
const teamTargets = (members: MemberOffense[]): KoTarget[] => {
  const top = (bands: (KoBand | null)[]) => bands.reduce((a, b) => (koRank(b) > koRank(a) ? b : a), null);
  return (members[0]?.hits ?? []).map((first, i) => ({
    label: first.label, kind: 'type', plain: top(members.map(m => m.hits[i].ko.vote)), setup: top(members.map(m => m.hits[i].ko.setup)), once: null,
  }));
};

/**
 * Quanto porta un membro all'Offesa del team: solo il numero ("+29", i punti dei membri sommati fanno l'Offesa del team),
 * col suo tooltip DreamDex col mouse e col fuoco: raggiungibile con le frecce (data-nav, nel gruppo della tabella), il
 * testo è anche il nome per lo screen reader. Il tooltip ha la forma di quello della Difesa: la sprite del membro, il
 * totale, sotto il pezzo (Coverage tipi).
 */
function ShareTip({ who, share }: { who: string; share: MemberShare }) {
  const t = useT();
  const tip = useFloatAnchor<true>();
  const text = t('odetail.gen.shareTitle', { n: share.points });
  const id = useId();
  const parts = `${t('detail.coverageTypes')} ${signed(share.points)}`;
  return (
    <span className="og-share" data-nav="" role="img" aria-label={text} aria-describedby={id} {...tip.bind(true)}>
      <span className="def-num total og-share-num">+{share.points}</span>
      <HiddenText id={id}>{`${t('odetail.gen.shareNote')}. ${parts}`}</HiddenText>
      {tip.anchor && (
        <FloatTip rect={tip.anchor.rect} tone={TIP_NEUTRAL} className="tip-w-s dsh-tip">
          <TipHead sprite={who} title={who} sub={t('odetail.gen.shareSub')} num={<span className={signTone(share.points)}>{signed(share.points)}</span>} />
          <TipSec>
            <TipRows className="dsh-rows">
              <TipRow className="dsh-row" lead={<i className="dsh-sw cover" />} title={t('detail.coverageTypes')} value={signed(share.points)} tone={signTone(share.points)} />
            </TipRows>
          </TipSec>
        </FloatTip>
      )}
    </span>
  );
}

/**
 * La scheda Generale dell'Offesa, nella stessa cornice della Difesa (`def-frame`). Per ogni membro: quanti dei 18 tipi manda KO in un colpo e in due (badge OHKO e 2HKO, con la giocata base; il setup come "▴+N" a
 * parte; il 3HKO non si vede), passando su un badge i bersagli nel tooltip; poi quanto porta all'Offesa del team, solo il
 * numero ("+18"). In fondo, sempre allo stesso posto, la riga Team Coverage: per ogni bersaglio il membro migliore, gli
 * scoperti in rosso; nell'ultima colonna niente (il voto sta nella testata dell'area).
 */
export function OffenseGeneral({ offense, ctx, value = null }: { offense: TeamOffense; ctx: AreaContext; /** Il voto dell'Offesa (la lettera nella riga del team delle carte). */ value?: number | null }) {
  const t = useT();
  const lang = useLang();
  const roomy = !!ctx.roomy;
  // Telefono e tablet (sotto i 1100 px): i membri come carte Pedana (due per riga sul telefono, tre sul tablet), con la riga del team in cima (OffenseCards)
  const cards = useMediaQuery(FLIP_TABLES_QUERY);
  const [sheet, setSheet] = useState<number | null>(null);
  // Il "?" delle testate apre la guida dell'Offesa (una pagina sola per le schede, la sezione "types")
  const openGuide = ctx.guide && (() => ctx.guide!('types'));
  const { members, shares } = offense;
  const slots = offenseSlots(ctx.team, members);
  const ofTypes = t('kob.ofTypes');
  const known = ctx.team.map((_, slot) => slots[slot]).filter((i): i is number => i !== null);
  const teamTypes = teamTargets(known.map(i => members[i]));
  const teamName = t('odetail.gen.total');
  // Tutti i pezzi della tabella (barre dei colpi, mosse, il numero di quanto porta) sono un posto solo nel giro del Tab, poi le frecce
  const nav = useRoving<HTMLTableElement>();
  // Uscendo dalla scheda nessuna carta resta accesa
  useEffect(() => () => linkTeamCard(null), []);
  // A squadra chiusa, sotto le barre: quanto lavora ogni mossa d'attacco (la mossa migliore su ogni bersaglio KO in due colpi)
  const typeMoves = (m: MemberOffense, slot: number) => moveShares(ctx.team[slot].moves, typeTargets(m), x => m.hits.find(h => h.label === x.label)?.baseMove);
  // Le fasce di ogni membro, una volta sola
  const typeBands = ctx.team.map((_, slot) => (slots[slot] === null ? null : koBands(typeTargets(members[slots[slot]!]))));

  if (cards) {
    const grade = value === null ? null : gradeFor(value, lang);
    // Nelle carte le barre sono basse (20 px): solo da guardare, la carta si apre toccandola; nel foglio, alte, portano alla sottoscheda
    const typeRow = (slot: number, m: MemberOffense, name: string, pick = false) => <KoBadges bands={typeBands[slot]!} who={name} mon={name} of={ofTypes} total={18} setupMove={m.setupMove} onceName={onceName(m, t, lang)}
      onPick={pick && ctx.openFocus ? (band => { setSheet(null); ctx.openFocus!('types', { kind: 'types', slot, band }); }) : undefined} pickPlace={t('detail.coverageTypes')} />;
    const open = sheet === null ? null : (() => {
      const set = ctx.team[sheet];
      const index = slots[sheet];
      if (!set || index === null) return null;
      return { set, slot: sheet, name: battleSpecies(set)?.name ?? set.species, m: members[index], s: shares[index] };
    })();
    return (
      <div className="off-frame off-general og-cards-frame">
        {/* La riga del team in cima: la risposta prima dei dettagli */}
        <AreaHero label={teamName} grade={grade}>
          <div className="og-card-row"><span className="og-card-label">{t('kob.headTypes')}</span><KoBadges bands={koBands(teamTypes)} who={teamName} of={ofTypes} total={18} alarm /></div>
        </AreaHero>
        <CardsLegend pieces={[['ohko', 'OHKO'], ['two', '2HKO'], ['rest', t('odetail.cards.noKo')]]} setup={t('kob.legendSetupShort')} />
        <ul className="og-cards" aria-label={t('detail.member')}>
          {ctx.team.map((set, slot) => {
            const species = battleSpecies(set);
            const name = species?.name ?? set.species;
            const index = slots[slot];
            const m = index === null ? null : members[index];
            const s = index === null ? null : shares[index];
            const quiet = familyAt(ctx, slot) === 'wall';
            const types = species?.types ?? [];
            return (
              // La carta si apre toccando la parte alta (sprite e nome): sotto, le barre portano alle loro schede
              <PedanaCard key={`${name}-${slot}`} className={quiet ? 'wall' : undefined} types={types} name={name} species={set.species} item={set.item}
                disabled={!m} openLabel={t('odetail.cards.open', { name })} onOpen={() => setSheet(slot)}
                tag={(
                  <span className={`og-card-tag${s && s.points === 0 ? ' zero' : ''}`}>
                    {s ? <ShareTip who={name} share={s} /> : '—'}
                    {quiet && <small>· {t('sdetail.wall')}</small>}
                  </span>
                )}>
                {m && <div className="og-card-row"><span className="og-card-label">{t('kob.headTypes')}</span>{typeRow(slot, m, name)}</div>}
              </PedanaCard>
            );
          })}
        </ul>
        {open && (
          <AnalysisSheet title={open.name} lead={<Sprite species={open.set.species} item={open.set.item} size={56} />} onClose={() => setSheet(null)}
            sub={t('odetail.gen.shareTitle', { n: open.s.points })} className="og-sheet">
            <section className="og-sheet-sec">
              <h4>{t('detail.coverageTypes')}</h4>
              {typeRow(open.slot, open.m, open.name, true)}
              <p className="og-sheet-cap">{t('kob.movesCaption')}</p>
              <MoveChips shares={typeMoves(open.m, open.slot)} of={ofTypes} total={18} />
            </section>
          </AnalysisSheet>
        )}
      </div>
    );
  }

  return (
    <div className={`def-frame off-frame def-general off-general${roomy ? ' roomy' : ''}`}>
      <div className="ad-scroll">
        <table ref={nav.ref} className="def-grid def-members" aria-label={`${t('area.strength')}: ${t('detail.tab.general')}`} onKeyDown={nav.onKeyDown} onFocus={nav.onFocus}>
          <colgroup><col className="def-col-mon" /><col /><col /></colgroup>
          <thead>
            <tr>
              <th scope="col" className="def-mon-h">{t('detail.member')}</th>
              {/* Accanto alla testata il "?" coi bersagli, come nella guida: il Pokémon medio dei 18 tipi */}
              <th scope="col"><BarHead icon="sword" word={t('kob.headTypes')} /><Ask label={t('guide.off.targets.typesTitle')} guide={openGuide} describe={typeStatText(averageCols(ctx.formatId ?? DEFAULT_FORMAT.formatId, t), lang)}><TypeAverages formatId={ctx.formatId ?? DEFAULT_FORMAT.formatId} /></Ask></th>
              {/* Il +N di ogni membro: quanti punti porta al voto dell'Offesa (la piccola riga sopra lo dice) */}
              <th scope="col" className="og-share-col">{t('area.strength')} <small className="og-share-unit">{t('odetail.gen.shareUnit')}</small></th>
            </tr>
          </thead>
          <tbody>
            {ctx.team.map((set, slot) => {
              const name = battleSpecies(set)?.name ?? set.species;
              const index = slots[slot];
              const m = index === null ? null : members[index];
              const s = index === null ? null : shares[index];
              // Un muro: "· muro" accanto alle statistiche (colpire poco non è il suo lavoro)
              const quiet = familyAt(ctx, slot) === 'wall';
              return (
                // Passando sulla riga si accende anche la carta del membro nel team in alto
                <tr key={`${name}-${slot}`} onMouseEnter={() => linkTeamCard(slot)} onMouseLeave={() => linkTeamCard(null)}>
                  <th scope="row"><MemberMon name={name} set={set} stats="offense">{quiet ? <span className="role-note">· {t('sdetail.wall')}</span> : undefined}</MemberMon></th>
                  {m && s
                    ? <>
                      <td><KoBadges bands={typeBands[slot]!} who={name} mon={name} of={ofTypes} total={18} setupMove={m.setupMove} onceName={onceName(m, t, lang)}
                        onPick={ctx.openFocus && (band => ctx.openFocus!('types', { kind: 'types', slot, band }))} pickPlace={t('detail.coverageTypes')} />
                        {roomy && <MoveChips shares={typeMoves(m, slot)} of={ofTypes} total={18} />}</td>
                      <td>
                        {/* Quanto porta al team: i punti dei membri sommati fanno l'Offesa del team */}
                        <ShareTip who={name} share={s} />
                      </td>
                    </>
                    : <><td>—</td><td>—</td></>}
                </tr>
              );
            })}
            {/* Riempie lo spazio che resta: la riga del team sta sempre in fondo, con 1 o con 6 membri */}
            <tr className="og-fill" aria-hidden="true"><td colSpan={3} /></tr>
          </tbody>
          <tfoot>
            <tr className="og-total">
              <th scope="row"><span className="og-plate">{teamName}</span></th>
              <td><KoBadges bands={koBands(teamTypes)} who={teamName} of={ofTypes} total={18} alarm /></td>
              {/* Nell'ultima colonna niente: il voto dell'Offesa sta nella testata dell'area */}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {/* Nella riga bassa solo il segno del setup (il resto lo dicono i tooltip delle tessere) */}
      <div className="rob-legend og-legend" aria-hidden="true">
        <span><i className="kob-tri" />{t('kob.legendSetupShort')}</span>
      </div>
    </div>
  );
}
