// What the frame loop does about a nuclear pulse engine's simulated blast in one frame: whether
// the picture is simulated, when a blast starts, how far the solver is asked to go, when the push
// is read and which reading is which, and what the row of simulated figures says. Plain state and
// arithmetic, so it can be tested without a canvas or a GPU; runtime.ts only carries it out.
import type { SimulatedFigures } from '../render/simFigures';
import { blastPicture } from './stageRules';
import type { PlumeMode } from './runtime';
import {
  FIRST_BLAST_NOTE, MAX_BLAST_STEPS, NOTE_CUT_SHORT, RUN_ARRIVALS, SIM_ARRIVAL_S,
  achievedSlowdown, blastCaption, blastOutcome, cannotAfford, chargeFired, readingDue, simTarget, type BlastRun,
} from './blastCycle';

/** The solver has caught up with the clock when it is this share of the way to where the clock says. */
const CAUGHT_UP = 0.99;
/** Seconds over which a run's gas fades once it has run its course, before the next charge. */
const END_FADE_S = 0.1;
/**
 * Real seconds between two frames beyond which a run is interrupted: the tab was hidden or
 * throttled, not the machine too slow. The simulated arrival takes as long, so such a gap is a
 * whole arrival with no steps taken.
 */
export const INTERRUPTED_GAP_S = 0.25;

/** Everything kept from frame to frame about the blasts. */
export interface BlastTrack {
  /** The blast now in the grid; null with none */
  run: BlastRun | null;
  /** How many runs have started. Run n asks for its early reading as stamp 2n and its late as 2n + 1. */
  runs: number;
  /** The run in the grid has run its course and its outcome is in */
  done: boolean;
  /** The run went off in air: for its caption */
  inAir: boolean;
  /** A gap between frames longer than INTERRUPTED_GAP_S fell during the run in the grid, or just before it started */
  interrupted: boolean;
  /** This frame came after such a gap: a run started on it begins interrupted */
  startStalled: boolean;
  /** Blasts in a row whose gas had not arrived when the next charge went */
  lateArrivals: number;
  /** The settings (affordKey) for which blasts are drawn because they could not be afforded; null when they can be */
  fallbackKey: string | null;
  /** The engine the run belongs to (and the solver it ran on) */
  engine: string | null;
  /** What the last blast to run its course said; null before any has, this firing */
  outcome: { figures: SimulatedFigures | null; note: string } | null;
  /** Clock time of the last frame */
  prevS: number | null;
  /** Clock time a simulated blast's gas last reached the plate: when the plate was last kicked. Null with none yet */
  kickedAtS: number | null;
}

export function newBlastTrack(): BlastTrack {
  return { run: null, runs: 0, done: false, inAir: false, interrupted: false, startStalled: false, lateArrivals: 0, fallbackKey: null, engine: null, outcome: null, prevS: null, kickedAtS: null };
}

export interface BlastFrameIn {
  nowS: number;
  /** Real seconds since the frame before, before any clamping */
  gapS: number;
  periodS: number;
  /** As `blastPicture` takes them */
  offered: boolean;
  mode: PlumeMode;
  available: boolean;
  calm: boolean;
  failed: boolean;
  firing: boolean;
  /** How far the engine has run up: 0 unlit, 1 at full power */
  fire: number;
  /** What makes it a different engine, whose grid starts afresh */
  engine: string;
  affordKey: string;
}

/** What to do at the start of a frame: which picture, whether to clear the grid, whether a new blast starts. */
export interface BlastBegin {
  picture: 'sim' | 'drawn';
  clear: boolean;
  start: boolean;
}

/** The run's course is over: its outcome is in, from the late push if there is one. */
function finish(track: BlastTrack, late: number | null): void {
  if (!track.run || track.done) return;
  // An interrupted run that was not read is cut short, whatever else is true of it: the stall is why.
  const outcome = track.interrupted && late === null ? { figures: null, note: NOTE_CUT_SHORT } : blastOutcome(track.run, late);
  track.done = true;
  // An interrupted run never replaces figures with none: what it says is the stall's, not the blast's.
  if (track.interrupted && !outcome.figures && track.outcome?.figures) return;
  track.outcome = outcome;
}

/** Drop the run in the grid; true if there was one, so the grid has to be cleared. */
function drop(track: BlastTrack): boolean {
  const had = track.run !== null;
  track.run = null;
  track.done = false;
  return had;
}

/**
 * Share of a run's own period under which the next charge counts as having come early: the period
 * moved (the pulse rate or the throttle was changed) and the charges fell anew. Just under 1, so a
 * period that stayed the same never trips it by rounding.
 */
