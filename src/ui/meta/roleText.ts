import { chipHelps, LOST_FREE, type BreakRow, type BreakStep, type MemberRole, type MemberRoleRow } from '../../engine/breakthrough';
import { formatNumber, type Lang } from '../../i18n';
import type { T } from '../AreaDetail';
import { threatBand } from './metaBands';
import { hint } from '../MoveTip';

/** Sotto il 5% di vita tolta la minaccia non perde niente che conti: "non le toglie vita". */
const DEALT_MIN = 0.05;

const pct = (fraction: number) => Math.round(Math.max(0, Math.min(1, fraction)) * 100);

/**
 * L'italiano elide l'articolo davanti ai numeri che cominciano per vocale: "all'1%", "l'8%", "l'11%", "l'83%" (in
 * inglese le righe non hanno "al"/"il" davanti a un numero: non cambia niente). Anche le carte della giocata: "gli resta l'83%".
 */
export const elide = (text: string) => text.replace(/\b(al|il) (\d+)%/g, (match, art: string, n: string) => {
  const v = Number(n);
  const vowel = v === 1 || v === 8 || v === 11 || (v >= 80 && v <= 89);
  return vowel ? `${art === 'al' ? 'all' : 'l'}'${n}%` : match;
});

/** I nomi in fila: "A", "A e B", "A, B e C". */
const names = (list: string[], t: T) => (list.length < 2 ? list.join('')
  : t('meta.listAnd', { list: list.slice(0, -1).join(', '), last: list[list.length - 1] }));

/** Quanto le toglie da solo, nel migliore dei due modi (lo stesso numero della riga "cade, ma le toglie"). */
const dealtOf = (row: MemberRoleRow) => Math.max(row.facts.onHit.dealt, row.facts.free.dealt);

/**
 * La riga che spiega il ruolo di un membro contro una minaccia (tessere della scheda Meta), dai numeri dello scambio da
 * solo. `steps`: la giocata della minaccia; con questa "Nella giocata" nomina solo chi è caduto prima di lui (chi l'ha
 * indebolita), non chi ha portato il campo. Senza, nomina tutti quelli di `after`.
 */
export function roleLine(row: MemberRoleRow, t: T, steps?: BreakStep[], anon = false): string {
  const { onHit, free, faster, priority } = row.facts;
  let line: string;
  switch (row.role) {
    case 'counter': line = t('meta.line.beats', { hp: pct(onHit.hp) }); break;
    case 'wall':
      line = onHit.dies ? t('meta.line.wallFree')
        : onHit.dealt < DEALT_MIN ? t('meta.line.wallSoft') : t('meta.line.wall', { dealt: pct(onHit.dealt) });
      break;
    // Più veloce, o con la priorità se non lo è; né l'uno né l'altro (la manda KO prima che lei colpisca per altre vie): neutra
    case 'revenge': line = t(faster ? 'meta.line.revenge' : priority ? 'meta.line.revengePriority' : 'meta.line.revengeClean'); break;
    case 'check':
      // Destiny Bond (2026-12-03): la batte solo cadendo con lei
      line = !onHit.dies && onHit.kills ? t('meta.line.beats', { hp: pct(onHit.hp) })
        : !free.dies && free.kills ? t('meta.line.checkFree', { hp: pct(free.hp) }) : t('meta.line.bond');
      break;
    // Chip damage: da solo va KO come chi è da non mandare; la riga in più (sotto) dice che nella giocata la indebolisce
    case 'chip':
    case 'avoid': {
      const dealt = Math.max(onHit.dealt, free.dealt);
      line = dealt < DEALT_MIN ? t('meta.line.avoid') : t('meta.line.avoidDealt', { dealt: pct(dealt) });
      break;
    }
    case 'inPlay': {
      const result = row.step?.result ?? 'closes';
      // Chi porta il campo non la indebolisce dopo nessuno: lo dice e basta
      if (result === 'sets' || result === 'ko') return elide(t('meta.line.inPlayAlone', { result: t('meta.result.sets') }));
      // Chi esce col pivot fa entrare il compagno: lo dice e basta
      if (result === 'pivot') return elide(t('meta.line.inPlayAlone', { result: t('meta.result.pivot') }));
      const verb = t(`meta.result.${result}`);
      const fallen = steps ? row.after.filter(name => steps.some(s => s.species === name && s.result === 'ko')) : row.after;
      line = !fallen.length ? t('meta.line.inPlayAlone', { result: verb })
        : t(fallen.length > 1 ? 'meta.line.inPlayMany' : 'meta.line.inPlay', { result: verb, after: names(fallen, t) });
      break;
    }
  }
  // Chi nella giocata cade: perché c'è, se le toglie vita o se porta il campo
  // `anon`: è il sacrificio senza nome (anonSacrifice), chiunque poteva cadere al suo posto: niente "entra per indebolirla"
  if (row.step?.result === 'ko' && row.role !== 'inPlay' && !anon) {
    if (row.step.carrier) line += ` · ${t('meta.line.carries')}`;
    else if (dealtOf(row) >= DEALT_MIN) line += ` · ${t('meta.line.weakens')}`;
  }
  return elide(line);
}

