import { describe, expect, it } from 'vitest';
import { getPreset } from '../physics/presets';
import { MIN_PLATE_CELLS, blastGrid, type BlastUnits } from '../render/blastInputs';
import {
  MAX_BLAST_STEPS, RUN_ARRIVALS, SIM_ARRIVAL_S, FIRST_BLAST_NOTE, NOTE_VIEW_CHANGED, NOTE_PLATE_TOO_SMALL, NOTE_CUT_SHORT, NOTE_TOO_FAR,
  achievedSlowdown, affordKey, blastCaption, blastOutcome, cannotAfford, chargeFired, readingDue, simTarget, type BlastRun,
} from './blastCycle';

const units: BlastUnits = { lengthM: 5, speed: 1e5, massKg: 141, density: 1, pressure: 1, timeS: 5e-5, impulseNs: 1 };
function make(over: Partial<BlastRun> = {}): BlastRun {
  return {
    flashS: 0, periodS: 0.86, arrivalRealS: 1.16e-4, units,
    formula: { thrust: 3.5e6, isp: 2177, rate: 1.163, massKg: 141 },
    regridded: false, plateCells: 30, standoff: 4.64, arrivedAtS: null, early: null, ...over,
  };
}

describe('the three numbers set from the measurements', () => {
  it('are the measured ones', () => {
    expect(MAX_BLAST_STEPS).toBe(128);
    expect(SIM_ARRIVAL_S).toBe(0.25);
    expect(RUN_ARRIVALS).toBe(3);
  });
});

describe('when a charge goes off', () => {
  it('fires one charge when a hidden tab comes back many periods later', () => {
    expect(chargeFired(10.0, 10.016, 0.86)).toBe(false);
    expect(chargeFired(10.31, 10.33, 0.86)).toBe(true);
    expect(chargeFired(10.0, 95.0, 0.86)).toBe(true);
  });
  it('does not fire on a clock that stands still or runs backwards', () => {
    expect(chargeFired(10.31, 10.31, 0.86)).toBe(false);
    expect(chargeFired(10.33, 10.31, 0.86)).toBe(false);
  });
});

describe('how far the gas should have got', () => {
  it('asks for even slow motion: half the screen time is half the real time', () => {
    const run = make({ flashS: 0, arrivalRealS: 1.16e-4 });
    expect(simTarget(SIM_ARRIVAL_S / 2, run) * run.units.timeS).toBeCloseTo(0.58e-4, 9);
    expect(simTarget(SIM_ARRIVAL_S, run) * run.units.timeS).toBeCloseTo(1.16e-4, 9);
  });
  it('is never below nothing nor beyond the run', () => {
    const run = make({ flashS: 5 });
    expect(simTarget(4, run)).toBe(0);
    const end = (RUN_ARRIVALS * run.arrivalRealS) / run.units.timeS;
    expect(simTarget(5 + 100, run)).toBeCloseTo(end, 9);
  });
});

describe('when the push is read', () => {
  const run = make();
  const end = (RUN_ARRIVALS * run.arrivalRealS) / run.units.timeS;
  const at = (frac: number) => SIM_ARRIVAL_S * (frac * RUN_ARRIVALS); // screen time at which the target is frac of the run
  it('is early from 0.8 of the run, late at its end, and not before', () => {
    expect(end).toBeGreaterThan(0);
    expect(readingDue(at(0.5), run)).toBeNull();
    expect(readingDue(at(0.8) + 1e-9, run)).toBe('early');
    expect(readingDue(at(0.95), run)).toBe('early');
    expect(readingDue(at(1), run)).toBe('late');
    expect(readingDue(at(2), run)).toBe('late');
  });
});

