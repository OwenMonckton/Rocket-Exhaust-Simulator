import { describe, expect, it } from 'vitest';
import type { BlastUnits } from '../render/blastInputs';
import { FIRST_BLAST_NOTE, MAX_BLAST_STEPS, NOTE_CUT_SHORT, NOTE_PLATE_TOO_SMALL, NOTE_VIEW_CHANGED, RUN_ARRIVALS, SIM_ARRIVAL_S, type BlastRun } from './blastCycle';
import {
  INTERRUPTED_GAP_S, beginBlastFrame, blastDrawnInAir, blastFade, blastNotOffered, blastNote, blastRunCaption, blastSimChosen, blastSinceKick, blastStarted, blastStepRequest, blastStepped, newBlastTrack, takeBlastReading,
  type BlastFrameIn, type BlastTrack,
} from './blastFrame';

const units: BlastUnits = { lengthM: 5, speed: 1e5, massKg: 141, density: 1, pressure: 1, timeS: 5e-5, impulseNs: 1 };
const PERIOD = 0.86;
const ARRIVAL = 1.16e-4;
/** The solver time of the formula's arrival, and of the end of the run. */
const arrivalSim = ARRIVAL / units.timeS;
const endSim = RUN_ARRIVALS * arrivalSim;

function frame(over: Partial<BlastFrameIn> = {}): BlastFrameIn {
  return {
    nowS: 0, gapS: 0.016, periodS: PERIOD, offered: true, mode: 'sim', available: true, calm: false, failed: false,
    firing: true, fire: 1, engine: 'orion-10m', affordKey: 'k1', ...over,
  };
}
function run(flashS: number): BlastRun {
  return {
    flashS, periodS: PERIOD, arrivalRealS: ARRIVAL, units,
    formula: { thrust: 3.5e6, isp: 2177, rate: 1 / PERIOD, massKg: 141 },
    regridded: false, plateCells: 30, standoff: 4.64, arrivedAtS: null, early: null,
  };
}
/** A frame at `nowS`, starting a run when told to, as the frame loop does: its flash on the last whole period. */
function tick(track: BlastTrack, nowS: number, over: Partial<BlastFrameIn> = {}) {
  const begin = beginBlastFrame(track, frame({ nowS, ...over }));
  if (begin.start) blastStarted(track, run(Math.floor(nowS / PERIOD) * PERIOD), false);
  return begin;
}
/** A track whose first charge went off at 0.86 s. */
function firstCharge(): BlastTrack {
  const track = newBlastTrack();
  tick(track, 0.8);
  expect(tick(track, PERIOD + 0.001).start).toBe(true);
  return track;
}

describe('a charge going off', () => {
  it('starts exactly one blast after a gap of many periods', () => {
    const track = newBlastTrack();
    let starts = 0;
    for (const t of [10.0, 10.016, 95.0, 95.016, 95.032]) if (tick(track, t).start) starts++;
    expect(starts).toBe(1);
  });
  it('starts nothing on the first frame, with nothing to compare against', () => {
    expect(tick(newBlastTrack(), 10.33).start).toBe(false);
  });
  it('starts no new blast once firing has stopped, and lets the last one play out', () => {
    const track = firstCharge();
    const last = track.run;
    const begin = tick(track, 2 * PERIOD + 0.001, { firing: false, fire: 0.5 });
    expect(begin.start).toBe(false);
    expect(begin.clear).toBe(false);
    expect(track.run).toBe(last);
  });
});

