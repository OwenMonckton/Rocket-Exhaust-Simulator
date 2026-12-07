// The two Orion examples, from General Atomic's 1964 study (GA-5009 Vol. III).
import { describe, expect, it } from 'vitest';
import { simulate } from './engine';
import { PRESETS, getPreset } from './presets';
import { createStore, defaultState } from '../state/store';
import { cardFigure, pickerGroups } from '../ui/picker';
import { spaceEngineLine } from '../sim/stageRules';

const space = { altitudeKm: 100, throttle: 1 };

describe('the Orion examples', () => {
  const ten = getPreset('orion-10m')!;
  const twenty = getPreset('orion-20m')!;

  it('are listed with the nuclear engines', () => {
    const nuclear = pickerGroups().find((g) => g.title === 'Nuclear')!.presets.map((p) => p.id);
    expect(nuclear.slice(2, 4)).toEqual(['orion-10m', 'orion-20m']);
    expect(PRESETS).toHaveLength(29);
  });

  it('give the study’s thrust', () => {
    expect(simulate(ten.config, space).thrust / 3.5e6).toBeCloseTo(1, 2);
    expect(simulate(twenty.config, space).thrust / 16e6).toBeCloseTo(1, 2);
  });

  it('count efficiency on the charge alone', () => {
    // The study's 1,850 s for the 10 m module also charges about 25 kg a pulse of oil and gas.
    expect(Math.abs(simulate(ten.config, space).isp - 2176)).toBeLessThan(3);
    expect(ten.blurb).toMatch(/1,850 s/);
    // The 20 m figures close on the charge alone.
    expect(Math.abs(simulate(twenty.config, space).isp - 3150) / 3150).toBeLessThan(0.02);
  });

  it('solve the 20 m charge’s yield, which the study does not give', () => {
    expect(twenty.config.pulseYieldKt).toBeGreaterThan(3);
    expect(twenty.config.pulseYieldKt).toBeLessThan(12);
    expect(twenty.config).toMatchObject({ pulseMassKg: 450, exitDia: 20, pulseStandoffM: 46.4 });
    expect(twenty.blurb).toMatch(/yield/);
  });

  it('run in a vacuum with room to spare', () => {
    for (const p of [ten, twenty]) {
      const r = simulate(p.config, space);
      expect(r.failure, p.id).toBeNull();
      expect(Math.max(r.limits.structural, r.limits.heating, r.limits.instability), p.id).toBeLessThan(0.9);
    }
  });

  it('show a tidy figure on their cards', () => {
    expect(cardFigure(ten)).toBe('3,500 kN, 2,177 s in vacuum');
    expect(cardFigure(twenty)).not.toMatch(/\d{4}/);
  });

  it('are taken up to space when picked, and the log says why', () => {
    const store = createStore(defaultState());
    store.loadPreset('orion-10m');
    expect(store.get().flight.altitudeKm).toBe(100);
    expect(spaceEngineLine({ maxAltitudeKm: 100 })).toBe('Altitude set to 100 km: this engine was built to be started in space.');
  });
});
