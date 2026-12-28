import { useEffect, useRef, useState } from 'react';
import type { EngineData } from '../engine/data';
import { battleName } from '../engine/dex';
import type { Format } from '../engine/format';
import type { FormatChoice } from '../engine/formatChoice';
import { teraAllowed } from '../engine/formats';
import { duplicateSpecies } from '../engine/legalTeam';
import { moveSwaps, type MoveFix } from '../engine/moveFixes';
import { rateTeam, type TeamRating } from '../engine/rating';
import { exportShowdown, type TeamSet } from '../engine/sets';
import { withCandidate } from '../engine/teamGain';
import type { Lang } from '../i18n';
import { gameName } from '../i18n/game';
import type { SharedTeam } from '../share';
import { saveSession, type Session } from '../storage';
import { copyText } from '../ui/clipboard';
import type { DoneNote, UndoAction } from '../ui/UndoToast';

/** Una modifica del team che si può annullare: vale finché il team resta quello lasciato dall'azione. */
type TeamUndo = UndoAction & { before: TeamSet[]; after: TeamSet[]; choice?: FormatChoice };

/**
 * Il team, salvato nel browser col formato, e quello che gli sta attorno: il membro da sostituire, l'avviso di Annulla e quello di "fatto". Un link con un team (#t=...) vince sulla sessione salvata;
 * quella resta recuperabile con Annulla.
 */
export function useTeamState(storage: Storage | undefined, choice: FormatChoice, shared: SharedTeam | null, session: Session | null) {
  const [initialTeam] = useState<TeamSet[]>(() => shared?.team ?? session?.team ?? []);
  const [team, setTeam] = useState<TeamSet[]>(initialTeam);
  useEffect(() => {
    if (storage) saveSession({ team, choice }, storage);
  }, [team, choice, storage]);
  const [replaceIndex, setReplaceIndex] = useState<number | null>(null);
  // Il team più recente, anche fra un clic e il disegno dopo: due aggiunte di fila contano la prima
  const teamNow = useRef(team);
  teamNow.current = team;
  // Quanti team interi sono stati aperti (salvati, importati, da torneo) o svuotati: quello scelto per il team di prima non vale più
  const [teamLoad, setTeamLoad] = useState(0);
  const changeTeam = (next: TeamSet[]) => {
    const value = next.slice(0, 6);
    teamNow.current = value;
    setTeam(value);
    setReplaceIndex(null);
    // Svuotato: quello che si fa dopo è un altro team
    if (!value.length) setTeamLoad(n => n + 1);
    return value;
  };
  const [undo, setUndo] = useState<TeamUndo | null>(() =>
    shared && session?.team.length
      ? { id: 0, kind: 'load', from: '', before: session.team, after: initialTeam, choice: session.choice }
      : null);
  const undoId = useRef(0);
  // Esporta: il testo per Showdown negli appunti e il momento "team pronto" col voto
  const [done, setDone] = useState<DoneNote | null>(null);
  return { teamLoad, setTeamLoad, initialTeam, team, changeTeam, teamNow, replaceIndex, setReplaceIndex, undo, setUndo, undoId, done, setDone };
}

type TeamState = ReturnType<typeof useTeamState>;

interface EditContext {
  format: Format;
  data: EngineData;
  lang: Lang;
  rating: TeamRating | null;
  choice: FormatChoice;
  setChoice: (choice: FormatChoice) => void;
}

