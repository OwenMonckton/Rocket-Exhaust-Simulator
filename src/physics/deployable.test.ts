// A bell with a deployable extension (RL10B-2), picked from the Exhaust menu.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from './engine';
import { EXHAUSTS, EXHAUST_IDS, divergingWall, lipSlope } from './exhausts';
import { getPreset } from './presets';
import { starterEngine, withExhaust } from './reshape';
import { decodeState, encodeState } from '../state/share';
import { fixedExitRange, shapeHidden } from '../ui/controls';

const starter = starterEngine();

describe('the deployable bell', () => {
  it('is on the menu, after the bell', () => {
    expect(EXHAUST_IDS.indexOf('deployable')).toBe(EXHAUST_IDS.indexOf('bell') + 1);
    expect(EXHAUSTS.deployable.name).toBe('Deployable bell');
    expect(EXHAUSTS.deployable.tip).toMatch(/RL10B-2/);
    expect(EXHAUSTS.deployable.extension).toBe(true);
    expect(EXHAUSTS.bell.extension).toBe(false);
  });

  it('gives any bell engine a fixed nozzle and an extension, seated', () => {
    const cfg = withExhaust(starter, 'deployable');
    expect(cfg.exhaust).toBe('deployable');
    // The fixed part ends halfway along, by area ratio's square root, as a dual bell's kink does.
    expect(cfg.extFixedDia).toBeCloseTo(cfg.throatDia * Math.sqrt(cfg.exitDia / cfg.throatDia), 9);
    expect(cfg.extDeploy).toBe(1);
    // Seated, it is the bell it was.
    const flight = { altitudeKm: 80, throttle: 1 };
    expect(simulate(cfg, flight).thrust).toBeCloseTo(simulate(starter, flight).thrust, 3);
    // Stowed, the gas leaves from the fixed nozzle.
    const stowed = simulate({ ...cfg, extDeploy: 0 }, flight);
    expect(stowed.flowExitDia).toBeCloseTo(cfg.extFixedDia, 9);
    expect(stowed.thrust).toBeLessThan(simulate(cfg, flight).thrust);
  });

  it('has the wall and lip of a bell', () => {
    const cfg = withExhaust(starter, 'deployable');
    expect(divergingWall(cfg).points).toEqual(divergingWall(starter).points);
    expect(lipSlope(cfg)).toBe(lipSlope(starter));
  });

  it('keeps the fixed nozzle between the throat and the exit', () => {
    const cfg = withExhaust(starter, 'deployable');
    expect(sanitize({ ...cfg, extFixedDia: 0.01 }).extFixedDia).toBeCloseTo(1.05 * cfg.throatDia, 9);
    expect(sanitize({ ...cfg, extFixedDia: 20 }).extFixedDia).toBeCloseTo(0.98 * cfg.exitDia, 9);
    const tight = sanitize({ ...cfg, exitDia: 1.05 * cfg.throatDia });
    expect(tight.extFixedDia).toBeGreaterThan(tight.throatDia);
    expect(tight.extFixedDia).toBeLessThan(tight.exitDia);
    expect(fixedExitRange(cfg).min).toBeCloseTo(1.05 * cfg.throatDia, 9);
    expect(fixedExitRange(cfg).max).toBeCloseTo(0.98 * cfg.exitDia, 9);
  });

  it('goes back to a one-piece bell', () => {
    const back = withExhaust(withExhaust(starter, 'deployable'), 'bell');
    expect(back.exhaust).toBe('bell');
    expect(back.extFixedDia).toBe(0);
  });

  it('is what the RL10B-2 has, and what an old link to one opens as', () => {
    const rl10 = getPreset('rl10b-2')!.config;
    expect(rl10.exhaust).toBe('deployable');
    // Links from before the menu had it carry a bell with an extension's size.
    expect(sanitize({ ...rl10, exhaust: 'bell' })).toEqual(rl10);
    const s = { config: { ...rl10, extDeploy: 0.4 }, flight: { altitudeKm: 60, throttle: 1 } };
    expect(decodeState(encodeState(s))!.config).toEqual(s.config);
  });

  it('shows the fixed nozzle slider only for this type', () => {
    const flight = { altitudeKm: 0, throttle: 1 };
    expect(shapeHidden('extFixedDia')({ config: withExhaust(starter, 'deployable'), flight })).toBe(false);
    expect(shapeHidden('extFixedDia')({ config: starter, flight })).toBe(true);
  });
});
