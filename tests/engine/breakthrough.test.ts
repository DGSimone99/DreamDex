import { describe, expect, it } from 'vitest';
import { metaThreats } from '../../src/engine/attackers';
import { bestHit } from '../../src/engine/damage';
import { attackSelfLoss } from '../../src/engine/defense';
import { breakScore, duelLog, LOST_FOR_ZERO, LOST_FREE, ROUTE_WEIGHTS, routeScore, STALL_COST, teamBreakthrough } from '../../src/engine/breakthrough';
import { transformedSet } from '../../src/engine/clashRules';
import { plansOf } from '../../src/engine/clashPlans';
import type { ClashSetup, FoeState } from '../../src/engine/clashTypes';
import { playClash } from '../../src/engine/pairClash';
import { singleBreakAgainst, singleRoutesAgainst } from '../../src/engine/singleBreak';
import { emptySet, mostCommonSet, type TeamSet } from '../../src/engine/sets';
import type { BreakStep, DuelLog } from '../../src/engine/breakthrough';
import { fixtureData } from '../fixtures/data';
import { SAMPLE_TEAMS } from '../fixtures/sampleTeams';

const set = (species: string, item: string, ability: string, moves: string[], nature: string, evs: Partial<TeamSet['evs']>): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...evs } });
/** Lo sfondamento di una minaccia contro il team, col suo colpo migliore su ogni membro. */
const versus = (team: TeamSet[], threat: TeamSet) => singleBreakAgainst(team, threat);

const bulky = { hp: 252, def: 252 };
const fast = { atk: 252, spe: 252 };
const gyarados = set('Gyarados', 'Leftovers', 'Intimidate', ['Waterfall'], 'Jolly', fast);
const garchomp = (item: string, moves = ['Earthquake']) => set('Garchomp', item, 'Rough Skin', moves, 'Jolly', fast);
const koko = (item: string) => set('Tapu Koko', item, 'Electric Surge', ['Thunderbolt', 'Dazzling Gleam'], 'Timid', { spa: 252, spe: 252 });
const tangrowth = (ability: string, item = 'Heavy-Duty Boots', moves = ['Giga Drain']) => set('Tangrowth', item, ability, moves, 'Relaxed', bulky);
const blissey = (moves: string[]) => set('Blissey', 'Heavy-Duty Boots', 'Natural Cure', moves, 'Calm', { hp: 252, spd: 252 });
const bandTyranitar = set('Tyranitar', 'Choice Band', 'Sand Stream', ['Stone Edge', 'Crunch'], 'Adamant', { hp: 252, atk: 252 });