const REPHASED = 1 - 1e-6;

/**
 * The start of a frame. A failure, a different engine, or the drawn picture (chosen, for reduced
 * motion, without a solver, or because the blast could not be afforded) drops the run and clears
 * the grid. A charge going off ends the run before it, counting it late if its gas had not arrived;
 * two in a row and the blast is drawn until the settings change. A new run starts only while
 * firing: with the engine stopped the last one plays out, and nothing is counted late. A gap of
 * many periods is one charge.
 */
export function beginBlastFrame(track: BlastTrack, inp: BlastFrameIn): BlastBegin {
  const prevS = track.prevS;
  track.prevS = inp.nowS;
  if (track.fallbackKey !== null && track.fallbackKey !== inp.affordKey) {
    track.fallbackKey = null;
    track.lateArrivals = 0;
  }
  let clear = false;
  if (track.engine !== inp.engine) {
    clear = drop(track);
    track.outcome = null;
    track.kickedAtS = null;
    track.lateArrivals = 0;
    track.fallbackKey = null;
    track.engine = inp.engine;
  }
  const picture = blastPicture({ ...inp, unaffordable: track.fallbackKey !== null });
  const unlit = !inp.firing && !(inp.fire > 0);
  if (picture === 'drawn' || unlit) {
    track.outcome = null;
    track.kickedAtS = null;
  }
  if (picture === 'drawn') return { picture, clear: drop(track) || clear, start: false };

  // The gap before this frame fell during the run in the grid, even if a charge ends it now; and a
  // run started on this frame went off inside the gap, up to a period behind the clock.
  const stalled = inp.gapS > INTERRUPTED_GAP_S;
  track.startStalled = stalled;
  if (track.run && !track.done && stalled) track.interrupted = true;
  const fired = prevS !== null && inp.periodS > 0 && chargeFired(prevS, inp.nowS, inp.periodS);
  if (fired && track.run && !inp.firing) {
    // The engine has stopped: the run under way ends with this charge time, and says nothing about
    // whether this machine can keep up. Nor does any later charge time, with no charge going off.
    finish(track, null);
    track.lateArrivals = 0;
  } else if (fired && track.run) {
    // A run already over (read, or ended when the engine stopped) has been judged.
    const judged = track.done;
    // A charge that came less than the run's own period after its flash fell where it did because
    // the period moved, not because the solver was slow: like a stall, it says nothing about this
    // machine, so it is not counted and breaks the streak. Its run was cut short.
    const flashS = Math.floor(inp.nowS / inp.periodS) * inp.periodS;
    const rephased = !judged && flashS - track.run.flashS < REPHASED * track.run.periodS;
    if (rephased && !track.interrupted) {
      track.outcome = { figures: null, note: NOTE_CUT_SHORT };
      track.done = true;
    }
    // The run before has run its course, whether or not it had finished. One a stalled tab
    // interrupted says nothing about whether this machine can keep up, and breaks the streak:
    // falling back takes two late runs in a row with no stall in or between them.
    finish(track, null);
    const late = !judged && !track.interrupted && !rephased && track.run.arrivedAtS === null;
    track.lateArrivals = late ? track.lateArrivals + 1 : 0;
    if (cannotAfford(track.lateArrivals)) {
      track.fallbackKey = inp.affordKey;
      track.lateArrivals = 0;
      track.outcome = null;
      return { picture: 'drawn', clear: drop(track) || clear, start: false };
    }
  }
  return { picture, clear, start: fired && inp.firing && !inp.failed };
}

/** A new run is in the grid. */
export function blastStarted(track: BlastTrack, run: BlastRun, inAir: boolean): void {
  track.run = run;
  track.runs++;
  track.done = false;
  track.inAir = inAir;
  track.interrupted = track.startStalled;
  track.startStalled = false;
}

/** Whether the blast is drawn as in air: the run's own, so a climb or a descent never switches it mid-blast. */
export function blastDrawnInAir(track: BlastTrack, inAirNow: boolean): boolean {
  return track.run ? track.inAir : inAirNow;
}

/**
 * Another engine is on the stand: forget everything, a fallback included, so a plate engine coming
 * back starts afresh. True when there was a blast in the grid, which then has to be cleared.
 */
export function blastNotOffered(track: BlastTrack): boolean {
  const had = track.run !== null;
  Object.assign(track, newBlastTrack());
  return had;
}

/**
 * Simulated has been chosen again from the menu: forget a fallback, so the blast is tried afresh.
 * It is what someone would do on reading that the blast is drawn because it cannot be afforded.
 */
export function blastSimChosen(track: BlastTrack): void {
  track.fallbackKey = null;
  track.lateArrivals = 0;
}

