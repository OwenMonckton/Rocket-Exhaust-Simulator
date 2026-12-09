import { describe, expect, it } from 'vitest';
import { pressureEquation, residualOf, sweep, sweepsToSettle, type PressureProblem } from './pressureSolve';

/** A grid of gas the same in every cell, to be changed by each test. */
function gas(nx: number, ny: number, density: number, pressure: number, dt: number): PressureProblem {
  const n = nx * ny;
  return {
    nx, ny, cell: 0.1, dt, gamma: 5 / 3,
    density: new Float64Array(n).fill(density), pressure: new Float64Array(n).fill(pressure),
    ux: new Float64Array(n), ur: new Float64Array(n), wall: new Uint8Array(n), kept: new Uint8Array(n),
  };
}

describe('the pressure equation for a step that does not follow sound', () => {
  it('leaves still gas at one pressure exactly as it is', () => {
    const eq = pressureEquation(gas(6, 5, 2, 3, 0.5));
    const p = new Float64Array(30).fill(3);
    expect(residualOf(eq, p)).toBeLessThan(1e-12);
    expect(sweepsToSettle(eq, p, p, 0.01, 1.5, 100)).toBe(0);
  });

  it('has every row add up to one, so a pressure that is the same everywhere is never changed by its neighbours', () => {
    const g = gas(5, 4, 2, 3, 0.5);
    g.density[7] = 1e-6;
    g.pressure[12] = 40;
    g.wall[8] = 1;
    const eq = pressureEquation(g);
    for (let k = 0; k < 20; k++) {
      if (g.wall[k]) continue;
      expect(eq.diag[k] + eq.west[k] + eq.east[k] + eq.south[k] + eq.north[k]).toBeCloseTo(1, 9);
    }
  });

  it('raises the pressure where the gas is closing in and lowers it where it is spreading', () => {
    const g = gas(5, 3, 1, 1, 0.1);
    for (let j = 0; j < 3; j++) { g.ux[j * 5 + 1] = 1; g.ux[j * 5 + 3] = -1; }
    const eq = pressureEquation(g);
    expect(eq.rhs[5 + 2]).toBeGreaterThan(1);
    const h = gas(5, 3, 1, 1, 0.1);
    for (let j = 0; j < 3; j++) { h.ux[j * 5 + 1] = -1; h.ux[j * 5 + 3] = 1; }
    expect(pressureEquation(h).rhs[5 + 2]).toBeLessThan(1);
  });

  it('is the plain one-line equation for gas that is the same at every radius', () => {
    // Three cells in a line between kept ends, the same in every row. With k = dt² gamma p / (rho dx²):
    // (1 + 2k) p_i - k p_(i-1) - k p_(i+1) = rhs_i.
    const g = gas(5, 3, 2, 3, 0.2);
    for (let j = 0; j < 3; j++) { g.kept[j * 5] = 1; g.kept[j * 5 + 4] = 1; }
    const eq = pressureEquation(g);
    const k = (0.2 * 0.2 * (5 / 3) * 3) / (2 * 0.1 * 0.1);
    // The rows inward and outward hold the same pressure, so their terms fold into the cell's own.
    expect(eq.diag[5 + 2] + eq.south[5 + 2] + eq.north[5 + 2]).toBeCloseTo(1 + 2 * k, 9);
    expect(eq.west[5 + 2]).toBeCloseTo(-k, 9);
    expect(eq.east[5 + 2]).toBeCloseTo(-k, 9);
  });

  it('never changes a cell that is kept, nor draws on a wall', () => {
    const g = gas(5, 3, 2, 3, 0.2);
    g.kept[5 + 0] = 1;
    g.wall[5 + 3] = 1;
    const eq = pressureEquation(g);
    expect(eq.east[5 + 2]).toBe(0);
    const p = Float64Array.from(g.pressure);
    p[5 + 0] = 99;
    for (let n = 0; n < 5; n++) sweep(eq, p, 1.5);
    expect(p[5 + 0]).toBe(99);
  });
});

describe('sweeping the pressure equation until it settles', () => {
  it('settles in a sweep or two where the step is short beside the sound speed', () => {
    const g = gas(16, 8, 1, 1, 0.001);
    g.pressure[4 * 16 + 8] = 2;
    const eq = pressureEquation(g);
    const exact = Float64Array.from(g.pressure);
    for (let n = 0; n < 400; n++) sweep(eq, exact, 1);
    expect(residualOf(eq, exact)).toBeLessThan(1e-10);
    expect(sweepsToSettle(eq, g.pressure, exact, 0.01, 1, 100)).toBeLessThanOrEqual(2);
  });

  it('takes many sweeps where thin hot gas makes the step long beside the sound speed', () => {
    const g = gas(40, 8, 1e-6, 1, 0.05);
    for (let j = 0; j < 8; j++) { g.kept[j * 40] = 1; g.kept[j * 40 + 39] = 1; g.pressure[j * 40] = 5; }
    const eq = pressureEquation(g);
    const exact = Float64Array.from(g.pressure);
    for (let n = 0; n < 20000; n++) sweep(eq, exact, 1.9);
    // As near as the arithmetic allows with terms 400,000 times the cell's own.
    expect(residualOf(eq, exact)).toBeLessThan(1e-6);
    expect(sweepsToSettle(eq, g.pressure, exact, 0.01, 1.9, 5000)).toBeGreaterThan(40);
  });

  it('says so when it has not settled in the most sweeps allowed', () => {
    const g = gas(40, 8, 1e-6, 1, 0.05);
    for (let j = 0; j < 8; j++) { g.kept[j * 40] = 1; g.pressure[j * 40] = 5; }
    const eq = pressureEquation(g);
    const exact = Float64Array.from(g.pressure);
    for (let n = 0; n < 20000; n++) sweep(eq, exact, 1.9);
    expect(sweepsToSettle(eq, g.pressure, exact, 0.01, 1, 3)).toBe(Infinity);
  });
});