describe('prova di sfondamento: lo scambio', () => {
  it('le strade di chi la chiude hanno le alternative per farlo entrare: pivot, sacrificio, un membro qualsiasi (2026-12-01)', () => {
    const valiant = set('Iron Valiant', 'Booster Energy', 'Quark Drive', ['Thunderbolt', 'Close Combat', 'Moonblast'], 'Naive', { spa: 252, spe: 252, atk: 4 });
    const alomomola = set('Alomomola', 'Heavy-Duty Boots', 'Regenerator', ['Flip Turn', 'Toxic', 'Wish', 'Protect'], 'Relaxed', { hp: 252, def: 252 });
    const ursaluna = set('Ursaluna', 'Flame Orb', 'Guts', ['Swords Dance', 'Facade', 'Headlong Rush', 'Fire Punch'], 'Adamant', { hp: 252, atk: 252 });
    const team = [alomomola, ursaluna];
    const route = singleRoutesAgainst(team, valiant).routes.get(1)!;
    const kinds = route.options.map(o => o.kind);
    expect(kinds).toContain('pivot');
    expect(kinds).toContain('any');
    // Dalla più economica; la strada è la più economica fra quelle vere (il membro qualsiasi non conta nel voto)
    expect(route.options.map(o => o.lost)).toEqual([...route.options.map(o => o.lost)].sort((a, b) => a - b));
    expect(route.options.find(o => o.kind === 'pivot')!.lost).toBeCloseTo(route.lost, 9);
    // Il membro qualsiasi: un passo senza nome che cade, poi chi la chiude entra gratis contro la minaccia intatta
    const any = route.options.find(o => o.kind === 'any')!;
    expect(any.steps[0]).toMatchObject({ anon: true, result: 'ko', entry: 'front', cost: 1 });
    expect(any.steps[1]).toMatchObject({ species: 'Ursaluna', entry: 'free' });
    expect(any.lost).toBeCloseTo(1 + any.steps[1].cost, 9);
    // Ogni alternativa finisce con chi la chiude
    for (const o of route.options) expect(o.steps.at(-1)!.species).toBe('Ursaluna');
  });

  it('un pivot lento qualsiasi (senza campo) prende il colpo, esce col Flip Turn e fa entrare il compagno gratis (2026-12-01)', () => {
    // Il caso dell'utente: Alomomola già in campo, Iron Valiant lo colpisce, Flip Turn, Ursaluna entra senza colpi
    const valiant = set('Iron Valiant', 'Booster Energy', 'Quark Drive', ['Thunderbolt', 'Close Combat', 'Moonblast'], 'Naive', { spa: 252, spe: 252, atk: 4 });
    const alomomola = set('Alomomola', 'Heavy-Duty Boots', 'Regenerator', ['Flip Turn', 'Toxic', 'Wish', 'Protect'], 'Relaxed', { hp: 252, def: 252 });
    const ursaluna = set('Ursaluna', 'Flame Orb', 'Guts', ['Swords Dance', 'Facade', 'Headlong Rush', 'Fire Punch'], 'Adamant', { hp: 252, atk: 252 });
    const team = [alomomola, ursaluna];
    const route = singleRoutesAgainst(team, valiant).routes.get(1)!;
    expect(route.steps.map(s => [s.species, s.result, s.entry])).toEqual([['Alomomola', 'pivot', 'front'], ['Ursaluna', 'closes', 'free']]);
    // Alomomola resta in piedi: un colpo solo, e Regenerator quando esce
    const hit = bestHit(valiant, alomomola, { incoming: true })!.expected;
    expect(route.steps[0].hp).toBeCloseTo(Math.min(1, 1 - hit + 1 / 3), 5);
    expect(route.steps[0].cost).toBeCloseTo(Math.max(0, hit - 1 / 3), 5);
    // Il diario dice le velocità (la riga del turno: "Iron Valiant muove prima · più veloce, a contro b")
    const log = duelLog(route.steps[0])!;
    expect(log.meSpeed).toBeGreaterThan(0);
    expect(log.foeSpeed).toBeGreaterThan(log.meSpeed);
    expect(log.events.find(e => e.kind === 'turn')).toMatchObject({ first: 'foe', why: 'speed' });
  });

  it('un solo PS (Shedinja): rocce, veleno e scottatura lo mandano KO; un colpo che non lo tocca no', () => {
    const shedinja = (item: string) => set('Shedinja', item, 'Wonder Guard', ['Shadow Sneak', 'Will-O-Wisp'], 'Adamant', { atk: 252, spe: 252 });
    // Gyarados con Waterfall non lo tocca: con le Boots resta intero, senza le rocce lo fanno cadere all'ingresso
    expect(versus([shedinja('Heavy-Duty Boots')], gyarados).steps[0].result).not.toBe('ko');
    expect(versus([shedinja('Focus Sash')], gyarados).steps[0].result).toBe('ko');
    // Seismic Toss non lo tocca, ma Toxic sì: un turno di veleno basta
    const toxic = versus([shedinja('Heavy-Duty Boots')], blissey(['Seismic Toss', 'Toxic']));
    expect(toxic.steps[0].result).toBe('ko');
    expect(toxic.lost).toBe(LOST_FOR_ZERO);
  });

  it('ogni membro che entra paga la Stealth Rock, salvo con le Heavy-Duty Boots', () => {
    const regieleki = (item: string) => set('Regieleki', item, 'Transistor', ['Thunderbolt'], 'Timid', { spa: 252, spe: 252 });
    const withRocks = versus([regieleki('Choice Specs')], gyarados);
    const withBoots = versus([regieleki('Heavy-Duty Boots')], gyarados);
    expect(withRocks.steps[0].result).toBe('closes');
    expect(withBoots.steps[0].result).toBe('closes');
    expect(withRocks.lost - withBoots.lost).toBeCloseTo(0.125, 5);
  });

  it('un KO costa un membro; dopo il KO la Choice blocca la minaccia sulla mossa usata', () => {
    // Thunderbolt manda KO Gyarados; Garchomp entra gratis, è immune al Thunderbolt su cui Koko è bloccato e la chiude
    const locked = versus([gyarados, garchomp('Leftovers')], koko('Choice Specs'));
    expect(locked.steps.map(s => s.result)).toEqual(['ko', 'closes']);
    expect(locked.lost).toBeCloseTo(1 + 0.0625, 3);
    // Senza Choice cambia mossa e porta via anche Garchomp
    const free = versus([gyarados, garchomp('Leftovers')], koko('Life Orb'));
    expect(free.steps.map(s => s.result)).toEqual(['ko', 'ko']);
    expect(free.lost).toBe(2);
  });

  it('Intimidate del membro abbassa i colpi fisici della minaccia', () => {
    const landorus = (ability: string) => set('Landorus-Therian', 'Leftovers', ability, ['Earthquake'], 'Impish', bulky);
    expect(versus([landorus('Intimidate')], bandTyranitar).steps[0].result).toBe('closes');
    expect(versus([landorus('Sheer Force')], bandTyranitar).steps[0].result).toBe('ko');
  });

  it('chi chiude con Regenerator recupera un terzo', () => {
    const plain = versus([tangrowth('Chlorophyll')], garchomp('Leftovers'));
    const regen = versus([tangrowth('Regenerator')], garchomp('Leftovers'));
    expect(plain.steps[0].result).toBe('closes');
    // Recupera un terzo, ma non più della vita che ha perso (2026-12-10, motore unico)
    expect(regen.lost).toBeCloseTo(Math.max(0, plain.lost - 1 / 3), 3);
    expect(regen.lost).toBeLessThan(plain.lost);
  });

  it('i tuoi hazard non tolgono vita alla minaccia: è già dentro (2026-12-01, peggior caso)', () => {
    const volcarona = set('Volcarona', 'Leftovers', 'Flame Body', ['Fiery Dance'], 'Timid', { spa: 252, spe: 252 });
    const without = versus([garchomp('Heavy-Duty Boots'), blissey(['Soft-Boiled'])], volcarona);
    const withRocks = versus([garchomp('Heavy-Duty Boots'), blissey(['Soft-Boiled', 'Stealth Rock'])], volcarona);
    expect(withRocks.lost).toBeCloseTo(without.lost, 9);
  });

  it('la minaccia può aprire potenziandosi; Haze cancella gli aumenti', () => {
    const threat = (moves: string[]) => garchomp('Leftovers', moves);
    const noSetup = versus([tangrowth('Chlorophyll')], threat(['Earthquake']));
    const setup = versus([tangrowth('Chlorophyll')], threat(['Earthquake', 'Swords Dance']));
    const haze = versus([tangrowth('Chlorophyll', 'Heavy-Duty Boots', ['Giga Drain', 'Haze'])], threat(['Earthquake', 'Swords Dance']));
    expect(noSetup.steps[0].result).toBe('closes');
    // Il potenziamento costa un turno (2026-11-30): Tangrowth la colpisce mentre danza, ma poi prende colpi più forti
    expect(setup.lost).toBeGreaterThan(noSetup.lost);
    expect(haze.steps[0].result).toBe('closes');
    expect(haze.lost).toBeGreaterThanOrEqual(noSetup.lost);
    expect(haze.lost).toBeLessThanOrEqual(setup.lost);
  });

  it('Unaware ignora gli aumenti della minaccia', () => {
    const quagsire = (ability: string) => set('Quagsire', 'Heavy-Duty Boots', ability, ['Scald'], 'Relaxed', bulky);
    const scizor = set('Scizor', 'Leftovers', 'Technician', ['Bullet Punch', 'Swords Dance'], 'Adamant', { hp: 252, atk: 252 });
    // Col motore unico (2026-12-10) anche senza Unaware Quagsire la chiude, ma ci lascia quasi tutta la vita
    expect(versus([quagsire('Unaware')], scizor).steps[0].result).toBe('closes');
    expect(versus([quagsire('Unaware')], scizor).lost).toBeLessThan(versus([quagsire('Water Absorb')], scizor).lost - 0.05);
  });

  it('la mossa Z del membro vale una volta', () => {
    const tyranitar = set('Tyranitar', 'Leftovers', 'Sand Stream', ['Crunch'], 'Adamant', { hp: 252, atk: 252 });
    expect(versus([garchomp('Groundium Z')], tyranitar).lost).toBeLessThan(versus([garchomp('Heavy-Duty Boots')], tyranitar).lost - 0.2);
  });

  it('Rocky Helmet toglie vita alla minaccia a ogni colpo a contatto (tre con Surging Strikes)', () => {
    const urshifu = set('Urshifu-Rapid-Strike', 'Choice Band', 'Unseen Fist', ['Surging Strikes'], 'Jolly', fast);
    // Tangrowth senza attacchi (2026-12-10: Giga Drain assorbiva più di quanto Rocky Helmet fa risparmiare): solo Rocky Helmet la butta giù
    const still = (item: string) => tangrowth('Chlorophyll', item, ['Synthesis']);
    expect(versus([still('Rocky Helmet')], urshifu).steps[0].result).toBe('closes');
    expect(versus([still('Heavy-Duty Boots')], urshifu).steps[0].result).not.toBe('closes');
  });

  it('chi non scalfisce la minaccia non la ferma davvero: costa STALL_COST; con Toxic la chiude', () => {
    const volcarona = set('Volcarona', 'Heavy-Duty Boots', 'Flame Body', ['Struggle Bug'], 'Timid', { spa: 252, spe: 252 });
    const passive = versus([blissey(['Soft-Boiled'])], volcarona);
    expect(passive.steps[0].result).toBe('stops');
    expect(passive.lost).toBeCloseTo(STALL_COST, 5);
    const toxic = versus([blissey(['Soft-Boiled', 'Toxic'])], volcarona);
    expect(toxic.steps[0].result).toBe('closes');
  });

  it('una minaccia che si cura e non cade in tutti i turni costa STALL_COST', () => {
    const toxapex = set('Toxapex', 'Black Sludge', 'Regenerator', ['Scald', 'Recover'], 'Bold', bulky);
    const stalled = versus([blissey(['Seismic Toss', 'Soft-Boiled'])], toxapex);
    expect(stalled.steps[0].result).toBe('stops');
    expect(stalled.lost).toBeCloseTo(STALL_COST, 5);
  });
});

