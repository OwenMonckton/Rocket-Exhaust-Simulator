import { describe, expect, it } from 'vitest';
import { BEAM_PROPELLANTS, FRAGMENT_ESCAPE_SHARE, FRAGMENT_SPEED, fragmentFigures } from './electric';
import { rangesFor, sanitize, simulate } from './engine';
import { destroys } from './limits';
import { ENERGY_IDS, ENERGY_SOURCES, isBeam, propellantsFor } from './parts';
import { getPreset, PRESETS } from './presets';
import { starterEngine, withEnergy } from './reshape';
import type { EngineConfig } from './types';

const space = { altitudeKm: 100, throttle: 1 };
const engine = (patch: Partial<EngineConfig> = {}) => sanitize({ ...withEnergy(starterEngine(), 'fragment'), ...patch });

describe('the fission fragment rocket as a part', () => {
  it('is a fifth beam engine, with its own two fuels and nothing else on offer', () => {
    expect(ENERGY_IDS.filter(isBeam)).toEqual(['ion', 'hall', 'mpd', 'vasimr', 'fragment']);
    expect(ENERGY_SOURCES.fragment.tip).toMatch(/vacuum/);
    expect(propellantsFor('fragment')).toEqual(['fission-dust', 'fission-disks']);
    expect(propellantsFor('ion')).not.toContain('fission-dust');
    expect(BEAM_PROPELLANTS['fission-dust'].massU).toBe(118);
  });

  it('starts as the 1,000 MW engine of NASA\u2019s 2012 study, 5.7 m across', () => {
    const e = engine();
    expect(e).toMatchObject({ energy: 'fragment', propellant: 'fission-dust', powerKW: 1000000, exitDia: 5.7 });
    expect(rangesFor('fragment').powerKW).toMatchObject({ min: 10000, max: 20000000 });
    expect(rangesFor('fragment').exitDia).toMatchObject({ min: 1, max: 20 });
  });
});

describe('the fission fragment rocket\u2019s figures', () => {
  it('uses the study\u2019s exhaust speed and the share of fragments that escape', () => {
    expect(FRAGMENT_SPEED).toBe(5.17e6);
    expect(FRAGMENT_ESCAPE_SHARE).toBe(0.111);
  });

  it('comes out at the study\u2019s 43 N, 527,000 s and 0.008 g/s', () => {
    const r = simulate(engine(), space);
    expect(r.failure).toBeNull();
    expect(r.thrust).toBeGreaterThan(42.5);
    expect(r.thrust).toBeLessThan(43.5);
    expect(r.isp).toBeGreaterThan(526000);
    expect(r.isp).toBeLessThan(528000);
    expect(r.massFlow * 1e6).toBeGreaterThan(8);
    expect(r.massFlow * 1e6).toBeLessThan(8.6);
    expect(r.exitVelocity).toBe(5.17e6);
    expect(r.electric!.thrustEfficiency).toBeCloseTo(0.111, 3);
    expect(r.electric!.beamCurrent).toBe(0);
  });

  it('pushes in step with its power, at the same exhaust speed', () => {
    const full = simulate(engine(), space);
    const half = simulate(engine({ powerKW: 500000 }), space);
    expect(half.thrust / full.thrust).toBeCloseTo(0.5, 6);
    expect(half.isp).toBeCloseTo(full.isp, 6);
    expect(simulate(engine(), { altitudeKm: 100, throttle: 0.5 }).thrust).toBeCloseTo(half.thrust, 6);
  });

  it('has one limit, the heat its dust must shed: 80% for the study\u2019s engine, less for a wider one', () => {
    const r = simulate(engine(), space);
    expect(r.limits.structural).toBe(0);
    expect(r.limits.instability).toBe(0);
    expect(r.limits.heating).toBeGreaterThan(0.79);
    expect(r.limits.heating).toBeLessThan(0.81);
    expect(simulate(engine({ exitDia: 11.4 }), space).limits.heating).toBeCloseTo(r.limits.heating / 4, 6);
  });

  it('shuts down unharmed when the dust has more heat than it can shed', () => {
    const r = simulate(engine({ powerKW: 1500000 }), space);
    expect(r.failure).toBe('plasmaOverheat');
    expect(destroys(r.failure)).toBe(false);
  });

  it('does not run in air', () => {
    const r = simulate(engine(), { altitudeKm: 0, throttle: 1 });
    expect(r.failure).toBe('noVacuum');
    expect(r.thrust).toBe(0);
  });
});

describe('the fission fragment rocket on fuel disks', () => {
  const disks = (patch: Partial<EngineConfig> = {}) => engine({ propellant: 'fission-disks', powerKW: 10000000, exitDia: 7, ...patch });

  it('uses Livermore’s 1988 figures: a million seconds, and half the fragments’ energy getting out', () => {
    expect(fragmentFigures('fission-disks')).toMatchObject({ speed: 1e6 * 9.80665, escape: 0.45, heat: 0.45 });
    expect(fragmentFigures('fission-dust')).toMatchObject({ speed: FRAGMENT_SPEED, escape: FRAGMENT_ESCAPE_SHARE, heat: 0.699 });
  });

  it('gives 918 N from 10 GW, at a million seconds', () => {
    const r = simulate(disks(), space);
    expect(r.failure).toBeNull();
    expect(r.isp).toBeCloseTo(1e6, 0);
    expect(r.thrust).toBeGreaterThan(915);
    expect(r.thrust).toBeLessThan(921);
    expect(r.electric!.thrustEfficiency).toBeCloseTo(0.45, 3);
  });

  it('reads 22.5% on its heat gauge: 4.5 GW in the fuel against the 20 GW it can radiate', () => {
    expect(simulate(disks(), space).limits.heating).toBeCloseTo(0.225, 3);
    expect(simulate(disks({ exitDia: 3 }), space).failure).toBe('plasmaOverheat');
  });

  it('is an example of its own, the thirtieth', () => {
    const p = getPreset('ffre-disks')!;
    expect(p.config).toMatchObject({ energy: 'fragment', propellant: 'fission-disks', powerKW: 10000000, exitDia: 7 });
    const r = simulate(p.config, space);
    expect(Math.abs(r.thrust / 1000 / p.published.thrustKN - 1)).toBeLessThan(0.01);
    expect(Math.abs(r.isp / p.published.ispVac! - 1)).toBeLessThan(0.01);
  });
});

describe('the fission fragment rocket as an example', () => {
  it('is the twenty-ninth, and reads within 1% of the study', () => {
    expect(PRESETS).toHaveLength(30);
    const p = getPreset('ffre')!;
    expect(p.config).toMatchObject({ energy: 'fragment', propellant: 'fission-dust', powerKW: 1000000, exitDia: 5.7 });
    const r = simulate(p.config, space);
    expect(Math.abs(r.thrust / 1000 / p.published.thrustKN - 1)).toBeLessThan(0.01);
    expect(Math.abs(r.isp / p.published.ispVac! - 1)).toBeLessThan(0.01);
  });
});
