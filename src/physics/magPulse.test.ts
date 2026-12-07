// The physics of a magnetic pulse engine: one pellet, one kick, and what the nozzle makes of it.
import { describe, expect, it } from 'vitest';
import { RANGES, rangesFor, sanitize, simulate } from './engine';
import { destroys as isDestructive } from './limits';
import { FIELD_HOLDS, JET_SHARE, fieldEnergy, igniterEnergy } from './magPulse';
import { isBodiless, isMagPulse, isPulse, propellantsFor } from './parts';
import { KT_J } from './pulse';
import { starterEngine, withEnergy } from './reshape';
import { decodeState, encodeState } from '../state/share';
import type { EngineConfig, FlightState, SimResult, WorldId } from './types';

const miniMag = withEnergy(starterEngine(), 'magpulse');
const daedalus = sanitize({ ...miniMag, propellant: 'pellet-fusion', pulseYieldKt: 175e9 / KT_J, pulseMassKg: 0.00284, pulseRate: 250, exitDia: 100, coilCurrentMA: 27 });
const space: FlightState = { altitudeKm: 100, throttle: 1 };
const run = (cfg: EngineConfig, patch: object = {}, flight = space) => simulate(sanitize({ ...cfg, ...patch }), flight);

function finite(r: SimResult, what: string) {
  for (const [k, v] of Object.entries({ ...r, ...r.magPulse, ...r.limits })) {
    if (typeof v === 'number') expect(Number.isFinite(v) && v >= 0, `${what}: ${k}`).toBe(true);
  }
}

describe('what kind of engine it is', () => {
  it('has no chamber or nozzle wall, and is not the plate engine', () => {
    expect(isMagPulse('magpulse')).toBe(true);
    expect(isBodiless('magpulse')).toBe(true);
    expect(isPulse('magpulse')).toBe(false);
    expect(isMagPulse('pulse')).toBe(false);
    expect(propellantsFor('magpulse')).toEqual(['pellet-fission', 'pellet-fusion', 'pellet-liner', 'pellet-zpinch', 'pellet-laser']);
  });

  it('starts as Mini-Mag Orion', () => {
    expect(miniMag).toMatchObject({ energy: 'magpulse', propellant: 'pellet-fission', presetId: null, pulseMassKg: 11.2, pulseRate: 1, exitDia: 10, coilCurrentMA: 50, exhaust: 'none' });
    expect((miniMag.pulseYieldKt * KT_J) / 1e9).toBeCloseTo(280, 6);
  });
});

describe('Mini-Mag Orion in a vacuum', () => {
  const r = run(miniMag);
  it('gives the paper’s thrust and efficiency', () => {
    expect(r.thrust / 1.1e6).toBeCloseTo(1, 3);
    expect(r.isp / 10017).toBeCloseTo(1, 3);
    expect(r.massFlow).toBeCloseTo(11.2, 6);
    expect(r.failure).toBeNull();
  });
  it('reads 60% on the field, 49% on heating and 2.7% on the igniter', () => {
    expect(r.limits.structural).toBeCloseTo(0.6, 2);
    expect(r.limits.heating).toBeCloseTo(0.495, 2);
    expect(r.limits.instability).toBeCloseTo(0.027, 3);
  });
  it('reports its own figures', () => {
    const m = r.magPulse!;
    expect(m.kick / 1.1e6).toBeCloseTo(1, 3);
    expect(m.jetShare).toBe(JET_SHARE['pellet-fission']);
    expect(m.jetSpeed).toBeCloseTo(m.kick / 11.2, 6);
    expect(m.igniterJ).toBe(72e6);
    expect(m.igniterW).toBeCloseTo(72e6, 0);
    expect(m.periodS).toBeCloseTo(1, 9);
    expect(m.fieldEnergyJ / 4.11e9).toBeCloseTo(1, 2);
  });
});

