import type { Archetype } from './archetype';
import type { SubRole } from './subRoles';
import type { FormatRules } from './formatRules';

type TypeRule = FormatRules['typeRule'];

/** Livello di un sotto-ruolo per l'archetipo: essenziale e importante (solo malus, di peso diverso), minore (nella lista, senza punti), ignorato. */
export type Level = 'essential' | 'important' | 'minor' | 'ignored';
/**
 * Una voce della tabella: un sotto-ruolo, o un gruppo di attaccanti: "anySweeper" = uno sweeper fisico o speciale,
 * "anyBreaker" = un wallbreaker fisico o speciale, "anyPhysical" / "anySpecial" = un attaccante da quel lato (sweeper,
 * wallbreaker, o chi ha almeno 2 attacchi di quel lato con Offesa almeno 40: physicalAttacker / specialAttacker),
 * "sweeperOrBreaker" = uno sweeper o un wallbreaker, fisico o speciale (il Balance ne chiede uno dei due),
 * "anyAttacker" = un attaccante fisico o speciale, "secondAttacker" = un secondo membro, diverso, che attacca anche lui
 * (fisico o speciale: il suo valore è il secondo migliore del team, needs.ts).
 * Doppio: "secondProtect" = almeno due membri con Protect o simili;
 * "secondFirstStrike" = almeno due membri con Fake Out o un attacco con priorità.
 */
type GroupKey = 'anySweeper' | 'anyBreaker' | 'sweeperOrBreaker' | 'anyPhysical' | 'anySpecial' | 'anyAttacker' | 'secondAttacker'
  | 'secondProtect' | 'secondFirstStrike';
const ATTACKERS: SubRole[] = ['physicalSweeper', 'specialSweeper', 'physicalBreaker', 'specialBreaker', 'physicalAttacker', 'specialAttacker'];
export type LevelKey = SubRole | GroupKey;
/** I sotto-ruoli dietro ogni gruppo (scritti per esteso: subRoles.ts è in un ciclo di import). */
export const GROUP_ROLES: Record<GroupKey, SubRole[]> = {
  anySweeper: ['physicalSweeper', 'specialSweeper'],
  anyBreaker: ['physicalBreaker', 'specialBreaker'],
  sweeperOrBreaker: ['physicalSweeper', 'specialSweeper', 'physicalBreaker', 'specialBreaker'],
  // Gli attaccanti di un lato per ultimi: a pari valore la fonte mostrata resta quella dello sweeper o del breaker
  anyPhysical: ['physicalSweeper', 'physicalBreaker', 'physicalAttacker'],
  anySpecial: ['specialSweeper', 'specialBreaker', 'specialAttacker'],
  anyAttacker: ATTACKERS,
  secondAttacker: ATTACKERS,
  secondProtect: ['protect'],
  secondFirstStrike: ['firstStrike'],
};
/** Voci che chiedono due membri diversi: il valore di team è il secondo migliore (needs.ts). */
export const SECOND_KEYS = new Set<LevelKey>(['secondAttacker', 'secondProtect', 'secondFirstStrike']);
export const isGroupKey = (key: LevelKey): key is GroupKey => key in GROUP_ROLES;

/**
 * Tutte le voci della tabella, nell'ordine della specifica: prima il gruppo degli attaccanti, poi le famiglie (FAMILIES).
 * Scritte per esteso: subRoles.ts è in un ciclo di import e qui servono già al caricamento del modulo.
 */
export const LEVEL_KEYS: LevelKey[] = [
  'anySweeper', 'anyBreaker', 'sweeperOrBreaker', 'anyPhysical', 'anySpecial', 'anyAttacker', 'secondAttacker', 'secondProtect', 'physicalSweeper', 'specialSweeper', 'physicalBreaker', 'specialBreaker',
  'physicalWall', 'specialWall', 'spread', 'fakeOut', 'recovery',
  'support', 'removal', 'screens', 'speedControl', 'phazer', 'redirector',
  'hazards', 'pivot', 'dot', 'disruptor', 'itemRemoval', 'secondFirstStrike',
];

/**
 * Interruttore: i sotto-ruoli misurati anche da altre aree (Attacco, muri, Recupero) contano anche nei Ruoli.
 * Spento, le loro voci minori diventano ignorate e il Recupero conta solo dove è essenziale (Balance, semi-stall, stall).
 * Spento per scelta (utente, 2026-10-25): un effetto, un posto; distacco torneo − medio 7,7 → 8,4, replay nel rumore.
 * Non va cambiato a runtime nell'interfaccia (le cache non dipendono da lui): solo test e bench.
 */
