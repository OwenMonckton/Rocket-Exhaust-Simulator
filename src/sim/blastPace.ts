// How many solver steps a nuclear pulse engine's simulated blast may take in one frame.
//
// The blast follows the clock: each frame it is asked to catch up with where the clock says its
// gas should be, up to a cap. On a graphics card that cannot do the cap's worth in a frame's time
// the whole page stutters for as long as a blast runs. So the cap is brought down until frames
// arrive on time again. The gas then runs behind the clock, the caption says so, and if it has
// not reached the plate by the next charge the blast is drawn instead (blastFrame.ts). A machine
// that keeps up is left at the full number.
//
// Frames are late by the page's own frames while no blast is stepping, not by a fixed 60 Hz: a
// 30 Hz display, or a browser that hands out frames slowly, is not a slow machine.
import { MAX_BLAST_STEPS } from './blastCycle';

/** The least a frame gets, however slow the machine. */
export const MIN_BLAST_STEPS = 4;

/** Blast frames whose mean time is slower than this are late for a 60 Hz display (16.7 ms), with some slack. */
const SLOW_MS = 21;
/** Nor are they late until they are this many times the page's frame with no blast stepping. */
const OVER_IDLE = 1.3;
/**
 * How many blast frames are reviewed together. A graphics card behind on its work does not make
 * every frame late: it takes a few on time and then holds one for a long while, so frames are
 * judged by their mean over a few, never one by one.
 */
const REVIEW_FRAMES = 6;
/** The most and the least of the steps kept at a cut; between them, in proportion to how late. */
const CUT_MOST = 0.7;
const CUT_LEAST = 0.5;
/** On-time blast frames before trying for more steps; doubled each time the try fails. */
const PROBE_WAIT = 240;
const PROBE_WAIT_MAX = 3600;
/** On-time frames after which a try for more steps is kept. */
const PROBE_FRAMES = 3 * REVIEW_FRAMES;

export interface BlastPacer {
  /**
   * The most blast steps this frame may take. `gapMs` is the real time since the frame before;
   * `stepped` says whether that frame took any blast steps, so whether its time was the blast's.
   * A gap that is not a time above nothing is left out: the caller passes 0 for a frame that
   * says nothing about the machine (the page was hidden).
   */
  next(gapMs: number, stepped: boolean): number;
}

export function createBlastPacer(): BlastPacer {
  let budget = MAX_BLAST_STEPS;
  // The page's frame time with no blast stepping, smoothed; null before any has been seen.
  let idleMs: number | null = null;
  // The blast frames under review.
  let sumMs = 0;
  let frames = 0;
  let lateReviews = 0;
  let onTime = 0;
  let probeWait = PROBE_WAIT;
  // While a try for more steps is being watched: what to go back to.
  let probeFrom: number | null = null;

  return {
    next(gapMs, stepped) {
      if (!Number.isFinite(gapMs) || !(gapMs > 0)) return budget;
      if (!stepped) {
        // A frame far over the rest counts for twice them at most: a card's held work can land on
        // the frame after the blast's last step, and one such must not move what late means. A
        // page the browser holds back has every frame slow, and this follows it within a few.
        const sample = idleMs === null ? gapMs : Math.min(gapMs, 2 * idleMs);
        idleMs = idleMs === null ? sample : 0.9 * idleMs + 0.1 * sample;
        return budget;
      }
      sumMs += gapMs;
      if (++frames < REVIEW_FRAMES) return budget;
      const meanMs = sumMs / frames;
      sumMs = 0;
      frames = 0;
      const lateMs = Math.max(SLOW_MS, OVER_IDLE * (idleMs ?? 0));
      if (meanMs > lateMs) {
        onTime = 0;
        if (probeFrom !== null) {
          // The try for more failed: back to what fitted, and wait longer before the next.
          budget = probeFrom;
          probeFrom = null;
          probeWait = Math.min(PROBE_WAIT_MAX, probeWait * 2);
          lateReviews = 0;
        } else if (++lateReviews >= 2) {
          // Late twice running, so not one long frame: cut, and again at every late review after.
          const keep = Math.min(CUT_MOST, Math.max(CUT_LEAST, lateMs / meanMs));
          budget = Math.max(MIN_BLAST_STEPS, Math.floor(budget * keep));
          lateReviews = 1;
        }
        return budget;
      }
      lateReviews = 0;
      onTime += REVIEW_FRAMES;
      if (probeFrom !== null) {
        if (onTime >= PROBE_FRAMES) {
          probeFrom = null;
          probeWait = PROBE_WAIT;
        }
      } else if (budget < MAX_BLAST_STEPS && onTime >= probeWait) {
        probeFrom = budget;
        budget = Math.min(MAX_BLAST_STEPS, budget + Math.max(1, Math.round(budget * 0.15)));
        onTime = 0;
      }
      return budget;
    },
  };
}
