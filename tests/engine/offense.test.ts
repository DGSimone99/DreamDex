import { describe, expect, it } from 'vitest';
import { memberOffense, ONE_USE_SHARE, ROLES_SETUP_SHARE, rolesMemberOffense, stepValue, teamOffense, Z_TYPES, type MemberOffense } from '../../src/engine/offense';
import { DEPTH } from '../../src/engine/depth';
import { koCredit, planCredit, selfStatChange } from '../../src/engine/offensePlan';
import { bestHit, type FieldCondition, type HitOptions, type Target } from '../../src/engine/damage';
import { coverageTargets } from '../../src/engine/coverage';
import type { TeamSet } from '../../src/engine/sets';
import { fixtureData, tusk } from '../fixtures/data';

const set = (species: string, item: string, ability: string, moves: string[], nature: string, evs: TeamSet['evs'], extra: Partial<TeamSet> = {}): TeamSet =>
  ({ species, item, ability, moves, nature, evs, ...extra });

const noStats = { stats: null, sets: null, formatId: 'ou' as const };
/** Il danno mostrato nelle tabelle: il colpo quando va a segno (al massimo il 100%) per la precisione. */
const shownHit = (s: TeamSet, t: Target) => { const h = bestHit(s, t, { turnByTurn: true }); return Math.min(1, h?.expected ?? 0) * (h?.accuracy ?? 1); };
const gen9 = { stats: null, sets: null, formatId: 'gen9ou' as const };
const chomp = set('Garchomp', 'Life Orb', 'Rough Skin', ['Earthquake', 'Stone Edge'], 'Adamant', { atk: 252, spe: 252 });
const blissey = set('Blissey', 'Heavy-Duty Boots', 'Natural Cure', ['Soft-Boiled', 'Toxic', 'Seismic Toss', 'Stealth Rock'], 'Bold', { hp: 252, def: 252 });
/** Somma dei danni % sui 18 bersagli: confronta il danno anche dove il credito resta 0. */
const damage = (m: MemberOffense) => m.hits.reduce((a, h) => a + h.pct, 0);
const meanCredit = (m: MemberOffense) => m.hits.reduce((a, h) => a + h.credit, 0) / m.hits.length;

describe('stepValue (misura dei Ruoli)', () => {
  it('0 sotto il 33%, 0,5 per un 3HKO, 1 per un 2HKO, 1,5 per un OHKO sicuro; le mosse OHKO mai 1,5', () => {
    expect(stepValue({ move: 'Earthquake', expected: 0.32, min: 0.3, max: 0.3 })).toBe(0);
    expect(stepValue({ move: 'Earthquake', expected: 0.34, min: 0.3, max: 0.3 })).toBe(0.5);
    expect(stepValue({ move: 'Earthquake', expected: 0.5, min: 0.45, max: 0.45 })).toBe(1);
    expect(stepValue({ move: 'Earthquake', expected: 1.2, min: 1, max: 1 })).toBe(1.5);
    expect(stepValue({ move: 'Sheer Cold', expected: 0.3, min: 1, max: 1 })).toBe(0);
    expect(stepValue(null)).toBe(0);
  });
});

describe('la danza giocata turno per turno', () => {
  // Steel Wing e Double Slap possono mancare: basta per giocare turno per turno. Una mossa in più non può togliere danno
  const hits = (moves: string[], species = 'Corviknight') => {
    const m = set(species, 'Leftovers', '', moves, 'Impish', { hp: 252, def: 252 });
    return memberOffense(m, [m], noStats)!.hits;
  };
  it('tiene la Difesa di Iron Defense per Body Press', () => {
    const before = hits(['Iron Defense', 'Body Press']), after = hits(['Iron Defense', 'Body Press', 'Steel Wing']);
    after.forEach((h, i) => expect(h.credit, `bersaglio ${i}`).toBeGreaterThanOrEqual(before[i].credit - 1e-9));
  });
  it('tiene Difesa e Difesa Speciale di Cosmic Power per Stored Power', () => {
    const before = hits(['Cosmic Power', 'Stored Power'], 'Clefable'), after = hits(['Cosmic Power', 'Stored Power', 'Double Slap'], 'Clefable');
    after.forEach((h, i) => expect(h.credit, `bersaglio ${i}`).toBeGreaterThanOrEqual(before[i].credit - 1e-9));
  });
});

describe('il credito', () => {
  it('il danno medio a turno, senza soglie; 1 col KO al primo colpo', () => {
    for (const d of [0, 0.1, 0.3, 0.49, 0.5, 0.51, 0.8, 0.99]) expect(planCredit(d, d, d)).toBeCloseTo(d);
    expect(planCredit(1, 1, 1)).toBe(1);
    expect(planCredit(1.4, 0, 0)).toBe(1);
    // Danza, poi KO: due turni su tre
    expect(planCredit(0, 1.2, 1.2)).toBeCloseTo(2 / 3);
  });
  it('un colpo più forte non vale mai meno di uno più debole', () => {
    const credits = Array.from({ length: 121 }, (_, k) => planCredit(k / 100, k / 100, k / 100));
    credits.forEach((c, k) => { if (k) expect(c).toBeGreaterThanOrEqual(credits[k - 1]); });
  });
  it('il KO nei primi due turni, a parte: il danno medio dal 50%, 0 sotto', () => {
    expect(koCredit(0.49, 0.49, 0.49)).toBe(0);
    expect(koCredit(0.5, 0.5, 0.5)).toBe(0.5);
    expect(koCredit(0, 1.2, 1.2)).toBe(0.5);
    expect(koCredit(1, 0, 0)).toBe(1);
  });

  it('le quote: nei tipi niente quota del setup (la giocata dei turni), Tera/Z un quarto nel Meta, profondità 70/20/10; i Ruoli tengono il setup a tre quarti', () => {
    expect(ONE_USE_SHARE).toBe(0.25);
    expect(DEPTH).toEqual([0.7, 0.2, 0.1]);
    expect(ROLES_SETUP_SHARE).toBe(0.75);
  });
});

