// The timing and shapes of the magnetic pulse engine's picture, which need no canvas.
import { describe, expect, it } from 'vitest';
import { sanitize, simulate } from '../physics/engine';
import { getPreset } from '../physics/presets';
import { engineProfile, viewTransform } from './geometry';
import { SWELL_S, captionLines, fieldBulge, hoopHalfWidth, magCaption, magPhase, plasmaRadius, pulsesSkipped, shownPeriod, stillPhase, wrecked } from './magPulseView';

const mini = getPreset('mini-mag-orion')!.config;
const daedalus = getPreset('daedalus')!.config;
const space = { altitudeKm: 100, throttle: 1 };

describe('how often a pulse is shown', () => {
  it('is every one up to two a second, and one at a time above that', () => {
    expect(shownPeriod(1)).toBe(1);
    expect(shownPeriod(10)).toBe(10);
    expect(shownPeriod(0.5)).toBe(0.5);
    expect(shownPeriod(0.004)).toBe(0.5);
    expect(pulsesSkipped(1)).toBe(1);
    expect(pulsesSkipped(0.5)).toBe(1);
    expect(pulsesSkipped(0.004)).toBe(125);
    expect(pulsesSkipped(0.002)).toBe(250);
  });
});

describe('one cycle', () => {
  it('flashes, swells until the field stops it, then streams away, with the next pellet on its way at the end', () => {
    const start = magPhase(0, 1);
    expect(start).toMatchObject({ flash: 1, swell: 0, jet: 0, pellet: 0 });
    const stopped = magPhase(SWELL_S, 1);
    expect(stopped.swell).toBeCloseTo(1, 9);
    expect(stopped.flash).toBe(0);
    expect(magPhase(SWELL_S + 0.2, 1).jet).toBeGreaterThan(0);
    expect(magPhase(0.95, 1).pellet).toBeGreaterThan(0.5);
  });
  it('stays within bounds at every moment of any period', () => {
    for (const period of [0.5, 0.86, 1, 10]) {
      for (let t = -1; t < 25; t += 0.013) {
        const p = magPhase(t, period);
        for (const [k, v] of Object.entries(p)) expect(v >= 0 && v <= 1, `${k} at ${t} of ${period}`).toBe(true);
        expect(fieldBulge(p.swell, p.jet)).toBeGreaterThanOrEqual(0);
        expect(fieldBulge(p.swell, p.jet)).toBeLessThanOrEqual(1);
        expect(plasmaRadius(p.swell, 7)).toBeGreaterThanOrEqual(0);
        expect(plasmaRadius(p.swell, 7)).toBeLessThanOrEqual(7);
      }
    }
  });
  it('holds one still moment for anyone who has asked for less motion: the plasma stopped by the field', () => {
    expect(stillPhase()).toEqual({ pellet: 0, flash: 0, swell: 1, jet: 0.5 });
    expect(plasmaRadius(1, 7)).toBe(7);
    expect(plasmaRadius(0, 7)).toBe(0);
    expect(fieldBulge(1, 0)).toBe(1);
  });
});

describe('what is left after it stops', () => {
  it('is wreckage only where the engine was wrecked: not in air, and not with pellets it cannot light', () => {
    expect(wrecked('fieldBroken')).toBe(true);
    expect(wrecked('nozzleMelted')).toBe(true);
    expect(wrecked('noVacuum')).toBe(false);
    expect(wrecked('igniterStarved')).toBe(false);
    expect(wrecked(null)).toBe(false);
  });
});

describe('the caption', () => {
  it('says how far the blast is slowed, and how many pulses stand behind the one shown', () => {
    expect(magCaption(mini, simulate(mini, space))).toBe('Blast slowed 3,500 times');
    expect(magCaption(daedalus, simulate(daedalus, space))).toBe('Blast slowed 38,000 times, one pulse in 125 shown');
    const slowTick = sanitize({ ...mini, pulseRate: 0.1 });
    expect(magCaption(slowTick, simulate(slowTick, space))).toBe('Blast slowed 3,500 times');
  });
  it('takes two lines on a phone, where one would run under the zoom buttons', () => {
    const long = magCaption(daedalus, simulate(daedalus, space));
    expect(captionLines(long, 375)).toEqual(['Blast slowed 38,000 times,', 'one pulse in 125 shown']);
    expect(captionLines(long, 1200)).toEqual([long]);
    expect(captionLines('Blast slowed 3,500 times', 375)).toEqual(['Blast slowed 3,500 times']);
  });

  it('gives the note that the field is shown as a wall a line of its own on a phone', () => {
    const wall = 'Magnetic field shown as a solid wall. Blast slowed 1,200 times, one pulse in 250 shown';
    expect(captionLines(wall, 375)).toEqual(['Magnetic field shown as a solid wall.', 'Blast slowed 1,200 times,', 'one pulse in 250 shown']);
    expect(captionLines(wall, 1200)).toEqual([wall]);
    expect(captionLines('Magnetic field shown as a solid wall', 375)).toEqual(['Magnetic field shown as a solid wall']);
  });
});

describe('the layout', () => {
  it('opens its coils out aft from the ship, with the pellet going off among them', () => {
    for (const dia of [2, 10, 100, 200]) {
      const profile = engineProfile(sanitize({ ...mini, exitDia: dia }));
      const m = profile.magPulse!;
      expect(m.coils).toHaveLength(4);
      for (let i = 1; i < m.coils.length; i++) {
        expect(m.coils[i].x).toBeGreaterThan(m.coils[i - 1].x);
        expect(m.coils[i].r).toBeGreaterThan(m.coils[i - 1].r);
      }
      expect(m.coils[0].x).toBeGreaterThan(m.shipLen);
      expect(m.coils[3].x).toBeCloseTo(profile.length, 9);
      expect(m.coils[3].r).toBeCloseTo(dia / 2, 9);
      expect(m.focusX).toBeGreaterThan(m.coils[0].x);
      expect(m.focusX).toBeLessThan(m.coils[3].x);
    }
  });
  it('shows each coil as a hoop seen at an angle, clear of its neighbours and of the ship', () => {
    expect(hoopHalfWidth(10)).toBeGreaterThan(1);
    expect(hoopHalfWidth(10)).toBeLessThan(2.5);
    for (const dia of [2, 10, 100, 200]) {
      const m = engineProfile(sanitize({ ...mini, exitDia: dia })).magPulse!;
      expect(m.coils[0].x - hoopHalfWidth(m.coils[0].r)).toBeGreaterThan(m.shipLen);
      for (let i = 1; i < m.coils.length; i++) {
        expect(hoopHalfWidth(m.coils[i - 1].r) + hoopHalfWidth(m.coils[i].r), `${dia} m, hoop ${i}`).toBeLessThan(m.coils[i].x - m.coils[i - 1].x);
      }
    }
  });
  it('keeps the whole nozzle on the stage at any size, on a desktop and a phone', () => {
    for (const dia of [2, 10, 100, 200]) {
      const profile = engineProfile(sanitize({ ...mini, exitDia: dia }));
      for (const [w, h] of [[1200, 600], [375, 500]]) {
        const view = viewTransform(profile, w, h);
        expect(view.originX, `${dia} m at ${w}`).toBeGreaterThan(0);
        expect(view.originX + profile.length * view.ppm).toBeLessThan(0.6 * w);
        expect(view.centreY - profile.maxRadius * view.ppm).toBeGreaterThan(0);
      }
    }
  });
});
