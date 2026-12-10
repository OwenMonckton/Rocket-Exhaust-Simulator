// The plasma-and-field solver's grid size. It is the plume grid's (SIM_NX by SIM_NY) unless a
// measuring tool asks for a wider reach: `setPlasmaReach(2)` gives twice the columns and twice
// the rows at the same cell size, so the grid covers twice the length and twice the height and
// its edges stand twice as far from the hoops (all but the front one, which a second argument
// moves: the share of the grid's length forward of the ship's end). Nothing in the app uses
// this solver, so the app never changes it. Set it before a case is built and before the
// solver is created, and put it back to 1 afterwards: the app's wall pulse (wallInputs.ts) is
// built with `plasmaGrid` and `plasmaCells`, and runs on the blast grid, which this does not
// change.
//
// These are live bindings: every module reading them sees the value as it stands now.
import { SIM_NX, SIM_NY } from './fluidSim';

export let PLASMA_NX = SIM_NX;
export let PLASMA_NY = SIM_NY;
/** How many times the plume grid's reach the plasma grid has, along and out alike. */
export let PLASMA_REACH = 1;
/** The share of the grid's length that lies forward of the ship's end, unless a tool asks for more. */
export const FORWARD_SHARE = 1 / 16;
/** That share as it stands now. More of it moves the front edge away from the hoops as a wider reach moves the others. */
export let PLASMA_FORWARD = FORWARD_SHARE;

const whole = (n: number) => Math.abs(n - Math.round(n)) < 1e-9;

export function setPlasmaReach(times: number, forward = FORWARD_SHARE): void {
  if (!(times >= 1) || !whole(SIM_NX * times) || !whole(SIM_NY * times)) {
    throw new Error(`A reach of ${times} does not give a whole number of cells`);
  }
  if (!(forward > 0 && forward < 1) || !whole(SIM_NX * times * forward)) {
    throw new Error(`A forward share of ${forward} does not put the ship's end on a cell's edge`);
  }
  PLASMA_REACH = times;
  PLASMA_NX = Math.round(SIM_NX * times);
  PLASMA_NY = Math.round(SIM_NY * times);
  PLASMA_FORWARD = forward;
}
