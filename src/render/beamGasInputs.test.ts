import { describe, expect, it } from 'vitest';
import { PLASMA_GAMMA, plasmaExit } from '../physics/beamGas';
import { beamGasSimInputs, coneHalfAngleDeg, profileCoreSigma, profileSigma, profileThrustSigma, radiusHolding } from './beamGasInputs';
import { VACUUM_FLOOR } from './plumeParams';

const gas = { ...plasmaExit(13700, 39.95, 12), radiusM: 0.0254 };

describe('beamGasSimInputs', () => {
  it('hands the plume solver the plasma\u2019s speed over its sound speed, as a gas of single atoms', () => {
    const s = beamGasSimInputs(gas, 1);
    expect(s.gamma).toBe(PLASMA_GAMMA);
    expect(s.uExit).toBeCloseTo(gas.mach * Math.sqrt(PLASMA_GAMMA), 12);
    expect(s.t0).toBeCloseTo(1 + ((PLASMA_GAMMA - 1) / 2) * gas.mach ** 2, 12);
  });

  it('leaves straight back and even across, with no nozzle wall to follow', () => {
    const s = beamGasSimInputs(gas, 1);
    expect(s.divergence).toBe(0);
    expect(s.profile).toBe(0);
    expect(s.wallCurve).toBe(0);
    expect(s.spike).toBeUndefined();
  });

  it('runs in the nearest thing to a vacuum the solver can hold', () => {
    const s = beamGasSimInputs(gas, 1);
    expect(s.pAmb).toBe(VACUUM_FLOOR);
    expect(s.rhoAmb).toBeGreaterThan(0);
  });

  it('carries the ignition ramp, held between nothing and full', () => {
    expect(beamGasSimInputs(gas, 0.4).fire).toBe(0.4);
    expect(beamGasSimInputs(gas, 3).fire).toBe(1);
    expect(beamGasSimInputs(gas, -1).fire).toBe(0);
  });
});

/** A bell curve sampled at the middle of each cell out from the centreline. */
function bell(sigma: number, cells: number, dr: number): number[] {
  return Array.from({ length: cells }, (_, j) => Math.exp(-(((j + 0.5) * dr) ** 2) / (2 * sigma * sigma)));
}

describe('profileSigma', () => {
  it('gives back the width of a bell curve', () => {
    expect(profileSigma(bell(2.3, 400, 0.05), 0.05)).toBeCloseTo(2.3, 2);
  });

  it('gives a flat-topped jet of radius 1 a width of one over root three', () => {
    const flat = Array.from({ length: 400 }, (_, j) => ((j + 0.5) * 0.01 < 1 ? 1 : 0));
    expect(profileSigma(flat, 0.01)).toBeCloseTo(1 / Math.sqrt(3), 2);
  });

  it('is nothing for an empty profile', () => {
    expect(profileSigma([0, 0, 0], 0.1)).toBe(0);
  });
});

describe('radiusHolding', () => {
  it('finds the circle holding nine tenths of a flat-topped jet', () => {
    const flat = Array.from({ length: 400 }, (_, j) => ((j + 0.5) * 0.01 < 1 ? 1 : 0));
    expect(radiusHolding(flat, 0.01, 0.9)).toBeCloseTo(Math.sqrt(0.9), 2);
  });

  it('finds the circle holding nine tenths of a bell curve: 2.146 widths', () => {
    expect(radiusHolding(bell(1, 800, 0.01), 0.01, 0.9)).toBeCloseTo(Math.sqrt(2 * Math.log(10)), 2);
  });

  it('is nothing for an empty profile', () => {
    expect(radiusHolding([0, 0], 0.1, 0.9)).toBe(0);
  });
});

describe('coneHalfAngleDeg', () => {
  it('is the slope of the line through two circles along the jet', () => {
    expect(coneHalfAngleDeg({ x: 2, r: 1 }, { x: 8, r: 7 })).toBeCloseTo(45, 9);
    expect(coneHalfAngleDeg({ x: 2, r: 1.75 }, { x: 8, r: 1.75 + 6 * Math.tan((18 * Math.PI) / 180) })).toBeCloseTo(18, 9);
  });
});

describe('profileCoreSigma', () => {
  it('gives back the width of a bell curve from where it has fallen to 61% of its middle', () => {
    expect(profileCoreSigma(bell(2.3, 400, 0.05), 0.05)).toBeCloseTo(2.3, 1);
  });

  it('ignores a faint wide skirt that the plain width counts', () => {
    const skirted = bell(1, 800, 0.01).map((v, j) => v + ((j + 0.5) * 0.01 < 6 ? 0.02 : 0));
    expect(profileCoreSigma(skirted, 0.01)).toBeCloseTo(1, 1);
    expect(profileSigma(skirted, 0.01)).toBeGreaterThan(1.2);
  });

  it('is nothing for an empty profile', () => {
    expect(profileCoreSigma([0, 0, 0], 0.1)).toBe(0);
  });
});

describe('profileThrustSigma', () => {
  it('gives back the width of a bell curve from its whole push and its middle, as Cory\u2019s rule does', () => {
    expect(profileThrustSigma(bell(2.3, 600, 0.05), 0.05)).toBeCloseTo(2.3, 2);
  });

  it('is nothing for an empty profile', () => {
    expect(profileThrustSigma([0, 0, 0], 0.1)).toBe(0);
  });
});
