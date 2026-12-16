import { useId, useMemo, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { ShowcaseTeam, TrainerProfile } from '../../shared/trainer';
import { TRAINER_LIMITS } from '../../shared/trainer';
import { getSpecies, speciesNames } from '../engine/dex';
import { LATEST_GEN } from '../engine/format';
import { BATTLE_IDS } from '../engine/formats';
import { sanitizeChoice, tiersFor, type FormatChoice } from '../engine/formatChoice';
import { importShowdown } from '../engine/sets';
import type { MessageKey } from '../i18n';
import { useLang, useT } from '../i18n/react';
import { copyText } from '../ui/clipboard';
import { Combobox, type ComboOption } from '../ui/Combobox';
import { choiceName, choiceSummary } from '../ui/formatName';
import { Icon } from '../ui/icons';
import { PedanaBack } from '../ui/PedanaCard';
import { PokemonIcon } from '../ui/PokemonName';
import { Sprite, typePair } from '../ui/Sprite';
import { TypeIcons } from '../ui/typeIcons';
import type { Patch } from './TrainerHead';

const FAMILY_ICON = { competitive: 'trophy', game: 'gamepad', free: 'unlock' } as const;

/** Le scelte del menu Formato preferito: ogni tier Competitivo del sito (National Dex e Gen 9, singolo e doppio) e No Format. */
export function formatOptions(): FormatChoice[] {
  const list: FormatChoice[] = [];
  for (const gen of ['natdex', 9] as const) {
    for (const battle of BATTLE_IDS) {
      for (const { tier } of tiersFor(gen, battle)) {
        list.push({ family: 'competitive', source: 'smogon', gen, battle, tier, ignoreBans: false, multipleMegas: false });
      }
    }
  }
  list.push({ family: 'free', genLimit: LATEST_GEN, multipleMegas: false });
  return list;
}

/** Una scelta salvata leggibile (un oggetto con la famiglia), altrimenti null: niente chip del formato. */
export function readableChoice(raw: unknown): FormatChoice | null {
  return raw && typeof raw === 'object' && 'family' in raw ? sanitizeChoice(raw) : null;
}

/** Il nome del Pokémon su due righe se ha una forma ("Zacian" + "CROWNED"), come nelle carte del team. */
function MonName({ name }: { name: string }) {
  const species = getSpecies(name);
  const forme = species?.forme && species.baseSpecies !== species.name ? species.forme : '';
  return <span className="nm">{forme ? species!.baseSpecies : name}{forme && <small>{forme.replace(/-/g, ' ')}</small>}</span>;
}

function Section({ title, count, tools, span = false, children }: { title: string; count?: string; tools?: ReactNode; span?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section className={`dash-card tr-card${span ? ' tr-span' : ''}`} aria-labelledby={id}>
      <header className="dash-head">
        <h3 className="dash-plate" id={id}>{title}</h3>
        {count && <span className="count">{count}</span>}
        {tools && <span className="tools">{tools}</span>}
      </header>
      {children}
    </section>
  );
}

/** Pokémon preferiti: carte Pedana piccole; in modifica × su ognuna, ordine col trascinamento o Alt+frecce, ricerca. */
function MonsSection({ mons, own, onPatch }: { mons: string[]; own: boolean; onPatch: Patch }) {
  const t = useT();
  const [draft, setDraft] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = draft ?? mons;
  const options = useMemo<ComboOption[]>(() => (draft === null ? [] : speciesNames()
    .filter(name => !draft.includes(name))
    .map(name => ({ value: name, label: name, icon: <PokemonIcon name={name} /> }))), [draft]);
  if (!own && mons.length === 0) return null;

  const move = (from: number, to: number) => {
    if (!draft || to < 0 || to >= draft.length || from === to) return;
    const next = [...draft];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setDraft(next);
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    move(i, i + (e.key === 'ArrowLeft' ? -1 : 1));
  };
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
    ? <><span className="note">{t('trainer.monsOrder')}</span>
        <button type="button" className="tr-btn soft" disabled={saving} onClick={done}><Icon name="check" />{t('trainer.done')}</button></>
    : mons.length > 0
      ? <button type="button" className="tr-pen" aria-label={t('trainer.monsEdit')} onClick={() => setDraft(mons)}><Icon name="edit" /></button>
      : undefined;

  return (
    <Section title={t('trainer.mons')} count={`${shown.length}/${TRAINER_LIMITS.mons}`} tools={tools}>
      <ul className="tr-mons">
        {shown.map((name, i) => {
          const species = getSpecies(name);
          return (
            <li key={name} className={`tr-mon pedana-face${drag === i ? ' dragging' : ''}`} style={typePair(species?.types)}
              tabIndex={draft ? 0 : undefined} aria-keyshortcuts={draft ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
              draggable={draft !== null} onKeyDown={e => onKey(e, i)}
              onDragStart={(e: DragEvent) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; }}
              onDragOver={(e: DragEvent) => { if (drag !== null) e.preventDefault(); }}
              onDrop={() => { if (drag !== null) move(drag, i); setDrag(null); }}
              onDragEnd={() => setDrag(null)}>
              <PedanaBack />
              {draft && <span className="grip" aria-hidden="true"><Icon name="dots" /></span>}
              {draft && (
                <button type="button" className="x" aria-label={t('trainer.monsRemove', { name })}
                  onClick={() => setDraft(draft.filter(n => n !== name))}><Icon name="close" /></button>
              )}
              <span className="sprite-box" aria-hidden="true"><Sprite species={name} size={96} /></span>
              <MonName name={name} />
              {species && <TypeIcons types={species.types} className="tys" />}
            </li>
          );
        })}
        {own && room > 0 && draft !== null && (
          <li className="tr-search">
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

/** Formato preferito: la targhetta della barra; propria pagina: un menu con le scelte del sito e Nessuno. */
function FormatSection({ format, own, onPatch }: { format: unknown; own: boolean; onPatch: Patch }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const choice = readableChoice(format);
  const choices = useMemo(formatOptions, []);
  if (!own && !choice) return null;
  const keyOf = (c: FormatChoice) => JSON.stringify(c);
  const NONE = 'none';
  const options: ComboOption[] = [
    ...choices.map(c => ({ value: keyOf(c), label: choiceName(c, t), detail: [t(`family.${c.family}`), ...choiceSummary(c, t)].join(' · ') })),
    { value: NONE, label: t('trainer.formatNone') },
  ];
  const pick = async (value: string) => {
    const next = value === NONE ? null : choices.find(c => keyOf(c) === value) ?? null;
    if (await onPatch({ format: next })) setEditing(false);
  };
  const tools = own && choice && !editing
    ? <button type="button" className="tr-pen" aria-label={t('trainer.formatChange')} onClick={() => setEditing(true)}><Icon name="edit" /></button>
    : undefined;
  let body;
  if (editing) {
    body = <Combobox label={t('trainer.format')} value={choice ? keyOf(choices.find(c => choiceName(c, t) === choiceName(choice, t)) ?? choice) : ''}
      options={options} restricted onChange={pick} placeholder={t('trainer.formatPick')} />;
  } else if (choice) {
    body = (
      <div className={`tr-format fam-${choice.family}`}>
        <Icon name={FAMILY_ICON[choice.family]} />
        <b>{choiceName(choice, t)}</b>
        <small>{[...choiceSummary(choice, t), t(`family.${choice.family}`)].join(' · ')}</small>
      </div>
    );
  } else {
    body = (
      <button type="button" className="tr-slot tr-fmt-slot" onClick={() => setEditing(true)}>
        <span className="plus" aria-hidden="true"><Icon name="plus" /></span>{t('trainer.formatPick')}
      </button>
    );
  }
  return <Section title={t('trainer.format')} tools={tools}>{body}</Section>;
}

/** Una riga dei Team preferiti: nome, formato, data, i sei sprite e i pulsanti. */
function TeamRow({ team, own, actions }: { team: ShowcaseTeam; own: boolean; actions: ReactNode }) {
  const t = useT();
  const lang = useLang();
  const choice = readableChoice(team.choice);
  const members = useMemo(() => importShowdown(team.text).sets.slice(0, 6), [team.text]);
  const date = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(team.copiedAt));
  return (
    <li className="tr-team">
      <div className="ttl">
        <b>{team.name}</b>
        <span>{choice && <span className="tr-chip">{choiceName(choice, t)}</span>}{t(own ? 'trainer.teamCopiedOn' : 'trainer.teamDate', { date })}</span>
      </div>
      <div className="tr-six">
        {members.map((set, i) => (
          <span key={i} className="m" style={typePair(getSpecies(set.species)?.types)} title={set.species}>
            <Sprite species={set.species} item={set.item} size={64} />
            <span className="visually-hidden">{set.species}</span>
          </span>
        ))}
      </div>
      <div className="acts">{actions}</div>
    </li>
  );
}

/** Team preferiti: copie ferme; propri con Aggiorna e Togli, degli altri con Copia per Showdown e Usa questo team. */
function TeamsSection({ teams, own, onUpdate, onRemove, onPick, onUse, onNote }: {
  teams: ShowcaseTeam[]; own: boolean;
  onUpdate: (team: ShowcaseTeam) => void; onRemove: (team: ShowcaseTeam) => void; onPick: () => void;
  onUse: (team: ShowcaseTeam) => void; onNote: (text: MessageKey, ok: boolean) => void;
}) {
  const t = useT();
  if (!own && teams.length === 0) return null;
  const copy = async (team: ShowcaseTeam) => {
    const ok = await copyText(team.text);
    onNote(ok ? 'showdown.quickCopied' : 'trainer.copyFailed', ok);
  };
  return (
    <Section title={t('trainer.teams')} count={`${teams.length}/${TRAINER_LIMITS.showcase}`} span
      tools={own ? <span className="note">{t('trainer.teamsNote')}</span> : undefined}>
      <ul className="tr-teams">
        {teams.map(team => (
          <TeamRow key={team.slot} team={team} own={own} actions={own ? (
            <>
              <button type="button" className="tr-btn" title={t('trainer.teamUpdateHint')} onClick={() => onUpdate(team)}><Icon name="sync" />{t('trainer.teamUpdate')}</button>
              <button type="button" className="tr-btn ghost" aria-label={t('trainer.teamRemoveAria', { name: team.name })} onClick={() => onRemove(team)}><Icon name="close" />{t('trainer.teamRemove')}</button>
            </>
          ) : (
            <>
              <button type="button" className="tr-btn" onClick={() => copy(team)}><Icon name="copy" />{t('trainer.teamCopy')}</button>
              <button type="button" className="tr-btn soft" onClick={() => onUse(team)}><Icon name="arrow" />{t('trainer.teamUse')}</button>
            </>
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
    </Section>
  );
}

/**
 * La scheda Profilo: Pokémon preferiti, Formato preferito, Team preferiti. Sulla pagina di un altro una sezione vuota non si
 * mostra, e se sono tutte vuote resta una frase.
 */
export function ProfileTab({ profile, own, onPatch, onUpdate, onRemove, onPick, onUse, onNote }: {
  profile: TrainerProfile; own: boolean; onPatch: Patch;
  onUpdate: (team: ShowcaseTeam) => void; onRemove: (team: ShowcaseTeam) => void; onPick: () => void;
  onUse: (team: ShowcaseTeam) => void; onNote: (text: MessageKey, ok: boolean) => void;
}) {
  const t = useT();
  const hasFormat = readableChoice(profile.format) !== null;
  if (!own && profile.mons.length === 0 && !hasFormat && profile.showcase.length === 0) {
    return (
      <div className="tr-empty">
        <span className="ill dim" aria-hidden="true"><Sprite species="Eevee" size={112} /></span>
        <h2>{t('trainer.emptyOther', { name: profile.name })}</h2>
        <p>{t('trainer.emptyOtherText')}</p>
      </div>
    );
  }
  const both = own || (profile.mons.length > 0 && hasFormat);
  return (
    <div className={`tr-grid${both ? '' : ' single'}`}>
      <MonsSection mons={profile.mons} own={own} onPatch={onPatch} />
      <FormatSection format={profile.format} own={own} onPatch={onPatch} />
      <TeamsSection teams={profile.showcase} own={own} onUpdate={onUpdate} onRemove={onRemove} onPick={onPick} onUse={onUse} onNote={onNote} />
    </div>
  );
}
