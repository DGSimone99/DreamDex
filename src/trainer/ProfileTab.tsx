import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ShowcaseTeam, TrainerProfile } from '../../shared/trainer';
import { TRAINER_LIMITS } from '../../shared/trainer';
import { getSpecies, speciesNames } from '../engine/dex';
import { readChoice } from '../engine/formatChoice';
import type { Entry } from '../community/entries';
import { TeamCard } from '../community/TeamCard';
import { useProfileSheet } from '../community/TeamSheet';
import { CardTools } from '../community/CardTools';
import { useSetTip } from '../community/SetTip';
import { useTeamActions, type Note } from '../community/teamActions';
import { importShowdown } from '../engine/sets';
import { useLang, useT } from '../i18n/react';
import { Combobox, type ComboOption } from '../ui/Combobox';
import { EmptyState } from '../ui/EmptyState';
import { choiceName } from '../ui/formatName';
import { Icon } from '../ui/icons';
import { MonName } from '../ui/MonName';
import { PedanaBack } from '../ui/PedanaCard';
import { PokemonIcon } from '../ui/PokemonName';
import { Sprite, typePair } from '../ui/Sprite';
import { TypeIcons } from '../ui/typeIcons';
import { DETAIL_SHEET } from '../ui/useBackClose';
import { useMediaQuery } from '../ui/useMediaQuery';
import { useReorder } from '../ui/useReorder';
import type { Patch } from './TrainerHead';

function Section({ title, count, tools, children }: { title: string; count?: string; tools?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="dash-card tr-card" aria-labelledby={id}>
      <header className="dash-head">
        <h2 className="dash-plate" id={id}>{title}</h2>
        {count && <span className="count">{count}</span>}
        {tools && <span className="tools">{tools}</span>}
      </header>
      {children}
    </section>
  );
}

/** Pokémon preferiti in modifica (null = no): sta nella pagina, così cambiando scheda non si perde. */
export type MonsDraft = [string[] | null, (draft: string[] | null) => void];

