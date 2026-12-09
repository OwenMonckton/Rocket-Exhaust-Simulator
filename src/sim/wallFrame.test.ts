import { describe, expect, it } from 'vitest';
import { FIRST_BLAST_NOTE, MAX_BLAST_STEPS } from './blastCycle';
import {
  WALL_NOTE, WALL_REST_S, WALL_SHOWN_MIN_S, WALL_SHOWN_S,
  beginWallFrame, newWallTrack, takeWallReading, wallCaption, wallFade, wallNote, wallShownPeriod, wallStarted, wallStepRequest, wallStepped,
  type WallFrameIn,
} from './wallFrame';
import { WALL_RUN_TIME } from '../render/wallInputs';
import type { BlastUnits } from '../render/blastInputs';

const units: BlastUnits = { lengthM: 2, speed: 1e5, massKg: 3, density: 1, pressure: 1, timeS: 2e-5, impulseNs: 3e5 };
const formula = { thrust: 1000, isp: 5000, realPeriodS: 0.004, massKg: 3 };
const inp = (nowS: number, o: Partial<WallFrameIn> = {}): WallFrameIn => ({ nowS, picture: 'sim', firing: true, fire: 1, failed: false, engine: 'a', ...o });

/** A track with one pulse started at `flashS`. */
function started(flashS = 10) {
  const track = newWallTrack();
  expect(beginWallFrame(track, inp(flashS))).toEqual({ clear: false, start: true });
  wallStarted(track, flashS, units, formula);
  return track;
}

describe('how often a pulse is shown', () => {
  it('is the engine’s own rate up to one a second, the least that lets a pulse run its course on screen', () => {
    expect(WALL_SHOWN_MIN_S).toBe(1);
    expect(WALL_SHOWN_MIN_S).toBeGreaterThan(WALL_SHOWN_S);
    expect(wallShownPeriod(3)).toBe(3);
    expect(wallShownPeriod(0.004)).toBe(1);
    expect(wallShownPeriod(NaN)).toBe(1);
  });
});

describe('when a pulse starts', () => {
  it('starts the first as soon as the engine fires with the simulated picture', () => {
    const track = newWallTrack();
    expect(beginWallFrame(track, inp(5, { firing: false, fire: 0 })).start).toBe(false);
    expect(beginWallFrame(track, inp(5.1)).start).toBe(true);
  });

  it('does not start another while one is running, however long this machine takes over it', () => {
    const track = started(10);
    expect(beginWallFrame(track, inp(11)).start).toBe(false);
    expect(beginWallFrame(track, inp(60)).start).toBe(false);
  });

  it('starts the next once the one before has run its course, rested, and its period shown has passed', () => {
    const track = started(10);
    wallStepped(track, 10.5, WALL_RUN_TIME);
    // Over in half a second: the next waits for the period shown.
    expect(beginWallFrame(track, inp(10.9)).start).toBe(false);
    expect(beginWallFrame(track, inp(11.01)).start).toBe(true);
    // Over in four seconds on a slow machine: the next waits only for the rest.
    const slow = started(10);
    wallStepped(slow, 14, WALL_RUN_TIME);
    expect(beginWallFrame(slow, inp(14 + 0.5 * WALL_REST_S)).start).toBe(false);
    expect(beginWallFrame(slow, inp(14 + WALL_REST_S + 0.01)).start).toBe(true);
  });

  it('starts none with the engine stopped or failed: the one running plays out', () => {
    const track = started(10);
    wallStepped(track, 10.5, WALL_RUN_TIME);
    expect(beginWallFrame(track, inp(12, { firing: false, fire: 0.5 })).start).toBe(false);
    expect(beginWallFrame(track, inp(12, { failed: true })).start).toBe(false);
  });

  it('drops the pulse and clears the grid for the drawn picture or another engine', () => {
    const track = started(10);
    expect(beginWallFrame(track, inp(10.1, { picture: 'drawn' }))).toEqual({ clear: true, start: false });
    expect(track.run).toBeNull();
    const other = started(10);
    expect(beginWallFrame(other, inp(10.1, { engine: 'b' }))).toEqual({ clear: true, start: true });
  });
});

describe('how far the solver is asked to go', () => {
  it('aims the whole run at three quarters of a second on screen, and never asks for more than the pace', () => {
    const track = started(10);
    expect(WALL_SHOWN_S).toBe(0.75);
    expect(wallStepRequest(track, 10 + WALL_SHOWN_S / 2, 40)).toEqual({ until: WALL_RUN_TIME / 2, maxSteps: 40 });
    expect(wallStepRequest(track, 100, 1e9)).toEqual({ until: WALL_RUN_TIME, maxSteps: MAX_BLAST_STEPS });
    expect(wallStepRequest(newWallTrack(), 10, 40)).toBeNull();
  });
});

