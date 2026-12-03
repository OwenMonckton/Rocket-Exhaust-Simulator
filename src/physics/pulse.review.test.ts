// What the independent review of the nuclear pulse engine found, each pinned.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from './engine';
import { getPreset } from './presets';
import { engineProfile, viewTransform } from '../render/geometry';
import { ARRIVAL_S, pulseCaption, shownTau } from '../render/pulseView';
import { putBackLine } from '../ui/putBack';
import { fmtImpulse } from '../ui/readouts';

const ten = getPreset('orion-10m')!.config;
const merlin = getPreset('merlin-1d')!.config;

describe('the blast in thick air', () => {
  it('kicks less, for its energy, once it has spent itself on the air before reaching the plate', () => {
    const venus = { altitudeKm: 0, throttle: 1, world: 'venus' as const };
    const per = (yieldKt: number) => {
      const cfg = sanitize({ ...ten, pulseYieldKt: yieldKt, pulseStandoffM: 150, exitDia: 40, wall: 0.5, absorberTravelM: 40 });
      return simulate(cfg, venus).pulse!.airImpulse / Math.sqrt(yieldKt);
    };
    expect(per(0.01)).toBeLessThan(0.1 * per(20));
  });

  it('is all but unchanged where the blast is still strong: the stock engine at sea level', () => {
    const r = simulate(ten, { altitudeKm: 0, throttle: 1 });
    expect(r.thrust / 1e6).toBeGreaterThan(13.6);
    expect(r.thrust / 1e6).toBeLessThan(13.8);
  });
});

describe('the words', () => {
  it('names a wall as a plate only on a pulse engine', () => {
    const before = { config: sanitize({ ...merlin, scale: 1.5, wall: merlin.wall * 1.5 }), flight: { altitudeKm: 0, throttle: 1 } } as never;
    const after = { config: merlin, flight: { altitudeKm: 0, throttle: 1 } } as never;
    expect(putBackLine(before, after)).not.toMatch(/plate/);
  });

  it('says a blast is shown faster than life when it is, not slowed by less than once', () => {
    const cfg = sanitize({ ...ten, pulseYieldKt: 20, pulseStandoffM: 150, exitDia: 40, wall: 0.5, absorberTravelM: 40 });
    const r = simulate(cfg, { altitudeKm: 0, throttle: 1, world: 'venus' });
    expect(pulseCaption(cfg, r)).toMatch(/^Blast shown [\d.]+ times faster than life: a fireball in this air$/);
  });

  it('gives a kick in a unit that suits its size', () => {
    expect(fmtImpulse(3.01e6)).toBe('3.01 MN s');
    expect(fmtImpulse(1.75e9)).toBe('1,750 MN s');
    expect(fmtImpulse(454)).toBe('454 N s');
    expect(fmtImpulse(45400)).toBe('45.4 kN s');
  });
});

describe('the picture', () => {
  it('keeps the charge on the stage at any standoff', () => {
    for (const [standoff, dia] of [[23.2, 10], [60, 10], [150, 4], [150, 40], [5, 40]] as const) {
      const cfg = sanitize({ ...ten, pulseStandoffM: standoff, exitDia: dia });
      const profile = engineProfile(cfg);
      for (const w of [1200, 390]) {
        const view = viewTransform(profile, w, 600);
        const chargeX = view.originX + (profile.length + standoff) * view.ppm;
        expect(chargeX, `${standoff} m, ${dia} m plate, ${w} px`).toBeLessThan(0.92 * w);
        expect(view.originX).toBeGreaterThan(0);
      }
    }
  });

  it('holds still, at the moment the blast arrives, for anyone who has asked for less motion', () => {
    expect(shownTau(0.1, 0.86, false)).toBeCloseTo(0.1, 9);
    expect(shownTau(1.0, 0.86, false)).toBeCloseTo(0.14, 9);
    expect(shownTau(0.1, 0.86, true)).toBe(ARRIVAL_S);
    expect(shownTau(7.3, 0.86, true)).toBe(ARRIVAL_S);
  });
});
