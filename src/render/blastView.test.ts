// Drawing a charge's blast from the gas solver's grid: where on the grid each pixel looks, the
// colours it is drawn in, and how big a grid the view needs.
import { describe, expect, it } from 'vitest';
import { BLAST_FRAGMENT_SHADER, stretchedX } from './blast.frag';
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
