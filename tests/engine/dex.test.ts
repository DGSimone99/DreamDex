import { describe, expect, it } from 'vitest';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { effectiveStats, getMove, getSpecies, isLegal, moveNames, speciesNames, toID, withinGen } from '../../src/engine/dex';

const gen = (genLimit: number) => ({ ...DEFAULT_FORMAT, genLimit });

describe('dex', () => {
  it('toID normalizza i nomi', () => {
    expect(toID('U-turn')).toBe('uturn');
    expect(toID('Great Tusk')).toBe('greattusk');
  });

  it('trova specie esistenti e rifiuta quelle inesistenti', () => {
    expect(getSpecies('Great Tusk')?.types).toEqual(['Ground', 'Fighting']);
    expect(getSpecies('Fakemon-Xyz')).toBeNull();
    expect(getSpecies('')).toBeNull();
  });

  it('legalità National Dex OU', () => {
    expect(isLegal(getSpecies('Great Tusk')!)).toBe(true);
    expect(isLegal(getSpecies('Charizard-Mega-X')!)).toBe(true);
    expect(isLegal(getSpecies('Koraidon')!)).toBe(false); // AG
    expect(isLegal(getSpecies('Syclant')!)).toBe(false); // CAP
    expect(isLegal(getSpecies('Gengar-Gmax')!)).toBe(false); // Gigantamax: non esiste in National Dex
  });

  it('filtro per generazione di origine della specie o forma', () => {
    expect(withinGen(getSpecies('Garchomp')!, gen(4))).toBe(true);
    expect(withinGen(getSpecies('Great Tusk')!, gen(4))).toBe(false);
    expect(withinGen(getSpecies('Ninetales-Alola')!, gen(6))).toBe(false);
    expect(withinGen(getSpecies('Charizard-Mega-X')!, gen(6))).toBe(true);
    expect(isLegal(getSpecies('Rotom-Wash')!) && withinGen(getSpecies('Rotom-Wash')!, gen(4))).toBe(true);
  });

  it('mosse', () => {
    expect(getMove('Sucker Punch')?.priority).toBe(1);
    expect(getMove('Notamove')).toBeNull();
    expect(getMove('')).toBeNull();
  });

  it('elenchi per autocompletamento', () => {
    const species = speciesNames();
    expect(species).toContain('Great Tusk');
    expect(species).not.toContain('Syclant');
    expect(species).not.toContain('Charizard-Gmax');
    const moves = moveNames();
    expect(moves).toContain('Hidden Power');
    expect(moves).not.toContain('G-Max Wildfire');
  });
});

describe('statistiche con lo strumento', () => {
  const s = (species: string, item: string, ability = '') => ({ species, item, ability });
  it('Thick Club raddoppia l\'Attacco di Marowak-Alola', () => {
    expect(effectiveStats(s('Marowak-Alola', 'Thick Club', 'Lightning Rod')).atk).toBe(160);
    expect(effectiveStats(s('Marowak-Alola', 'Leftovers', 'Lightning Rod')).atk).toBe(80);
  });
  it('Light Ball raddoppia Attacco e Attacco Speciale di Pikachu', () => {
    const p = effectiveStats(s('Pikachu', 'Light Ball', 'Static'));
    expect([p.atk, p.spa]).toEqual([110, 100]);
  });
  it('Eviolite alza le difese solo a chi può ancora evolvere', () => {
    const p = effectiveStats(s('Porygon2', 'Eviolite', 'Trace'));
    expect([p.def, p.spd]).toEqual([135, 143]);
    const b = effectiveStats(s('Blissey', 'Eviolite', 'Natural Cure'));
    expect([b.def, b.spd]).toEqual([10, 135]);
  });
  it('gli strumenti di Clamperl', () => {
    expect(effectiveStats(s('Clamperl', 'Deep Sea Tooth', 'Shell Armor')).spa).toBe(148);
    expect(effectiveStats(s('Clamperl', 'Deep Sea Scale', 'Shell Armor')).spd).toBe(110);
  });
  it('gli strumenti di set (Choice, Assault Vest) non cambiano la forza', () => {
    expect(effectiveStats(s('Great Tusk', 'Choice Band', 'Protosynthesis')).atk).toBe(131);
  });
});