describe('prova di sfondamento: i muri del meta', () => {
  const alomomola = (moves: string[], ability = 'Regenerator') => set('Alomomola', 'Heavy-Duty Boots', ability, moves, 'Relaxed', bulky);
  const clefable = (ability: string) => set('Clefable', 'Heavy-Duty Boots', ability, ['Moonblast'], 'Bold', bulky);

  it('un muro con Toxic e Protect logora chi da solo lo chiuderebbe', () => {
    expect(versus([clefable('Unaware')], alomomola(['Flip Turn', 'Wish', 'Protect'])).steps[0].result).toBe('closes');
    const worn = versus([clefable('Unaware')], alomomola(['Flip Turn', 'Wish', 'Protect', 'Toxic']));
    expect(worn.steps[0].result).toBe('ko');
    expect(worn.lost).toBe(LOST_FOR_ZERO);
  });

  it('Magic Guard non prende danno dal veleno; un Acciaio non si avvelena', () => {
    const wall = alomomola(['Flip Turn', 'Wish', 'Protect', 'Toxic']);
    expect(versus([clefable('Magic Guard')], wall).steps[0].result).not.toBe('ko');
    // Body Press (2026-12-10): col contraccolpo di Brave Bird, che non mette pressione, cadeva da solo
    const corviknight = set('Corviknight', 'Heavy-Duty Boots', 'Pressure', ['Body Press', 'Roost'], 'Impish', bulky);
    const steel = versus([corviknight], wall);
    // Non la butta giù (si cura) e non viene logorato: resta lo stallo
    expect(steel.steps[0].result).toBe('stops');
    expect(steel.lost).toBeCloseTo(STALL_COST, 5);
  });

  it('Regenerator della minaccia vale come una cura: chi le fa poco danno non la chiude', () => {
    const chansey = set('Chansey', 'Eviolite', 'Natural Cure', ['Seismic Toss'], 'Bold', bulky);
    const slowbro = (ability: string) => set('Slowbro', 'Heavy-Duty Boots', ability, ['Scald'], 'Bold', bulky);
    expect(versus([chansey], slowbro('Oblivious')).steps[0].result).toBe('closes');
    expect(versus([chansey], slowbro('Regenerator')).steps[0].result).toBe('stops');
  });

  it('il membro si cura dentro lo scambio solo se mette pressione alla minaccia: un muro passivo non la ferma', () => {
    const threat = garchomp('Leftovers');
    const wall = (moves: string[]) => set('Blissey', 'Heavy-Duty Boots', 'Natural Cure', moves, 'Bold', bulky);
    // Solo Soft-Boiled: non le toglie niente, non si cura, cade
    expect(versus([wall(['Soft-Boiled'])], threat).steps[0].result).toBe('ko');
    // Con Seismic Toss le toglie più di un quarto a colpo: si cura e resta in piedi
    const pressing = versus([wall(['Seismic Toss', 'Soft-Boiled'])], threat);
    expect(pressing.steps[0].result).not.toBe('ko');
    expect(pressing.lost).toBeLessThan(1);
  });

  it('il set delle minacce parte dalle mosse più usate: lo strumento è il più usato che le lascia usare', () => {
    const entry = { usage: 0.05, count: 100, abilities: { regenerator: 1 }, items: { assaultvest: 0.4, heavydutyboots: 0.3 }, teraTypes: {}, spreads: { 'Relaxed:252/0/252/0/4/0': 1 },
      moves: { flipturn: 0.9, wish: 0.8, protect: 0.7, toxic: 0.6, knockoff: 0.5, mirrorcoat: 0.4, aquajet: 0.3 }, teammates: {}, checks: {} };
    const stats = { meta: { month: '2026-10', cutoff: 1630, battles: 1 }, pokemon: { Alomomola: entry } };
    // Di norma lo strumento più usato decide, e con l'Assault Vest restano solo gli attacchi
    expect(mostCommonSet(stats, 'Alomomola')).toMatchObject({ item: 'Assault Vest', moves: ['Flip Turn', 'Knock Off', 'Mirror Coat', 'Aqua Jet'] });
    expect(mostCommonSet(stats, 'Alomomola', true)).toMatchObject({ item: 'Heavy-Duty Boots', moves: ['Flip Turn', 'Wish', 'Protect', 'Toxic'] });
  });
});

