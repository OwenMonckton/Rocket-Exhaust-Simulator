import { describe, expect, it } from 'vitest';
import { getPreset } from '../physics/presets';
import { engineProfile, radiusAt } from './geometry';
import { arcPath, arcShape, heaterCoil } from './heaterShape';

describe('a resistojet’s heater coil, as the cutaway draws it', () => {
  const cfg = getPreset('mr-502')!.config;
  const rc = cfg.chamberDia / 2;
  const coil = heaterCoil(cfg.chamberLen, rc);

  it('stays inside the chamber, clear of its wall and its two ends', () => {
    for (const p of coil) {
      expect(p.x).toBeGreaterThan(0.1 * cfg.chamberLen);
      expect(p.x).toBeLessThan(0.9 * cfg.chamberLen);
      expect(Math.abs(p.r)).toBeLessThan(0.75 * rc);
    }
  });

  it('winds back and forth across the centreline at least four times', () => {
    let crossings = 0;
    for (let i = 1; i < coil.length; i++) if (Math.sign(coil[i].r) !== Math.sign(coil[i - 1].r) && coil[i].r !== 0) crossings++;
    expect(crossings).toBeGreaterThanOrEqual(8);
    expect(Math.max(...coil.map((p) => Math.abs(p.r)))).toBeGreaterThan(0.5 * rc);
  });

  it('runs downstream without doubling back', () => {
    for (let i = 1; i < coil.length; i++) expect(coil[i].x).toBeGreaterThan(coil[i - 1].x);
  });
});

describe('an arcjet’s arc, as the cutaway draws it', () => {
  const cfg = getPreset('mr-510')!.config;
  const profile = engineProfile(cfg);
  const shape = arcShape(profile, cfg);

  it('has its rod along the centreline, ending just short of the throat', () => {
    expect(shape.tipX).toBeLessThan(profile.throatX);
    expect(shape.tipX).toBeGreaterThan(0.5 * cfg.chamberLen);
    expect(shape.rodR).toBeGreaterThan(0);
    expect(shape.rodR).toBeLessThanOrEqual(0.5 * radiusAt(profile, shape.tipX));
  });

  it('lands on the nozzle wall just past the throat', () => {
    expect(shape.attach.x).toBeGreaterThan(profile.throatX);
    expect(shape.attach.x).toBeLessThan(profile.throatX + 0.5 * (profile.exitX - profile.throatX));
    expect(shape.attach.r).toBeCloseTo(radiusAt(profile, shape.attach.x), 9);
  });

  it('runs from the rod’s tip to the wall, inside the passage all the way, whenever it is drawn', () => {
    for (const t of [0, 0.31, 1.7, 12.345]) {
      const path = arcPath(profile, shape, t);
      expect(path[0]).toEqual({ x: shape.tipX, r: 0 });
      expect(path[path.length - 1]).toEqual(shape.attach);
      for (let i = 1; i < path.length; i++) {
        expect(path[i].x).toBeGreaterThan(path[i - 1].x);
        expect(Math.abs(path[i].r)).toBeLessThanOrEqual(radiusAt(profile, path[i].x) + 1e-12);
      }
    }
  });

  it('flickers: it is not the same line from one moment to the next', () => {
    expect(arcPath(profile, shape, 0)).not.toEqual(arcPath(profile, shape, 0.5));
  });

  it('stops at the throat where a plug stands in it', () => {
    const plugged = { ...cfg, exhaust: 'expansionDeflection' as const };
    const p = engineProfile(plugged);
    expect(p.plug).not.toBeNull();
    expect(arcShape(p, plugged).attach.x).toBeCloseTo(p.throatX, 9);
  });
});
