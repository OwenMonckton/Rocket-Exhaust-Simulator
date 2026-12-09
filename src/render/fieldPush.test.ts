import { describe, expect, it } from 'vitest';
import { SIM_NX, SIM_NY } from './fluidSim';
import { ALFVEN_CAP } from './plasmaInputs';
import { HEAVY_FROM, HEAVY_FULL, SQUEEZE_FILL_MAX, fieldPressure, fieldPushOf, heavyShare, heldPushOf, limitedHandBack, filledShare, nozzleLine, squeezeOf } from './fieldPush';

describe('the squeeze rule: the field crowded into what the plasma leaves', () => {
  it('leaves the field alone with no plasma and doubles it with half the circle filled', () => {
    expect(squeezeOf(0)).toBe(1);
    expect(squeezeOf(0.5)).toBeCloseTo(2, 12);
  });

  it('stops where the plasma would reach the hoop’s conductor', () => {
    expect(SQUEEZE_FILL_MAX).toBeCloseTo(0.96 * 0.96, 12);
    expect(squeezeOf(SQUEEZE_FILL_MAX)).toBeCloseTo(1 / (1 - 0.9216), 9);
    expect(squeezeOf(1)).toBe(squeezeOf(SQUEEZE_FILL_MAX));
    expect(squeezeOf(-0.2)).toBe(1);
    expect(squeezeOf(NaN)).toBe(1);
  });
});

describe('how much of the circle inside the nozzle’s line the plasma fills', () => {
  const cell = 0.01;
  it('is the whole of it when every cell inside is plasma, and a quarter with the inner half', () => {
    expect(filledShare(() => 1, 40 * cell, cell, SIM_NY)).toBeCloseTo(1, 12);
    expect(filledShare((j) => (j < 20 ? 1 : 0), 40 * cell, cell, SIM_NY)).toBeCloseTo(0.25, 12);
  });

  it('counts the cell the line cuts through by the part inside', () => {
    // The line half way up cell 10: ten whole cells and half of the eleventh.
    const line = 10.5 * cell;
    const want = (2 * (50 + 10.5 * 0.5) * cell * cell) / (line * line);
    expect(filledShare(() => 1, line, cell, SIM_NY)).toBeCloseTo(want, 12);
  });

  it('is nothing where there is no nozzle, and never reads past the top of the grid', () => {
    expect(filledShare(() => 1, 0, cell, SIM_NY)).toBe(0);
    expect(filledShare(() => 1, 1000, cell, 8)).toBeLessThan(1);
  });
});

describe('the nozzle’s line: the hoops’ radii joined by straight lines', () => {
  const cell = 4 / SIM_NX;
  const upstream = 0.25;
  const hold = new Uint8Array(SIM_NX * SIM_NY);
  const put = (i: number, j: number) => { hold[j * SIM_NX + i] = 1; };
  put(100, 40);
  put(200, 80);
  const line = nozzleLine(hold, cell, upstream);

  it('has the hoops’ radii at the hoops and the mean half way between', () => {
    expect(line.length).toBe(SIM_NX);
    expect(line[100]).toBeCloseTo(40.5 * cell, 6);
    expect(line[200]).toBeCloseTo(80.5 * cell, 6);
    expect(line[150]).toBeCloseTo(60.5 * cell, 6);
  });

  it('is nothing forward of the first hoop and aft of the last', () => {
    expect(line[99]).toBe(0);
    expect(line[201]).toBe(0);
    expect(nozzleLine(new Uint8Array(SIM_NX * SIM_NY), cell, upstream).every((v) => v === 0)).toBe(true);
  });
});

