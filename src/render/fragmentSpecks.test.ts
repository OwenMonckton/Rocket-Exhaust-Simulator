import { describe, expect, it } from 'vitest';
import { FRAGMENT_KINDS, fragmentSpeed } from '../physics/fragmentPaths';
import {
  SPECK_COUNT_CAP, SPECK_PATHS, createSpeckPool, growSpeckPool, showSpeed, speckAt, speckCaption, speckDistance,
  speckSlowdown, wrapSentences, type SpeckPath,
} from './fragmentSpecks';

describe('the pool of fragment paths behind the picture', () => {
  it('starts empty and fills a few fissions at a time, two fragments a fission', () => {
    const pool = createSpeckPool(5.7);
    expect(pool.followed).toBe(0);
    expect(pool.paths).toHaveLength(0);
    expect(growSpeckPool(pool, 10)).toBe(true);
    expect(pool.followed).toBe(20);
    expect(pool.paths).toHaveLength(20);
    expect(pool.out).toBeLessThanOrEqual(20);
  });

  it('keeps each path as points seen from the side, starting in the dust and getting further along', () => {
    const pool = createSpeckPool(5.7);
    growSpeckPool(pool, 20);
    for (const p of pool.paths) {
      expect(p.pts.length).toBeGreaterThanOrEqual(6);
      expect(p.pts[0]).toBeGreaterThanOrEqual(0);
      expect(p.pts[0]).toBeLessThanOrEqual(0.8);
      expect(Math.abs(p.pts[1])).toBeLessThanOrEqual(2.7);
      expect(p.pts[2]).toBe(0);
      for (let i = 5; i < p.pts.length; i += 3) expect(p.pts[i]).toBeGreaterThan(p.pts[i - 3]);
      expect(p.lengthM).toBeCloseTo(p.pts[p.pts.length - 1], 5);
    }
    // Seen from the side, they start above and below the axis alike.
    expect(pool.paths.some((p) => p.pts[1] > 0.3)).toBe(true);
    expect(pool.paths.some((p) => p.pts[1] < -0.3)).toBe(true);
    // Light and heavy turn about.
    expect(pool.paths[0].heavy).toBe(false);
    expect(pool.paths[1].heavy).toBe(true);
  });

  it('gives the same paths and the same tally every time', () => {
    const a = createSpeckPool(5.7);
    const b = createSpeckPool(5.7);
    growSpeckPool(a, 30);
    for (let i = 0; i < 6; i++) growSpeckPool(b, 5);
    expect(b.followed).toBe(a.followed);
    expect(b.out).toBe(a.out);
    expect(Array.from(b.paths[41].pts)).toEqual(Array.from(a.paths[41].pts));
  });

  it('stops keeping paths once there are enough to show, and goes on counting', () => {
    const pool = createSpeckPool(5.7);
    growSpeckPool(pool, SPECK_PATHS);
    expect(pool.paths).toHaveLength(SPECK_PATHS);
    expect(pool.followed).toBe(2 * SPECK_PATHS);
  });

  it('stops counting at its limit, and says it has nothing more to do', () => {
    const pool = createSpeckPool(5.7);
    pool.followed = SPECK_COUNT_CAP - 2;
    expect(growSpeckPool(pool, 5)).toBe(false);
    expect(pool.followed).toBe(SPECK_COUNT_CAP);
    expect(growSpeckPool(pool, 5)).toBe(false);
    expect(pool.followed).toBe(SPECK_COUNT_CAP);
  });

  it('is built to the size of the engine: twice the diameter, twice every length', () => {
    const big = createSpeckPool(11.4);
    expect(big.engine.chamberRadiusM).toBeCloseTo(5.4, 9);
    expect(big.engine.boreRadiusM).toBeCloseTo(2, 9);
    // The field in the dust is the study's about one tesla whatever the size.
    expect(big.engine.field(0.8, 0).bx).toBeCloseTo(createSpeckPool(5.7).engine.field(0.4, 0).bx, 6);
  });
});

