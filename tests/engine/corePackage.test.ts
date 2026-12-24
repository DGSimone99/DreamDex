import { describe, expect, it } from 'vitest';
import { defensiveCore, offensiveCore, heldByOf, DEF_PAIR_MIN_HELD, DEF_TRIO_MIN_HELD, type HeldBy } from '../../src/engine/cores';
import { pivotChain, usedPivotChain } from '../../src/engine/pivotBonus';
import {
  CORE_PAIR_POINTS, CORE_TRIO_POINTS, OFFENSIVE_CORE_POINTS, PIVOT_CHAIN_POINTS,
  bonusMalusCatalog, defensiveCoreBonus, offensiveCoreBonus, pivotChainBonus, rateTeam,
} from '../../src/engine/rating';
import { teamOffense, type TeamOffense } from '../../src/engine/offense';
import { DOUBLES_RULES } from '../../src/engine/formatRules';
import { emptySet, importShowdown, type TeamSet } from '../../src/engine/sets';
import { TYPES, type TypeName } from '../../src/engine/types';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, moves: string[] = [], ability?: string): TeamSet => ({ ...emptySet(species), moves, ...(ability ? { ability } : {}) });
/** Chi regge cosa, scritto a mano: `held({ Heatran: ['Fire', …] })`. */
const held = (by: Record<string, TypeName[]>): HeldBy =>
  heldByOf(TYPES.map(type => ({ type, heldBy: Object.keys(by).filter(name => by[name].includes(type)) })));
const first = (n: number, skip: TypeName[] = []) => TYPES.filter(t => !skip.includes(t)).slice(0, n);

describe('core difensivo: un trio che regge 12 tipi, con metà delle debolezze parate', () => {
  // Heatran debole a Fighting, Ground, Water; Ferrothorn a Fire, Fighting; Zapdos a Ice, Rock
  const heatran = mk('Heatran', [], 'Flash Fire');
  const ferrothorn = mk('Ferrothorn');
  const zapdos = mk('Zapdos');
  const trio = [heatran, ferrothorn, zapdos];
  // Sette debolezze: parate Fire (Heatran), Water (Ferrothorn), Ground e Fighting × 2 (Zapdos), Ice e Rock (Heatran) → tutte
  const full = { Heatran: ['Fire', 'Ice', 'Rock', 'Normal', 'Fairy', 'Dragon'] as TypeName[], Ferrothorn: ['Water', 'Grass', 'Electric'] as TypeName[], Zapdos: ['Ground', 'Fighting', 'Bug'] as TypeName[] };

  it('le soglie sono 12 tipi per il trio e 8 per la coppia', () => {
    expect(DEF_TRIO_MIN_HELD).toBe(12);
    expect(DEF_PAIR_MIN_HELD).toBe(8);
  });

  it('tre membri che reggono insieme 12 tipi e si parano le debolezze sono un trio', () => {
    const core = defensiveCore(trio, held(full));
    expect(core).toMatchObject({ kind: 'trio', held: 12 });
    expect([...core!.members].sort()).toEqual(['Ferrothorn', 'Heatran', 'Zapdos']);
  });

  it('non serve il giro chiuso: basta che metà delle debolezze sia parata da un compagno', () => {
    // Nessuno para niente a Zapdos, e Zapdos non para niente: il giro non si chiude, ma 3 debolezze su 7 non bastano…
    const noRing = { ...full, Heatran: ['Fire', 'Normal', 'Fairy', 'Dragon', 'Psychic', 'Steel', 'Poison', 'Flying'] as TypeName[], Zapdos: ['Bug', 'Dark'] as TypeName[] };
    // …parate: Fire (Heatran → Ferrothorn), Water (Ferrothorn → Heatran): 2 su 7
    expect(defensiveCore(trio, held(noRing))).toBeNull();
    // Con Zapdos che regge Ground e Fighting: 5 su 7, e a Zapdos non para niente nessuno
    const half = { ...noRing, Zapdos: ['Bug', 'Dark', 'Ground', 'Fighting'] as TypeName[] };
    expect(defensiveCore(trio, held(half))).toMatchObject({ kind: 'trio' });
  });

  it('ognuno dei tre deve parare qualcosa a un compagno (2026-12-24)', () => {
    // Ferrothorn regge tipi che non servono ai compagni: 6 debolezze su 7 parate dagli altri due, ma lui non para niente
    const idle = { ...full, Ferrothorn: ['Grass', 'Electric', 'Psychic'] as TypeName[] };
    expect(defensiveCore(trio, held(idle))?.kind).not.toBe('trio');
  });

  it('undici tipi retti insieme non bastano per il trio', () => {
    const eleven = { ...full, Heatran: ['Fire', 'Ice', 'Rock', 'Normal', 'Fairy'] as TypeName[] };
    expect(defensiveCore(trio, held(eleven))?.kind).not.toBe('trio');
  });

  it('un tipo parato conta solo se chi para lo regge davvero', () => {
    // Zapdos è immune a Ground sulla tabella dei tipi, ma qui non lo regge: restano 3 debolezze parate su 7
    const weak = { Heatran: ['Fire', 'Normal', 'Fairy', 'Dragon', 'Psychic', 'Steel', 'Poison', 'Flying', 'Ice'] as TypeName[], Ferrothorn: ['Water', 'Grass', 'Electric'] as TypeName[], Zapdos: [] as TypeName[] };
    expect(defensiveCore(trio, held(weak))).toBeNull();
  });
});

