// When a failure shows, and what Relight or Rebuild puts back after it.
import { simulate } from '../physics/engine';
import type { Failure } from '../physics/types';
import type { AppState } from '../state/store';

/** How far the start-up ramp gets (0 to 1) before a failure of a lit engine shows. */
const LIT_FAILURE_RAMP = 0.6;

/** The failures of an engine that never starts: there is nothing to see first. */
export const NEVER_STARTS: Failure[] = ['inert', 'unsolved', 'underpowered', 'noVacuum', 'backpressure', 'igniterStarved', 'pelletOverdrawn'];

/**
 * Whether a failure shows now, `fire` into the start-up ramp. An engine that never lights (nothing to
 * burn, no answer from the chemistry, too little power, or a beam thruster in air) shows it as
 * Fire is pressed, with no flame first.
 */
export function latchesNow(failure: Failure, fire: number): boolean {
  if (!failure) return false;
  return NEVER_STARTS.includes(failure) ? fire > 0 : fire > LIT_FAILURE_RAMP;
}

/** How long a setup must stand, ms, before it counts as one the user chose rather than passed through. */
const SETTLE_MS = 400;

/**
 * Keeps the setup to go back to after a failure: the last one that would run and that the user
 * left standing for a moment. A slider dragged past a limit passes through many setups that would
 * run on its way; none of those is where the user was.
 */
export function createRestorePoint(initial: AppState): {
  /** The store changed to `s`, which would or would not survive firing, at `nowMs`. */
  changed(s: AppState, survives: boolean, nowMs: number): void;
  /** Time has passed with nothing changed. */
  tick(nowMs: number): void;
  /** Take `s` as the setup to go back to, now. */
  set(s: AppState): void;
  get(): AppState;
} {
  let good = initial;
  let pending: { s: AppState; at: number } | null = null;
  const settle = (nowMs: number) => {
    if (pending && nowMs - pending.at >= SETTLE_MS) {
      good = pending.s;
      pending = null;
    }
  };
  return {
    changed(s, survives, nowMs) {
      settle(nowMs);
      pending = null;
      if (!survives) return;
      // A different engine, or the same one somewhere else, was chosen whole: nothing to wait for.
      const whole = s.config.presetId !== good.config.presetId || s.config.energy !== good.config.energy || s.flight.world !== good.flight.world;
      if (whole) good = s;
      else pending = { s, at: nowMs };
    },
    tick: settle,
    set(s) {
      good = s;
      pending = null;
    },
    get: () => good,
  };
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
