import { describe, expect, it } from 'vitest';
import { loopsField, loopsFlux, type Loop } from './loopField';
import {
  FRAGMENT_KINDS, fragmentCount, fragmentRigidity, fragmentSpeed, followFragment, loopsEngine,
  sampleFissions, studyFragmentEngine, type FragmentEngine,
} from './fragmentPaths';

const C = 299792458;
const [light, heavy] = FRAGMENT_KINDS;

/** An open box with the same field everywhere, along the axis. */
function uniform(fieldT: number, over: Partial<FragmentEngine> = {}): FragmentEngine {
  return {
    chamberRadiusM: 5, chamberLengthM: 4, boreRadiusM: 5, boreLengthM: 0, endM: 1,
    field: () => ({ bx: fieldT, br: 0 }),
    flux: (_x, r) => 0.5 * fieldT * r * r,
    ...over,
  };
}

describe('the two fission fragments', () => {
  it('leave at the speeds Chapline gives: about 5% and 3% of light speed', () => {
    expect(fragmentSpeed(light) / C).toBeCloseTo(0.0475, 3);
    expect(fragmentSpeed(heavy) / C).toBeCloseTo(0.0324, 3);
  });

  it('are stiff: it takes 0.64 and 0.87 tesla to turn them in a circle a metre in radius', () => {
    expect(fragmentRigidity(light)).toBeCloseTo(0.64, 2);
    expect(fragmentRigidity(heavy)).toBeCloseTo(0.87, 2);
  });
});

describe('following one fragment', () => {
  it('flies straight out of the back along the field', () => {
    const p = followFragment(uniform(1), light, [2, 0, 0], [1, 0, 0]);
    expect(p.fate).toBe('out');
    expect(p.angleDeg).toBeCloseTo(0, 6);
  });

  it('with no field, goes straight to the wall it was pointed at', () => {
    const e = uniform(0);
    expect(followFragment(e, light, [2, 0, 0], [0, 1, 0])).toMatchObject({ fate: 'wall', wall: 'side' });
    expect(followFragment(e, light, [2, 0, 0], [-1, 0, 0])).toMatchObject({ fate: 'wall', wall: 'forward' });
  });

  it('strikes the back wall where the bore is not', () => {
    const e = uniform(0, { boreRadiusM: 1, boreLengthM: 1 });
    expect(followFragment(e, light, [2, 3, 0], [1, 0, 0])).toMatchObject({ fate: 'wall', wall: 'aft' });
    // Through the mouth of the bore at a slant, and into its side.
    expect(followFragment(e, light, [3.9, 0, 0], [0.5, 1, 0])).toMatchObject({ fate: 'wall', wall: 'bore' });
  });

  it('launched across a uniform field, turns a circle of its rigidity over the field and is still circling at the limit', () => {
    const p = followFragment(uniform(2), heavy, [2, 0, 0], [0, 1, 0], { maxPathM: 20, record: true });
    expect(p.fate).toBe('circling');
    // Starting on the axis, the far side of the circle is one diameter away.
    let far = 0;
    for (let i = 0; i < p.path!.length; i += 3) far = Math.max(far, Math.hypot(p.path![i + 1], p.path![i + 2]));
    expect(far / 2).toBeCloseTo(fragmentRigidity(heavy) / 2, 2);
  });

  it('keeps its speed, and its spin about the axis, along a long path in a real coil field', () => {
    const loops: Loop[] = [{ x: 0.5, r: 1, currentA: 4e6 }, { x: 3.5, r: 1, currentA: 4e6 }];
    const e = loopsEngine(loops, { chamberRadiusM: 5, chamberLengthM: 4, boreRadiusM: 5, boreLengthM: 0, endM: 1 });
    const p = followFragment(e, light, [2, 0.2, 0], [0.3, 0.8, 0.5], { maxPathM: 60 });
    expect(p.speedDrift).toBeLessThan(1e-9);
    expect(p.spinDrift).toBeLessThan(2e-3);
  });

  it('gets the spin right in proportion to the square of the step, where the field and so the step keep changing', () => {
    // A fragment caught bouncing inside the dust engine: the path that showed up a first-order method.
    const e = studyFragmentEngine();
    const f = sampleFissions(e, 100, 1)[122];
    const coarse = followFragment(e, f.kind, f.start, f.dir, { maxPathM: 30, stepRad: 0.1, stepM: 0.05 });
    const fine = followFragment(e, f.kind, f.start, f.dir, { maxPathM: 30 });
    expect(fine.spinDrift).toBeLessThan(2e-3);
    expect(fine.spinDrift).toBeLessThan(coarse.spinDrift / 3);
    expect(fine.spinDrift).toBeGreaterThan(coarse.spinDrift / 5);
    // And it does not creep: ten times the path, the same error.
    expect(followFragment(e, f.kind, f.start, f.dir, { maxPathM: 300 }).spinDrift).toBeLessThan(1.5 * fine.spinDrift);
  });
});

