// What the panel shows and says for a magnetic pulse engine.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from '../physics/engine';
import { getPreset } from '../physics/presets';
import { KT_J } from '../physics/pulse';
import { noSimulationNote, rumbleShare, simulationOffered, skyOnly, vacuumEngineLine } from '../sim/stageRules';
import { NEVER_STARTS } from '../sim/rebuild';
import { energyGroup, formatCoilCurrent, formatPelletMass, formatPulseEnergy, formatPulseRate, hiddenFor, roundPulseEnergy, throttleTip, tuneTitle } from './controls';
import { FAILURE_COPY, TIPS, failureCopy, limitCopy, limitNote } from './copy';
import { partEffect } from './partEffect';
import { putBackLine } from './putBack';
import { gaugesFor, magPulseReadout, rowsHidden } from './readouts';

const mini = getPreset('mini-mag-orion')!.config;
const daedalus = getPreset('daedalus')!.config;
const space = { altitudeKm: 100, throttle: 1 };

describe('the controls', () => {
  it('show the pellet, the nozzle and the coils, and nothing of a chamber or a plate', () => {
    for (const id of ['pulseYieldKt', 'pulseMassKg', 'pulseRate', 'exitDia', 'coilCurrentMA', 'energy', 'propellant']) expect(hiddenFor('magpulse', id), id).toBe(false);
    for (const id of ['pulseStandoffM', 'wall', 'absorberTravelM', 'exhaust', 'throatDia', 'chamberPressureBar', 'mixtureRatio', 'fuel', 'powerKW', 'cooling']) expect(hiddenFor('magpulse', id), id).toBe(true);
  });
  it('keep the coil current off every other engine, and leave the plate engine’s as they were', () => {
    for (const energy of ['combustion', 'pulse', 'ion', 'reactor'] as const) expect(hiddenFor(energy, 'coilCurrentMA'), energy).toBe(true);
    expect(hiddenFor('pulse', 'pulseStandoffM')).toBe(false);
    expect(hiddenFor('combustion', 'pulseYieldKt')).toBe(true);
  });
  it('are headed and listed as a nuclear engine’s', () => {
    expect(tuneTitle('magpulse')).toBe('Pellet and nozzle');
    expect(energyGroup('magpulse')).toBe('Nuclear');
    expect(throttleTip('magpulse')).toBe(TIPS.throttleMagPulse);
  });
  it('give the energy in gigajoules, to three figures', () => {
    expect(formatPulseEnergy(mini.pulseYieldKt)).toBe('280 GJ');
    expect(formatPulseEnergy(daedalus.pulseYieldKt)).toBe('175 GJ');
    expect(formatPulseEnergy(1)).toBe('4,180 GJ');
    expect(formatPulseEnergy(0.001)).toBe('4.18 GJ');
    expect((roundPulseEnergy(0.06701) * KT_J) / 1e9).toBeCloseTo(280, 9);
  });
  it('give the mass in the unit that suits it', () => {
    expect(formatPelletMass(11.2)).toBe('11.2 kg');
    expect(formatPelletMass(0.00284)).toBe('2.84 g');
    expect(formatPelletMass(0.5)).toBe('500 g');
    expect(formatPelletMass(0.0001)).toBe('100 mg');
  });
  it('give the rate and the current plainly', () => {
    expect(formatPulseRate(250)).toBe('250 a second');
    expect(formatPulseRate(1)).toBe('1 a second');
    expect(formatPulseRate(0.1)).toBe('0.1 a second');
    expect(formatCoilCurrent(50)).toBe('50 MA');
    expect(formatCoilCurrent(27.25)).toBe('27.3 MA');
  });
});

