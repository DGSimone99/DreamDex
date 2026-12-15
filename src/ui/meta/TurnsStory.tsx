import { useMemo } from 'react';
import { duelLog, type BreakStep } from '../../engine/breakthrough';
import type { TeamSet } from '../../engine/sets';
import { useLang, useT } from '../../i18n/react';
import { useMemberTip } from '../MemberCard';
import { MovePill } from '../MovePill';
import { kitTip } from '../MoveTip';
import { StatIcon } from '../StatIcon';
import { shotsOf, type Shot, type ShotTurn } from './battleText';
import type { Chapter } from './RouteBoard';
import { useStepList } from './useStepList';
import { FieldTags } from './Arena';
import { BattleField, BattleStrip, BeatRow, FieldMon, HpPlate, HpTrack, KO, pct, Res, SpeedBadge, StripLabel, StripPlate, TurnBar, TurnBox, TurnEnd } from './BattleParts';
import { PHONE_QUERY, useMediaQuery } from '../useMediaQuery';

/**
 * La finestra dei turni di una strada (2026-12-05, utente, mockup turni.html strada 3 "Battaglia + racconto"): in alto un
 * campo di lotta basso che mostra il colpo scelto (la minaccia davanti, il tuo di spalle, le vite, il danno che salta
 * fuori), sotto ◀ ▶ e il racconto intero, un colpo per riga divise per chi entra. Toccare un colpo lo porta nel campo.
 * I colpi sono le righe della cronaca (shotsOf): gli stessi numeri del voto.
 */
