import type { CSSProperties } from 'react';
import type { AreaId, PublishedTeam, TeamVote } from '../../shared/community';
import type { Archetype } from '../engine/archetype';
import { gradeFor } from '../engine/rating';
import { useLang, useT } from '../i18n/react';
import { Avatar, avatarColors } from '../trainer/Avatar';
import { openTrainer } from '../trainer/route';
import { FloatTip, useFloatAnchor } from '../ui/FloatTip';
import { Icon } from '../ui/icons';
import { TipHead, TipSec } from '../ui/TipHead';
import type { Entry } from './entries';

const AREAS: AreaId[] = ['strength', 'defense', 'speed', 'meta'];

/** Le quattro aree del voto, con la barra nel colore del loro voto. */
export function Areas({ vote }: { vote: TeamVote }) {
  const t = useT();
  return (
    <div className="com-areas">
      {AREAS.map(area => (
        <div key={area} className={`grade-area band-${gradeFor(vote.areas[area]).grade}`}>
          <span>{t(`area.${area}`)}</span>
          <span className="meter"><span style={{ width: `${vote.areas[area]}%` }} /></span>
          <b>{vote.areas[area]}</b>
        </div>
      ))}
    </div>
  );
}

/** Il voto accanto al nome (lettera e numero); finché il server lo calcola, il segno di attesa. `areas`: passandoci sopra le quattro aree. */
export function Vote({ vote, areas = false }: { vote?: TeamVote | null; areas?: boolean }) {
  const t = useT();
  const { anchor, open, close } = useFloatAnchor<'areas'>();
  if (vote === undefined) return null;
  if (!vote) return <span className="com-grade area-grade waiting"><span aria-hidden="true">…</span><span className="visually-hidden">{t('community.voteWaiting')}</span></span>;
  return (
    <span className={`com-grade area-grade grade-${vote.grade}`} onMouseEnter={areas ? e => open('areas', e.currentTarget) : undefined} onMouseLeave={close}>
      <span className="visually-hidden">{t('showdown.readyGrade')} </span>
      <b className="area-grade-letter">{vote.grade}</b><span className="area-grade-word">{vote.overall}</span>
      {areas && <span className="visually-hidden">{AREAS.map(area => `, ${t(`area.${area}`)} ${vote.areas[area]}`).join('')}</span>}
      {anchor && (
        <FloatTip rect={anchor.rect} tone="var(--accent)" className="com-vote-tip">
          <TipHead title={t(`archetype.${vote.teamType as Archetype}`)} num={vote.overall} />
          <TipSec><Areas vote={vote} /></TipSec>
        </FloatTip>
      )}
    </span>
  );
}

/** Il nome del team sulla carta (computer): se non ci sta tutto, intero passandoci sopra. */
export const TeamName = ({ name }: { name: string }) =>
  <h3 className="com-open still" onMouseEnter={({ currentTarget: el }) => { el.title = el.scrollWidth > el.clientWidth ? name : ''; }}>{name}</h3>;

/** Il tipo di team ("Bulky Offense"), niente finché il voto non c'è. `note`: un'altra frase al suo posto. */
export function Kind({ vote, note }: { vote?: TeamVote | null; note?: string }) {
  const t = useT();
  const text = note ?? (vote && t(`archetype.${vote.teamType as Archetype}`));
  return text ? <span className="com-kind">{text}</span> : null;
}

/** Di chi è: per un Trainer immagine, nome (apre la sua pagina) e data; per un torneo l'autore. */
export function Byline({ entry }: { entry: Entry }) {
  const t = useT();
  const lang = useLang();
  const { published } = entry;
  if (!published) return <span className="com-by">{entry.author ? t('fill.by', { author: entry.author }) : t('community.authorUnknown')}</span>;
  const { name, image } = published.trainer;
  const [av1, av2] = avatarColors(name);
  const date = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(published.createdAt));
  return (
    <span className="com-by">
      <button type="button" className="com-trainer" onClick={() => openTrainer(name)}>
        <span className={`acc-avatar ${image ? 'pic' : 'tinted'}`} aria-hidden="true" style={{ '--av1': av1, '--av2': av2 } as CSSProperties}><Avatar name={name} image={image} size="rail" /></span>
        <b>{name}</b>
      </button>
      <span className="com-date">{date}</span>
      {published.hidden ? <span className="tr-chip warn">{t('community.hidden')}</span> : published.mine && <span className="tr-chip">{t('community.mine')}</span>}
    </span>
  );
}

/** Il cuore coi mi piace: un pulsante, tranne sui propri team (solo il conto). */
export function Like({ team, onLike }: { team: PublishedTeam; onLike: () => void }) {
  const t = useT();
  const count = <><Icon name="heart" filled={team.liked} />{team.likes}</>;
  const label = t(team.likes === 1 ? 'community.likesOne' : 'community.likes', { n: team.likes });
  return team.mine
    ? <span className="com-like" title={label}>{count}</span>
    : <button type="button" className="com-like" aria-pressed={team.liked} aria-label={`${t('community.like')}, ${label}`} onClick={onLike}>{count}</button>;
}