describe('Daedalus in a vacuum', () => {
  const r = run(daedalus);
  it('comes within 0.2% of the published thrust and efficiency', () => {
    expect(Math.abs(r.thrust / 7.54e6 - 1)).toBeLessThan(0.002);
    expect(Math.abs(r.isp / 1.08e6 - 1)).toBeLessThan(0.003);
    expect(r.failure).toBeNull();
  });
  it('reads 61% on the field, 77% on heating and 34% on the igniter', () => {
    expect(r.limits.structural).toBeCloseTo(0.608, 2);
    expect(r.limits.heating).toBeCloseTo(0.773, 2);
    expect(r.limits.instability).toBeCloseTo(0.34, 2);
  });
});

describe('the pieces', () => {
  it('lights a fission pellet with the same pinch whatever its size, and a fusion pellet with more the bigger it is', () => {
    expect(igniterEnergy('pellet-fission', 1)).toBe(72e6);
    expect(igniterEnergy('pellet-fission', 40)).toBe(72e6);
    expect(igniterEnergy('pellet-fusion', 0.00284)).toBeCloseTo(2.7e9, 0);
    // Daedalus's second stage: 0.288 g, 0.4 GJ.
    expect(igniterEnergy('pellet-fusion', 0.000288) / 0.4e9).toBeCloseTo(1, 1);
  });
  it('stores more in the field with more current and a wider nozzle', () => {
    expect(fieldEnergy(50, 10) / 4.11e9).toBeCloseTo(1, 2);
    expect(fieldEnergy(100, 10)).toBeCloseTo(4 * fieldEnergy(50, 10), 0);
    expect(fieldEnergy(50, 20)).toBeCloseTo(2 * fieldEnergy(50, 10), 0);
    expect(FIELD_HOLDS).toBe(21.9);
  });
});

describe('what the settings do', () => {
  it('kicks as the square root of energy times mass', () => {
    const base = run(miniMag).magPulse!.kick;
    expect(run(miniMag, { pulseYieldKt: 4 * miniMag.pulseYieldKt, coilCurrentMA: 500 }).magPulse!.kick / base).toBeCloseTo(2, 6);
    expect(run(miniMag, { pulseMassKg: 44.8 }).magPulse!.kick / base).toBeCloseTo(2, 6);
  });
  it('throttles by spacing the pulses out: less thrust and heating, the same field and igniter load', () => {
    const full = run(miniMag);
    const half = run(miniMag, {}, { altitudeKm: 100, throttle: 0.5 });
    expect(half.thrust / full.thrust).toBeCloseTo(0.5, 6);
    expect(half.isp).toBeCloseTo(full.isp, 6);
    expect(half.limits.heating / full.limits.heating).toBeCloseTo(0.5, 6);
    expect(half.limits.structural).toBeCloseTo(full.limits.structural, 9);
    expect(half.limits.instability).toBeCloseTo(full.limits.instability, 9);
    expect(half.magPulse!.periodS).toBeCloseTo(2, 9);
  });
});

describe('how it fails', () => {
  it('will not light in air, and is not harmed', () => {
    const r = run(miniMag, {}, { altitudeKm: 0, throttle: 1 });
    expect(r.failure).toBe('noVacuum');
    expect(r.thrust).toBe(0);
    expect(r.isp).toBe(0);
    expect(r.ispSeaLevel).toBe(0);
    expect(r.ispVacuum).toBeGreaterThan(9000);
    expect(isDestructive(r.failure)).toBe(false);
  });
  it('breaks the field with too little current, which wrecks it', () => {
    const r = run(miniMag, { coilCurrentMA: 20 });
    expect(r.failure).toBe('fieldBroken');
    expect(isDestructive(r.failure)).toBe(true);
  });
  it('melts the nozzle with pulses too often for its size', () => {
    const r = run(miniMag, { pulseRate: 5 });
    expect(r.failure).toBe('nozzleMelted');
    expect(isDestructive(r.failure)).toBe(true);
  });
  it('cannot light a pellet that gives back less than its igniter takes, and is not harmed', () => {
    const r = run(daedalus, { pulseYieldKt: 0.001 });
    expect(r.failure).toBe('igniterStarved');
    expect(r.thrust).toBe(0);
    expect(isDestructive(r.failure)).toBe(false);
  });
  it('names the field first, then the igniter, then the heat', () => {
    expect(run(miniMag, { coilCurrentMA: 20, pulseRate: 50 }).failure).toBe('fieldBroken');
    expect(run(daedalus, { pulseYieldKt: 0.001, pulseRate: 500, exitDia: 2, coilCurrentMA: 500 }).failure).toBe('igniterStarved');
  });
});

