import { describe, expect, it } from 'vitest';
import { MAX_BLAST_STEPS } from './blastCycle';
import { MIN_BLAST_STEPS, createBlastPacer } from './blastPace';

/** Idle frames at the display's beat, so the pacer knows what an unloaded frame takes. */
function idle(p: ReturnType<typeof createBlastPacer>, ms: number, frames = 60): void {
  for (let i = 0; i < frames; i++) p.next(ms, false);
}

/**
 * A machine whose frame takes `fixedMs` plus `stepMs` for each blast step, shown on a display with
 * a frame every `beatMs`. Runs `frames` frames of a blast and returns the budget after each.
 */
function run(p: ReturnType<typeof createBlastPacer>, frames: number, stepMs: number, beatMs = 16.7, fixedMs = 3): number[] {
  const out: number[] = [];
  let budget = p.next(beatMs, false);
  for (let i = 0; i < frames; i++) {
    const cost = fixedMs + stepMs * budget;
    budget = p.next(Math.max(beatMs, Math.ceil(cost / beatMs) * beatMs), true);
    out.push(budget);
  }
  return out;
}

describe('pacing the blast to the machine', () => {
  it('leaves a machine that keeps up at the full number of steps', () => {
    const p = createBlastPacer();
    idle(p, 16.7);
    expect(run(p, 2000, 0.03).every((b) => b === MAX_BLAST_STEPS)).toBe(true);
  });

  it('starts at the full number before it has seen a frame', () => {
    expect(createBlastPacer().next(16.7, false)).toBe(MAX_BLAST_STEPS);
  });

  it('does not take a 30 Hz display for a slow machine', () => {
    const p = createBlastPacer();
    idle(p, 33.3);
    expect(run(p, 2000, 0.03, 33.3).every((b) => b === MAX_BLAST_STEPS)).toBe(true);
  });

  it('does not take a page the browser is holding back for a slow machine', () => {
    const p = createBlastPacer();
    idle(p, 600);
    for (let i = 0; i < 50; i++) expect(p.next(600, true)).toBe(MAX_BLAST_STEPS);
  });

  it('cuts the steps once two reviews of six blast frames running are late', () => {
    const p = createBlastPacer();
    idle(p, 16.7);
    for (let i = 0; i < 11; i++) expect(p.next(100, true)).toBe(MAX_BLAST_STEPS);
    expect(p.next(100, true)).toBeLessThan(MAX_BLAST_STEPS);
  });

  it('counts a graphics card that takes its work in bursts: a few quick frames, then a long one', () => {
    // As seen in the app: 17 17 390 17 17 389 ... The quick frames are not the card keeping up.
    const p = createBlastPacer();
    idle(p, 16.7);
    let budget = MAX_BLAST_STEPS;
    for (let i = 0; i < 30; i++) budget = p.next(i % 3 === 2 ? 390 : 17, true);
    expect(budget).toBeLessThan(MAX_BLAST_STEPS / 2);
  });

  it('lets one long frame go', () => {
    const p = createBlastPacer();
    idle(p, 16.7);
    for (let i = 0; i < 200; i++) expect(p.next(i === 50 ? 1000 : 16.7, true)).toBe(MAX_BLAST_STEPS);
  });

  it('brings a slow machine down until its frames are on time, within a second or so of frames', () => {
    const p = createBlastPacer();
    idle(p, 16.7);
    // 0.8 ms a step: 128 steps would take 105 ms; about 17 fit in a 60 Hz frame.
    const budgets = run(p, 40, 0.8);
    const settled = budgets[budgets.length - 1];
    expect(3 + 0.8 * settled).toBeLessThanOrEqual(16.7);
    expect(settled).toBeGreaterThanOrEqual(MIN_BLAST_STEPS);
  });

  it('then holds there, trying for more only now and then', () => {
    const p = createBlastPacer();
    idle(p, 16.7);
    run(p, 40, 0.8);
    const later = run(p, 2000, 0.8);
    // Frames late in those 2,000: only the ones spent trying for more.
    const late = later.filter((b) => 3 + 0.8 * b > 16.7).length;
    expect(late).toBeLessThan(40);
  });

  it('never goes below the least, however slow the machine', () => {
    const p = createBlastPacer();
    idle(p, 16.7);
    const budgets = run(p, 400, 50);
    expect(Math.min(...budgets)).toBe(MIN_BLAST_STEPS);
  });

  it('goes back to the full number when the machine speeds up', () => {
    const p = createBlastPacer();
    idle(p, 16.7);
    run(p, 40, 0.8);
    const budgets = run(p, 20000, 0.03);
    expect(budgets[budgets.length - 1]).toBe(MAX_BLAST_STEPS);
  });

  it('keeps its measure of an unloaded frame when a long frame has no blast steps in it', () => {
    // A burst can land on the frame after the blast's last step. It must not raise what counts as late.
    const p = createBlastPacer();
    idle(p, 16.7);
    for (let i = 0; i < 5; i++) p.next(400, false);
    for (let i = 0; i < 11; i++) p.next(100, true);
    expect(p.next(100, true)).toBeLessThan(MAX_BLAST_STEPS);
  });

  it('does not blame the blast for a late frame that took no blast steps', () => {
    const p = createBlastPacer();
    idle(p, 16.7);
    for (let i = 0; i < 50; i++) expect(p.next(60, false)).toBe(MAX_BLAST_STEPS);
  });

  it('judges by 60 Hz when it has seen no idle frame', () => {
    const p = createBlastPacer();
    for (let i = 0; i < 11; i++) p.next(40, true);
    expect(p.next(40, true)).toBeLessThan(MAX_BLAST_STEPS);
  });

  it('ignores a gap that is not a time', () => {
    const p = createBlastPacer();
    for (const g of [NaN, -5, 0, Infinity]) expect(p.next(g, true)).toBe(MAX_BLAST_STEPS);
  });
});