let ROLES_COUNT_MEASURED = false;
/** Per test e bench. */
export function setRolesCountMeasured(v: boolean): void {
  ROLES_COUNT_MEASURED = v;
}

const E = 'essential' as const, I = 'important' as const, M = 'minor' as const, X = 'ignored' as const;
/**
 * Colonne della tabella della specifica: HO, BO, Balance, Semi-stall, Stall.
 * Calibrazione (Task 9): pivot minore in HO (i team HO da torneo spesso hanno lead con hazard e sweeper, senza pivot).
 * Il vecchio gruppo "fieldSetup" del 2026-10-24 non c'è più; dal 2026-11-02 i Ruoli sono una lista con malus e bonus (rolesArea.ts).
 */
/**
 * Tabella 2026-11-01 (sera), dal censimento dei team da torneo del banco: 422 di Natdex OU (HO 39, BO 201, Balance 138,
 * Semi-stall 40, Stall 4) e, per lo Stall, i 6 di tutti i formati. Per ogni voce si conta la quota di team del tipo
 * con almeno un membro che la porta (valore ≥ 0,5). Regola unica (utente): essenziale dal 95%, importante dal 70%,
 * minore dal 30%, sotto ignorato. Due eccezioni fisse: le quattro righe singole degli attaccanti e i muri col Recupero
 * non vanno mai oltre il minore (li misurano già Offesa e Difesa; contano i gruppi degli attaccanti), tranne i muri e
 * il Recupero essenziali dove stanno sopra il 95% (Balance, Semi-stall, Stall).
 * Prove sul banco (scripts/bench-levels-spike.ts, cancellato prima del merge): Hazard essenziale con soglia 90 faceva
 * crollare gli HO da torneo sotto la ladder (Ruoli 53 contro 70); muri e Recupero importanti nel BO allagavano la base
 * (la base media saliva a 83–90, vicina alla buona); nessun peso doppio (utente). Basi buona / media / scarsa (Ruoli):
 * HO 74 / 44 / 32, BO 93 / 76 / 51, Balance 89 / 89 / 65, Semi-stall 90 / 90 / 52, Stall 94 / 94 / 47.
 * Quote (Natdex OU) dietro i livelli, per colonna:
 *   HO: gruppi 100 / 100 / 100 / 100; Hazard 92, Controllo 82, Pivot 74; Muri 59 / 36, Recupero 62, Rimozione 69.
 *   BO: gruppi 100 / 100 / 97 / 95; Hazard 90, Controllo 86, Pivot 80, Rimozione 73; Muri 94 / 83, Recupero 83, DoT 34.
 *   Balance: gruppi 100 / 100 / 96 / 91; Muri 100 / 98, Recupero 100, Hazard 99; Pivot 93, Controllo 83, Rimozione 78;
 *     DoT 55, Anti-setup 41.
 *   Semi-stall: Muri 100 / 100, Recupero 100, Hazard 100; Rimozione 90, Controllo 88, DoT 83, Anti-setup 78, Pivot 73,
 *     gruppi 85 / 80 / 83 / 68; Cleric 35.
 *   Stall (6 team): Muri, Recupero, Hazard, Cleric, DoT, Anti-setup 100; Controllo 83; Rimozione 67; gruppi e Pivot 17.
 * 2026-11-03 (test dei pesi): Pivot e Rimozione Strumenti scendono a minori ovunque. Il censimento su tutti i formati
 * dice che non distinguono: il Pivot manca al 47% degli HO da torneo e solo al 17% di quelli del ladder (nel semi-stall
 * 39% contro 10%), Knock Off manca al 30% dei BO da torneo e al 33% del ladder. Costavano 2 punti a team da torneo
 * senza separare; come minori danno +1 a chi li ha. Hazard, Rimozione e l'attaccante fisico del semi-stall separano e restano.
 */
/*
 * 2026-11-11 (utente): gli attaccanti per lato restano in HO e BO (essenziali tutti e due: un team di un solo lato si
 * ferma su un muro); nel Balance fisico e speciale importanti alla pari (prima fisico essenziale e speciale importante);
 * nel Semi-stall un attaccante qualunque importante e un secondo minore (prima fisico importante e speciale minore, solo
 * per la soglia: 83% contro 68% dei team da torneo); nello Stall tutti gli attaccanti minori (prima ignorati, e in
 * National Dex OU quelli del Semi-stall).
 * 2026-11-13 (utente): nel Balance basta uno Sweeper o un Wallbreaker (essenziale uno dei due, come fisico o speciale):
 * un Balance pesante vince coi suoi setup (Dragon Dance, Calm Mind) e prendeva −4 per "senza Wallbreaker". Nel
 * Semi-stall Sweeper e Wallbreaker diventano minori (+1 se ci sono, niente malus se mancano): uno stall con un muro che
 * attacca è letto Semi-stall e pagava ruoli che non gli servono.
 */