describe('memberOffense', () => {
  it('il valore del membro è la media dei crediti sui 18 Pokémon medi', () => {
    const m = memberOffense(chomp, [chomp], noStats)!;
    expect(m.hits).toHaveLength(18);
    expect(m.hits.map(h => h.label)).toEqual(coverageTargets(noStats, 'types').map(t => t.label));
    expect(m.value).toBe(Math.round(100 * meanCredit(m)));
    // Con una mossa sola che non manca il credito viene dal danno di quel colpo
    const quake = { ...chomp, moves: ['Earthquake'] };
    for (const h of memberOffense(quake, [quake], noStats)!.hits) expect(h.credit).toBeCloseTo(planCredit(h.pct / 100, h.pct / 100, h.pct / 100), 1);
  });

  it('il danno di un bersaglio è quello della mossa che apre la giocata del voto, al massimo il 100%', () => {
    const m = memberOffense(chomp, [chomp], noStats)!;
    const targets = coverageTargets(noStats, 'types');
    // Il danno mostrato: il colpo quando va a segno (al massimo il 100%) per la precisione; senza KO in due turni il più forte
    targets.forEach((t, i) => {
      const h = m.hits[i];
      expect(h.pct).toBe(Math.floor(100 * shownHit(h.ko.vote ? { ...chomp, moves: [h.move!] } : chomp, t.set)));
    });
    const ninetales = set('Ninetales', 'Life Orb', 'Drought', ['Weather Ball', 'Encore'], 'Modest', { spa: 252, spe: 252 });
    for (const h of memberOffense(ninetales, [ninetales], noStats)!.hits) { expect(h.pct).toBeLessThanOrEqual(100); expect(h.credit).toBeLessThanOrEqual(1); }
  });

  it('una mossa speciale debole su un attaccante fisico non conta', () => {
    const plain = memberOffense(chomp, [chomp], fixtureData)!;
    const withWeak = memberOffense({ ...chomp, moves: [...chomp.moves, 'Earth Power'] }, [chomp], fixtureData)!;
    expect(withWeak.value).toBe(plain.value);
  });

  it('Body Press con Iron Defense è un setup, senza no', () => {
    const corv = set('Corviknight', 'Leftovers', 'Pressure', ['Body Press', 'Iron Defense', 'Roost'], 'Impish', { hp: 252, def: 252 });
    expect(memberOffense(corv, [corv], fixtureData)!.setupMove).toBe('Iron Defense');
    const noSetup = { ...corv, moves: ['Body Press', 'Roost', 'U-turn'] };
    expect(memberOffense(noSetup, [noSetup], fixtureData)!.setupMove).toBeNull();
  });

  it('la danza è un turno senza danno, poi due colpi più forti: alza il valore', () => {
    // Swords Dance raddoppia: due colpi doppi in tre turni fanno più di tre colpi normali
    const sd = { ...chomp, moves: ['Swords Dance', 'Earthquake', 'Stone Edge'] };
    const m = memberOffense(sd, [sd], noStats)!;
    expect(m.setupMove).toBe('Swords Dance');
    expect(m.value).toBeGreaterThan(memberOffense(chomp, [chomp], noStats)!.value);
    // Belly Drum: dopo la danza Azumarill manda KO in un colpo dove senza non arriva
    const azu = set('Azumarill', 'Sitrus Berry', 'Huge Power', ['Belly Drum', 'Aqua Jet', 'Play Rough'], 'Adamant', { hp: 252, atk: 252 });
    const drum = memberOffense(azu, [azu], noStats)!;
    const plain = { ...azu, moves: ['Aqua Jet', 'Play Rough'] };
    expect(drum.value).toBeGreaterThan(memberOffense(plain, [plain], noStats)!.value);
  });

  it('la pioggia del team alza il danno di chi ne gode; chi la porta con l\'abilità la ha piena', () => {
    const swim = set('Vaporeon', 'Leftovers', 'Water Absorb', ['Scald', 'Wish'], 'Bold', { hp: 252, def: 252 });
    const pelipper = set('Pelipper', 'Damp Rock', 'Drizzle', ['Hurricane', 'Hydro Pump', 'U-turn', 'Roost'], 'Modest', { hp: 248, spa: 252 });
    expect(damage(memberOffense(swim, [swim, pelipper], noStats)!)).toBeGreaterThan(damage(memberOffense(swim, [swim], noStats)!));
    const politoed = set('Politoed', 'Damp Rock', 'Drizzle', ['Scald'], 'Calm', { hp: 252, spd: 252 });
    const keenEye = { ...pelipper, ability: 'Keen Eye' };
    expect(damage(memberOffense(pelipper, [pelipper], fixtureData)!)).toBeGreaterThanOrEqual(damage(memberOffense(keenEye, [keenEye, politoed], fixtureData)!));
  });

  it('il sole di un compagno vale uguale da abilità o da mossa (Sunny Day), più di niente', () => {
    const fire = set('Arcanine', 'Leftovers', 'Intimidate', ['Flamethrower'], 'Bold', { hp: 252, def: 252 });
    const torkoal = set('Torkoal', 'Heat Rock', 'Drought', ['Lava Plume'], 'Bold', { hp: 252, def: 252 });
    const sunnyDay = set('Torkoal', 'Heat Rock', 'White Smoke', ['Lava Plume', 'Sunny Day'], 'Bold', { hp: 252, def: 252 });
    const none = damage(memberOffense(fire, [fire], noStats)!);
    const byMove = damage(memberOffense(fire, [fire, sunnyDay], noStats)!);
    const byAbility = damage(memberOffense(fire, [fire, torkoal], noStats)!);
    expect(byMove).toBeGreaterThan(none);
    expect(byMove).toBe(byAbility);
    expect(damage(memberOffense(fire, [fire, sunnyDay, torkoal], noStats)!)).toBe(byAbility);
  });

  it('il colpo intero col meteo del team si tiene a parte (teamPct) con chi lo porta, solo dove fa di più; il voto non cambia', () => {
    const fire = set('Arcanine', 'Leftovers', 'Intimidate', ['Flamethrower'], 'Bold', { hp: 252, def: 252 });
    const torkoal = set('Torkoal', 'Heat Rock', 'Drought', ['Lava Plume'], 'Bold', { hp: 252, def: 252 });
    const alone = memberOffense(fire, [fire], noStats)!;
    const withSun = memberOffense(fire, [fire, torkoal], noStats)!;
    expect(alone.hits.every(h => h.teamPct === null && h.teamVia === null)).toBe(true);
    const boosted = withSun.hits.filter(h => h.teamPct !== null);
    expect(boosted.length).toBeGreaterThan(0);
    for (const h of boosted) {
      expect(h.teamPct!).toBeGreaterThanOrEqual(h.plainPct);
      expect(h.teamVia).toEqual([{ condition: 'sun', species: 'Torkoal', via: 'Drought' }]);
    }
    // Chi porta il sole con la sua abilità lo ha già sempre: niente di "dal team"
    expect(memberOffense(torkoal, [fire, torkoal], noStats)!.hits.every(h => h.teamPct === null)).toBe(true);
  });

  it('il sole attivo pesa anche quando fa male (Acqua)', () => {
    const water = set('Kingdra', 'Choice Specs', 'Sniper', ['Hydro Pump', 'Draco Meteor'], 'Modest', { spa: 252, spe: 252 });
    const torkoal = set('Torkoal', 'Heat Rock', 'Drought', ['Lava Plume'], 'Bold', { hp: 252, def: 252 });
    expect(memberOffense(water, [water, torkoal], fixtureData)!.value).toBeLessThan(memberOffense(water, [water], fixtureData)!.value);
  });

  it('ogni membro usa il meteo del team che gli conviene: un Fuoco col sole anche se c\'è anche la pioggia', () => {
    const fire = set('Arcanine', 'Leftovers', 'Intimidate', ['Flamethrower'], 'Bold', { hp: 252, def: 252 });
    const pelipper = set('Pelipper', 'Damp Rock', 'Drizzle', ['Hurricane'], 'Modest', { hp: 248, spa: 252 });
    const torkoal = set('Torkoal', 'Heat Rock', 'Drought', ['Lava Plume'], 'Bold', { hp: 252, def: 252 });
    const sunOnly = damage(memberOffense(fire, [fire, torkoal], noStats)!);
    expect(sunOnly).toBeGreaterThan(damage(memberOffense(fire, [fire], noStats)!));
    expect(damage(memberOffense(fire, [fire, pelipper, torkoal], noStats)!)).toBe(sunOnly);
  });

  it('il Tera conta solo dove il formato lo permette', () => {
    const gambit = set('Kingambit', 'Black Glasses', 'Supreme Overlord', ['Kowtow Cleave', 'Sucker Punch', 'Iron Head'], 'Adamant', { hp: 252, atk: 252 });
    const tera = memberOffense({ ...gambit, teraType: 'Dark' }, [gambit], gen9)!;
    const plain = memberOffense(gambit, [gambit], gen9)!;
    expect(tera.oneUse).toEqual({ kind: 'tera', name: 'Dark' });
    expect(tera.value).toBeGreaterThan(plain.value);
    expect(memberOffense({ ...gambit, teraType: 'Dark' }, [gambit], noStats)!.value).toBe(memberOffense(gambit, [gambit], noStats)!.value);
  });

  it('la mossa Z conta allo stesso modo (National Dex)', () => {
    const kyurem = set('Kyurem', 'Groundium Z', 'Pressure', ['Earth Power', 'Ice Beam'], 'Timid', { spa: 252, spe: 252 });
    const m = memberOffense(kyurem, [kyurem], noStats)!;
    expect(m.oneUse).toEqual({ kind: 'z', name: 'Groundium Z' });
    expect(m.value).toBeGreaterThanOrEqual(memberOffense({ ...kyurem, item: '' }, [kyurem], noStats)!.value);
    expect(memberOffense(chomp, [chomp], noStats)!.oneUse).toBeNull();
  });

  it('Belly Drum e Curse sono setup', () => {
    const azu = set('Azumarill', 'Sitrus Berry', 'Huge Power', ['Belly Drum', 'Aqua Jet', 'Play Rough', 'Knock Off'], 'Adamant', { hp: 252, atk: 252 });
    const snorlax = set('Snorlax', 'Leftovers', 'Thick Fat', ['Curse', 'Body Slam', 'Rest', 'Sleep Talk'], 'Careful', { hp: 252, spd: 252 });
    expect(memberOffense(azu, [azu], fixtureData)!.setupMove).toBe('Belly Drum');
    expect(memberOffense(snorlax, [snorlax], fixtureData)!.setupMove).toBe('Curse');
  });

  it('il valore è lo stesso con e senza meta', () => {
    expect(memberOffense(chomp, [chomp], { ...fixtureData, ignoreMeta: true })!.value).toBe(memberOffense(chomp, [chomp], fixtureData)!.value);
  });

  it('una specie sconosciuta non conta; lo stesso set dà lo stesso risultato', () => {
    expect(memberOffense(set('Notamon', '', '', ['Tackle'], 'Hardy', {}), [tusk], fixtureData)).toBeNull();
    expect(memberOffense(chomp, [chomp], fixtureData)).toEqual(memberOffense({ ...chomp }, [chomp], fixtureData));
  });

  it('il colpo migliore di ogni membro è una delle sue mosse d\'attacco', () => {
    const team = teamOffense([chomp, blissey], noStats);
    expect(team.members[0].bestMove).toBe('Earthquake');
    expect(team.members[1].bestMove).toBe('Seismic Toss');
  });
});

