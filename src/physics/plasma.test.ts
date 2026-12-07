import { describe, expect, it } from 'vitest';
import { BEAM_PROPELLANTS, MPD_ONSET, mpdThrustFactor, onsetSpeed } from './electric';
import { rangesFor, sanitize, simulate } from './engine';
import { destroys } from './limits';
import { ENERGY_IDS, ENERGY_SOURCES, isBeam, propellantsFor } from './parts';
import { starterEngine, withEnergy } from './reshape';
import type { EngineConfig } from './types';

const space = { altitudeKm: 100, throttle: 1 };
const thruster = (type: 'mpd' | 'vasimr', patch: Partial<EngineConfig> = {}) => sanitize({ ...withEnergy(starterEngine(), type), ...patch });

describe('the two plasma thrusters as parts', () => {
  it('are beam thrusters, listed after the Hall thruster', () => {
    expect(ENERGY_IDS.filter(isBeam)).toEqual(['ion', 'hall', 'mpd', 'vasimr', 'fragment']);
    for (const t of ['mpd', 'vasimr'] as const) {
      expect(isBeam(t)).toBe(true);
      expect(ENERGY_SOURCES[t].tip).toMatch(/vacuum/);
    }
  });

  it('take far more power than the others, at their own voltages', () => {
    expect(rangesFor('ion').powerKW).toMatchObject({ min: 0.05, max: 100 });
    expect(rangesFor('mpd').powerKW).toMatchObject({ min: 10, max: 20000 });
    expect(rangesFor('vasimr').powerKW).toMatchObject({ min: 10, max: 2000 });
    expect(rangesFor('mpd').voltage).toMatchObject({ min: 20, max: 600 });
    expect(rangesFor('vasimr').voltage).toMatchObject({ min: 50, max: 3000 });
    expect(thruster('mpd', { powerKW: 5000 }).powerKW).toBe(5000);
    expect(sanitize({ ...thruster('mpd', { powerKW: 5000 }), energy: 'ion' }).powerKW).toBe(100);
  });

  it('each offer their own propellants, and the ion and Hall thrusters keep theirs', () => {
    expect(propellantsFor('ion')).toEqual(['xenon', 'krypton', 'argon', 'iodine']);
    expect(propellantsFor('hall')).toEqual(propellantsFor('ion'));
    expect(propellantsFor('mpd')).toEqual(['argon', 'plasma-hydrogen', 'lithium']);
    expect(propellantsFor('vasimr')).toEqual(['argon', 'krypton', 'plasma-hydrogen']);
    expect(thruster('mpd').propellant).toBe('argon');
    expect(sanitize({ ...thruster('mpd', { propellant: 'lithium' }), energy: 'ion' }).propellant).toBe('xenon');
    expect(BEAM_PROPELLANTS['plasma-hydrogen']).toMatchObject({ massU: 1.008, ioniseEV: 13.6 });
    expect(BEAM_PROPELLANTS.lithium).toMatchObject({ massU: 6.94, ioniseEV: 5.39 });
  });

  it('light only in a vacuum, and no failure of theirs harms them', () => {
    for (const t of ['mpd', 'vasimr'] as const) {
      const r = simulate(thruster(t), { altitudeKm: 0, throttle: 1 });
      expect(r.failure).toBe('noVacuum');
      expect(r.thrust).toBe(0);
      expect(simulate(thruster(t), space).failure, t).toBeNull();
    }
    expect(destroys('onset')).toBe(false);
    expect(destroys('plasmaOverheat')).toBe(false);
  });
});