describe('prova di sfondamento: il team contro il meta', () => {
  it('senza meta non c’è', () => {
    expect(teamBreakthrough(SAMPLE_TEAMS[0].team, { stats: null, sets: null, formatId: 'ou' })).toBeNull();
  });

  it('la franchigia: fino a un terzo di membro perso vale 100, due membri persi 0, in mezzo in linea', () => {
    expect(breakScore(0)).toBe(100);
    expect(breakScore(LOST_FREE)).toBe(100);
    expect(breakScore(LOST_FOR_ZERO)).toBe(0);
    expect(breakScore(3)).toBe(0);
    expect(breakScore((LOST_FREE + LOST_FOR_ZERO) / 2)).toBeCloseTo(50, 6);
  });

  it('una riga per minaccia: il voto è quello delle strade (davanti 70, seconda strada 20, terza 10); il numero è la media pesata', () => {
    const result = teamBreakthrough(SAMPLE_TEAMS[0].team, fixtureData)!;
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(row.lost).toBeGreaterThanOrEqual(0);
      expect(row.score).toBeCloseTo(routeScore(row.front, row.routes.map(r => r.lost)), 6);
      expect(row.steps.length).toBeGreaterThan(0);
    }
    const weights = result.rows.reduce((acc, row) => acc + row.weight, 0);
    expect(result.value).toBeCloseTo(result.rows.reduce((acc, row) => acc + row.weight * row.score, 0) / weights, 6);
    expect(result.value).toBeGreaterThan(0);
    expect(result.value).toBeLessThanOrEqual(100);
  });

  it('lo stesso team dà sempre lo stesso numero', () => {
    const team = SAMPLE_TEAMS[1].team;
    expect(teamBreakthrough(team, fixtureData)!.value).toBe(teamBreakthrough(team, fixtureData)!.value);
  });
});

describe('strumento Scelta: il membro resta su una mossa (2026-11-28)', () => {
  // Rotom-Wash contro un attaccante fisico: senza Scelta scotta e poi attacca; con la Scelta può solo attaccare
  const rotom = (item: string, moves: string[]) => set('Rotom-Wash', item, 'Levitate', moves, 'Bold', bulky);
  const threat = set('Garchomp', 'Leftovers', 'Rough Skin', ['Earthquake', 'Stone Edge'], 'Adamant', { hp: 252, atk: 252 });
  it('con la Scelta una mossa di stato prima dell\'attacco non si può: vale come non averla', () => {
    const withWisp = versus([rotom('Choice Scarf', ['Hydro Pump', 'Will-O-Wisp'])], threat);
    const attackOnly = versus([rotom('Choice Scarf', ['Hydro Pump'])], threat);
    expect(withWisp.lost).toBeCloseTo(attackOnly.lost, 6);
  });
  it('senza Scelta la scottatura prima dell\'attacco aiuta ancora', () => {
    const withWisp = versus([rotom('Leftovers', ['Surf', 'Will-O-Wisp'])], threat);
    const attackOnly = versus([rotom('Leftovers', ['Surf'])], threat);
    expect(withWisp.lost).toBeLessThan(attackOnly.lost);
  });
});

describe('il campo si paga: meteo, terreno e schermi di un compagno (2026-11-28)', () => {
  const band = (species: string, ability: string, moves: string[]) => set(species, 'Choice Band', ability, moves, 'Adamant', fast);
  const barraskewda = band('Barraskewda', 'Swift Swim', ['Liquidation', 'Close Combat']);
  const pelipper = (moves: string[]) => set('Pelipper', 'Heavy-Duty Boots', 'Drizzle', moves, 'Bold', bulky);
  const starmie = set('Starmie', 'Leftovers', 'Natural Cure', ['Psychic', 'Surf'], 'Timid', { hp: 252, spe: 252 });

  it('la pioggia di un compagno non è più gratis: senza farlo entrare Barraskewda non ha Swift Swim', () => {
    // Prima la pioggia era sempre accesa: Barraskewda superava Starmie e la chiudeva entrando su un colpo
    const alone = versus([barraskewda], starmie);
    const withRain = versus([barraskewda, pelipper(['Scald'])], starmie);
    expect(alone.steps[0].result).toBe('ko');
    expect(withRain.lost).toBeGreaterThanOrEqual(1);
  });

  it('un pivot lento porta la pioggia e fa entrare il compagno gratis: costa i colpi che prende lui', () => {
    // Dal 2026-12-01 il sacrificio è già in campo: qui la giocata migliore è Barraskewda sacrificio e Pelipper che la
    // chiude, e costa quanto quella col pivot. La strada di Barraskewda (lui la chiude) è quella col pivot lento
    const team = [barraskewda, pelipper(['Scald', 'U-turn'])];
    const hits = team.map(member => bestHit(starmie, member, { incoming: true }));
    const route = singleRoutesAgainst(team, starmie).routes.get(0)!;
    expect(route.steps[0]).toMatchObject({ species: 'Pelipper', result: 'sets', carrier: true });
    // Due colpi di Starmie su Pelipper: l'ingresso e il turno in cui esce con U-turn (niente rocce con le Boots)
    expect(route.steps[0].cost).toBeCloseTo(2 * hits[1]!.expected, 5);
    expect(route.steps[1]).toMatchObject({ species: 'Barraskewda', result: 'closes', entry: 'free' });
    expect(route.lost).toBeCloseTo(route.steps[0].cost + route.steps[1].cost, 6);
    // Senza U-turn niente pivot: la strada di Barraskewda costa di più
    const hard = [barraskewda, pelipper(['Scald'])];
    expect(singleRoutesAgainst(hard, starmie).routes.get(0)!.lost).toBeGreaterThan(route.lost);
  });

  it('il sole di Drought: chi lo porta per primo è già in campo (non cade entrando) e il compagno ne approfitta (2026-12-01)', () => {
    const lilligant = set('Lilligant-Hisui', 'Life Orb', 'Chlorophyll', ['Close Combat', 'Solar Blade', 'Ice Spinner'], 'Adamant', fast);
    const torkoal = set('Torkoal', 'Heat Rock', 'Drought', ['Lava Plume'], 'Bold', {});
    const r = versus([lilligant, torkoal], garchomp('Life Orb', ['Earthquake', 'Stone Edge']));
    // Entrando sotto l'Earthquake cadrebbe: come il sacrificio, è già in campo quando entra Garchomp, e resta in piedi
    expect(r.steps[0]).toMatchObject({ species: 'Torkoal', result: 'sets', carrier: true, entry: 'front' });
    expect(r.steps[0].cost).toBeLessThan(1);
    expect(r.steps[1]).toMatchObject({ species: 'Lilligant-Hisui', result: 'closes' });
    // Da sola, senza sole, Lilligant è più lenta di Garchomp e cade
    expect(versus([lilligant], garchomp('Life Orb', ['Earthquake', 'Stone Edge'])).steps[0].result).toBe('ko');
  });

  it('gli schermi costano un turno l\'uno: chi li mette prende un colpo in più, dimezzato se è più veloce', () => {
    // Senza Dauntless Shield: con la Difesa su di un livello Zamazenta chiuderebbe Garchomp da solo e lo schermo non servirebbe
    const zamazenta = (moves: string[]) => set('Zamazenta', 'Leftovers', 'Pressure', moves, 'Jolly', { hp: 252, spe: 252 });
    // Icicle Crash non tocca (2026-12-10): con Triple Axel Rough Skin tre volte manda KO Weavile
    const weavile = set('Weavile', 'Life Orb', 'Pressure', ['Knock Off', 'Icicle Crash'], 'Jolly', fast);
    const threat = set('Garchomp', 'Leftovers', 'Rough Skin', ['Earthquake', 'Stone Edge'], 'Jolly', { hp: 252, spe: 252 });
    const plain = versus([weavile, zamazenta(['Body Press'])], threat);
    const reflect = versus([weavile, zamazenta(['Body Press', 'Reflect'])], threat);
    expect(reflect.lost).toBeLessThan(plain.lost);
    expect(reflect.steps[0]).toMatchObject({ species: 'Zamazenta', result: 'sets', carrier: true });
    // Le rocce, il colpo all'ingresso, e mezzo colpo nel turno di Reflect (Zamazenta è più veloce: lo schermo è già su)
    const hit = bestHit(threat, zamazenta(['Body Press', 'Reflect']), { incoming: true })!.expected;
    expect(reflect.steps[0].cost).toBeCloseTo(1 / 16 + 1.5 * hit, 5);
    expect(reflect.steps[1]).toMatchObject({ species: 'Weavile', result: 'closes' });
  });
});

