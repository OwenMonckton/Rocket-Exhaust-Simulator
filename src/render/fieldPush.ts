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
import { PLASMA_NX } from './plasmaSize';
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
  const line = new Float32Array(PLASMA_NX);
  const hoops = edgeModel(cell, upstream, hold).hoops.slice().sort((a, b) => a.x - b.x);
  for (let n = 0; n + 1 < hoops.length; n++) {
    const from = hoops[n];
    const to = hoops[n + 1];
    const first = Math.max(0, Math.ceil((from.x + upstream) / cell - 0.5 - 1e-6));
    const last = Math.min(PLASMA_NX - 1, Math.floor((to.x + upstream) / cell - 0.5 + 1e-6));
    for (let i = first; i <= last; i++) {
      const x = (i + 0.5) * cell - upstream;
      const along = to.x > from.x ? Math.min(1, Math.max(0, (x - from.x) / (to.x - from.x))) : 0;
      line[i] = from.r + along * (to.r - from.r);
    }
  }
  return line;
}

/** The field's pressure on plasma: the hoops' field squared (`b2`) over two, times the squeeze squared. */
export function fieldPressure(b2: number, squeeze: number): number {
  return 0.5 * b2 * squeeze * squeeze;
}

/**
 * The push on a cell, per volume. The field is kept out of the plasma, so its pressure bears on
 * the plasma where the plasma ends: the pressure times the slope of how far cells are plasma
 * (`shareSlopeX`, `shareSlopeR`), which points into the plasma. Inside the plasma and in empty
 * space that slope is nothing and so is the push. This is the form that neither makes nor
 * loses energy: the work it does is the change in the squeezed field's energy. Thin plasma is
 * moved as if it were heavier by twice the pressure over the cap squared, as the time step's
 * fastest signal has it.
 */
export function fieldPushOf(shareSlopeX: number, shareSlopeR: number, density: number, pressure: number): { x: number; r: number } {
  const weight = (pressure * density) / (density + (2 * pressure) / (ALFVEN_CAP * ALFVEN_CAP));
  return { x: shareSlopeX * weight, r: shareSlopeR * weight };
}

/**
 * The pellet's density at which a cell starts to count as plasma for the field's pressure, and
 * at which it counts in full, each as a multiple of what the speed cap adds to the gas's weight
 * there (twice the pressure over the cap squared).
 */
export const HEAVY_FROM = 1;
export const HEAVY_FULL = 4;

/**
 * How far a cell is plasma for the field's pressure to bear on, 0 to 1. Counting a cell by the
 * share of its gas that is the pellet's put the pressure on the thin gas at the plasma's very
 * edge, where the speed cap threw most of it away (measured: the field then hardly held the
 * plasma at all). So the pressure bears where the pellet is dense enough to be moved nearly in
 * full under the cap. An assumption of the method, not of the engines.
 */
export function heavyShare(pelletDensity: number, pressure: number): number {
  const capMass = Math.max((2 * pressure) / (ALFVEN_CAP * ALFVEN_CAP), 1e-12);
  const t = Math.min(1, Math.max(0, (pelletDensity / capMass - HEAVY_FROM) / (HEAVY_FULL - HEAVY_FROM)));
  return t * t * (3 - 2 * t);
}

/**
 * The push on a cell with the speed cap's extra weight borne by every force on the gas, per
 * volume. The cap says gas in a field moves as if heavier by twice the field's pressure over
 * the cap squared. `fieldPushOf` made the gas that much heavier against the field's push only,
 * and left the gas's own pressure pushing on its true weight, so at the thin edge of the plasma
 * the gas's pressure always won and the field did not hold (measured: the hot ball never
 * stopped). Here the same share is taken off both. The solver's fluxes have already applied the
 * gas's pressure in full (minus its slope, `gasSlopeX`, `gasSlopeR`), so this hands back the
 * part the extra weight does not move. Where the field's push and the gas's pressure balance,
 * the gas stays still however thin it is. The weight is the field's, so it counts only the
 * share of the cell the field is in (`fieldShare`, one less the plasma's share): inside the
 * plasma, where the field is shut out, the gas moves as plain gas.
 */
export function heldPushOf(shareSlopeX: number, shareSlopeR: number, gasSlopeX: number, gasSlopeR: number, density: number, pressure: number, fieldShare: number): { x: number; r: number } {
  const w = density / (density + (2 * pressure * fieldShare) / (ALFVEN_CAP * ALFVEN_CAP));
  return { x: w * pressure * shareSlopeX + (1 - w) * gasSlopeX, r: w * pressure * shareSlopeR + (1 - w) * gasSlopeR };
}

/**
 * One direction's hand-back of the gas's pressure push (the second part of `heldPushOf`), kept
 * within what the solver did. The hand-back is worked out from a plain slope of the pressure,
 * the solver's own change from its fluxes, and at a shock the two disagree by a lot. So the
 * hand-back may only undo the solver's change of momentum, never add to it, and never more
 * than the share the field's weight bears (`share`, one less the share the gas takes up).
 */
export function limitedHandBack(handBack: number, solverChange: number, share: number): number {
  if (handBack * solverChange >= 0) return 0;
  return Math.sign(handBack) * Math.min(Math.abs(handBack), share * Math.abs(solverChange));
}
