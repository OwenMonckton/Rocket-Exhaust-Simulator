import { describe, expect, it } from 'vitest';
import { MU0, ellipticKE, fluxAtWire, loopFlux, loopsField, loopsFlux, type Loop } from './loopField';

const loop: Loop = { x: 0, r: 5, currentA: 1e7 };
const axisField = (x: number) => (MU0 * loop.currentA * loop.r ** 2) / (2 * (loop.r ** 2 + x ** 2) ** 1.5);
const rel = (a: number, b: number) => Math.abs(a / b - 1);

describe('the complete elliptic integrals', () => {
  it('are a quarter turn each with nothing to them', () => {
    const { K, E } = ellipticKE(0);
    expect(K).toBeCloseTo(Math.PI / 2, 12);
    expect(E).toBeCloseTo(Math.PI / 2, 12);
  });
  it('match the tables at a half', () => {
    const { K, E } = ellipticKE(0.5);
    expect(K).toBeCloseTo(1.8540746773, 9);
    expect(E).toBeCloseTo(1.350643881, 9);
  });
  it('stay finite right up to one', () => {
    const { K, E } = ellipticKE(1 - 1e-12);
    expect(Number.isFinite(K)).toBe(true);
    expect(E).toBeCloseTo(1, 6);
  });
});

describe('one loop of current', () => {
  it('gives the textbook field along its axis', () => {
    for (const x of [0, 3, 20]) expect(rel(loopsField([loop], x, 0).bx, axisField(x))).toBeLessThan(1e-6);
    expect(loopsField([loop], 3, 0).br).toBe(0);
  });
  it('has, close to the axis, the flux of that field through a small circle, and the same field', () => {
    for (const x of [0, 3]) {
      expect(rel(loopFlux(loop, x, 0.01), (axisField(x) * 0.01 ** 2) / 2)).toBeLessThan(1e-4);
      expect(rel(loopsField([loop], x, 0.01).bx, axisField(x))).toBeLessThan(1e-4);
    }
  });
  it('looks like a small magnet from far away', () => {
    const x = 200;
    const r = 150;
    const dipole = (MU0 * loop.currentA * loop.r ** 2 * r ** 2) / (4 * (x ** 2 + r ** 2) ** 1.5);
    expect(rel(loopFlux(loop, x, r), dipole)).toBeLessThan(0.01);
  });
  it('has no flux on the axis and is the same either side of its plane', () => {
    expect(loopFlux(loop, 2, 0)).toBe(0);
    expect(loopFlux(loop, 2, 3)).toBeCloseTo(loopFlux(loop, -2, 3), 12);
  });
  it('holds the flux its self-inductance says, at the surface of its wire', () => {
    const wire = 0.2;
    const inductance = MU0 * loop.r * (Math.log((8 * loop.r) / wire) - 2);
    expect(rel(fluxAtWire([loop], 0, wire), (inductance * loop.currentA) / (2 * Math.PI))).toBeLessThan(0.03);
  });
  it('is never not a number, at the loop itself or with no current', () => {
    expect(Number.isFinite(loopFlux(loop, 0, 5))).toBe(true);
    const f = loopsField([loop], 0, 5);
    expect(Number.isFinite(f.bx) && Number.isFinite(f.br)).toBe(true);
    expect(loopFlux({ ...loop, currentA: 0 }, 1, 2)).toBe(0);
  });
});

describe('several loops', () => {
  const other: Loop = { x: 4, r: 3, currentA: 2e6 };
  it('add up', () => {
    expect(loopsFlux([loop, other], 1, 2)).toBeCloseTo(loopFlux(loop, 1, 2) + loopFlux(other, 1, 2), 12);
  });
  it('each hold their own flux and the others’', () => {
    expect(fluxAtWire([loop, other], 1, 0.1)).toBeCloseTo(loopFlux(other, 4, 2.9) + loopFlux(loop, 4, 2.9), 12);
  });
  it('have a field that turns outward off the axis beyond a loop', () => {
    // Past the loop's plane the lines spread: the radial part points away from the axis.
    expect(loopsField([loop], 3, 2).br).toBeGreaterThan(0);
    expect(loopsField([loop], -3, 2).br).toBeLessThan(0);
  });
});
