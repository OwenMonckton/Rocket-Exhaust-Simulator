// How many steps the gas solvers take each display frame.
//
// The solvers were built to take a fixed number of steps a frame (32). On a graphics card that cannot do that
// in a frame's time, the whole page stutters: the card does the same number of steps a second
// either way, but in a few long frames instead of many short ones. So the number is brought down
// until frames arrive on time. The gas then moves through its start-up at the same speed as
// before, and the page stays smooth. A card that keeps up is left at the full number.
//
// Separately, once nothing has changed for a while the number is eased down: a settled plume
// needs a third of the steps to stay as it is, and still air round an unlit engine almost none.

import { STEPS_PER_FRAME } from './fluidSim';

/** The least a frame gets, however slow the machine. */
export const MIN_STEPS = 2;
/** What a settled, lit plume is eased down to. */
export const SETTLED_STEPS = Math.round(STEPS_PER_FRAME / 3);
/** What an unlit engine in still air is eased down to. */
export const IDLE_STEPS = 2;
/** Solver steps with nothing changed before easing begins: five seconds at the full rate on a 60 Hz display. */
export const QUIET_STEPS = STEPS_PER_FRAME * 300;

/** A frame slower than this is late for a 60 Hz display (16.7 ms), with some slack. */
const SLOW_MS = 21;
/** How often the pace is reviewed, in frames. */
const CHECK_FRAMES = 8;
/** On-time frames before trying for more steps again; doubled each time the try fails. */
const PROBE_WAIT = 240;
const PROBE_WAIT_MAX = 3600;
/** Frames a try for more steps is watched for. */
const PROBE_FRAMES = 16;
/** Quiet solver steps for each step eased off, so the change is never more than one step a frame. */
const EASE_STEPS = STEPS_PER_FRAME * 2;

export interface PaceFrame {
  /** Time since the frame before, ms */
  intervalMs: number;
  /** Everything the solvers were asked to simulate, as text: a change in it means the gas is changing */
  key: string;
  /** False when the engine is unlit */
  lit: boolean;
}

export interface Pacer {
  /** The number of solver steps for this frame. */
  next(frame: PaceFrame): number;
}

export function createPacer(): Pacer {
  // The most steps a frame may take, and the most that has been found to fit.
  let budget = STEPS_PER_FRAME;
  let ceiling = STEPS_PER_FRAME;
  let smoothed: number | null = null;
  let sinceCheck = 0;
  let slowChecks = 0;
  let onTime = 0;
  let probeWait = PROBE_WAIT;
  // While a try for more steps is being watched: the frames left, and what to go back to.
  let probeLeft = 0;
  let probeFrom = 0;
  let lateInARow = 0;
  let quiet = 0;
  let lastKey: string | null = null;
  let lastLong = false;

  return {
    next({ intervalMs, key, lit }) {
      if (key !== lastKey) {
        quiet = 0;
        lastKey = key;
      }
      const target = lit ? SETTLED_STEPS : IDLE_STEPS;
      const cap = quiet < QUIET_STEPS ? STEPS_PER_FRAME : Math.max(target, STEPS_PER_FRAME - Math.floor((quiet - QUIET_STEPS) / EASE_STEPS));
      const capped = cap < budget;

      // One gap of a quarter of a second or more is not a slow frame: the tab was hidden, or the
      // page was busy loading. Two running are a machine that slow, and count.
      const long = intervalMs >= 250;
      const oneOff = long && !lastLong;
      lastLong = long;
      if (intervalMs > 0 && !oneOff) {
        smoothed = smoothed === null ? intervalMs : 0.75 * smoothed + 0.25 * intervalMs;
        sinceCheck++;
        if (probeLeft > 0) {
          // Trying for more steps: two late frames running and it is given up at once.
          lateInARow = intervalMs > SLOW_MS + 4 ? lateInARow + 1 : 0;
          probeLeft--;
          if (lateInARow >= 2) {
            budget = ceiling = probeFrom;
            probeLeft = 0;
            probeWait = Math.min(PROBE_WAIT_MAX, probeWait * 2);
            onTime = 0;
            sinceCheck = 0;
            smoothed = null;
          } else if (probeLeft === 0) {
            probeWait = PROBE_WAIT;
          }
        } else if (sinceCheck >= CHECK_FRAMES) {
          sinceCheck = 0;
          if (smoothed > SLOW_MS) {
            // Late twice running: cut by a third, and again at every review until frames are on time.
            slowChecks++;
            onTime = 0;
            if (slowChecks >= 2) {
              budget = ceiling = Math.max(MIN_STEPS, Math.floor(Math.min(budget, cap) * 0.7));
              slowChecks = 1;
            }
          } else {
            slowChecks = 0;
            if (!capped) {
              onTime += CHECK_FRAMES;
              if (budget < ceiling) budget++;
              else if (ceiling < STEPS_PER_FRAME && onTime >= probeWait) {
                probeFrom = ceiling;
                ceiling = Math.min(STEPS_PER_FRAME, ceiling + Math.max(1, Math.round(ceiling * 0.15)));
                budget = ceiling;
                probeLeft = PROBE_FRAMES;
                lateInARow = 0;
                onTime = 0;
              }
            }
          }
        }
      }

      const steps = Math.max(MIN_STEPS, Math.min(budget, cap));
      quiet += steps;
      return steps;
    },
  };
}