/**
 * How far to ask the solver to go this frame: never more than a frame's steps, however long the
 * frame took, and no more than `pace`, what this machine has been brought down to (blastPace.ts).
 */
export function blastStepRequest(track: BlastTrack, nowS: number, pace: number = MAX_BLAST_STEPS): { until: number; maxSteps: number } | null {
  if (!track.run) return null;
  const maxSteps = pace >= 0 && pace < MAX_BLAST_STEPS ? Math.floor(pace) : MAX_BLAST_STEPS;
  return { until: simTarget(nowS, track.run), maxSteps };
}

/**
 * After the solver has stepped: note a regrid and the gas's arrival, and say which reading of the
 * push to ask for, by its stamp, or null for none. A reading is only asked for once the solver has
 * caught up with the clock; until it comes back it is asked for again each frame, since the solver
 * drops an ask while another is on its way. A run the view changed under is not read: its course
 * ends with the clock.
 */
export function blastStepped(track: BlastTrack, nowS: number, solverTime: number, regridded: boolean): number | null {
  const run = track.run;
  if (!run || track.done) return null;
  if (regridded) run.regridded = true;
  const arrival = run.arrivalRealS / run.units.timeS;
  if (run.arrivedAtS === null && Number.isFinite(arrival) && solverTime >= arrival) {
    run.arrivedAtS = nowS;
    track.kickedAtS = nowS;
  }
  const due = solverTime >= CAUGHT_UP * simTarget(nowS, run) ? readingDue(nowS, run) : null;
  if (due === 'late') {
    if (run.regridded) {
      finish(track, null);
      return null;
    }
    return 2 * track.runs + 1;
  }
  if (due === 'early' && run.early === null && !run.regridded) return 2 * track.runs;
  return null;
}

/** A reading of the push, N s, that came back with `stamp`. One the run did not ask for is ignored. */
export function takeBlastReading(track: BlastTrack, stamp: number, push: number): void {
  const run = track.run;
  if (!run || track.done || run.regridded) return;
  if (stamp === 2 * track.runs && run.early === null) run.early = push;
  else if (stamp === 2 * track.runs + 1) finish(track, push);
}

/** True when a reading with this stamp is one the run in the grid is waiting for. */
export function blastWantsReading(track: BlastTrack, stamp: number): boolean {
  const run = track.run;
  if (!run || track.done || run.regridded) return false;
  return (stamp === 2 * track.runs && run.early === null) || stamp === 2 * track.runs + 1;
}

/**
 * Seconds since a simulated blast's gas last reached the plate; Infinity (the plate at rest, no
 * thump) with none yet. The plate is kicked by the gas in the grid, when the solver gets it there,
 * and not by the clock: on a machine where the gas runs behind, the plate waits for it.
 */
export function blastSinceKick(track: BlastTrack, nowS: number): number {
  if (track.kickedAtS === null) return Infinity;
  const since = nowS - track.kickedAtS;
  return since >= 0 ? since : Infinity;
}

/** How strongly the run's gas is drawn: with the engine's run-down, and fading once the run is over. */
export function blastFade(track: BlastTrack, nowS: number, fire: number): number {
  const run = track.run;
  if (!run) return 0;
  const endS = run.flashS + RUN_ARRIVALS * SIM_ARRIVAL_S;
  const end = Math.min(1, Math.max(0, 1 - (nowS - endS) / END_FADE_S));
  const f = Math.min(1, Math.max(0, fire)) * end;
  return Number.isFinite(f) ? f : 0;
}

/** The line under the simulated blast: the slowdown achieved once the gas has arrived, or that it is behind. */
export function blastRunCaption(track: BlastTrack, nowS: number): string {
  const run = track.run;
  if (!run) return '';
  const behind = run.arrivedAtS === null && nowS - run.flashS >= SIM_ARRIVAL_S;
  return blastCaption(achievedSlowdown(run), behind, track.inAir);
}

/** The row of simulated figures, and why it is empty when it is. */
export function blastNote(track: BlastTrack, begin: BlastBegin, inp: Pick<BlastFrameIn, 'failed' | 'firing' | 'fire'>): { simulated: SimulatedFigures | null; note: string } {
  if (inp.failed) return { simulated: null, note: '' };
  const unlit = !inp.firing && !(inp.fire > 0);
  if (unlit) return { simulated: null, note: 'fire the engine' };
  if (begin.picture === 'drawn') return { simulated: null, note: 'blast is drawn' };
  if (!track.outcome) return { simulated: null, note: FIRST_BLAST_NOTE };
  return { simulated: track.outcome.figures, note: track.outcome.note };
}
