// What the plasma-and-field solver is started with for one pulse of a magnetic pulse engine: its
// units, the grid, the starting cells, and the rule for the field in empty space with a twin of
// it that runs on the processor so it can be tested. Plain arithmetic, no GPU.
//
// The grid is the blast's unless a measuring tool widens it (plasmaSize.ts): PLASMA_NX columns along the axis, PLASMA_NY rows out from it, row 0 on the
// centreline. Lengths are in nozzle radii, x measured aft from the end of the ship. In the
// solver's units the magnetic constant is 1.
import { MU0, fluxAtWire, loopsFlux } from '../physics/loopField';
import type { PlasmaStart } from '../physics/pulsePlasma';
import { FORWARD_SHARE, PLASMA_FORWARD, PLASMA_NX, PLASMA_NY, PLASMA_REACH } from './plasmaSize';

export interface PlasmaUnits {
  lengthM: number; speed: number; massKg: number; density: number; pressure: number; timeS: number; impulseNs: number;
  /** One solver unit of field, flux function and current: T, T m², A */
  fieldT: number; fluxWb: number; currentA: number;
}

/** Length: the nozzle's radius. Mass: the pulse's. Speed: what all the starting energy would give that mass. */
export function plasmaUnits(start: PlasmaStart): PlasmaUnits {
  const lengthM = start.nozzleRadiusM;
  const massKg = start.massKg;
  const speed = Math.sqrt((2 * start.energyJ) / massKg);
  const density = massKg / lengthM ** 3;
  const fieldT = Math.sqrt(MU0 * density) * speed;
  return {
    lengthM, speed, massKg, density,
    pressure: density * speed * speed,
    timeS: lengthM / speed,
    impulseNs: massKg * speed,
    fieldT,
    fluxWb: fieldT * lengthM * lengthM,
    currentA: (fieldT * lengthM) / MU0,
  };
}

export interface PlasmaGrid {
  /** The grid's length, how much of it lies forward of the ship's end, and a cell's side: nozzle radii */
  span: number; upstream: number; cell: number;
  /** The end of the ship: the columns forward of its end, and the rows inside its radius */
  shipCols: number; shipRows: number;
  /** The column the pellet goes off in, on row 0 */
  focusCol: number;
}

/** The share of the grid's length forward of the ship's end: tied to the span, so the cells only move when the span steps. */
const UPSTREAM_SHARE = FORWARD_SHARE;
/** Open grid kept beyond every hoop, nozzle radii. */
const HOOP_MARGIN = 0.5;

/** As the blast's: the smallest length of 4 x 2^(n/8) that is at least `needed`, steps about 9% apart. */
function stepped(needed: number): number {
  return 4 * 2 ** (Math.ceil(8 * Math.log2(needed / 4) - 1e-9) / 8);
}

/**
 * `across` and `up`: how far the view reaches aft of the ship's end and out from the centreline,
 * in nozzle radii. The grid always holds the last fifth of a radius of the ship and every hoop
 * with half a radius beyond it.
 */
export function plasmaGrid(across: number, up: number, start: PlasmaStart): PlasmaGrid {
  const L = start.nozzleRadiusM;
  let aft = 0;
  let out = 0;
  for (const loop of start.loops) {
    aft = Math.max(aft, (loop.x - start.shipLenM) / L);
    out = Math.max(out, loop.r / L);
  }
  const needed = Math.max(
    Math.max(across, aft + HOOP_MARGIN) / (1 - UPSTREAM_SHARE),
    0.2 / UPSTREAM_SHARE,
    (Math.max(up, out + HOOP_MARGIN) * PLASMA_NX) / PLASMA_NY,
  );
  // A wider reach (plasmaSize.ts) keeps the cell and stretches the grid round it.
  const span = stepped(needed) * PLASMA_REACH;
  const cell = span / PLASMA_NX;
  // The cell is sized with the usual share forward; a tool may then give the front more of the grid.
  const upstream = PLASMA_FORWARD * span;
  return {
    span, upstream, cell,
    shipCols: Math.round(upstream / cell),
    shipRows: Math.floor(start.shipRadiusM / L / cell + 1e-9),
    focusCol: Math.min(PLASMA_NX - 1, Math.max(0, Math.floor(((start.focusXM - start.shipLenM) / L + upstream) / cell))),
  };
}