describe('teamOffense: il pacchetto dei tipi', () => {
  it('profondità 70/20/10 per bersaglio, poi la media: un solo membro vale il 70% dei suoi crediti', () => {
    const team = teamOffense([chomp], noStats);
    expect(team.types.value).toBe(Math.round(100 * 0.7 * meanCredit(team.members[0])));
  });

  it('con tre membri contano tutti e tre, il migliore per primo', () => {
    const team = teamOffense([chomp, tusk, blissey], noStats);
    const credits = team.members.map(m => m.hits.map(h => h.credit));
    const expected = credits[0].map((_, i) => credits.map(c => c[i]).sort((a, b) => b - a).reduce((a, c, k) => a + DEPTH[k] * c, 0));
    expect(team.types.value).toBe(Math.round(100 * expected.reduce((a, b) => a + b, 0) / 18));
  });

  it('un supporto senza attacchi aggiunge 0 ma non abbassa il team', () => {
    const support = { ...blissey, moves: ['Soft-Boiled', 'Protect', 'Stealth Rock', 'Heal Bell'] };
    expect(teamOffense([chomp, tusk, support], noStats).types.value).toBe(teamOffense([chomp, tusk], noStats).types.value);
  });

  it('senza meta: Offesa = pacchetto', () => {
    const team = teamOffense([chomp, tusk], noStats);
    expect(team.value).toBe(team.types.value);
  });

  it('col meta: Offesa = pacchetto (il meta è l’area Meta a sé)', () => {
    const team = teamOffense([chomp, tusk], fixtureData);
    expect(team.value).toBe(team.types.value);
  });

  it('per ogni tipo: il livello del team e i migliori tre con credito; buchi dove nessuno lo manda KO in due colpi', () => {
    const team = teamOffense([chomp], noStats);
    expect(team.types.rows).toHaveLength(18);
    const electric = team.types.rows.find(r => r.label === 'Electric')!;
    expect(electric.best.map(b => [b.species, b.move])).toEqual([['Garchomp', 'Earthquake']]);
    expect(electric.level).toBe(Math.round(100 * 0.7 * electric.best[0].credit));
    // Il Volante, immune a Earthquake: lo colpisce Stone Edge
    expect(team.members[0].hits.find(h => h.label === 'Flying')!.move).toBe('Stone Edge');
    team.types.rows.forEach((row, i) => expect(team.types.holes.includes(row.label)).toBe(!team.members.some(m => m.hits[i].ko.vote)));
  });

  it('il setup alza l\'Offesa del team', () => {
    const azu = set('Azumarill', 'Sitrus Berry', 'Huge Power', ['Belly Drum', 'Aqua Jet', 'Play Rough'], 'Adamant', { hp: 252, atk: 252 });
    const team = teamOffense([azu, chomp], noStats);
    expect(team.value).toBeGreaterThan(teamOffense([{ ...azu, moves: ['Aqua Jet', 'Play Rough'] }, chomp], noStats).value);
  });

  it('un team senza mosse d\'attacco vale 0, senza NaN; un team incompleto dà un numero', () => {
    const wall = set('Toxapex', 'Black Sludge', 'Regenerator', ['Recover', 'Protect', 'Haze', 'Toxic Spikes'], 'Bold', { hp: 252, def: 252 });
    const team = teamOffense([wall], fixtureData);
    expect(team.types.value).toBe(0);
    expect(Number.isNaN(team.value)).toBe(false);
    expect(Number.isFinite(teamOffense([chomp], fixtureData).value)).toBe(true);
    expect(teamOffense([], noStats).value).toBe(0);
  });

  it('un membro sconosciuto si salta; senza statistiche si usa il tier', () => {
    const notamon = set('Notamon', '', '', ['Tackle'], 'Hardy', {});
    expect(teamOffense([tusk, notamon], fixtureData).value).toBe(teamOffense([tusk], fixtureData).value);
    expect(teamOffense([tusk], noStats).value).toBeGreaterThan(0);
  });

  it('Potenza, Coverage tipi e Wallbreaking non sono più nel team', () => {
    const team = teamOffense([chomp], fixtureData);
    for (const key of ['power', 'coverage', 'coverageTypes', 'referenceAttackers', 'wallbreaking', 'walls']) expect(key in team).toBe(false);
    for (const key of ['power', 'powerInGrade', 'coverTypes']) expect(key in team.members[0]).toBe(false);
  });
});