describe('core difensivo: i dati per disegnarlo', () => {
  const heatran = mk('Heatran', [], 'Flash Fire');
  const ferrothorn = mk('Ferrothorn');
  const zapdos = mk('Zapdos');
  const by = { Heatran: ['Fire', 'Ice', 'Rock', 'Normal', 'Fairy', 'Dragon'] as TypeName[], Ferrothorn: ['Water', 'Grass', 'Electric'] as TypeName[], Zapdos: ['Ground', 'Fighting', 'Bug'] as TypeName[] };
  const core = defensiveCore([heatran, ferrothorn, zapdos], held(by))!;
  const side = (from: string, to: string) => core.sides.find(s => s.from === from && s.to === to);

  it('un lato per ogni verso in cui un membro para davvero qualcosa a un compagno', () => {
    // Ferrothorn resiste a Rock, ma non lo regge: a Zapdos non para niente
    expect(core.sides).toHaveLength(5);
    expect(side('Ferrothorn', 'Zapdos')).toBeUndefined();
    expect(side('Heatran', 'Ferrothorn')?.types).toEqual(['Fire']);
  });

  it('i tipi parati dal più pericoloso per chi li riceve', () => {
    // Heatran prende Ground ×4 e Fighting ×2
    expect(side('Zapdos', 'Heatran')?.types).toEqual(['Ground', 'Fighting']);
  });

  it('quante debolezze dei membri sono parate su quante', () => {
    // Sette debolezze; Rock su Zapdos resta scoperta (su Heatran Rock è neutro: Fuoco ×2, Acciaio ×0,5)
    expect(core).toMatchObject({ weak: 7, covered: 6 });
    expect(core.parried).toBeCloseTo(6 / 7);
  });
});

describe('core difensivo: senza trio, una coppia', () => {
  // Heatran debole a Fighting, Ground, Water; Zapdos a Ice, Rock
  const pair = [mk('Heatran', [], 'Flash Fire'), mk('Zapdos')];
  const good = { Heatran: ['Ice', 'Rock', 'Fire', 'Normal', 'Fairy'] as TypeName[], Zapdos: ['Ground', 'Fighting', 'Bug'] as TypeName[] };

  it('due membri che si parano a vicenda, reggono 8 tipi e hanno metà delle debolezze parate', () => {
    expect(defensiveCore(pair, held(good))).toMatchObject({ kind: 'pair', held: 8 });
  });

  it('se uno dei due non para niente all\'altro non è una coppia', () => {
    const oneWay = { Heatran: ['Ice', 'Rock', 'Fire', 'Normal', 'Fairy', 'Dragon', 'Psychic', 'Steel'] as TypeName[], Zapdos: ['Bug'] as TypeName[] };
    expect(defensiveCore(pair, held(oneWay))).toBeNull();
  });

  it('sette tipi retti insieme non bastano', () => {
    const seven = { ...good, Heatran: ['Ice', 'Rock', 'Fire', 'Normal'] as TypeName[] };
    expect(defensiveCore(pair, held(seven))).toBeNull();
  });

  it('il trio viene prima della coppia', () => {
    const team = [mk('Heatran', [], 'Flash Fire'), mk('Ferrothorn'), mk('Zapdos')];
    const by = { Heatran: ['Fire', 'Ice', 'Rock', 'Normal', 'Fairy', 'Dragon'] as TypeName[], Ferrothorn: ['Water', 'Grass', 'Electric'] as TypeName[], Zapdos: ['Ground', 'Fighting', 'Bug'] as TypeName[] };
    expect(defensiveCore(team, held(by))?.kind).toBe('trio');
  });

  it('un membro solo, o nessuno, non ha core', () => {
    expect(defensiveCore([mk('Heatran')], held({ Heatran: first(18) }))).toBeNull();
    expect(defensiveCore([], held({}))).toBeNull();
  });
});