/** Tutte le modifiche del team: ognuna si annulla per qualche secondo con l'avviso di Annulla. */
export function teamEdits(state: TeamState, { format, data, lang, rating, choice, setChoice }: EditContext) {
  const { team, changeTeam, teamNow, undo, setUndo, undoId, setDone, setTeamLoad } = state;
  const remember = (action: Omit<UndoAction, 'id'>, after: TeamSet[]) =>
    setUndo({ ...action, id: ++undoId.current, before: team, after });

  // La lista dei candidati si ricalcola in sottofondo: finché non è pronta mostra ancora quella del team di prima, col
  // Pokémon appena aggiunto. Una seconda aggiunta veloce non fa entrare la stessa specie due volte (Species Clause: il
  // voto si bloccava e la lista restava vuota) né un settimo membro: non passa e un avviso dice perché
  const addSet = (set: TeamSet) => {
    const current = teamNow.current;
    const name = battleName(set);
    if (current.length >= 6) { setDone({ id: ++undoId.current, kind: 'full', name }); return; }
    if (duplicateSpecies([...current, set], format.formatId).includes(current.length)) { setDone({ id: ++undoId.current, kind: 'already', name }); return; }
    changeTeam([...current, set]);
  };
  const replaceAt = (index: number, set: TeamSet) => {
    const after = changeTeam(withCandidate(team, set, index));
    if (team[index]) remember({ kind: 'replace', from: battleName(team[index]), to: battleName(set) }, after);
  };
  // Set incollato: stesso Pokémon con un altro set, o un Pokémon diverso al suo posto
  const pasteAt = (index: number, set: TeamSet) => {
    const before = team[index];
    const after = changeTeam(withCandidate(team, set, index));
    if (before) remember(before.species === set.species
      ? { kind: 'paste', from: battleName(before) }
      : { kind: 'replace', from: battleName(before), to: battleName(set) }, after);
  };
  // Set intero cambiato dall'editor (preset Smogon, I miei set, spread più usati). Più cambi di fila: Annulla riporta il
  // set di prima dell'ultimo
  const setChangeAt = (index: number, set: TeamSet) => {
    const before = team[index];
    // Lo stesso set riapplicato (il preset già in uso): niente cambia, niente avviso
    if (before && JSON.stringify(before) === JSON.stringify(set)) return;
    const after = changeTeam(withCandidate(team, set, index));
    if (before) remember({ kind: 'setChange', from: battleName(before) }, after);
  };
  // Migliora i set (il preset migliore per ogni membro), Completa team, team da torneo caricato o team svuotato
  const bulk = (kind: 'presets' | 'fill' | 'clear' | 'tournament', next: TeamSet[]) => {
    const after = changeTeam(next);
    if (kind === 'tournament') setTeamLoad(n => n + 1);
    remember(kind === 'clear' ? { kind: 'clear', from: '' }
      : kind === 'tournament' ? { kind: 'tournament', from: '' }
      : { kind: 'presets', from: String(rating?.overall ?? '—'), to: String(rateTeam(after, data, lang)?.overall ?? ''),
        added: after.length - team.length, created: team.length === 0 }, after);
  };
  // Team importato o caricato dai team salvati: si annulla con il formato di prima. A team vuoto non c'è niente da
  // riavere: niente avviso
  const loadTeam = (next: TeamSet[], action: Omit<UndoAction, 'id'>, nextChoice?: FormatChoice, again = false) => {
    // Lo stesso import ritoccato (Custom Skillset sbloccato): l'Annulla resta quello del team di prima dell'import
    const chained = again && undo && undo.kind === 'import' && undo.after === team ? undo : null;
    if (again && !chained) { changeTeam(next); return; }
    const before = chained ? chained.before : team;
    const after = changeTeam(next);
    if (!chained) setTeamLoad(n => n + 1);
    if (nextChoice) setChoice(nextChoice);
    if (before.length) setUndo({ ...action, id: ++undoId.current, before, after, choice: chained ? chained.choice : nextChoice ? choice : undefined });
    else setUndo(null);
  };
  const removeAt = (index: number) => {
    const after = changeTeam(team.filter((_, i) => i !== index));
    remember({ kind: 'remove', from: battleName(team[index]) }, after);
  };
  const undoTeam = () => {
    if (!undo) return;
    changeTeam(undo.before);
    if (undo.choice) setChoice(undo.choice);
    setUndo(null);
  };

  // Una mossa dei Consigli (con lo strumento, se serve): il membro si cerca per nome e gli slot devono avere ancora le
  // mosse di partenza, altrimenti la proposta è di un team di prima e non si fa niente
  const applyMove = (fix: MoveFix) => {
    const swaps = moveSwaps(fix);
    const index = team.findIndex(set => battleName(set) === fix.member);
    const set = team[index];
    if (!set || swaps.some(m => (set.moves[m.slot] ?? '') !== m.from) || (fix.item && set.item !== fix.item.from)) return;
    const moves = [0, 1, 2, 3].map(i => set.moves[i] ?? '');
    for (const m of swaps) moves[m.slot] = m.to;
    const after = changeTeam(team.map((s, i) => (i === index ? { ...s, moves, ...(fix.item && { item: fix.item.to }) } : s)));
    const name = (move: string) => (move ? gameName('move', move, lang) : '—');
    remember({ kind: 'move', from: battleName(set), to: [...swaps.map(m => `${name(m.from)} → ${name(m.to)}`),
      ...(fix.item ? [`${gameName('item', fix.item.from, lang)} → ${gameName('item', fix.item.to, lang)}`] : [])].join(', ') }, after);
  };
  // Un consiglio della Sfida applicato (EV o mossa): l'avviso dice cosa è cambiato ("+32 EV in DifSp, −32 in Att")
  const applyTip = (index: number, set: TeamSet, change: string) => {
    const before = team[index];
    if (!before) return;
    const after = changeTeam(withCandidate(team, set, index));
    remember({ kind: 'move', from: battleName(before), to: change }, after);
  };
  const exportTeam = async () => {
    const ok = await copyText(exportShowdown(team, { tera: teraAllowed(format) }));
    if (ok) setDone({ id: ++undoId.current, kind: 'exported', grade: rating ? { grade: rating.grade, overall: rating.overall } : null });
    return ok;
  };

  return { addSet, replaceAt, pasteAt, setChangeAt, bulk, loadTeam, removeAt, undoTeam, applyMove, applyTip, exportTeam };
}