describe('prova di sfondamento: il campo della minaccia', () => {
  const torkoal = (ability: string) => set('Torkoal', 'Leftovers', ability, ['Lava Plume'], 'Bold', { hp: 252, def: 252 });
  const starmie = set('Starmie', 'Heavy-Duty Boots', 'Natural Cure', ['Surf'], 'Timid', { spa: 252, spe: 252 });

  it('il sole della minaccia dimezza le mosse Acqua del membro', () => {
    const sun = versus([starmie], torkoal('Drought'));
    const none = versus([starmie], torkoal('White Smoke'));
    expect(sun.lost).toBeGreaterThan(none.lost);
  });

  it('il meteo del membro arriva dopo e prende il posto di quello della minaccia', () => {
    const pelipper = set('Pelipper', 'Heavy-Duty Boots', 'Drizzle', ['Surf'], 'Modest', { hp: 252, spa: 252 });
    expect(versus([pelipper], torkoal('Drought')).lost).toBeCloseTo(versus([pelipper], torkoal('White Smoke')).lost, 6);
  });

  it('sul Psychic Terrain della minaccia la priorità del membro non la tocca', () => {
    const lele = (ability: string) => set('Tapu Lele', 'Leftovers', ability, ['Moonblast'], 'Timid', { spa: 252, spe: 252 });
    const scizor = set('Scizor', 'Heavy-Duty Boots', 'Technician', ['Bullet Punch'], 'Adamant', { hp: 252, atk: 252 });
    expect(versus([scizor], lele('Telepathy')).steps[0].result).toBe('closes');
    expect(versus([scizor], lele('Psychic Surge')).steps[0].result).not.toBe('closes');
  });
});

describe('prova di sfondamento: Poison Heal del membro', () => {
  it('con la Toxic Orb il membro recupera a ogni turno, come la minaccia con la stessa abilità', () => {
    const gliscor = (item: string) => set('Gliscor', item, 'Poison Heal', ['Earthquake'], 'Careful', { hp: 252, spd: 252 });
    const threat = set('Torkoal', 'Leftovers', 'White Smoke', ['Lava Plume'], 'Bold', { hp: 252, def: 252 });
    const orb = versus([gliscor('Toxic Orb')], threat);
    const none = versus([gliscor('')], threat);
    expect(orb.steps[0].hp).toBeGreaterThan(none.steps[0].hp);
    expect(orb.lost).toBeLessThan(none.lost);
  });
});

describe('prova di sfondamento: team incompleto', () => {
  it('un membro solo che cade vale zero, e un secondo membro non fa scendere il conto', () => {
    const weak = set('Sunkern', '', 'Chlorophyll', ['Tackle'], 'Hardy', {});
    const one = versus([weak], garchomp('Life Orb'));
    expect(one.lost).toBe(LOST_FOR_ZERO);
    expect(breakScore(one.lost)).toBe(0);
    // Con un compagno che la chiude il team perde meno, mai di più
    const two = versus([weak, gyarados], garchomp('Life Orb'));
    expect(two.lost).toBeLessThanOrEqual(one.lost);
  });
});

