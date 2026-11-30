import { describe, expect, it } from 'vitest';
import { MIN_SPAN_S, SAMPLE_EVERY_S, createTraceModel, traceCaption, tracePath, traceScale } from './trace';

describe('the record of a run’s thrust', () => {
  it('takes a point a few times a second while the engine runs, and none between', () => {
    const m = createTraceModel();
    m.start('Merlin 1D on Earth');
    m.sample(0, 0);
    m.sample(0.05, 10);
    m.sample(SAMPLE_EVERY_S, 100);
    m.sample(SAMPLE_EVERY_S + 0.01, 110);
    m.sample(2 * SAMPLE_EVERY_S, 200);
    expect(m.current()!.points).toEqual([{ t: 0, thrust: 0 }, { t: SAMPLE_EVERY_S, thrust: 100 }, { t: 2 * SAMPLE_EVERY_S, thrust: 200 }]);
    expect(m.last()).toBeNull();
  });

  it('keeps the run before as the last run when a new one starts, and only one of them', () => {
    const m = createTraceModel();
    m.start('A');
    m.sample(0, 5);
    m.start('B');
    m.sample(0, 7);
    expect(m.last()!.label).toBe('A');
    expect(m.current()!.label).toBe('B');
    m.start('C');
    expect(m.last()!.label).toBe('B');
    // A run that never got a point (a refused start) does not push the last good run out.
    m.start('D');
    expect(m.last()!.label).toBe('B');
    expect(m.current()!.label).toBe('D');
  });

  it('marks where a run failed, once', () => {
    const m = createTraceModel();
    m.start('A');
    m.sample(0, 5);
    m.sample(1, 9);
    m.fail();
    m.sample(2, 0);
    expect(m.current()!.failed).toBe(true);
    expect(m.current()!.points.at(-1)).toEqual({ t: 1, thrust: 9 });
  });

  it('ignores a sample with no run started, or with a figure that is not a number', () => {
    const m = createTraceModel();
    m.sample(0, 5);
    expect(m.current()).toBeNull();
    m.start('A');
    m.sample(0, NaN);
    m.sample(null as never, 5);
    expect(m.current()!.points).toEqual([]);
  });

  it('thins a very long run out instead of growing without end', () => {
    const m = createTraceModel();
    m.start('A');
    for (let i = 0; i < 20000; i++) m.sample(i * SAMPLE_EVERY_S, i);
    const pts = m.current()!.points;
    expect(pts.length).toBeLessThanOrEqual(2400);
    expect(pts[0].t).toBe(0);
    expect(pts.at(-1)!.thrust).toBeGreaterThan(19000);
    for (let i = 1; i < pts.length; i++) expect(pts[i].t).toBeGreaterThan(pts[i - 1].t);
  });
});

describe('the scale both runs are drawn to', () => {
  const run = (label: string, pts: [number, number][]) => ({ label, failed: false, points: pts.map(([t, thrust]) => ({ t, thrust })) });

  it('reaches the higher of the two runs, and the longer, and never less than half a minute', () => {
    expect(traceScale(run('a', [[0, 0], [10, 800]]), null)).toEqual({ maxThrust: 800, maxT: MIN_SPAN_S });
    expect(traceScale(run('a', [[0, 0], [10, 800]]), run('b', [[0, 0], [90, 950]]))).toEqual({ maxThrust: 950, maxT: 90 });
    expect(MIN_SPAN_S).toBe(30);
  });

  it('has something to divide by when nothing has been drawn', () => {
    const s = traceScale(null, null);
    expect(s.maxThrust).toBeGreaterThan(0);
    expect(s.maxT).toBe(MIN_SPAN_S);
    expect(traceScale(run('a', [[0, 0]]), null).maxThrust).toBeGreaterThan(0);
  });

  it('draws a run as a line from the left, zero at the foot and the highest thrust at the top', () => {
    const r = run('a', [[0, 0], [15, 400], [30, 800]]);
    expect(tracePath(r, { maxThrust: 800, maxT: 30 }, 200, 50)).toBe('M0.0 50.0L100.0 25.0L200.0 0.0');
    expect(tracePath(run('a', []), { maxThrust: 800, maxT: 30 }, 200, 50)).toBe('');
    expect(tracePath(null, { maxThrust: 800, maxT: 30 }, 200, 50)).toBe('');
  });
});

describe('the words under the trace', () => {
  const run = (label: string, peak: number) => ({ label, failed: false, points: [{ t: 0, thrust: 0 }, { t: 5, thrust: peak }] });

  it('says what each line is, with its highest thrust', () => {
    expect(traceCaption(null, null)).toBe('Fire the engine to draw its thrust.');
    expect(traceCaption(run('Merlin 1D on Earth', 845000), null)).toBe('This run: up to 845 kN.');
    expect(traceCaption(run('Merlin 1D on Mars', 933000), run('Merlin 1D on Earth', 845000))).toBe('This run: up to 933 kN. Last run, in grey: Merlin 1D on Earth, up to 845 kN.');
    expect(traceCaption(null, run('NSTAR ion thruster on Earth', 0.0929))).toBe('Last run, in grey: NSTAR ion thruster on Earth, up to 92.9 mN.');
  });
});
