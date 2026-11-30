// The readings as one sentence for a screen reader, and when to say it. The figures on the page
// change many times a second while an engine runs up or climbs, far too often to read out, so the
// sentence is said once a change has held still, and now and then through a long one.

export interface SpokenParts {
  /** What the figures are: a forecast, live readings, a run-up */
  run: string;
  /** Thrust with its unit, or nothing when there are no figures */
  thrust: string;
  isp: string;
  /** The gauges showing, each as a whole percentage of its limit */
  gauges: { label: string; pct: number }[];
  /** The warning under the gauges, if any */
  notes: string;
}

export function spokenLine({ run, thrust, isp, gauges, notes }: SpokenParts): string {
  const parts: string[] = [];
  if (thrust) {
    if (run) parts.push(`${run}.`);
    parts.push(`Thrust ${thrust}.`);
    if (isp) parts.push(`Efficiency ${isp}.`);
    if (gauges.length) parts.push(`${gauges.map((g) => `${g.label} ${g.pct}%`).join(', ')}.`);
  }
  if (notes) parts.push(notes);
  return parts.join(' ');
}

/**
 * Give it the sentence every frame, with the time in milliseconds; it hands the sentence back on
 * the frame it should be said, and null otherwise. What is on the page when it opens is not said.
 */
export function createSpeaker(settleMs = 1200, longestMs = 6000): (line: string, nowMs: number) => string | null {
  let said: string | null = null;
  let pending = '';
  let pendingSince = 0;
  let changingSince: number | null = null;
  return (line, now) => {
    if (said === null) said = line;
    if (line === said) {
      changingSince = null;
      pending = line;
      return null;
    }
    if (line !== pending) {
      pending = line;
      pendingSince = now;
    }
    if (changingSince === null) changingSince = now;
    if (now - pendingSince < settleMs && now - changingSince < longestMs) return null;
    said = line;
    changingSince = null;
    return line || null;
  };
}