describe('i Ruoli', () => {
  it('usano ancora la vecchia misura del membro, setup compreso', () => {
    const gliscor = set('Gliscor', 'Toxic Orb', 'Poison Heal', ['Swords Dance', 'Earthquake', 'Facade', 'Protect'], 'Jolly', { hp: 244, atk: 12, spe: 252 });
    const old = rolesMemberOffense(gliscor, [gliscor], fixtureData)!;
    expect(old.wallbreakingGain).toBeGreaterThan(0);
    expect(old.setupMove).toBe('Swords Dance');
    expect(rolesMemberOffense(set('Notamon', '', '', ['Tackle'], 'Hardy', {}), [tusk], fixtureData)).toBeNull();
  });
});

describe('quello che si vede segue la giocata del voto (2026-12-19)', () => {
  const hitOn = (m: MemberOffense, type: string) => m.hits.find(h => h.label === type)!;
  it('un tipo che cade solo con la danza o la mossa Z non è scoperto, e la casella mostra quel colpo', () => {
    const azu = set('Azumarill', 'Sitrus Berry', 'Huge Power', ['Belly Drum', 'Aqua Jet'], 'Adamant', { hp: 252, atk: 252 });
    const m = memberOffense(azu, [azu], noStats)!;
    const danced = m.hits.filter(h => h.ko.vote && !h.ko.base);
    expect(danced.length).toBeGreaterThan(0);
    for (const h of danced) { expect(h.pct).toBe(100); expect(h.plainPct).toBeLessThan(100); }
    const { holes } = teamOffense([azu], noStats).types;
    danced.forEach(h => expect(holes).not.toContain(h.label));
  });
  it('un colpo dal 50% che non si ripete (Make It Rain a −1) non è un KO in due colpi: il tipo resta scoperto', () => {
    const ghold = set('Gholdengo', 'Leftovers', 'Good as Gold', ['Make It Rain'], 'Modest', { spa: 252, spe: 252 });
    const m = memberOffense(ghold, [ghold], noStats)!;
    const once = m.hits.filter(h => h.pct >= 50 && !h.ko.vote);
    expect(once.length).toBeGreaterThan(0);
    once.forEach(h => { expect(h.credit).toBeGreaterThan(0); expect(teamOffense([ghold], noStats).types.holes).toContain(h.label); });
  });
  it('il colpo semplice è senza il meteo del compagno; la casella e il voto lo contano intero', () => {
    const fire = set('Arcanine', 'Leftovers', 'Intimidate', ['Flamethrower'], 'Modest', { spa: 252, spe: 252 });
    const torkoal = set('Torkoal', 'Heat Rock', 'Drought', ['Lava Plume'], 'Bold', { hp: 252, def: 252 });
    const alone = memberOffense(fire, [fire], noStats)!, sun = memberOffense(fire, [fire, torkoal], noStats)!;
    sun.hits.forEach((h, i) => {
      expect(h.plainPct).toBe(alone.hits[i].plainPct);
      if (h.ko.vote) expect(h.pct).toBe(h.teamPct ?? h.plainPct);
    });
    expect(hitOn(sun, 'Grass').pct).toBeGreaterThan(hitOn(alone, 'Grass').pct - 1);
  });
});