describe('prova di sfondamento: errori trovati col confronto sulla ladder (2026-11-29)', () => {
  it('chi può chiudere una minaccia potenziata la chiude, invece di usare Whirlwind per ultimo', () => {
    // Kingambit si potenzia mentre Skarmory entra: Body Press lo manda KO subito, Whirlwind andrebbe dopo il suo colpo
    const skarmory = set('Skarmory', 'Rocky Helmet', 'Sturdy', ['Roost', 'Body Press', 'Whirlwind', 'Iron Defense'], 'Impish', { hp: 252, def: 160, spe: 96 });
    // Senza Sucker Punch (2026-12-10: con Sucker Punch Kingambit, più lento, colpisce prima di cadere e manda KO Skarmory)
    const kingambit = set('Kingambit', 'Black Glasses', 'Supreme Overlord', ['Knock Off', 'Swords Dance', 'Iron Head'], 'Adamant', fast);
    const r = versus([skarmory], kingambit);
    expect(r.steps[0].result).toBe('closes');
    expect(duelLog(r.steps[0])!.events.some(e => e.kind === 'phaze')).toBe(false);
  });

  it('una mossa che assorbe cura la minaccia solo quando è quella la mossa usata', () => {
    // Su Dragonite il colpo migliore di Ogerpon è Ivy Cudgel: avere anche Horn Leech nel set non deve cambiare niente
    const dragonite = set('Dragonite', 'Heavy-Duty Boots', 'Multiscale', ['Extreme Speed'], 'Adamant', fast);
    const ogerpon = (moves: string[]) => set('Ogerpon-Wellspring', 'Wellspring Mask', 'Water Absorb', moves, 'Jolly', fast);
    const plain = versus([dragonite], ogerpon(['Ivy Cudgel']));
    const withDrain = versus([dragonite], ogerpon(['Ivy Cudgel', 'Horn Leech']));
    expect(withDrain.steps[0].result).toBe(plain.steps[0].result);
    expect(withDrain.lost).toBeCloseTo(plain.lost, 5);
  });

  it('contraccolpo e assorbimento valgono per la mossa usata, non per il set', () => {
    expect(attackSelfLoss('Earthquake', 'roughskin')).toBe(0);
    expect(attackSelfLoss('Double-Edge', 'roughskin')).toBeCloseTo(0.1, 2);
    expect(attackSelfLoss('Double-Edge', 'rockhead')).toBe(0);
    expect(attackSelfLoss('Horn Leech', 'waterabsorb')).toBeCloseTo(-0.125, 5);
    expect(attackSelfLoss('Swords Dance', 'roughskin')).toBe(0);
  });
});

describe('il potenziamento della minaccia costa un turno (2026-11-30)', () => {
  it('mentre la minaccia si potenzia il membro, già in campo, la colpisce', () => {
    // Garchomp è più veloce di Gyarados e lo manda KO in due Stone Edge. Con una Dragon Dance gratis Gyarados lo superava
    // e lo buttava giù prima del secondo colpo; pagando il turno prende la prima Stone Edge mentre danza
    const gyaraDance = set('Gyarados', 'Leftovers', 'Moxie', ['Waterfall', 'Dragon Dance'], 'Jolly', fast);
    expect(versus([garchomp('Leftovers', ['Stone Edge'])], gyaraDance).steps[0].result).toBe('closes');
  });

  it('una minaccia che si potenzia resta più pericolosa di una che non può', () => {
    const threat = (moves: string[]) => garchomp('Leftovers', moves);
    const wall = tangrowth('Chlorophyll');
    expect(versus([wall], threat(['Earthquake', 'Swords Dance'])).lost).toBeGreaterThan(versus([wall], threat(['Earthquake'])).lost);
  });
});

describe('le strade (2026-12-01)', () => {
  it('il voto di una minaccia: 70% la media davanti, 20% la seconda strada, 10% la terza (sulla scala di sempre)', () => {
    expect(ROUTE_WEIGHTS.front + ROUTE_WEIGHTS.second + ROUTE_WEIGHTS.third).toBeCloseTo(1, 9);
    // Davanti sempre gratis, tre strade gratis: 100. Una strada sola: le altre due parti valgono zero
    expect(routeScore([0, 0], [0, 0, 0])).toBeCloseTo(100, 9);
    expect(routeScore([0, 0], [0])).toBeCloseTo(70, 9);
    // Un sacrificio pulito (un membro perso) vale 60 come sempre
    expect(routeScore([1, 1], [1, 1, 1])).toBeCloseTo(breakScore(1), 9);
    // L'ordine delle strade non conta: si prendono la seconda e la terza migliori
    expect(routeScore([1], [2, 0, 1])).toBeCloseTo(0.7 * breakScore(1) + 0.2 * breakScore(1), 9);
  });
  it('per ogni minaccia: chi è davanti non costa mai più della giocata migliore, nessuna strada costa meno di lei', () => {
    const result = teamBreakthrough(SAMPLE_TEAMS[0].team, fixtureData)!;
    for (const row of result.rows) {
      expect(row.front.length).toBe(SAMPLE_TEAMS[0].team.length);
      for (const lost of row.front) expect(lost).toBeLessThanOrEqual(row.lost + 1e-9);
      for (const route of row.routes) {
        expect(route.lost).toBeGreaterThanOrEqual(row.lost - 1e-9);
        expect(route.lost).toBeLessThan(LOST_FOR_ZERO);
        // La strada la chiude proprio lui: è l'ultimo passo, e non cade
        const last = route.steps[route.steps.length - 1];
        expect(last.species).toBe(route.species);
        expect(last.result).not.toBe('ko');
      }
      expect(row.routes.map(r => r.lost)).toEqual([...row.routes.map(r => r.lost)].sort((a, b) => a - b));
    }
  });
  it('il danno a pezzi apre una strada: Zamazenta da solo cade contro Raging Bolt Specs, dopo il colpo di Kingambit (e le rocce) la chiude', () => {
    const bolt = set('Raging Bolt', 'Choice Specs', 'Protosynthesis', ['Thunderclap', 'Draco Meteor', 'Thunderbolt', 'Volt Switch'], 'Modest', { spa: 252, spd: 4, spe: 252 });
    const gambit = set('Kingambit', 'Black Glasses', 'Supreme Overlord', ['Swords Dance', 'Knock Off', 'Sucker Punch', 'Low Kick'], 'Adamant', { atk: 252, spd: 4, spe: 252 });
    const zama = set('Zamazenta', 'Heavy-Duty Boots', 'Dauntless Shield', ['Close Combat', 'Crunch', 'Stone Edge', 'Ice Fang'], 'Jolly', { atk: 252, spd: 4, spe: 252 });
    expect(singleRoutesAgainst([zama], bolt).routes.get(0)!.lost).toBe(LOST_FOR_ZERO);
    // Great Tusk mette Stealth Rock: Raging Bolt entra con un ottavo in meno (come nel team dell'utente)
    const tusk = set('Great Tusk', 'Heavy-Duty Boots', 'Protosynthesis', ['Headlong Rush', 'Rapid Spin', 'Ice Spinner', 'Stealth Rock'], 'Jolly', { atk: 252, spd: 4, spe: 252 });
    const team = [tusk, gambit, zama];
    const route = singleRoutesAgainst(team, bolt).routes.get(2)!;
    expect(route.lost).toBeLessThan(LOST_FOR_ZERO);
    expect(route.steps.map(s => [s.species, s.result])).toEqual([['Kingambit', 'ko'], ['Zamazenta', 'closes']]);
    expect(route.steps[1].entry).toBe('free');
  });
});

