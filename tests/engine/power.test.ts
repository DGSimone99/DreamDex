import { describe, expect, it } from 'vitest';
import { memberPower } from '../../src/engine/power';
import { emptySet, type TeamSet } from '../../src/engine/sets';

const set = (species: string, item = ''): TeamSet => ({ ...emptySet(species), item });

describe('forza dalle statistiche base', () => {
  it('offesa e robustezza sono percentili 0–100', () => {
    const tusk = memberPower(set('Great Tusk'))!;
    for (const v of [tusk.offense, tusk.bulk, tusk.power]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });

  it('un attaccante forte ha offesa alta, un wall ha robustezza alta', () => {
    expect(memberPower(set('Great Tusk'))!.offense).toBeGreaterThanOrEqual(75);
    expect(memberPower(set('Blissey'))!.bulk).toBeGreaterThanOrEqual(90);
    expect(memberPower(set('Blissey'))!.offense).toBeLessThan(25);
  });

  it('il lato forte pesa di più: un wall non affonda per l\'attacco basso', () => {
    const blissey = memberPower(set('Blissey'))!;
    expect(blissey.power).toBe(Math.round(0.65 * Math.max(blissey.offense, blissey.bulk) + 0.35 * Math.min(blissey.offense, blissey.bulk)));
    expect(blissey.power).toBeGreaterThan(60);
  });

  it('un Pokémon debole ha forza bassa', () => {
    expect(memberPower(set('Magikarp'))!.power).toBeLessThan(10);
  });

  it('una Mega usa le statistiche della forma Mega', () => {
    expect(memberPower(set('Lopunny', 'Lopunnite'))!.offense).toBeGreaterThan(memberPower(set('Lopunny'))!.offense);
  });

  it('Pokémon sconosciuto: nessun valore', () => {
    expect(memberPower(set('Fakemon-Xyz'))).toBeNull();
  });
});

describe('forza dal tipo di attacchi del set', () => {
  const withMoves = (species: string, moves: string[]): TeamSet => ({ ...emptySet(species), moves });

  it("l'offesa usa la statistica che il set sfrutta", () => {
    const special = memberPower(withMoves('Alakazam', ['Psychic', 'Focus Blast']))!;
    const physical = memberPower(withMoves('Alakazam', ['Close Combat', 'Body Slam']))!;
    expect(physical.offense).toBeLessThan(special.offense);
  });

  it('senza attacchi o con set misto conta la migliore delle due', () => {
    expect(memberPower(withMoves('Alakazam', ['Recover'])))
      .toEqual(memberPower(withMoves('Alakazam', ['Psychic', 'Close Combat'])));
  });
});

describe('forza con lo strumento della specie', () => {
  it('Marowak-Alola con Thick Club non è debole', () => {
    const mk = (item: string): TeamSet => ({ species: 'Marowak-Alola', item, ability: 'Lightning Rod', nature: 'Adamant', evs: { atk: 252, spe: 252 }, moves: ['Flare Blitz', 'Poltergeist', 'Bonemerang', 'Swords Dance'] });
    const club = memberPower(mk('Thick Club'))!, plain = memberPower(mk('Leftovers'))!;
    expect(club.power).toBeGreaterThanOrEqual(30);
    expect(club.power).toBeGreaterThan(plain.power);
  });
});

describe('il danno fisso (2026-12-03)', () => {
  const withMoves = (species: string, item: string, ability: string, moves: string[]): TeamSet => ({ ...emptySet(species), item, ability, moves });
  it('chi attacca solo a danno fisso conta come un attaccante medio', () => {
    const shade = memberPower(withMoves('Banette', 'Banettite', 'Prankster', ['Night Shade', 'Destiny Bond', 'Encore', 'Infestation']))!;
    const toss = memberPower(withMoves('Chansey', 'Eviolite', 'Natural Cure', ['Seismic Toss', 'Soft-Boiled', 'Toxic', 'Stealth Rock']))!;
    const medium = memberPower(withMoves('Banette', 'Banettite', 'Prankster', ['Night Shade', 'Shadow Claw']))!;
    // Il danno fisso non dipende dalla statistica: l'offesa è quella di un attacco medio (il mezzo del riferimento) con la sua velocità
    expect(shade.offense).toBeGreaterThan(31);
    expect(toss.offense).toBeGreaterThan(memberPower(withMoves('Chansey', 'Eviolite', 'Natural Cure', ['Soft-Boiled', 'Toxic']))!.offense);
    // Con un attacco vero accanto conta la statistica, come prima
    expect(medium.offense).toBe(memberPower(withMoves('Banette', 'Banettite', 'Prankster', ['Shadow Claw']))!.offense);
  });
});
