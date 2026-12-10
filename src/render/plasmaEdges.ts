// Open edges for the plasma solver's field. Plain arithmetic, no GPU.
//
// The grid has to stop somewhere, and the field does not. Holding psi at the grid's edges to
// what the hoops' starting currents put there makes the edges behave as walls no flux can
// cross: when the plasma squeezes the field and the hoops' currents rise, the extra field is
// squeezed against the edges and pushes back on the hoops. Measured on the stock Mini-Mag Orion
// with the edges half a nozzle radius from the hoops, that turned the push on the hoops
// backwards.
//
// So the edges follow the hoops' currents instead. Each hoop puts at each edge cell the flux the
// loop formula gives for a ring of its current, placed at the middle of the cells that hold its
// flux; as the hoops' currents change, the edges are moved by the change.
//
// The plasma's own currents do not move the edges. Counting them was tried, added up over
// blocks of cells: plasma near an edge moved that edge, which changed the current read there,
// and the loop ran away late in the pulse however far in from the edges the counting stopped.
// So the plasma's part of the far field is left out, which is a known limit: the edges are
// right for the hoops and a little wrong for the plasma.
//
// In the solver's units the magnetic constant is 1, so a current of 1 gives loopFlux(...)/MU0.
import { MU0, loopFlux } from '../physics/loopField';
import { PLASMA_NX, PLASMA_NY } from './plasmaSize';
import { currentAt } from './plasmaInputs';

/** The side of the blocks the grid's currents are added up over, cells. */
export const EDGE_BLOCK = 8;
/**
 * How far the edges are moved toward what the latest currents give, each time those are read.
 * Less than the whole way, so that the edges and the currents they answer to settle together
 * and do not swing past each other.
 */
export const EDGE_EASE = 0.5;

export interface EdgeModel {
  /** Edge cells: the left column, the right column, then the top row */
  count: number;
  /** Column and row of each edge cell, two numbers a cell */
  at: Int32Array;
  blocksX: number;
  blocksY: number;
  nBlocks: number;
  /** The middle of each hoop, nozzle radii, x from the end of the ship */
  hoops: { x: number; r: number }[];
  /** For each block, the hoop whose cells it holds, or -1 */
  hoopOf: Int16Array;
  /** psi at each edge cell for a current of 1 in each hoop: `count` x `hoops.length` */
  hoopTable: Float32Array;
}

function ringFlux(x: number, r: number, atX: number, atR: number): number {
  return loopFlux({ x, r, currentA: 1 }, atX, atR) / MU0;
}

/** The tables for a grid of this cell size and reach forward of the ship's end, with these cells holding the hoops' flux. */
export function edgeModel(cell: number, upstream: number, hold: Uint8Array): EdgeModel {
  const blocksX = Math.ceil(PLASMA_NX / EDGE_BLOCK);
  const blocksY = Math.ceil(PLASMA_NY / EDGE_BLOCK);
  const nBlocks = blocksX * blocksY;
  const count = 2 * PLASMA_NY + PLASMA_NX;
  const xOf = (i: number) => (i + 0.5) * cell - upstream;
  const rOf = (j: number) => (j + 0.5) * cell;

  const at = new Int32Array(2 * count);
  for (let j = 0; j < PLASMA_NY; j++) {
    at[2 * j + 1] = j;
    at[2 * (PLASMA_NY + j)] = PLASMA_NX - 1;
    at[2 * (PLASMA_NY + j) + 1] = j;
  }
  for (let i = 0; i < PLASMA_NX; i++) {
    at[2 * (2 * PLASMA_NY + i)] = i;
    at[2 * (2 * PLASMA_NY + i) + 1] = PLASMA_NY - 1;
  }

  // The hoops: each run of touching cells that hold flux, placed at the middle of its cells.
  const hoops: { x: number; r: number }[] = [];
  const hoopOf = new Int16Array(nBlocks).fill(-1);
  const seen = new Uint8Array(hold.length);
  for (let k0 = 0; k0 < hold.length; k0++) {
    if (!hold[k0] || seen[k0]) continue;
    const stack = [k0];
    seen[k0] = 1;
    let sumX = 0, sumR = 0, cells = 0;
    while (stack.length) {
      const k = stack.pop()!;
      const i = k % PLASMA_NX;
      const j = (k - i) / PLASMA_NX;
      sumX += xOf(i);
      sumR += rOf(j);
      cells++;
      hoopOf[Math.floor(j / EDGE_BLOCK) * blocksX + Math.floor(i / EDGE_BLOCK)] = hoops.length;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || ni >= PLASMA_NX || nj < 0 || nj >= PLASMA_NY) continue;
        const n = nj * PLASMA_NX + ni;
        if (hold[n] && !seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    hoops.push({ x: sumX / cells, r: sumR / cells });
  }
  const hoopTable = new Float32Array(count * hoops.length);
  hoops.forEach((h, n) => {
    for (let e = 0; e < count; e++) hoopTable[e * hoops.length + n] = ringFlux(h.x, h.r, xOf(at[2 * e]), rOf(at[2 * e + 1]));
  });
  return { count, at, blocksX, blocksY, nBlocks, hoops, hoopOf, hoopTable };
}

/**
 * The current round the axis in each block of cells, four numbers a block: the current in cells
 * that hold no flux, then the current in cells that do (a hoop's); two spare. The grid's edge
 * cells are left out. With `share` (how far each cell is plasma, 0 to 1) a cell that holds no
 * flux counts only that far: empty space whose field has not yet settled shows a current that
 * is not there. Without `share`
 * every cell counts in full. A twin of the solver's own reading, taken on the GPU with `share`.
 */
export function blockCurrents(psi: Float32Array, hold: Uint8Array, cell: number, share?: Float32Array): Float32Array {
  const blocksX = Math.ceil(PLASMA_NX / EDGE_BLOCK);
  const out = new Float32Array(4 * blocksX * Math.ceil(PLASMA_NY / EDGE_BLOCK));
  for (let j = 0; j < PLASMA_NY - 1; j++) {
    for (let i = 1; i < PLASMA_NX - 1; i++) {
      const b = Math.floor(j / EDGE_BLOCK) * blocksX + Math.floor(i / EDGE_BLOCK);
      const k = j * PLASMA_NX + i;
      const counted = hold[k] || !share ? 1 : share[k];
      if (counted !== 0) out[4 * b + (hold[k] ? 1 : 0)] += counted * currentAt(psi, PLASMA_NX, PLASMA_NY, i, j, cell) * cell * cell;
    }
  }
  return out;
}

/**
 * How far psi at each edge cell has moved, for the currents `now` against those at the `start`
 * (each as `blockCurrents` gives them). Written into `out`, which is returned. Only the hoops'
 * currents count; see the top of this file.
 */
export function edgeShift(model: EdgeModel, now: Float32Array, start: Float32Array, out: Float32Array): Float32Array {
  const { count, nBlocks, hoops, hoopOf, hoopTable } = model;
  out.fill(0);
  const hoopChange = new Float64Array(hoops.length);
  for (let b = 0; b < nBlocks; b++) {
    const hoop = now[4 * b + 1] - start[4 * b + 1];
    if (hoop !== 0 && hoopOf[b] >= 0) hoopChange[hoopOf[b]] += hoop;
  }
  for (let n = 0; n < hoops.length; n++) {
    const change = hoopChange[n];
    if (change === 0 || !Number.isFinite(change)) continue;
    for (let e = 0; e < count; e++) out[e] += change * hoopTable[e * hoops.length + n];
  }
  return out;
}