/**
 * Il sacrificio senza nome (2026-12-01, utente): il primo passo cade entrando sotto il colpo (non porta il campo) e chi
 * viene dopo la chiude anche contro la minaccia intatta, entrando gratis. Allora poteva cadere chiunque: la carta non
 * nomina nessuno. Se chi viene dopo da solo non la chiude, serve proprio il danno di chi cade e il nome resta.
 */
export function anonSacrifice(steps: BreakStep[], roles: MemberRoleRow[] | null): boolean {
  if (!roles || steps.length < 2) return false;
  const [first, next] = steps;
  // Il sacrificio è già in campo (dal 2026-12-01) o, nelle giocate vecchie, entra sotto il colpo
  if (first.result !== 'ko' || (first.entry !== 'hit' && first.entry !== 'front') || first.carrier) return false;
  const closer = roles.find(r => r.species === next.species);
  const free = closer?.facts.free;
  // Il danno di chi cade serve a chi viene dopo (Chip damage, 2026-12-01): allora ha il suo nome
  // Anche chi viene dopo e la porta giù con Destiny Bond: ce la fa da solo
  return !!free && free.kills && !chipHelps(first, next, closer);
}

/**
 * Il ruolo nella giocata mostrata (la migliore o la strada di un membro): chi da solo è da non mandare ma lì cade e il suo
 * danno serve a chi viene subito dopo è Chip damage (2026-12-01, utente); gli altri ruoli restano quelli da solo.
 */
export function roleIn(member: MemberRoleRow, steps: BreakStep[], roles: MemberRoleRow[]): MemberRole {
  // Chi nel piano cade non è Check o Counter lì, anche se da solo (entrando gratis) la batterebbe (2026-12-02, utente:
  // "Vince da solo" accanto a "Cade" non si capisce): è Chip damage se il suo danno serve, se no un sacrificio
  const at = steps.findIndex(s => s.species === member.species && s.result === 'ko');
  if (at < 0 && member.role !== 'avoid' && member.role !== 'chip') return member.role;
  const next = at >= 0 ? steps[at + 1] : undefined;
  return at >= 0 && chipHelps(steps[at], next, roles.find(r => r.species === next?.species)) ? 'chip' : 'avoid';
}

/** Il nome del ruolo (Counter, Muro, Revenge, Check, "non mandarlo", "In coppia", "Chip damage", Pivot; checkRevenge si chiama Revenge). */
export const roleName = (role: MemberRoleRow['role'] | 'pivot' | 'checkRevenge', t: T): string => t(`meta.role.${role}`);
/** Il fumetto dei ruoli dal nome meno chiaro (Logoramento, In coppia): una frase semplice su cosa fa; gli altri niente. */
export const roleHint = (role: string | null | undefined, t: T) => (role === 'chip' || role === 'inPlay' ? hint(t(`meta.hint.${role}`)) : {});

/** Come threatCost, ma corta per la riga del piano: "perdi 1 membro", "perdi 1,1 membri", "non perdi nessuno". */
export function threatCostShort(row: Pick<BreakRow, 'lost'>, t: T, lang: Lang): string {
  if (row.lost <= LOST_FREE) return t('meta.free');
  const round = Math.round(row.lost * 10) / 10;
  if (round === 1) return t('meta.loseOne');
  return t('meta.lose', { n: Number.isInteger(round) ? formatNumber(lang, round, 0) : formatNumber(lang, round, 1) });
}