describe('the field’s push on a cell', () => {
  it('is the hoops’ field squared over two, times the squeeze squared, as a pressure', () => {
    expect(fieldPressure(8, 1)).toBe(4);
    expect(fieldPressure(8, 3)).toBe(36);
  });

  it('presses on the plasma where it ends: the pressure times the slope of how far cells are plasma', () => {
    // Dense plasma: the cap makes no odds. Plasma thickening toward +x is pushed toward +x,
    // which is into itself.
    const push = fieldPushOf(3, -2, 1e9, 5);
    expect(push.x).toBeCloseTo(15, 5);
    expect(push.r).toBeCloseTo(-10, 5);
  });

  it('is nothing inside the plasma, in empty space, and with no field', () => {
    expect(fieldPushOf(0, 0, 1, 5)).toEqual({ x: 0, r: 0 });
    expect(fieldPushOf(3, -2, 1, 0)).toEqual({ x: 0, r: -0 });
  });

  it('moves thin plasma as if it were heavier by twice the pressure over the cap squared', () => {
    const density = 0.001;
    const pressure = fieldPressure(2, 3);
    const heavier = density + (2 * pressure) / (ALFVEN_CAP * ALFVEN_CAP);
    expect(fieldPushOf(1, 0, density, pressure).x).toBeCloseTo((pressure * density) / heavier, 12);
  });
});

describe('which plasma the field’s pressure bears on: plasma heavy enough to be moved under the speed cap', () => {
  const pressure = 0.8;
  const capMass = (2 * pressure) / (ALFVEN_CAP * ALFVEN_CAP);

  it('is none of a cell with less pellet than the cap adds, and all of one with four times that', () => {
    expect(HEAVY_FROM).toBe(1);
    expect(HEAVY_FULL).toBe(4);
    expect(heavyShare(0.99 * capMass, pressure)).toBe(0);
    expect(heavyShare(4 * capMass, pressure)).toBe(1);
    const half = heavyShare(2.5 * capMass, pressure);
    expect(half).toBeCloseTo(0.5, 12);
  });

  it('is all of any cell holding pellet where there is no field, and none of one holding no pellet', () => {
    expect(heavyShare(1e-9, 0)).toBe(1);
    expect(heavyShare(0, 0)).toBe(0);
    expect(heavyShare(0, pressure)).toBe(0);
  });
});

describe('the push with the cap’s weight on every force, not the field’s alone', () => {
  it('is the field’s push and nothing else on dense plasma', () => {
    const push = heldPushOf(3, -2, 7, -5, 1e9, 5, 1);
    expect(push.x).toBeCloseTo(15, 4);
    expect(push.r).toBeCloseTo(-10, 4);
  });

  it('takes the same share off the gas’s own pressure push as off the field’s on thin plasma', () => {
    const density = 0.001;
    const pressure = 0.8;
    const w = density / (density + (2 * pressure) / (ALFVEN_CAP * ALFVEN_CAP));
    // The gas's pressure rising toward +x at 7 pushes the gas toward -x by 7; the solver's
    // fluxes apply that in full, so this push hands back all but the share w of it.
    const push = heldPushOf(3, 0, 7, 0, density, pressure, 1);
    expect(push.x).toBeCloseTo(w * pressure * 3 + (1 - w) * 7, 12);
  });

  it('leaves thin plasma still where the field’s push and the gas’s pressure balance', () => {
    // Field pushing +x with 4; the gas's pressure pushing -x with 4 (its slope +4).
    const density = 0.001;
    const pressure = 2;
    const push = heldPushOf(2, 0, 4, 0, density, pressure, 1);
    // Net of everything on the gas: the fluxes' -4 and this push.
    expect(push.x - 4).toBeCloseTo(0, 12);
  });

  it('adds no weight inside the plasma, where the field is shut out', () => {
    // No field in the cell: the gas's own pressure moves it in full, nothing handed back.
    const push = heldPushOf(3, 0, 7, 0, 0.001, 2, 0);
    expect(push.x).toBeCloseTo(6, 12);
  });
});

describe('the hand-back of the gas’s pressure push, kept within what the solver itself did', () => {
  it('is left alone where it undoes no more than its share of the solver’s change', () => {
    expect(limitedHandBack(3, -10, 0.5)).toBe(3);
    expect(limitedHandBack(-3, 10, 0.5)).toBe(-3);
  });

  it('is cut to its share of the solver’s change where the plain slope overshoots, as at a shock', () => {
    expect(limitedHandBack(30, -10, 0.5)).toBe(5);
    expect(limitedHandBack(-30, 10, 0.5)).toBe(-5);
  });

  it('is nothing where it would add to the solver’s change', () => {
    expect(limitedHandBack(3, 10, 0.5)).toBe(0);
    expect(limitedHandBack(-3, -10, 0.5)).toBe(0);
    expect(limitedHandBack(3, 0, 0.5)).toBe(0);
  });
});