describe('correzioni della revisione finale', () => {
  it('scoperto: nessuno lo manda KO in due colpi (sotto il 50%), ma il colpo conta per il danno che fa', () => {
    // Toxapex con Surf fa il 33,5% al Terra medio: conta per quello, e il Terra resta scoperto
    const pex = set('Toxapex', '', 'Regenerator', ['Surf'], 'Bold', { hp: 252, def: 252 });
    const team = teamOffense([pex], noStats);
    expect(team.members[0].hits.find(h => h.label === 'Ground')!.pct).toBeGreaterThan(30);
    const ground = team.types.rows.find(r => r.label === 'Ground')!;
    expect(ground.best).toMatchObject([{ species: 'Toxapex', ko: null }]);
    expect(ground.level).toBeGreaterThan(0);
    expect(team.types.holes).toContain('Ground');
    // Garchomp con Earthquake manda KO in due colpi l'Elettro medio: non è scoperto
    expect(teamOffense([pex, chomp], noStats).types.holes).not.toContain('Electric');
  });
});

describe('quanto porta ogni membro (la Generale)', () => {
  const pex = set('Toxapex', 'Black Sludge', 'Regenerator', ['Surf', 'Recover'], 'Bold', { hp: 252, def: 252 });

  it('i punti dei membri sommati danno il voto del team, col meta e senza', () => {
    for (const data of [fixtureData, noStats]) {
      const team = teamOffense([chomp, tusk, pex], data);
      expect(team.shares.reduce((a, s) => a + s.points, 0)).toBe(team.value);
    }
  });

  it('chi non porta crediti porta 0; il migliore porta di più', () => {
    const support = { ...blissey, moves: ['Soft-Boiled', 'Protect', 'Stealth Rock', 'Heal Bell'] };
    const team = teamOffense([chomp, support], noStats);
    expect(team.shares[1].points).toBe(0);
    expect(team.shares[0].points).toBe(team.value);
  });

  it('a pari merito su un bersaglio due membri si dividono il peso: due set uguali portano uguale', () => {
    const team = teamOffense([chomp, { ...chomp }], noStats);
    expect(Math.abs(team.shares[0].points - team.shares[1].points)).toBeLessThanOrEqual(1);
  });
});

describe('strumento Scelta nell\'Offesa: la mossa principale piena, le altre un turno in più (2026-11-28)', () => {
  const band = set('Garchomp', 'Choice Band', 'Rough Skin', ['Earthquake', 'Stone Edge'], 'Adamant', { atk: 252, spe: 252 });
  const targets = coverageTargets(noStats, 'types');
  const late = (x: number) => Math.min(1, x) / (1 + Math.min(1, x));
  it('la mossa principale (la migliore in media) vale come sempre', () => {
    const m = memberOffense(band, [band], noStats)!;
    expect(m.bestMove).toBe('Earthquake');
    const quake = m.hits.filter(h => h.move === 'Earthquake');
    expect(quake.length).toBeGreaterThan(8);
    for (const h of quake) {
      const x = bestHit({ ...band, moves: ['Earthquake'] }, targets.find(t => t.label === h.label)!.set)!.expected;
      expect(h.plainPct).toBe(Math.floor(100 * Math.min(1, x)));
    }
  });
  it('un\'altra mossa costa un turno (uscire e rientrare): il danno x vale x / (1 + x), mai più di metà', () => {
    const m = memberOffense(band, [band], noStats)!;
    const edge = m.hits.filter(h => h.move === 'Stone Edge');
    // Sul Volante Earthquake non fa niente: resta Stone Edge, scontata
    expect(edge.map(h => h.label)).toContain('Flying');
    for (const h of edge) {
      const hit = bestHit({ ...band, moves: ['Stone Edge'] }, targets.find(t => t.label === h.label)!.set, { turnByTurn: true })!;
      expect(h.plainPct).toBe(Math.floor(100 * late(hit.expected) * (hit.accuracy ?? 1)));
      expect(h.plainPct).toBeLessThanOrEqual(50);
      expect(h.plainRange).toBeNull();
    }
  });
  it('la mossa principale mostrata è quella del voto: con le Specs Iron Valiant resta su Moonblast, Focus Blast (può mancare) costa il cambio', () => {
    const valiant = set('Iron Valiant', 'Choice Specs', 'Quark Drive', ['Moonblast', 'Focus Blast'], 'Timid', { spa: 252, spe: 252 });
    const m = memberOffense(valiant, [valiant], noStats)!;
    expect(m.bestMove).toBe('Moonblast');
    for (const h of m.hits.filter(x => x.move === 'Focus Blast')) expect(h.pct).toBeLessThanOrEqual(50);
  });
  it('Gorilla Tactics blocca come uno strumento Scelta: le mosse non principali valgono al massimo metà', () => {
    const darm = (ability: string) => set('Darmanitan-Galar', 'Heavy-Duty Boots', ability, ['Icicle Crash', 'Earthquake'], 'Jolly', { atk: 252, spe: 252 });
    const locked = memberOffense(darm('Gorilla Tactics'), [darm('Gorilla Tactics')], noStats)!;
    const other = locked.hits.filter(h => h.move !== locked.bestMove && h.plainPct > 0);
    expect(other.length).toBeGreaterThan(0);
    for (const h of other) expect(h.plainPct).toBeLessThanOrEqual(50);
  });
  it('senza Scelta ogni mossa vale piena', () => {
    const m = memberOffense(chomp, [chomp], noStats)!;
    const flying = m.hits.find(h => h.label === 'Flying')!;
    expect(flying.move).toBe('Stone Edge');
    expect(flying.plainPct).toBe(Math.floor(100 * shownHit({ ...chomp, moves: ['Stone Edge'] }, targets.find(t => t.label === 'Flying')!.set)));
  });
});