describe('the gauges and failures', () => {
  it('are the field, the nozzle’s heat and the igniter, each owning up to its assumption', () => {
    expect(gaugesFor('magpulse')).toEqual(['structural', 'heating', 'instability']);
    expect(limitCopy('structural', 'magpulse').label).toBe('Field');
    expect(limitCopy('heating', 'magpulse').label).toBe('Nozzle heating');
    expect(limitCopy('instability', 'magpulse').label).toBe('Igniter power');
    for (const key of ['structural', 'heating', 'instability'] as const) expect(limitCopy(key, 'magpulse').tip).toMatch(/assumption/);
    expect(limitCopy('structural', 'pulse').label).toBe('Plate stress');
  });
  it('have words for each way it stops', () => {
    for (const f of ['fieldBroken', 'nozzleMelted', 'igniterStarved'] as const) {
      expect(FAILURE_COPY[f].title.length).toBeGreaterThan(5);
      expect(limitNote({ ...simulate(mini, space), failure: f })).toMatch(/^Past its limit|^Each pellet/);
    }
    expect(FAILURE_COPY.igniterStarved.text).toMatch(/unharmed/);
    expect(failureCopy('noVacuum', 'magpulse').text).toMatch(/magnetic field/);
    expect(failureCopy('noVacuum', 'ion').text).toBe(FAILURE_COPY.noVacuum.text);
    expect(NEVER_STARTS).toContain('igniterStarved');
    // In air it is an engine that will not light, not a thruster.
    expect(limitNote(simulate(mini, { altitudeKm: 0, throttle: 1 }))).toBe('This engine only runs in a vacuum: take it up until the altitude reads vacuum.');
    expect(limitNote(simulate(getPreset('nstar')!.config, { altitudeKm: 0, throttle: 1 }))).toMatch(/^This thruster only runs/);
  });
});

describe('the readings', () => {
  it('leave out the nozzle, pressure, sea-level and simulated rows', () => {
    expect(rowsHidden('magpulse')).toEqual(['ispBothRow', 'nozzleRow', 'pressRow', 'simRow']);
  });
  it('give each pulse, the jet, and the igniter', () => {
    const m = magPulseReadout(simulate(mini, space), mini, 1);
    expect(m.pulse).toBe('1.1 MN s');
    expect(m.pulseLabel).toBe('Each pulse');
    expect(m.temp).toBe('98.2 km/s / 19%');
    expect(m.tempLabel).toBe('Jet speed / share of energy in the jet');
    expect(m.igniter).toBe('72 MJ a pulse, 72 MW on average');
    expect(m.flowSub).toBe('one 11.2 kg pulse every 1 s');
    expect(m.exhaust).toBe('Plasma of plastic and curium');
    const d = magPulseReadout(simulate(daedalus, space), daedalus, 1);
    expect(d.pulse).toBe('30.1 kN s');
    expect(d.temp).toBe('10,600 km/s / 91%');
    expect(d.igniter).toBe('2.7 GJ a pulse, 675 GW on average');
    expect(d.flowSub).toBe('250 pellets of 2.84 g a second');
  });
  it('say it will not light in air', () => {
    const r = simulate(mini, { altitudeKm: 0, throttle: 1 });
    expect(magPulseReadout(r, mini, 0).run).toBe('Will not light in air');
    expect(magPulseReadout(simulate(mini, space), mini, 0).run).toBe('Forecast: the engine is unlit');
  });
});

describe('the lines under the parts and in the log', () => {
  it('say what the source and the pellet are doing', () => {
    const r = simulate(daedalus, space);
    expect(partEffect('energy', { config: daedalus, flight: space }, r)).toBe('175 GJ, 250 a second');
    expect(partEffect('propellant', { config: daedalus, flight: space }, r)).toBe('Jet leaving at 10,600 km/s');
  });
  it('name its settings when they are put back', () => {
    const before = { config: sanitize({ ...mini, coilCurrentMA: 20, pulseMassKg: 30 }), flight: space } as never;
    const after = { config: mini, flight: space } as never;
    expect(putBackLine(before, after)).toBe('Put back to the last setup that ran: mass per pulse 11.2 kg, coil current 50 MA.');
    const wider = { config: sanitize({ ...mini, exitDia: 20, pulseYieldKt: 0.1 }), flight: space } as never;
    expect(putBackLine(wider, after)).toBe('Put back to the last setup that ran: energy per pulse 280 GJ, nozzle 10.00 m.');
  });
  it('treat it as an engine of the vacuum with no gas to simulate and no sound', () => {
    expect(skyOnly(mini)).toBe(true);
    expect(simulationOffered(mini)).toBe(false);
    expect(noSimulationNote('magpulse')).toMatch(/blast/);
    expect(noSimulationNote('magpulse')).toMatch(/magnetic/);
    expect(rumbleShare(mini)).toBe(0);
    expect(vacuumEngineLine({ maxAltitudeKm: 100 })).toBe('Altitude set to 100 km: this engine only runs in a vacuum.');
  });
});