describe('a frame never asks the solver for more than its share of steps', () => {
  it('asks for the cap and a finite target, however long the frame took', () => {
    const track = firstCharge();
    for (const now of [PERIOD + 0.02, PERIOD + 5, 1e6]) {
      const ask = blastStepRequest(track, now)!;
      expect(ask.maxSteps).toBe(MAX_BLAST_STEPS);
      expect(Number.isFinite(ask.until)).toBe(true);
      expect(ask.until).toBeLessThanOrEqual(endSim + 1e-9);
    }
  });
  it('asks for no more than the pace the machine has been brought down to', () => {
    const track = firstCharge();
    expect(blastStepRequest(track, PERIOD + 0.02, 40)!.maxSteps).toBe(40);
    expect(blastStepRequest(track, PERIOD + 0.02, 5000)!.maxSteps).toBe(MAX_BLAST_STEPS);
    expect(blastStepRequest(track, PERIOD + 0.02, NaN)!.maxSteps).toBe(MAX_BLAST_STEPS);
  });
  it('asks for nothing with no blast running', () => {
    expect(blastStepRequest(newBlastTrack(), 3)).toBeNull();
  });
});

describe('one blast runs on the settings it went off with', () => {
  it('leaves its units and formula as they were when a slider or the altitude moves', () => {
    const track = firstCharge();
    const r = track.run!;
    const before = JSON.stringify({ units: r.units, formula: r.formula });
    tick(track, PERIOD + 0.1, { affordKey: 'k2' });
    blastStepped(track, PERIOD + 0.1, 0.5 * arrivalSim, false);
    tick(track, PERIOD + 0.2, { affordKey: 'k3' });
    expect(track.run).toBe(r);
    expect(JSON.stringify({ units: r.units, formula: r.formula })).toBe(before);
  });
});

describe('the view changing under a blast', () => {
  it('marks the run, and it gives no figure, but says why', () => {
    const track = firstCharge();
    blastStepped(track, PERIOD + 0.1, 0.4 * arrivalSim, true);
    expect(track.run!.regridded).toBe(true);
    // At the end of the run there is nothing to read: the view changed.
    const end = PERIOD + RUN_ARRIVALS * SIM_ARRIVAL_S + 0.01;
    expect(blastStepped(track, end, endSim, false)).toBeNull();
    const out = blastNote(track, tick(track, end + 0.001), frame());
    expect(out.simulated).toBeNull();
    expect(out.note).toBe(NOTE_VIEW_CHANGED);
  });
});

describe('the readings of the push', () => {
  it('pairs each reading with the stamp it was asked with', () => {
    const track = firstCharge();
    const earlyAt = PERIOD + 0.85 * RUN_ARRIVALS * SIM_ARRIVAL_S;
    const early = blastStepped(track, earlyAt, 0.85 * endSim, false);
    expect(early).not.toBeNull();
    // A reading with some other stamp (an older blast's) is not taken.
    takeBlastReading(track, early! - 2, 9e9);
    expect(track.run!.early).toBeNull();
    takeBlastReading(track, early!, 4.0e6);
    expect(track.run!.early).toBe(4.0e6);
    const endAt = PERIOD + RUN_ARRIVALS * SIM_ARRIVAL_S + 0.01;
    const late = blastStepped(track, endAt, endSim, false);
    expect(late).not.toBeNull();
    expect(late).not.toBe(early);
    // The early reading coming back again changes nothing.
    takeBlastReading(track, early!, 1);
    expect(track.run!.early).toBe(4.0e6);
    takeBlastReading(track, late!, 4.05e6);
    const out = blastNote(track, tick(track, endAt + 0.03), frame());
    expect(out.note).toBe('');
    expect(out.simulated!.thrust).toBeCloseTo(4.05e6 / PERIOD, 0);
    expect(out.simulated!.against).toEqual({ thrust: 3.5e6, isp: 2177 });
  });
  it('asks for none while the solver is behind the clock', () => {
    const track = firstCharge();
    const endAt = PERIOD + RUN_ARRIVALS * SIM_ARRIVAL_S + 0.01;
    expect(blastStepped(track, endAt, 0.5 * endSim, false)).toBeNull();
  });
  it('calls a blast cut short when the next charge comes first', () => {
    const track = firstCharge();
    blastStepped(track, PERIOD + 0.3, arrivalSim, false);
    const begin = tick(track, 2 * PERIOD + 0.001);
    expect(begin.start).toBe(true);
    // The figures shown are the cut-short blast's note until the new one runs its course.
    expect(blastNote(track, begin, frame()).note).toBe(NOTE_CUT_SHORT);
  });
});