describe('Destiny Bond (2026-12-03)', () => {
  const banetteMega = set('Banette', 'Banettite', 'Cursed Body', ['Destiny Bond', 'Encore', 'Night Shade', 'Infestation'], 'Adamant', { hp: 252, atk: 252 });
  const specsHeatran = set('Heatran', 'Choice Specs', 'Flash Fire', ['Magma Storm', 'Earth Power', 'Flash Cannon', 'Dragon Pulse'], 'Modest', { hp: 252, spa: 252 });
  const dusknoir = set('Dusknoir', 'Leftovers', 'Pressure', ['Destiny Bond', 'Shadow Sneak', 'Poltergeist', 'Will-O-Wisp'], 'Relaxed', { hp: 252, def: 252 });
  const plainBanette = set('Banette', 'Leftovers', 'Frisk', ['Destiny Bond', 'Shadow Claw', 'Knock Off', 'Gunk Shot'], 'Adamant', { atk: 252, spe: 252 });
  const kingambit = set('Kingambit', 'Black Glasses', 'Supreme Overlord', ['Kowtow Cleave', 'Sucker Punch', 'Iron Head', 'Low Kick'], 'Adamant', { hp: 252, atk: 252 });
  const kinds = (step: Parameters<typeof duelLog>[0]) => duelLog(step)!.events.map(e => e.kind);

  it('Banette-Mega con Prankster usa Destiny Bond prima del colpo e porta via Heatran: costa un membro, la minaccia è fermata', () => {
    const r = versus([banetteMega], specsHeatran);
    expect(r.steps[0].result).toBe('closes');
    expect(r.lost).toBeLessThanOrEqual(1 + 1e-9);
    expect(kinds(r.steps[0])).toContain('bond');
  });
  it('senza Prankster, più lento e KO in un colpo: Destiny Bond non arriva', () => {
    const fastSpecs = { ...specsHeatran, nature: 'Timid', evs: { ...specsHeatran.evs, hp: 0, spe: 252 } };
    // Il colpo lo manda KO da pieno e Heatran è più veloce
    expect(bestHit(fastSpecs, plainBanette, { incoming: true })!.expected).toBeGreaterThanOrEqual(1);
    const r = versus([plainBanette], fastSpecs);
    expect(r.steps[0].result).toBe('ko');
    expect(kinds(r.steps[0])).not.toContain('bond');
  });
  it('più lento ma regge un colpo: Destiny Bond resta attivo e il colpo dopo li manda giù insieme', () => {
    const r = versus([dusknoir], specsHeatran);
    expect(r.steps[0].result).toBe('closes');
    const ev = kinds(r.steps[0]);
    expect(ev).toContain('bond');
    // Mai due Destiny Bond di fila del membro senza un'altra sua azione in mezzo
    const mine = duelLog(r.steps[0])!.events.filter(e => 'side' in e && e.side === 'me').map(e => e.kind);
    for (let i = 1; i < mine.length; i++) expect(mine[i] === 'bond' && mine[i - 1] === 'bond').toBe(false);
  });
  it('Sucker Punch fallisce contro Destiny Bond (è una mossa di stato)', () => {
    // Kingambit sa che Banette non attacca (2026-12-10): niente Sucker Punch a segno, e i due cadono insieme
    const r = versus([plainBanette], kingambit);
    const events = duelLog(r.steps[0])!.events;
    expect(r.steps[0].result).toBe('closes');
    expect(events.some(e => e.kind === 'move' && e.side === 'foe' && e.move === 'Sucker Punch' && e.damage > 0)).toBe(false);
    expect(events.some(e => e.kind === 'bond' && e.both)).toBe(true);
  });
  it('i team senza Destiny Bond né Imposter: il Meta non cambia', () => {
    const before = [74.77623120043636, 66.05878386510356, 83.38746163287654, 79.90283436839204, 78.41984492277948, 85.04776150744873, 80.03424338674904, 80.21228452007696];
    SAMPLE_TEAMS.forEach((t, i) => {
      if (t.team.some(s => s.moves.includes('Destiny Bond') || s.ability === 'Imposter')) return;
      expect(teamBreakthrough(t.team, fixtureData)!.value).toBe(before[i]);
    });
  });
});

