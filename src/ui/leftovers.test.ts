// The smaller findings of the third UI critique (3 December 2026).
import { describe, expect, it } from 'vitest';
import { simulate } from '../physics/engine';
import { ENERGY_IDS } from '../physics/parts';
import { PRESETS, getPreset } from '../physics/presets';
import { energyGroup, scaleEntry } from './controls';
import { partEffect } from './partEffect';
import { cardFigure } from './picker';
import { fmtKelvin, fmtSeconds, fmtThrust } from './readouts';
import { standWords } from './runState';
import { createTraceModel, traceCaption, traceScale, type TraceRun } from './trace';

const run = (label: string, peak: number): TraceRun => ({ label, failed: false, points: [{ t: 0, thrust: 0 }, { t: 1, thrust: peak }] });

describe('the thrust trace after a different engine', () => {
  it('is scaled to this run when the last one was far bigger or smaller', () => {
    const merlin = run('Merlin 1D on Earth', 845000);
    const thruster = run('Your engine on Earth', 80);
    expect(traceScale(thruster, merlin).maxThrust).toBe(80);
    expect(traceScale(merlin, thruster).maxThrust).toBe(845000);
    // Runs of a like size still share a scale, so they can be compared.
    expect(traceScale(run('a', 500000), merlin).maxThrust).toBe(845000);
    // With nothing drawn yet, the last run is all there is to scale to.
    expect(traceScale(null, merlin).maxThrust).toBe(845000);
  });

  it('says the last run is not drawn where it would be a flat line or off the strip', () => {
    const merlin = run('Merlin 1D on Earth', 845000);
    expect(traceCaption(run('Your engine on Earth', 80), merlin)).toBe('This run: up to 80 N. Last run, not drawn at this scale: Merlin 1D on Earth, up to 845 kN.');
    expect(traceCaption(run('a', 500000), merlin)).toMatch(/Last run, in grey: Merlin 1D on Earth/);
  });

  it('is cleared for a new engine on the stand', () => {
    const m = createTraceModel();
    m.start('Merlin 1D on Earth');
    m.sample(0, 100);
    m.start('Merlin 1D on Earth');
    m.sample(0, 100);
    expect(m.last()).not.toBeNull();
    m.reset();
    expect(m.current()).toBeNull();
    expect(m.last()).toBeNull();
  });
});

describe('figures written one way', () => {
  it('puts a comma in the thousands of a thrust, a time and a temperature', () => {
    expect(fmtThrust(2261000)).toBe('2,261 kN');
    expect(fmtThrust(845000)).toBe('845 kN');
    expect(fmtSeconds(25799.4)).toBe('25,799 s');
    expect(fmtSeconds(313)).toBe('313 s');
    expect(fmtKelvin(380000)).toBe('380,000 K');
  });

  it('leaves no four digits run together on a picker card', () => {
    for (const p of PRESETS) expect(cardFigure(p), p.id).not.toMatch(/\d{4}/);
  });
});

describe('the energy sources', () => {
  it('are listed under the families the engine picker uses', () => {
    expect(energyGroup('combustion')).toBe('Chemical');
    expect(energyGroup('solid')).toBe('Chemical');
    expect(energyGroup('reactor')).toBe('Nuclear');
    expect(energyGroup('saltwater')).toBe('Nuclear');
    for (const id of ['resistojet', 'arcjet', 'ion', 'hall', 'mpd', 'vasimr'] as const) expect(energyGroup(id), id).toBe('Electric');
    expect(new Set(ENERGY_IDS.map(energyGroup)).size).toBe(3);
  });
});

describe('a thruster that is switched on, not fired', () => {
  it('has its own words on the button, the clock and the lamp', () => {
    expect(standWords(false)).toEqual({ start: 'Fire', stop: 'Shut down', clock: 'Hot-fire', ready: 'Armed', running: 'Firing' });
    expect(standWords(true)).toEqual({ start: 'Switch on', stop: 'Switch off', clock: 'Running', ready: 'Ready', running: 'Running' });
  });
});

describe('the line under the Exhaust picker', () => {
  it('reads as a sentence when the flow has separated', () => {
    const merlin = getPreset('merlin-1d')!.config;
    const flight = { altitudeKm: 0, throttle: 1 };
    const r = simulate(merlin, flight);
    expect(partEffect('exhaust', { config: merlin, flight }, { ...r, state: 'separated' })).toBe('Flow has separated here');
    expect(partEffect('exhaust', { config: merlin, flight }, { ...r, state: 'over' })).toBe('Over-expanded here');
  });
});

describe('a figure typed into a slider', () => {
  it('is taken in the unit the slider shows', () => {
    // 44.8 cm shown for 0.448 m: typing 50 means 50 cm.
    expect(scaleEntry('44.8 cm', '50', 0.448)).toBeCloseTo(0.5, 9);
    expect(scaleEntry('97 bar', '120', 97)).toBeCloseTo(120, 9);
    expect(scaleEntry('3.00 MW', '2.5', 3000)).toBeCloseTo(2500, 9);
    expect(scaleEntry('100 %', '60', 1)).toBeCloseTo(0.6, 9);
    expect(scaleEntry('× 1.00', '2', 1)).toBeCloseTo(2, 9);
    expect(scaleEntry('2,700 K', '2,500', 2700)).toBeCloseTo(2500, 9);
    expect(scaleEntry('1.06 m, ratio 16.0', '1.2', 1.06)).toBeCloseTo(1.2, 9);
    expect(scaleEntry('2.36 : 1', '2.5 : 1', 2.36)).toBeCloseTo(2.5, 9);
  });

  it('is refused when it is not a number, or the slider shows none to go by', () => {
    expect(scaleEntry('97 bar', 'lots', 97)).toBeNull();
    expect(scaleEntry('97 bar', '', 97)).toBeNull();
    expect(scaleEntry('97 bar', '-5', 97)).toBeNull();
    expect(scaleEntry('solids cannot throttle', '50', 1)).toBeNull();
    expect(scaleEntry('0.0 km', '50', 0)).toBeNull();
  });
});