describe('a magnetic mirror, the check on the whole method', () => {
  // Two coils 3 m apart. On the axis the field at a coil is 3.02 times the field midway, so a
  // particle starting midway gets through a coil only if it leans less than 35.1 degrees from
  // the axis (the textbook loss cone: sin^2 = 1 / 3.02). Strong field, so the circles are small
  // beside the coils and the textbook rule applies.
  const loops: Loop[] = [{ x: 0.5, r: 1, currentA: 2e8 }, { x: 3.5, r: 1, currentA: 2e8 }];
  const e = loopsEngine(loops, { chamberRadiusM: 5, chamberLengthM: 4, boreRadiusM: 5, boreLengthM: 0, endM: 1 });
  const lean = (deg: number): [number, number, number] => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0];

  it('has the field ratio the closed form gives', () => {
    const mid = loopsField(loops, 2, 0).bx;
    const at = loopsField(loops, 3.5, 0).bx;
    expect(at / mid).toBeCloseTo(3.02, 2);
    expect(loopsFlux(loops, 2, 0.1)).toBeGreaterThan(0);
  });

  it('lets through a fragment inside the loss cone', () => {
    expect(followFragment(e, light, [2, 0, 0], lean(30), { maxPathM: 80 }).fate).toBe('out');
  });

  it('turns back a fragment outside it, which then bounces between the coils', () => {
    expect(followFragment(e, light, [2, 0, 0], lean(40), { maxPathM: 80 }).fate).toBe('circling');
  });
});

describe('counting many fragments', () => {
  it('makes fissions in pairs: a light and a heavy fragment, back to back from the same place', () => {
    const s = sampleFissions(uniform(1), 50, 7);
    expect(s).toHaveLength(100);
    expect(s[0].kind).toBe(light);
    expect(s[1].kind).toBe(heavy);
    expect(s[1].start).toEqual(s[0].start);
    expect(s[1].dir.map((d) => -d)).toEqual(s[0].dir);
    for (const f of s) {
      expect(Math.hypot(...f.dir)).toBeCloseTo(1, 12);
      expect(Math.hypot(f.start[1], f.start[2])).toBeLessThanOrEqual(5);
      expect(f.start[0]).toBeGreaterThanOrEqual(0);
      expect(f.start[0]).toBeLessThanOrEqual(4);
    }
  });

  it('accounts for every fragment: out the back, into a wall, or still circling', () => {
    const c = fragmentCount(uniform(1, { boreRadiusM: 2, boreLengthM: 0.5 }), 100, 3, { maxPathM: 30 });
    expect(c.fragments).toBe(200);
    expect(c.out + c.wall.forward + c.wall.side + c.wall.aft + c.wall.bore + c.wall.nozzle + c.circling).toBe(200);
    expect(c.out).toBeGreaterThan(0);
    expect(c.wall.forward).toBeGreaterThan(0);
  });

  it('gives the same count from the same seed, and a different one from another', () => {
    const e = uniform(1, { boreRadiusM: 2, boreLengthM: 0.5 });
    const a = fragmentCount(e, 100, 3, { maxPathM: 30 });
    expect(fragmentCount(e, 100, 3, { maxPathM: 30 })).toEqual(a);
    expect(fragmentCount(e, 100, 4, { maxPathM: 30 })).not.toEqual(a);
  });

  it('with no field and no walls in the way, half go out the back with about half the energy and a quarter of the push', () => {
    // Every direction equally: half point aft, and their average lean gives half their momentum along the axis.
    const open: FragmentEngine = { chamberRadiusM: 1e9, chamberLengthM: 1e-3, boreRadiusM: 1e9, boreLengthM: 0, endM: 1, field: () => ({ bx: 0, br: 0 }), flux: () => 0 };
    const c = fragmentCount(open, 4000, 11);
    expect(c.shareOut).toBeCloseTo(0.5, 6);
    expect(c.energyShareOut).toBeCloseTo(0.5, 2);
    expect(c.pushShare).toBeCloseTo(0.25, 2);
  });
});