/** I nomi di chi cade nel piano (chi la chiude con Destiny Bond compreso), "un membro qualsiasi" per il passo senza nome. */
export function lostNames(steps: Pick<BreakStep, 'species' | 'result' | 'anon' | 'hp'>[], anon: boolean, t: T): string[] {
  return steps.flatMap((s, k) => (s.result !== 'ko' && !(s.result === 'closes' && s.hp <= 0) ? [] : [(anon && k === 0) || s.anon ? t('meta.loseAnyName') : s.species]));
}

/**
 * Chi perdi per fermarla, coi nomi (2026-12-03, critique: "Perdi 1 membro · Iron Valiant al 97%" sembrava dire che
 * cadeva Iron Valiant): "Perdi Kingambit", "Perdi Toxapex e Kingambit", "Perdi un membro qualsiasi"; senza nessuno che
 * cade "Non perdi nessuno". `anon`: il primo passo è un membro qualsiasi.
 */
export function lostWho(steps: Pick<BreakStep, 'species' | 'result' | 'anon' | 'hp'>[], lost: number, anon: boolean, t: T, lang: Lang): string {
  if (lost <= LOST_FREE) return t('meta.free');
  const names = lostNames(steps, anon, t);
  if (!names.length) return threatCostShort({ lost }, t, lang);
  return t('meta.loseWho', { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(names) });
}

/** Chi la chiude e con quanta vita: "Iron Valiant la chiude al 97%" ("la ferma" se la blocca). */
export function closerWho(step: Pick<BreakStep, 'species' | 'result' | 'hp'> | undefined, t: T): string {
  if (!step || (step.result !== 'closes' && step.result !== 'stops')) return '';
  if (step.result === 'closes' && step.hp <= 0) return t('meta.closerFalls', { name: step.species });
  return t(step.result === 'stops' ? 'meta.stopperLeft' : 'meta.closerLeft', { name: step.species, hp: Math.round(step.hp * 100) });
}

/**
 * Quanti membri perdi per fermarla: "non perdi nessuno" fino alla franchigia, "per fermarla perdi 1 membro", "… 2 membri",
 * "… 1,3 membri" (un numero tondo senza ",0").
 */
export function threatCost(row: Pick<BreakRow, 'lost'>, t: T, lang: Lang): string {
  if (row.lost <= LOST_FREE) return t('meta.free');
  const round = Math.round(row.lost * 10) / 10;
  if (round === 1) return t('meta.costOne');
  return t('meta.cost', { n: Number.isInteger(round) ? formatNumber(lang, round, 0) : formatNumber(lang, round, 1) });
}

/** Quanti membri perdi, cortissimo (le carte delle altre strade): "perdi 0", "perdi 1", "perdi 1,3". */
export function lostTiny(lost: number, t: T, lang: Lang): string {
  const round = lost <= LOST_FREE ? 0 : Math.round(lost * 10) / 10;
  return t('meta.lostTiny', { n: Number.isInteger(round) ? formatNumber(lang, round, 0) : formatNumber(lang, round, 1) });
}

/**
 * La parola accanto al punteggio (lista delle minacce, verdetto): la fascia della scheda Generale, un solo vocabolario
 * (2026-12-03, utente). "Facile", "Difficile", "Senza risposta"; le gestibili senza parola (testo vuoto, tono null).
 */
export function threatLevel(row: Pick<BreakRow, 'score' | 'lost'>, t: T, _lang?: Lang): { text: string; tone: 'good' | 'warn' | 'bad' | null } {
  const band = threatBand(row);
  return band === 'easy' ? { text: t('meta.level.free'), tone: 'good' }
    : band === 'hard' ? { text: t('meta.level.hard'), tone: 'warn' }
    : band === 'none' ? { text: t('meta.level.none'), tone: 'bad' }
    : { text: '', tone: null };
}

/** La prima lettera maiuscola (2026-12-02, utente: le frasi che stanno da sole non cominciano in minuscolo). */
export const cap = (text: string): string => (text ? text[0].toLocaleUpperCase() + text.slice(1) : text);
