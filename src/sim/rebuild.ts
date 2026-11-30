// When a failure shows, and what Relight or Rebuild puts back after it.
import { simulate } from '../physics/engine';
import type { Failure } from '../physics/types';
import type { AppState } from '../state/store';

/** How far the start-up ramp gets (0 to 1) before a failure of a lit engine shows. */
const LIT_FAILURE_RAMP = 0.6;

/** The failures of an engine that never starts: there is nothing to see first. */
export const NEVER_STARTS: Failure[] = ['inert', 'unsolved', 'underpowered', 'noVacuum', 'backpressure'];

/**
 * Whether a failure shows now, `fire` into the start-up ramp. An engine that never lights (nothing to
 * burn, no answer from the chemistry, too little power, or a beam thruster in air) shows it as
 * Fire is pressed, with no flame first.
 */
export function latchesNow(failure: Failure, fire: number): boolean {
  if (!failure) return false;
  return NEVER_STARTS.includes(failure) ? fire > 0 : fire > LIT_FAILURE_RAMP;
}

/**
 * The engine to stand after Relight or Rebuild: the one now set up, if it would run (the user may
 * have done what the failure box said while it was showing), or else the last one that ran on
 * this world.
 */
export function engineAfterRebuild(current: AppState, lastGood: AppState): AppState {
  // Never back to another world: the last setup that ran may have run somewhere else, and a
  // restart is not a journey. There the engine stays as it is, to be put right where it stands.
  if (lastGood.flight.world !== current.flight.world) return current;
  return simulate(current.config, current.flight).failure ? lastGood : current;
}