describe("a blast's outcome", () => {
  it("sets a blast's push against the formula for the settings it went off with", () => {
    const out = blastOutcome(make({ formula: { thrust: 3.5e6, isp: 2177, rate: 1.163, massKg: 141 }, early: 4.0e6 }), 4.05e6);
    expect(out.figures!.against).toEqual({ thrust: 3.5e6, isp: 2177 });
    expect(out.figures!.thrust).toBeCloseTo(4.05e6 * 1.163, 0);
    expect(out.figures!.massFlow).toBeCloseTo(141 * 1.163, 9);
    expect(out.figures!.isp).toBeCloseTo(4.05e6 / (141 * 9.80665), 6);
  });
  it('gives no figure for a blast the view changed under, a plate too small, or a push still rising', () => {
    const a = blastOutcome(make({ regridded: true, early: 4e6 }), 4e6);
    expect(a.figures).toBeNull();
    expect(a.note).toBe(NOTE_VIEW_CHANGED);
    expect(a.note).toBe('view changed');
    const b = blastOutcome(make({ plateCells: 23, early: 4e6 }), 4e6);
    expect(b.figures).toBeNull();
    expect(b.note).toBe('zoom in on the plate to measure');
    const c = blastOutcome(make({ early: 4e6 }), 4.1e6);
    expect(c.figures).toBeNull();
    expect(c.note).toBe(NOTE_CUT_SHORT);
    expect(c.note).toBe('blast cut short');
    const d = blastOutcome(make({ early: 4e6 }), null);
    expect(d.figures).toBeNull();
    expect(d.note).toBe(NOTE_CUT_SHORT);
    expect(blastOutcome(make({ early: null }), 4e6).note).toBe(NOTE_CUT_SHORT);
    expect(NOTE_PLATE_TOO_SMALL).toBe('zoom in on the plate to measure');
  });
  it('needs 24 cells across the plate, where the push settles to within a few per cent', () => {
    expect(MIN_PLATE_CELLS).toBe(24);
    expect(blastOutcome(make({ plateCells: 24, early: 4e6 }), 4e6).figures).not.toBeNull();
    expect(blastOutcome(make({ plateCells: 23, early: 4e6 }), 4e6).note).toBe(NOTE_PLATE_TOO_SMALL);
  });
  it('says the charge is too far from the plate where no zoom could give the plate enough cells', () => {
    expect(NOTE_TOO_FAR).toBe('charge too far from the plate to measure');
    // The grid always holds the charge, so beyond about 11.2 plate radii even the closest view is too coarse.
    expect(blastGrid(0, 0, 11.1).plateCells).toBeGreaterThanOrEqual(MIN_PLATE_CELLS);
    expect(blastGrid(0, 0, 11.3).plateCells).toBeLessThan(MIN_PLATE_CELLS);
    expect(blastOutcome(make({ plateCells: 23, standoff: 11.1, early: 4e6 }), 4e6).note).toBe(NOTE_PLATE_TOO_SMALL);
    expect(blastOutcome(make({ plateCells: 20, standoff: 11.3, early: 4e6 }), 4e6).note).toBe(NOTE_TOO_FAR);
    // The 10 m engine just past 56 m (at 56 m exactly the closest view still gives 24), and a 4 m plate at the stock 23.2 m.
    expect(blastGrid(0, 0, 56 / 5).plateCells).toBe(MIN_PLATE_CELLS);
    expect(blastOutcome(make({ plateCells: 22, standoff: 57 / 5, early: 4e6 }), 4e6).note).toBe(NOTE_TOO_FAR);
    expect(blastOutcome(make({ plateCells: 5, standoff: 23.2 / 2, early: 4e6 }), 4e6).note).toBe(NOTE_TOO_FAR);
    // The view changing still outranks it.
    expect(blastOutcome(make({ regridded: true, plateCells: 5, standoff: 30 }), 4e6).note).toBe(NOTE_VIEW_CHANGED);
  });
  it('allows a late push up to 2% above the early one', () => {
    expect(blastOutcome(make({ early: 4.0e6 }), 4.07e6).figures).not.toBeNull();
  });
  it('gives figures when the late push is below the early one, as in thick air where the blast wraps round the plate', () => {
    const out = blastOutcome(make({ early: 4.0e6 }), 3.2e6);
    expect(out.figures).not.toBeNull();
    expect(out.figures!.thrust).toBeCloseTo(3.2e6 * 1.163, 0);
  });
  it('the view changing outranks a small plate', () => {
    expect(blastOutcome(make({ regridded: true, plateCells: 3 }), 1).note).toBe('view changed');
  });
  it('says the first blast is running', () => {
    expect(FIRST_BLAST_NOTE).toBe('first blast running');
  });
});

describe('how slow the blast was shown', () => {
  it('is the screen time to the gas arriving over the formula arrival', () => {
    expect(achievedSlowdown(make({ flashS: 1, arrivedAtS: 1.25, arrivalRealS: 1e-4 }))).toBeCloseTo(2500, 6);
  });
  it('is null before the gas has arrived', () => {
    expect(achievedSlowdown(make({ arrivedAtS: null }))).toBeNull();
  });
});

describe('the caption', () => {
  it('never states a slowdown that was only aimed for', () => {
    expect(blastCaption(null, false, false)).toBe('');
    expect(blastCaption(null, true, false)).toMatch(/behind/);
    expect(blastCaption(null, true, false)).toBe('Blast running behind on this machine');
    expect(blastCaption(2200, false, false)).toBe('Blast slowed 2,200 times');
  });
  it('uses the same wording as the drawn blast for air and for below 1', () => {
    expect(blastCaption(2200, false, true)).toBe('Blast slowed 2,200 times: a fireball in this air');
    expect(blastCaption(0.5, false, false)).toBe('Blast shown 2 times faster than life');
  });
});