describe('a machine that cannot keep up', () => {
  it('falls back to the drawn blast after two late arrivals in a row, until the settings change', () => {
    const track = firstCharge();
    // Never arrives: the next charge comes first, twice.
    expect(tick(track, 2 * PERIOD + 0.001).picture).toBe('sim');
    const second = tick(track, 3 * PERIOD + 0.001);
    expect(second.picture).toBe('drawn');
    expect(second.clear).toBe(true);
    expect(track.run).toBeNull();
    expect(tick(track, 4 * PERIOD + 0.001).picture).toBe('drawn');
    expect(tick(track, 4 * PERIOD + 0.002).start).toBe(false);
    // A real change of settings: try again.
    expect(tick(track, 4 * PERIOD + 0.003, { affordKey: 'k2' }).picture).toBe('sim');
    expect(tick(track, 5 * PERIOD + 0.001, { affordKey: 'k2' }).start).toBe(true);
  });
  it('does not fall back when one blast in between arrived', () => {
    const track = firstCharge();
    tick(track, 2 * PERIOD + 0.001);
    blastStepped(track, 2 * PERIOD + 0.3, 1.01 * arrivalSim, false);
    expect(tick(track, 3 * PERIOD + 0.001).picture).toBe('sim');
    expect(tick(track, 4 * PERIOD + 0.001).picture).toBe('sim');
    expect(tick(track, 5 * PERIOD + 0.001).picture).toBe('drawn');
  });
});

describe('a period that moves under the blasts', () => {
  /**
   * One drag of the pulse rate (or the throttle, which moves it too): the period goes from `fromS`
   * to `toS` over `dragS` seconds, then holds for a few more, frame by frame as the loop runs it,
   * with a solver that always keeps up. True if it fell back to the drawn blast.
   */
  function drag(fromS: number, toS: number, dragS: number, startS: number): boolean {
    const track = newBlastTrack();
    const frameS = 1 / 60;
    for (let t = startS; t < startS + dragS + 4; t += frameS) {
      const share = Math.min(1, (t - startS) / dragS);
      const periodS = fromS + (toS - fromS) * share;
      const begin = beginBlastFrame(track, frame({ nowS: t, periodS }));
      if (begin.start) blastStarted(track, { ...run(Math.floor(t / periodS) * periodS), periodS }, false);
      const r = track.run;
      if (r) blastStepped(track, t, Math.min(endSim, Math.max(0, ((t - r.flashS) / SIM_ARRIVAL_S) * arrivalSim)), false);
      if (track.fallbackKey !== null) return true;
    }
    return false;
  }
  it('never falls back for a solver that keeps up, however the period is dragged', () => {
    let drags = 0, fellBack = 0;
    for (const dragS of [1, 2, 3, 4, 5])
      for (const [fromS, toS] of [[0.86, 0.3], [0.3, 0.86], [0.86, 2], [2, 0.86], [0.5, 1.5], [1.5, 0.4], [0.86, 0.6]])
        for (const startS of [10, 10.13, 10.41, 10.77]) {
          drags++;
          if (drag(fromS, toS, dragS, startS)) fellBack++;
        }
    expect(drags).toBe(140);
    expect(fellBack).toBe(0);
  });
  it('does not count a run cut off by a charge less than its own period after its flash, and that breaks the streak', () => {
    const track = newBlastTrack();
    tick(track, 0.8);
    tick(track, PERIOD + 0.001); // run 1, flash at PERIOD
    // The rate is raised: with a period of 0.6 s a charge falls at 1.2 s, a third of a period after run 1's flash.
    const begin = beginBlastFrame(track, frame({ nowS: 1.201, periodS: 0.6 }));
    expect(begin.start).toBe(true);
    expect(track.lateArrivals).toBe(0);
    expect(blastNote(track, begin, frame()).note).toBe(NOTE_CUT_SHORT);
    // A late run after it is the first of a streak, not the second.
    blastStarted(track, { ...run(1.2), periodS: 0.6 }, false);
    beginBlastFrame(track, frame({ nowS: 1.801, periodS: 0.6 }));
    expect(track.lateArrivals).toBe(1);
    expect(track.fallbackKey).toBeNull();
  });
});

