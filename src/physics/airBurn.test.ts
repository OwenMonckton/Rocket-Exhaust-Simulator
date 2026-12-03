import { describe, expect, it } from 'vitest';
import { airBurn, burnInAir, burnNote } from './airBurn';
import { solvePair } from './chem/pair';
import { sanitize, simulate } from './engine';
import { getPreset } from './presets';
import { starterEngine, withEnergy } from './reshape';
import type { EngineConfig, FlightState, WorldId } from './types';
import { WORLDS, WORLD_IDS } from './worlds';
import { plumeParams } from '../render/plumeParams';

const exhaustOf = (fuel: string, oxidiser: string, of: number) => solvePair(fuel, oxidiser, of, 70, 20).exhaust;
const on = (world: WorldId | undefined, altitudeKm = 0): FlightState => ({ altitudeKm, throttle: 1, ...(world ? { world } : {}) });
const params = (cfg: EngineConfig, flight: FlightState) => plumeParams(cfg, simulate(cfg, flight), flight, 1);
/** A calculated engine burning `fuel` in `oxidiser`. */
const engine = (fuel: string, oxidiser: string, mixtureRatio: number) => sanitize({ ...starterEngine(), propellant: 'calculated', fuel, oxidiser, mixtureRatio } as EngineConfig);

describe('each world’s air', () => {
  it('is listed by what it is made of, in shares that make one', () => {
    for (const id of WORLD_IDS) expect(WORLDS[id].air.reduce((sum, a) => sum + a.share, 0), id).toBeCloseTo(1, 9);
    expect(WORLDS.earth.air).toContainEqual({ name: 'O2', share: 0.21 });
    expect(WORLDS.titan.air).toContainEqual({ name: 'CH4', share: 0.05 });
    expect(WORLDS.venus.air[0]).toEqual({ name: 'CO2', share: 0.965 });
    expect(WORLDS.mars.air[0].name).toBe('CO2');
  });
});

describe('an exhaust meeting the air', () => {
  it('burns on Earth when it has unburnt fuel in it, and nowhere else', () => {
    for (const rich of [exhaustOf('rp1', 'lox', 1.9), exhaustOf('h2', 'lox', 4), exhaustOf('ch4', 'lox', 2.8)]) {
      expect(airBurn(rich, 'earth').strength).toBeGreaterThan(0.8);
      for (const id of ['venus', 'mars', 'titan'] as const) expect(airBurn(rich, id), id).toMatchObject({ strength: 0, heat: 0 });
    }
  });

  it('burns on Titan when it has oxygen to spare: the air there is the fuel', () => {
    for (const lean of [exhaustOf('rp1', 'lox', 4.5), exhaustOf('h2', 'lox', 12)]) {
      const titan = airBurn(lean, 'titan');
      expect(titan.strength).toBeGreaterThan(0.4);
      // Fainter than fuel in Earth's air: only a twentieth of Titan's air is methane.
      expect(titan.strength).toBeLessThan(0.9);
      for (const id of ['earth', 'venus', 'mars'] as const) expect(airBurn(lean, id).strength, id).toBe(0);
    }
  });

  it('burns more the more oxygen is left over', () => {
    const a = airBurn(exhaustOf('h2', 'lox', 9), 'titan').heat;
    const b = airBurn(exhaustOf('h2', 'lox', 14), 'titan').heat;
    expect(b).toBeGreaterThan(a);
  });

  it('lets leftover fluorine burn even in carbon dioxide, and leave soot in methane', () => {
    const fluorine = exhaustOf('h2', 'lf2', 30);
    expect(airBurn(fluorine, 'mars').strength).toBeGreaterThan(0.5);
    expect(airBurn(fluorine, 'titan')).toMatchObject({ strength: 1, sooty: true });
    expect(airBurn(fluorine, 'earth').strength).toBe(0);
  });

  it('is nothing for an exhaust with no make-up, and the same answer asked twice', () => {
    expect(airBurn([], 'titan')).toEqual({ heat: 0, strength: 0, sooty: false });
    const lean = exhaustOf('h2', 'lox', 12);
    expect(airBurn(lean, 'titan')).toBe(airBurn(lean, 'titan'));
  });
});

describe('the flare an engine is drawn with on another world', () => {
  const lean = engine('h2', 'lox', 12);
  const rich = engine('h2', 'lox', 4);

  it('is there on Titan for an engine run with oxygen to spare, and thins out with the air', () => {
    const ground = params(lean, on('titan', 0));
    expect(ground.afterburn).toBeGreaterThan(0.4);
    expect(params(lean, on('titan', 200)).afterburn).toBeLessThan(0.1 * ground.afterburn);
    expect(params(lean, on('titan', 450)).afterburn).toBe(0);
    expect(params(rich, on('titan', 0)).afterburn).toBe(0);
    expect(params(lean, on('mars', 0)).afterburn).toBe(0);
  });

  it('leaves Earth’s as it was: unburnt fuel flares, spare oxygen does not', () => {
    expect(params(rich, on(undefined, 0)).afterburn).toBeGreaterThan(0);
    expect(burnInAir(rich, simulate(rich, on(undefined)), on(undefined))).toBeNull();
    expect(burnInAir(rich, simulate(rich, on('earth')), on('earth'))).toBeNull();
  });

  it('works for a tabled example from its own fuel and oxidiser', () => {
    const merlin = getPreset('merlin-1d')!.config;
    const titan = on('titan', 0);
    expect(simulate(merlin, titan).exhaust).toEqual([]);
    // As built it runs rich: nothing to burn in methane.
    expect(burnInAir(merlin, simulate(merlin, titan), titan)!.strength).toBe(0);
    // Its make-up was found, or there would be no line at all. Even leaned out as far as its
    // table goes, 3.4 to 1, it has no oxygen to spare.
    expect(burnNote(merlin, simulate(merlin, titan), titan)).toBe('Nothing in the exhaust burns in Titan\u2019s air.');
    const leaned = sanitize({ ...merlin, mixtureRatio: 4.5 });
    expect(leaned.mixtureRatio).toBe(3.4);
    expect(params(leaned, titan).afterburn).toBe(0);
  });

  it('is nothing for a thruster with no hot gas', () => {
    const ion = withEnergy(starterEngine(), 'ion');
    expect(burnInAir(ion, simulate(ion, on('titan', 500)), on('titan', 500))).toBeNull();
  });
});

describe('the line that says so', () => {
  const titan = on('titan', 0);
  it('names what burns, in whose air', () => {
    const lean = engine('h2', 'lox', 12);
    expect(burnNote(lean, simulate(lean, titan), titan)).toBe('The exhaust’s leftover oxygen burns in the methane of Titan’s air.');
    const fluorine = engine('h2', 'lf2', 30);
    expect(burnNote(fluorine, simulate(fluorine, titan), titan)).toBe('The exhaust’s leftover fluorine burns in the methane of Titan’s air, leaving soot.');
    expect(burnNote(fluorine, simulate(fluorine, on('mars')), on('mars'))).toBe('The exhaust’s leftover fluorine burns even in the carbon dioxide of Mars’s air.');
  });

  it('says when nothing does, and says nothing on Earth or in a vacuum', () => {
    const rich = engine('h2', 'lox', 4);
    expect(burnNote(rich, simulate(rich, titan), titan)).toBe('Nothing in the exhaust burns in Titan’s air.');
    expect(burnNote(rich, simulate(rich, on(undefined)), on(undefined))).toBe('');
    expect(burnNote(rich, simulate(rich, on('titan', 450)), on('titan', 450))).toBe('');
  });
});
