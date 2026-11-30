import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from './engine';
import { SIGMA_ALLOW_BAR } from './limits';
import { getPreset } from './presets';
import { WORLDS } from './worlds';
import type { EngineConfig, FlightState } from './types';

// What the gauge read before the outside pressure was allowed for: the chamber's own pressure alone.
const insideOnly = (cfg: EngineConfig, pcPa: number) => ((pcPa / 1e5) * cfg.chamberDia) / (2 * cfg.wall) / SIGMA_ALLOW_BAR;
const on = (world: FlightState['world'], altitudeKm = 0): FlightState => ({ altitudeKm, throttle: 1, ...(world ? { world } : {}) });

describe('wall stress allows for the air outside, on other worlds', () => {
  const raptor = getPreset('raptor-2')!.config;

  it('reads on Earth exactly as it always has, at the ground and in space', () => {
    for (const id of ['merlin-1d', 'raptor-2', 'rs-25', 'f-1', 'nerva', 'mr-510']) {
      const cfg = getPreset(id)!.config;
      for (const km of [0, 10, 50, 100]) {
        const r = simulate(cfg, on(undefined, km));
        expect(r.limits.structural, `${id} at ${km} km`).toBe(insideOnly(cfg, r.pc));
      }
    }
  });

  it('counts only the difference between inside and outside on Venus', () => {
    const r = simulate(raptor, on('venus'));
    const outsideBar = WORLDS.venus.pressure(0) / 1e5;
    expect(outsideBar).toBeGreaterThan(90);
    expect(r.limits.structural).toBeCloseTo((((r.pc / 1e5 - outsideBar) * raptor.chamberDia) / (2 * raptor.wall)) / SIGMA_ALLOW_BAR, 12);
    // A Raptor's 300 bar against Venus's 93: nearly a third of the load is taken off the wall.
    expect(r.limits.structural / insideOnly(raptor, r.pc)).toBeGreaterThan(0.65);
    expect(r.limits.structural / insideOnly(raptor, r.pc)).toBeLessThan(0.72);
  });

  it('lets a wall too thin for Earth hold on Venus’s surface', () => {
    // Thinned until the gauge reads 120% on Earth.
    const thin = sanitize({ ...raptor, wall: raptor.wall * simulate(raptor, on(undefined)).limits.structural / 1.2 });
    expect(simulate(thin, on(undefined)).failure).toBe('burst');
    const venus = simulate(thin, on('venus'));
    expect(venus.limits.structural).toBeLessThan(0.9);
    expect(venus.failure).toBeNull();
  });

  it('and bursts it on the way up, as Venus’s air thins and stops helping', () => {
    const thin = sanitize({ ...raptor, wall: raptor.wall * simulate(raptor, on(undefined)).limits.structural / 1.2 });
    let last = 0;
    for (const km of [0, 10, 20, 30, 50, 80, 120]) {
      const s = simulate(thin, on('venus', km)).limits.structural;
      expect(s, `${km} km`).toBeGreaterThan(last);
      last = s;
    }
    expect(simulate(thin, on('venus', 60)).failure).toBe('burst');
    expect(simulate(thin, on('venus', 120)).limits.structural).toBeCloseTo(1.2, 2);
  });

  it('takes Titan’s one and a half bar off, and next to nothing on Mars', () => {
    const merlin = getPreset('merlin-1d')!.config;
    const titan = simulate(merlin, on('titan'));
    expect(insideOnly(merlin, titan.pc) - titan.limits.structural).toBeCloseTo(((WORLDS.titan.pressure(0) / 1e5) * merlin.chamberDia) / (2 * merlin.wall) / SIGMA_ALLOW_BAR, 12);
    expect(titan.limits.structural / insideOnly(merlin, titan.pc)).toBeGreaterThan(0.98);
    const mars = simulate(merlin, on('mars'));
    expect(mars.limits.structural / insideOnly(merlin, mars.pc)).toBeGreaterThan(0.9999);
    expect(mars.limits.structural).toBeLessThan(insideOnly(merlin, mars.pc));
  });

  it('never reads below nothing, where the air outside is the stronger', () => {
    for (const throttle of [0.2, 0.5, 1]) {
      const r = simulate(getPreset('merlin-1d')!.config, { altitudeKm: 0, throttle, world: 'venus' });
      expect(r.limits.structural).toBeGreaterThanOrEqual(0);
    }
  });
});
