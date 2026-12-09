// One pulse of a magnetic pulse engine, set up for the blast solver with the field stood in for
// by a wall (fieldWall.ts; docs/superpowers/specs/2026-12-09-magpulse-wall-design.md). The pellet's
// start is the plasma solver's own (plasmaInputs.ts), with its field left out; the wall is the
// nozzle's line through the hoops, shrunk by the structural limit. The app's picture and the
// measuring tools (src/dev/accuracy.ts) both start from here, so what is shown is what was measured.
import { plasmaStart, type PlasmaStart, type PulseLayout } from '../physics/pulsePlasma';
import type { EngineConfig, SimResult } from '../physics/types';
import { WHITE_AT_K } from './blast.frag';
import type { BlastCells } from './blastInputs';
import type { BlastSetup } from './blastSim';
import { nozzleLine } from './fieldPush';
import { wallPush, wallRows, wallShrink } from './fieldWall';
import { SIM_NX, SIM_NY } from './fluidSim';
import { plasmaCells, plasmaGrid, plasmaUnits, type PlasmaGrid, type PlasmaUnits } from './plasmaInputs';

/** How far the grid reaches aft of the ship's end and out from the centreline, nozzle radii: as measured at gate 1, and the same at every zoom. */
export const WALL_VIEW = { across: 3, up: 1.5 };
/** How long one pulse is run for, in the solver's unit of time (the nozzle's radius over the speed all the pellet's energy would give its mass): as measured at gate 1. */
export const WALL_RUN_TIME = 5;

export interface WallPulse {
  start: PlasmaStart;
  units: PlasmaUnits;
  grid: PlasmaGrid;
  cells: BlastCells;
  setup: BlastSetup;
  /** Each column's open rows (wallRows) */
  rows: Float32Array;
  structural: number;
  shrink: number;
}

/**
 * The pulse for these settings, or null where there is none to run: not a magnetic pulse engine,
 * no jet, or a field the simulator calls broken (structural limit 1 or more), which has no wall.
 */
export function wallPulse(cfg: EngineConfig, result: SimResult, layout: PulseLayout | null | undefined): WallPulse | null {
  const start = plasmaStart(cfg, result, layout);
  const structural = result.limits?.structural;
  if (!start || !(start.energyJ > 0) || !(start.massKg > 0) || !(structural < 1)) return null;
  const units = plasmaUnits(start);
  const grid = plasmaGrid(WALL_VIEW.across, WALL_VIEW.up, start);
  const plasma = plasmaCells(start, units, grid);
  const shrink = wallShrink(structural);
  const focusX = (grid.focusCol + 0.5) * grid.cell - grid.upstream;
  const rows = wallRows(nozzleLine(plasma.hold, grid.cell, grid.upstream), grid.cell, grid.upstream, focusX, shrink);
  // The blast solver keeps one number of the pellet's material a cell; the plasma's start has a spare beside it.
  const scalar = new Float32Array(SIM_NX * SIM_NY);
  for (let n = 0; n < scalar.length; n++) scalar[n] = plasma.scalar[2 * n];
  const cells: BlastCells = { state: plasma.state, scalar, ambient: plasma.ambient, maxSpeed: plasma.maxFast };
  const setup: BlastSetup = { gamma: start.gamma, span: grid.span, upstream: grid.upstream, plateThickness: 0, plateCells: 0, maxSpeed: cells.maxSpeed, wall: rows };
  return { start, units, grid, cells, setup, rows, structural, shrink };
}

/**
 * The wall's inner line for the picture, as points in nozzle radii: `x` aft of the ship's end, `r`
 * out from the centreline. It starts on the centreline at the shut front and steps along each
 * column's open rows. Columns where the wall lies beyond the grid's top are left out.
 */
export function wallOutline(rows: Float32Array, ny: number, cell: number, upstream: number): { x: number; r: number }[] {
  const points: { x: number; r: number }[] = [];
  const add = (x: number, r: number) => {
    const last = points[points.length - 1];
    if (!last || Math.abs(last.x - x) > 1e-12 || Math.abs(last.r - r) > 1e-12) points.push({ x: +x.toFixed(9), r: +r.toFixed(9) });
  };
  for (let i = 0; i < rows.length; i++) {
    const open = rows[i];
    if (!(open > 0) || open >= ny) continue;
    const left = i * cell - upstream;
    if (i > 0 && rows[i - 1] === 0) add(left, 0);
    add(left, open * cell);
    add(left + cell, open * cell);
  }
  return points;
}

/**
 * The push on the wall, solver units, from a reading of the whole grid's second texture as it
 * comes back: four numbers a cell, the running total of pressure the second. Not a number when
 * any cell carries the mark of having been put back (blastSim.ts): such a pulse gives no figures.
 */
export function wallReadingPush(raw: Float32Array, rows: Float32Array, nx: number, ny: number, cell: number): number {
  const total = new Float32Array(nx * ny);
  for (let n = 0; n < total.length; n++) {
    const t = raw[4 * n + 1];
    if (!(t >= 0) || !Number.isFinite(t)) return NaN;
    total[n] = t;
  }
  return wallPush(total, rows, nx, ny, cell);
}

/**
 * What the picture's shader multiplies the gas's pressure over density by to get the "kelvin" it
 * colours by. In real kelvin a fusion pellet's plasma is white hot for good, and the picture
 * would be one white shape. So the heat is shown as a share of the pellet's own at the start:
 * the ball it starts as is white hot, the gas dims as it spreads, and brightens again where the
 * wall turns it back. A choice for the picture; the solver's numbers are not touched by it.
 */
export function wallGlowScale(gamma: number): number {
  return WHITE_AT_K / ((gamma - 1) / 2);
}

/**
 * The density at which the pulse's gas is drawn two thirds opaque, in units of the pellet's mass
 * over a cube one nozzle radius on a side. The Orion blast's figure (0.02) would draw this gas
 * solid from start to finish, since a wall keeps it far denser than debris in the open. At this
 * figure the pellet's mass spread evenly through the bowl is about two thirds opaque, so where
 * the wall piles the gas up shows brighter and where it thins shows through. A choice for the picture.
 */
export const WALL_OPAQUE_DENSITY = 0.25;
/**
 * How far in from the grid's far end and outer edge the gas fades out, as shares of the grid's
 * length and height. The grid stops three nozzle radii aft whatever the zoom, so the fade is
 * long: the gas thins away and does not end in a straight line.
 */
export const WALL_EDGE: [number, number] = [0.3, 0.3];
