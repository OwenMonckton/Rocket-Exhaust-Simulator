// What one charge leaves behind, as the gas solver will start from it.
import { describe, expect, it } from 'vitest';
import { blastStart } from './blast';
import { altitudeRange, rangesFor, sanitize, simulate } from './engine';
import { getPreset } from './presets';
import { BLAST_SHARE, KT_J, SIGMA } from './pulse';
import type { WorldId } from './types';

const ten = getPreset('orion-10m')!.config;
const inSpace = simulate(ten, { altitudeKm: 1000, throttle: 1 });
const onGround = simulate(ten, { altitudeKm: 0, throttle: 1 });

describe('what a charge leaves behind', () => {
  it('throws the slug the formulas throw', () => {
    const s = blastStart(ten, inSpace.pulse!, 0);
    expect(s.debrisMassKg).toBeCloseTo(SIGMA * 141, 9);
    expect(s.debrisMomentumNs).toBeCloseTo(SIGMA * 141 * 2e5, 3);
    expect(s.restMassKg).toBeCloseTo((1 - SIGMA) * 141, 9);
  });

  it('puts a quarter of the yield into motion in a vacuum and nothing into air', () => {
    const s = blastStart(ten, inSpace.pulse!, 0);
    expect(s.kineticJ).toBeCloseTo(0.25 * KT_J, -3);
    expect(s.restEnergyJ).toBeGreaterThan(0);
    expect(s.xrayHeatJ).toBe(0);
    expect(s.fireballRadiusM).toBe(Infinity);
    expect(s.gamma).toBeCloseTo(5 / 3, 9);
  });

  it("adds up to the formulas' half of the yield in thick air, in a fireball metres across", () => {
    const s = blastStart(ten, onGround.pulse!, onGround.pa);
    expect((s.kineticJ + s.xrayHeatJ) / KT_J).toBeCloseTo(BLAST_SHARE, 9);
    expect(s.fireballRadiusM).toBeGreaterThan(2);
    expect(s.fireballRadiusM).toBeLessThan(15);
    expect(s.gamma).toBeCloseTo(1.4, 2);
  });

  it('moves smoothly from plasma to air as the air thickens', () => {
    // The air model has none above about 90 km, so the strict fall starts at 85 km.
    const top = blastStart(ten, simulate(ten, { altitudeKm: 100, throttle: 1 }).pulse!, 0);
    expect(top.gamma).toBeCloseTo(5 / 3, 9);
    expect(top.fireballRadiusM).toBe(Infinity);
    let last: ReturnType<typeof blastStart> | undefined;
    for (let km = 85; km >= 0; km -= 5) {
      const r = simulate(ten, { altitudeKm: km, throttle: 1 });
      const s = blastStart(ten, r.pulse!, r.pa);
      if (last) {
        expect(s.gamma, `${km} km`).toBeLessThan(last.gamma);
        expect(s.fireballRadiusM, `${km} km`).toBeLessThan(last.fireballRadiusM);
      }
      last = s;
    }
  });

  it('is finite and positive at both ends of every pulse slider on every world', () => {
    const R = rangesFor('pulse');
    const ends = (k: 'pulseYieldKt' | 'pulseMassKg' | 'pulseStandoffM' | 'exitDia') => [R[k].min, R[k].max];
    for (const world of ['earth', 'venus', 'mars', 'titan'] as WorldId[]) {
      for (const altitudeKm of [0, altitudeRange(world).max]) {
        for (const pulseYieldKt of ends('pulseYieldKt'))
          for (const pulseMassKg of ends('pulseMassKg'))
            for (const pulseStandoffM of ends('pulseStandoffM'))
              for (const exitDia of ends('exitDia')) {
                const cfg = sanitize({ ...ten, pulseYieldKt, pulseMassKg, pulseStandoffM, exitDia });
                const r = simulate(cfg, { altitudeKm, throttle: 1, world });
                const s = blastStart(cfg, r.pulse!, r.pa);
                const why = `${world} ${altitudeKm} km ${pulseYieldKt} kt ${pulseMassKg} kg ${pulseStandoffM} m ${exitDia} m`;
                for (const [key, v] of Object.entries(s)) {
                  if (key === 'fireballRadiusM' && v === Infinity) continue;
                  expect(Number.isFinite(v), `${key}, ${why}`).toBe(true);
                }
                for (const v of [s.debrisMassKg, s.debrisMomentumNs, s.restMassKg, s.restEnergyJ, s.kineticJ, s.standoffM, s.plateRadiusM, s.debrisSpeed, s.chargeMassKg])
                  expect(v, why).toBeGreaterThan(0);
                expect(s.gamma, why).toBeGreaterThanOrEqual(1.4 - 1e-9);
                expect(s.gamma, why).toBeLessThanOrEqual(5 / 3 + 1e-9);
                expect(s.xrayHeatJ, why).toBeGreaterThanOrEqual(0);
                expect(s.fireballRadiusM, why).toBeGreaterThan(0);
              }
      }
    }
  });
});
