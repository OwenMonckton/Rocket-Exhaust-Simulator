// The fission fragment rocket's exhaust as it is: single fragments on the paths the sums give them.
//
// Paths are worked out a few each frame (src/physics/fragmentPaths.ts) and kept as points seen
// from the side. The first twelve hundred are shown, each speck running along its own path at the
// picture's slowed speed and setting off again every few seconds. Every fragment followed is counted,
// shown or not, so the tally under the picture settles as it runs.

import {
  FRAGMENT_KINDS, followFragment, fragmentSpeed, sampleFissions, studyFragmentEngine,
  type FragmentEngine, type FragmentPath,
} from '../physics/fragmentPaths';

/** How many paths are kept for showing. */
export const SPECK_PATHS = 1200;
/** How many fragments are followed for the tally before the counting stops. */
export const SPECK_COUNT_CAP = 20000;
/** The study's engine is this wide, m: the size the layout's figures are for. */
const STUDY_DIAMETER_M = 5.7;
/** How much of a path is kept for showing, in engine diameters: a fragment still circling after that fades out. */
const SHOWN_DIAMETERS = 7;
/**
 * Every speck sets off again this often, s, however long or short its path. Were each to start
 * again as soon as it ended, the short paths (into a wall) would be shown starting several times
 * as often as the long ones (out of the bore), and the picture would misstate how often each happens.
 */
const PERIOD_S = 4;
/** A path too long for that waits this long after it ends before it sets off again, s. */
const PAUSE_S = 0.4;

export interface SpeckPath {
  heavy: boolean;
  fate: FragmentPath['fate'];
  /** x along the axis, y across it as seen from the side, and the distance gone so far, m: three numbers a point */
  pts: Float32Array;
  lengthM: number;
}

export interface SpeckPool {
  diameterM: number;
  engine: FragmentEngine;
  paths: SpeckPath[];
  /** Fragments followed so far, and how many of them left by the bore */
  followed: number;
  out: number;
  /** How many fissions have been made: each has its own seed, so the paths do not depend on how many are asked for at a time */
  fissions: number;
}

/** An empty pool for an engine `diameterM` across: the study's layout at that size. */
export function createSpeckPool(diameterM: number): SpeckPool {
  return { diameterM, engine: studyFragmentEngine({ scale: diameterM / STUDY_DIAMETER_M }), paths: [], followed: 0, out: 0, fissions: 0 };
}

/** A turn about the axis for path number `n`, radians: spread evenly, and the same every time. */
const turnOf = (n: number) => 2 * Math.PI * ((n * 0.6180339887498949) % 1);

/**
 * Follows the fragments of `fissions` more fissions, counting each and keeping its path while
 * there is room. Returns false once the tally has reached its limit and there is no more to do.
 */
export function growSpeckPool(pool: SpeckPool, fissions: number): boolean {
  if (pool.followed >= SPECK_COUNT_CAP) return false;
  const k = pool.diameterM / STUDY_DIAMETER_M;
  const starts = [];
  for (let i = 0; i < fissions; i++) starts.push(...sampleFissions(pool.engine, 1, ++pool.fissions));
  for (const f of starts) {
    if (pool.followed >= SPECK_COUNT_CAP) break;
    const keep = pool.paths.length < SPECK_PATHS;
    const p = followFragment(pool.engine, f.kind, f.start, f.dir, { maxPathM: 300 * k, stepM: 0.025 * k, record: keep });
    pool.followed++;
    if (p.fate === 'out') pool.out++;
    if (!keep || !p.path) continue;
    // Round the axis every place is the same, so each path is turned about it by its own angle:
    // seen from the side, the fragments then start all across the dust, not in one plane.
    const turn = turnOf(pool.paths.length);
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const src = p.path;
    const most = SHOWN_DIAMETERS * pool.diameterM;
    const pts: number[] = [];
    let gone = 0;
    for (let i = 0; i < src.length; i += 3) {
      if (i > 0) gone += Math.hypot(src[i] - src[i - 3], src[i + 1] - src[i - 2], src[i + 2] - src[i - 1]);
      pts.push(src[i], src[i + 1] * cos - src[i + 2] * sin, gone);
      if (gone > most) break;
    }
    pool.paths.push({ heavy: f.kind === FRAGMENT_KINDS[1], fate: gone > most ? 'circling' : p.fate, pts: new Float32Array(pts), lengthM: pts[pts.length - 1] });
  }
  return pool.followed < SPECK_COUNT_CAP;
}

