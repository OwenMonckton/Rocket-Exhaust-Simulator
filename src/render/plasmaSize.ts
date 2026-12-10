// The plasma-and-field solver's grid size. It is the plume grid's (SIM_NX by SIM_NY) unless a
// measuring tool asks for a wider reach: `setPlasmaReach(2)` gives twice the columns and twice
// the rows at the same cell size, so the grid covers twice the length and twice the height and
// its edges stand twice as far from the hoops. Nothing in the app uses this solver, so the app
// never changes it. Set it before a case is built and before the solver is created, and put it
// back to 1 afterwards: the app's wall pulse (wallInputs.ts) is built with `plasmaGrid` and
// `plasmaCells`, and runs on the blast grid, which this does not change.
//
// These are live bindings: every module reading them sees the value as it stands now.
import { SIM_NX, SIM_NY } from './fluidSim';

export let PLASMA_NX = SIM_NX;
export let PLASMA_NY = SIM_NY;
/** How many times the plume grid's reach the plasma grid has, along and out alike. */
export let PLASMA_REACH = 1;

export function setPlasmaReach(times: number): void {
  if (!(times >= 1) || Math.round(SIM_NX * times) !== SIM_NX * times || Math.round(SIM_NY * times) !== SIM_NY * times) {
    throw new Error(`A reach of ${times} does not give a whole number of cells`);
  }
  PLASMA_REACH = times;
  PLASMA_NX = SIM_NX * times;
  PLASMA_NY = SIM_NY * times;
}