describe('Imposter (2026-12-03)', () => {
  const ditto = set('Ditto', 'Choice Scarf', 'Imposter', ['Transform'], 'Relaxed', { hp: 248, def: 252 });
  const magikarp = set('Magikarp', 'Leftovers', 'Swift Swim', ['Splash'], 'Jolly', fast);
  const kingambit = set('Kingambit', 'Black Glasses', 'Supreme Overlord', ['Kowtow Cleave', 'Sucker Punch', 'Iron Head', 'Low Kick'], 'Adamant', { hp: 252, atk: 252 });
  const heatran = set('Heatran', 'Leftovers', 'Flash Fire', ['Magma Storm', 'Earth Power', 'Flash Cannon', 'Dragon Pulse'], 'Modest', { hp: 252, spa: 252 });
  const sdGarchomp = garchomp('Life Orb', ['Swords Dance', 'Earthquake', 'Scale Shot', 'Fire Fang']);
  const dittoSteps = (r: { steps: BreakStep[] }) => r.steps.filter(s => s.species === 'Ditto');
  const transformInto = (step: Parameters<typeof duelLog>[0]) => duelLog(step)!.events.find(e => e.kind === 'transform') as { species: string } | undefined;

  it('il set trasformato: specie, mosse, abilità ed EV della minaccia; strumento e PS base di Ditto', () => {
    const t = transformedSet(ditto, kingambit);
    expect(t).toMatchObject({ species: 'Kingambit', item: 'Choice Scarf', ability: 'Supreme Overlord', moves: kingambit.moves, nature: 'Adamant', evs: kingambit.evs });
    expect(t.baseStats).toMatchObject({ hp: 48, atk: 135, def: 120, spe: 50 });
    // Una Mega: la forma in battaglia, con la sua abilità
    const zard = transformedSet(ditto, set('Charizard', 'Charizardite Y', 'Blaze', ['Flamethrower'], 'Timid', { spa: 252, spe: 252 }));
    expect(zard).toMatchObject({ species: 'Charizard-Mega-Y', ability: 'Drought', item: 'Choice Scarf' });
  });
  it('Ditto con la Scarf entra dopo un KO, diventa Kingambit e lo chiude', () => {
    const r = versus([magikarp, ditto], kingambit);
    const step = dittoSteps(r).pop()!;
    expect(step.result).toBe('closes');
    expect(transformInto(step)?.species).toBe('Kingambit');
  });
  it('due minacce, due Ditto diversi', () => {
    const a = transformInto(dittoSteps(versus([magikarp, ditto], kingambit)).pop()!);
    const b = transformInto(dittoSteps(versus([magikarp, ditto], heatran)).pop()!);
    expect([a?.species, b?.species]).toEqual(['Kingambit', 'Heatran']);
  });
  it('Ditto già in campo quando la minaccia entra non si trasforma', () => {
    const r = singleRoutesAgainst([ditto, magikarp], kingambit);
    const frontDitto = [...r.routes.values()].flatMap(route => route.options.flatMap(o => o.steps)).concat(r.steps)
      .filter(s => s.species === 'Ditto' && s.entry === 'front' && s.result !== 'out');
    for (const s of frontDitto) expect(transformInto(s)).toBeUndefined();
  });
  it('Ditto copia gli aumenti che la minaccia ha quando entra', () => {
    // Garchomp si potenzia con Swords Dance su Corviknight e lo manda KO: Ditto entra e copia il +2
    // Lo scontro di Ditto che entra con Garchomp già a +2 (2026-12-10: nella giocata Garchomp ora attacca invece di potenziarsi)
    const log: DuelLog = { events: [], conditions: [], meSpeed: 0, foeSpeed: 0, regen: 0 };
    const setup = { mine: [ditto, null], foes: [sdGarchomp, null], helps: true, free: true, turns: 12 } as ClashSetup;
    const foe = { hp: 1, boosted: 1, lowered: [0, 0], guard: [0, 0], slowed: 0, brn: 0, par: 0, sleep: 0, toxN: 0, toxTurns: 0, seedN: 0, drowsy: 0, locked: null, knocked: false, taunt: 0, zUsed: false } as FoeState;
    playClash(setup, plansOf(setup, 0)[0], plansOf(setup, 1)[0], { foe, log });
    const event = log.events.find(e => e.kind === 'transform') as { boosts?: { atk: number } } | undefined;
    expect(event?.boosts?.atk).toBe(2);
  });
});

describe('Imposter e Destiny Bond: i casi della revisione (2026-12-03)', () => {
  const ditto = set('Ditto', 'Choice Scarf', 'Imposter', ['Transform'], 'Relaxed', { hp: 248, def: 252 });
  it('Ditto paga Stealth Rock da Normale, prima di trasformarsi', () => {
    const volcarona = set('Volcarona', 'Heavy-Duty Boots', 'Flame Body', ['Quiver Dance', 'Fiery Dance', 'Bug Buzz', 'Giga Drain'], 'Timid', { spa: 252, spe: 252 });
    const magikarp = set('Magikarp', 'Leftovers', 'Swift Swim', ['Splash'], 'Jolly', fast);
    const r = versus([magikarp, ditto], volcarona);
    const step = r.steps.filter(s => s.species === 'Ditto').pop()!;
    const enter = duelLog(step)!.events.find(e => e.kind === 'enter') as { rocks: number };
    expect(enter.rocks).toBeCloseTo(0.125, 5);
  });
  it('Ditto che cade già in campo (il sacrificio davanti) non è trasformato', () => {
    const kingambit = set('Kingambit', 'Black Glasses', 'Supreme Overlord', ['Kowtow Cleave', 'Sucker Punch', 'Iron Head', 'Low Kick'], 'Adamant', { hp: 252, atk: 252 });
    const leftDitto = { ...ditto, item: 'Leftovers' };
    const magikarp = set('Magikarp', 'Leftovers', 'Swift Swim', ['Splash'], 'Jolly', fast);
    const team = [leftDitto, magikarp];
    const r = singleRoutesAgainst(team, kingambit);
    const front = r.steps.concat([...r.routes.values()].flatMap(x => x.options.flatMap(o => o.steps))).filter(s => s.species === 'Ditto' && s.entry === 'front' && s.result !== 'out');
    expect(front.length).toBeGreaterThan(0);
    for (const s of front) expect(duelLog(s)!.events.some(e => e.kind === 'transform')).toBe(false);
  });
});

describe('Destiny Bond: già in campo non butta lo scambio (2026-12-03)', () => {
  it('Banette-Mega contro Toxapex: entrando lo porta giù; da già in campo cadrebbe senza: si tiene lo scambio', () => {
    const banette = set('Banette', 'Banettite', 'Cursed Body', ['Destiny Bond', 'Trick', 'Night Shade', 'Infestation'], 'Adamant', { hp: 252, atk: 252 });
    const magikarp = set('Magikarp', 'Leftovers', 'Swift Swim', ['Splash'], 'Jolly', fast);
    const toxapex = metaThreats(fixtureData).find(x => x.set.species === 'Toxapex')!.set;
    const r = versus([banette, magikarp], toxapex);
    expect(r.lost).toBeCloseTo(1, 5);
    expect(r.steps[r.steps.length - 1]).toMatchObject({ species: 'Banette-Mega', result: 'closes' });
  });
});

describe('priorità vera (2026-12-03)', () => {
  it('Extreme Speed (+2) va prima di Ice Shard (+1) anche contro chi è più veloce', () => {
    const weavile = set('Weavile', 'Choice Band', 'Pressure', ['Ice Shard', 'Triple Axel', 'Knock Off', 'Low Kick'], 'Jolly', { atk: 252, spe: 252 });
    const dragonite = set('Dragonite', 'Choice Band', 'Inner Focus', ['Extreme Speed', 'Earthquake', 'Fire Punch', 'Iron Head'], 'Adamant', { hp: 252, atk: 252 });
    // Weavile con la Band usa Ice Shard (+1) ed è più veloce; Extreme Speed (+2) lo manda KO prima
    const events = versus([weavile], dragonite).steps.flatMap(s => duelLog(s)?.events ?? []);
    const k = events.findIndex(e => e.kind === 'turn');
    expect(events[k], JSON.stringify(events)).toMatchObject({ first: 'foe', why: 'priority' });
    expect(events[k + 1]).toMatchObject({ side: 'foe', move: 'Extreme Speed' });
  });
});
