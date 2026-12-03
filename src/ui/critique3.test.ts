// The third UI critique's five findings (3 December 2026), each pinned by what the page says.
import { describe, expect, it } from 'vitest';
import { burnNote } from '../physics/airBurn';
import { sanitize, simulate } from '../physics/engine';
import { getPreset } from '../physics/presets';
import { PROPELLANTS } from '../physics/propellants';
import { starterEngine, withEnergy } from '../physics/reshape';
import type { EngineConfig, FlightState } from '../physics/types';
import { createRestorePoint } from '../sim/rebuild';
import type { AppState } from '../state/share';
import { powerTip, throttleTip, tuneTitle, voltageCopy } from './controls';
import { TIPS, failureCopy, limitCopy, limitNote, realFigures, restartLabel } from './copy';
import { partEffect } from './partEffect';
import { putBackLine } from './putBack';
import { delta, fmtFlow, fmtGauge, fmtThrust, glanceFor, voltsRowCopy } from './readouts';

const space: FlightState = { altitudeKm: 100, throttle: 1 };
const thruster = (type: 'ion' | 'hall' | 'mpd' | 'vasimr', patch: Partial<EngineConfig> = {}) => sanitize({ ...withEnergy(starterEngine(), type), ...patch });

describe('1. the plasma thrusters in their own words', () => {
  it('names the MPD’s slider Arc voltage', () => {
    expect(voltageCopy('mpd').label).toBe('Arc voltage');
    expect(voltageCopy('ion').label).toBe('Voltage');
    expect(voltageCopy('vasimr').label).toBe('Ion energy');
  });

  it('explains power without a heater where there is none', () => {
    expect(powerTip('resistojet')).toBe(TIPS.powerKW);
    expect(powerTip('arcjet')).toBe(TIPS.powerKW);
    for (const beam of ['ion', 'hall', 'mpd', 'vasimr'] as const) expect(powerTip(beam), beam).not.toMatch(/heater/);
    expect(powerTip('mpd')).toMatch(/current/);
    expect(powerTip('vasimr')).not.toMatch(/arc/);
  });

  it('explains throttle by what it turns down', () => {
    expect(throttleTip('combustion')).toBe(TIPS.throttle);
    for (const beam of ['ion', 'hall', 'mpd', 'vasimr'] as const) {
      expect(throttleTip(beam), beam).toMatch(/power/);
      expect(throttleTip(beam), beam).not.toMatch(/chamber/);
    }
  });

  it('heads a beam thruster’s sliders Size and power', () => {
    expect(tuneTitle('combustion')).toBe('Size and pressure');
    expect(tuneTitle('arcjet')).toBe('Size and pressure');
    expect(tuneTitle('mpd')).toBe('Size and power');
    expect(tuneTitle('ion')).toBe('Size and power');
  });

  it('labels the voltage reading for what each thruster has', () => {
    expect(voltsRowCopy('ion').label).toBe('Voltage / beam current');
    expect(voltsRowCopy('hall').label).toBe('Voltage / beam current');
    expect(voltsRowCopy('mpd').label).toBe('Arc voltage / current');
    expect(voltsRowCopy('mpd').tip).toMatch(/arc/);
    expect(voltsRowCopy('vasimr').label).toBe('Ion energy');
    expect(voltsRowCopy('vasimr').tip).not.toMatch(/voltage/i);
  });

  it('says why each needs a vacuum, with no voltage arcing across where there is none', () => {
    expect(failureCopy('noVacuum', 'ion').text).toMatch(/voltage simply arcs across/);
    expect(failureCopy('noVacuum', 'vasimr').text).not.toMatch(/voltage/);
    expect(failureCopy('noVacuum', 'vasimr').text).toMatch(/radio waves/);
    expect(failureCopy('noVacuum', 'mpd').text).not.toMatch(/voltage simply arcs/);
    expect(failureCopy('noVacuum', 'mpd').text).toMatch(/current/);
    for (const t of ['mpd', 'vasimr'] as const) expect(failureCopy('noVacuum', t).text).toMatch(/unharmed.*vacuum/);
  });

  it('calls the MPD’s limit onset everywhere', () => {
    expect(limitCopy('structural', 'mpd').label).toBe('Onset');
    expect(failureCopy('onset', 'mpd').title).toBe('Onset: the arc starved');
    expect(failureCopy('onset', 'mpd').text).toMatch(/Lower the voltage/);
    const r = simulate(thruster('mpd', { voltage: 600, exitDia: 1 }), space);
    expect(r.failure).toBe('onset');
    expect(limitNote(r)).toBe('Past onset: too few atoms passing to carry the current.');
  });

  it('does not call argon the fastest in a list that has hydrogen', () => {
    expect(PROPELLANTS.argon.tip).not.toMatch(/fastest exhaust here/);
  });
});

