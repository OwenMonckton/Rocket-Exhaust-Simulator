/**
 * The field of a magnetic pulse engine stood in for by a solid wall:
 * docs/superpowers/specs/2026-12-09-magpulse-wall-design.md. An approximation. A real field gives
 * way, stores energy and leaks plasma; a wall does none of that, so the push it takes is more
 * than a real nozzle's.
 *
 * The wall is the nozzle's line through the hoops (nozzleLine in fieldPush.ts), shrunk toward
 * the point the pellet goes off at, and shut across the front. How far it is shrunk comes from
 * the figure the simulator already has for how hard the blast presses the field: the structural
 * limit of magPulse.ts, the jet's energy over what the field can hold. The textbook's rule for
 * a blast in an even field has the distance it reaches go as the cube root of its energy over
 * the field's strength squared, so the shrink is the cube root of that limit: at the coils when
 * the limit is 1, where the app already calls the field broken. The nozzle's field is not even,
 * so this is a proposal and not a measurement.
 */

/** The least the wall is ever shrunk to, so a very strong field cannot put it inside the pellet. Chosen in the design, before anything was measured. */
export const WALL_SHRINK_MIN = 0.25;

/** A column's open rows where there is no wall at all: more rows than any grid has. */
export const NO_WALL = 1e6;

/** The wall's size as a share of the nozzle's, from the structural limit. */
export function wallShrink(structural: number): number {
  if (!(structural > 0)) return WALL_SHRINK_MIN;
  return Math.min(1, Math.max(WALL_SHRINK_MIN, Math.cbrt(structural)));
}

/**
 * For each column of the grid, the rows from the centreline out that are open; every row from
 * there outward is wall. `line` is the nozzle's radius at each column's centre, nothing where
 * it has none; `focusX` is where the pellet goes off, measured as the columns' centres are,
 * (i + 0.5) cell - upstream. Forward of the wall's first column every row is wall: the bowl is
 * shut across the front, where the real field is strongest. Aft of its last there is none.
 */
export function wallRows(line: Float32Array, cell: number, upstream: number, focusX: number, shrink: number): Float32Array {
  const nx = line.length;
  const rows = new Float32Array(nx).fill(NO_WALL);
  let first = -1, last = -1;
  for (let i = 0; i < nx; i++) if (line[i] > 0) { if (first < 0) first = i; last = i; }
  if (first < 0) return rows;
  const xOf = (i: number) => (i + 0.5) * cell - upstream;
  let begun = false;
  for (let i = nx - 1; i >= 0; i--) {
    // The point of the nozzle's line that is brought in to this column.
    const from = (focusX + (xOf(i) - focusX) / shrink + upstream) / cell - 0.5;
    if (from > last + 1e-6) continue;
    if (from < first - 1e-6) { rows[i] = begun ? 0 : NO_WALL; continue; }
    const lo = Math.min(last, Math.max(first, Math.floor(from)));
    const hi = Math.min(last, lo + 1);
    const along = Math.min(1, Math.max(0, from - lo));
    const radius = shrink * (line[lo] + along * (line[hi] - line[lo]));
    rows[i] = Math.floor(radius / cell + 0.5 + 1e-6);
    begun = true;
  }
  return rows;
}

/**
 * The push on the wall along the axis, forward counted positive, from each cell's running total
 * of pressure over time (`total`, row by row from the centreline). Every face of the wall that
 * stands across the axis is a ring; gas with wall forward of it pushes the wall forward, gas
 * with wall aft of it pushes it aft. Faces along the axis take no push along it.
 * The wall's own end, the rim round the bowl's mouth, is a face like any other: the solver's
 * gas does press on it, so it is counted, though a field has no such rim.
 */
export function wallPush(total: Float32Array, rows: Float32Array, nx: number, ny: number, cell: number): number {
  let push = 0;
  for (let i = 0; i < nx; i++) {
    const open = Math.min(ny, rows[i]);
    for (let j = 0; j < open; j++) {
      const ring = Math.PI * (2 * j + 1) * cell * cell;
      if (i > 0 && j >= rows[i - 1]) push += total[j * nx + i] * ring;
      if (i < nx - 1 && j >= rows[i + 1]) push -= total[j * nx + i] * ring;
    }
  }
  return push;
}