describe('nonsense in, nothing stated', () => {
  it('gives no figures for a push that is not a finite number above nothing', () => {
    for (const late of [NaN, Infinity, -Infinity, 0, -4e6]) {
      const out = blastOutcome(make({ early: 4e6 }), late);
      expect(out.figures).toBeNull();
      expect(out.note).toBe(NOTE_CUT_SHORT);
    }
    for (const early of [NaN, Infinity, -Infinity]) {
      const out = blastOutcome(make({ early }), 4e6);
      expect(out.figures).toBeNull();
      expect(out.note).toBe(NOTE_CUT_SHORT);
    }
  });
  it('aims the gas at nothing rather than at NaN', () => {
    expect(simTarget(NaN, make())).toBe(0);
    expect(simTarget(Infinity, make())).toBe(0);
    expect(simTarget(1, make({ flashS: NaN }))).toBe(0);
    expect(simTarget(1, make({ arrivalRealS: NaN }))).toBe(0);
    expect(simTarget(1, make({ arrivalRealS: 0 }))).toBe(0);
    expect(simTarget(1, make({ arrivalRealS: -1e-4 }))).toBe(0);
    expect(simTarget(1, make({ units: { ...units, timeS: 0 } }))).toBe(0);
    expect(simTarget(1, make({ units: { ...units, timeS: NaN } }))).toBe(0);
    expect(simTarget(1, make({ units: { ...units, timeS: -5e-5 } }))).toBe(0);
  });
  it('asks for no reading of a run with no length', () => {
    expect(readingDue(1, make({ arrivalRealS: 0 }))).toBeNull();
    expect(readingDue(1, make({ arrivalRealS: NaN }))).toBeNull();
    expect(readingDue(NaN, make())).toBeNull();
  });
  it('states no slowdown that is not a finite number above nothing', () => {
    expect(achievedSlowdown(make({ flashS: 1, arrivedAtS: 1 }))).toBeNull();
    expect(achievedSlowdown(make({ flashS: 1, arrivedAtS: 0.5 }))).toBeNull();
    expect(achievedSlowdown(make({ flashS: NaN, arrivedAtS: 1 }))).toBeNull();
    expect(achievedSlowdown(make({ flashS: 0, arrivedAtS: 1, arrivalRealS: 0 }))).toBeNull();
  });
});

describe('affording a blast', () => {
  it('is lost after two late blasts in a row', () => {
    expect(cannotAfford(0)).toBe(false);
    expect(cannotAfford(1)).toBe(false);
    expect(cannotAfford(2)).toBe(true);
    expect(cannotAfford(5)).toBe(true);
  });
  const cfg = getPreset('orion-10m')!.config;
  it('is the same key for settings that only differ by the altitude within 5 km, and another for a real change', () => {
    const k = affordKey(cfg, { altitudeKm: 10, throttle: 1 }, 8);
    expect(affordKey(cfg, { altitudeKm: 11, throttle: 0.5 }, 8)).toBe(k);
    expect(affordKey(cfg, { altitudeKm: 20, throttle: 1 }, 8)).not.toBe(k);
    expect(affordKey({ ...cfg, pulseYieldKt: cfg.pulseYieldKt * 2 }, { altitudeKm: 10, throttle: 1 }, 8)).not.toBe(k);
    expect(affordKey({ ...cfg, pulseMassKg: cfg.pulseMassKg * 2 }, { altitudeKm: 10, throttle: 1 }, 8)).not.toBe(k);
    expect(affordKey({ ...cfg, pulseStandoffM: cfg.pulseStandoffM * 2 }, { altitudeKm: 10, throttle: 1 }, 8)).not.toBe(k);
    expect(affordKey({ ...cfg, exitDia: cfg.exitDia * 2 }, { altitudeKm: 10, throttle: 1 }, 8)).not.toBe(k);
    expect(affordKey(cfg, { altitudeKm: 10, throttle: 1, world: 'mars' }, 8)).not.toBe(k);
  });
  it("is another key for another of the grid's span steps, so zooming out tries again", () => {
    const flight = { altitudeKm: 10, throttle: 1 };
    const near = blastGrid(8, 3, 4.64).span, far = blastGrid(40, 20, 4.64).span;
    expect(affordKey(cfg, flight, near)).toBe(affordKey(cfg, flight, near));
    expect(affordKey(cfg, flight, far)).not.toBe(affordKey(cfg, flight, near));
  });
});

describe('the cycle phase with the simulation\'s arrival', () => {
  it('lands the kick at the given arrival, and by default at the drawn blast\'s', async () => {
    const { cyclePhase } = await import('../render/pulseView');
    expect(cyclePhase(0.125, 0.86, 0.5).shell).toBeCloseTo(0.25, 9);
    expect(cyclePhase(0.6, 0.86, 0.5).sinceKick).toBeCloseTo(0.1, 9);
    expect(cyclePhase(0.3, 0.86)).toEqual(cyclePhase(0.3, 0.86, 0.25));
  });
});