/** Un'Offesa finta: per membro, i tipi che manda KO in due colpi. */
const offenseOf = (rows: [string, TypeName[]][]): TeamOffense =>
  ({ members: rows.map(([species, breaks]) => ({ species, hits: TYPES.map(label => ({ label, ko: { base: breaks.includes(label) ? 'two' : null } })) })) }) as unknown as TeamOffense;

describe('core offensivo: due membri, ognuno gestisce almeno il 40% dei tipi che fermano l\'altro', () => {
  // Garchomp è debole a Ice, Dragon, Fairy; Scizor a Fire
  const garchomp = mk('Garchomp');
  const scizor = mk('Scizor');
  const all = [...TYPES];

  it('gestire un tipo = mandarlo KO in due colpi senza essergli debole', () => {
    // Garchomp sfonda tutto: lo fermano solo Ice, Dragon, Fairy (gli è debole). Scizor sfonda tutto: lo ferma solo Fire.
    const core = offensiveCore([garchomp, scizor], offenseOf([['Garchomp', all], ['Scizor', all]]), [true, true]);
    // Scizor gestisce Ice, Dragon, Fairy (3 su 3); Garchomp gestisce Fire (1 su 1)
    expect(core).toMatchObject({ cover: 1 });
    expect([...core!.members].sort()).toEqual(['Garchomp', 'Scizor']);
  });

  it('sotto il 40% da una delle due parti non è un core', () => {
    // Scizor non sfonda Ice e Dragon: dei tre tipi che fermano Garchomp ne gestisce uno solo
    const scizorBreaks = all.filter(t => t !== 'Ice' && t !== 'Dragon');
    expect(offensiveCore([garchomp, scizor], offenseOf([['Garchomp', all], ['Scizor', scizorBreaks]]), [true, true])).toBeNull();
  });

  it('il 40% esatto basta (2026-12-24)', () => {
    // Fermano Scizor: Fire, Ice, Dragon, Fairy, Water → Garchomp (debole a Ice, Dragon, Fairy) gestisce Fire e Water, 2 su 5
    const sciz = all.filter(t => !['Ice', 'Dragon', 'Water', 'Fairy'].includes(t));
    // Garchomp fermato anche da Steel e Rock, che Scizor gestisce: 2 su 5 anche da questa parte
    const chomp = all.filter(t => t !== 'Steel' && t !== 'Rock');
    expect(offensiveCore([garchomp, scizor], offenseOf([['Garchomp', chomp], ['Scizor', sciz]]), [true, true])).toMatchObject({ cover: 0.4 });
  });

  it('due membri senza ruolo d\'attacco non sono un core offensivo (2026-12-24)', () => {
    expect(offensiveCore([garchomp, scizor], offenseOf([['Garchomp', all], ['Scizor', all]]), [false, false])).toBeNull();
    expect(offensiveCore([garchomp, scizor], offenseOf([['Garchomp', all], ['Scizor', all]]), [true, false])).not.toBeNull();
  });

  it('la metà basta', () => {
    // Fermano Scizor: Fire e Ice (non lo sfonda) → Garchomp gestisce solo Fire, 1 su 2
    const sciz = all.filter(t => t !== 'Ice');
    expect(offensiveCore([garchomp, scizor], offenseOf([['Garchomp', all], ['Scizor', sciz]]), [true, true])).toMatchObject({ cover: 0.5 });
  });

  it('basta un attaccante: l\'altro può essere un muro che colpisce forte', () => {
    // Toxapex (un muro) che manda KO in due colpi i tipi che servono conta come gli altri
    const toxapex = mk('Toxapex', ['Scald', 'Recover', 'Haze', 'Toxic'], 'Regenerator');
    const core = offensiveCore([garchomp, toxapex], offenseOf([['Garchomp', all], ['Toxapex', all]]), [true, false]);
    expect(core).not.toBeNull();
  });

  it('fra più coppie sceglie quella che si copre di più', () => {
    const valiant = mk('Iron Valiant');
    const sciz = all.filter(t => t !== 'Ice');
    const core = offensiveCore([garchomp, scizor, valiant], offenseOf([['Garchomp', all], ['Scizor', sciz], ['Iron Valiant', all]]), [true, true, true]);
    expect(core!.cover).toBe(1);
  });

  it("per ogni verso i tipi che fermano il compagno e quelli che l'altro attacca", () => {
    const sciz = all.filter(t => t !== 'Ice');
    const core = offensiveCore([garchomp, scizor], offenseOf([['Garchomp', all], ['Scizor', sciz]]), [true, true])!;
    expect(core.ways.map(w => [w.from, w.to])).toEqual([['Garchomp', 'Scizor'], ['Scizor', 'Garchomp']]);
    // Fermano Scizor: Fire (gli è debole) e Ice (non lo sfonda); Garchomp attacca solo Fire
    expect([...core.ways[0].stops].sort()).toEqual(['Fire', 'Ice']);
    expect(core.ways[0].attacks).toEqual(['Fire']);
    // Fermano Garchomp: Ice, Dragon, Fairy; Scizor attacca Dragon e Fairy
    expect([...core.ways[1].stops].sort()).toEqual(['Dragon', 'Fairy', 'Ice']);
    expect([...core.ways[1].attacks].sort()).toEqual(['Dragon', 'Fairy']);
  });

  it('se le liste dei membri non combaciano niente core', () => {
    expect(offensiveCore([garchomp, scizor], offenseOf([['Garchomp', all]]), [true, true])).toBeNull();
  });
});

