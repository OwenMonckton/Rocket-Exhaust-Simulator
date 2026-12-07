// The two magnetic pulse examples: Mini-Mag Orion (Ewig and Andrews, 2003) and Daedalus (BIS, 1978).
import { describe, expect, it } from 'vitest';
import { simulate } from './engine';
import { PRESETS, getPreset } from './presets';
import { KT_J } from './pulse';
import { createStore, defaultState } from '../state/store';
import { cardFigure, pickerGroups, silhouettePath } from '../ui/picker';

const space = { altitudeKm: 100, throttle: 1 };

describe('the magnetic pulse examples', () => {
  const mini = getPreset('mini-mag-orion')!;
  const daedalus = getPreset('daedalus')!;

  it('are listed last among the nuclear engines, making twenty-four in all', () => {
    const nuclear = pickerGroups().find((g) => g.title === 'Nuclear')!.presets.map((p) => p.id);
    expect(nuclear).toEqual(['nerva', 'nswr', 'orion-10m', 'orion-20m', 'mini-mag-orion', 'daedalus']);
    expect(PRESETS).toHaveLength(24);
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