export function TurnsStory({ steps, threat, threatName, setOf, anon, chapter }: {
  steps: BreakStep[]; threat: TeamSet; threatName: string; setOf: (species: string) => TeamSet | undefined; anon: boolean; chapter: Chapter;
}) {
  const t = useT();
  const lang = useLang();
  const logs = useMemo(() => steps.map(step => duelLog(step)), [steps]);
  const sets = useMemo(() => steps.map(step => setOf(step.species)), [steps, setOf]);
  const shots = useMemo(() => shotsOf(steps, logs, {
    me: steps.map(step => step.species), foe: threatName, anon: steps.map((_, i) => anon && i === 0), sets, foeSet: threat,
  }, t, lang), [steps, logs, threatName, anon, sets, threat, t, lang]);
  // Il colpo scelto resta in vista nel racconto quando ci si arriva con ◀ ▶
  const { at, go, onKey, list } = useStepList<HTMLDivElement>(shots.length);
  // Il tooltip del set passando su uno sprite, nel campo e nelle righe (2026-12-15, utente)
  const setTip = useMemberTip(undefined, '.bf-img, .ts-who, .bs-mon');
  // Telefono: la striscia al posto del campo (2026-12-15, utente)
  const phone = useMediaQuery(PHONE_QUERY);
  if (!shots.length) return null;
  const setOfAll = (species: string) => (species === threat.species ? threat : setOf(species));
  const nameless = (k: number) => anon && k === 0;
  const nameOf = (k: number) => (nameless(k) ? t('meta.sacrifice') : steps[k].species);
  const mon = (species: string, size: number, tip = true) => <FieldMon species={species} setOf={setOfAll} size={size} tip={tip ? setTip.bind : undefined} />;

  // ===== Il campo: il colpo scelto =====
  const s = shots[at];
  const prev = at > 0 ? shots[at - 1] : null;
  const foeBefore = prev ? prev.foeHp : 1;
  const meBefore = prev && prev.step === s.step ? prev.meHp : 1;
  const conditions = logs[s.step]?.conditions ?? [];
  // La vita come nel doppio (2026-12-15, utente: "le barre vita mi piacciono più in doubles"): la stessa piastra. Accanto al
  // tuo nome, i pallini dei passi.
  const stepDots = steps.length > 1 && (
    <span className="ts-left">{steps.map((st, k) => <i key={k} className={k === s.step ? 'on' : k < s.step && st.result === 'ko' ? 'out' : undefined} />)}</span>
  );
  // Sopra il colpito: la mossa (o cosa l'ha colpito, come le rocce) e sotto il danno (2026-12-05, utente)
  // I colori del sito (2026-12-05, critique, utente): verde quello che fai alla minaccia (e le cure), rosso quello che subisci
  const hitTone = (hit: NonNullable<Shot['hit']>) => (hit.text.startsWith('+') || hit.side === 'foe' ? 'good' : 'bad');
  const popClass = s.hit ? `bf-pop ts-pop ${hitTone(s.hit)}` : '';
  const hitMark = s.hit && (
    <span key={at} className="ts-hit">
      {/* Nel campo anche la mossa e la causa (strumento, abilità) hanno il loro tooltip (2026-12-15, utente) */}
      {s.move ? <MovePill name={s.move} size="sm" /> : s.chip ? <span className="ts-chip" {...(s.kit ? kitTip(s.kit.kind, s.kit.name) : {})}>{s.chip}</span> : null}
      {/* Il KO come nella riga: l'etichetta rossa (critique 2026-12-15) */}
      {s.hit.text === 'KO' ? <span className="ts-pop ts-ko"><Res tone="ko">KO</Res></span> : <span className={popClass}>{s.hit.text}</span>}
      {/* Come nella storia: un danno che si fa da solo (rocce, Life Orb...) lo dice, se no sembra un colpo dato */}
      {s.hit.side === 'me' && s.actor === 'me' && <small className="ts-self">{t('battle.toSelf')}</small>}
    </span>
  );

  // ===== Il racconto =====
  // Chi muove prima nel turno: verde se tu, rosso se lei, neutro a pari velocità (come la Velocità della Matchup)
  // Il turno di ogni colpo (per il "T1" anche sulle righe dopo la prima del turno, se cambia chi agisce)
  const actorSpecies = (shot: Shot) => (shot.actor === 'foe' ? threat.species : nameless(shot.step) ? null : sets[shot.step]?.species ?? steps[shot.step].species);
  const beat = (shot: Shot, i: number) => {
    const sideName = shot.hit?.side === 'me' ? nameOf(shot.step) : threatName;
    const small = shot.onlyTarget ? '' : shot.rest;
    const who = shot.actor === 'foe' ? mon(threat.species, 40) : nameless(shot.step) ? <span className="bt-anon" aria-hidden="true">?</span> : mon(steps[shot.step].species, 40);
    // La vita di chi prende il colpo, prima e dopo (2026-12-15, utente, bozza A: una barra su ogni riga che cambia la vita)
    const prevShot = i > 0 ? shots[i - 1] : null;
    const side = shot.hit?.side;
    const before = side === 'foe' ? (prevShot ? prevShot.foeHp : 1) : side === 'me' ? (prevShot && prevShot.step === shot.step ? prevShot.meHp : 1) : null;
    const now = side === 'foe' ? shot.foeHp : shot.meHp;
    // Col danno più alto e più basso del colpo: la parte a strisce (solo se la vita usata dal calcolo sta tra le due)
    const ev = shot.event;
    let lo: number | undefined, hi: number | undefined;
    if (before !== null && ev.kind === 'move' && ev.min !== undefined && ev.max !== undefined) {
      lo = Math.max(0, before - ev.max); hi = Math.max(0, before - ev.min);
      if (now < lo - 0.005 || now > hi + 0.005) lo = hi = undefined;
    }
    const ko = shot.hit?.text === 'KO';
    const out = shot.hit
      ? <>{ko ? <>{shot.hit.dmg}<Res tone="ko">KO</Res></> : shot.hit.text}</>
      : resultOf(shot);
    const track = before !== null && side && pct(before) !== pct(now) && (
      <HpTrack name={side === 'me' ? sideName : threatName} side={side} before={before} now={now} lo={lo} hi={hi} />
    );
    return (
      <BeatRow key={i} on={i === at} onClick={() => go(i)} who={who} side={shot.actor} name={shot.who} typeOf={actorSpecies(shot)} move={shot.move} chip={shot.chip} kit={shot.kit}
        small={small} chips={shot.why} out={out} outTone={shot.hit ? (ko ? (shot.hit.side === 'foe' ? 'good' : 'bad') : hitTone(shot.hit)) : ''} extra={track}
        label={`${shot.turn ? `${t('battle.turnName', { n: nOf(shot.turn) })}: ` : ''}${t(shot.actor === 'me' ? 'pt.stripMe' : 'pt.stripFoe')}, ${shot.line}`} />
    );
  };
  // Le righe senza vita che cambia: il risultato come etichetta (si protegge, dorme, scottato...)
  const resultOf = (shot: Shot) => {
    const e = shot.event;
    if (e.kind === 'protect') return <Res tone="good">{t('pt.guarded')}</Res>;
    if (e.kind === 'sleep') return <Res tone="warn">{t('pt.sleep')}</Res>;
    if (e.kind === 'fail') return <Res>{t('pt.miss')}</Res>;
    if (e.kind === 'status' && e.status !== 'seed') return <Res tone={e.side === 'me' ? 'good' : 'warn'}>{t(`battle.res.${e.status}`)}</Res>;
    return null;
  };
  // I capitoli: chi entra, come finisce (e con quanta vita, chi la chiude)
  const chapters = steps.map((step, k) => ({ k, step, rows: shots.map((shot, i) => ({ shot, i })).filter(r => r.shot.step === k) }));
  // Le pagine: per ogni passo l'entrata e poi un turno per pagina
  const pages = chapters.flatMap(({ k, rows }) => turnsOf(rows).map(g => ({ k, ...g }))).map((pg, n) => ({ ...pg, n }));
  const page = pages.find(pg => pg.rows.some(r => r.i === at)) ?? pages[0];
  // I turni di fila lungo tutta la strada, come in una lotta vera (2026-12-05, utente): T1, T2, T3… anche se cambia il membro
  const turnNo = new Map<ShotTurn, number>();
  for (const pg of pages) if (pg.turn) turnNo.set(pg.turn, turnNo.size + 1);
  const nOf = (turn: ShotTurn) => turnNo.get(turn) ?? turn.n;
  const lastMe = (k: number) => [...shots].reverse().find(x => x.step === k)?.meHp ?? steps[k].hp;
  const endOf = (k: number) => {
    const st = steps[k];
    if (st.result === 'closes' && st.hp <= 0) return t('battle.fallsWith');
    if (st.result === 'closes' || st.result === 'stops') return t('battle.left', { hp: pct(lastMe(k)) });
    return '';
  };

  // Il badge della Velocità sotto i due sprite (come nella Matchup): chi muove prima nel turno della pagina
  const speedBadge = (side: 'me' | 'foe') => {
    const tt = page.turn;
    if (!tt || tt.a <= 0) return null;
    const value = tt.first === side ? tt.a : tt.b;
    const tie = tt.why === 'speed' && tt.a === tt.b;
    const place = t(tie ? 'editor.duelSpeedEven' : tt.first === side ? 'editor.duelSpeedFirst' : 'editor.duelSpeedSecond');
    // Il perché, non solo il badge ripetuto (critique 2026-12-15): l'altro con la sua Velocità, o la priorità di chi la usa
    const first = tt.first === side;
    const other = side === 'me' ? threatName : nameOf(page.k);
    const why = tt.why === 'speed' ? t('battle.spd.vs', { name: other, n: first ? tt.b : tt.a })
      : tt.why === 'priority' || tt.why === 'prankster' ? t(`battle.spd.why.${tt.why}.${first ? 'me' : 'other'}`, { name: other }) : '';
    const tip = `${t(tie ? 'battle.spd.tie' : first ? 'battle.spd.first' : 'battle.spd.second', { n: value })}${why ? ` · ${why}` : ''}`;
    return <SpeedBadge place={place} tone={tie ? 'tie' : tt.first === side ? 'first' : 'second'} value={value} tip={tip} />;
  };

  // Sul telefono la striscia al posto del campo: il numero sopra la piastra di chi prende il colpo
  const stripPop = (side: 'me' | 'foe') => (s.hit?.side === side ? { text: s.hit.text, tone: s.hit.text === 'KO' ? 'ko' : hitTone(s.hit) } : null);

  // ===== La fine, come nel doppio (critique 2026-12-15): sotto l'ultimo turno com'è finita, chi la chiude, chi dei tuoi cade =====
  const last = steps[steps.length - 1];
  const fallen = steps.flatMap((st, k) => (st.result === 'ko' || (k === steps.length - 1 && st.result === 'closes' && st.hp <= 0) ? [nameOf(k)] : []));
  const falls = fallen.length ? t(fallen.length > 1 ? 'pt.fallMany' : 'pt.falls', { names: fallen.join(` ${t('pt.and')} `) }) : t('pt.noneFalls');
  const fin = last.result === 'closes'
    ? { head: t('pt.stopped', { n: turnNo.size }), line: `${t('pt.closes', { name: nameOf(steps.length - 1) })} · ${falls}`, tone: 'good' as const }
    : last.result === 'stops' ? { head: t('pt.held'), line: falls, tone: 'warn' as const } : { head: t('pt.notStopped'), line: falls, tone: 'bad' as const };

  return (
    <div className="ts" onKeyDown={onKey}>
      {phone ? (
        <BattleStrip label={t('battle.field', { me: nameOf(s.step), foe: threatName })}>
          {/* Come il doppio (critique 2026-12-15): il meta sopra, tu sotto */}
          <StripLabel left={t('pt.stripFoe')} right={<FieldTags field={conditions} />} />
          <StripPlate wide side="foe" mon={mon(threat.species, 40)} name={threatName} before={foeBefore} now={s.foeHp} act={s.actor === 'foe'} pop={stripPop('foe')} speed={speedBadge('foe')} />
          <StripLabel left={t('pt.stripMe')} />
          <StripPlate wide side="me" mon={nameless(s.step) ? <span className="bt-anon">?</span> : mon(steps[s.step].species, 40)} name={nameOf(s.step)}
            before={meBefore} now={s.meHp} act={s.actor === 'me'} pop={stripPop('me')} speed={speedBadge('me')} />
        </BattleStrip>
      ) : (
        <BattleField field={conditions} className="ts-field" label={t('battle.field', { me: nameOf(s.step), foe: threatName })}>
          {/* Come i giochi e come il doppio (2026-12-15, utente): in alto a sinistra la vita della minaccia (sotto, il meteo), in
              alto a destra la minaccia; in basso a sinistra il tuo di spalle, in basso a destra la tua vita */}
          <div className="ts-cfoe">
            <span className="ts-pfoe" aria-hidden="true"><HpPlate name={threatName} before={foeBefore} now={s.foeHp} /></span>
            <FieldTags field={conditions} />
          </div>
          <span className={`bf-mon ts-me${s.meHp <= KO ? ' down' : ''}`} aria-hidden="true">
            <span className="bf-img">
              {nameless(s.step) ? <span className="bt-anon ts-anon">?</span> : <FieldMon species={steps[s.step].species} setOf={setOf} back size={180} tip={setTip.bind} />}
              {speedBadge('me')}
              {s.hit?.side === 'me' && hitMark}
            </span>
          </span>
          <span className={`bf-mon foe ts-foe${s.foeHp <= KO ? ' down' : ''}`} aria-hidden="true">
            <span className="bf-img">
              {mon(threat.species, 132)}
              {speedBadge('foe')}
              {s.hit?.side === 'foe' && hitMark}
            </span>
          </span>
          <span className="ts-pme" aria-hidden="true"><HpPlate name={nameOf(s.step)} before={meBefore} now={s.meHp} extra={stepDots} /></span>
        </BattleField>
      )}
      {/* Sotto il campo la barra del doppio (2026-12-15, utente): le linguette per membro (come prima) a sinistra, ◀ ▶ a destra.
          Il racconto è a pagine, una per turno: si vede il turno del colpo scelto */}
      <TurnBar at={at} count={shots.length} go={go} turn={page.turn ? nOf(page.turn) : null} n={page.rows.findIndex(r => r.i === at) + 1} of={page.rows.length}
        tabs={chapters.map(({ k }) => (
          <span key={k} className="ts-pg-step">
            <span className="ts-pg-who" aria-hidden="true">{nameless(k) ? <span className="bt-anon">?</span> : mon(steps[k].species, 28, false)}</span>
            <span className="ts-seg">
              {pages.filter(pg => pg.k === k).map(pg => (
                <button key={pg.n} type="button" aria-current={pg.n === page.n ? 'step' : undefined} className={`ts-pg${pg.n === page.n ? ' on' : ''}`} onClick={() => go(pg.rows[0].i)}>
                  {pg.turn ? t('battle.turn', { n: nOf(pg.turn) }) : t('battle.entryShort')}
                </button>
              ))}
            </span>
          </span>
        ))} />
      <div ref={list} className="ts-story">
        <div className="ts-ch-head">
          <span className="ts-ch-n">{page.k + 1}</span>
          <b>{nameOf(page.k)}</b>
          <span className={`ts-ch-out r-${steps[page.k].result}`}>{t(`meta.result.${steps[page.k].result}`)}</span>
          {chapter(page.k).tag?.(null)}
          <span className="ts-ch-rule" aria-hidden="true" />
          {endOf(page.k) && <span className="ts-ch-end">{endOf(page.k)}</span>}
        </div>
        {/* La testa del turno col perché muove prima; l'entrata senza testa (la dice la linguetta) */}
        <TurnBox entry={!page.turn} head={page.turn ? t('battle.turnName', { n: nOf(page.turn) }) : undefined}
>
          {page.rows.map(({ shot, i }) => beat(shot, i))}
        </TurnBox>
        {page.n === pages.length - 1 && <TurnEnd tone={fin.tone} head={fin.head} line={fin.line} />}
      </div>
      {setTip.tip}
    </div>
  );
}

/** I colpi di un passo divisi per turno: prima l'entrata (rocce, prima del turno 1), poi un gruppo per turno. */
function turnsOf<R extends { shot: Shot }>(rows: R[]): { turn: ShotTurn | null; rows: R[] }[] {
  const groups: { turn: ShotTurn | null; rows: R[] }[] = [];
  for (const row of rows) {
    if (row.shot.turn || !groups.length) groups.push({ turn: row.shot.turn, rows: [row] });
    else groups[groups.length - 1].rows.push(row);
  }
  return groups;
}

