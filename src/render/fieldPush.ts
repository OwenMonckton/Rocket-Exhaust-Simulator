// The rules of the field's push on a magnetic pulse's plasma when the field is not solved: the
// hoops' field stays as the loop formula has it, and presses on the plasma as a pressure of
// B²/2 (the magnetic constant is 1 in the solver's units). Plain arithmetic, no GPU: the
// solver's shader is a twin of these.
//
// The squeeze rule stands in for what a solved field would do. A plasma keeps the field out of
// itself, so at each station along the nozzle the flux that was spread over the whole circle
// inside the nozzle's line is crowded into the part the plasma has not filled, and the field
// there is taken as that much stronger. It is a rule and an assumption, not a solution.
import { WIRE_SHARE } from '../physics/pulsePlasma';
import { SIM_NX } from './fluidSim';
import { edgeModel } from './plasmaEdges';
import { ALFVEN_CAP } from './plasmaInputs';

/**
 * The most of the circle the plasma can fill: up to the hoop's conductor, whose radius is
 * `WIRE_SHARE` of the nozzle's diameter. So the field is squeezed 12.8 times at the very most.
 */
export const SQUEEZE_FILL_MAX = (1 - 2 * WIRE_SHARE) ** 2;

/** How many times stronger the field is with this share of the circle filled by plasma. */
export function squeezeOf(filled: number): number {
  if (!(filled > 0)) return 1;
  return 1 / (1 - Math.min(filled, SQUEEZE_FILL_MAX));
}

/**
 * The share of the circle inside the nozzle's line that is plasma, at one station. `shareAt(j)`
 * is how far row j's cell is plasma, 0 to 1; `line` is the line's radius there (nothing where
 * there is no nozzle). The cell the line cuts through counts by the part of it inside.
 */
export function filledShare(shareAt: (j: number) => number, line: number, cell: number, rows: number): number {
  if (!(line > 0)) return 0;
  let area = 0;
  for (let j = 0; j < rows; j++) {
    const inside = Math.min(1, line / cell - j);
    if (inside <= 0) break;
    area += shareAt(j) * (j + 0.5) * inside;
  }
  return (2 * area * cell * cell) / (line * line);
}

/**
 * The radius of the nozzle's line at each column of the grid: the hoops' radii joined by
 * straight lines, and nothing forward of the first hoop or aft of the last. The hoops are
 * found from the cells that hold their flux, as the solver's edges find them.
 */
export function nozzleLine(hold: Uint8Array, cell: number, upstream: number): Float32Array {
  const line = new Float32Array(SIM_NX);
  const hoops = edgeModel(cell, upstream, hold).hoops.slice().sort((a, b) => a.x - b.x);
  for (let n = 0; n + 1 < hoops.length; n++) {
    const from = hoops[n];
    const to = hoops[n + 1];
    const first = Math.max(0, Math.ceil((from.x + upstream) / cell - 0.5 - 1e-6));
    const last = Math.min(SIM_NX - 1, Math.floor((to.x + upstream) / cell - 0.5 + 1e-6));
    for (let i = first; i <= last; i++) {
      const x = (i + 0.5) * cell - upstream;
      const along = to.x > from.x ? Math.min(1, Math.max(0, (x - from.x) / (to.x - from.x))) : 0;
      line[i] = from.r + along * (to.r - from.r);
    }
  }
  return line;
}

/**
 * The push on a cell, per volume: minus the slope of the field's pressure (`slopeX`, `slopeR`:
 * the slope of B²/2 as the loop formula has it), times the squeeze squared, counted as far as
 * the cell is plasma (`share`), and moving thin plasma as if it were heavier by the squeezed B²
 * over the cap squared, as the time step's fastest signal has it.
 */
export function fieldPushOf(slopeX: number, slopeR: number, share: number, density: number, b2: number, squeeze: number): { x: number; r: number } {
  const k2 = squeeze * squeeze;
  const weight = (share * k2 * density) / (density + (k2 * b2) / (ALFVEN_CAP * ALFVEN_CAP));
  return { x: -slopeX * weight, r: -slopeR * weight };
}
