// The thrust trace at the head of the test log: the run drawn as a line, thrust against time since
// ignition, with the run before it kept behind in grey so the two can be compared.
import { fmtThrust } from './readouts';

export interface TracePoint {
  /** Seconds since ignition */
  t: number;
  /** N, as the readings column shows it */
  thrust: number;
}

export interface TraceRun {
  /** What ran, and where: "Merlin 1D on Earth" */
  label: string;
  points: TracePoint[];
  /** True once the run has ended in a failure */
  failed: boolean;
}

/** How often a point is taken, seconds: enough to draw the run-up at ignition as a slope. */
export const SAMPLE_EVERY_S = 0.25;
/** The least span of time the strip covers, seconds, so a short burn is not one steep line. */
export const MIN_SPAN_S = 30;
/** The most points a run keeps; a longer run is thinned to every other point. */
const KEEP = 2400;

export interface TraceModel {
  /** Begin a run: the one before becomes the last run, if it drew anything */
  start(label: string): void;
  /** Offer a reading; one is kept every `SAMPLE_EVERY_S` */
  sample(t: number, thrust: number): void;
  /** End the run at a failure: nothing is added after it */
  fail(): void;
  /** Forget both runs: a different engine is on the stand */
  reset(): void;
  current(): TraceRun | null;
  last(): TraceRun | null;
}

export function createTraceModel(): TraceModel {
  let current: TraceRun | null = null;
  let last: TraceRun | null = null;
  // Thinning doubles the spacing, so a long run goes on being sampled evenly.
  let every = SAMPLE_EVERY_S;
  return {
    start(label) {
      if (current && current.points.length > 0) last = current;
      current = { label, points: [], failed: false };
      every = SAMPLE_EVERY_S;
    },
    sample(t, thrust) {
      if (!current || current.failed || typeof t !== 'number' || !Number.isFinite(t) || !Number.isFinite(thrust)) return;
      const pts = current.points;
      // A hair of slack, so a point due exactly now is not lost to rounding.
      if (pts.length > 0 && t - pts[pts.length - 1].t < every - 1e-9) return;
      pts.push({ t, thrust });
      if (pts.length > KEEP) {
        current.points = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1);
        every *= 2;
      }
    },
    fail() {
      if (current) current.failed = true;
    },
    reset() {
      current = null;
      last = null;
      every = SAMPLE_EVERY_S;
    },
    current: () => current,
    last: () => last,
  };
}

export interface TraceScale {
  maxThrust: number;
  maxT: number;
}

const peak = (run: TraceRun | null) => (run ? run.points.reduce((m, p) => Math.max(m, p.thrust), 0) : 0);
const span = (run: TraceRun | null) => (run && run.points.length > 0 ? run.points[run.points.length - 1].t : 0);

/** How many times bigger one run's peak may be than the other's for the two to share a scale. */
const COMPARABLE = 10;

/**
 * True when the last run can be drawn behind this one: there is one, and its peak is within ten
 * times this run's either way. An 80 N thruster after an 845 kN engine would be a flat line
 * under it, and the other way round the old run would be off the strip.
 */
export function lastIsDrawn(current: TraceRun | null, last: TraceRun | null): boolean {
  if (!last) return false;
  const now = peak(current);
  if (!(now > 0)) return true;
  const was = peak(last);
  return was <= now * COMPARABLE && now <= was * COMPARABLE;
}

/** The scale the runs are drawn to: up to the higher of those drawn, along to the longer, and at least half a minute. */
export function traceScale(current: TraceRun | null, last: TraceRun | null): TraceScale {
  const behind = lastIsDrawn(current, last) ? last : null;
  return { maxThrust: Math.max(peak(current), peak(behind)) || 1, maxT: Math.max(MIN_SPAN_S, span(current), span(behind)) };
}