/** The starting ball's radius: the larger of this many cells and this share of the nozzle's radius. */
export const BALL_MIN_CELLS = 4;
export const BALL_NOZZLE_SHARE = 0.05;
/**
 * The solver cannot hold an empty cell, so a vacuum is a still, cold, very thin gas, as the
 * blast's: this share of the pulse's mass in a ball of the nozzle's radius, with this sound speed.
 * It is never drawn, and the field never pushes it.
 */
export const VACUUM_SHARE = 0.01;
export const VACUUM_SOUND = 0.03;
const VACUUM_FLOOR = 1e-5;

/**
 * The fastest the field's own waves are let run, in the solver's unit of speed (what all the
 * starting energy would give the pulse's mass). Numerical, not physical. In the thin edge of the
 * plasma, where the field is strong and the gas nearly gone, those waves really do run tens of
 * times faster than the plasma moves, and following them would take tens of times the steps.
 * So the field is made to move a cell's gas as if the gas were heavier by B²/cap² (the density
 * used is floored by the field itself), in the time step and in the push alike, so the two
 * agree. Plasma dense enough to matter, which the field stops where density x speed² is about
 * B², is made heavier by about one part in cap², 6% here.
 */
export const ALFVEN_CAP = 4;

/** The speed of the fastest signal in a cell: sound and field together. `b2` is the field squared, solver units. */
export function fastSpeed(density: number, pressure: number, b2: number, gamma: number): number {
  const rho = Math.max(density, 1e-12);
  const field = Math.max(b2, 0);
  return Math.sqrt((gamma * Math.max(pressure, 0)) / rho + field / (rho + field / (ALFVEN_CAP * ALFVEN_CAP)));
}

export interface PlasmaCells {
  /** Density, momentum along and out, energy: four floats a cell */
  state: Float32Array;
  /** The pellet's own partial density, and a spare: two floats a cell */
  scalar: Float32Array;
  /** The flux function, solver units: one float a cell */
  psi: Float32Array;
  /** 1 where a hoop holds its flux */
  hold: Uint8Array;
  ambient: { density: number; pressure: number };
  /** The fastest signal at the start, for the first time step */
  maxFast: number;
}

/**
 * The cells one pulse starts from: a still ball of hot plasma where the pellet goes off, holding
 * exactly the pulse's mass and energy; the loops' own field everywhere; each hoop's cells marked
 * and set to the flux it holds; thin cold gas for the vacuum.
 */
export function plasmaCells(start: PlasmaStart, units: PlasmaUnits, grid: PlasmaGrid): PlasmaCells {
  const n = PLASMA_NX * PLASMA_NY;
  const state = new Float32Array(4 * n);
  const scalar = new Float32Array(2 * n);
  const psi = new Float32Array(n);
  const hold = new Uint8Array(n);
  const L = start.nozzleRadiusM;
  const gamma = start.gamma;
  const { cell, upstream } = grid;

  const ambientDensity = Math.max(VACUUM_FLOOR, VACUUM_SHARE / ((4 * Math.PI) / 3));
  const ambient = { density: ambientDensity, pressure: (ambientDensity * VACUUM_SOUND * VACUUM_SOUND) / gamma };
  const ambientEnergy = ambient.pressure / (gamma - 1);

  // The ball: every cell whose centre is within its radius of the pellet's cell on the centreline.
  const ballRadius = Math.max(BALL_MIN_CELLS * cell, BALL_NOZZLE_SHARE);
  const focusX = (grid.focusCol + 0.5) * cell - upstream;
  let ballVolume = 0;
  for (let j = 0; j < PLASMA_NY; j++) {
    const r = (j + 0.5) * cell;
    const volume = 2 * Math.PI * r * cell * cell;
    for (let i = 0; i < PLASMA_NX; i++) {
      const x = (i + 0.5) * cell - upstream;
      const k = j * PLASMA_NX + i;
      psi[k] = loopsFlux(start.loops, start.shipLenM + x * L, r * L) / units.fluxWb;
      state[4 * k] = ambient.density;
      state[4 * k + 3] = ambientEnergy;
      if (Math.hypot(x - focusX, r) <= ballRadius) {
        scalar[2 * k] = 1;
        ballVolume += volume;
      }
    }
  }
  // Mass 1 and energy 1/2 in these units, shared evenly over the ball's own cells, so the totals are exact.
  const ballDensity = 1 / ballVolume;
  const ballEnergy = 0.5 / ballVolume;
  for (let k = 0; k < n; k++) {
    if (!scalar[2 * k]) continue;
    scalar[2 * k] = ballDensity;
    state[4 * k] = ballDensity;
    state[4 * k + 3] = ballEnergy;
  }

  // The hoops: every cell whose centre is inside the wire, and always the cell the wire's centre is in.
  const wire = start.wireRadiusM / L;
  start.loops.forEach((loop, index) => {
    const hx = (loop.x - start.shipLenM) / L;
    const hr = loop.r / L;
    const held = fluxAtWire(start.loops, index, start.wireRadiusM) / units.fluxWb;
    const ci = Math.floor((hx + upstream) / cell);
    const cj = Math.floor(hr / cell);
    const reach = Math.ceil(wire / cell) + 1;
    for (let j = Math.max(0, cj - reach); j <= Math.min(PLASMA_NY - 1, cj + reach); j++) {
      for (let i = Math.max(0, ci - reach); i <= Math.min(PLASMA_NX - 1, ci + reach); i++) {
        const inside = Math.hypot((i + 0.5) * cell - upstream - hx, (j + 0.5) * cell - hr) <= wire;
        if (inside || (i === ci && j === cj)) {
          hold[j * PLASMA_NX + i] = 1;
          psi[j * PLASMA_NX + i] = held;
        }
      }
    }
  });

  // Fast enough for the first steps, before any reading of the grid has come back: a hot ball
  // let go into nothing spreads at up to 2/(gamma - 1) times its speed of sound, and the
  // field's waves in its thin edge run at up to the cap.
  const ballSound = Math.sqrt((gamma * (gamma - 1) * ballEnergy) / ballDensity);
  const maxFast = (2 / (gamma - 1)) * ballSound + Math.hypot(ballSound, ALFVEN_CAP);
  return { state, scalar, psi, hold, ambient, maxFast };
}

