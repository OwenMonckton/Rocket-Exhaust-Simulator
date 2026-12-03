// The physics of a nuclear pulse engine: one charge, one kick, and what the plate and absorbers make of it.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from './engine';
import { CONE_HALF, PULSE_REF, caught, debrisSpeed } from './pulse';
import { starterEngine, withEnergy } from './reshape';
import type { FlightState, SimResult } from './types';

const ref = withEnergy(starterEngine(), 'pulse');
const space: FlightState = { altitudeKm: 100, throttle: 1 };
const sea = { altitudeKm: 0, throttle: 1 };
const run = (patch: object = {}, flight = space) => simulate(sanitize({ ...ref, ...patch }), flight);

function finite(r: SimResult) {
  for (const [k, v] of Object.entries({ ...r, ...r.pulse, ...r.limits })) {
    if (typeof v === 'number') expect(Number.isFinite(v) && v >= 0, k).toBe(true);
  }
}

describe('where the debris goes', () => {
  it('all strikes the plate at the design standoff or closer, and misses further back', () => {
    expect(caught(23.2, 10)).toEqual({ share: 1, meanCos: (1 + Math.cos(CONE_HALF)) / 2 });
    expect(caught(10, 10).share).toBe(1);
    expect(caught(46.4, 10).share).toBeGreaterThan(0.2);
    expect(caught(46.4, 10).share).toBeLessThan(0.3);
  });

  it('leaves faster from a bigger charge, slower from a heavier one', () => {
    expect(debrisSpeed(1, 141)).toBeCloseTo(2e5, 6);
    expect(debrisSpeed(4, 141)).toBeCloseTo(4e5, 6);
    expect(debrisSpeed(1, 564)).toBeCloseTo(1e5, 6);
  });
});

describe('the 10 m module in a vacuum', () => {
  const r = run();
  const p = r.pulse!;

  it('gives the study’s thrust', () => {
    expect(p.impulse / PULSE_REF.impulseNs).toBeCloseTo(1, 3);
    expect(r.thrust / 3.5e6).toBeCloseTo(1, 3);
    // Counted on the charge alone: the study's 1,850 s also charges oil and ejection gas.
    expect(Math.abs(r.isp - 2176)).toBeLessThan(2);
    expect(r.ispVacuum).toBeCloseTo(r.isp, 6);
    expect(r.massFlow).toBeCloseTo(141 / 0.86, 3);
    expect(r.exitVelocity).toBeCloseTo(2e5, 3);
  });

  it('kicks a 46 t plate to 65 m/s, with about 0.66 GPa on its face', () => {
    expect(p.plateMass / 1000).toBeCloseTo(46.2, 1);
    expect(p.kick).toBeCloseTo(65.1, 0);
    expect(p.facePressure / 1e9).toBeCloseTo(0.66, 2);
    expect(p.caught).toBe(1);
    expect(p.airImpulse).toBe(0);
    expect(p.inAir).toBe(false);
    expect(p.periodS).toBeCloseTo(0.86, 6);
  });

  it('runs inside every limit', () => {
    expect(r.limits.structural).toBeCloseTo(0.6, 2);
    expect(r.limits.heating).toBeCloseTo(0.39, 2);
    expect(r.limits.instability).toBeCloseTo(0.54, 2);
    expect(r.failure).toBeNull();
    expect(r.settled).toBe(true);
    finite(r);
  });
});

describe('changing the charge and the plate', () => {
  it('gets twice the kick from four times the yield, or four times the mass', () => {
    const base = run().pulse!.impulse;
    expect(run({ pulseYieldKt: 4 }).pulse!.impulse / base).toBeCloseTo(2, 6);
    expect(run({ pulseMassKg: 564 }).pulse!.impulse / base).toBeCloseTo(2, 6);
  });

  it('shatters the plate when the charge goes off at half the distance', () => {
    const near = run({ pulseStandoffM: 11.6 });
    expect(near.limits.structural).toBeCloseTo(1.2, 2);
    expect(near.failure).toBe('plateShattered');
  });

  it('stands a closer charge with a thicker plate', () => {
    expect(run({ pulseStandoffM: 11.6, wall: 0.15 }).failure).toBeNull();
  });

  it('bottoms the absorbers when the charges come too slowly', () => {
    const slow = run({}, { altitudeKm: 100, throttle: 0.4 });
    expect(slow.limits.instability).toBeCloseTo(0.54 / 0.4, 1);
    expect(slow.failure).toBe('absorberBottomed');
    // More travel cures it.
    expect(run({ absorberTravelM: 20 }, { altitudeKm: 100, throttle: 0.4 }).failure).toBeNull();
  });

  it('burns the plate through when more heat arrives than it can shed', () => {
    // A small plate close in takes the whole of a big charge; thick, with long absorbers, heat is what is left to fail.
    const hot = run({ pulseYieldKt: 3, wall: 0.5, absorberTravelM: 40, pulseRate: 1.25 });
    expect(hot.limits.structural).toBeLessThan(1);
    expect(hot.limits.instability).toBeLessThan(1);
    expect(hot.limits.heating).toBeGreaterThan(1);
    expect(hot.failure).toBe('plateBurnt');
  });

  it('throttles by spacing the charges out', () => {
    const half = run({ absorberTravelM: 40 }, { altitudeKm: 100, throttle: 0.5 });
    expect(half.thrust / run().thrust).toBeCloseTo(0.5, 6);
    expect(half.isp).toBeCloseTo(run().isp, 6);
    expect(half.pulse!.periodS).toBeCloseTo(1.72, 6);
  });
});

describe('in air', () => {
  it('gets a bigger kick from the blast than from the debris, and bottoms out at sea level', () => {
    const r = run({}, sea);
    expect(r.pulse!.airImpulse).toBeGreaterThan(r.pulse!.debrisImpulse);
    expect(r.pulse!.inAir).toBe(true);
    expect(r.failure).toBe('absorberBottomed');
    // The air cushions the debris: less pressure on the face than in a vacuum.
    expect(r.pulse!.facePressure).toBeLessThan(run().pulse!.facePressure);
    finite(r);
  });

  it('flies from the ground on a charge of 0.15 kt', () => {
    const r = run({ pulseYieldKt: 0.15 }, sea);
    expect(r.failure).toBeNull();
    expect(r.thrust).toBeGreaterThan(1e6);
    expect(r.ispSeaLevel).toBeCloseTo(r.isp, 6);
  });

  it('gives a failure, not nonsense, on the surface of Venus', () => {
    const r = run({}, { altitudeKm: 0, throttle: 1, world: 'venus' });
    expect(r.failure).not.toBeNull();
    finite(r);
  });

  it('stays finite at every extreme', () => {
    for (const patch of [{ pulseYieldKt: 0.01 }, { pulseYieldKt: 20 }, { pulseStandoffM: 5 }, { pulseStandoffM: 150 }, { exitDia: 4 }, { exitDia: 40 }, { wall: 0.02 }]) {
      for (const flight of [space, sea, { altitudeKm: 0, throttle: 0.4, world: 'venus' as const }, { altitudeKm: 40, throttle: 1, world: 'mars' as const }]) {
        finite(run(patch, flight));
      }
    }
  });
});