describe('il logoramento (2026-12-03)', () => {
  it('memberOffense (2026-12-18): il logoramento a 6 turni non conta più, Blissey conta solo per il suo danno e non manda KO', () => {
    const m = memberOffense(blissey, [blissey], noStats)!;
    const water = m.hits.find(h => h.label === 'Water')!;
    expect(water.pct).toBeLessThan(50);
    expect(water.ko.vote).toBeNull();
    expect(water.credit).toBeLessThan(0.5);
  });
});

describe('le giocate dei primi tre turni (setup senza quote)', () => {
  it('la danza è un turno senza danno: danza e due colpi da 60% valgono la media dei tre turni', () => {
    expect(planCredit(0, 0.6, 0.6)).toBeCloseTo(0.4);
  });
  it('i colpi dopo tengono conto del calo: Draco Meteor 70% poi 35% va KO al secondo, la media fin lì; 60, 30 e 20% la media dei tre', () => {
    expect(planCredit(0.7, 0.35, 0.2)).toBeCloseTo(0.525);
    expect(planCredit(0.5, 0.25, 0.17)).toBeCloseTo(0.92 / 3);
  });
  it('quanto cambia l\'attacco di chi usa la mossa: Contrary rovescia, White Herb toglie il calo, Close Combat non tocca l\'attacco', () => {
    const latios = set('Latios', 'Life Orb', 'Levitate', ['Draco Meteor'], 'Timid', { spa: 252, spe: 252 });
    expect(selfStatChange(latios, 'Draco Meteor')).toEqual({ atk: 0, spa: -2 });
    expect(selfStatChange({ ...latios, item: 'White Herb' }, 'Draco Meteor')).toBeNull();
    const serperior = set('Serperior', 'Leftovers', 'Contrary', ['Leaf Storm'], 'Timid', { spa: 252, spe: 252 });
    expect(selfStatChange(serperior, 'Leaf Storm')).toEqual({ atk: -0, spa: 2 });
    expect(selfStatChange(latios, 'Close Combat')).toBeNull();
    expect(selfStatChange(latios, 'Torch Song')).toEqual({ atk: 0, spa: 1 });
  });
  it('Serperior con Contrary prende più credito di quanto dica il primo colpo; Latios con Draco Meteor meno', () => {
    const serperior = set('Serperior', 'Leftovers', 'Contrary', ['Leaf Storm', 'Glare'], 'Timid', { spa: 252, spe: 252 });
    const plainSerp = memberOffense({ ...serperior, ability: 'Overgrow', moves: ['Energy Ball', 'Glare'] }, [serperior], noStats)!;
    const contrary = memberOffense(serperior, [serperior], noStats)!;
    expect(contrary.value).toBeGreaterThan(plainSerp.value);
    const latios = set('Latios', 'Choice Specs', 'Levitate', ['Draco Meteor'], 'Timid', { spa: 252, spe: 252 });
    const herb = { ...latios, item: 'White Herb' };
    expect(memberOffense({ ...latios, item: 'Leftovers' }, [latios], noStats)!.value).toBeLessThan(memberOffense(herb, [herb], noStats)!.value);
  });
});

describe('mossa Z e Tera nei primi tre turni', () => {
  it('la mossa Z una volta sola: Z al primo turno, poi il colpo normale', () => {
    const zama = set('Zamazenta', 'Darkinium Z', 'Dauntless Shield', ['Crunch', 'Close Combat'], 'Jolly', { atk: 252, spe: 252 });
    const withZ = memberOffense(zama, [zama], noStats)!;
    const noZ = memberOffense({ ...zama, item: 'Leftovers' }, [zama], noStats)!;
    expect(withZ.value).toBeGreaterThanOrEqual(noZ.value);
    // Mai più di Z due volte di fila
    const twice = coverageTargets(noStats, 'types').map(t => bestHit(zama, t.set, { z: true })?.expected ?? 0);
    withZ.hits.forEach((h, i) => expect(h.credit).toBeLessThanOrEqual(planCredit(twice[i], twice[i], twice[i]) + 1e-9));
  });
  it('la mossa Z vale solo sui 3 tipi dove il livello del team sale di più, anche con due mosse Z in squadra', () => {
    const kyurem = set('Kyurem', 'Groundium Z', 'Pressure', ['Earth Power', 'Ice Beam'], 'Timid', { spa: 252, spe: 252 });
    const zama = set('Zamazenta', 'Darkinium Z', 'Dauntless Shield', ['Crunch', 'Close Combat'], 'Jolly', { atk: 252, spe: 252 });
    for (const team of [[kyurem], [kyurem, blissey], [kyurem, zama]]) {
      const { members } = teamOffense(team, noStats);
      const bare = teamOffense(team.map(s => (/ Z$/.test(s.item) ? { ...s, item: '' } : s)), noStats).members;
      expect(members.flatMap(m => m.hits.filter(h => h.zCounts))).toHaveLength(Z_TYPES);
      members.forEach((m, k) => m.hits.forEach((h, i) => {
        if (!h.zCounts) expect(h.credit).toBeCloseTo(bare[k].hits[i].credit);
        else expect(h.credit).toBeGreaterThan(bare[k].hits[i].credit);
      }));
    }
  });
  it('un compagno che manda già KO in un colpo: lì la mossa Z non serve e vale altrove', () => {
    const kyurem = set('Kyurem', 'Groundium Z', 'Pressure', ['Earth Power', 'Ice Beam'], 'Timid', { spa: 252, spe: 252 });
    const alone = memberOffense(kyurem, [kyurem], noStats)!.hits.filter(h => h.zCounts).map(h => h.label);
    const band = { ...chomp, item: 'Choice Band' };
    const team = teamOffense([kyurem, band, { ...band, species: 'Excadrill', ability: 'Mold Breaker', moves: ['Earthquake', 'Iron Head'] }], noStats);
    const ohko = team.members[1].hits.filter(h => h.credit === 1).map(h => h.label);
    const placed = team.members[0].hits.filter(h => h.zCounts).map(h => h.label);
    expect(alone).toHaveLength(Z_TYPES);
    expect(placed.filter(l => ohko.includes(l)).length).toBeLessThanOrEqual(alone.filter(l => ohko.includes(l)).length);
  });
  it('il Tera resta attivo tutta la partita: vale su tutti i tipi', () => {
    const gambit = set('Kingambit', 'Black Glasses', 'Supreme Overlord', ['Kowtow Cleave', 'Iron Head'], 'Adamant', { hp: 252, atk: 252 }, { teraType: 'Dark' });
    const bare = memberOffense({ ...gambit, teraType: undefined }, [gambit], gen9)!;
    const up = memberOffense(gambit, [gambit], gen9)!.hits.filter((h, i) => h.credit > bare.hits[i].credit + 1e-9);
    expect(up.length).toBeGreaterThan(Z_TYPES);
  });
});

