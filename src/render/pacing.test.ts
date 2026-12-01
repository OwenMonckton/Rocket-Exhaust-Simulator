import { describe, expect, it } from 'vitest';
import { STEPS_PER_FRAME } from './fluidSim';
import { IDLE_STEPS, MIN_STEPS, QUIET_STEPS, SETTLED_STEPS, createPacer } from './pacing';

/** Run frames through a pacer on a pretend machine: each solver step costs `msPerStep`, the rest of a frame `baseMs`, on a display that shows a frame every `periodMs`. */
function machine(msPerStep: number, { baseMs = 3, periodMs = 16.7, lit = true } = {}) {
  const pacer = createPacer();
  let interval = periodMs;
  const taken: number[] = [];
  const intervals: number[] = [];
  let frame = 0;
  /** With no key, something changes every frame, so nothing is eased off for being settled. */
  const run = (frames: number, key?: string) => {
    for (let i = 0; i < frames; i++) {
      const steps = pacer.next({ intervalMs: interval, key: key ?? `changing ${frame++}`, lit });
      taken.push(steps);
      // A frame that overruns the display's period is shown at the next one it can make.
      interval = Math.max(1, Math.ceil((baseMs + steps * msPerStep) / periodMs - 1e-9)) * periodMs;
      intervals.push(interval);
    }
  };
  return { run, taken, intervals };
}
const last = (a: number[], n: number) => a.slice(-n);
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

describe('how many solver steps a frame gets', () => {
  it('is the full number on a machine that keeps up, from the first frame', () => {
    const m = machine(0.1);
    m.run(400);
    expect(new Set(m.taken)).toEqual(new Set([STEPS_PER_FRAME]));
  });

  it('comes down on a slow machine until frames arrive on time, and stays there', () => {
    // 2.2 ms a step: the full 32 would take 73 ms, four or five frames of a 60 Hz display.
    const m = machine(2.2);
    m.run(1500);
    const steps = last(m.taken, 300);
    // Six steps fit in a frame (3 + 6 x 2.2 = 16.2 ms); seven do not.
    expect(Math.max(...steps)).toBeLessThanOrEqual(7);
    expect(mean(steps)).toBeGreaterThan(4.5);
    // Nearly every frame is on time: only the odd one, when it tries for a step more.
    const late = last(m.intervals, 300).filter((ms) => ms > 17).length;
    expect(late).toBeLessThanOrEqual(6);
  });

  it('gets there quickly: within two seconds of frames', () => {
    const m = machine(2.2);
    m.run(120);
    expect(m.taken[m.taken.length - 1]).toBeLessThanOrEqual(8);
  });

  it('never goes below the least that keeps the gas moving', () => {
    const m = machine(30);
    m.run(600);
    expect(Math.min(...m.taken)).toBe(MIN_STEPS);
    expect(m.taken[m.taken.length - 1]).toBe(MIN_STEPS);
  });

  it('is not thrown by one long frame, such as a tab coming back into view', () => {
    const pacer = createPacer();
    for (let i = 0; i < 100; i++) pacer.next({ intervalMs: 16.7, key: 'a', lit: true });
    pacer.next({ intervalMs: 4000, key: 'a', lit: true });
    pacer.next({ intervalMs: 60, key: 'a', lit: true });
    for (let i = 0; i < 40; i++) expect(pacer.next({ intervalMs: 16.7, key: 'a', lit: true })).toBe(STEPS_PER_FRAME);
  });

  it('leaves a fast display alone while its frames come inside a 60 Hz beat', () => {
    // 144 Hz, 0.2 ms a step: the full 32 take 9.4 ms, two of its beats but well inside 16.7 ms.
    const m = machine(0.2, { periodMs: 6.94 });
    m.run(600);
    expect(new Set(m.taken)).toEqual(new Set([STEPS_PER_FRAME]));
  });

  it('climbs back when the machine frees up', () => {
    const pacer = createPacer();
    let steps = STEPS_PER_FRAME;
    for (let i = 0; i < 600; i++) steps = pacer.next({ intervalMs: 3 + steps * 2.2 > 16.7 ? 33.4 : 16.7, key: `a${i}`, lit: true });
    expect(steps).toBeLessThan(10);
    for (let i = 0; i < 6000; i++) steps = pacer.next({ intervalMs: 16.7, key: `b${i}`, lit: true });
    expect(steps).toBe(STEPS_PER_FRAME);
  });
});

describe('easing off once nothing is changing', () => {
  const framesToQuiet = Math.ceil(QUIET_STEPS / STEPS_PER_FRAME);

  it('keeps the full number while the gas is still settling', () => {
    const m = machine(0.1);
    m.run(framesToQuiet - 1, 'a');
    expect(Math.min(...m.taken)).toBe(STEPS_PER_FRAME);
  });

  it('eases down to a third for a settled plume, gradually', () => {
    const m = machine(0.1);
    m.run(framesToQuiet + 2000, 'a');
    expect(m.taken[m.taken.length - 1]).toBe(SETTLED_STEPS);
    expect(SETTLED_STEPS).toBe(Math.round(STEPS_PER_FRAME / 3));
    for (let i = 1; i < m.taken.length; i++) expect(Math.abs(m.taken[i] - m.taken[i - 1])).toBeLessThanOrEqual(1);
  });

  it('goes back to full at once when anything changes', () => {
    const m = machine(0.1);
    m.run(framesToQuiet + 2000, 'a');
    m.run(1, 'b');
    expect(m.taken[m.taken.length - 1]).toBe(STEPS_PER_FRAME);
  });

  it('drops to next to nothing for an unlit engine in still air', () => {
    const m = machine(0.1, { lit: false });
    m.run(framesToQuiet + 4000, 'a');
    expect(m.taken[m.taken.length - 1]).toBe(IDLE_STEPS);
    expect(IDLE_STEPS).toBeLessThanOrEqual(4);
    expect(MIN_STEPS).toBeLessThanOrEqual(IDLE_STEPS);
  });

  it('counts settling in solver steps, so a slow machine waits as long in gas time as a fast one', () => {
    const m = machine(2.2);
    m.run(framesToQuiet + 200, 'a');
    // About six steps a frame: nowhere near QUIET_STEPS yet, so not eased.
    expect(m.taken.reduce((s, v) => s + v, 0)).toBeLessThan(QUIET_STEPS);
    expect(mean(last(m.taken, 100))).toBeGreaterThan(4.5);
  });
});
