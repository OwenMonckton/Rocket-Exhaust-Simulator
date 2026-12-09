// What the frame loop does about a magnetic pulse engine's blast when it is simulated with the
// field stood in for by a wall (src/render/wallInputs.ts): when a pulse starts, how far the solver
// is asked to go, when the push is read, and what the caption and the row of figures say. Plain
// state and arithmetic, as blastFrame.ts is for the Orion blast; runtime.ts only carries it out.
//
// One thing is unlike the Orion blast. A pulse here takes thousands of solver steps, more than a
// slow graphics card can take in the time one is shown. So a pulse is never cut off by the clock
// or given up for the drawn picture: the next pellet waits until this one's gas has run its
// course, and a slow machine simply shows the blast in slower motion. The caption says how slow.
import type { BlastUnits } from '../render/blastInputs';
import { slowdownCaption } from '../render/pulseView';
import type { SimulatedFigures } from '../render/simFigures';
import { WALL_RUN_TIME } from '../render/wallInputs';
import { FIRST_BLAST_NOTE, MAX_BLAST_STEPS, RUN_ARRIVALS, blastOutcome, type BlastRun } from './blastCycle';

/** Seconds on screen a pulse is shown over where the machine can keep up: the Orion blast's three arrivals. */
export const WALL_SHOWN_S = 0.75;
/** Seconds on screen between the pulses shown, at the least: faster engines show one pulse of many, and the caption says so. */
export const WALL_SHOWN_MIN_S = 1;
/** Seconds a finished pulse's gas takes to fade before the next pellet may go off. */
export const WALL_REST_S = 0.15;
/** The solver has run a pulse's course when it is this share of the way: its last step may stop just short. */
const RUN_OVER = 0.99;
/** The share of the run at which the early reading of the push is taken, as the Orion blast's. */
const EARLY_AT = 0.8;

export function wallShownPeriod(periodS: number): number {
  return periodS > WALL_SHOWN_MIN_S ? periodS : WALL_SHOWN_MIN_S;
}

/** Everything kept from frame to frame about the pulses. */
export interface WallTrack {
  /** The pulse now in the grid, as a run the Orion blast's judging of the push understands; null with none */
  run: BlastRun | null;
  /** How many pulses have started. Pulse n asks for its early reading as stamp 2n and its late as 2n + 1. */
  runs: number;
  /** Clock time the solver finished the pulse in the grid; null while it runs */
  endedAtS: number | null;
  /** The late reading is in */
  done: boolean;
  outcome: { figures: SimulatedFigures | null; note: string } | null;
  engine: string | null;
  /** Times slower than life the last finished pulse was shown */
  slow: number | null;
  /** Clock seconds between the last two pellets shown */
  cycleS: number | null;
}

export function newWallTrack(): WallTrack {
  return { run: null, runs: 0, endedAtS: null, done: false, outcome: null, engine: null, slow: null, cycleS: null };
}

export interface WallFrameIn {
  nowS: number;
  /** As `blastPicture` gives it: drawn when chosen, for reduced motion, without a solver, or with the field broken */
  picture: 'sim' | 'drawn';
  firing: boolean;
  /** How far the engine has run up: 0 unlit, 1 at full power */
  fire: number;
  failed: boolean;
  /** What makes it a different engine, whose grid starts afresh */
  engine: string;
}

const unlit = (inp: Pick<WallFrameIn, 'firing' | 'fire'>) => !inp.firing && !(inp.fire > 0);

function drop(track: WallTrack): boolean {
  const had = track.run !== null;
  track.run = null;
  track.endedAtS = null;
  track.done = false;
  return had;
}

/**
 * The start of a frame: whether the grid is to be cleared, and whether a pellet goes off now. One
 * goes off when the engine is firing and either none has yet, or the one before has run its
 * course, rested, and had its period on screen.
 */
export function beginWallFrame(track: WallTrack, inp: WallFrameIn): { clear: boolean; start: boolean } {
  let clear = false;
  if (track.engine !== inp.engine) {
    clear = drop(track);
    Object.assign(track, newWallTrack(), { engine: inp.engine });
  }
  if (inp.picture === 'drawn' || unlit(inp)) track.outcome = null;
  if (inp.picture === 'drawn') return { clear: drop(track) || clear, start: false };
  const run = track.run;
  const due = run === null || (track.endedAtS !== null && inp.nowS >= Math.max(run.flashS + run.periodS, track.endedAtS + WALL_REST_S));
  return { clear, start: due && inp.firing && !inp.failed };
}

/**
 * A new pulse is in the grid, its pellet gone off at `flashS`. The figures are at the engine's
 * real pulse rate, whatever rate is shown. A pulse has no plate to arrive at: as a run of the
 * Orion blast's it lasts three "arrivals", each a third of WALL_RUN_TIME.
 */