describe('a magnetoplasmadynamic thruster', () => {
  it('pushes with the square of its current, whatever the propellant', () => {
    // Thrust = b x current squared, with b as measured on the Princeton and NASA thrusters.
    const b = mpdThrustFactor();
    expect(b).toBeCloseTo(2.0e-7, 12);
    const one = simulate(thruster('mpd', { powerKW: 1000, voltage: 100, exitDia: 1 }), space);
    expect(one.electric!.beamCurrent).toBeCloseTo(10000, 6);
    expect(one.thrust).toBeCloseTo(b * 1e8, 6);
    const two = simulate(thruster('mpd', { powerKW: 2000, voltage: 100, exitDia: 1 }), space);
    expect(two.thrust / one.thrust).toBeCloseTo(4, 6);
    const li = simulate(thruster('mpd', { powerKW: 1000, voltage: 100, exitDia: 1, propellant: 'lithium' }), space);
    expect(li.thrust).toBeCloseTo(one.thrust, 9);
    // Lithium is the easiest to ionise, so more of the power is left to become thrust.
    expect(li.isp).toBeGreaterThan(1.5 * one.isp);
  });

  it('keeps its books: thrust, flow, exhaust speed and efficiency agree', () => {
    const r = simulate(thruster('mpd'), space);
    expect(r.thrust).toBeCloseTo(r.massFlow * r.exitVelocity, 9);
    expect(r.isp).toBeCloseTo(r.exitVelocity / 9.80665, 6);
    expect(r.electric!.thrustEfficiency).toBeCloseTo(r.thrust ** 2 / (2 * r.massFlow * r.electric!.power), 9);
    expect(r.electric!.thrustEfficiency).toBeGreaterThan(0.1);
    expect(r.electric!.thrustEfficiency).toBeLessThan(0.6);
  });

  it('throws its exhaust faster at a higher voltage, on less flow', () => {
    const low = simulate(thruster('mpd', { voltage: 100 }), space);
    const high = simulate(thruster('mpd', { voltage: 150 }), space);
    expect(high.exitVelocity).toBeGreaterThan(low.exitVelocity);
    expect(high.massFlow).toBeLessThan(low.massFlow);
    expect(high.electric!.thrustEfficiency).toBeGreaterThan(low.electric!.thrustEfficiency);
  });

  it('trips at onset: an exhaust faster than its propellant can carry the current for', () => {
    // The gauge is the exhaust speed over the propellant's onset speed.
    const r = simulate(thruster('mpd'), space);
    expect(r.limits.structural).toBeCloseTo(r.exitVelocity / onsetSpeed('argon'), 9);
    expect(r.limits.structural).toBeGreaterThan(0.3);
    expect(r.limits.structural).toBeLessThan(0.8);
    const pushed = simulate(thruster('mpd', { voltage: 600, exitDia: 1 }), space);
    expect(pushed.failure).toBe('onset');
    // The onset speed is a fixed multiple of the speed at which an atom carries its own ionisation energy.
    const E = 1.602176634e-19;
    const U = 1.66053907e-27;
    expect(onsetSpeed('argon')).toBeCloseTo(MPD_ONSET * Math.sqrt((2 * E * 15.76) / (39.95 * U)), 6);
    // Hydrogen, the lightest, allows much the fastest exhaust.
    expect(onsetSpeed('plasma-hydrogen')).toBeGreaterThan(4 * onsetSpeed('argon'));
    const hard = { voltage: 300, exitDia: 1, powerKW: 4000 };
    expect(simulate(thruster('mpd', hard), space).failure).toBe('onset');
    expect(simulate(thruster('mpd', { ...hard, propellant: 'plasma-hydrogen' }), space).failure).toBeNull();
  });

  it('matches Princeton\u2019s benchmark thruster as measured, on argon and on hydrogen', () => {
    // Choueiri and Ziemer (2001), read from their fitted curves: current kA, volts, thrust N, Isp s.
    const points: ['argon' | 'plasma-hydrogen', number, number, number, number][] = [
      ['argon', 16, 94, 50.4, 856], ['argon', 20, 150, 82.7, 1405], ['argon', 24, 218, 123.5, 2099],
      ['argon', 16, 148, 50.2, 1706], ['argon', 20, 285, 81.0, 2754],
      ['plasma-hydrogen', 20, 573, 97.7, 9962], ['plasma-hydrogen', 16, 446, 52.2, 10644],
    ];
    for (const [propellant, kA, volts, thrust, isp] of points) {
      const r = simulate(thruster('mpd', { propellant, powerKW: kA * volts, voltage: volts, exitDia: 1 }), space);
      const at = `${propellant} at ${kA} kA`;
      expect(Math.abs(r.thrust / thrust - 1), `thrust, ${at}`).toBeLessThan(0.2);
      expect(Math.abs(r.isp / isp - 1), `Isp, ${at}`).toBeLessThan(0.25);
    }
  });

  it('overheats its electrodes when too small for its power', () => {
    const r = simulate(thruster('mpd', { exitDia: 0.03 }), space);
    expect(r.limits.heating).toBeGreaterThan(1);
    expect(r.failure).toBe('plasmaOverheat');
    const small = simulate(thruster('mpd', { exitDia: 0.2 }), space).limits.heating;
    const big = simulate(thruster('mpd', { exitDia: 0.4 }), space).limits.heating;
    expect(small / big).toBeCloseTo(4, 6);
  });
});