describe('pivot a catena: due membri con una mossa pivot che si parano a vicenda', () => {
  // Landorus-Therian debole a Ice, Water; Rotom-Wash debole a Grass
  const lando = mk('Landorus-Therian', ['U-turn', 'Earthquake'], 'Intimidate');
  const rotom = mk('Rotom-Wash', ['Volt Switch', 'Hydro Pump'], 'Levitate');
  const by = { 'Landorus-Therian': ['Ground', 'Fighting'] as TypeName[], 'Rotom-Wash': ['Ice', 'Water', 'Fire'] as TypeName[] };

  it('non c\'è catena se uno dei due non para niente all\'altro', () => {
    // Landorus-Therian non resiste a Grass: a Rotom-Wash non para niente
    expect(pivotChain([lando, rotom], held(by))).toBeNull();
  });

  it('c\'è quando ognuno regge un tipo che fa male all\'altro', () => {
    // Corviknight (debole a Fire, Electric) e Rotom-Wash (debole a Grass)
    const corv = mk('Corviknight', ['U-turn', 'Roost'], 'Pressure');
    const chain = pivotChain([corv, rotom], held({ Corviknight: ['Grass'], 'Rotom-Wash': ['Fire'] }));
    expect([...chain!.members].sort()).toEqual(['Corviknight', 'Rotom-Wash']);
  });

  it('senza la mossa pivot non conta', () => {
    const corv = mk('Corviknight', ['Roost', 'Brave Bird'], 'Pressure');
    expect(pivotChain([corv, rotom], held({ Corviknight: ['Grass'], 'Rotom-Wash': ['Fire'] }))).toBeNull();
  });

  it('chi para deve reggere davvero il tipo', () => {
    const corv = mk('Corviknight', ['U-turn', 'Roost'], 'Pressure');
    expect(pivotChain([corv, rotom], held({ Corviknight: [], 'Rotom-Wash': ['Fire'] }))).toBeNull();
  });
});

