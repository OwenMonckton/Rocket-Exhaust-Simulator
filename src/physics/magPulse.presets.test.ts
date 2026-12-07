// The two magnetic pulse examples: Mini-Mag Orion (Ewig and Andrews, 2003) and Daedalus (BIS, 1978).
import { describe, expect, it } from 'vitest';
import { simulate } from './engine';
import { PRESETS, getPreset } from './presets';
import { KT_J } from './pulse';
import { createStore, defaultState } from '../state/store';
import { cardFigure, pickerGroups, silhouettePath } from '../ui/picker';

const space = { altitudeKm: 100, throttle: 1 };

describe('Daedalus’s second stage', () => {
  const second = getPreset('daedalus-2')!;
  const r = simulate(second.config, space);

  it('carries the design’s figures: 250 pellets a second of 0.288 g in a nozzle 40 m across', () => {
    expect(second.name).toBe('Daedalus stage 2');
    expect(second.config).toMatchObject({ energy: 'magpulse', propellant: 'pellet-fusion', pulseMassKg: 0.000288, pulseRate: 250, exitDia: 40, coilCurrentMA: 12 });
    expect(second.published).toEqual({ thrustKN: 663, atVacuum: true, ispVac: 939000 });
  });
  it('takes its energy from how much of each pellet burns, not from its thrust', () => {
    // 0.133 of a 0.288 g pellet of deuterium and helium-3, at 3.53e14 J/kg: 13.5 GJ.
    expect((second.config.pulseYieldKt * KT_J) / 1e9).toBeCloseTo(13.5, 6);
    expect(0.133 * 0.000288 * 3.53e14 / 1e9).toBeCloseTo(13.5, 1);
  });
  it('so is a check of the model, and comes within 0.6% of the published thrust and efficiency', () => {
    expect(r.thrust / 663e3 - 1).toBeGreaterThan(0);
    expect(r.thrust / 663e3 - 1).toBeLessThan(0.006);
    expect(Math.abs(r.isp / (9.21e6 / 9.80665) - 1)).toBeLessThan(0.006);
  });
  it('runs with room to spare: 59% on the field, 37% on heating, 66% on the igniter', () => {
    expect(r.failure).toBeNull();
    expect(r.limits.structural).toBeCloseTo(0.59, 2);
    expect(r.limits.heating).toBeCloseTo(0.37, 2);
    expect(r.limits.instability).toBeCloseTo(0.66, 2);
    // The igniter is the design's 0.4 GJ of beams.
    expect(r.magPulse!.igniterJ / 1e9).toBeCloseTo(0.4, 1);
  });
  it('says what it is a check of, and what is assumed', () => {
    expect(second.blurb).toMatch(/second stage/);
    expect(second.blurb).toMatch(/not fitted/);
    expect(second.blurb).toMatch(/12 MA .*assum/);
    expect(cardFigure(second)).toMatch(/^666 kN, 943,\d{3} s in vacuum$/);
    expect(silhouettePath(second.config)).toMatch(/^M[^N]*$/);
  });
});

describe('the magnetic pulse examples', () => {
  const mini = getPreset('mini-mag-orion')!;
  const daedalus = getPreset('daedalus')!;

  it('are listed last among the nuclear engines, making twenty-five in all', () => {
    const nuclear = pickerGroups().find((g) => g.title === 'Nuclear')!.presets.map((p) => p.id);
    expect(nuclear).toEqual(['nerva', 'nswr', 'orion-10m', 'orion-20m', 'mini-mag-orion', 'daedalus', 'daedalus-2', 'fusion-driven-rocket', 'z-pinch', 'vista', 'ffre', 'ffre-disks']);
    expect(PRESETS).toHaveLength(30);
  });

  it('carry the designs’ figures', () => {
    expect(mini.config).toMatchObject({ energy: 'magpulse', propellant: 'pellet-fission', pulseMassKg: 11.2, pulseRate: 1, exitDia: 10, coilCurrentMA: 50 });
    expect((mini.config.pulseYieldKt * KT_J) / 1e9).toBeCloseTo(280, 6);
    expect(daedalus.config).toMatchObject({ energy: 'magpulse', propellant: 'pellet-fusion', pulseMassKg: 0.00284, pulseRate: 250, exitDia: 100, coilCurrentMA: 27 });
    expect((daedalus.config.pulseYieldKt * KT_J) / 1e9).toBeCloseTo(175, 6);
  });

  it('come within 0.3% of the published thrust and efficiency', () => {
    for (const p of [mini, daedalus]) {
      const r = simulate(p.config, space);
      expect(Math.abs(r.thrust / (p.published.thrustKN * 1000) - 1), p.id).toBeLessThan(0.003);
      expect(Math.abs(r.isp / p.published.ispVac - 1), p.id).toBeLessThan(0.003);
    }
  });

  it('run in a vacuum with room to spare', () => {
    for (const p of [mini, daedalus]) {
      const r = simulate(p.config, space);
      expect(r.failure, p.id).toBeNull();
      expect(Math.max(r.limits.structural, r.limits.heating, r.limits.instability), p.id).toBeLessThan(0.85);
    }
  });

  it('say what is second-hand and what was left out', () => {
    expect(daedalus.blurb).toMatch(/second stage/);
    expect(daedalus.blurb).not.toMatch(/not modelled/);
    expect(daedalus.blurb).toMatch(/second hand/);
    expect(mini.blurb).toMatch(/11\.2 kg/);
  });

  it('show a figure and an outline on their cards', () => {
    expect(cardFigure(mini)).toBe('1,100 kN, 10,017 s in vacuum');
    expect(cardFigure(daedalus)).toMatch(/^7,53\d kN, 1,08\d,\d{3} s in vacuum$/);
    for (const p of [mini, daedalus]) {
      expect(silhouettePath(p.config)).toMatch(/^M/);
      expect(silhouettePath(p.config)).not.toMatch(/NaN/);
    }
  });

  it('are taken up to space when picked', () => {
    const store = createStore(defaultState());
    store.loadPreset('daedalus');
    expect(store.get().flight.altitudeKm).toBe(100);
  });
});
