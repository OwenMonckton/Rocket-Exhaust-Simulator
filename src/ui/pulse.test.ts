// What the panels say and show for a nuclear pulse engine.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from '../physics/engine';
import { getPreset } from '../physics/presets';
import { formatRate, formatYield, hiddenFor, plateThicknessText, throttleTip, tuneTitle } from './controls';
import { TIPS, limitCopy } from './copy';
import { partEffect } from './partEffect';
import { putBackLine } from './putBack';
import { gaugesFor, pulseReadout, rowsHidden, simulatedAgainst, simulatedFlowShown } from './readouts';
import { SIMULATED_BLAST_TIP } from './copy';
import { BLAST_MENU_TIP, NO_PULSE_SIMULATION_NOTE, NO_SIMULATION_NOTE, noSimulationNote, plumeMenuLabel } from '../sim/stageRules';

const ten = getPreset('orion-10m')!.config;
const space = { altitudeKm: 100, throttle: 1 };
const r = simulate(ten, space);

describe('the Build column', () => {
  it('hides what a pulse engine has no use for, and nothing of its own', () => {
    for (const id of ['exhaust', 'scale', 'chambers', 'chamberDia', 'chamberLen', 'throatDia', 'nozzleLenPct', 'chamberPressureBar', 'mixtureRatio']) {
      expect(hiddenFor('pulse', id), id).toBe(true);
    }
    for (const id of ['energy', 'propellant', 'exitDia', 'wall', 'pulseYieldKt', 'pulseMassKg', 'pulseStandoffM', 'pulseRate', 'absorberTravelM', 'throttle', 'altitudeKm']) {
      expect(hiddenFor('pulse', id), id).toBe(false);
    }
  });

  it('keeps the pulse sliders off every other engine', () => {
    for (const energy of ['combustion', 'reactor', 'ion', 'arcjet'] as const) {
      for (const id of ['pulseYieldKt', 'pulseMassKg', 'pulseStandoffM', 'pulseRate', 'absorberTravelM', 'wall']) {
        expect(hiddenFor(energy, id), `${energy} ${id}`).toBe(true);
      }
    }
    expect(hiddenFor('ion', 'chamberDia')).toBe(true);
    expect(hiddenFor('combustion', 'chamberDia')).toBe(false);
  });

  it('names its sliders’ heading and says what its throttle does', () => {
    expect(tuneTitle('pulse')).toBe('Charge and plate');
    expect(throttleTip('pulse')).toBe(TIPS.throttlePulse);
    expect(TIPS.throttlePulse).toMatch(/further apart/);
  });

  it('gives its settings as figures', () => {
    expect(formatYield(1)).toBe('1.00 kt');
    expect(formatYield(0.15)).toBe('0.15 kt');
    expect(formatYield(12.34)).toBe('12.3 kt');
    expect(formatRate(1 / 0.86)).toBe('1.16 a second, one every 0.86 s');
    expect(plateThicknessText(0.075, 10)).toBe('7.5 cm, 46 tonnes');
  });
});

describe('the readings', () => {
  it('shows three gauges, named for the plate and its absorbers', () => {
    expect(gaugesFor('pulse')).toEqual(['structural', 'heating', 'instability']);
    expect(limitCopy('structural', 'pulse').label).toBe('Plate stress');
    expect(limitCopy('heating', 'pulse').label).toBe('Plate heating');
    expect(limitCopy('instability', 'pulse').label).toBe('Absorber travel');
    expect(limitCopy('instability', 'pulse').tip).toMatch(/further apart/);
    expect(limitCopy('instability', 'pulse').tip).toMatch(/never comes to rest.*half the kick/);
  });

  it('leaves out the nozzle, and keeps the surface and vacuum figures and the simulated blast', () => {
    expect(rowsHidden('pulse')).toEqual(['nozzleRow', 'pressRow']);
  });

  it('says what each pulse does, in a vacuum', () => {
    const p = pulseReadout(r, ten);
    expect(p.pulse).toBe('3.01 MN s / 65 m/s');
    expect(p.pulseSub).toBe('The plate is on its way back out when each blast turns it round');
    expect(p.temp).toBe('200 km/s / 100%');
    expect(p.tempLabel).toBe('Debris speed / share striking the plate');
    expect(p.flowSub).toBe('one 141 kg charge every 0.86 s');
    expect(p.exhaust).toBe('Tungsten plasma');
  });

  it('says how much of the kick is the air’s, where there is air, and that it is an estimate', () => {
    const cfg = sanitize({ ...ten, pulseYieldKt: 0.15 });
    const p = pulseReadout(simulate(cfg, { altitudeKm: 0, throttle: 1 }), cfg);
    expect(p.pulseSub).toMatch(/^\d+% of it from the blast in the air: an estimate\. The plate is on its way back out when each blast turns it round$/);
    expect(p.exhaust).toBe('Tungsten plasma, and a fireball of air');
    expect(p.note).toMatch(/^In air, \d+% of each kick comes from the blast: an estimate, good to a factor of two or three\.$/);
    expect(pulseReadout(r, ten).note).toBe('');
  });

  it('says what the parts are doing', () => {
    const s = { config: ten, flight: space };
    expect(partEffect('energy', s, r)).toBe('1.00 kt every 0.86 s');
    expect(partEffect('propellant', s, r)).toBe('Debris leaving at 200 km/s');
  });
});

