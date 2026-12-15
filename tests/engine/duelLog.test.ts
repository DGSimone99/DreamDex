import { describe, expect, it } from 'vitest';
import { duelLog, rollRisk, teamBreakthrough, type BreakStep, type DuelEvent } from '../../src/engine/breakthrough';
import { hitText } from '../../src/ui/meta/battleText';
import { importShowdown } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';
import { SAMPLE_TEAMS } from '../fixtures/sampleTeams';

/** Tutti i passi delle giocate e delle strade dei primi tre team d'esempio. */
function allSteps(): BreakStep[] {
  const out: BreakStep[] = [];
  for (const sample of SAMPLE_TEAMS.slice(0, 3)) {
    for (const row of teamBreakthrough(sample.team, fixtureData)!.rows) {
      out.push(...row.steps);
      for (const route of row.routes) out.push(...route.steps);
    }
  }
  return out;
}
const fought = (step: BreakStep) => ['ko', 'closes', 'stops'].includes(step.result) && ['hit', 'free', 'front'].includes(step.entry);
const withHp = (e: DuelEvent): e is Extract<DuelEvent, { meHp: number }> => 'meHp' in e;
const withFoe = (e: DuelEvent): e is Extract<DuelEvent, { foeHp: number }> => 'foeHp' in e;

describe('duelLog: lo scontro di un passo, rigiocato', () => {
  it('ogni passo con scontro si rigioca e finisce come il passo', () => {
    let n = 0;
    for (const step of allSteps().filter(fought)) {
      const log = duelLog(step);
      expect(log, step.species).not.toBeNull();
      const hp = log!.events.filter(withHp);
      const lastMe = hp[hp.length - 1].meHp;
      if (step.result === 'ko') expect(lastMe).toBeLessThanOrEqual(1e-9);
      else expect(Math.min(1, Math.max(0, lastMe) + log!.regen)).toBeCloseTo(step.hp, 9);
      if (step.result === 'closes') {
        const foe = log!.events.filter(withFoe);
        expect(foe[foe.length - 1].foeHp).toBeLessThanOrEqual(1e-9);
      }
      n++;
    }
    expect(n).toBeGreaterThan(50);
  });

  it('il primo evento: entrata sotto il colpo o gratis', () => {
    for (const step of allSteps().filter(fought)) {
      const events = duelLog(step)!.events;
      expect(events[0].kind).toBe('enter');
      if (step.entry === 'free') expect(events[1]?.kind ?? 'turn').toBe('turn');
      if (step.entry === 'hit') {
        const second = events[1];
        const ok = (second.kind === 'move' && second.side === 'foe' && second.onEntry === true)
          || (second.kind === 'setup' && second.side === 'foe') || (second.kind === 'status' && second.side === 'foe') || second.kind === 'turn';
        expect(ok, JSON.stringify(second)).toBe(true);
      }
    }
  });

  it('i turni hanno chi muove per primo e perché', () => {
    let speed = 0;
    for (const step of allSteps().filter(fought)) {
      const log = duelLog(step)!;
      for (const e of log.events) {
        if (e.kind !== 'turn') continue;
        expect(['speed', 'priority', 'prankster', 'last']).toContain(e.why);
        if (e.why === 'speed') {
          speed++;
          if (e.first === 'me') expect(log.meSpeed).toBeGreaterThan(0);
        }
      }
    }
    expect(speed).toBeGreaterThan(0);
  });

  it('il voto non cambia col diario (valori registrati; aggiornati il 2026-12-01 col sacrificio già in campo e senza i tuoi hazard sulla minaccia e col pivot lento qualsiasi; il 2026-12-02 col primo ingresso al buio; il 2026-12-09 con Unburden, i cali di statistiche e Sucker Punch; il 2026-12-10 col motore unico; il 2026-12-15 con le mosse pivot usate solo per uscire)', () => {
    const before = [74.77623120043636, 66.05878386510356, 83.38746163287654];
    before.forEach((value, k) => expect(teamBreakthrough(SAMPLE_TEAMS[k].team, fixtureData)!.value).toBe(value));
  });
});

const RAIN = `Pelipper @ Damp Rock
Ability: Drizzle
EVs: 248 HP / 252 Def / 8 SpD
Bold Nature
- Hurricane
- Surf
- U-turn
- Roost

Barraskewda @ Choice Band
Ability: Swift Swim
EVs: 252 Atk / 4 HP / 252 Spe
Adamant Nature
- Liquidation
- Close Combat
- Flip Turn
- Psychic Fangs

Grimmsnarl @ Light Clay
Ability: Prankster
EVs: 252 HP / 4 Atk / 252 SpD
Careful Nature
- Reflect
- Light Screen
- Spirit Break
- Parting Shot

Kingambit @ Black Glasses
Ability: Supreme Overlord
EVs: 200 HP / 252 Atk / 56 Spe
Adamant Nature
- Swords Dance
- Kowtow Cleave
- Sucker Punch
- Iron Head`;