export function wallStarted(track: WallTrack, flashS: number, units: BlastUnits, formula: { thrust: number; isp: number; realPeriodS: number; massKg: number }): void {
  if (track.run) track.cycleS = flashS - track.run.flashS;
  track.run = {
    flashS,
    periodS: wallShownPeriod(formula.realPeriodS),
    arrivalRealS: (WALL_RUN_TIME / RUN_ARRIVALS) * units.timeS,
    units,
    formula: { thrust: formula.thrust, isp: formula.isp, rate: 1 / formula.realPeriodS, massKg: formula.massKg },
    regridded: false,
    // There is no plate to be seen too small: the wall's grid is the same at every zoom.
    plateCells: Infinity,
    standoff: 0,
    arrivedAtS: null,
    early: null,
  };
  track.runs++;
  track.endedAtS = null;
  track.done = false;
}

/** How far to ask the solver to go this frame: toward the whole run in WALL_SHOWN_S on screen, at most `pace` steps. */
export function wallStepRequest(track: WallTrack, nowS: number, pace: number = MAX_BLAST_STEPS): { until: number; maxSteps: number } | null {
  const run = track.run;
  if (!run) return null;
  const share = (nowS - run.flashS) / WALL_SHOWN_S;
  const until = Number.isFinite(share) ? Math.min(WALL_RUN_TIME, Math.max(0, share * WALL_RUN_TIME)) : 0;
  return { until, maxSteps: pace >= 0 && pace < MAX_BLAST_STEPS ? Math.floor(pace) : MAX_BLAST_STEPS };
}

/**
 * After the solver has stepped: note the end of the pulse, and say which reading of the push to
 * ask for, by its stamp, or null for none. The late one is asked for each frame until it comes
 * back, since the solver drops an ask while another is on its way.
 */
export function wallStepped(track: WallTrack, nowS: number, solverTime: number): number | null {
  const run = track.run;
  if (!run || track.done) return null;
  if (track.endedAtS === null && solverTime >= RUN_OVER * WALL_RUN_TIME) {
    track.endedAtS = nowS;
    const slow = (nowS - run.flashS) / (WALL_RUN_TIME * run.units.timeS);
    track.slow = Number.isFinite(slow) && slow > 0 ? slow : null;
  }
  if (track.endedAtS !== null) return 2 * track.runs + 1;
  if (run.early === null && solverTime >= EARLY_AT * WALL_RUN_TIME) return 2 * track.runs;
  return null;
}

/** A reading of the push, N s, that came back with `stamp`. One this pulse did not ask for is ignored. */
export function takeWallReading(track: WallTrack, stamp: number, push: number): void {
  const run = track.run;
  if (!run || track.done) return;
  if (stamp === 2 * track.runs && run.early === null) run.early = push;
  else if (stamp === 2 * track.runs + 1 && track.endedAtS !== null) {
    track.outcome = blastOutcome(run, push);
    track.done = true;
  }
}

/** True when a reading with this stamp is one the pulse in the grid is waiting for. */
export function wallWantsReading(track: WallTrack, stamp: number): boolean {
  const run = track.run;
  if (!run || track.done) return false;
  return (stamp === 2 * track.runs && run.early === null) || (stamp === 2 * track.runs + 1 && track.endedAtS !== null);
}

/** How strongly the pulse's gas is drawn: with the engine's run-down, and fading once the pulse is over. */
export function wallFade(track: WallTrack, nowS: number, fire: number): number {
  if (!track.run) return 0;
  const end = track.endedAtS === null ? 1 : Math.min(1, Math.max(0, 1 - (nowS - track.endedAtS) / WALL_REST_S));
  const f = Math.min(1, Math.max(0, fire)) * end;
  return Number.isFinite(f) ? f : 0;
}

/** Said on screen whenever the wall's picture is shown. */
export const WALL_NOTE = 'Magnetic field shown as a solid wall';

/**
 * The line under the picture: the note; then, once a pulse has run its course, how many times
 * slower than life it was shown; then, once two have been shown, how many real pulses each stands for.
 */
export function wallCaption(track: WallTrack, _nowS: number): string {
  if (track.slow === null) return WALL_NOTE;
  const realPeriodS = track.run ? 1 / track.run.formula.rate : NaN;
  const each = track.cycleS !== null && realPeriodS > 0 ? Math.round(track.cycleS / realPeriodS) : 1;
  return `${WALL_NOTE}. ${slowdownCaption(track.slow, false)}${each > 1 ? `, one pulse in ${each.toLocaleString('en-US')} shown` : ''}`;
}

/** The row of simulated figures, and why it is empty when it is. */
export function wallNote(track: WallTrack, inp: Pick<WallFrameIn, 'picture' | 'failed' | 'firing' | 'fire'>): { simulated: SimulatedFigures | null; note: string } {
  if (inp.failed) return { simulated: null, note: '' };
  if (unlit(inp)) return { simulated: null, note: 'fire the engine' };
  if (inp.picture === 'drawn') return { simulated: null, note: 'blast is drawn' };
  if (!track.outcome) return { simulated: null, note: FIRST_BLAST_NOTE };
  return { simulated: track.outcome.figures, note: track.outcome.note };
}