describe('the log and the menus', () => {
  it('names a pulse engine’s settings when they are put back', () => {
    const before = { config: sanitize({ ...ten, pulseYieldKt: 5, absorberTravelM: 20 }), flight: space } as never;
    const after = { config: ten, flight: space } as never;
    expect(putBackLine(before, after)).toBe('Put back to the last setup that ran: charge yield 1.00 kt, absorber travel 13.0 m.');
  });

  it('says why there is no gas simulation', () => {
    expect(noSimulationNote('pulse')).toBe(NO_PULSE_SIMULATION_NOTE);
    expect(noSimulationNote('ion')).toBe(NO_SIMULATION_NOTE);
  });
});

describe('the Blast menu and the simulated row', () => {
  const mini = getPreset('mini-mag-orion')!.config;
  it('calls the first Display choice Blast on a plate engine and Plume elsewhere', () => {
    expect(plumeMenuLabel(ten)).toBe('Blast');
    expect(plumeMenuLabel(getPreset('merlin-1d')!.config)).toBe('Plume');
    // A magnetic pulse engine's blast is simulated too since 9 December 2026, with its field shown as a wall.
    expect(plumeMenuLabel(mini)).toBe('Blast');
    expect(BLAST_MENU_TIP).toMatch(/Simulated: the gas solver works out each blast/);
  });
  it('no longer says a blast cannot be simulated', () => {
    expect(NO_PULSE_SIMULATION_NOTE).not.toMatch(/not a steady flow/);
    expect(NO_PULSE_SIMULATION_NOTE).toBe('A pulse engine has no inside: its blast is simulated under Blast.');
    expect(noSimulationNote('pulse')).toBe(NO_PULSE_SIMULATION_NOTE);
    expect(noSimulationNote('magpulse')).toMatch(/magnetic/);
    expect(noSimulationNote('magpulse')).not.toBe(NO_PULSE_SIMULATION_NOTE);
  });
  it('sets a simulated figure against the formula it was measured beside', () => {
    const sim = { thrust: 4.2e6, isp: 2600, massFlow: 164, against: { thrust: 3.5e6, isp: 2177 } };
    expect(simulatedAgainst(sim, { thrust: 3.0e6, isp: 1900 })).toEqual({ thrust: 3.5e6, isp: 2177 });
    expect(simulatedAgainst({ thrust: 1, isp: 1, massFlow: 1 }, { thrust: 3.0e6, isp: 1900 })).toEqual({ thrust: 3.0e6, isp: 1900 });
  });
  it('shows no flow line for a pulse engine', () => {
    expect(simulatedFlowShown('pulse')).toBe(false);
    expect(simulatedFlowShown('combustion')).toBe(true);
  });
  it('words the row for a blast', () => {
    expect(SIMULATED_BLAST_TIP).toMatch(/zoom in on the plate/);
    expect(SIMULATED_BLAST_TIP).toMatch(
      /when the plate is too small in the view to measure \(zoom in on the plate\), or when the charge is too far from the plate for any view to show both finely enough\.$/,
    );
  });
});