describe('pivot a catena in singolo: due pivot sfruttati, almeno uno para l\'altro (2026-12-24)', () => {
  // Slowking-Galar (Veleno/Psico) resiste a Fighting e Poison; Tornadus-Therian è immune a Ground, che fa male a Slowking-Galar
  const slowking = mk('Slowking-Galar', ['Chilly Reception'], 'Regenerator');
  const tornadus = mk('Tornadus-Therian', ['U-turn'], 'Regenerator');
  const link = (pivot: string) => ({ kind: 'slow' as const, pivot, move: 'U-turn', partners: [] });
  const by = held({ 'Tornadus-Therian': ['Ground'], 'Slowking-Galar': [] });

  it('basta che uno dei due pari un colpo all\'altro', () => {
    expect(pivotChain([slowking, tornadus], by)).toBeNull();
    expect(usedPivotChain([slowking, tornadus], [link('Slowking-Galar'), link('Tornadus-Therian')], by)!.members.sort()).toEqual(['Slowking-Galar', 'Tornadus-Therian']);
  });

  it('niente se uno dei due non è sfruttato, o se nessuno para niente', () => {
    expect(usedPivotChain([slowking, tornadus], [link('Slowking-Galar')], by)).toBeNull();
    expect(usedPivotChain([slowking, tornadus], [link('Slowking-Galar'), link('Tornadus-Therian')], held({}))).toBeNull();
  });
});

describe('i punti del pacchetto', () => {
  const heatran = mk('Heatran', [], 'Flash Fire');
  const zapdos = mk('Zapdos');
  const ferrothorn = mk('Ferrothorn');

  it('trio +3, coppia +2, core offensivo +2, pivot a catena +1', () => {
    expect([CORE_TRIO_POINTS, CORE_PAIR_POINTS, OFFENSIVE_CORE_POINTS, PIVOT_CHAIN_POINTS]).toEqual([3, 2, 2, 1]);
  });

  it('il core difensivo dà una voce sola, coi nomi', () => {
    const by = { Heatran: ['Fire', 'Ice', 'Rock', 'Normal', 'Fairy', 'Dragon'] as TypeName[], Ferrothorn: ['Water', 'Grass', 'Electric'] as TypeName[], Zapdos: ['Ground', 'Fighting', 'Bug'] as TypeName[] };
    const trio = defensiveCoreBonus(defensiveCore([heatran, ferrothorn, zapdos], held(by)), 'it');
    expect(trio).toHaveLength(1);
    expect(trio[0]).toMatchObject({ points: 3, catalog: 'coreDefense' });
    for (const name of ['Heatran', 'Ferrothorn', 'Zapdos']) expect(trio[0].text).toContain(name);
    const pair = defensiveCoreBonus(defensiveCore([heatran, zapdos], held({ Heatran: ['Ice', 'Rock', 'Fire', 'Normal', 'Fairy'], Zapdos: ['Ground', 'Fighting', 'Bug'] })), 'it');
    expect(pair[0]).toMatchObject({ points: 2, catalog: 'coreDefense' });
    expect(defensiveCoreBonus(null, 'it')).toEqual([]);
  });

  it('il core offensivo e il pivot a catena danno una voce ciascuno', () => {
    expect(offensiveCoreBonus({ members: ['Garchomp', 'Scizor'], cover: 1, ways: [] as never }, 'it')[0]).toMatchObject({ points: 2, catalog: 'coreOffense' });
    expect(offensiveCoreBonus(null, 'it')).toEqual([]);
    expect(pivotChainBonus({ members: ['Corviknight', 'Rotom-Wash'] }, 'it')[0]).toMatchObject({ points: 1, catalog: 'pivotChain' });
    expect(pivotChainBonus(null, 'it')).toEqual([]);
  });
});