/** A run as an SVG path in a strip `w` by `h`: time from the left, zero thrust at the foot. */
export function tracePath(run: TraceRun | null, scale: TraceScale, w: number, h: number): string {
  if (!run || run.points.length === 0) return '';
  return run.points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${((p.t / scale.maxT) * w).toFixed(1)} ${(h - (p.thrust / scale.maxThrust) * h).toFixed(1)}`)
    .join('');
}

/** What is drawn, in words, with each run's highest thrust: shown under the strip and read out in its place. */
export function traceCaption(current: TraceRun | null, last: TraceRun | null): string {
  const drawn = current && current.points.length > 0;
  const parts: string[] = [];
  if (drawn) parts.push(`This run: up to ${fmtThrust(peak(current))}.`);
  if (last) parts.push(`Last run, ${lastIsDrawn(current, last) ? 'in grey' : 'not drawn at this scale'}: ${last.label}, up to ${fmtThrust(peak(last))}.`);
  return parts.length > 0 ? parts.join(' ') : 'Fire the engine to draw its thrust.';
}

const NS = 'http://www.w3.org/2000/svg';
const H = 56;

export interface Trace extends Pick<TraceModel, 'start' | 'sample' | 'fail' | 'reset'> {}

/** Builds the strip in `box` and keeps it drawn as readings arrive. */
export function createTrace(box: HTMLElement): Trace {
  const model = createTraceModel();
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('preserveAspectRatio', 'none');
  const foot = document.createElementNS(NS, 'path');
  foot.setAttribute('class', 'foot');
  const lastLine = document.createElementNS(NS, 'path');
  lastLine.setAttribute('class', 'last');
  const line = document.createElementNS(NS, 'path');
  line.setAttribute('class', 'now');
  const mark = document.createElementNS(NS, 'circle');
  mark.setAttribute('class', 'failed');
  mark.setAttribute('r', '3.5');
  svg.append(foot, lastLine, line, mark);
  const top = document.createElement('span');
  top.className = 'trace-top';
  top.setAttribute('aria-hidden', 'true');
  const caption = document.createElement('p');
  caption.className = 'trace-caption';
  box.append(svg, top, caption);

  const draw = () => {
    const w = Math.max(1, svg.clientWidth);
    svg.setAttribute('viewBox', `0 0 ${w} ${H}`);
    const [current, last] = [model.current(), model.last()];
    const scale = traceScale(current, last);
    // A little headroom, so the highest point is not drawn on the strip's edge.
    const inner = H - 6;
    const shift = (d: string) => d;
    foot.setAttribute('d', `M0 ${H - 0.5}H${w}`);
    line.setAttribute('d', shift(tracePath(current, scale, w, inner)));
    lastLine.setAttribute('d', shift(tracePath(lastIsDrawn(current, last) ? last : null, scale, w, inner)));
    line.setAttribute('transform', 'translate(0 6)');
    lastLine.setAttribute('transform', 'translate(0 6)');
    const end = current?.failed ? current.points[current.points.length - 1] : undefined;
    mark.style.display = end ? '' : 'none';
    if (end) {
      mark.setAttribute('cx', ((end.t / scale.maxT) * w).toFixed(1));
      mark.setAttribute('cy', (6 + inner - (end.thrust / scale.maxThrust) * inner).toFixed(1));
    }
    const drawn = (current?.points.length ?? 0) > 0 || last !== null;
    const topText = drawn ? fmtThrust(scale.maxThrust) : '';
    if (top.textContent !== topText) top.textContent = topText;
    const text = traceCaption(current, last);
    if (caption.textContent !== text) caption.textContent = text;
  };
  draw();
  new ResizeObserver(draw).observe(svg);

  return {
    start(label) {
      model.start(label);
      draw();
    },
    sample(t, thrust) {
      const before = model.current()?.points.length ?? 0;
      model.sample(t, thrust);
      if ((model.current()?.points.length ?? 0) !== before) draw();
    },
    fail() {
      model.fail();
      draw();
    },
    reset() {
      model.reset();
      draw();
    },
  };
}