describe('an engine that has stopped', () => {
  it('counts nothing as late at however many charge times after, and ends the run under way without a count', () => {
    const track = firstCharge(); // its gas never arrives
    tick(track, 2 * PERIOD + 0.001); // that run is late: one
    expect(track.lateArrivals).toBe(1);
    // The engine stops with the second run under way, and runs down.
    for (let k = 3; k <= 8; k++) {
      const begin = tick(track, k * PERIOD + 0.001, { firing: false, fire: 0.5 });
      expect(begin.start).toBe(false);
      expect(begin.picture).toBe('sim');
    }
    expect(track.lateArrivals).toBe(0);
    expect(track.fallbackKey).toBeNull();
    expect(track.done).toBe(true);
    // Fired again, one late run is not a fallback.
    expect(tick(track, 9 * PERIOD + 0.001).start).toBe(true);
    tick(track, 10 * PERIOD + 0.001);
    expect(track.lateArrivals).toBe(1);
    expect(track.fallbackKey).toBeNull();
  });
});

describe('trying the simulated blast again', () => {
  it('forgets a fallback when Simulated is chosen again', () => {
    const track = firstCharge();
    tick(track, 2 * PERIOD + 0.001);
    tick(track, 3 * PERIOD + 0.001);
    expect(track.fallbackKey).toBe('k1');
    expect(tick(track, 3 * PERIOD + 0.1, { mode: 'drawn' }).picture).toBe('drawn');
    blastSimChosen(track);
    expect(track.fallbackKey).toBeNull();
    expect(track.lateArrivals).toBe(0);
    expect(tick(track, 3 * PERIOD + 0.2).picture).toBe('sim');
    expect(tick(track, 4 * PERIOD + 0.001).start).toBe(true);
  });
});

describe('what clears the grid', () => {
  it('a failure', () => {
    const track = firstCharge();
    const begin = tick(track, PERIOD + 0.1, { failed: true, firing: false });
    expect(begin).toEqual({ picture: 'drawn', clear: true, start: false });
    expect(track.run).toBeNull();
    expect(blastNote(track, begin, frame({ failed: true })).note).toBe('');
  });
  it('a different engine, which starts afresh', () => {
    const track = firstCharge();
    const begin = tick(track, PERIOD + 0.1, { engine: 'orion-20m' });
    expect(begin.clear).toBe(true);
    expect(begin.picture).toBe('sim');
    expect(track.run).toBeNull();
  });
  it('Drawn chosen, reduced motion, or no solver', () => {
    for (const over of [{ mode: 'drawn' as const }, { calm: true }, { available: false }]) {
      const track = firstCharge();
      const begin = tick(track, PERIOD + 0.1, over);
      expect(begin.clear).toBe(true);
      expect(begin.picture).toBe('drawn');
      expect(track.run).toBeNull();
    }
  });
  it('nothing for an engine whose blast is not offered', () => {
    const track = newBlastTrack();
    tick(track, 0.8, { offered: false });
    const begin = tick(track, PERIOD + 0.001, { offered: false });
    expect(begin).toEqual({ picture: 'drawn', clear: false, start: false });
  });
});

describe('the notes', () => {
  it('says the blast is drawn, or to fire the engine', () => {
    const track = newBlastTrack();
    expect(blastNote(track, tick(track, 1, { mode: 'drawn' }), frame({ mode: 'drawn' })).note).toBe('blast is drawn');
    const unlit = { mode: 'drawn' as const, firing: false, fire: 0 };
    expect(blastNote(track, tick(track, 1.1, unlit), frame(unlit)).note).toBe('fire the engine');
    const off = { firing: false, fire: 0 };
    expect(blastNote(track, tick(track, 1.2, off), frame(off)).note).toBe('fire the engine');
  });
  it('says the first blast is running until one has run its course', () => {
    const track = firstCharge();
    expect(blastNote(track, tick(track, PERIOD + 0.1), frame()).note).toBe(FIRST_BLAST_NOTE);
  });
});

