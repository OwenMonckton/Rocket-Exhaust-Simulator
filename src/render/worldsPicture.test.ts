import { describe, expect, it } from 'vitest';
import { simulate } from '../physics/engine';
import { PRESETS, getPreset } from '../physics/presets';
import type { FlightState, WorldId } from '../physics/types';
import { WORLDS } from '../physics/worlds';
import { rumbleAir } from '../sim/stageRules';
import { airFor, plumeParams, simInputs } from './plumeParams';

const on = (world: WorldId | undefined, altitudeKm = 0): FlightState => ({ altitudeKm, throttle: 1, ...(world ? { world } : {}) });
const merlin = getPreset('merlin-1d')!.config;
const near = (got: number[], want: number[]) => got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 9));
const params = (flight: FlightState, cfg = merlin) => plumeParams(cfg, simulate(cfg, flight), flight, 1);

describe('Earth’s picture, unchanged', () => {
  it('has the sky it always had', () => {
    const ground = params(on(undefined, 0));
    expect(ground.skyTop).toEqual([0.16, 0.38, 0.74]);
    expect(ground.skyBottom).toEqual([0.56, 0.74, 0.93]);
    expect(ground.stars).toBe(0);
    const space = params(on(undefined, 100));
    near(space.skyTop, [0.0, 0.0, 0.015]);
    near(space.skyBottom, [0.008, 0.01, 0.03]);
    expect(space.stars).toBe(1);
  });

  it('gives every example the same plume and the same simulated air, named or not', () => {
    for (const p of PRESETS) {
      if (p.config.energy === 'ion' || p.config.energy === 'hall') continue;
      for (const km of [0, 30, 100]) {
        const plain = on(undefined, km);
        const named = on('earth', km);
        const r = simulate(p.config, plain);
        expect(plumeParams(p.config, r, named, 1), p.id).toEqual(plumeParams(p.config, r, plain, 1));
        if (r.failure) continue;
        expect(simInputs(p.config, r, 1, undefined, airFor(named)), p.id).toEqual(simInputs(p.config, r, 1));
      }
    }
    expect(airFor(on(undefined))).toEqual({ R: 287.05, T: 250 });
  });
});

describe('the other worlds’ pictures', () => {
  it('shows each world’s own sky at the surface, and black with stars above its air', () => {
    for (const id of ['venus', 'mars', 'titan'] as const) {
      const w = WORLDS[id];
      const ground = params(on(id, 0), getPreset('raptor-2')!.config);
      expect(ground.skyTop, id).toEqual(w.sky.top);
      expect(ground.skyBottom, id).toEqual(w.sky.horizon);
      expect(ground.stars, id).toBe(0);
      const top = params(on(id, w.vacuumKm));
      near(top.skyTop, [0.0, 0.0, 0.015]);
      expect(top.stars, id).toBe(1);
    }
  });

  it('lets unburnt fuel flare only in air with oxygen in it', () => {
    // What does burn in the other worlds' air is in physics/airBurn.test.ts.
    const rich = { ...merlin, mixtureRatio: 1.9 };
    expect(params(on(undefined, 0), rich).afterburn).toBeGreaterThan(0);
    expect(params(on('titan', 0), rich).afterburn).toBe(0);
    expect(params(on('mars', 0), rich).afterburn).toBe(0);
  });

  it('draws thick air no rougher or sootier than Earth’s sea level', () => {
    const raptor = getPreset('raptor-2')!.config;
    const venus = params(on('venus', 0), raptor);
    const earth = params(on(undefined, 0), raptor);
    expect(venus.soot).toBeCloseTo(earth.soot, 9);
    expect(venus.smoke).toBeCloseTo(earth.smoke, 9);
    // The same share of the air's part in the roughness; the rest is the nozzle's state.
    expect(venus.turbulence).toBeLessThanOrEqual(0.35 + 0.65 + 0.5 + 0.3 + 0.5);
    expect(rumbleAir(WORLDS.venus.pressure(0))).toBe(1);
    expect(rumbleAir(101325)).toBe(1);
    expect(rumbleAir(50662.5)).toBeCloseTo(0.5, 9);
    expect(rumbleAir(0)).toBe(0);
  });

  it('gives the gas simulation each world’s own air: cold Titan’s is denser for its pressure than Earth’s', () => {
    expect(airFor(on('titan', 0))).toEqual({ R: 299.1, T: 93.65 });
    expect(airFor(on('venus', 0)).T).toBeCloseTo(735.15, 6);
    const r = simulate(merlin, on(undefined, 0));
    const earth = simInputs(merlin, r, 1);
    const titan = simInputs(merlin, r, 1, undefined, airFor(on('titan', 0)));
    expect(titan.pAmb).toBe(earth.pAmb);
    expect(titan.rhoAmb).toBeGreaterThan(earth.rhoAmb);
    const venus = simInputs(merlin, r, 1, undefined, airFor(on('venus', 0)));
    expect(venus.rhoAmb).toBeLessThan(earth.rhoAmb);
  });
});