describe('every setting at its ends', () => {
  const R = rangesFor('magpulse');
  const keys = ['pulseYieldKt', 'pulseMassKg', 'pulseRate', 'exitDia', 'coilCurrentMA'] as const;
  it('gives finite figures on every world, for every pellet', () => {
    for (const world of ['earth', 'venus', 'mars', 'titan'] as WorldId[]) {
      for (const propellant of ['pellet-fission', 'pellet-fusion', 'pellet-liner', 'pellet-zpinch', 'pellet-laser'] as const) {
        for (const key of keys) {
          for (const end of ['min', 'max'] as const) {
            for (const altitudeKm of [0, 1000]) {
              for (const throttle of [0.4, 1]) {
                finite(run(miniMag, { propellant, [key]: R[key][end] }, { altitudeKm, throttle, world }), `${world} ${propellant} ${key} ${end}`);
              }
            }
          }
        }
      }
    }
  });
  it('has its own spans, and leaves every other engine’s alone', () => {
    expect(R.pulseMassKg).toEqual({ min: 0.0001, max: 50, fallback: 11.2 });
    expect(R.pulseRate).toEqual({ min: 0.1, max: 500, fallback: 1 });
    expect(R.exitDia).toEqual({ min: 2, max: 200, fallback: 10 });
    expect(R.pulseYieldKt.min).toBe(0.00001);
    expect(R.pulseYieldKt.max).toBe(1);
    expect(RANGES.pulseMassKg).toEqual({ min: 20, max: 2000, fallback: 141 });
    expect(rangesFor('pulse').pulseRate).toEqual(RANGES.pulseRate);
    const plate = withEnergy(starterEngine(), 'pulse');
    expect(sanitize({ ...plate, pulseMassKg: 11.2, pulseRate: 250 })).toMatchObject({ pulseMassKg: 20, pulseRate: 1.25 });
    expect(sanitize({ ...plate, coilCurrentMA: NaN }).coilCurrentMA).toBe(50);
  });
});

describe('switching', () => {
  it('goes from the plate engine and back, each within its own spans', () => {
    const plate = withEnergy(starterEngine(), 'pulse');
    const mag = withEnergy(plate, 'magpulse');
    expect(mag).toEqual(miniMag);
    const back = withEnergy(mag, 'pulse');
    expect(back).toEqual(plate);
    const burner = withEnergy(mag, 'combustion');
    expect(burner.energy).toBe('combustion');
    expect(sanitize(burner)).toEqual(burner);
  });
});

describe('share links', () => {
  it('carry a pellet of grams, hundreds of pulses a second and the coil current', () => {
    const back = decodeState(encodeState({ config: daedalus, flight: space }))!;
    expect(back.config).toEqual(daedalus);
    expect(encodeState({ config: daedalus, flight: space }).startsWith('v10.')).toBe(true);
  });
  it('open a link from before the coil current with the usual 50 MA, otherwise unchanged', () => {
    const plate = withEnergy(starterEngine(), 'pulse');
    const packed = JSON.parse(atob(encodeState({ config: plate, flight: space }).slice(4).replace(/-/g, '+').replace(/_/g, '/')));
    expect(packed.length).toBe(33);
    const v9 = [...packed.slice(0, 31), packed[32]];
    const link = `v9.${btoa(JSON.stringify(v9)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
    expect(decodeState(link)).toEqual({ config: plate, flight: space });
  });
});