describe('il pacchetto dentro il voto', () => {
  const team = importShowdown(`Heatran @ Leftovers
Ability: Flash Fire
EVs: 248 HP / 204 SpD / 56 Spe
Calm Nature
- Lava Plume
- Toxic
- Protect
- Earth Power

Ferrothorn @ Leftovers
Ability: Iron Barbs
EVs: 252 HP / 88 Def / 168 SpD
Relaxed Nature
- Stealth Rock
- Gyro Ball
- Leech Seed
- Protect

Zapdos @ Rocky Helmet
Ability: Pressure
EVs: 248 HP / 216 Def / 44 Spe
Bold Nature
- Hurricane
- Volt Switch
- Roost
- Defog

Garchomp @ Rocky Helmet
Ability: Rough Skin
EVs: 252 Atk / 4 SpD / 252 Spe
Jolly Nature
- Swords Dance
- Earthquake
- Scale Shot
- Fire Fang

Iron Valiant @ Booster Energy
Ability: Quark Drive
EVs: 252 SpA / 4 SpD / 252 Spe
Timid Nature
- Moonblast
- Aura Sphere
- Thunderbolt
- Calm Mind

Toxapex @ Black Sludge
Ability: Regenerator
EVs: 252 HP / 252 Def / 4 SpD
Bold Nature
- Scald
- Toxic
- Haze
- Recover`, 'it').sets;

  it('in singolo: al massimo un core difensivo e uno offensivo, e niente punti nascosti nella base', () => {
    const r = rateTeam(team, { ...fixtureData, formatId: 'ou' })!;
    const count = (key: string) => r.bonus.items.filter(i => i.catalog === key).length;
    expect(count('coreDefense')).toBeLessThanOrEqual(1);
    expect(count('coreOffense')).toBeLessThanOrEqual(1);
    expect(count('pivotChain')).toBeLessThanOrEqual(1);
    expect(count('coreDefense')).toBe(defensiveCore(team, heldByOf(r.defense.coverageTypes.rows)) ? 1 : 0);
    expect(count('coreOffense')).toBe(offensiveCore(team, teamOffense(team, { ...fixtureData, formatId: 'ou' }), r.needs.primary.map(f => f === 'attack')) ? 1 : 0);
    const weighted = r.areas.reduce((acc, a) => acc + (r.weights[a.key] ?? 0) * (a.value ?? 0), 0);
    // Le aree mostrate sono arrotondate: un punto di margine
    expect(Math.abs(r.base - weighted)).toBeLessThanOrEqual(1);
    expect(r.overall).toBe(Math.min(100, Math.max(0, r.base - r.penalty.total + r.bonus.total)));
  });

  it('il voto porta i core contati, per disegnarli; in doppio i due core del doppio (2026-12-08)', () => {
    const data = { ...fixtureData, formatId: 'ou' as const };
    const r = rateTeam(team, data)!;
    const def = defensiveCore(team, heldByOf(r.defense.coverageTypes.rows));
    expect(r.coreDefense?.members ?? null).toEqual(def?.members ?? null);
    expect(r.coreOffense?.members ?? null).toEqual(offensiveCore(team, teamOffense(team, data), r.needs.primary.map(f => f === 'attack'))?.members ?? null);
    const doubles = { ...fixtureData, formatId: 'natdexdoubles' as const };
    const d = rateTeam(team, doubles)!;
    expect(d.coreDefense).toBeNull();
    expect(d.coreOffense).toBeNull();
    expect(r.coreSynergy).toBeNull();
    expect(r.coreControl).toBeNull();
  });

  it('il catalogo ha le voci nuove al posto del vecchio core a tre; in doppio i core del doppio (2026-12-08)', () => {
    const singles = bonusMalusCatalog('it').map(e => e.key);
    expect(singles).toEqual(expect.arrayContaining(['coreDefense', 'coreOffense', 'pivotChain', 'pivotLink']));
    expect(singles).not.toContain('coreTrio');
    const doubles = bonusMalusCatalog('it', DOUBLES_RULES).map(e => e.key);
    expect(doubles).not.toContain('coreTrio');
    expect(doubles).toEqual(expect.arrayContaining(['coreSynergy', 'coreControl', 'pivotChain', 'pivotLink']));
    expect(doubles).not.toContain('coreDefense');
    expect(doubles).not.toContain('coreOffense');
    expect(singles).not.toContain('coreSynergy');
    expect(singles).not.toContain('coreControl');
  });

  it('i testi del catalogo riportano i punti', () => {
    const c = bonusMalusCatalog('it');
    const points = (key: string) => c.find(e => e.key === key)!.points;
    expect(points('coreDefense')).toContain('3');
    expect(points('coreDefense')).toContain('2');
    expect(points('coreOffense')).toContain('2');
    expect(points('pivotChain')).toContain('1');
  });
});