/*
 * 2026-11-21 (utente): i minori non danno più punti, né nel singolo né in doppio (rolesArea.ts): le righe "minore" dicono
 * solo quali voci compaiono nella lista dei Ruoli del tipo di team. I "+1" nelle note sopra raccontano com'era.
 */
/*
 * 2026-11-29 (utente, sui 205 team da torneo di National Dex OU): nel Bulky Offense gli Hazard e il Controllo Hazard
 * diventano essenziali, i due muri e il Recupero importanti (li portano il 99%, 96%, 98%, 94% e 97% dei 90 Bulky Offense
 * da torneo; ai team rovinati mancano nel 9–36% dei casi). I due muri hanno lo stesso livello (utente: non si dividono);
 * importanti e non essenziali perché nell'Hyper Offense non contano: da essenziali il voto saltava fino a 8 punti
 * passando da un tipo all'altro (una mossa di recupero in più o in meno), così al massimo 4.
 * Pivot e Rimozione Strumenti restano minori: da importanti toglievano punti a un team da torneo su sei senza
 * migliorare l'ordine; per il Pivot c'è già il bonus.
 */
const ROWS: [LevelKey, Level, Level, Level, Level, Level][] = [
  // Attaccanti: i gruppi (le righe singole restano minori o ignorate)
  ['anySweeper', E, E, X, M, M],
  ['anyBreaker', E, E, X, M, M],
  ['sweeperOrBreaker', X, X, E, X, X],
  ['anyPhysical', E, E, I, X, X],
  ['anySpecial', E, E, I, X, X],
  ['anyAttacker', X, X, X, I, M],
  ['secondAttacker', X, X, X, M, M],
  ['physicalSweeper', M, M, M, M, M],
  ['specialSweeper', M, M, M, M, M],
  ['physicalBreaker', M, M, M, M, M],
  ['specialBreaker', M, M, M, M, M],
  // Difensori
  ['physicalWall', M, I, E, E, E],
  ['specialWall', M, I, E, E, E],
  // Bulky Offense: non più chiesto dal 2026-12-24 (utente): vince scambiando colpi, e senza la voce il voto distingue i team
  // veri un po' meglio (mancava al 3,3% dei Bulky Offense da torneo, al 5–6% dei medi e scarsi, all'1,9% dei mescolati)
  ['recovery', M, M, E, E, E],
  // Support
  ['support', X, X, X, M, E],
  // Hyper Offense: tolto il 2026-12-23 (utente): gioca veloce e può farne a meno, e senza la voce il voto distingue i team veri quasi uguale (81,5% → 81,3%)
  // Balance: essenziale dal 2026-12-23 (utente): manca al 2% dei team da torneo e al 16% di quelli peggiorati o mescolati
  ['removal', X, E, E, I, I],
  // Screens minori ovunque (utente 2026-11-08): un lavoro vero, +1 a chi li ha; le partite non dicono di più (vince ~48%)
  ['screens', M, M, M, M, M],
  ['speedControl', X, X, X, X, X],
  ['phazer', X, X, M, I, E],
  // Utility
  ['hazards', I, E, E, E, E],
  ['pivot', M, M, M, M, X],
  ['dot', X, M, M, I, E],
  // Disruptor minore ovunque (utente 2026-11-20), anche dove i team da torneo di Natdex OU lo usano sotto il 30%
  // (paralisi, sonno, Taunt, Encore: HO 60%, BO 43%, Balance 37%, Semi-stall 15%, Stall 0% di 5): solo +1, mai un malus
  ['disruptor', M, M, M, M, M],
  ['itemRemoval', M, M, M, M, M],
];
const COLUMNS: Archetype[] = ['hyperOffense', 'bulkyOffense', 'balance', 'semiStall', 'stall'];

/**
 * La colonna del doppio (tipo unico): dal 2026-12-23 (utente) tutti minori, cioè nessun malus e nessuna sezione Ruoli
 * (judgesRoles, formatRules.ts). Servono solo al Coaching e ai punteggi dei candidati. Sui 128 team certi di Gen 9 Doubles
 * OU nessun ruolo distingueva abbastanza: Attaccante 100% e Muro 98% come nei team peggiorati, mossa a più bersagli 100%
 * contro 96–98%, due Protect 97% contro 94–95%, Fake Out mancava al 29%. Senza ruoli il voto distingue uguale (76,9 → 76,6%).
 */