describe('duelLog: i passi senza scontro', () => {
  it('chi porta il campo ha il suo diario con gli stessi numeri del passo', () => {
    const team = importShowdown(RAIN).sets;
    let found = 0;
    for (const row of teamBreakthrough(team, fixtureData)!.rows) {
      for (const step of [...row.steps, ...row.routes.flatMap(r => r.steps)]) {
        if (!step.carrier) continue;
        found++;
        const log = duelLog(step);
        expect(log, step.species).not.toBeNull();
        const events = log!.events;
        if (step.result === 'sets') {
          const taken = events.reduce((sum, e) => sum + (e.kind === 'enter' ? e.rocks : e.kind === 'move' && e.side === 'foe' ? e.damage : 0), 0);
          expect(taken).toBeCloseTo(1 - step.hp, 9);
        } else {
          const hp = events.filter(withHp);
          expect(hp[hp.length - 1].meHp).toBeLessThanOrEqual(1e-9);
        }
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('chi esce ha una riga sola', () => {
    const step: BreakStep = { species: 'Great Tusk', result: 'out', hp: 1, cost: 0, entry: 'front' };
    expect(duelLog(step)!.events).toEqual([{ kind: 'out' }]);
  });
});

describe('duelLog: le cause di fine turno', () => {
  it('la vita di fine turno del membro è attribuita a chi la dà davvero, non allo strumento che tiene', () => {
    const team = importShowdown(`Rillaboom @ Choice Band
Ability: Grassy Surge
EVs: 252 HP / 252 Atk / 4 SpD
Adamant Nature
- Grassy Glide
- Wood Hammer
- U-turn
- Knock Off`).sets;
    const sources = new Set<string>();
    for (const row of teamBreakthrough(team, fixtureData)!.rows) {
      for (const step of [...row.steps, ...row.routes.flatMap(r => r.steps)]) {
        for (const e of duelLog(step)?.events ?? []) if (e.kind === 'end' && e.side === 'me') sources.add(e.source);
      }
    }
    expect(sources.has('Choice Band')).toBe(false);
    expect([...sources].some(s => s.includes('Grassy Terrain'))).toBe(true);
  });
});

const TAUNT = `Tornadus-Therian @ Heavy-Duty Boots
Ability: Regenerator
EVs: 252 HP / 4 SpA / 252 Spe
Timid Nature
- Bleakwind Storm
- Taunt
- U-turn
- Knock Off

Grimmsnarl @ Leftovers
Ability: Prankster
EVs: 252 HP / 252 Def / 4 SpD
Impish Nature
- Taunt
- Thunder Wave
- Spirit Break
- Parting Shot

Garchomp @ Rocky Helmet
Ability: Rough Skin
EVs: 252 HP / 252 Def / 4 Spe
Impish Nature
- Earthquake
- Stealth Rock
- Dragon Tail
- Spikes`;

describe('duelLog: col Taunt', () => {
  it('anche dopo un Taunt (minaccia provocata quando entra il prossimo) il diario finisce come il passo', () => {
    const team = importShowdown(TAUNT).sets;
    let n = 0;
    for (const row of teamBreakthrough(team, fixtureData)!.rows) {
      for (const step of [...row.steps, ...row.routes.flatMap(r => r.steps)].filter(fought)) {
        const log = duelLog(step)!;
        const hp = log.events.filter(withHp);
        const last = hp[hp.length - 1].meHp;
        if (step.result === 'ko') expect(last, `${row.species} ${step.species}`).toBeLessThanOrEqual(1e-9);
        else expect(Math.min(1, Math.max(0, last) + log.regen), `${row.species} ${step.species}`).toBeCloseTo(step.hp, 9);
        n++;
      }
    }
    expect(n).toBeGreaterThan(10);
  });
  it('ogni colpo del diario ha il range dei roll: dal minimo al massimo, intorno al danno medio senza la precisione', () => {
    let seen = 0;
    for (const row of teamBreakthrough(SAMPLE_TEAMS[0].team, fixtureData)!.rows) for (const step of row.steps) for (const e of duelLog(step)?.events ?? []) {
      if (e.kind !== 'move' || e.damage <= 0 || e.min === undefined) continue;
      seen++;
      const perHit = e.damage / (e.acc ?? 1);
      expect(e.min).toBeLessThanOrEqual(perHit + 1e-9);
      expect(e.max!).toBeGreaterThanOrEqual(perHit - 1e-9);
      if (e.acc !== undefined) expect(e.acc).toBeLessThan(1);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('il numero sul colpito è il range come nella Matchup; senza range il danno medio', () => {
    const base = { kind: 'move' as const, side: 'foe' as const, move: 'Hydro Pump', damage: 0.42, meHp: 0.58, foeHp: 1 };
    expect(hitText({ ...base, min: 0.4801, max: 0.5649 })).toBe('−48–56%');
    expect(hitText({ ...base, min: 0.3, max: 0.3 })).toBe('−30%');
    expect(hitText(base)).toBe('−42%');
  });

  it('"dipende dai roll" dice solo cose che cambiano come finisce il passo', () => {
    for (const team of SAMPLE_TEAMS) for (const row of teamBreakthrough(team.team, fixtureData)!.rows) for (const step of row.steps) {
      const risk = rollRisk(step);
      if (!risk) continue;
      if (risk.unlucky === 'dies') expect(step.result).not.toBe('ko');
      if (risk.unlucky === 'noKill') expect(step.result).toBe('closes');
      // Cade (anche chiudendola: Destiny Bond, Rough Skin sul colpo del KO, 2026-12-10)
      if (risk.lucky === 'survives') expect(step.hp).toBe(0);
      if (risk.lucky === 'kills') expect(step.result).not.toBe('closes');
    }
  });
});
