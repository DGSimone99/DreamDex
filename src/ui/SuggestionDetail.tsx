import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EngineData } from '../engine/data';
import { rankedChanges } from '../engine/coach';
import { battleSpecies, getSpecies } from '../engine/dex';
import type { TeamRating } from '../engine/rating';
import { areaDrops, extrasDelta, rolesDelta, withCandidate } from '../engine/teamGain';
import { rulesOf } from '../engine/formatRules';
import { roleLabel } from '../engine/roles';
import { formatPercent } from '../i18n';
import { exportShowdown, presetsFor, type TeamSet } from '../engine/sets';
import { SmogonLink } from './SmogonLink';
import type { Format } from '../engine/format';
import { typeName } from '../i18n/game';
import { useLang, useT } from '../i18n/react';
import { useRatingLater } from '../app/usePairMeta';
import { copyText } from './clipboard';
import { Icon } from './icons';
import { useFitCount } from './useFit';
import { hint } from './MoveTip';
import { bringsOf, formeParts, kindOfArea, memberLabel, type Bring, type BringKind, type Item } from './candidateParts';
import { PokemonIcon } from './PokemonName';
import { battleName, toID } from '../engine/dex';
import { statsEntry } from '../engine/stats';
import { Sprite, typePair } from './Sprite';
import { StatsBadge } from './StatsBadge';
import { Typed } from './TypeText';
import { MemberKit, MemberMoves, MemberRoles, StatHex } from './MemberCard';
import { TypeTile } from './typeIcons';
import type { TypeName } from '../engine/types';
import { tabStep } from './tabStep';
import { mediaMatches } from './useMediaQuery';
import { useFlash } from './useFlash';
import { FloatTip, useFloatAnchor } from './FloatTip';
import { TipGlyph, TipHead, TipRow, TipRows, TipSec } from './TipHead';


/** L'ordine dei gruppi di Porta e Toglie, e il segno di ognuno (gli stessi delle carte della lista). */
const KINDS: BringKind[] = ['roles', 'defense', 'offense', 'threats', 'synergy', 'warning', 'other'];
const SHORT_KINDS = new Set<BringKind>(['defense', 'offense', 'threats']);

/**
 * Le minacce che ferma, da due in su: solo quante ("Ferma 3 minacce"), chi sono nel tooltip (2026-12-27, utente: i nomi in
 * fila occupavano tre righe). Una sola resta col suo nome. Ai lettori di schermo la frase coi nomi.
 */
function ThreatsLine({ species, text, usageOf }: { species: string[]; text: string; usageOf?: (species: string) => number | null }) {
  const t = useT();
  const lang = useLang();
  const tip = useFloatAnchor<true>();
  return (
    <li>
      <span className="threats-count" tabIndex={0} {...tip.bind(true)}>
        <span aria-hidden="true">{t('detail.stops', { n: species.length })}</span>
        <span className="visually-hidden">{text}</span>
      </span>
      {tip.anchor && (
        <FloatTip rect={tip.anchor.rect} tone="var(--good)" className="tip-w-s threats-tip">
          <TipHead lead={<TipGlyph icon="shield" />} title={t('detail.stops', { n: species.length })} sub={t('detail.stopsSub')} />
          <TipSec>
            <TipRows>
              {species.map(name => {
                const usage = usageOf?.(name) ?? null;
                return <TipRow key={name} lead={<PokemonIcon name={name} />} title={name}
                  sub={<span className="threats-types">{getSpecies(name)?.types.map(type => <TypeTile key={type} type={type} />)}</span>}
                  value={usage === null ? undefined : formatPercent(lang, usage)} />;
              })}
            </TipRows>
          </TipSec>
        </FloatTip>
      )}
    </li>
  );
}

/**
 * Porta o Toglie a gruppi, sempre nello stesso ordine (ruoli, difesa, offesa, minacce, sinergie, avvisi), mostrati come
 * una lista sola: ogni voce una riga col + verde (Porta), il − rosso (Toglie) o il ! giallo (avvisi), come le righe
 * delle carte della lista. Il nome del gruppo resta per i lettori di schermo; i ruoli tutti su una riga.
 */
