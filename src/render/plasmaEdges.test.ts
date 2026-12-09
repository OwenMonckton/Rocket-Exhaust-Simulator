import { describe, expect, it } from 'vitest';
import { MU0, loopFlux } from '../physics/loopField';
import { SIM_NX, SIM_NY } from './fluidSim';
import { EDGE_BLOCK, blockCurrents, edgeModel, edgeShift } from './plasmaEdges';

// One hoop on the grid a pulse uses, its field the loop formula's, in the solver's units
// (the magnetic constant 1): a current of 1 gives loopFlux(...)/MU0.
const cell = 4 / SIM_NX;
const upstream = 0.25;
const hoop = { x: 1.2, r: 0.8 };
const wire = 0.04;
const flux = (x: number, r: number, from = hoop) => loopFlux({ x: from.x, r: from.r, currentA: 1 }, x, r) / MU0;
const xOf = (i: number) => (i + 0.5) * cell - upstream;
const rOf = (j: number) => (j + 0.5) * cell;

function grid(current: number): { psi: Float32Array; hold: Uint8Array } {
  const psi = new Float32Array(SIM_NX * SIM_NY);
  const hold = new Uint8Array(SIM_NX * SIM_NY);
  const held = current * flux(hoop.x, hoop.r - wire);
  for (let j = 0; j < SIM_NY; j++) {
    for (let i = 0; i < SIM_NX; i++) {
      const k = j * SIM_NX + i;
      psi[k] = current * flux(xOf(i), rOf(j));
      if (Math.hypot(xOf(i) - hoop.x, rOf(j) - hoop.r) <= wire) {
        hold[k] = 1;
        psi[k] = held;
      }
    }
  }
  return { psi, hold };
}

describe('open edges for the field: what the currents on the grid put at its edges', () => {
  const one = grid(1);
  const model = edgeModel(cell, upstream, one.hold);
  const none = new Float32Array(4 * model.nBlocks);

  it('lists the left and right columns and the top row', () => {
    expect(model.count).toBe(2 * SIM_NY + SIM_NX);
    expect([model.at[0], model.at[1]]).toEqual([0, 0]);
    expect([model.at[2 * SIM_NY], model.at[2 * SIM_NY + 1]]).toEqual([SIM_NX - 1, 0]);
    expect([model.at[4 * SIM_NY], model.at[4 * SIM_NY + 1]]).toEqual([0, SIM_NY - 1]);
    expect(model.blocksX).toBe(Math.ceil(SIM_NX / EDGE_BLOCK));
    expect(model.blocksY).toBe(Math.ceil(SIM_NY / EDGE_BLOCK));
  });

  it('finds the hoop from the cells that hold its flux', () => {
    expect(model.hoops.length).toBe(1);
    expect(Math.abs(model.hoops[0].x - hoop.x)).toBeLessThan(cell);
    expect(Math.abs(model.hoops[0].r - hoop.r)).toBeLessThan(cell);
  });

  // A hoop's current, as the solver reads it once the field has settled: on the hoop's own cells.
  const hoopCurrent = (amps: number) => {
    const out = new Float32Array(4 * model.nBlocks);
    const b = Math.floor(Math.floor(hoop.r / cell) / EDGE_BLOCK) * model.blocksX + Math.floor(Math.floor((hoop.x + upstream) / cell) / EDGE_BLOCK);
    out[4 * b + 1] = amps;
    return out;
  };

  it('puts at the edges the loop formula’s flux for the hoop’s current', () => {
    const shift = edgeShift(model, hoopCurrent(2.5), none, new Float32Array(model.count));
    let worst = 0;
    let largest = 0;
    for (let e = 0; e < model.count; e++) {
      const exact = 2.5 * flux(xOf(model.at[2 * e]), rOf(model.at[2 * e + 1]));
      largest = Math.max(largest, exact);
      worst = Math.max(worst, Math.abs(shift[e] - exact));
    }
    // The hoop is placed at the middle of its cells, within a cell of where it is.
    expect(worst / largest).toBeLessThan(0.02);
  });

  it('reads the whole of a hoop’s current off the grid', () => {
    // The currents are read off psi by the current-free rule. With the loop formula's own field
    // the hoop's current shows mostly in the cells just outside the wire, where that field
    // meets the flat value the wire's cells hold; the two together are the whole current.
    const currents = blockCurrents(one.psi, one.hold, cell);
    let whole = 0;
    for (let b = 0; b < model.nBlocks; b++) whole += currents[4 * b] + currents[4 * b + 1];
    expect(whole).toBeGreaterThan(0.99);
    expect(whole).toBeLessThan(1.01);
  });

  it('moves no edge while the hoop’s current holds, and moves them in step with it', () => {
    const start = hoopCurrent(1);
    const same = edgeShift(model, start, start, new Float32Array(model.count));
    expect(same.every((v) => v === 0)).toBe(true);
    const shift = edgeShift(model, hoopCurrent(2), start, new Float32Array(model.count));
    // Twice the current: the edges rise by about what they already held.
    for (const e of [40, SIM_NY + 60, 2 * SIM_NY + 150]) {
      const exact = flux(xOf(model.at[2 * e]), rOf(model.at[2 * e + 1]));
      expect(shift[e] / exact).toBeGreaterThan(0.97);
      expect(shift[e] / exact).toBeLessThan(1.03);
    }
  });

  it('takes no notice of the plasma’s currents, wherever they are', () => {
    const now = new Float32Array(4 * model.nBlocks);
    for (let b = 0; b < model.nBlocks; b++) now[4 * b] = 3;
    expect(edgeShift(model, now, none, new Float32Array(model.count)).every((v) => v === 0)).toBe(true);
  });

  it('has no hoops where nothing holds flux', () => {
    expect(edgeModel(cell, upstream, new Uint8Array(SIM_NX * SIM_NY)).hoops.length).toBe(0);
  });
});

describe('reading the currents off the grid', () => {
  const one = grid(1);
  const model = edgeModel(cell, upstream, one.hold);

  it('counts a cell’s current only as far as the cell is plasma, when told how far', () => {
    const all = blockCurrents(one.psi, one.hold, cell);
    const share = new Float32Array(SIM_NX * SIM_NY);
    const empty = blockCurrents(one.psi, one.hold, cell, share);
    let free = 0;
    let hoopAll = 0;
    let hoopEmpty = 0;
    for (let b = 0; b < model.nBlocks; b++) {
      free += Math.abs(empty[4 * b]);
      hoopAll += all[4 * b + 1];
      hoopEmpty += empty[4 * b + 1];
    }
    // Empty space carries none, however far its field is from settled; a hoop's is its own.
    expect(free).toBe(0);
    expect(hoopEmpty).toBe(hoopAll);
    share.fill(0.5);
    const half = blockCurrents(one.psi, one.hold, cell, share);
    for (const b of [100, 500, 900]) expect(half[4 * b]).toBeCloseTo(0.5 * all[4 * b], 9);
  });
});