/** Pokémon preferiti: carte Pedana piccole; in modifica × su ognuna, ordine col trascinamento o Alt+frecce, ricerca. */
function MonsSection({ mons, own, onPatch, edit: [draft, setDraft] }: { mons: string[]; own: boolean; onPatch: Patch; edit: MonsDraft }) {
  const t = useT();
  const [saving, setSaving] = useState(false);
  const { dragging, itemProps, move } = useReorder(draft, setDraft);
  const small = useMediaQuery(DETAIL_SHEET);
  // Entrando in modifica il fuoco va sul primo Pokémon (o sulla ricerca), uscendo torna sulla matita (o sul posto vuoto)
  const list = useRef<HTMLUListElement>(null);
  const editing = draft !== null;
  const was = useRef(editing);
  useEffect(() => {
    if (was.current === editing) return;
    was.current = editing;
    const box = list.current?.closest('.tr-card');
    (editing ? box?.querySelector<HTMLElement>('.tr-mon') ?? box?.querySelector<HTMLElement>('.tr-search input')
      : box?.querySelector<HTMLElement>('.dash-head .tr-pen') ?? box?.querySelector<HTMLElement>('.tr-slot'))?.focus();
  }, [editing]);
  const shown = draft ?? mons;
  const options = useMemo<ComboOption[]>(() => (draft === null ? [] : speciesNames()
    .filter(name => !draft.includes(name))
    .map(name => ({ value: name, label: name, icon: <PokemonIcon name={name} /> }))), [draft]);
  if (!own && mons.length === 0) return null;
  const done = async () => {
    if (!draft) return;
    if (draft.join() === mons.join()) { setDraft(null); return; }
    setSaving(true);
    const ok = await onPatch({ mons: draft });
    setSaving(false);
    if (ok) setDraft(null);
  };
  const room = TRAINER_LIMITS.mons - shown.length;
  const tools = !own ? undefined : draft !== null
    ? <>{draft.length > 1 && <span className="note">{t(small ? 'trainer.monsFirst' : 'trainer.monsOrder')}</span>}
        <button type="button" className="tr-btn ghost" disabled={saving} onClick={() => setDraft(null)}>{t('trainer.cancel')}</button>
        <button type="button" className="tr-btn soft" disabled={saving} onClick={done}><Icon name="check" />{t('trainer.done')}</button></>
    : mons.length > 0
      ? <button type="button" className="tr-pen" aria-label={t('trainer.monsEdit')} onClick={() => setDraft(mons)}><Icon name="edit" /></button>
      : undefined;

  return (
    <Section title={t('trainer.mons')} count={own ? `${shown.length}/${TRAINER_LIMITS.mons}` : undefined} tools={tools}>
      <ul className="tr-mons" ref={list}>
        {shown.map((name, i) => {
          const species = getSpecies(name);
          return (
            <li key={name} className={`tr-mon pedana-face${dragging === i ? ' dragging' : ''}`} style={typePair(species?.types)} {...itemProps(i)}>
              <PedanaBack />
              {draft && <span className="grip" aria-hidden="true"><Icon name="grip" /></span>}
              {draft && (
                <button type="button" className="x" aria-label={t('trainer.monsRemove', { name })}
                  onClick={() => setDraft(draft.filter(n => n !== name))}><Icon name="close" /></button>
              )}
              <span className="sprite-box" aria-hidden="true"><Sprite species={name} size={96} /></span>
              <MonName name={name} />
              {species && <TypeIcons types={species.types} className="tys" />}
              {draft && draft.length > 1 && <span className="mv">
                <button type="button" className="tr-pen" disabled={i === 0} aria-label={t('community.moveLeft')} aria-description={name} onClick={() => move(i, i - 1)}><Icon name="prev" /></button>
                <button type="button" className="tr-pen" disabled={i === draft.length - 1} aria-label={t('community.moveRight')} aria-description={name} onClick={() => move(i, i + 1)}><Icon name="next" /></button>
              </span>}
            </li>
          );
        })}
        {own && room > 0 && draft !== null && (
          <li className={`tr-search${room > 1 ? ' wide' : ''}`}>
            <Combobox label={t('trainer.monsSearch')} value="" options={options} restricted searchable menuMinWidth={290}
              placeholder={t('trainer.monsSearchHint')}
              onChange={name => { if (name && !draft.includes(name)) setDraft([...draft, name]); }} />
          </li>
        )}
        {own && draft === null && Array.from({ length: room }, (_, i) => (
          // Solo il primo posto vuoto è un pulsante per la tastiera e i lettori di schermo; gli altri rispondono al clic
          <li key={`slot-${i}`} aria-hidden={i === 0 ? undefined : true}>
            <button type="button" className={`tr-slot${mons.length === 0 && i === 0 ? ' hot' : ''}`}
              tabIndex={i === 0 ? undefined : -1} onClick={() => setDraft(mons)}>
              <span className="plus" aria-hidden="true"><Icon name="plus" /></span>{i === 0 ? t('trainer.monsAdd') : ''}
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Un Team preferito come team della Community: copia ferma, senza voto. */
const showcaseEntry = ({ slot, name, text, choice }: ShowcaseTeam): Entry =>
  ({ id: `showcase-${slot}`, name, author: '', team: importShowdown(text).sets.slice(0, 6), text, choice: readChoice(choice) });

/** Team preferiti: copie ferme; propri con Aggiorna e Togli, degli altri con Copia per Showdown e Usa questo team. */
function TeamsSection({ teams, own, onUpdate, onOrder, onRemove, onPick, onUse, onNote }: {
  teams: ShowcaseTeam[]; own: boolean;
  onUpdate: (team: ShowcaseTeam) => void; onOrder: (team: ShowcaseTeam) => void; onRemove: (team: ShowcaseTeam) => void; onPick: () => void;
  onUse: (team: ShowcaseTeam) => void; onNote: Note;
}) {
  const t = useT();
  const lang = useLang();
  const shown = useMemo(() => teams.map(team => ({ team, entry: showcaseEntry(team) })), [teams]);
  const entries = useMemo(() => shown.map(({ entry }) => entry), [shown]);
  // Col mouse il set di ogni Pokémon nel fumetto, il clic lo salva (come nella Community)
  const small = useMediaQuery(DETAIL_SHEET);
  const { saveSet, copy, save } = useTeamActions(onNote);
  const setTip = useSetTip(set => saveSet(set, entries.find(({ team }) => team.includes(set))?.name ?? ''));
  /** Sotto il nome: il formato e quando è stata fatta la copia. */
  const by = ({ choice: raw, copiedAt }: ShowcaseTeam) => {
    const choice = readChoice(raw);
    const date = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(copiedAt));
    return <span className="com-by">{choice && <span className="tr-chip">{choiceName(choice, t)}</span>}<span>{t(own ? 'trainer.teamCopiedOn' : 'trainer.teamDate', { date })}</span></span>;
  };
  const teamOf = ({ id }: Entry) => shown.find(({ entry }) => entry.id === id)?.team;
  // Telefono e tablet: un tocco apre il team sopra il profilo
  const sheet = useProfileSheet({
    entries, onNote, onUse: entry => { const team = teamOf(entry); if (team) onUse(team); },
    extraOf: entry => { const team = teamOf(entry); return { own, by: team && by(team) }; },
  });
  if (!own && teams.length === 0) return null;
  return (
    <Section title={t('trainer.teams')} count={own ? `${teams.length}/${TRAINER_LIMITS.showcase}` : undefined}
      tools={own ? <span className="note">{t('trainer.teamsNote')}</span> : undefined}>
      <ul className="tr-teams cards">
        {shown.map(({ team, entry }) => (
          <TeamCard key={team.slot} entry={entry} selected={false} centre={0} by={by(team)} mon={small ? undefined : setTip.mon} onOpen={small ? () => sheet.open(entry) : undefined} tools={own ? (
            <CardTools name={team.name} onUse={() => onUse(team)} onCopy={() => void copy(team)} menu={[
              { icon: 'edit', label: t('trainer.teamOrder'), run: () => onOrder(team) },
              { icon: 'sync', label: t('trainer.teamUpdateLong'), run: () => onUpdate(team) },
              { icon: 'trash', label: t('trainer.teamRemoveLong'), danger: true, run: () => onRemove(team) },
            ]} />
          ) : (
            <CardTools name={team.name} onUse={() => onUse(team)} onCopy={() => void copy(team)}
              onSave={() => save(entry)} />
          )} />
        ))}
        {own && teams.length < TRAINER_LIMITS.showcase && (
          <li>
            <button type="button" className="tr-team-add" onClick={onPick}>
              <Icon name="plus" />{t(teams.length ? 'trainer.teamsAdd' : 'trainer.teamsPick')}
            </button>
          </li>
        )}
      </ul>
      {setTip.tip}
      {sheet.node}
    </Section>
  );
}

/**
 * La scheda Profilo: Pokémon preferiti e Team preferiti. Sulla pagina di un altro una sezione vuota non si
 * mostra, e se sono tutte vuote resta una frase.
 */
export function ProfileTab({ profile, own, monsDraft, onPatch, onUpdate, onOrder, onRemove, onPick, onUse, onNote }: {
  profile: TrainerProfile; own: boolean; monsDraft: MonsDraft; onPatch: Patch;
  onUpdate: (team: ShowcaseTeam) => void; onOrder: (team: ShowcaseTeam) => void; onRemove: (team: ShowcaseTeam) => void; onPick: () => void;
  onUse: (team: ShowcaseTeam) => void; onNote: Note;
}) {
  const t = useT();
  if (!own && profile.mons.length === 0 && profile.showcase.length === 0) {
    return <EmptyState title={t('trainer.emptyOther', { name: profile.name })} text={t('trainer.emptyOtherText')} />;
  }
  return (
    <div className="tr-grid">
      <MonsSection mons={profile.mons} own={own} onPatch={onPatch} edit={monsDraft} />
      <TeamsSection teams={profile.showcase} own={own} onUpdate={onUpdate} onOrder={onOrder} onRemove={onRemove} onPick={onPick} onUse={onUse} onNote={onNote} />
    </div>
  );
}
