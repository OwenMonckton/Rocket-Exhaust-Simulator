import { describe, expect, it } from 'vitest';
import { FRICTION_COVERED_RE, frictionKeeps, gasViscosity, nozzleFriction, throatReynolds } from './friction';

describe('how runny a gas is', () => {
  it('matches the calibration figures for cold hydrogen and nitrogen', () => {
    // Flowmeter calibration sheets in NASA CR-174763, Appendix B: hydrogen 8.84e-6 Pa s at 294 K,
    // nitrogen 1.761e-5 Pa s at 295 K.
    expect(Math.abs(gasViscosity([{ name: 'H2', share: 1 }], 2.016, 294) / 8.84e-6 - 1)).toBeLessThan(0.03);
    expect(Math.abs(gasViscosity([{ name: 'N2', share: 1 }], 28.013, 295) / 1.761e-5 - 1)).toBeLessThan(0.03);
  });

  it('gets thicker as a gas gets hotter', () => {
    const cold = gasViscosity([{ name: 'H2', share: 1 }], 2.016, 300);
    const hot = gasViscosity([{ name: 'H2', share: 1 }], 2.016, 2400);
    expect(hot / cold).toBeGreaterThan(3);
    expect(hot / cold).toBeLessThan(5);
  });

  it('puts a mixture between its parts, and falls back on a rule of thumb for a gas it has no make-up for', () => {
    const h2 = gasViscosity([{ name: 'H2', share: 1 }], 2.016, 1500);
    const n2 = gasViscosity([{ name: 'N2', share: 1 }], 28.013, 1500);
    const mix = gasViscosity([{ name: 'H2', share: 0.66 }, { name: 'N2', share: 0.33 }], 10.7, 1500);
    expect(mix).toBeGreaterThan(h2);
    expect(mix).toBeLessThan(n2);
    // Rocketdyne's rule (Huzel and Huang): right to about 10% for a flame's gas.
    const flame = gasViscosity([], 22, 3400);
    expect(flame).toBeGreaterThan(6e-5);
    expect(flame).toBeLessThan(9e-5);
    // The rule is not carried past 6,000 K: nothing here knows how a plasma flows.
    expect(gasViscosity([], 22, 470000)).toBe(gasViscosity([], 22, 6000));
  });
});

describe('the throat Reynolds number', () => {
  it('is four times the flow over pi, the throat\'s width and the viscosity, as the test reports define it', () => {
    expect(throatReynolds(22.5e-6, 0.64e-3, 7.6e-6)).toBeCloseTo((4 * 22.5e-6) / (Math.PI * 0.64e-3 * 7.6e-6), 6);
    // About 5,900 for NASA's arcjet nozzle on cold hydrogen at its highest flow.
    expect(throatReynolds(22.5e-6, 0.64e-3, 7.6e-6)).toBeGreaterThan(5500);
    expect(throatReynolds(22.5e-6, 0.64e-3, 7.6e-6)).toBeLessThan(6300);
  });
});

describe('what friction leaves of a small nozzle\'s efficiency', () => {
  // Measured Isp over the ideal for the nozzle's own area ratio and cone, cold hydrogen through
  // 20-degree cones. Whalen (NASA TM-100130, Fig. 12) at area ratios 25, 100 and 200, and Grisnik,
  // Smith and Saltz (NASA TM-89858, Fig. 3) at 120. Both give Isp over a full expansion's (300 s);
  // each is divided here by what the area ratio and cone allow of that (0.912, 0.936, 0.944, 0.938).
  const measured: [number, number][] = [
    [200, 0.73 / 0.912], [550, 0.79 / 0.912], [850, 0.81 / 0.912], [2400, 0.845 / 0.912],
    [200, 0.695 / 0.936], [500, 0.76 / 0.936], [800, 0.8 / 0.936], [1300, 0.85 / 0.936], [2700, 0.875 / 0.936],
    [200, 0.67 / 0.944], [500, 0.76 / 0.944], [800, 0.82 / 0.944], [1300, 0.87 / 0.944], [3000, 0.895 / 0.944],
    [500, 0.71 / 0.938], [1000, 0.78 / 0.938], [2000, 0.84 / 0.938], [4000, 0.87 / 0.938], [8000, 0.885 / 0.938],
  ];

  it('is right on average over nineteen measured points from Reynolds 200 to 8,000, and never more than eight points out', () => {
    for (const [re, kept] of measured) {
      expect(Math.abs(frictionKeeps(re) - kept), `Re ${re}`).toBeLessThan(0.085);
    }
    const miss = measured.map(([re, kept]) => frictionKeeps(re) - kept);
    expect(Math.abs(miss.reduce((a, b) => a + b, 0) / miss.length)).toBeLessThan(0.01);
    expect(Math.sqrt(miss.reduce((a, b) => a + b * b, 0) / miss.length)).toBeLessThan(0.035);
  });

  it('keeps less the smaller the Reynolds number, and never goes absurd', () => {
    expect(frictionKeeps(500)).toBeLessThan(frictionKeeps(5000));
    // A big nozzle keeps all but the usual couple of percent.
    expect(frictionKeeps(1e7)).toBeCloseTo(0.9775, 6);
    expect(frictionKeeps(1)).toBeGreaterThan(0.5);
    expect(frictionKeeps(0)).toBeGreaterThan(0.5);
    expect(frictionKeeps(NaN)).toBeCloseTo(0.9775, 6);
  });
});

describe('the friction a nozzle is charged on top of its usual losses', () => {
  it('is nothing for any nozzle big enough that the usual allowance covers it', () => {
    // Every engine that burns is here: millions.
    expect(FRICTION_COVERED_RE).toBe(1e6);
    for (const re of [FRICTION_COVERED_RE, 3e6, 5e7]) expect(nozzleFriction(re)).toBe(1);
  });

  it('comes in smoothly below that, and is about a tenth at Reynolds 1,000', () => {
    expect(nozzleFriction(0.99 * FRICTION_COVERED_RE)).toBeGreaterThan(0.999);
    expect(nozzleFriction(1000)).toBeGreaterThan(0.88);
    expect(nozzleFriction(1000)).toBeLessThan(0.92);
    // A small engine that burns, at Reynolds 70,000: under 1%.
    expect(nozzleFriction(7e4)).toBeGreaterThan(0.99);
    expect(nozzleFriction(300)).toBeLessThan(nozzleFriction(1000));
  });
});
