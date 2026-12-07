// VISTA (Orth, Lawrence Livermore, UCRL-TR-110500, 2003): capsules of deuterium and tritium in 50 g
// of hydrogen, lit by a 5 MJ laser up to 30 times a second, each giving up to 7,500 MJ. A quarter
// of that is in charged debris (1,840 MJ), of which a magnet coil 13 m in radius carrying
// 16.8 MA turns 32% into the jet: 17.8 GW of jet power. It gives no thrust.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from './engine';
import { JET_SHARE, PELLET_HOLDS, igniterEnergy } from './magPulse';
import { propellantsFor } from './parts';
import { PRESETS, getPreset } from './presets';
import { KT_J } from './pulse';
import { withPropellant } from './reshape';
import { magPulseReadout } from '../ui/readouts';

const space = { altitudeKm: 100, throttle: 1 };
const vista = getPreset('vista')!;

describe('the laser-lit capsule', () => {
  it('is the magnetic pulse engine’s fifth pellet', () => {
    expect(propellantsFor('magpulse')).toEqual(['pellet-fission', 'pellet-fusion', 'pellet-liner', 'pellet-zpinch', 'pellet-laser']);
  });
  it('puts in the jet the report’s jet power over its fusion power: 17.8 GW of 225 GW', () => {
    expect(JET_SHARE['pellet-laser']).toBeCloseTo(17.8 / 225, 4);
  });
  it('takes a 5 MJ laser shot from a 6% laser: 83 MJ, whatever its size', () => {
    expect(igniterEnergy('pellet-laser', 0.05) / 1e6).toBeCloseTo(83.3, 1);
    expect(igniterEnergy('pellet-laser', 0.5)).toBe(igniterEnergy('pellet-laser', 0.05));
  });
  it('draws that from the tenth of its debris’ energy the report takes for power', () => {
    expect(simulate(vista.config, space).limits.instability).toBeCloseTo(83.3 / 184, 2);
    const weak = simulate(sanitize({ ...vista.config, pulseYieldKt: 3e9 / KT_J }), space);
    expect(weak.failure).toBe('igniterStarved');
  });
  it('cannot release more than deuterium and tritium hold', () => {
    expect(PELLET_HOLDS['pellet-laser']).toBe(3.38e14);
  });
});

describe('the VISTA example', () => {
  it('carries the report’s figures', () => {
    expect(PRESETS).toHaveLength(28);
    expect(vista.config).toMatchObject({ energy: 'magpulse', propellant: 'pellet-laser', pulseMassKg: 0.05, pulseRate: 30, exitDia: 26, coilCurrentMA: 16.8 });
    expect((vista.config.pulseYieldKt * KT_J) / 1e9).toBeCloseTo(7.5, 9);
  });
  it('has the report’s jet power, and the thrust and efficiency that follow from it', () => {
    const r = simulate(vista.config, space);
    expect(r.failure).toBeNull();
    expect((r.thrust * r.exitVelocity) / 2 / 1e9).toBeCloseTo(17.8, 1);
    expect(r.thrust / 1000).toBeCloseTo(231, 0);
    expect(Math.round(r.isp / 10) * 10).toBe(15710);
    expect(r.limits.structural).toBeLessThan(0.1);
    expect(r.limits.heating).toBeLessThan(0.1);
  });
  it('is what a change to this pellet moves an engine to', () => {
    const moved = withPropellant(getPreset('mini-mag-orion')!.config, 'pellet-laser');
    expect(moved).toMatchObject({ propellant: 'pellet-laser', pulseMassKg: 0.05, pulseRate: 30, exitDia: 26 });
    expect(simulate(moved, space).failure).toBeNull();
  });
  it('names its jet and its laser', () => {
    const m = magPulseReadout(simulate(vista.config, space), vista.config, 1);
    expect(m.exhaust).toBe('Plasma of hydrogen');
    expect(m.flowSub).toBe('30 pellets of 50 g a second');
    expect(m.igniter).toBe('83.3 MJ a pulse, 2.5 GW on average');
  });
});
