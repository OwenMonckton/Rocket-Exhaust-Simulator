import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from '../physics/engine';
import { starterEngine, withEnergy } from '../physics/reshape';
import type { EngineConfig } from '../physics/types';
import { beamShape } from '../render/beamView';
import { engineProfile } from '../render/geometry';
import { formatPower, voltageCopy, voltageStep } from './controls';
import { failureCopy, limitCopy, limitNote, restartLabel } from './copy';
import { silhouettePath } from './picker';
import { partEffect } from './partEffect';
import { beamReadout, gaugesFor, rowsHidden } from './readouts';

const space = { altitudeKm: 100, throttle: 1 };
const thruster = (type: 'ion' | 'hall' | 'mpd' | 'vasimr', patch: Partial<EngineConfig> = {}) => sanitize({ ...withEnergy(starterEngine(), type), ...patch });

describe('the plasma thrusters in the panel', () => {
  it('show the gauges they have, under their own names', () => {
    expect(gaugesFor('mpd')).toEqual(['structural', 'heating']);
    expect(gaugesFor('vasimr')).toEqual(['heating']);
    expect(limitCopy('structural', 'mpd').label).toBe('Onset');
    expect(limitCopy('heating', 'mpd').label).toBe('Electrode heat');
    expect(limitCopy('heating', 'vasimr').label).toBe('Wall heat');
    expect(rowsHidden('mpd')).toEqual(rowsHidden('ion'));
    expect(rowsHidden('vasimr')).toEqual(rowsHidden('ion'));
  });

  it('explain their failures, and are switched on again after one', () => {
    expect(failureCopy('onset', 'mpd').title).toBe('Too much current for the flow');
    expect(failureCopy('onset', 'mpd').text).toMatch(/unharmed/);
    expect(failureCopy('plasmaOverheat', 'vasimr').title).toBe('Overheated');
    expect(restartLabel('mpd', 'onset')).toBe('Switch on again');
    const r = simulate(thruster('mpd', { voltage: 600, exitDia: 1 }), space);
    expect(limitNote(r)).toMatch(/current/);
  });

  it('read out a plasma, an arc’s volts and amps, and a VASIMR’s energy for each ion', () => {
    const mpd = thruster('mpd');
    const m = beamReadout(simulate(mpd, space), mpd.propellant, 1, 'mpd');
    expect(m.exhaust).toBe('Argon plasma');
    expect(m.volts).toBe('150 V / 20,000 A');
    expect(m.power).toMatch(/^3\.00 MW \//);
    const v = thruster('vasimr');
    const out = beamReadout(simulate(v, space), v.propellant, 1, 'vasimr');
    expect(out.volts).toBe('550 eV for each ion');
    expect(out.colour).toBe('Colour: argon glowing pink-violet.');
    expect(partEffect('energy', { config: mpd, flight: space }, simulate(mpd, space))).toBe('3.00 MW at 150 V');
    expect(partEffect('energy', { config: v, flight: space }, simulate(v, space))).toBe('200 kW, 550 eV for each ion');
    expect(partEffect('propellant', { config: v, flight: space }, simulate(v, space))).toBe('Plasma leaving at 51.5 km/s');
    const ion = thruster('ion');
    expect(partEffect('propellant', { config: ion, flight: space }, simulate(ion, space))).toMatch(/^Atoms leaving at /);
    expect(beamReadout(simulate(ion, space), ion.propellant, 1, 'ion').exhaust).toBe('Xenon ions');
  });
});

describe('the plasma thrusters’ controls', () => {
  it('write power in megawatts where it is that big', () => {
    expect(formatPower(0.2)).toBe('200 W');
    expect(formatPower(2)).toBe('2.00 kW');
    expect(formatPower(200)).toBe('200 kW');
    expect(formatPower(1000)).toBe('1.00 MW');
    expect(formatPower(2500)).toBe('2.50 MW');
  });

  it('name the voltage for what it is on each', () => {
    expect(voltageCopy('ion').label).toBe('Voltage');
    expect(voltageCopy('mpd').label).toBe('Voltage');
    expect(voltageCopy('mpd').tip).toMatch(/arc/);
    expect(voltageCopy('vasimr').label).toBe('Ion energy');
    expect(voltageStep('mpd')).toBe(1);
    expect(voltageStep('ion')).toBe(10);
  });
});

describe('the plasma thrusters drawn', () => {
  it('have their own outline on the picker card', () => {
    const cards = (['ion', 'hall', 'mpd', 'vasimr'] as const).map((t) => silhouettePath(thruster(t)));
    expect(new Set(cards).size).toBe(4);
  });

  it('are a short open cup and a long tube, with a wide plume and a narrower one', () => {
    const mpd = thruster('mpd');
    const vasimr = thruster('vasimr');
    expect(engineProfile(mpd).beam).toBe('mpd');
    expect(engineProfile(vasimr).beam).toBe('vasimr');
    expect(engineProfile(vasimr).length / vasimr.exitDia).toBeGreaterThan(engineProfile(mpd).length / mpd.exitDia);
    expect(beamShape(mpd).halfAngleDeg).toBe(40);
    expect(beamShape(vasimr).halfAngleDeg).toBe(24);
  });
});
