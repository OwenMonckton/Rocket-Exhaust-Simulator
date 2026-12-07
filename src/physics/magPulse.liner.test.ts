// The Fusion Driven Rocket (Slough and others, MSNW, NASA NIAC Phase I final report, 2012):
// hoops of lithium crushed onto a fusion plasma, thrown out by a magnetic nozzle. Its Table 1
// gives 1,606 s, 2,435 s and 5,722 s at fusion gains of 20, 40 and 200 with a 0.365 kg liner.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from './engine';
import { LINER_ION_J_PER_KG, LINER_SOLAR_W, PELLET_HOLDS, igniterEnergy } from './magPulse';
import { propellantsFor } from './parts';
import { PRESETS, getPreset } from './presets';
import { KT_J } from './pulse';
import { withPropellant } from './reshape';
import { formatPulseEnergy } from '../ui/controls';
import { limitNote } from '../ui/copy';
import { magPulseReadout } from '../ui/readouts';

const space = { altitudeKm: 100, throttle: 1 };
const fdr = getPreset('fusion-driven-rocket')!;
const IN_J = 0.5 * 0.365 * 4000 ** 2;
const atGain = (gain: number, currentMA = 20) => sanitize({ ...fdr.config, pulseYieldKt: (gain * IN_J) / KT_J, coilCurrentMA: currentMA });

describe('the lithium hoops', () => {
  it('are one of the magnetic pulse engine’s pellets', () => {
    expect(propellantsFor('magpulse')).toEqual(['pellet-fission', 'pellet-fusion', 'pellet-liner', 'pellet-zpinch', 'pellet-laser']);
  });
  it('take the energy of 4 km/s to crush: 2.92 MJ for the study’s 0.365 kg', () => {
    expect(igniterEnergy('pellet-liner', 0.365)).toBeCloseTo(2.92e6, -3);
    expect(igniterEnergy('pellet-liner', 0.73)).toBeCloseTo(5.84e6, -3);
  });
  it('lose to the jet only what it costs to ionise half the lithium, at its textbook 5.39 eV an atom', () => {
    expect(LINER_ION_J_PER_KG / 1e6).toBeCloseTo(37.5, 1);
  });
  it('give the study’s efficiency at each of its three gains, with nothing fitted', () => {
    for (const [gain, isp] of [[20, 1606], [40, 2435], [200, 5722]]) {
      const r = simulate(atGain(gain), space);
      expect(r.failure, `gain ${gain}`).toBeNull();
      expect(Math.abs(r.isp / isp - 1), `gain ${gain}`).toBeLessThan(0.007);
    }
  });
  it('have no jet at all where the fusion gives less than the lithium costs to ionise', () => {
    const r = simulate(sanitize({ ...fdr.config, pulseMassKg: 2 }), space);
    expect(r.thrust).toBe(0);
    expect(Number.isFinite(r.isp)).toBe(true);
  });
  it('go no further than the study’s highest gain of 200', () => {
    expect(PELLET_HOLDS['pellet-liner']).toBe(1.6e9);
    expect(simulate(atGain(200), space).failure).toBeNull();
    expect(simulate(atGain(230), space).failure).toBe('pelletOverdrawn');
  });
  it('are driven by solar panels, of which the study fits 1 MW at most', () => {
    expect(LINER_SOLAR_W).toBe(1e6);
    const r = simulate(fdr.config, space);
    expect(r.limits.instability).toBeCloseTo(0.3, 2);
    const fast = simulate(sanitize({ ...fdr.config, pulseRate: 0.4 }), space);
    expect(fast.failure).toBe('igniterStarved');
    expect(limitNote(fast)).toBe('Each pulse needs more power than the solar panels give.');
  });
});

describe('the Fusion Driven Rocket example', () => {
  it('is the study’s expected case: gain 40, 0.365 kg, 300 kW of panels, a coil 1 m in radius', () => {
    expect(PRESETS).toHaveLength(30);
    expect(fdr.config).toMatchObject({ energy: 'magpulse', propellant: 'pellet-liner', pulseMassKg: 0.365, pulseRate: 0.103, exitDia: 2, coilCurrentMA: 5 });
    expect((fdr.config.pulseYieldKt * KT_J) / 1e6).toBeCloseTo(117, 6);
    expect(fdr.published.ispVac).toBe(2435);
  });
  it('runs within half a percent of the published 2,435 s, with room to spare', () => {
    const r = simulate(fdr.config, space);
    expect(r.failure).toBeNull();
    expect(Math.abs(r.isp / 2435 - 1)).toBeLessThan(0.005);
    expect(r.thrust).toBeGreaterThan(880);
    expect(r.thrust).toBeLessThan(900);
    expect(r.limits.structural).toBeGreaterThan(0.5);
    expect(r.limits.structural).toBeLessThan(0.65);
    expect(r.magPulse!.igniterW).toBeCloseTo(300e3, -4);
  });
  it('is what a change to lithium hoops moves an engine to', () => {
    const moved = withPropellant(getPreset('mini-mag-orion')!.config, 'pellet-liner');
    expect(moved).toMatchObject({ propellant: 'pellet-liner', pulseMassKg: 0.365, exitDia: 2, coilCurrentMA: 5 });
    expect(simulate(moved, space).failure).toBeNull();
  });
  it('reads in megajoules, and names its jet', () => {
    expect(formatPulseEnergy(fdr.config.pulseYieldKt)).toBe('117 MJ');
    const m = magPulseReadout(simulate(fdr.config, space), fdr.config, 1);
    expect(m.exhaust).toBe('Plasma of lithium');
    expect(m.flowSub).toBe('one 365 g pulse every 9.71 s');
    expect(m.igniter).toBe('2.92 MJ a pulse, 301 kW on average');
  });
});