describe("the dust engine's magnets, as the study describes them", () => {
  it('has the study\u2019s sizes: a drum 5.4 m across and 0.8 m deep with a 2 m bore', () => {
    const e = studyFragmentEngine();
    expect(e.chamberRadiusM).toBe(2.7);
    expect(e.chamberLengthM).toBe(0.8);
    expect(e.boreRadiusM).toBe(1);
  });

  it('has about one tesla at the middle of the dust from the coil round the engine alone', () => {
    const e = studyFragmentEngine({ fieldT: 1, mirrorT: 0, nozzleT: 0 });
    expect(e.field(0.4, 0).bx).toBeCloseTo(1, 6);
    expect(studyFragmentEngine({ fieldT: 2, mirrorT: 0, nozzleT: 0 }).field(0.4, 0).bx).toBeCloseTo(2, 6);
  });

  it('has a mirror magnet that makes the field stronger at the forward wall than in the dust', () => {
    const e = studyFragmentEngine();
    expect(e.field(0, 0).bx).toBeGreaterThan(e.field(0.4, 0).bx);
    const none = studyFragmentEngine({ mirrorT: 0 });
    expect(e.field(0, 0).bx - none.field(0, 0).bx).toBeCloseTo(1, 6);
  });

  it('has nozzle coils that open out like a trumpet, so their field is strongest at the bore and fades down the nozzle', () => {
    const e = studyFragmentEngine({ fieldT: 0, mirrorT: 0, nozzleT: 1 });
    expect(e.field(2.8, 0).bx).toBeCloseTo(1, 6);
    expect(e.field(10.3, 0).bx).toBeLessThan(0.7);
    expect(e.field(10.3, 0).bx).toBeGreaterThan(0.05);
  });

  it('counts a fragment that flies into one of the nozzle\u2019s coils as striking the nozzle', () => {
    const e = studyFragmentEngine({ fieldT: 0, mirrorT: 0, nozzleT: 0 });
    const ring = e.rings![0];
    // From the middle of the bore's mouth, straight at the first coil.
    const p = followFragment(e, light, [1.8, 0, 0], [ring.x - 1.8, ring.r, 0]);
    expect(p).toMatchObject({ fate: 'wall', wall: 'nozzle' });
    // And one aimed between two coils gets away.
    const gap = followFragment(e, light, [1.8, 0, 0], [(ring.x + e.rings![1].x) / 2 - 1.8, (ring.r + e.rings![1].r) / 2, 0]);
    expect(gap.fate).toBe('out');
  });

  it('has no field at all when every magnet is off', () => {
    const e = studyFragmentEngine({ fieldT: 0, mirrorT: 0, nozzleT: 0 });
    expect(e.field(0.4, 1)).toEqual({ bx: 0, br: 0 });
  });
});

describe('the dust engine at another size', () => {
  it('scales every length with the diameter and keeps the field in the dust', () => {
    const stock = studyFragmentEngine();
    const big = studyFragmentEngine({ scale: 2 });
    expect(big.chamberRadiusM).toBeCloseTo(2 * stock.chamberRadiusM, 9);
    expect(big.chamberLengthM).toBeCloseTo(2 * stock.chamberLengthM, 9);
    expect(big.boreLengthM).toBeCloseTo(2 * stock.boreLengthM, 9);
    expect(big.endM).toBeCloseTo(2 * stock.endM, 9);
    expect(big.rings![3].r).toBeCloseTo(2 * stock.rings![3].r, 9);
    expect(big.field(0.8, 0).bx).toBeCloseTo(stock.field(0.4, 0).bx, 6);
    expect(big.field(0, 0).bx).toBeCloseTo(stock.field(0, 0).bx, 6);
  });

  it('says where its parts are, for the picture to draw them where the sums have them', () => {
    const e = studyFragmentEngine();
    expect(e.layout!.block).toEqual({ fromM: -1, toM: 1.8, radiusM: 2.85 });
    expect(e.layout!.coils.filter((c) => c.part === 'side')).toHaveLength(8);
    expect(e.layout!.coils.filter((c) => c.part === 'mirror')).toEqual([{ part: 'mirror', x: -1, r: 1.4 }]);
    expect(e.layout!.coils.filter((c) => c.part === 'nozzle')).toHaveLength(4);
    // A magnet that is switched off is not drawn.
    expect(studyFragmentEngine({ mirrorT: 0 }).layout!.coils.some((c) => c.part === 'mirror')).toBe(false);
  });
});
