// What the independent review of the magnetic pulse engine found, each pinned here.
import { describe, expect, it } from 'vitest';
import { magCaption } from '../render/magPulseView';
import { NEVER_STARTS } from '../sim/rebuild';
import { FAILURE_COPY, limitCopy, limitNote } from '../ui/copy';
import { partEffect } from '../ui/partEffect';
import { magPulseReadout } from '../ui/readouts';
import { rangesFor, sanitize, simulate } from './engine';
import { destroys } from './limits';
import { PELLET_HOLDS } from './magPulse';
import { getPreset } from './presets';
import { starterEngine, withEnergy, withPropellant } from './reshape';

const mini = getPreset('mini-mag-orion')!.config;
const daedalus = getPreset('daedalus')!.config;
const space = { altitudeKm: 100, throttle: 1 };

describe('a pellet asked for more energy than it holds', () => {
  it('does not run, and is not harmed', () => {
    const cfg = sanitize({ ...daedalus, pulseMassKg: 0.0004 });
    const r = simulate(cfg, space);
    expect(r.failure).toBe('pelletOverdrawn');
    expect(r.thrust).toBe(0);
    expect(r.isp).toBe(0);
    expect(destroys(r.failure)).toBe(false);
    expect(NEVER_STARTS).toContain('pelletOverdrawn');
    expect(simulate(sanitize({ ...daedalus, pulseMassKg: 0.0006 }), space).failure).toBeNull();
  });
  it('is held to all of a fusion pellet burning, and all of a fission pulse’s mass being curium', () => {
    expect(PELLET_HOLDS['pellet-fusion']).toBe(3.53e14);
    expect(PELLET_HOLDS['pellet-fission']).toBe(7.9e13);
    const R = rangesFor('magpulse');
    const most = { pulseYieldKt: R.pulseYieldKt.max, pulseMassKg: R.pulseMassKg.min, pulseRate: 1, exitDia: R.exitDia.max, coilCurrentMA: 500 };
    for (const base of [mini, daedalus]) expect(simulate(sanitize({ ...base, ...most }), space).failure).toBe('pelletOverdrawn');
    // The examples are well inside it.
    expect(simulate(mini, space).failure).toBeNull();
    expect(simulate(daedalus, space).failure).toBeNull();
  });
  it('is named before a broken field, which it would otherwise wreck', () => {
    const cfg = sanitize({ ...daedalus, pulseMassKg: 0.0004, coilCurrentMA: 1 });
    expect(simulate(cfg, space).failure).toBe('pelletOverdrawn');
  });
  it('so no jet that runs leaves faster than a tenth of light', () => {
    const R = rangesFor('magpulse');
    const ends = (k: 'pulseYieldKt' | 'pulseMassKg') => [R[k].min, Math.sqrt(R[k].min * R[k].max), R[k].max];
    for (const base of [mini, daedalus]) {
      for (const pulseYieldKt of ends('pulseYieldKt')) {
        for (const pulseMassKg of ends('pulseMassKg')) {
          const r = simulate(sanitize({ ...base, pulseYieldKt, pulseMassKg, exitDia: 200, coilCurrentMA: 500, pulseRate: 0.1 }), space);
          if (r.failure !== 'pelletOverdrawn') expect(r.magPulse!.jetSpeed).toBeLessThan(3e7);
        }
      }
    }
  });
  it('has words that say so', () => {
    expect(FAILURE_COPY.pelletOverdrawn.title).toBe('More energy than the pellet holds');
    expect(FAILURE_COPY.pelletOverdrawn.text).toMatch(/unharmed/);
    expect(limitNote(simulate(sanitize({ ...daedalus, pulseMassKg: 0.0004 }), space))).toBe('A pulse this light cannot hold this much energy.');
  });
});

describe('changing the pellet', () => {
  const five = (c: typeof mini) => [c.pulseYieldKt, c.pulseMassKg, c.pulseRate, c.exitDia, c.coilCurrentMA];
  it('moves the engine to that pellet’s own design, which runs', () => {
    const starter = withEnergy(starterEngine(), 'magpulse');
    const fusion = withPropellant(starter, 'pellet-fusion');
    expect(fusion.propellant).toBe('pellet-fusion');
    expect(five(fusion)).toEqual(five(daedalus));
    expect(simulate(fusion, space).failure).toBeNull();
    const back = withPropellant(fusion, 'pellet-fission');
    expect(five(back)).toEqual(five(mini));
    expect(simulate(back, space).failure).toBeNull();
  });
  it('leaves the engine alone when the pellet is the one it has', () => {
    const tuned = sanitize({ ...mini, pulseMassKg: 20 });
    expect(withPropellant(tuned, 'pellet-fission')).toBe(tuned);
  });
});

describe('what the picture and the parts say at awkward rates', () => {
  it('gives the rates where the pulses shown are not one in a whole number', () => {
    const at = (pulseRate: number) => { const c = sanitize({ ...mini, pulseRate }); return magCaption(c, simulate(c, space)); };
    expect(at(2.5)).toBe('Blast slowed 3,500 times, 2 pulses a second shown of 2.5');
    expect(at(3)).toBe('Blast slowed 3,500 times, 2 pulses a second shown of 3');
    expect(at(4)).toBe('Blast slowed 3,500 times, one pulse in 2 shown');
    expect(at(2)).toBe('Blast slowed 3,500 times');
  });
  it('gives the rate the engine is running at, not the one it is set to', () => {
    const flight = { altitudeKm: 100, throttle: 0.4 };
    expect(partEffect('energy', { config: mini, flight }, simulate(mini, flight))).toBe('280 GJ, 0.4 a second');
  });
  it('gives no jet speed for a pellet that cannot exist', () => {
    const cfg = sanitize({ ...daedalus, pulseMassKg: 0.0001 });
    const r = simulate(cfg, space);
    expect(partEffect('propellant', { config: cfg, flight: space }, r)).toBe('No such pellet');
    expect(magPulseReadout(r, cfg, 0).temp).toBe('no such pellet');
  });
  it('says a heavier fusion pellet takes more to light', () => {
    expect(limitCopy('instability', 'magpulse').tip).toMatch(/heavier fusion pellet/);
  });
});