describe('a VASIMR', () => {
  it('spends a fixed cost making each ion, then heats it with what the setting asks', () => {
    const r = simulate(thruster('vasimr', { powerKW: 200, voltage: 550, exitDia: 0.4 }), space);
    // 105 V a time for argon to make the plasma, and 89% of the heating power reaching the ions.
    const ions = 200000 / (105 + 550 / 0.89);
    expect(r.electric!.beamCurrent).toBeCloseTo(ions, 6);
    expect(r.massFlow).toBeCloseTo((ions * 39.95 * 1.66053907e-27) / (1.602176634e-19 * 0.97), 12);
    expect(r.exitVelocity).toBeCloseTo(Math.sqrt((2 * 1.602176634e-19 * 550) / (39.95 * 1.66053907e-27)), 3);
  });

  it('matches the VX-200 as measured: 200 kW on argon, 72% efficient at 4,900 s, about 5.8 N', () => {
    const r = simulate(thruster('vasimr', { powerKW: 200, voltage: 550, exitDia: 0.4 }), space);
    expect(Math.abs(r.isp / 4900 - 1)).toBeLessThan(0.03);
    expect(Math.abs(r.thrust / 5.8 - 1)).toBeLessThan(0.05);
    expect(r.electric!.thrustEfficiency).toBeGreaterThan(0.66);
    expect(r.electric!.thrustEfficiency).toBeLessThan(0.78);
    // The plasma source's share of the power: 30 kW of the 200 on the real one.
    expect(Math.abs((r.electric!.beamCurrent! * 105) / 30000 - 1)).toBeLessThan(0.05);
  });

  it('trades thrust for exhaust speed on the same power, and wastes more of it at low speed', () => {
    const slow = simulate(thruster('vasimr', { voltage: 150 }), space);
    const fast = simulate(thruster('vasimr', { voltage: 1500 }), space);
    expect(slow.thrust).toBeGreaterThan(fast.thrust);
    expect(fast.isp).toBeGreaterThan(2 * slow.isp);
    expect(fast.electric!.thrustEfficiency).toBeGreaterThan(slow.electric!.thrustEfficiency);
  });

  it('overheats when too small for its power, and has no other limit', () => {
    const r = simulate(thruster('vasimr', { exitDia: 0.05 }), space);
    expect(r.failure).toBe('plasmaOverheat');
    expect(simulate(thruster('vasimr'), space).limits.structural).toBe(0);
    const start = simulate(thruster('vasimr'), space).limits.heating;
    expect(start).toBeGreaterThan(0.3);
    expect(start).toBeLessThan(0.7);
  });
});

describe('what each plasma thruster starts as', () => {
  it('is Princeton\u2019s benchmark thruster on argon, and the VX-200', () => {
    expect(thruster('mpd')).toMatchObject({ propellant: 'argon', powerKW: 3000, voltage: 150, exitDia: 0.19, presetId: null });
    expect(thruster('vasimr')).toMatchObject({ propellant: 'argon', powerKW: 200, voltage: 550, exitDia: 0.4 });
  });
});