/**
 * The rule for the field where there is no current: r d/dr((1/r) dpsi/dr) + d²psi/dx² = 0, with
 * the radial part taken face by face, each face's slope over that face's radius. A cell's value
 * is then `side x (left + right) + up x above + down x below`. Off the centreline the weights
 * share out a whole. On it they do not: psi falls to nothing on the axis as r², so the face on
 * the axis carries the field there, 2 psi / r², and there is no cell below.
 */
export function relaxStencil(j: number): { up: number; down: number; side: number } {
  const up = (j + 0.5) / (j + 1);
  const down = j > 0 ? (j + 0.5) / j : 0;
  // On row 0 the axis face's term is 8 psi / (2 cell²) more on the cell itself: 4 in these weights.
  const self = 2 + up + (j > 0 ? down : 4);
  return { up: up / self, down: down / self, side: 1 / self };
}

/**
 * One sweep of that rule over a grid `nx` by `ny`, from `psi` into `out`. Cells marked in `fixed`
 * and the grid's left, right and top edges keep their values. Returns the largest change.
 */
export function relaxOnce(psi: Float32Array, fixed: Uint8Array, nx: number, ny: number, out: Float32Array): number {
  let worst = 0;
  for (let j = 0; j < ny; j++) {
    const w = relaxStencil(j);
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (fixed[k] || i === 0 || i === nx - 1 || j === ny - 1) {
        out[k] = psi[k];
        continue;
      }
      const below = j > 0 ? psi[k - nx] : 0;
      const next = w.side * (psi[k - 1] + psi[k + 1]) + w.up * psi[k + nx] + w.down * below;
      worst = Math.max(worst, Math.abs(next - psi[k]));
      out[k] = next;
    }
  }
  return worst;
}

/**
 * The current round the axis at cell (i, j), solver units: minus that rule's left side over r.
 * Nothing where the field is as empty space would have it. Not for the grid's edge cells.
 */
export function currentAt(psi: Float32Array, nx: number, ny: number, i: number, j: number, cell: number): number {
  const k = j * nx + i;
  const up = (j + 0.5) / (j + 1);
  const down = j > 0 ? (j + 0.5) / j : 0;
  const self = 2 + up + (j > 0 ? down : 4);
  const left = psi[k - 1] ?? psi[k];
  const right = psi[k + 1] ?? psi[k];
  const above = j < ny - 1 ? psi[k + nx] : psi[k];
  const below = j > 0 ? psi[k - nx] : 0;
  const lhs = (left + right + up * above + down * below - self * psi[k]) / (cell * cell);
  return -lhs / ((j + 0.5) * cell);
}
