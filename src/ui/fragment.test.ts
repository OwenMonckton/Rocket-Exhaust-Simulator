import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from '../physics/engine';
import { starterEngine, withEnergy } from '../physics/reshape';
import { beamShape } from '../render/beamView';
import { engineProfile } from '../render/geometry';
import { energyGroup, formatPower, powerTip, throttleTip, voltageShown } from './controls';
import { failureCopy, limitCopy } from './copy';
import { partEffect } from './partEffect';
import { pickerGroups, silhouettePath } from './picker';
import { beamReadout, gaugesFor, rowsHidden, voltsRowCopy } from './readouts';

const space = { altitudeKm: 100, throttle: 1 };
const config = sanitize(withEnergy(starterEngine(), 'fragment'));
const state = { config, flight: space };

describe('the fission fragment rocket on the page', () => {
  it('is listed with the nuclear engines, not the electric ones', () => {
    expect(energyGroup('fragment')).toBe('Nuclear');
    const groups = pickerGroups();
    expect(groups.find((g) => g.title === 'Nuclear')!.presets.map((p) => p.id)).toContain('ffre');
    expect(groups.find((g) => g.title === 'Electric')!.presets.map((p) => p.id)).not.toContain('ffre');
  });

  it('has a power and a diameter to set, and no voltage', () => {
    expect(voltageShown(state)).toBe(false);
    expect(voltageShown({ config: sanitize(withEnergy(starterEngine(), 'ion')), flight: space })).toBe(true);
    expect(powerTip('fragment')).toMatch(/reactor/);
    expect(powerTip('fragment')).not.toMatch(/electrical/);
    expect(throttleTip('fragment')).toMatch(/reactor/);
    expect(formatPower(1000000)).toBe('1,000 MW');
    expect(formatPower(250000)).toBe('250 MW');
    expect(formatPower(2500)).toBe('2.50 MW');
  });

  it('shows one gauge, the dust\u2019s heat, and says what went wrong in its own words', () => {
    expect(gaugesFor('fragment')).toEqual(['heating']);
    expect(rowsHidden('fragment')).toEqual(rowsHidden('ion'));
    expect(limitCopy('heating', 'fragment').label).toBe('Fuel heat');
    expect(failureCopy('plasmaOverheat', 'fragment').text).toMatch(/dust/);
    expect(failureCopy('plasmaOverheat', 'fragment').text).toMatch(/unharmed/);
    expect(failureCopy('noVacuum', 'fragment').text).toMatch(/fragments/);
    expect(failureCopy('noVacuum', 'fragment').text).not.toMatch(/voltage/);
  });

  it('reads out its power, the share that escapes and what leaves it', () => {
    const r = simulate(config, space);
    const out = beamReadout(r, config.propellant, 1, 'fragment');
    expect(out.power).toMatch(/^1,000 MW/);
    expect(out.volts).toBe('11.1% get out, at 1.7% of the speed of light');
    expect(out.temp).toBe('5,170 km/s');
    expect(out.exhaust).toBe('Fission fragments');
    expect(out.colour).toMatch(/dust/);
    expect(voltsRowCopy('fragment').label).toBe('Fragments escaping');
    expect(partEffect('energy', state, r)).toBe('1,000 MW of fission');
    expect(partEffect('propellant', state, r)).toBe('Fragments leaving at 5,170 km/s');
  });

  it('reads out the fuel disks’ own figures and has their own picture', () => {
    const disks = sanitize({ ...config, propellant: 'fission-disks', powerKW: 10000000, exitDia: 7 });
    const out = beamReadout(simulate(disks, space), disks.propellant, 1, 'fragment');
    expect(out.volts).toBe('45.0% get out, at 3.3% of the speed of light');
    expect(out.temp).toBe('9,807 km/s');
    expect(out.colour).toMatch(/disks/);
    expect(engineProfile(disks).length / disks.exitDia).toBeCloseTo(1.3, 6);
    expect(silhouettePath(disks)).not.toBe(silhouettePath({ ...disks, propellant: 'fission-dust' }));
  });

  it('has its own picture: a squat drum with a narrow beam from its bore', () => {
    const profile = engineProfile(config);
    expect(profile.beam).toBe('fragment');
    expect(profile.length / config.exitDia).toBeCloseTo(0.5, 6);
    expect(beamShape(config).halfAngleDeg).toBe(8);
    const others = (['ion', 'hall', 'mpd', 'vasimr'] as const).map((t) => silhouettePath(sanitize(withEnergy(starterEngine(), t))));
    expect(others).not.toContain(silhouettePath(config));
  });
});
