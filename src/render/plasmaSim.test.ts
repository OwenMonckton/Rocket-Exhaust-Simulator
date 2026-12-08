import { describe, expect, it } from 'vitest';
import { ALFVEN_FLOOR, PLASMA_CFL, PLASMA_FROM, PLASMA_FULL, fastSpeed, plasmaShare, plasmaStep } from './plasmaSim';

describe('the fastest signal in a cell of plasma', () => {
  it('is the speed of sound where there is no field', () => {
    expect(fastSpeed(2, 3, 0, 5 / 3)).toBeCloseTo(Math.sqrt(((5 / 3) * 3) / 2), 12);
  });

  it('is never above what the least density allows, however thin the plasma', () => {
    const cap = Math.sqrt(((5 / 3) * 1e-9) / 1e-9 + 4 / ALFVEN_FLOOR);
    expect(fastSpeed(1e-9, 1e-9, 4, 5 / 3)).toBeLessThanOrEqual(cap * (1 + 1e-12));
  });

  it('is a number in a cell with nothing in it', () => {
    expect(Number.isFinite(fastSpeed(0, 0, 1, 5 / 3))).toBe(true);
  });
});

describe('the time step of the plasma solver', () => {
  it('halves when the cells halve', () => {
    expect(plasmaStep(0.01, 3)).toBeCloseTo(plasmaStep(0.02, 3) / 2, 12);
  });

  it('is the set share of a cell over the fastest signal, with a quarter in hand', () => {
    expect(plasmaStep(0.02, 4)).toBeCloseTo((PLASMA_CFL * 0.02) / (1.25 * 4), 12);
  });

  it('is a number, and not endless, when nothing is moving', () => {
    const dt = plasmaStep(0.02, 0);
    expect(Number.isFinite(dt)).toBe(true);
    expect(dt).toBeGreaterThan(0);
  });
});

describe('how much of a cell counts as plasma', () => {
  it('is none where the pellet makes up under a fiftieth of the gas', () => {
    expect(plasmaShare(0)).toBe(0);
    expect(plasmaShare(PLASMA_FROM)).toBe(0);
  });

  it('is all of it where the pellet makes up a fifth or more', () => {
    expect(plasmaShare(PLASMA_FULL)).toBe(1);
    expect(plasmaShare(1)).toBe(1);
  });

  it('rises between the two without a step', () => {
    let last = 0;
    for (let m = PLASMA_FROM; m <= PLASMA_FULL; m += 0.01) {
      const s = plasmaShare(m);
      expect(s).toBeGreaterThanOrEqual(last);
      expect(s - last).toBeLessThan(0.15);
      last = s;
    }
    expect(plasmaShare((PLASMA_FROM + PLASMA_FULL) / 2)).toBeCloseTo(0.5, 12);
  });
});