function BringGroups({ items, side, none, usageOf }: { items: Bring[]; side: 'gain' | 'loss'; none: string; usageOf?: (species: string) => number | null }) {
  const tr = useT();
  if (!items.length) return <p className="bring-none">{none}</p>;
  return (
    <div className={`bring-groups ${side}`}>
      {KINDS.map(kind => {
        const group = items.filter(item => (item.kind ?? 'other') === kind);
        if (!group.length) return null;
        return (
          <div key={kind} className={`bring-group ${kind}`}>
            <span className="visually-hidden">{tr(`detail.group.${kind}`)}</span>
            {kind === 'roles' ? (
              <ul className="bring-items">
                <li><span className="visually-hidden">{side === 'gain' ? '+' : '−'}</span>{group.map(item => item.text).join(' · ')}</li>
              </ul>
            ) : (
              <ul className="bring-items">
                {group.map(item => {
                  if (item.symbol?.kind === 'threats' && item.symbol.species.length > 1) return <ThreatsLine key={item.text} species={item.symbol.species} text={item.text} usageOf={usageOf} />;
                  // Difesa, Offesa e Minacce: la forma breve ("Colpisce Ghiaccio, Psico"), il gruppo dice già il resto
                  const text = SHORT_KINDS.has(kind) ? item.short : item.text;
                  return <li key={item.text} {...hint(text !== item.text ? item.text : undefined)}><Typed text={text} /></li>;
                })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Il candidato selezionato nella lista, disegnato come la carta del tooltip: testata nei colori dei tipi coi ruoli e quanto
 * sale il voto, cosa porta e cosa toglie, l'effetto sul team area per area (una riga), il set consigliato (griglia,
 * esagono, pillole delle mosse), le azioni.
 */
export type DetailTab = 'brings' | 'loses' | 'set';
/** Solo con lista e dettaglio affiancati il dettaglio ha un'altezza sua (sotto è un foglio che scorre). */
/** Altezza dell'esagono nel corpo del dettaglio con la sua etichetta e lo spazio sopra (CSS .hex-part). */
const HEX_PART_H = 168;
const wideScreen = () => mediaMatches('(min-width: 1100px)', true);

/** La fila delle azioni sborda, o il nome del pulsante principale (il primo) è tagliato. */
const actionsOver = (el: HTMLElement) => {
  const first = el.firstElementChild as HTMLElement | null;
  return el.scrollWidth > el.clientWidth + 1 || (!!first && first.scrollWidth > first.clientWidth + 1);
};

export function SuggestionDetail({ item, rank, team, replaceIndex, data, format, rating, usage, banMark, onTune, actionLabel, onAction, teamCollapsed = false, sheet = false, tab: tabProp, onTab }: {
  item: Item;
  rank: number;
  team: TeamSet[];
  /** Il membro che il candidato sostituirebbe, o null se si aggiunge. */
  replaceIndex: number | null;
  data: EngineData;
  format: Format;
  /** "Migliora questo set": prova le singole mosse; false se il set era già il migliore. Assente dove non si può. */
  onTune?: () => Promise<boolean>;
  /** Voto del team attuale. */
  rating: TeamRating | null;
  /** Uso nel meta, mostrato al posto del voto col primo Pokémon. */
  usage: number | null;
  banMark: React.ReactNode;
  actionLabel: string;
  onAction: () => void;
  /** Lo sprite della lista: il dettaglio mostra l'altro (lista Normale → icona box, lista Icona box → sprite animato). */
  /** Team chiuso: il dettaglio è più alto (si rimisura quando cambia). */
  teamCollapsed?: boolean;
  /** Linguetta aperta quando il dettaglio è a linguette (la tiene il pannello, così resta cambiando candidato). */
  tab?: DetailTab;
  onTab?: (tab: DetailTab) => void;
  /** Telefono: il dettaglio copre la lista come una finestra (il resto della pagina è inerte finché è aperto). */
  sheet?: boolean;
}) {
  const tr = useT();
  const lang = useLang();
  const set = item.set;
  // Il voto vero del team, come nella card del voto (il tipo scelto decide solo chi compare)
  // In doppio il Meta si calcola prima in sottofondo: intanto i confronti col voto di adesso aspettano
  const withIt = useMemo(() => withCandidate(team, set, replaceIndex), [team, replaceIndex, set]);
  const after = useRatingLater(withIt, data, lang);
  // Senza altri membri non c'è un voto da confrontare
  const before = item.teamGain ? rating : null;
  const changes = 'diff' in item && item.diff ? rankedChanges(item.diff, item.teamGain, lang) : null;
  const types = getSpecies(item.species)?.types ?? [];
  const forme = formeParts(item.species);
  const delta = (value: number) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '');
  const result = item.teamGain;

  // Risolve: tutto, nello stesso ordine delle caselle della lista (che ne mostrano le prime voci). I ruoli no: stanno nel
  // set, una volta sola, coi nuovi per il team in verde ("Usato con X nel N% dei team" no: c'è "Spesso con" qui sotto)
  // Col team vuoto non c'è niente da risolvere: Risolve dice cosa sa fare il Pokémon (i suoi ruoli), come le carte
  const alone = team.length === 0;
  const brings = bringsOf(item, lang, rulesOf(data)).filter(bring => !bring.usedWith && (alone || (bring.kind !== 'roles' && !bring.roles?.length)))
    .flatMap((bring): Bring[] => (bring.roles?.length ? bring.roles.map(text => ({ text, short: text, kind: 'roles' })) : [bring]))
    .filter((bring, i, all) => all.findIndex(other => other.text === bring.text) === i);
  const freshRoles = item.facts.roles?.filled ?? [];
  // Spesso con: fra i 5 compagni più frequenti nel meta, quelli già nel team (senza meta niente: giochi, No Format)
  const statsOf = data.ignoreMeta || format.game ? undefined : statsEntry(data.stats, item.species);
  const inTeam = new Set(team.filter((_, i) => i !== replaceIndex).map(member => toID(battleSpecies(member)?.baseSpecies ?? member.species)));
  const mates = statsOf ? Object.entries(statsOf.teammates).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([name]) => name).filter(name => inTeam.has(toID(getSpecies(name)?.baseSpecies ?? name))) : [];
  // Chi esce (Sostituisci): i ruoli che il team perde stanno nella sua striscia, non in Costa
  const out = replaceIndex !== null ? team[replaceIndex] : undefined;
  const lostRoles = 'diff' in item && item.diff ? item.diff.losses.roles.map(role => roleLabel(role, lang)) : [];
  // Costa: le perdite del cambio e gli avvisi (meteo in conflitto, mosse indebolite)
  const loses: Bring[] = [
    ...(changes?.cons.map((c): Bring => ({ text: c.text, short: c.text, kind: kindOfArea(c.area) })) ?? [])
      .filter(c => !(c.kind === 'roles' && lostRoles.includes(c.text))),
    ...(item.facts.clashes ?? []).map((text): Bring => { const clean = text.replace(/^⚠\s*/, ''); return { text: clean, short: clean, kind: 'warning' }; }),
  ];
  // Senza perdite da elencare ma con aree in calo (anche aggiungendo), Costa dice quali (mai frecce rosse senza perché)
  if (!loses.length && !lostRoles.length && before && after) loses.push(...areaDrops(before, after).map((drop): Bring => { const text = tr('detail.areaDown', { area: drop.label }); return { text, short: text, kind: 'other' }; }));
  // Problemi risolti o nuovi e meteo: la parte del voto che le aree non spiegano
  const extras = before && after ? extrasDelta(before, after) : 0;
  // I punti dei Ruoli a parte, come nella carta del voto (Bonus/Malus non li conta)
  const rolesChange = before && after ? rolesDelta(before, after) : 0;
  // Le aree nella testata, sotto "B 79 → A 88": solo il verso (sale, uguale, scende), quanto lo dice il +N
  const areaMarks = before && after ? [
    ...after.areas.map(area => {
      const prev = before.areas.find(a => a.key === area.key);
      const change = prev ? area.value - prev.value : 0;
      return { key: area.key as string, short: tr(`area.${area.key}Short`), label: area.label, change };
    }),
    ...(rolesChange !== 0 ? [{ key: 'roles', short: tr('area.roles'), label: tr('area.roles'), change: rolesChange }] : []),
    ...(extras !== 0 ? [{ key: 'extras', short: tr('detail.extrasShort'), label: tr('detail.extras'), change: extras }] : []),
  ] : [];

  // Due colonne (Perché | Set) o una, la decide il CSS dalla larghezza del dettaglio. Dalla sua altezza (non dal
  // candidato): basso, testata bassa e il set su una riga senza esagono; e se anche così il corpo non entra (portatile
  // basso in Sostituisci), due linguette (Perché · Set). Sui fogli (tablet, telefono) il dettaglio scorre: niente linguette
  const bodyRef = useRef<HTMLDivElement>(null);
  // Azioni su una riga: se «Metti al posto di …» (nome lungo, inglese) non lascia posto, Copia set e Smogon restano icone
  const actionsRef = useRef<HTMLDivElement>(null);
  // Copia set e Smogon: coi nomi interi se c'è posto (2), coi nomi brevi "Copia" / "Smogon" (1), sennò solo icone (0)
  // Conta anche il pulsante principale stretto dentro la fila (col dito ha una larghezza minima di 44px e si stringe
  // invece di far sbordare la fila): se il suo nome non entra, prima cedono Copia set e Smogon
  // 3 = tutto coi nomi interi, 2 = Copia / Smogon brevi, 1 = solo icone, 0 = anche il pulsante principale col nome breve
  // («Sostituisci»: chi esce è scritto appena sopra; il nome intero resta ai lettori di schermo e nel fumetto)
  const actionsFit = useFitCount(actionsRef, 3, `${lang}|${actionLabel}`, undefined, true, actionsOver);
  const actionShort = actionsFit === 0 && 'replaces' in item && item.replaces !== undefined ? tr('suggest.improve') : null;
  const asideRef = useRef<HTMLElement>(null);
  // Copia set: per un attimo "Copiato" con la spunta (come la carta del team), detto anche ai lettori di schermo
  const [copied, setCopied] = useFlash(1500);
  useEffect(() => setCopied(false), [item.species]);
  const [tabs, setTabs] = useState(false);
  // La versione bassa e le linguette dipendono solo dal contenuto che non entra (non dall'altezza del dettaglio): quando
  // il dettaglio si allunga (sparisce la riga dei filtri, si chiude il team) si riprova la versione piena
  useEffect(() => {
    const aside = asideRef.current;
    if (!aside || typeof ResizeObserver === 'undefined') return;
    let last = aside.clientHeight;
    const observer = new ResizeObserver(() => {
      const now = aside.clientHeight;
      if (now > last + 4) { setTabs(false); setTight(false); }
      if (now > 0) last = now;
    });
    observer.observe(aside);
    return () => observer.disconnect();
  }, []);
  // Se il corpo non entra, prima il set su due righe di testo (come sul dettaglio basso); solo se non basta, le linguette
  const [tight, setTight] = useState(false);
  const [ownTab, setOwnTab] = useState<DetailTab>('brings');
  const tab = tabProp ?? ownTab;
  const chooseTab = onTab ?? setOwnTab;
  const fitKey = `${item.species}|${replaceIndex}|${set.moves.join(',')}|${brings.length}|${loses.length}|${teamCollapsed}`;
  // Il nome sta su una riga: se non entra accanto al voto, le aree (Dif, Off, Vel…) scendono sotto "B 70 → B 77" e il
  // nome prende il loro posto; i puntini solo se non basta ancora
  const [marksBelow, setMarksBelow] = useState(false);
  useLayoutEffect(() => { setTabs(false); setTight(false); setMarksBelow(false); }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (marksBelow) return;
    const name = asideRef.current?.querySelector<HTMLElement>('.detail-hero .detail-id h3 > span:first-child');
    const base = name?.querySelector<HTMLElement>('[aria-hidden="true"]');
    if ([name, base].some(el => !!el && el.scrollWidth - el.clientWidth > 1)) setMarksBelow(true);
  });
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (tabs || !body || !wideScreen()) return;
    // L'esagono messo nel vuoto (rimasto dal candidato di prima) non conta: se ora sborda lo toglie il suo effetto
    if (body.querySelector('.hex-part')) return;
    if (body.scrollHeight - body.clientHeight > 1) {
      if (!tight) setTight(true);
      else setTabs(true);
    }
  });
  useEffect(() => {
    const reset = () => { setTabs(false); setTight(false); setMarksBelow(false); };
    window.addEventListener('resize', reset);
    return () => window.removeEventListener('resize', reset);
  }, []);
  // Costa senza perdite: la riga "Niente…" su telefono e tablet (la scheda scorre) e, sul computer, solo se sta nel vuoto
  // sotto Perché accanto a un set più alto: non allunga mai il dettaglio (non lo fa passare alla versione bassa)
  const noneWanted = loses.length === 0 && !!before && !lostRoles.length && !tight && !tabs;
  const [noneFits, setNoneFits] = useState(false);
  useLayoutEffect(() => {
    if (!noneWanted) return;
    if (!wideScreen()) { if (!noneFits) setNoneFits(true); return; }
    const why = bodyRef.current?.querySelector<HTMLElement>('.detail-why');
    const run = bodyRef.current?.querySelector<HTMLElement>('.detail-run');
    if (!why || !run || why.offsetTop !== run.offsetTop) { if (noneFits) setNoneFits(false); return; }
    // Le colonne si allungano alla più alta: si misura fin dove arriva il contenuto di ciascuna (la riga stessa esclusa)
    const bottom = (col: HTMLElement) => Math.max(col.getBoundingClientRect().top,
      ...[...col.children].filter(el => !el.classList.contains('why-none-part') && !el.classList.contains('hex-part')).map(el => el.getBoundingClientRect().bottom));
    const fits = bottom(run) - bottom(why) >= 52;
    if (fits !== noneFits) setNoneFits(fits);
  });
  // L'esagono del set nel corpo (computer, e scheda di tablet e telefono), solo dove c'è un vuoto che lo contiene tutto: nella colonna con più spazio
  // libero sotto. Altrimenti resta nel fumetto di Stat. Non allunga mai il dettaglio; la riga "Costa: niente" viene prima
  const hexWanted = !tight && !tabs;
  const [hexAt, setHexAt] = useState<'why' | 'run' | null>(null);
  // L'esagono messo e poi tolto perché in realtà non ci stava (era più alto di HEX_PART_H: il corpo scorreva) non
  // rientra finché non cambiano il contenuto o la finestra: se no entrava ed usciva all'infinito ("Maximum update depth",
  // pagina bianca)
  const hexVeto = useRef<string | null>(null);
  useLayoutEffect(() => {
    const vetoKey = `${fitKey}|${hexWanted}|${window.innerWidth}x${window.innerHeight}`;
    let next: 'why' | 'run' | null = null;
    const body = bodyRef.current;
    const aside = asideRef.current;
    const why = body?.querySelector<HTMLElement>('.detail-why');
    const run = body?.querySelector<HTMLElement>('.detail-run');
    const actions = aside?.querySelector<HTMLElement>('.detail-actions');
    // Sul computer il vuoto è in fondo al corpo (che non deve scorrere); nella scheda di tablet e telefono è fra il
    // contenuto e i pulsanti in basso (la scheda non deve scorrere)
    const wide = wideScreen();
    const fits = wide ? !!body && body.scrollHeight <= body.clientHeight + 1 : !!aside && aside.scrollHeight <= aside.clientHeight + 1;
    if (hexWanted && body && why && run && actions && fits) {
      const end = wide ? body.getBoundingClientRect().bottom - parseFloat(getComputedStyle(body).paddingBottom || '0')
        : actions.getBoundingClientRect().top - 12;
      const free = (col: HTMLElement) => end - Math.max(col.getBoundingClientRect().top,
        ...[...col.children].filter(el => !el.classList.contains('hex-part')).map(el => el.getBoundingClientRect().bottom));
      // Colonne affiancate: la più libera; una sotto l'altra: in fondo, sotto il set
      const side = why.offsetTop === run.offsetTop;
      const room = { why: side ? free(why) : -1, run: free(run) };
      const best = room.why >= room.run ? 'why' : 'run';
      if (room[best] >= HEX_PART_H) next = best;
    }
    if (next !== null && hexVeto.current === vetoKey) next = null;
    if (next === null && hexAt !== null) hexVeto.current = vetoKey;
    if (next !== hexAt) setHexAt(next);
  });
  const shownTab: DetailTab = tab === 'set' ? 'set' : 'brings';
  const showWhy = !tabs || shownTab === 'brings';
  const showSet = !tabs || shownTab === 'set';
  const tabKeys: DetailTab[] = ['brings', 'set'];

  // Le statistiche a esagono, col confronto con chi esce (la legenda sotto): nel riquadro delle statistiche e nelle schede
  const hex = <><StatHex set={set} compare={out} />{out && <span className="hx-legend"><i aria-hidden="true" />{tr('suggest.outShort', { member: out.species })}</span>}</>;
  return (
    <aside ref={asideRef} className={`detail${rank === 1 ? ' first' : ''}${tight ? ' compact' : ''}${tabs ? ' tabbed' : ''}`} aria-label={tr('detail.region', { species: item.species })}
      {...(sheet ? { role: 'dialog', 'aria-modal': true, tabIndex: -1 } : {})}>
      {/* Testata come la carta del tooltip: diagonale nei colori dei tipi, sprite grande, nome in corsivo con le icone dei
          tipi; a destra quanto sale il voto e, sotto, il verso di ogni area */}
      <header className={`detail-hero mcard-head${marksBelow ? ' marks-below' : ''}`} style={typePair(types)}>
        {/* Il candidato aperto si muove (idle animato), come il membro aperto nel team */}
        <span className="mcard-mon detail-mon">
          <Sprite species={battleName(set)} item={set.item} size={96} />
        </span>
        <div className="detail-id">
          <h3>
            {/* Come sulle carte: la specie base e la forma come etichetta ("Charizard" + MEGA Y); il nome intero ufficiale
                per i lettori di schermo e nel tooltip */}
            {forme ? (
              <span className="detail-name" {...hint(item.species)}>
                <span className="visually-hidden">{item.species}</span>
                <span aria-hidden="true">{forme.base}</span>
                <i className="forme" aria-hidden="true">{forme.forme}</i>
              </span>
            ) : <span>{item.species}</span>}
            <span className="detail-types" aria-label={types.map(type => typeName(type as TypeName, lang)).join(', ')}>
              {types.map(type => <TypeTile key={type} type={type} {...hint(typeName(type as TypeName, lang))} />)}
            </span>
            {banMark}
            <StatsBadge species={item.species} item={set.item} compare={out} side={<>
              {hex}
            </>} />
          </h3>
        </div>
        {result && before ? (
          <div className="detail-score">
            <strong className={result.gain < 0 ? 'worse' : result.gain === 0 ? 'same' : undefined}>{delta(result.gain) || '±0'}</strong>
            {/* Solo "B 78 → A 86": che è il voto del team lo dice il posto; per i lettori di schermo resta la parola */}
            <span><span className="visually-hidden">{tr('detail.gradeLabel')} </span>{tr('detail.gradeChange', { from: `${before.grade} ${before.overall}`, to: `${result.grade} ${result.overall}` })}</span>
            {areaMarks.length > 0 && (
              <ul className="detail-area-marks" aria-label={tr('detail.team')}>
                {areaMarks.map(mark => {
                  const way = mark.change > 0 ? 'up' : mark.change < 0 ? 'down' : 'same';
                  const said = tr(`detail.area.${way}`, { area: mark.label });
                  return (
                    <li key={mark.key} className={way} {...hint(said)}>
                      <span aria-hidden="true">{mark.short}</span><AreaArrow way={way} />
                      <span className="visually-hidden">{said}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : result && team.length === 0 ? (
          // Primo Pokémon (nel gioco): il voto che mette da solo, "+36" e la sua lettera
          <div className="detail-score">
            <strong>{delta(result.gain) || '±0'}</strong>
            <span><span className="visually-hidden">{tr('detail.gradeLabel')} </span>{`${result.grade} ${result.overall}`}</span>
          </div>
        ) : usage !== null && (
          <div className="detail-score">
            <strong>{formatPercent(lang, usage)}</strong>
            <span>{tr('detail.usage')}</span>
          </div>
        )}
      </header>

      {/* Sostituendo: la striscia di chi esce, ingrigito, coi ruoli che il team perde */}
      {out && (
        <div className="detail-swap">
          <span className="detail-swap-mark" aria-hidden="true"><Icon name="swap" /></span>
          <span className="detail-swap-mon" aria-hidden="true"><Sprite species={battleName(out)} item={out.item} size={96} /></span>
          <p className="detail-swap-text">
            <small>{tr('detail.out')}</small>
            <span>
              <b>{memberLabel(out)}</b>
              {lostRoles.length > 0 && <em>{tr('detail.outLoses', { roles: lostRoles.join(' · ') })}</em>}
            </span>
          </p>
        </div>
      )}

      <div className="detail-body" ref={bodyRef}>
        {/* Il corpo non entra: Perché da una parte, il set dall'altra, una alla volta */}
        {tabs && (
          <div className="detail-tabs" role="tablist" aria-label={tr('detail.region', { species: item.species })}>
            {tabKeys.map(key => (
              <button key={key} type="button" role="tab" id={`detail-tab-${key}`} aria-selected={shownTab === key} aria-controls="detail-tabpanel"
                tabIndex={shownTab === key ? 0 : -1} className={shownTab === key ? 'on' : undefined} onClick={() => chooseTab(key)}
                onKeyDown={e => {
                  const step = tabStep(e.key, tabKeys.indexOf(key), tabKeys.length, { homeEnd: false });
                  if (step === null) return;
                  e.preventDefault();
                  const next = tabKeys[step];
                  chooseTab(next);
                  (e.currentTarget.parentElement?.querySelector(`#detail-tab-${next}`) as HTMLElement | null)?.focus();
                }}>
                {tr(key === 'set' ? 'detail.tab.set' : 'detail.tab.brings')}
              </button>
            ))}
          </div>
        )}
        <div className="detail-cols" {...(tabs ? { role: 'tabpanel', id: 'detail-tabpanel', 'aria-labelledby': `detail-tab-${shownTab}` } : {})}>
          {showWhy && (
            <section className="detail-why">
              <div className="why-part">
                <h4>{tr('detail.brings')}</h4>
                <BringGroups items={brings} side="gain" none={tr('suggest.noDifference')} usageOf={name => statsEntry(data.stats, name)?.usage ?? null} />
                {mates.length > 0 && (
                  <p className="detail-mates">
                    <Icon name="chain" />
                    <span>{tr('detail.oftenWith')}</span>
                    {mates.map(name => <span key={name} className="mon-ref"><PokemonIcon name={name} /><strong>{name}</strong></span>)}
                  </p>
                )}
              </div>
              {loses.length > 0 ? (
                <div className="why-part">
                  <h4>{tr('detail.loses')}</h4>
                  <BringGroups items={loses} side="loss" none={tr('detail.losesNothing')} />
                </div>
              ) : noneWanted && noneFits && (
                // Nessun costo: lo si dice (è un motivo per sceglierlo), dove c'è posto
                <div className="why-part why-none-part">
                  <h4>{tr('detail.loses')}</h4>
                  <p className="why-none">{tr('detail.losesNone')}</p>
                </div>
              )}
              {hexAt === 'why' && (
                <div className="why-part hex-part">
                  <h4>{tr('detail.statsWithSet')}</h4>
                  {hex}
                </div>
              )}
            </section>
          )}
          {/* Il set consigliato: strumento, abilità, natura, EV (e Tera), le mosse, i ruoli del set (una volta sola, con
              quelli che mancavano al team in verde). Le statistiche del set (l'esagono) stanno nel fumetto di "Stat", e qui sotto
              (o sotto Perché) solo quando avanza lo spazio per tutto l'esagono */}
          {showSet && (
            <section className="detail-run">
              <h4 className="visually-hidden">{tr('detail.set')}</h4>
              <SetChoice item={item} onTune={onTune} />
              <MemberKit set={set} />
              <MemberMoves set={set} movesLabel={tr('editor.moves')} />
              {/* Col team vuoto i ruoli stanno già in Risolve (cosa sa fare il Pokémon): non si ripetono qui */}
              {!(alone && showWhy) && <MemberRoles set={set} rules={rulesOf(data)} fresh={freshRoles} />}
              {hexAt === 'run' && (
                <div className="hex-part">
                  <h4>{tr('detail.statsWithSet')}</h4>
                  {hex}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      <div ref={actionsRef} className={actionsFit === 3 ? 'detail-actions' : actionsFit === 2 ? 'detail-actions short' : 'detail-actions tight'}>
        <button type="button" className={rank === 1 ? 'primary' : 'go'} onClick={onAction}
          {...(actionShort ? { 'aria-label': actionLabel, ...hint(actionLabel) } : {})}>{actionShort ?? actionLabel}</button>
        {/* Nome intero, nome breve o solo l'icona, secondo lo spazio; il nome intero per i lettori di schermo e nel fumetto */}
        <button type="button" className={copied ? 'detail-copy done' : 'detail-copy'} aria-label={tr('suggest.copySet')}
          onClick={async () => { if (await copyText(exportShowdown([set]))) setCopied(true); }} {...hint(tr('suggest.copySet'))}>
          <Icon name={copied ? 'check' : 'copy'} /> <span className="btn-label" aria-hidden="true">
            <span className="lbl-full">{tr(copied ? 'team.copied' : 'suggest.copySet')}</span><span className="lbl-short">{tr(copied ? 'team.copied' : 'suggest.copySetShort')}</span>
          </span>
        </button>
        {copied && <span className="visually-hidden" role="status">{tr('team.copied')}</span>}
        <SmogonLink species={item.species} format={format} presets={presetsFor(data, item.species)} short />
      </div>
    </aside>
  );
}

/** Quale set è stato scelto per il team e il pulsante che ne prova le singole mosse. */
function SetChoice({ item, onTune }: { item: Item; onTune?: () => Promise<boolean> }) {
  const tr = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'best'>('idle');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Un set nuovo (arrivato dalla lista) si può provare di nuovo
  const key = JSON.stringify(item.set);
  useEffect(() => setState(s => (s === 'busy' ? s : 'idle')), [key]);
  if (!item.chosenSet && !item.tuned && !onTune) return null;
  const tune = async () => {
    setState('busy');
    const better = await onTune!().catch(() => true);
    if (alive.current) setState(better ? 'idle' : 'best');
  };
  return (
    <div className="set-choice">
      {(item.tuned || item.chosenSet) && <p>{item.tuned ? tr('detail.setTuned') : <>{tr('detail.setChosen')} <strong>{item.chosenSet}</strong></>}</p>}
      {onTune && !item.tuned && (state === 'best' ? <p role="status">{tr('detail.setBest')}</p>
        : <button type="button" className="dash-link" aria-disabled={state === 'busy' || undefined} onClick={() => { if (state !== 'busy') void tune(); }}>{tr(state === 'busy' ? 'detail.setTuning' : 'detail.setTune')}</button>)}
    </div>
  );
}

/** Il verso di un'area nella testata: triangolo su (verde), giù (rosso), due trattini se resta uguale. */
function AreaArrow({ way }: { way: 'up' | 'down' | 'same' }) {
  return (
    <svg className="area-arrow" viewBox="0 0 12 12" aria-hidden="true">
      {way === 'same'
        ? <><rect x="1" y="3.5" width="10" height="1.8" rx="0.9" /><rect x="1" y="6.7" width="10" height="1.8" rx="0.9" /></>
        : <path d={way === 'up' ? 'M6 2 11 10H1z' : 'M6 10 1 2h10z'} />}
    </svg>
  );
}
