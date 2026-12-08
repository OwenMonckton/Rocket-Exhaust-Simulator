// What the frame loop decides about one nuclear pulse charge's simulated blast: when it starts,
// how far its gas should have got, when its push is read and what that says. Plain arithmetic,
// kept apart from the frame loop so it can be tested without a canvas or a GPU.
import { MIN_PLATE_CELLS, blastGrid, type BlastUnits } from '../render/blastInputs';
import { slowdownCaption } from '../render/pulseView';
import type { SimulatedFigures } from '../render/simFigures';
import type { EngineConfig, FlightState } from '../physics/types';

/** The most solver steps in one frame. Set from the measurements recorded in docs/future-work.md under "Simulating the Orion blast — Three numbers set from the measurements": 128 steps cost about 3.5 ms on the machine measured. */
export const MAX_BLAST_STEPS = 128;
/** Seconds on screen from a charge's flash to its kick in the simulated picture. Set from the measurements recorded in docs/future-work.md under "Simulating the Orion blast — Three numbers set from the measurements". */
export const SIM_ARRIVAL_S = 0.25;
/** How many of the formula's arrival times a blast runs for. Set from the measurements recorded in docs/future-work.md under "Simulating the Orion blast — Three numbers set from the measurements". */
export const RUN_ARRIVALS = 3;

/** The note while the first blast of a firing has not yet run its course. */
export const FIRST_BLAST_NOTE = 'first blast running';
/** The notes that say why a finished blast gave no figures. */
export const NOTE_VIEW_CHANGED = 'view changed';
export const NOTE_PLATE_TOO_SMALL = 'zoom in on the plate to measure';
export const NOTE_CUT_SHORT = 'blast cut short';
/** Where even the closest view cannot give the plate enough cells: the grid has to hold the charge too. */
export const NOTE_TOO_FAR = 'charge too far from the plate to measure';

const G0 = 9.80665;
/** The share of the run at which the early reading of the push is taken. */
const EARLY_AT = 0.8;
/** How much the late push may exceed the early one, as a share of the late, before the push is called still rising. */
const STILL_RISING = 0.02;

/** One charge's blast, from its flash. */
export interface BlastRun {
  /** Clock time of the flash */
  flashS: number;
  periodS: number;
  /** The formula's arrival, real seconds */
  arrivalRealS: number;
  units: BlastUnits;
  /** For the settings it went off with */
  formula: { thrust: number; isp: number; rate: number; massKg: number };
  /** The view changed while it ran */
  regridded: boolean;
  plateCells: number;
  /** How far the charge went off from the plate, in plate radii (the grid's `standoff`) */
  standoff: number;
  /** Clock time the solver's clock passed the formula's arrival */
  arrivedAtS: number | null;
  /** The push at the first reading, N s */
  early: number | null;
}

/** True when a new charge goes off between two frames. A gap of many periods is still one charge. */
export function chargeFired(prevS: number, nowS: number, periodS: number): boolean {
  return Math.floor(nowS / periodS) > Math.floor(prevS / periodS);
}

/** The solver time the whole run lasts, in solver units. */
function runLength(run: BlastRun): number {
  return (RUN_ARRIVALS * run.arrivalRealS) / run.units.timeS;
}

/** The solver-units time the gas should have reached: even slow motion, the formula's arrival landing on the kick. */
export function simTarget(nowS: number, run: BlastRun): number {
  // Nothing that is not a clock time, or a length of time above nothing, aims the gas anywhere.
  if (!Number.isFinite(nowS) || !Number.isFinite(run.flashS) || !positive(run.arrivalRealS) || !positive(run.units.timeS)) return 0;
  const t = (((nowS - run.flashS) / SIM_ARRIVAL_S) * run.arrivalRealS) / run.units.timeS;
  return Math.min(runLength(run), Math.max(0, t));
}

/** A finite number above nothing. */
function positive(x: number): boolean {
  return Number.isFinite(x) && x > 0;
}

/**
 * When to take the two readings of the push: at 0.8 of the run and at its end. It is decided from
 * where the target is, and cannot tell a reading already taken from one due, so it says 'late'
 * whenever the target is at the end, 'early' whenever it is at or past 0.8 and short of the end,
 * and null before. The caller keeps track of what it has taken.
 */
export function readingDue(nowS: number, run: BlastRun): 'early' | 'late' | null {
  const target = simTarget(nowS, run);
  const end = runLength(run);
  if (!positive(end) || !Number.isFinite(nowS)) return null;
  if (target >= end) return 'late';
  if (target >= EARLY_AT * end) return 'early';
  return null;
}

/** The figures from a finished blast, or the note that says why there are none. */
export function blastOutcome(run: BlastRun, late: number | null): { figures: SimulatedFigures | null; note: string } {
  if (run.regridded) return { figures: null, note: NOTE_VIEW_CHANGED };
  if (run.plateCells < MIN_PLATE_CELLS) {
    // The closest view the grid allows: zooming in only helps if that gives the plate enough cells.
    const closest = blastGrid(0, 0, run.standoff).plateCells;
    return { figures: null, note: closest < MIN_PLATE_CELLS ? NOTE_TOO_FAR : NOTE_PLATE_TOO_SMALL };
  }
  // With no early reading there is nothing to judge the late one by, so that is cut short too.
  // One-sided on purpose: in thick air the blast wraps round the plate and the late push can fall below the early one.
  if (late === null || run.early === null || !positive(late) || !Number.isFinite(run.early) || late - run.early > STILL_RISING * late) {
    return { figures: null, note: NOTE_CUT_SHORT };
  }
  const f = run.formula;
  return {
    figures: {
      thrust: late * f.rate,
      massFlow: f.massKg * f.rate,
      isp: late / (f.massKg * G0),
      against: { thrust: f.thrust, isp: f.isp },
    },
    note: '',
  };
}

/** Times slower than life the blast was shown, once its gas has arrived; null before. */
export function achievedSlowdown(run: BlastRun): number | null {
  if (run.arrivedAtS === null) return null;
  const slow = (run.arrivedAtS - run.flashS) / run.arrivalRealS;
  return positive(slow) ? slow : null;
}

/** The line under the blast. A slowdown is only ever stated once it has been achieved. */
export function blastCaption(slowdown: number | null, behind: boolean, inAir: boolean): string {
  if (slowdown !== null) return slowdownCaption(slowdown, inAir);
  return behind ? 'Blast running behind on this machine' : '';
}

/** True after two blasts in a row whose gas had not arrived when the next charge went. */
export function cannotAfford(lateArrivals: number): boolean {
  return lateArrivals >= 2;
}

/**
 * What makes a blast's settings different enough to try simulating again after falling back. The
 * cost of a blast goes with how fine its grid is, so `span`, the grid's length in plate radii for
 * the view now (it moves in steps), is part of it: zooming in or out tries again.
 */
export function affordKey(cfg: EngineConfig, flight: FlightState, span: number): string {
  return [cfg.pulseYieldKt, cfg.pulseMassKg, cfg.pulseStandoffM, cfg.exitDia, flight.world ?? 'earth', Math.round(flight.altitudeKm / 5) * 5, span].join('|');
}