describe('the picture', () => {
  it('fades the run once it is over, and with the engine', () => {
    const track = firstCharge();
    expect(blastFade(track, PERIOD + 0.3, 1)).toBe(1);
    expect(blastFade(track, PERIOD + 0.3, 0.4)).toBeCloseTo(0.4, 9);
    expect(blastFade(track, PERIOD + RUN_ARRIVALS * SIM_ARRIVAL_S + 0.2, 1)).toBe(0);
    expect(blastFade(newBlastTrack(), 1, 1)).toBe(0);
  });
  it('captions only a slowdown achieved, or says the blast is behind', () => {
    const track = firstCharge();
    expect(blastRunCaption(track, PERIOD + 0.1)).toBe('');
    expect(blastRunCaption(track, PERIOD + SIM_ARRIVAL_S + 0.05)).toMatch(/behind/);
    blastStepped(track, PERIOD + SIM_ARRIVAL_S + 0.1, arrivalSim, false);
    expect(blastRunCaption(track, PERIOD + SIM_ARRIVAL_S + 0.1)).toMatch(/^Blast slowed 3,000 times$/);
  });
});

describe('a tab that stalls', () => {
  /** Frames every `stepS` from `fromS` to `toS`, the blast stepping with the clock or never arriving. */
  function frames(track: BlastTrack, fromS: number, toS: number, stepS: number, arrive: boolean) {
    for (let t = fromS; t < toS; t += stepS) {
      tick(track, t, { gapS: stepS });
      const flash = track.run?.flashS ?? t;
      const solver = arrive ? Math.min(endSim, ((t - flash) / SIM_ARRIVAL_S) * arrivalSim) : 0;
      blastStepped(track, t, solver, false);
    }
  }
  it('names the gap that interrupts a run', () => {
    expect(INTERRUPTED_GAP_S).toBe(0.25);
  });
  it('falls back when two blasts in a row are late at a steady frame rate, as before', () => {
    const track = firstCharge();
    frames(track, PERIOD + 0.016, 3 * PERIOD + 0.01, 0.016, false);
    expect(track.fallbackKey).toBe('k1');
  });
  it('does not fall back for runs a long gap between frames interrupted', () => {
    const track = firstCharge();
    // Each run has one frame a second after it, as a hidden or throttled tab gives.
    tick(track, PERIOD + 0.2, { gapS: 0.016 });
    expect(tick(track, PERIOD + 1.2, { gapS: 1 }).start).toBe(true);
    tick(track, PERIOD + 1.3, { gapS: 0.1 });
    expect(tick(track, PERIOD + 2.3, { gapS: 1 }).start).toBe(true);
    expect(track.lateArrivals).toBe(0);
    expect(track.fallbackKey).toBeNull();
    expect(tick(track, PERIOD + 3.3, { gapS: 1 }).picture).toBe('sim');
  });
  it("keeps the last figures rather than replace them with an interrupted run's nothing", () => {
    const track = firstCharge();
    const figures = { figures: { thrust: 1, massFlow: 1, isp: 1 }, note: '' };
    track.outcome = figures;
    tick(track, PERIOD + 0.1, { gapS: 0.6 });
    tick(track, 2 * PERIOD + 0.001, { gapS: 0.016 });
    expect(track.outcome).toBe(figures);
  });
  it('gives an interrupted run with nothing before it the cut-short note', () => {
    const track = firstCharge();
    tick(track, PERIOD + 0.6, { gapS: 0.6 });
    const begin = tick(track, 2 * PERIOD + 0.001);
    expect(blastNote(track, begin, frame()).note).toBe(NOTE_CUT_SHORT);
  });
  it('gives figures as normal for a clean run after an interrupted one', () => {
    const track = firstCharge();
    tick(track, PERIOD + 0.6, { gapS: 0.6 });
    expect(tick(track, 2 * PERIOD + 0.001).start).toBe(true);
    const flash = track.run!.flashS;
    const earlyAt = flash + 0.85 * RUN_ARRIVALS * SIM_ARRIVAL_S;
    const early = blastStepped(track, earlyAt, 0.85 * endSim, false)!;
    takeBlastReading(track, early, 4.0e6);
    const endAt = flash + RUN_ARRIVALS * SIM_ARRIVAL_S + 0.01;
    const late = blastStepped(track, endAt, endSim, false)!;
    takeBlastReading(track, late, 4.02e6);
    const out = blastNote(track, tick(track, endAt + 0.02), frame());
    expect(out.note).toBe('');
    expect(out.simulated!.thrust).toBeCloseTo(4.02e6 / PERIOD, 0);
  });
});