describe('the readings of the push', () => {
  it('asks for the early one once the solver is four fifths through, and the late one at the end until it comes', () => {
    const track = started(10);
    expect(wallStepped(track, 10.2, 0.5 * WALL_RUN_TIME)).toBeNull();
    const early = wallStepped(track, 10.6, 0.81 * WALL_RUN_TIME);
    expect(early).toBe(2);
    takeWallReading(track, early!, 1.49e5);
    expect(wallStepped(track, 10.7, 0.9 * WALL_RUN_TIME)).toBeNull();
    expect(wallStepped(track, 10.8, WALL_RUN_TIME)).toBe(3);
    expect(wallStepped(track, 10.9, WALL_RUN_TIME)).toBe(3);
    takeWallReading(track, 3, 1.5e5);
    expect(wallStepped(track, 11, WALL_RUN_TIME)).toBeNull();
  });

  it('gives figures at the engine’s real pulse rate, against the formula’s', () => {
    const track = started(10);
    takeWallReading(track, wallStepped(track, 10.6, 0.8 * WALL_RUN_TIME)!, 1.49e5);
    takeWallReading(track, wallStepped(track, 10.8, WALL_RUN_TIME)!, 1.5e5);
    const row = wallNote(track, inp(10.9));
    expect(row.note).toBe('');
    expect(row.simulated!.thrust).toBeCloseTo(1.5e5 / 0.004, 6);
    expect(row.simulated!.against).toEqual({ thrust: 1000, isp: 5000 });
  });

  it('gives none from a push that is not a number (a pulse with cells put back), and ignores a reading from another pulse', () => {
    const track = started(10);
    takeWallReading(track, 99, 5);
    takeWallReading(track, wallStepped(track, 10.6, 0.8 * WALL_RUN_TIME)!, 1.49e5);
    takeWallReading(track, wallStepped(track, 10.8, WALL_RUN_TIME)!, NaN);
    expect(wallNote(track, inp(10.9)).simulated).toBeNull();
  });

  it('keeps the last pulse’s figures while the next runs', () => {
    const track = started(10);
    takeWallReading(track, wallStepped(track, 10.6, 0.8 * WALL_RUN_TIME)!, 1.49e5);
    takeWallReading(track, wallStepped(track, 10.8, WALL_RUN_TIME)!, 1.5e5);
    expect(beginWallFrame(track, inp(11.1)).start).toBe(true);
    wallStarted(track, 11.1, units, formula);
    expect(wallNote(track, inp(11.2)).simulated).not.toBeNull();
    // The second pulse's stamps are its own.
    expect(wallStepped(track, 11.8, 0.85 * WALL_RUN_TIME)).toBe(4);
  });

  it('says why the row is empty', () => {
    const track = newWallTrack();
    expect(wallNote(track, inp(1, { firing: false, fire: 0 })).note).toBe('fire the engine');
    expect(wallNote(track, inp(1, { picture: 'drawn' })).note).toBe('blast is drawn');
    expect(wallNote(started(10), inp(10.1)).note).toBe(FIRST_BLAST_NOTE);
    expect(wallNote(track, inp(1, { failed: true }))).toEqual({ simulated: null, note: '' });
  });
});

describe('how strongly the gas is drawn', () => {
  it('is full while the pulse runs and fades over the rest once it is over', () => {
    const track = started(10);
    expect(wallFade(track, 12, 1)).toBe(1);
    wallStepped(track, 14, WALL_RUN_TIME);
    expect(wallFade(track, 14, 1)).toBe(1);
    expect(wallFade(track, 14 + WALL_REST_S / 2, 1)).toBeCloseTo(0.5, 9);
    expect(wallFade(track, 14 + WALL_REST_S, 0.5)).toBe(0);
    expect(wallFade(track, 12, 0.5)).toBe(0.5);
    expect(wallFade(newWallTrack(), 12, 1)).toBe(0);
  });
});

describe('the line under the picture', () => {
  it('says the field is shown as a solid wall, and nothing more until a pulse has run its course', () => {
    expect(WALL_NOTE).toBe('Magnetic field shown as a solid wall');
    expect(wallCaption(started(10), 10.5)).toBe(WALL_NOTE);
  });

  it('then says how far that pulse was slowed: its time on screen over its real time', () => {
    const track = started(10);
    // 5 solver times of 20 millionths of a second, shown over 2 seconds: 20,000 times.
    wallStepped(track, 12, WALL_RUN_TIME);
    expect(wallCaption(track, 12.1)).toBe(`${WALL_NOTE}. Blast slowed 20,000 times`);
  });

  it('says how many real pulses each one shown stands for, once two have been shown', () => {
    const track = started(10);
    wallStepped(track, 12, WALL_RUN_TIME);
    beginWallFrame(track, inp(12.5));
    wallStarted(track, 12.5, units, formula);
    // 2.5 seconds between the two shown; the engine's real pulses are 0.004 s apart.
    expect(wallCaption(track, 12.6)).toBe(`${WALL_NOTE}. Blast slowed 20,000 times, one pulse in 625 shown`);
  });
});