describe('il danno di fine turno nei tre turni (al posto del logoramento a 6 turni)', () => {
  const target = (type: string) => coverageTargets(noStats, 'types').find(t => t.label === type)!.set;
  it('Salt Cure: il colpo più un quarto a fine turno su Acqua e Acciaio', () => {
    const lux = set('Garganacl', 'Leftovers', 'Purifying Salt', ['Salt Cure', 'Recover'], 'Adamant', { hp: 4, atk: 252, spe: 252 });
    const x = bestHit(lux, target('Water'))!.expected;
    const water = memberOffense(lux, [lux], noStats)!.hits.find(h => h.label === 'Water')!;
    expect(water.credit).toBeCloseTo(planCredit(x + 0.25, x + 0.25, x + 0.25));
    // Garganacl fa il 17%: con un quarto a fine turno 42% a turno, in due turni non arriva al KO
    expect(water.ko.vote).toBeNull();
  });
  it('Toxic da solo: 1, 2 e 3 sedicesimi nei tre turni, niente su Veleno e Acciaio', () => {
    const pex = set('Toxapex', 'Black Sludge', 'Regenerator', ['Toxic', 'Recover'], 'Bold', { hp: 252, def: 252 });
    for (const h of memberOffense(pex, [pex], noStats)!.hits) {
      expect(h.credit).toBeCloseTo(['Poison', 'Steel'].includes(h.label) ? 0 : planCredit(1 / 16, 2 / 16, 3 / 16));
      expect(h.ko.vote).toBeNull();
    }
  });
});

describe('le mosse speciali turno per turno (2026-12-18)', () => {
  const targets = () => coverageTargets(noStats, 'types');
  const raw = (s: TeamSet, t: Target, boosts?: HitOptions['boosts']) => Math.min(1, bestHit(s, t, { turnByTurn: true, boosts })?.expected ?? 0);
  const credits = (s: TeamSet) => memberOffense(s, [s], noStats)!.hits.map(h => h.credit);
  const acc = (s: TeamSet, t: Target) => bestHit(s, t, { turnByTurn: true })?.accuracy ?? 1;
  it('Explosion conta solo se manda KO al primo colpo; Hyper Beam salta il turno dopo', () => {
    const boom = set('Metagross', 'Life Orb', 'Clear Body', ['Explosion'], 'Adamant', { atk: 252, spe: 252 });
    credits(boom).forEach((c, i) => expect(c).toBeCloseTo(raw(boom, targets()[i].set) >= 1 ? 1 : 0));
    const beam = set('Porygon-Z', 'Choice Specs', 'Adaptability', ['Hyper Beam'], 'Modest', { spa: 252, spe: 252 });
    credits(beam).forEach((c, i) => {
      // Al 90%: colpisce e ricarica, poi il terzo turno; se manca riprova subito
      const a = acc(beam, targets()[i].set), x = raw(beam, targets()[i].set);
      const hit = a * planCredit(x, 0, x) + (1 - a) * planCredit(x, 0, 0);
      const miss = a * planCredit(0, x, 0) + (1 - a) * a * planCredit(0, 0, x);
      expect(c).toBeCloseTo(a * hit + (1 - a) * miss);
    });
  });
  it('Explosion conta solo dove senza di lei il bersaglio non va KO in due turni', () => {
    const lax = set('Snorlax', 'Leftovers', 'Thick Fat', ['Body Slam', 'Self-Destruct'], 'Adamant', { hp: 252, atk: 252 });
    const slam = { ...lax, moves: ['Body Slam'] };
    const boom = { ...lax, moves: ['Self-Destruct'] };
    credits(lax).forEach((c, i) => {
      const t = targets()[i].set, x = raw(slam, t);
      expect(c).toBeCloseTo(x < 0.5 && raw(boom, t) >= 1 ? 1 : planCredit(x, x, x));
    });
  });
  it('Solar Beam senza sole: carica al primo turno, colpisce al secondo e ricarica; col sole suo è piena', () => {
    const venu = set('Venusaur', 'Life Orb', 'Overgrow', ['Solar Beam'], 'Modest', { spa: 252, spe: 252 });
    credits(venu).forEach((c, i) => expect(c).toBeCloseTo(planCredit(0, raw(venu, targets()[i].set), 0)));
    const nine = set('Ninetales', 'Life Orb', 'Drought', ['Solar Beam'], 'Modest', { spa: 252, spe: 252 });
    credits(nine).forEach((c, i) => expect(c).toBeCloseTo(planCredit(...Array(3).fill(raw(nine, targets()[i].set)))));
  });
  it('Meteor Beam: il turno di carica alza l’Attacco Speciale, il colpo arriva a +1', () => {
    const s = set('Archaludon', 'Leftovers', 'Stamina', ['Meteor Beam'], 'Modest', { spa: 252, spe: 252 });
    // Meteor Beam al 90%: il colpo del secondo turno può mancare
    credits(s).forEach((c, i) => expect(c).toBeCloseTo(acc(s, targets()[i].set) * planCredit(0, raw(s, targets()[i].set, { spa: 1 }), 0)));
  });
  it('una mossa pivot non si usa due volte di fila: dopo U-turn il Pokémon è uscito, ma U-turn può chiudere il KO', () => {
    const solo = set('Scizor', 'Life Orb', 'Technician', ['U-turn'], 'Adamant', { hp: 252, atk: 252 });
    const halves = targets().filter(t => raw(solo, t.set) >= 0.5 && raw(solo, t.set) < 1);
    expect(halves.length).toBeGreaterThan(0);
    credits(solo).forEach((c, i) => expect(c).toBeCloseTo(planCredit(raw(solo, targets()[i].set), 0, 0)));
    const both = { ...solo, moves: ['U-turn', 'Bullet Punch'] };
    const punch = { ...solo, moves: ['Bullet Punch'] };
    credits(both).forEach((c, i) => {
      const u = raw(solo, targets()[i].set), p = raw(punch, targets()[i].set);
      expect(c).toBeCloseTo(Math.max(planCredit(p, p, p), planCredit(p, p, u), planCredit(p, u, 0), planCredit(u, 0, 0)));
    });
  });
  it('Fake Out solo al primo turno', () => {
    const s = set('Mienshao', 'Life Orb', 'Regenerator', ['Fake Out'], 'Jolly', { atk: 252, spe: 252 });
    credits(s).forEach((c, i) => expect(c).toBeCloseTo(planCredit(raw(s, targets()[i].set), 0, 0)));
  });
  it('Knock Off: il ×1,5 solo al primo colpo, poi lo strumento non c’è più', () => {
    const s = set('Weavile', 'Life Orb', 'Pressure', ['Knock Off'], 'Jolly', { atk: 252, spe: 252 });
    credits(s).forEach((c, i) => {
      const t = targets()[i].set;
      expect(c).toBeCloseTo(planCredit(raw(s, t), raw(s, { ...t, item: '' }), raw(s, { ...t, item: '' })));
    });
    expect(credits(s).some((c, i) => c < planCredit(...Array(3).fill(raw(s, targets()[i].set))) - 1e-9)).toBe(true);
  });
});