describe('where a speck is', () => {
  // A path of two straight legs: 3 m along, then 4 m up.
  const path: SpeckPath = { heavy: false, fate: 'wall', lengthM: 7, pts: new Float32Array([0, 0, 0, 3, 0, 3, 3, 4, 7]) };

  it('is found by how far along its path it has gone', () => {
    expect(speckAt(path, 0)).toEqual([0, 0]);
    expect(speckAt(path, 1.5)).toEqual([1.5, 0]);
    expect(speckAt(path, 5)).toEqual([3, 2]);
    expect(speckAt(path, 7)).toEqual([3, 4]);
  });

  it('is nowhere before its start or past its end', () => {
    expect(speckAt(path, -0.1)).toBeNull();
    expect(speckAt(path, 7.1)).toBeNull();
  });

  it('moves at the picture\u2019s speed, a heavy fragment slower in the proportion of the real speeds', () => {
    const light = speckDistance(path, 0, 0.5, 4) - speckDistance(path, 0, 0.25, 4);
    expect(light).toBeCloseTo(1, 9);
    const heavy = speckDistance({ ...path, heavy: true }, 0, 0.5, 4) - speckDistance({ ...path, heavy: true }, 0, 0.25, 4);
    expect(heavy).toBeCloseTo(fragmentSpeed(FRAGMENT_KINDS[1]) / fragmentSpeed(FRAGMENT_KINDS[0]), 9);
  });

  it('sets off again every four seconds whatever its path\u2019s length, so fragments start at the same rate however they end', () => {
    const now = speckDistance(path, 0, 1, 4);
    expect(speckDistance(path, 0, 1 + 4, 4)).toBeCloseTo(now, 9);
    const short: SpeckPath = { ...path, lengthM: 1 };
    expect(speckDistance(short, 0, 1 + 4, 4)).toBeCloseTo(speckDistance(short, 0, 1, 4), 9);
    // Each speck out of step with the next.
    expect(speckDistance(path, 1, 1, 4)).not.toBeCloseTo(now, 3);
    for (let i = 0; i < 20; i++) {
      const d = speckDistance(path, i, 3.7, 4);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThan(4 * 4 + 1e-9);
    }
  });

  it('gives a path too long for that its own time and a pause', () => {
    // 30 m at 4 m/s is 7.5 s, and the pause after it 0.4 s.
    const long: SpeckPath = { ...path, lengthM: 30 };
    expect(speckDistance(long, 0, 1 + 7.9, 4)).toBeCloseTo(speckDistance(long, 0, 1, 4), 9);
  });
});

describe('what the picture says of itself', () => {
  it('shows the stock engine\u2019s light fragments crossing its width in a second: slowed two and a half million times', () => {
    expect(showSpeed(5.7)).toBeCloseTo(5.7, 9);
    expect(speckSlowdown(5.7)).toBeCloseTo(fragmentSpeed(FRAGMENT_KINDS[0]) / 5.7, 3);
    expect(speckSlowdown(5.7) / 1e6).toBeCloseTo(2.5, 1);
  });

  it('gives the running tally, that the paths are real and slowed, and that the thrust is the study\u2019s first figure', () => {
    const pool = createSpeckPool(5.7);
    pool.followed = 1240;
    pool.out = 41;
    expect(speckCaption(pool)).toEqual([
      '41 of 1,240 sample fragments have got out (3.3%).',
      'Real paths, slowed 2.5 million times.',
      'The thrust shown is the study\u2019s first figure, which assumed far more get out.',
    ]);
  });

  it('says the same in fewer words where the picture is short, as on a phone, so it stays clear of the engine', () => {
    const pool = createSpeckPool(5.7);
    pool.followed = 1240;
    pool.out = 41;
    expect(speckCaption(pool, true)).toEqual([
      '41 of 1,240 fragments got out (3.3%).',
      'Real paths, slowed 2.5 million times.',
      'Thrust shown assumes far more get out.',
    ]);
  });

  it('says so while none has been followed yet', () => {
    expect(speckCaption(createSpeckPool(5.7))[0]).toBe('Following sample fragments.');
  });

  it('fits its sentences to the width there is, whole sentences to a line where they fit', () => {
    const measure = (s: string) => 6 * s.length;
    const s = ['One two three.', 'Four five.', 'Six seven eight nine ten eleven.'];
    expect(wrapSentences(s, 1000, measure)).toEqual(['One two three. Four five. Six seven eight nine ten eleven.']);
    expect(wrapSentences(s, 6 * 25, measure)).toEqual(['One two three. Four five.', 'Six seven eight nine ten', 'eleven.']);
    expect(wrapSentences(s, 6 * 14, measure)).toEqual(['One two three.', 'Four five.', 'Six seven', 'eight nine ten', 'eleven.']);
  });
});