describe('a stall, more closely', () => {
  /** A frame that starts a run as the frame loop does: the flash on the last whole period, maybe well before now. */
  function loopTick(track: BlastTrack, nowS: number, gapS: number, over: Partial<BlastRun> = {}) {
    const begin = beginBlastFrame(track, frame({ nowS, gapS }));
    if (begin.start) blastStarted(track, { ...run(Math.floor(nowS / PERIOD) * PERIOD), ...over }, false);
    return begin;
  }
  it('breaks the late streak: late, interrupted, late does not fall back', () => {
    const track = newBlastTrack();
    loopTick(track, 0.85, 0.016);
    loopTick(track, PERIOD + 0.001, 0.016); // run 1
    loopTick(track, 2 * PERIOD + 0.001, 0.016); // run 1 late; run 2
    expect(track.lateArrivals).toBe(1);
    loopTick(track, 2 * PERIOD + 0.5, 1); // run 2 interrupted
    loopTick(track, 3 * PERIOD + 0.001, 0.016); // run 2 ends interrupted; run 3
    expect(track.lateArrivals).toBe(0);
    const begin = loopTick(track, 4 * PERIOD + 0.001, 0.016); // run 3 late
    expect(track.lateArrivals).toBe(1);
    expect(begin.picture).toBe('sim');
  });
  it('counts a run started on the frame after a stall as interrupted, its flash most of a period gone', () => {
    const track = newBlastTrack();
    loopTick(track, 0.85, 0.016);
    loopTick(track, PERIOD + 0.001, 0.016); // run 1, late
    // A second-long stall: the next frame is most of a period after the charge that fires on it.
    const begin = loopTick(track, 2 * PERIOD + 0.8, 1);
    expect(begin.start).toBe(true);
    expect(track.run!.flashS).toBeLessThan(2 * PERIOD + 0.8 - 0.7);
    expect(track.interrupted).toBe(true);
    loopTick(track, 3 * PERIOD + 0.001, 0.016); // that run ends late: not counted
    expect(track.lateArrivals).toBe(0);
    expect(track.fallbackKey).toBeNull();
  });
  it('calls an interrupted run that was not read cut short, whatever else is true of it', () => {
    for (const over of [{ plateCells: 3 }, { regridded: true }]) {
      const track = newBlastTrack();
      loopTick(track, 0.85, 0.016);
      loopTick(track, PERIOD + 0.001, 0.016, over);
      loopTick(track, PERIOD + 0.6, 0.6);
      const begin = loopTick(track, 2 * PERIOD + 0.001, 0.016);
      expect(blastNote(track, begin, frame()).note).toBe(NOTE_CUT_SHORT);
    }
    // Not interrupted, the small plate still says so.
    const track = newBlastTrack();
    loopTick(track, 0.85, 0.016);
    loopTick(track, PERIOD + 0.001, 0.016, { plateCells: 3 });
    const begin = loopTick(track, 2 * PERIOD + 0.001, 0.016);
    expect(blastNote(track, begin, frame()).note).toBe(NOTE_PLATE_TOO_SMALL);
  });
});