describe('2. no impossible figure shown as a real one', () => {
  it('caps a gauge far past its limit', () => {
    expect(fmtGauge(0.5)).toBe('50%');
    expect(fmtGauge(1.01)).toBe('101%');
    expect(fmtGauge(9.99)).toBe('999%');
    expect(fmtGauge(181.84)).toBe('over 999%');
  });

  it('caps how far a figure is from stock', () => {
    expect(delta(1.5, 1)).toBe('+50.0% vs stock');
    expect(delta(0.5, 1)).toBe('-50.0% vs stock');
    expect(delta(300, 1)).toBe('over 10 times stock');
    expect(delta(1, 1)).toBe('same as stock');
  });

  it('writes no thrust as 0 N and a very small flow in micrograms', () => {
    expect(fmtThrust(0)).toBe('0 N');
    expect(fmtThrust(0.05)).toBe('50.0 mN');
    expect(fmtFlow(2e-8)).toBe('20.0 µg/s');
    expect(fmtFlow(5e-6)).toBe('5.0 mg/s');
  });

  it('gives an MPD past onset a thrust but no efficiency or exhaust speed', () => {
    const cfg = thruster('mpd', { powerKW: 10 });
    const r = simulate(cfg, space);
    expect(r.failure).toBe('onset');
    expect(realFigures(r)).toBe('thrust');
    expect(glanceFor(r, 0).isp).toBe('—');
    expect(glanceFor(r, 0).thrust).not.toBe('—');
    expect(partEffect('propellant', { config: cfg, flight: space }, r)).toBe('');
    const fine = simulate(thruster('mpd'), space);
    expect(realFigures(fine)).toBe('all');
    expect(glanceFor(fine, 1).isp).toMatch(/ s$/);
  });

  it('gives an engine the air holds shut no figures at all', () => {
    const merlin = getPreset('merlin-1d')!.config;
    const r = simulate(merlin, { altitudeKm: 0, throttle: 1, world: 'venus' });
    expect(r.failure).toBe('backpressure');
    expect(realFigures(r)).toBe('none');
    expect(glanceFor(r, 0)).toEqual({ thrust: '—', isp: '—' });
  });
});

describe('3. making an engine ready again', () => {
  const at = (patch: Partial<EngineConfig>): AppState => ({ config: sanitize({ ...getPreset('merlin-1d')!.config, ...patch }), flight: { altitudeKm: 0, throttle: 1 } });

  it('names the button for what it does: nothing is relit', () => {
    expect(restartLabel('combustion', 'burst')).toBe('Rebuild engine');
    expect(restartLabel('combustion', 'flameout')).toBe('Make ready again');
    expect(restartLabel('combustion', 'backpressure')).toBe('Make ready again');
    expect(restartLabel('mpd', 'onset')).toBe('Make ready again');
    expect(failureCopy('flameout', 'combustion').text).toMatch(/Making ready with nothing changed goes back to the last setup that ran/);
    expect(failureCopy('flameout', 'combustion').text).not.toMatch(/Relight/);
  });

  it('goes back to where a setting last rested, not to one only passed through', () => {
    const a = at({ chamberPressureBar: 97 });
    const through = at({ chamberPressureBar: 150 });
    const p = createRestorePoint(a);
    p.changed(through, true, 1000);
    p.changed(at({ chamberPressureBar: 400 }), false, 1100); // dragged on, past the limit
    p.tick(5000);
    expect(p.get()).toBe(a);
  });

  it('takes a setting that stood for a moment', () => {
    const a = at({ chamberPressureBar: 97 });
    const b = at({ chamberPressureBar: 150 });
    const p = createRestorePoint(a);
    p.changed(b, true, 1000);
    p.tick(1200);
    expect(p.get()).toBe(a);
    p.tick(1500);
    expect(p.get()).toBe(b);
    // Or that the next change finds already settled.
    const c = at({ chamberPressureBar: 160 });
    p.changed(c, true, 2000);
    p.changed(at({ chamberPressureBar: 400 }), false, 2600);
    expect(p.get()).toBe(c);
  });

  it('takes a different engine at once', () => {
    const a = at({});
    const raptor: AppState = { config: getPreset('raptor-2')!.config, flight: a.flight };
    const p = createRestorePoint(a);
    p.changed(raptor, true, 1000);
    expect(p.get()).toBe(raptor);
  });

  it('writes down what was put back', () => {
    const before = at({ chamberPressureBar: 400 });
    const after = at({ chamberPressureBar: 97 });
    expect(putBackLine(before, after)).toBe('Put back to the last setup that ran: chamber pressure 97 bar.');
    expect(putBackLine(after, after)).toBe('');
    const v = (patch: Partial<EngineConfig>): AppState => ({ config: thruster('vasimr', patch), flight: space });
    expect(putBackLine(v({ powerKW: 2000, voltage: 50 }), v({}))).toBe('Put back to the last setup that ran: power 200 kW, ion energy 550 eV.');
    const m = (patch: Partial<EngineConfig>): AppState => ({ config: thruster('mpd', patch), flight: space });
    expect(putBackLine(m({ voltage: 600 }), m({}))).toBe('Put back to the last setup that ran: arc voltage 150 V.');
    expect(putBackLine({ ...after, flight: { altitudeKm: 0, throttle: 0.4 } }, after)).toBe('Put back to the last setup that ran: throttle 100 %.');
  });

  it('says so when more was put back than it can list', () => {
    const before = at({ chamberPressureBar: 400, throatDia: 0.1, chamberDia: 0.5, exitDia: 0.5, chamberLen: 0.3 });
    const line = putBackLine(before, at({}));
    expect(line).toMatch(/^Put back to the last setup that ran: .+, .+, .+ and 2 more\.$/);
  });
});

describe('5. what the exhaust does in another world’s air, said where it is seen', () => {
  it('names the exhaust, not "it"', () => {
    const lean = sanitize({ ...starterEngine(), propellant: 'calculated', fuel: 'h2', oxidiser: 'lox', mixtureRatio: 12 } as EngineConfig);
    const titan: FlightState = { altitudeKm: 0, throttle: 1, world: 'titan' };
    expect(burnNote(lean, simulate(lean, titan), titan)).toBe('The exhaust’s leftover oxygen burns in the methane of Titan’s air.');
    const rich = sanitize({ ...lean, mixtureRatio: 4 });
    expect(burnNote(rich, simulate(rich, titan), titan)).toBe('Nothing in the exhaust burns in Titan’s air.');
  });
});