const DOUBLES_LEVELS: Partial<Record<LevelKey, Level>> = {
  secondProtect: M, spread: M, fakeOut: M, redirector: M, pivot: M, hazards: M, support: M, secondFirstStrike: M,
};

/** Livelli per archetipo (bozza della specifica; le voci ignorate sono omesse). */
export const ROLE_LEVELS: Record<Archetype, Partial<Record<LevelKey, Level>>> = {
  ...Object.fromEntries(
    COLUMNS.map((archetype, c) => [archetype, Object.fromEntries(
      ROWS.filter(row => row[c + 1] !== X).map(row => [row[0], row[c + 1]]),
    )]),
  ),
  doubles: DOUBLES_LEVELS,
} as Record<Archetype, Partial<Record<LevelKey, Level>>>;

/** Righe toccate dall'interruttore: Attacco e muri (il gruppo degli attaccanti resta). */
const SWITCHED = new Set<LevelKey>(['physicalSweeper', 'specialSweeper', 'physicalBreaker', 'specialBreaker', 'physicalWall', 'specialWall']);

/**
 * Il tipo di team di cui si chiedono i ruoli. In National Dex OU (regola 'recoverySpeed') lo Stall chiede quelli del
 * Semi-stall, tranne gli attaccanti che prende dalla sua colonna (levelFor, 2026-11-11). Prima, dal 2026-11-08, tutti:
 * i due tipi hanno già gli stessi pesi, e il salto fra loro veniva tutto dai ruoli (il Semi-stall
 * chiede Sweeper, Wallbreaker e Attaccante fisico come importanti). Una mossa d'attacco al posto di un recupero toglieva
 * fino a 8 punti (Mega Sableye Recover → Foul Play 77 → 69); così 4 al massimo. I team Stall perdono in media 2,6 punti,
 * in linea con le partite vere (lo Stall vince il 32,5%, il peggiore); il resto del banco e le partite non cambiano.
 */
export const rolesTypeOf = (archetype: Archetype, typeRule?: TypeRule): Archetype =>
  typeRule === 'recoverySpeed' && archetype === 'stall' ? 'semiStall' : archetype;

/** Le voci degli attaccanti: in National Dex OU lo Stall le prende dalla sua colonna (tutte minori), il resto dal Semi-stall. */
const ATTACK_ROWS = new Set<LevelKey>(['anySweeper', 'anyBreaker', 'sweeperOrBreaker', 'anyPhysical', 'anySpecial', 'anyAttacker', 'secondAttacker', ...ATTACKERS]);

/** Livello della voce per il tipo di team nel formato: rolesTypeOf, tranne gli attaccanti dello Stall (2026-11-11). */
export const levelFor = (archetype: Archetype, key: LevelKey, typeRule?: TypeRule): Level =>
  levelOf(archetype === 'stall' && ATTACK_ROWS.has(key) ? 'stall' : rolesTypeOf(archetype, typeRule), key);

/** Le voci che esistono solo in doppio: nel singolo non compaiono da nessuna parte (né fra quelle che "non contano"). */
const DOUBLES_ONLY = new Set<LevelKey>(['secondProtect', 'spread', 'fakeOut', 'redirector', 'secondFirstStrike']);

/**
 * Le voci da mostrare nel formato (schede, guide): in doppio solo quelle della sua colonna, nel singolo tutte le altre.
 * Il motore usa sempre LEVEL_KEYS (le voci dell'altro formato sono ignorate); questo elenco serve a non mostrarle.
 */
export const levelKeysFor = (typeRule?: TypeRule): LevelKey[] =>
  (typeRule === 'oneType' ? LEVEL_KEYS.filter(key => DOUBLES_LEVELS[key]) : LEVEL_KEYS.filter(key => !DOUBLES_ONLY.has(key)));

/** Livello della voce per l'archetipo, con l'interruttore applicato. */
export function levelOf(archetype: Archetype, key: LevelKey): Level {
  const level = ROLE_LEVELS[archetype][key] ?? 'ignored';
  // L'interruttore riguarda le colonne del singolo: quella del doppio resta com'è
  if (ROLES_COUNT_MEASURED || archetype === 'doubles') return level;
  // Il ruolo Recupero: le cure contano già nei turni di Difesa e Meta, quindi resta solo dove la tabella lo chiede come
  // essenziale (Balance, semi-stall, stall)
  if (key === 'recovery') return level === 'minor' ? 'ignored' : level;
  if (SWITCHED.has(key) && level === 'minor') return 'ignored';
  return level;
}