/** Where a speck is when it has gone `distM` along its path: x and y in metres, or nothing off either end. */
export function speckAt(path: SpeckPath, distM: number): [number, number] | null {
  const { pts } = path;
  if (distM < 0 || distM > path.lengthM) return null;
  // Points are evenly spaced nearly everywhere, so the guess is close and the walk short.
  const n = pts.length / 3;
  let i = Math.min(n - 2, Math.max(0, Math.floor((distM / (path.lengthM || 1)) * (n - 1))));
  while (i > 0 && pts[3 * i + 2] > distM) i--;
  while (i < n - 2 && pts[3 * i + 5] < distM) i++;
  const a = 3 * i, b = a + 3;
  const span = pts[b + 2] - pts[a + 2];
  const t = span > 0 ? Math.min(1, Math.max(0, (distM - pts[a + 2]) / span)) : 0;
  return [pts[a] + t * (pts[b] - pts[a]), pts[a + 1] + t * (pts[b + 1] - pts[a + 1])];
}

const HEAVY_SHARE = fragmentSpeed(FRAGMENT_KINDS[1]) / fragmentSpeed(FRAGMENT_KINDS[0]);

/**
 * How far along its path speck number `index` is at `timeS`, m, at `speedMps` on the picture for
 * a light fragment. Past the path's end it goes on counting until its time to start again.
 */
export function speckDistance(path: SpeckPath, index: number, timeS: number, speedMps: number): number {
  const speed = speedMps * (path.heavy ? HEAVY_SHARE : 1);
  const period = Math.max(PERIOD_S, path.lengthM / speed + PAUSE_S);
  const offset = ((index * 0.7548776662466927) % 1) * period;
  return (((timeS + offset) % period) + period) % period * speed;
}

/** How fast a light fragment moves on the picture, engine metres a second: across the engine in a second. */
export function showSpeed(diameterM: number): number {
  return diameterM;
}

/** How many times slower than life that is. */
export function speckSlowdown(diameterM: number): number {
  return fragmentSpeed(FRAGMENT_KINDS[0]) / showSpeed(diameterM);
}

/** The line under the picture, a sentence at a time: in fewer words when `short`, for a picture with little height. */
export function speckCaption(pool: SpeckPool, short = false): string[] {
  const n = (v: number) => v.toLocaleString('en-GB');
  const share = pool.followed > 0 ? ((100 * pool.out) / pool.followed).toFixed(1) : '';
  const tally = pool.followed === 0
    ? 'Following sample fragments.'
    : short
      ? `${n(pool.out)} of ${n(pool.followed)} fragments got out (${share}%).`
      : `${n(pool.out)} of ${n(pool.followed)} sample fragments have got out (${share}%).`;
  const millions = speckSlowdown(pool.diameterM) / 1e6;
  return [
    tally,
    `Real paths, slowed ${millions >= 10 ? millions.toFixed(0) : millions.toFixed(1)} million times.`,
    short ? 'Thrust shown assumes far more get out.' : 'The thrust shown is the study\u2019s first figure, which assumed far more get out.',
  ];
}

/** Lays sentences out in lines no wider than `maxWidth`: whole sentences to a line where they fit, a long one broken between words. */
export function wrapSentences(sentences: string[], maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = '';
  const put = (piece: string) => {
    if (line && measure(`${line} ${piece}`) <= maxWidth) line = `${line} ${piece}`;
    else {
      if (line) lines.push(line);
      line = piece;
    }
  };
  for (const sentence of sentences) {
    if (measure(sentence) <= maxWidth) put(sentence);
    else {
      // Too long for a line of its own: it starts a fresh line and is broken between words.
      if (line) lines.push(line);
      line = '';
      for (const word of sentence.split(' ')) put(word);
      lines.push(line);
      line = '';
    }
  }
  if (line) lines.push(line);
  return lines;
}
