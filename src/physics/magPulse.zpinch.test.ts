// The Z-pinch fusion engine (Miernik and others, NASA Marshall, "Z-Pinch Magneto-Inertial Fusion
// Propulsion Engine Design Concept", 2011): each pulse is 20 g of plasma with 1 GJ, pushing the
// ship by 3,812 N s, ten times a second: 38 kN at 19,436 s. Each takes 416 MJ in the capacitors.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from './engine';
import { JET_SHARE, PELLET_HOLDS, igniterEnergy } from './magPulse';
import { propellantsFor } from './parts';
import { PRESETS, getPreset } from './presets';
import { KT_J } from './pulse';
import { withPropellant } from './reshape';
import { magPulseReadout } from '../ui/readouts';

const space = { altitudeKm: 100, throttle: 1 };
const zp = getPreset('z-pinch')!;

describe('the Z-pinch pellet', () => {
  it('is one of the magnetic pulse engine’s pellets', () => {
    expect(propellantsFor('magpulse')).toEqual(['pellet-fission', 'pellet-fusion', 'pellet-liner', 'pellet-zpinch', 'pellet-laser']);
  });
  it('puts in the jet the share the paper’s own push implies: 3,812 N s from 20 g and 1 GJ', () => {
    expect(JET_SHARE['pellet-zpinch']).toBeCloseTo(3812 ** 2 / (2 * 0.02 * 1e9), 3);
  });
  it('takes 416 MJ in the capacitors to pinch, whatever its size', () => {
    expect(igniterEnergy('pellet-zpinch', 0.02)).toBe(416e6);
    expect(igniterEnergy('pellet-zpinch', 0.2)).toBe(416e6);
  });
  it('takes that back from the coils, which cannot give more than the jet leaves behind', () => {
    const r = simulate(zp.config, space);
    expect(r.limits.instability).toBeCloseTo(416 / (1000 - 363.3), 2);
    const weak = simulate(sanitize({ ...zp.config, pulseYieldKt: 0.6e9 / KT_J }), space);
    expect(weak.failure).toBe('igniterStarved');
    expect(weak.thrust).toBe(0);
  });
  it('cannot release more than deuterium and tritium hold', () => {
    expect(PELLET_HOLDS['pellet-zpinch']).toBe(3.38e14);
  });
  it('trades efficiency for thrust as more lithium is thrown, as the study does', () => {
    const heavy = simulate(sanitize({ ...zp.config, pulseMassKg: 0.08 }), space);
    const stock = simulate(zp.config, space);
    expect(heavy.thrust / stock.thrust).toBeCloseTo(2, 6);
    expect(heavy.isp / stock.isp).toBeCloseTo(0.5, 6);
  });
});

describe('the Z-pinch example', () => {
  it('carries the paper’s figures', () => {
    expect(PRESETS).toHaveLength(29);
    expect(zp.config).toMatchObject({ energy: 'magpulse', propellant: 'pellet-zpinch', pulseMassKg: 0.02, pulseRate: 10, exitDia: 10, coilCurrentMA: 4 });
    expect((zp.config.pulseYieldKt * KT_J) / 1e9).toBeCloseTo(1, 9);
    expect(zp.published).toMatchObject({ thrustKN: 38.12, ispVac: 19436 });
  });
  it('gives the paper’s thrust and efficiency, with room to spare', () => {
    const r = simulate(zp.config, space);
    expect(r.failure).toBeNull();
    expect(Math.abs(r.thrust / 38120 - 1)).toBeLessThan(0.001);
    expect(Math.abs(r.isp / 19436 - 1)).toBeLessThan(0.001);
    expect(r.limits.structural).toBeGreaterThan(0.5);
    expect(r.limits.structural).toBeLessThan(0.7);
    expect(r.limits.heating).toBeLessThan(0.1);
  });
  it('is what a change to this pellet moves an engine to', () => {
    const moved = withPropellant(getPreset('daedalus')!.config, 'pellet-zpinch');
    expect(moved).toMatchObject({ propellant: 'pellet-zpinch', pulseMassKg: 0.02, pulseRate: 10 });
    expect(simulate(moved, space).failure).toBeNull();
  });
  it('names its jet and its pinch', () => {
    const m = magPulseReadout(simulate(zp.config, space), zp.config, 1);
    expect(m.exhaust).toBe('Plasma of lithium and helium');
    expect(m.flowSub).toBe('10 pellets of 20 g a second');
    expect(m.igniter).toBe('416 MJ a pulse, 4.16 GW on average');
  });
});
