// Drawing a charge's blast from the gas solver's grid: where on the grid each pixel looks, the
// colours it is drawn in, and how big a grid the view needs.
import { describe, expect, it } from 'vitest';
import { BLAST_FRAGMENT_SHADER, blastAlpha, stretchedX } from './blast.frag';
import { blastGrid } from './blastInputs';
import { blastGridFor, blastRegridNeeded, type BlastView } from './plume';
import { EMBER, FIREBALL, PLASMA } from './pulseView';

describe('the plate swinging', () => {
  it('keeps the gas on the plate as it swings, and the charge where it is', () => {
    expect(stretchedX(0, 400, 60, 100)).toBeCloseTo(4, 9); // at the charge: the standoff, 4 radii
    expect(stretchedX(-400 - 60, 400, 60, 100)).toBeCloseTo(0, 9); // at the swung face: the face
    expect(stretchedX(-400 - 60 - 50, 400, 60, 100)).toBeCloseTo(-0.5, 9); // behind it: rigid
    expect(stretchedX(150, 400, 60, 100)).toBeCloseTo(5.5, 9); // beyond the charge: untouched
  });
  it('changes nothing with the plate at rest', () => {
    for (const px of [-900, -400, -399, -123.4, 0, 0.5, 77, 2000]) {
      expect(stretchedX(px, 400, 0, 100)).toBeCloseTo((px + 400) / 100, 9);
    }
  });
  it('has no seam at either join', () => {
    const at = (px: number) => stretchedX(px, 400, 60, 100);
    expect(at(-460 - 1e-6)).toBeCloseTo(at(-460 + 1e-6), 6);
    expect(at(-1e-6)).toBeCloseTo(at(1e-6), 6);
  });
});

describe('the colours', () => {
  it("uses the drawn picture's colours", () => {
    // Every vec3 written out in the shader: none of them may be a red (red above green and blue).
    const literals = [...BLAST_FRAGMENT_SHADER.matchAll(/vec3\(([^()]*)\)/g)].map((m) => m[1]);
    for (const body of literals) {
      const parts = body.split(',').map((s) => Number(s.trim()));
      if (parts.some((n) => !Number.isFinite(n))) continue; // built from other values, not a literal
      const [r, g, b] = parts.length === 1 ? [parts[0], parts[0], parts[0]] : parts;
      expect(r > g && r > b, `vec3(${body})`).toBe(false);
    }
    // The tints come in from pulseView.ts, the colours the drawn blast uses.
    expect(BLAST_FRAGMENT_SHADER).toMatch(/uniform vec3 uPlasma/);
    expect(BLAST_FRAGMENT_SHADER).toMatch(/uniform vec3 uFireball/);
    expect(BLAST_FRAGMENT_SHADER).toMatch(/uniform vec3 uEmber/);
    expect(PLASMA).toEqual([0.72, 0.78, 1]);
    expect(FIREBALL).toEqual([1, 0.8, 0.42]);
    expect(EMBER).toEqual([1, 0.5, 0.18]);
  });
});

describe("the blast grid's size", () => {
  const view: BlastView = { faceX: 300, centreY: 400, radiusPx: 50, swingPx: 0, inAir: false, fade: 1 };
  it('reaches from the plate across the canvas and up to its top or bottom', () => {
    // 1500 px wide: 24 radii from the face to the right edge; 800 high, centred: 8 radii up.
    expect(blastGridFor(view, 1500, 800, 4)).toEqual(blastGrid(24, 8, 4));
    // Off centre, the taller side counts.
    expect(blastGridFor({ ...view, centreY: 200 }, 1500, 800, 4)).toEqual(blastGrid(24, 12, 4));
  });
  it('always holds the charge, even with the canvas ending before it', () => {
    const g = blastGridFor(view, 350, 100, 4);
    expect(g.span - g.upstream).toBeGreaterThan(4);
  });
  it('gives a sane grid for a view with no size', () => {
    const g = blastGridFor({ ...view, radiusPx: 0 }, 1500, 800, 4);
    expect(Number.isFinite(g.span)).toBe(true);
  });
  it('regrids when the view outgrows the grid or shrinks to well under it, not for every small change', () => {
    const now = blastGrid(24, 8, 4);
    expect(blastRegridNeeded(now, blastGrid(24, 8, 4))).toBe(false);
    expect(blastRegridNeeded(now, blastGrid(30, 8, 4))).toBe(true);
    expect(blastRegridNeeded(now, blastGrid(21, 8, 4))).toBe(false);
    expect(blastRegridNeeded(now, blastGrid(10, 4, 4))).toBe(true);
  });
});

describe('what is visible', () => {
  it('never shows the stand-in for a vacuum, however stirred, dense or hot', () => {
    for (const air of [1e-5, 1e-3, 0.1, 10]) for (const heat of [0, 0.5, 1]) {
      expect(blastAlpha({ own: 0, air, heat, stirred: 1, inAir: false })).toBe(0);
    }
  });
  it("draws the charge's own material the same in air as out of it", () => {
    for (const own of [1e-4, 0.005, 0.02, 0.1, 3]) for (const heat of [0, 0.3, 1]) {
      const vacuum = blastAlpha({ own, air: 0.01, heat, stirred: 1, inAir: false });
      expect(vacuum).toBeGreaterThan(0);
      expect(blastAlpha({ own, air: 0, heat, stirred: 1, inAir: true })).toBeCloseTo(vacuum, 12);
      expect(blastAlpha({ own, air: 0.5, heat, stirred: 0, inAir: true })).toBeCloseTo(vacuum, 12);
    }
  });
  it('adds real air to it in air, only where the air is stirred', () => {
    const own = blastAlpha({ own: 0.005, air: 0, heat: 0.5, stirred: 1, inAir: true });
    expect(blastAlpha({ own: 0.005, air: 0.05, heat: 0.5, stirred: 1, inAir: true })).toBeGreaterThan(own);
    expect(blastAlpha({ own: 0, air: 0.05, heat: 0.5, stirred: 0, inAir: true })).toBe(0);
  });
  it('fades out smoothly with the material, never cut off at full strength', () => {
    const at = (own: number) => blastAlpha({ own, air: 0, heat: 1, stirred: 1, inAir: false });
    expect(at(0)).toBe(0);
    expect(at(100)).toBeLessThan(1);
    // Halving the material from thick to thin dims it a little at a time, not in one step.
    let prev = at(1);
    for (let d = 0.5; d > 1e-4; d /= 2) {
      const now = at(d);
      expect(now).toBeLessThan(prev);
      expect(prev - now).toBeLessThan(0.3);
      prev = now;
    }
  });
  it('is written in the shader as it is here', () => {
    expect(BLAST_FRAGMENT_SHADER).toMatch(/float blastAlpha\(/);
  });
});