describe('the air the blast is drawn in', () => {
  it("is the run's, not the settings' now, so a climb or a descent never switches it mid-blast", () => {
    const track = newBlastTrack();
    tick(track, 0.8);
    beginBlastFrame(track, frame({ nowS: PERIOD + 0.001 }));
    blastStarted(track, run(PERIOD), true);
    expect(blastDrawnInAir(track, false)).toBe(true);
    const vacuum = newBlastTrack();
    tick(vacuum, 0.8);
    beginBlastFrame(vacuum, frame({ nowS: PERIOD + 0.001 }));
    blastStarted(vacuum, run(PERIOD), false);
    expect(blastDrawnInAir(vacuum, true)).toBe(false);
    // With no run, the settings' own.
    expect(blastDrawnInAir(newBlastTrack(), true)).toBe(true);
  });
});

describe('another engine on the stand', () => {
  it('forgets everything, a fallback included, and says whether the grid needs clearing', () => {
    const track = firstCharge();
    tick(track, 2 * PERIOD + 0.001);
    tick(track, 3 * PERIOD + 0.001);
    expect(track.fallbackKey).toBe('k1');
    expect(track.run).toBeNull();
    expect(blastNotOffered(track)).toBe(false);
    expect(track).toEqual(newBlastTrack());
    const running = firstCharge();
    expect(blastNotOffered(running)).toBe(true);
    expect(running).toEqual(newBlastTrack());
  });
});

describe('the plate is kicked when the simulated gas reaches it, not when the clock says it should', () => {
  it('is at rest before any gas has arrived', () => {
    expect(blastSinceKick(newBlastTrack(), 5)).toBe(Infinity);
    expect(blastSinceKick(firstCharge(), PERIOD + 0.1)).toBe(Infinity);
  });
  it('stays at rest while the gas is behind the clock, past the time it should have arrived', () => {
    const track = firstCharge();
    const now = PERIOD + SIM_ARRIVAL_S + 0.1;
    blastStepped(track, now, 0.6 * arrivalSim, false);
    expect(blastSinceKick(track, now)).toBe(Infinity);
  });
  it('counts from the frame the gas arrived, however late', () => {
    const track = firstCharge();
    const arrived = PERIOD + SIM_ARRIVAL_S + 0.2;
    blastStepped(track, arrived - 0.016, 0.9 * arrivalSim, false);
    blastStepped(track, arrived, 1.01 * arrivalSim, false);
    expect(blastSinceKick(track, arrived)).toBe(0);
    expect(blastSinceKick(track, arrived + 0.3)).toBeCloseTo(0.3, 9);
  });
  it('carries the last kick on through the next charge until that one’s gas arrives', () => {
    const track = firstCharge();
    const first = PERIOD + SIM_ARRIVAL_S;
    blastStepped(track, first, arrivalSim, false);
    expect(tick(track, 2 * PERIOD + 0.001).start).toBe(true);
    blastStepped(track, 2 * PERIOD + 0.1, 0.4 * arrivalSim, false);
    expect(blastSinceKick(track, 2 * PERIOD + 0.1)).toBeCloseTo(2 * PERIOD + 0.1 - first, 9);
    const second = 2 * PERIOD + SIM_ARRIVAL_S + 0.05;
    blastStepped(track, second, arrivalSim, false);
    expect(blastSinceKick(track, second + 0.1)).toBeCloseTo(0.1, 9);
  });
  it('forgets the kick when the blast is drawn, the engine goes out or another engine goes on the stand', () => {
    for (const over of [{ mode: 'drawn' as const }, { firing: false, fire: 0 }, { engine: 'orion-20m' }]) {
      const track = firstCharge();
      blastStepped(track, PERIOD + SIM_ARRIVAL_S, arrivalSim, false);
      tick(track, PERIOD + SIM_ARRIVAL_S + 0.016, over);
      expect(blastSinceKick(track, PERIOD + SIM_ARRIVAL_S + 0.016)).toBe(Infinity);
    }
  });
});