describe('Future Sight nei tre turni', () => {
  it('colpisce alla fine del terzo turno: un colpo solo in tre turni, mai un KO in due', () => {
    const s = set('Slowking-Galar', 'Heavy-Duty Boots', 'Regenerator', ['Future Sight'], 'Modest', { hp: 252, spa: 252 });
    const targets = coverageTargets(noStats, 'types');
    memberOffense(s, [s], noStats)!.hits.forEach((h, i) => {
      expect(h.credit).toBeCloseTo(planCredit(0, 0, Math.min(1, bestHit(s, targets[i].set, { turnByTurn: true })?.expected ?? 0)));
      expect(h.ko.vote).toBeNull();
    });
  });
});

describe('la precisione turno per turno (2026-12-18)', () => {
  it('Focus Blast: ogni caso (colpisce o manca) giudicato coi tre turni, poi la media pesata', () => {
    const s = set('Alakazam', 'Life Orb', 'Magic Guard', ['Focus Blast'], 'Timid', { spa: 252, spe: 252 });
    const targets = coverageTargets(noStats, 'types');
    memberOffense(s, [s], noStats)!.hits.forEach((h, i) => {
      const hit = bestHit(s, targets[i].set, { turnByTurn: true })!;
      const x = Math.min(1, hit.expected), a = hit.accuracy ?? 1;
      expect(a).toBeCloseTo(0.7);
      // Gli otto casi dei tre turni, ognuno con la sua probabilità
      let want = 0;
      for (const p of [0, 1]) for (const q of [0, 1]) for (const r of [0, 1]) want += [p, q, r].reduce((acc, on) => acc * (on ? a : 1 - a), 1) * planCredit(p * x, q * x, r * x);
      expect(h.credit).toBeCloseTo(want);
    });
  });
});

describe('il meteo dei compagni nei tre turni', () => {
  const kingdra = set('Kingdra', 'Choice Specs', 'Swift Swim', ['Surf'], 'Modest', { spa: 252, spe: 252 });
  const pelipper = (item: string) => set('Pelipper', item, 'Drizzle', ['Hurricane', 'U-turn', 'Roost'], 'Bold', { hp: 248, def: 252 });
  const targets = coverageTargets(noStats, 'types');
  const hit = (t: Target, conditions: FieldCondition[]) => Math.min(1, bestHit(kingdra, t, { turnByTurn: true, conditions })?.expected ?? 0);
  it('dal compagno: la pioggia al primo turno, poi senza (chi la porta deve prima uscire)', () => {
    memberOffense(kingdra, [kingdra, pelipper('Leftovers')], noStats)!.hits.forEach((h, i) =>
      expect(h.credit).toBeCloseTo(planCredit(hit(targets[i].set, ['rain']), hit(targets[i].set, []), hit(targets[i].set, []))));
  });
  it('in doppio la pioggia del compagno dura tutti e tre i turni anche senza roccia', () => {
    const doubles = { ...noStats, formatId: 'gen9doublesou' as const };
    const value = (item: string, data: typeof noStats | typeof doubles) => memberOffense(kingdra, [kingdra, pelipper(item)], data)!.hits.map(h => h.credit);
    expect(value('Leftovers', doubles)).toEqual(value('Damp Rock', doubles));
    expect(value('Leftovers', noStats)).not.toEqual(value('Damp Rock', noStats));
  });
  it('con la Damp Rock la pioggia dura: tutti e tre i turni', () => {
    memberOffense(kingdra, [kingdra, pelipper('Damp Rock')], noStats)!.hits.forEach((h, i) =>
      expect(h.credit).toBeCloseTo(planCredit(...Array(3).fill(hit(targets[i].set, ['rain'])))));
  });
  it('anche la mossa Z del primo turno prende la pioggia intera', () => {
    const z = { ...kingdra, item: 'Waterium Z' };
    memberOffense(z, [z, pelipper('Leftovers')], noStats)!.hits.forEach((h, i) => {
      const big = Math.min(1, bestHit(z, targets[i].set, { turnByTurn: true, z: true, conditions: ['rain'] })?.expected ?? 0);
      const at = (conditions: FieldCondition[]) => Math.min(1, bestHit(z, targets[i].set, { turnByTurn: true, conditions })?.expected ?? 0);
      expect(h.credit).toBeCloseTo(Math.max(planCredit(at(['rain']), at([]), at([])), h.zCounts ? planCredit(big, at([]), at([])) : 0));
    });
  });
  it('il meteo attivo vale anche quando fa male: Fuoco nella pioggia', () => {
    const fire = set('Heatran', 'Choice Specs', 'Flash Fire', ['Fire Blast'], 'Modest', { spa: 252, spe: 252 });
    expect(memberOffense(fire, [fire, pelipper('Damp Rock')], noStats)!.value).toBeLessThan(memberOffense(fire, [fire], noStats)!.value);
  });
});
