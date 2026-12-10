// One pulse of a magnetic pulse engine: the pellet's plasma and the coils' field worked out
// together on the GPU, on the blast's grid and with the blast's gas solver at its core.
//
// The field is kept as one number a cell, psi, the flux through the circle on which the cell
// lies (B along the axis is (1/r) dpsi/dr, B outward is -(1/r) dpsi/dx). Three rules move it:
//   - plasma carries psi with it (the field is frozen into it);
//   - where there is no plasma there is no current, so psi settles to the current-free rule
//     (plasmaInputs.ts, `relaxStencil`), solved after every step by red-black over-relaxation;
//   - the hoops hold the psi they started with, their currents rising to do so;
//   - the grid's edges follow the hoops' currents, as open space would (plasmaEdges.ts).
// Where psi departs from the current-free rule there is a current round the axis, and the field
// pushes on it. That push goes on the plasma, in proportion to how much of a cell is the
// pellet's own material, and is measured where it lands on the engine: on the hoops and, as
// pressure, on the end of the ship.
//
// In the solver's units the magnetic constant is 1.
import { HEAVY_FROM, HEAVY_FULL, SQUEEZE_FILL_MAX, nozzleLine } from './fieldPush';
import { EDGE_BLOCK, EDGE_EASE, blockCurrents, edgeModel, edgeShift, type EdgeModel } from './plasmaEdges';
import { ALFVEN_CAP, fastSpeed } from './plasmaInputs';
import type { PlasmaCells } from './plasmaInputs';
import { GLSL_FLUX, GLSL_STATE, VERT } from './fluidSim';
import { PLASMA_NX, PLASMA_NY } from './plasmaSize';

export { ALFVEN_CAP, fastSpeed };

/** The share of the largest step a cell could take that each step does take, as the blast's. */
export const PLASMA_CFL = 0.45;
/** The pellet material's share of a cell's density over which a cell goes from empty space to plasma. */
export const PLASMA_FROM = 0.02;
export const PLASMA_FULL = 0.2;

/** The field solve a new solver starts with: sweeps after each step and the over-relaxation factor. */
export const PLASMA_FIELD_SOLVE = { kind: 'sor' as const, sweeps: 8, omega: 1.9 };

/** The slowest the fastest signal is ever taken to be, as the blast's. */
const SLOWEST = 0.02;

/** The time step for a grid cell and the fastest signal last seen. */
export function plasmaStep(cell: number, maxFast: number): number {
  const fast = Number.isFinite(maxFast) ? Math.max(SLOWEST, maxFast) : SLOWEST;
  return (PLASMA_CFL * cell) / (1.25 * fast);
}

/** How much of a cell counts as plasma, from the pellet material's share of its density. */
export function plasmaShare(materialShare: number): number {
  const t = Math.min(1, Math.max(0, (materialShare - PLASMA_FROM) / (PLASMA_FULL - PLASMA_FROM)));
  return t * t * (3 - 2 * t);
}

export interface PlasmaSetup {
  gamma: number; span: number; upstream: number; shipCols: number; shipRows: number; maxFast: number;
  /**
   * 'open' (the default): the field is settled onto the grid before the pulse starts and the
   * grid's edges then follow the currents on it. 'held': the edges keep the psi they are given
   * and nothing is settled, for measuring the field solve by itself.
   */
  edges?: 'open' | 'held';
  /**
   * What the grid's cross-check of the push adds up. 'applied' (the default): the field's push
   * as the plasma was given it, scaled back in thin plasma. 'whole': the field's whole push on
   * every cell that is not a hoop's, scaled back or not, which is what the hoops feel the other
   * end of. The plasma moves the same either way; only the total differs. For measuring.
   */
  gridPush?: 'applied' | 'whole';
  /**
   * 'solved' (the default): the plasma carries the field and empty space settles round it.
   * 'fixed': the field stays as it is given (the loop formula's) and pushes on the plasma as a
   * pressure, strengthened at each station by the squeeze rule (fieldPush.ts). Nothing is
   * settled and the edges do nothing. The push on the ship is then the grid's total (`gridNs`,
   * the equal and opposite of what the plasma was given) and the ship's face; `hoopsNs` and
   * the hoops' current read nothing.
   */
  field?: 'solved' | 'fixed';
  /**
   * With the field fixed, what the speed cap's extra weight slows. 'field' (the default, and
   * what every figure recorded on 8 December 2026 was measured with): the field's push only.
   * 'all' (an experiment of 9 December 2026, heldPushOf in fieldPush.ts): the gas's own pressure
   * push as well, and only by the share of the cell the field is in. It stops the hot ball
   * where the default does not, and breaks down on a whole engine's pulse.
   */
  weight?: 'field' | 'all';
}

/** Sweeps of the field solve in each round of settling the starting field onto the grid, and the rounds. */
const SETTLE_SWEEPS = 150;
const SETTLE_ROUNDS = 3;

/**
 * Solver units. The running push on the hoops, on the ship's aft face, and the field's push on
 * the plasma summed over the grid (a cross-check: with nothing lost it equals the hoops');
 * the hoops' summed current now, and the most it has been at any reading.
 */
export interface PushReading { hoopsNs: number; shipNs: number; gridNs: number; hoopCurrent: number; peakHoopCurrent: number; stamp: number }

export interface PlasmaSim {
  readonly texture: WebGLTexture;        // density, momentum (x, r), energy
  readonly scalarTexture: WebGLTexture;  // R: the pellet's material; G: running pressure x time; B: running axial force x time
  readonly psiTexture: WebGLTexture;     // R: psi; G: -1 on a hoop, else how far the cell is empty space (0 to 1)
  readonly time: number;
  readonly lastSteps: number;
  /**
   * How the empty space's field is solved after each step. Only over-relaxation is built:
   * 'multigrid' is taken as 'sor'. `omega` is the over-relaxation factor, 1 to 2.
   */
  fieldSolve: { kind: 'sor' | 'multigrid'; sweeps: number; omega?: number };
  start(cells: PlasmaCells, setup: PlasmaSetup): void;
  /** Step until `time` reaches `until` or `maxSteps` have been taken, whichever is first. */
  advance(until: number, maxSteps: number): void;
  /** Sweeps of the field solve alone, the plasma standing still: for measuring it. */
  relax(sweeps: number): void;
  /**
   * What settling the last pulse's starting field found: the hoops' summed current on the grid
   * as a share of the loop formula's before it was put right (a round wire is made of square
   * cells). Null with held edges or no hoops.
   */
  readonly settledFrom: number | null;
  /** As the blast's `readPlate`: asks without waiting, returns the latest reading that has come back. */
  readPush(stamp: number, ask: boolean): PushReading | null;
  /** Still thin gas, no field, time zero. */
  clear(ambient: { density: number; pressure: number }, gamma: number): void;
}

const BLOCK = EDGE_BLOCK;

// What every shader here shares: the ship's cells, which cells are plasma, the current-free
// rule's weights (the same expression as `relaxStencil`), and the field squared at a cell.
const GLSL_PLASMA = `uniform ivec2 uShip;        // the ship's end: columns forward of it, rows inside its radius
uniform ivec2 uGrid;
uniform float uDx;

const float PLASMA_FROM = ${PLASMA_FROM};
const float PLASMA_FULL = ${PLASMA_FULL};
// The gas a field moves is made heavier by B² over this: ALFVEN_CAP squared (plasmaInputs.ts).
const float CAP2 = ${(ALFVEN_CAP * ALFVEN_CAP).toFixed(1)};

bool solid(ivec2 c) {
  return c.x < uShip.x && c.y < uShip.y;
}

bool onEdge(ivec2 c) {
  return c.x == 0 || c.x == uGrid.x - 1 || c.y == uGrid.y - 1;
}

float plasmaShare(float materialShare) {
  return smoothstep(PLASMA_FROM, PLASMA_FULL, materialShare);
}

// As relaxStencil in plasmaInputs.ts: up, down, and the cell's own weight.
vec3 stencil(int j) {
  float fj = float(j);
  float up = (fj + 0.5) / (fj + 1.0);
  float down = j > 0 ? (fj + 0.5) / fj : 0.0;
  return vec3(up, down, 2.0 + up + (j > 0 ? down : 4.0));
}

// psi at a cell. Across the centreline it is the mirror image; beyond every other edge, the edge's.
float psiOf(sampler2D tex, ivec2 c) {
  if (c.y < 0) c.y = -1 - c.y;
  return texelFetch(tex, clamp(c, ivec2(0), uGrid - 1), 0).x;
}

float radiusOf(int j) {
  return (float(j < 0 ? -1 - j : j) + 0.5) * uDx;
}

// The current-free rule's left side at a cell: nothing where the field is as empty space has it.
float ruleOf(sampler2D tex, ivec2 c) {
  vec3 st = stencil(c.y);
  return (psiOf(tex, c + ivec2(-1, 0)) + psiOf(tex, c + ivec2(1, 0)) + st.x * psiOf(tex, c + ivec2(0, 1))
          + st.y * psiOf(tex, c + ivec2(0, -1)) - st.z * psiOf(tex, c)) / (uDx * uDx);
}

vec2 slopeOf(sampler2D tex, ivec2 c) {
  return vec2(psiOf(tex, c + ivec2(1, 0)) - psiOf(tex, c + ivec2(-1, 0)),
              psiOf(tex, c + ivec2(0, 1)) - psiOf(tex, c + ivec2(0, -1))) / (2.0 * uDx);
}
`;

export const PLASMA_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D uPrev;    // gas state at the start of the time step
uniform sampler2D uCur;     // gas state this stage advances
uniform sampler2D uPrevS;   // the pellet's material and the running totals, same two roles
uniform sampler2D uCurS;
uniform sampler2D uPrevP;   // psi, same two roles
uniform sampler2D uCurP;
uniform int uStage;
uniform int uWeightAll;    // 1: the cap's weight slows the gas's own pressure push too (heldPushOf)
uniform int uFixed;        // 1: the field is not solved; it pushes as a pressure (fieldPush.ts)
uniform sampler2D uSqueeze; // each column's squeeze squared, one row
uniform int uWholePush;    // 1: the grid's total takes the field's whole push, not what the plasma was given
uniform float uDt;
uniform float uGamma;
uniform vec2 uAmb;          // density, pressure

layout(location = 0) out vec4 outU;
layout(location = 1) out vec4 outS;
layout(location = 2) out vec4 outP;

${GLSL_STATE}
${GLSL_PLASMA}
vec4 ambient() {
  return vec4(uAmb.x, 0.0, 0.0, uAmb.y);
}

ivec2 home(ivec2 c) {
  if (c.y < 0) c.y = -1 - c.y;
  return clamp(c, ivec2(0), uGrid - 1);
}

// Primitive state of a cell, including the cells just outside the grid, and how much of it is
// the pellet's own material (0 = the thin gas standing in for the vacuum, 1 = pellet).
vec4 cell(ivec2 c, out float frac) {
  bool mirrored = c.y < 0;
  ivec2 h = home(c);
  vec4 w = toPrim(texelFetch(uCur, h, 0));
  frac = clamp(texelFetch(uCurS, h, 0).x / w.x, 0.0, 1.0);
  if (mirrored) w.z = -w.z;
  return w;
}

vec4 flipX(vec4 w) {
  return vec4(w.x, -w.y, w.z, w.w);
}

vec4 flipR(vec4 w) {
  return vec4(w.x, w.y, -w.z, w.w);
}

${GLSL_FLUX}
// The field's part in a cell's fastest signal, before the density divides it: the field
// squared, counted only as far as the cell is plasma. Empty space carries no waves here.
// across and outward are psi's differences over two cells along the axis and out from it.
float fieldOf(float frac, float across, float outward, float r) {
  return plasmaShare(frac) * (across * across + outward * outward) / (4.0 * uDx * uDx * r * r);
}

// The field squared at a cell, from psi's differences over two cells, whatever the cell holds.
float rawOf(float across, float outward, float r) {
  return (across * across + outward * outward) / (4.0 * uDx * uDx * r * r);
}

// As heavyShare in fieldPush.ts.
float heavyOf(float pellet, float pressure) {
  return smoothstep(${HEAVY_FROM.toFixed(1)}, ${HEAVY_FULL.toFixed(1)}, pellet / max(2.0 * pressure / CAP2, 1e-12));
}

// The flux code's Riemann solver with the field in its wave speeds: a twin of riemann() in
// fluidSim.ts, which has only the speed of sound. bL and bR are fieldOf() either side.
vec4 riemannB(vec4 L, vec4 R, float bL, float bR) {
  float aL = sqrt(uGamma * L.w / L.x + bL / (L.x + bL / CAP2));
  float aR = sqrt(uGamma * R.w / R.x + bR / (R.x + bR / CAP2));
  float sL = min(L.y - aL, R.y - aR);
  float sR = max(L.y + aL, R.y + aR);
  vec4 UL = toCons(L);
  vec4 UR = toCons(R);
  vec4 FL = vec4(UL.y, UL.y * L.y + L.w, UL.z * L.y, (UL.w + L.w) * L.y);
  vec4 FR = vec4(UR.y, UR.y * R.y + R.w, UR.z * R.y, (UR.w + R.w) * R.y);
  if (sL >= 0.0) return FL;
  if (sR <= 0.0) return FR;
  vec4 smeared = (sR * FL - sL * FR + sL * sR * (UR - UL)) / (sR - sL);
  float mL = L.x * (sL - L.y);
  float mR = R.x * (sR - R.y);
  float sM = (R.w - L.w + mL * L.y - mR * R.y) / (mL - mR);
  vec4 sharp;
  if (sM >= 0.0) {
    vec4 Us = (mL / (sL - sM)) * vec4(1.0, sM, L.z, UL.w / L.x + (sM - L.y) * (sM + L.w / mL));
    sharp = FL + sL * (Us - UL);
  } else {
    vec4 Us = (mR / (sR - sM)) * vec4(1.0, sM, R.z, UR.w / R.x + (sM - R.y) * (sM + R.w / mR));
    sharp = FR + sR * (Us - UR);
  }
  float jump = abs(R.w - L.w) / min(L.w, R.w);
  return mix(sharp, smeared, smoothstep(0.5, 2.5, jump));
}

vec4 faceFluxB(vec4 a, vec4 b, vec4 c, vec4 d, float fa, float fb, float fc, float fd, float bb, float bc, out float materialFlux) {
  vec4 L = floorState(b + 0.5 * limited(b - a, c - b));
  vec4 R = floorState(c - 0.5 * limited(c - b, d - c));
  vec4 F = riemannB(L, R, bb, bc);
  float fracL = fb + 0.5 * limited1(fb - fa, fc - fb);
  float fracR = fc - 0.5 * limited1(fc - fb, fd - fc);
  materialFlux = F.x * (F.x > 0.0 ? fracL : fracR);
  return F;
}

// How fast psi changes along one direction for gas moving at speed u: the upwind side's
// limited values at the cell's two faces. m2..p2 are psi at the cell and two either side.
float carried(float u, float m2, float m1, float p0, float p1, float p2) {
  float here = limited1(p0 - m1, p1 - p0);
  if (u > 0.0) return (p0 + 0.5 * here) - (m1 + 0.5 * limited1(m1 - m2, p0 - m1));
  return (p1 - 0.5 * limited1(p1 - p0, p2 - p1)) - (p0 - 0.5 * here);
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 field = texelFetch(uCurP, c, 0).xy;
  bool held = field.y < -0.5;
  bool edge = onEdge(c);
  // The ship's cells are not simulated: they hold the still gas, and every neighbour reads
  // mirror images in place of them. The field passes through them as through empty space.
  if (solid(c)) {
    outU = toCons(ambient());
    outS = vec4(0.0);
    outP = vec4(field.x, held ? -1.0 : (edge ? 0.0 : 1.0), 0.0, 1.0);
    return;
  }
  float f0, fxm2, fxm1, fxp1, fxp2, fym2, fym1, fyp1, fyp2;
  vec4 w0 = cell(c, f0);
  vec4 xm2 = cell(c + ivec2(-2, 0), fxm2);
  vec4 xm1 = cell(c + ivec2(-1, 0), fxm1);
  vec4 xp1 = cell(c + ivec2(1, 0), fxp1);
  vec4 xp2 = cell(c + ivec2(2, 0), fxp2);
  vec4 ym2 = cell(c + ivec2(0, -2), fym2);
  vec4 ym1 = cell(c + ivec2(0, -1), fym1);
  vec4 yp1 = cell(c + ivec2(0, 1), fyp1);
  vec4 yp2 = cell(c + ivec2(0, 2), fyp2);

  // psi at the cell and the twelve round it, fetched once for everything below.
  float p0 = field.x;
  float pxm2 = psiOf(uCurP, c + ivec2(-2, 0));
  float pxm1 = psiOf(uCurP, c + ivec2(-1, 0));
  float pxp1 = psiOf(uCurP, c + ivec2(1, 0));
  float pxp2 = psiOf(uCurP, c + ivec2(2, 0));
  float pym2 = psiOf(uCurP, c + ivec2(0, -2));
  float pym1 = psiOf(uCurP, c + ivec2(0, -1));
  float pyp1 = psiOf(uCurP, c + ivec2(0, 1));
  float pyp2 = psiOf(uCurP, c + ivec2(0, 2));
  float pmm = psiOf(uCurP, c + ivec2(-1, -1));
  float pmp = psiOf(uCurP, c + ivec2(-1, 1));
  float ppm = psiOf(uCurP, c + ivec2(1, -1));
  float ppp = psiOf(uCurP, c + ivec2(1, 1));
  float rB = float(c.y) * uDx;
  float rT = rB + uDx;
  float rC = rB + 0.5 * uDx;
  float b0 = fieldOf(f0, pxp1 - pxm1, pyp1 - pym1, rC);
  float bxm1 = fieldOf(fxm1, p0 - pxm2, pmp - pmm, rC);
  float bxp1 = fieldOf(fxp1, pxp2 - p0, ppp - ppm, rC);
  float bym1 = fieldOf(fym1, ppm - pmm, p0 - pym2, radiusOf(c.y - 1));
  float byp1 = fieldOf(fyp1, ppp - pmp, pyp2 - p0, radiusOf(c.y + 1));

  if (solid(home(c + ivec2(-1, 0)))) { xm1 = flipX(w0); fxm1 = f0; bxm1 = b0; xm2 = flipX(xp1); fxm2 = fxp1; }
  else if (solid(home(c + ivec2(-2, 0)))) { xm2 = flipX(xm1); fxm2 = fxm1; }
  if (solid(home(c + ivec2(1, 0)))) { xp1 = flipX(w0); fxp1 = f0; bxp1 = b0; xp2 = flipX(xm1); fxp2 = fxm1; }
  else if (solid(home(c + ivec2(2, 0)))) { xp2 = flipX(xp1); fxp2 = fxp1; }
  if (solid(home(c + ivec2(0, -1)))) { ym1 = flipR(w0); fym1 = f0; bym1 = b0; ym2 = flipR(yp1); fym2 = fyp1; }
  else if (solid(home(c + ivec2(0, -2)))) { ym2 = flipR(ym1); fym2 = fym1; }
  if (solid(home(c + ivec2(0, 1)))) { yp1 = flipR(w0); fyp1 = f0; byp1 = b0; yp2 = flipR(ym1); fyp2 = fym1; }
  else if (solid(home(c + ivec2(0, 2)))) { yp2 = flipR(yp1); fyp2 = fyp1; }

  float sxL, sxR, syB, syT;
  vec4 fxL = faceFluxB(xm2, xm1, w0, xp1, fxm2, fxm1, f0, fxp1, bxm1, b0, sxL);
  vec4 fxR = faceFluxB(xm1, w0, xp1, xp2, fxm1, f0, fxp1, fxp2, b0, bxp1, sxR);
  vec4 fyB = faceFluxB(ym2.xzyw, ym1.xzyw, w0.xzyw, yp1.xzyw, fym2, fym1, f0, fyp1, bym1, b0, syB).xzyw;
  vec4 fyT = faceFluxB(ym1.xzyw, w0.xzyw, yp1.xzyw, yp2.xzyw, fym1, f0, fyp1, fyp2, b0, byp1, syT).xzyw;

  float k1 = uDt / uDx;
  float k2 = uDt / (rC * uDx);
  // The change of momentum a second the fluxes alone make, to hold the hand-back within.
  vec2 fluxRate = -(fxR - fxL).yz / uDx - (rT * fyT - rB * fyB).yz / (rC * uDx) + vec2(0.0, w0.w / rC);

  // The field's push. The current round the axis is minus the rule's left side over r, and
  // the force on it is that current over r times psi's slope. On the plasma it counts only as
  // far as the cell is plasma, and it moves the gas as if the gas were heavier by B² over the
  // cap squared: the same weight the time step's fastest signal gives it, so the two agree.
  float share = plasmaShare(f0);
  vec3 st = stencil(c.y);
  float rule = (pxm1 + pxp1 + st.x * pyp1 + st.y * pym1 - st.z * p0) / (uDx * uDx);
  vec2 slope = vec2(pxp1 - pxm1, pyp1 - pym1) / (2.0 * uDx);
  vec2 force = edge ? vec2(0.0) : -rule * slope / (rC * rC);
  vec2 push = held ? vec2(0.0) : force * share * w0.x / (w0.x + b0 / CAP2);
  // The field's own part of the push, which is what the hoops feel and the ship's tally counts.
  vec2 fieldPush = push;
  if (uFixed == 1) {
    // The field not solved: as fieldPressure and fieldPushOf in fieldPush.ts. The field's
    // pressure, B²/2 times the column's squeeze squared, bears on the plasma where it ends.
    float k2 = texelFetch(uSqueeze, ivec2(c.x, 0), 0).x;
    float k2m = texelFetch(uSqueeze, ivec2(max(c.x - 1, 0), 0), 0).x;
    float k2p = texelFetch(uSqueeze, ivec2(min(c.x + 1, uGrid.x - 1), 0), 0).x;
    float pressure = 0.5 * k2 * rawOf(pxp1 - pxm1, pyp1 - pym1, rC);
    // How far each neighbour is plasma heavy enough to push: heavyShare, by its own pressure.
    vec2 shareSlope = vec2(
      heavyOf(fxp1 * xp1.x, 0.5 * k2p * rawOf(pxp2 - p0, ppp - ppm, rC)) - heavyOf(fxm1 * xm1.x, 0.5 * k2m * rawOf(p0 - pxm2, pmp - pmm, rC)),
      heavyOf(fyp1 * yp1.x, 0.5 * k2 * rawOf(ppp - pmp, pyp2 - p0, radiusOf(c.y + 1))) - heavyOf(fym1 * ym1.x, 0.5 * k2 * rawOf(ppm - pmm, p0 - pym2, radiusOf(c.y - 1)))) / (2.0 * uDx);
    force = (edge || held) ? vec2(0.0) : pressure * shareSlope;
    push = force * w0.x / (w0.x + 2.0 * pressure / CAP2);
    fieldPush = push;
    if (uWeightAll == 1 && !edge && !held) {
      // As heldPushOf in fieldPush.ts: the weight is borne by the gas's own pressure push as
      // well, so the two can balance on thin plasma, and only where the field is in the cell.
      vec2 plainSlope = vec2(plasmaShare(fxp1) - plasmaShare(fxm1), plasmaShare(fyp1) - plasmaShare(fym1)) / (2.0 * uDx);
      vec2 gasSlope = vec2(xp1.w - xm1.w, yp1.w - ym1.w) / (2.0 * uDx);
      float moved = w0.x / (w0.x + 2.0 * pressure * (1.0 - plasmaShare(f0)) / CAP2);
      force = pressure * plainSlope;
      fieldPush = moved * force;
      // As limitedHandBack: only ever undoing the fluxes' change, and no more than its share.
      vec2 back = (1.0 - moved) * gasSlope;
      vec2 most = (1.0 - moved) * abs(fluxRate);
      back = vec2(back.x * fluxRate.x < 0.0 ? sign(back.x) * min(abs(back.x), most.x) : 0.0,
                  back.y * fluxRate.y < 0.0 ? sign(back.y) * min(abs(back.y), most.y) : 0.0);
      push = fieldPush + back;
    }
  }

  vec4 U1 = toCons(w0) - k1 * (fxR - fxL) - k2 * (rT * fyT - rB * fyB)
          + uDt * vec4(0.0, push.x, push.y + w0.w / rC, dot(push, w0.yz));
  float S1 = w0.x * f0 - k1 * (sxR - sxL) - k2 * (rT * syT - rB * syB);

  // psi goes with the plasma. Hoops and the grid's open edges keep theirs.
  float psi1 = field.x;
  if (!held && !edge && uFixed == 0) {
    float alongX = carried(w0.y, pxm2, pxm1, p0, pxp1, pxp2);
    float alongR = carried(w0.z, pym2, pym1, p0, pyp1, pyp2);
    psi1 = p0 - share * (uDt / uDx) * (w0.y * alongX + w0.z * alongR);
  }

  // Running totals, stepped as the gas is so they stay in time with it: pressure for the push
  // on the ship's face; the axial force, on the plasma, or on a hoop turned round into thrust.
  vec4 totals = texelFetch(uCurS, c, 0);
  float pressure = totals.y + uDt * w0.w;
  float axial = totals.z + uDt * (held ? -force.x : (uWholePush == 1 ? force.x : fieldPush.x));
  // How many times this cell has had to be put back to still gas.
  float resets = totals.w;

  if (uStage == 1) {
    vec4 before = texelFetch(uPrevS, c, 0);
    U1 = 0.5 * texelFetch(uPrev, c, 0) + 0.5 * U1;
    S1 = 0.5 * before.x + 0.5 * S1;
    pressure = 0.5 * before.y + 0.5 * pressure;
    axial = 0.5 * before.z + 0.5 * axial;
    psi1 = 0.5 * texelFetch(uPrevP, c, 0).x + 0.5 * psi1;
  }

  vec4 w = toPrim(U1);
  S1 = clamp(S1, 0.0, w.x);
  U1 = toCons(w);

  if (any(isnan(U1)) || any(isinf(U1)) || isnan(S1)) {
    U1 = toCons(ambient());
    S1 = 0.0;
    w = ambient();
    resets += 1.0;
  }
  if (isnan(psi1) || isinf(psi1)) { psi1 = field.x; resets += 1.0; }
  if (isnan(pressure) || isinf(pressure)) pressure = totals.y;
  if (isnan(axial) || isinf(axial)) axial = totals.z;

  outU = U1;
  outS = vec4(S1, pressure, axial, resets);
  // How far the cell is empty space, for the field solve that follows.
  outP = vec4(psi1, held ? -1.0 : (edge ? 0.0 : 1.0 - plasmaShare(clamp(S1 / w.x, 0.0, 1.0))), 0.0, 1.0);
}
`;

// One colour of a red-black sweep of the current-free rule, over-relaxed. A cell moves toward
// the rule's answer as far as it is empty space; plasma, hoops and the open edges stay.
const RELAX = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D uPsi;
uniform int uColour;
uniform float uOmega;
uniform float uScale;       // colour 2 touches no cell's share of the rule: it only scales psi by this

layout(location = 0) out vec4 outP;

${GLSL_PLASMA}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 field = texelFetch(uPsi, c, 0).xy;
  float empty = field.y;
  if (((c.x + c.y) & 1) != uColour || empty <= 0.0 || onEdge(c)) {
    outP = vec4(uColour == 2 ? field.x * uScale : field.x, field.y, 0.0, 1.0);
    return;
  }
  vec3 st = stencil(c.y);
  float answer = (psiOf(uPsi, c + ivec2(-1, 0)) + psiOf(uPsi, c + ivec2(1, 0)) + st.x * psiOf(uPsi, c + ivec2(0, 1))
                  + st.y * psiOf(uPsi, c + ivec2(0, -1))) / st.z;
  float next = field.x + uOmega * empty * (answer - field.x);
  outP = vec4(isnan(next) || isinf(next) ? field.x : next, empty, 0.0, 1.0);
}
`;

// Each column's squeeze, as filledShare and squeezeOf in fieldPush.ts: the squeeze squared in
// the first number, the squeeze in the second.
// A function, not a constant: the number of rows is read when the solver is created (plasmaSize.ts).
const squeezeSource = () => `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D uState;
uniform sampler2D uScalar;
uniform sampler2D uLine;    // the nozzle's line: its radius at each column, one row
uniform float uGamma;

layout(location = 0) out vec4 outK;

${GLSL_STATE}
${GLSL_PLASMA}
const int ROWS = ${PLASMA_NY};
const float FILL_MAX = ${SQUEEZE_FILL_MAX.toFixed(6)};

void main() {
  int i = int(gl_FragCoord.x);
  float line = texelFetch(uLine, ivec2(i, 0), 0).x;
  float k = 1.0;
  if (line > 0.0) {
    float area = 0.0;
    for (int j = 0; j < ROWS; j++) {
      float inside = min(1.0, line / uDx - float(j));
      if (inside <= 0.0) break;
      ivec2 c = ivec2(i, j);
      if (solid(c)) continue;
      float rho = max(texelFetch(uState, c, 0).x, RHO_MIN);
      area += plasmaShare(clamp(texelFetch(uScalar, c, 0).x / rho, 0.0, 1.0)) * (float(j) + 0.5) * inside;
    }
    float filled = min(2.0 * area * uDx * uDx / (line * line), FILL_MAX);
    if (filled > 0.0) k = 1.0 / (1.0 - filled);
  }
  outK = vec4(k * k, k, 0.0, 1.0);
}
`;

// Readings over blocks of cells. Mode 0: the fastest signal, |u| plus sound and field together.
// Mode 1: the pushes, each cell's running total times what it stands for, and the hoops' current.
// Mode 2: the current round the axis, as blockCurrents in plasmaEdges.ts: in cells that hold no
// flux, as far as each is plasma, then in cells that do.
// A function, not a constant: the second pass adds up every block of the grid in one go, so its
// loops must be allowed as many turns as the grid has blocks either way (plasmaSize.ts). With a
// fixed 64 a grid wider than 512 cells lost everything beyond that column from every total.
const reduceSource = () => `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D uSrc;     // the gas, or an earlier pass's answers
uniform sampler2D uSrcS;
uniform sampler2D uSrcP;
uniform ivec2 uSrcSize;
uniform ivec2 uBlock;
uniform int uFirst;         // 1 when reading the cells themselves
uniform int uMode;
uniform int uFixed;
uniform sampler2D uSqueeze;
uniform float uGamma;

layout(location = 0) out vec4 outQ;

${GLSL_STATE}
${GLSL_PLASMA}
const int MAX_BLOCK = ${Math.max(64, Math.ceil(PLASMA_NX / BLOCK), Math.ceil(PLASMA_NY / BLOCK))};
const float TWO_PI = 6.283185307179586;

void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * uBlock;
  vec4 q = vec4(0.0);
  for (int j = 0; j < MAX_BLOCK; j++) {
    if (j >= uBlock.y) break;
    for (int i = 0; i < MAX_BLOCK; i++) {
      if (i >= uBlock.x) break;
      ivec2 c = base + ivec2(i, j);
      if (c.x >= uSrcSize.x || c.y >= uSrcSize.y) continue;
      vec4 one = vec4(0.0);
      if (uFirst == 0) {
        one = texelFetch(uSrc, c, 0);
      } else if (uMode == 0) {
        if (solid(c)) continue;
        vec4 w = toPrim(texelFetch(uSrc, c, 0));
        float frac = clamp(texelFetch(uSrcS, c, 0).x / w.x, 0.0, 1.0);
        vec2 g = slopeOf(uSrcP, c);
        float r = radiusOf(c.y);
        float b = plasmaShare(frac) * dot(g, g) / (r * r);
        if (uFixed == 1) b *= texelFetch(uSqueeze, ivec2(c.x, 0), 0).x;
        one.x = length(w.yz) + sqrt(uGamma * w.w / w.x + b / (w.x + b / CAP2));
      } else if (uMode == 2) {
        if (onEdge(c)) continue;
        float current = -ruleOf(uSrcP, c) / radiusOf(c.y) * uDx * uDx;
        if (texelFetch(uSrcP, c, 0).y < -0.5) {
          one.y = current;
        } else {
          float rho = max(texelFetch(uSrc, c, 0).x, RHO_MIN);
          one.x = current * plasmaShare(clamp(texelFetch(uSrcS, c, 0).x / rho, 0.0, 1.0));
        }
      } else {
        vec4 totals = texelFetch(uSrcS, c, 0);
        bool held = texelFetch(uSrcP, c, 0).y < -0.5;
        float r = radiusOf(c.y);
        float ring = TWO_PI * r * uDx;
        if (held) {
          one.x = totals.z * ring * uDx;
          one.w = onEdge(c) ? 0.0 : -ruleOf(uSrcP, c) / r * uDx * uDx;
        } else {
          one.z = totals.z * ring * uDx;
        }
        if (c.x == uShip.x && c.y < uShip.y) one.y = totals.y * ring;
      }
      if (any(isnan(one)) || any(isinf(one))) continue;
      q = uMode == 0 ? max(q, one) : q + one;
    }
  }
  outQ = q;
}
`;

/** Expects a full-screen triangle at vertex attribute 0, as `createFluidSim` does. Null without float render targets. */
export function createPlasmaSim(gl: WebGL2RenderingContext): PlasmaSim | null {
  if (!gl.getExtension('EXT_color_buffer_float')) return null;
  // The grid's size as it stands now (plasmaSize.ts): a solver keeps the size it was made with.
  const SMALL_NX = Math.ceil(PLASMA_NX / BLOCK);
  const SMALL_NY = Math.ceil(PLASMA_NY / BLOCK);
  const smooth = gl.getExtension('OES_texture_float_linear') !== null;

  const compile = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed');
    return shader;
  };
  const link = (fragment: string): WebGLProgram => {
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program link failed');
    return p;
  };
  let program: WebGLProgram, relaxer: WebGLProgram, reducer: WebGLProgram, squeezer: WebGLProgram;
  try {
    program = link(PLASMA_FRAG);
    relaxer = link(RELAX);
    reducer = link(reduceSource());
    squeezer = link(squeezeSource());
  } catch (err) {
    console.error('Plasma simulation shader failed to build', err);
    return null;
  }
  const where = (from: WebGLProgram) => (name: string) => gl.getUniformLocation(from, name);
  const u = where(program);
  const loc = {
    prev: u('uPrev'), cur: u('uCur'), prevS: u('uPrevS'), curS: u('uCurS'), prevP: u('uPrevP'), curP: u('uCurP'),
    stage: u('uStage'), wholePush: u('uWholePush'), weightAll: u('uWeightAll'), fixed: u('uFixed'), squeeze: u('uSqueeze'), grid: u('uGrid'), dx: u('uDx'), dt: u('uDt'), gamma: u('uGamma'), amb: u('uAmb'), ship: u('uShip'),
  };
  const x = where(relaxer);
  const xloc = { psi: x('uPsi'), colour: x('uColour'), omega: x('uOmega'), scale: x('uScale'), grid: x('uGrid'), dx: x('uDx'), ship: x('uShip') };
  const z = where(squeezer);
  const zloc = { state: z('uState'), scalar: z('uScalar'), line: z('uLine'), gamma: z('uGamma'), grid: z('uGrid'), dx: z('uDx'), ship: z('uShip') };
  const q = where(reducer);
  const qloc = {
    src: q('uSrc'), srcS: q('uSrcS'), srcP: q('uSrcP'), srcSize: q('uSrcSize'), block: q('uBlock'), first: q('uFirst'),
    mode: q('uMode'), fixed: q('uFixed'), squeeze: q('uSqueeze'), gamma: q('uGamma'), grid: q('uGrid'), dx: q('uDx'), ship: q('uShip'),
  };

  const makeTexture = (format: number, width: number, height: number, filter: number) => {
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  };
  let complete = true;
  const target = (textures: WebGLTexture[]) => {
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    textures.forEach((t, n) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + n, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((_, n) => gl.COLOR_ATTACHMENT0 + n));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) complete = false;
    return fbo;
  };
  // Three states: start of step, after stage one, end of step. psi has a target of its own
  // as well, for the field solve, and one spare copy for the sweeps to go between.
  const filter = smooth ? gl.LINEAR : gl.NEAREST;
  const targets = [0, 1, 2].map(() => {
    const state = makeTexture(gl.RGBA32F, PLASMA_NX, PLASMA_NY, filter);
    const scalar = makeTexture(gl.RGBA32F, PLASMA_NX, PLASMA_NY, filter);
    const psi = makeTexture(gl.RG32F, PLASMA_NX, PLASMA_NY, filter);
    return { state, scalar, psi, fbo: target([state, scalar, psi]), psiFbo: target([psi]) };
  });
  const spare = makeTexture(gl.RG32F, PLASMA_NX, PLASMA_NY, gl.NEAREST);
  const spareFbo = target([spare]);
  const blocks = makeTexture(gl.RGBA32F, SMALL_NX, SMALL_NY, gl.NEAREST);
  const blocksFbo = target([blocks]);
  const lineTexture = makeTexture(gl.R32F, PLASMA_NX, 1, gl.NEAREST);
  const squeezeTexture = makeTexture(gl.RGBA32F, PLASMA_NX, 1, gl.NEAREST);
  const squeezeFbo = target([squeezeTexture]);
  const one = makeTexture(gl.RGBA32F, 1, 1, gl.NEAREST);
  const oneFbo = target([one]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!complete) return null;

  const makeBuffer = (bytes: number) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return buffer;
  };
  const pushBuffer = makeBuffer(16);
  const pushRaw = new Float32Array(4);
  const reading: PushReading = { hoopsNs: 0, shipNs: 0, gridNs: 0, hoopCurrent: 0, peakHoopCurrent: 0, stamp: 0 };
  let readingReady = false;
  let pushPending: { sync: WebGLSync; stamp: number; pulse: number } | null = null;
  const speedBuffer = makeBuffer(16);
  const speedRaw = new Float32Array(4);
  let speedPending: { sync: WebGLSync; pulse: number } | null = null;
  // The currents on the grid, block by block, for the edges to follow.
  const currentsBuffer = makeBuffer(SMALL_NX * SMALL_NY * 16);
  const currentsRaw = new Float32Array(SMALL_NX * SMALL_NY * 4);
  let currentsPending: { sync: WebGLSync; pulse: number } | null = null;
  let edges: { model: EdgeModel; base: Float32Array; start: Float32Array; shift: Float32Array; now: Float32Array } | null = null;
  let settledFrom: number | null = null;
  let wholePush = false;
  let weightAll = false;
  let fixed = false;
  // A pulse's settled starting field, kept for the next pulse from the same cells.
  const settled = new WeakMap<PlasmaCells, { psi: Float32Array; base: Float32Array; start: Float32Array; from: number | null }>();
  const leftStrip = new Float32Array(2 * PLASMA_NY);
  const rightStrip = new Float32Array(2 * PLASMA_NY);
  const topStrip = new Float32Array(2 * PLASMA_NX);
  // Counts the pulses, so a reading asked for before one is never taken for after it.
  let pulse = 0;

  let started = false;
  let current = 0;
  let time = 0;
  let lastSteps = 0;
  let gamma = 5 / 3;
  let ambient = { density: 1, pressure: 1 };
  let cell = 1;
  let ship = [0, 0];
  let fastest = 1;

  const bind = (unit: number, texture: WebGLTexture | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  };
  const done = () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const unit of [6, 5, 4, 3, 2, 1, 0]) bind(unit, null);
    sim.texture = targets[current].state;
    sim.scalarTexture = targets[current].scalar;
    sim.psiTexture = targets[current].psi;
  };
  const upload = (state: Float32Array, scalar: Float32Array, psi: Float32Array) => {
    bind(0, targets[current].state);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PLASMA_NX, PLASMA_NY, gl.RGBA, gl.FLOAT, state);
    bind(0, targets[current].scalar);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PLASMA_NX, PLASMA_NY, gl.RGBA, gl.FLOAT, scalar);
    bind(0, targets[current].psi);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PLASMA_NX, PLASMA_NY, gl.RG, gl.FLOAT, psi);
    started = true;
    time = 0;
    lastSteps = 0;
    pulse++;
    readingReady = false;
    reading.peakHoopCurrent = 0;
    done();
  };
  const common = (grid: WebGLUniformLocation | null, dx: WebGLUniformLocation | null, shipAt: WebGLUniformLocation | null) => {
    gl.uniform2i(grid, PLASMA_NX, PLASMA_NY);
    gl.uniform1f(dx, cell);
    gl.uniform2i(shipAt, ship[0], ship[1]);
  };

  // psi at the grid's edge cells, in the order plasmaEdges.ts lists them, into the current psi.
  const writeEdges = (values: Float32Array) => {
    for (let j = 0; j < PLASMA_NY; j++) {
      leftStrip[2 * j] = values[j];
      rightStrip[2 * j] = values[PLASMA_NY + j];
    }
    for (let i = 0; i < PLASMA_NX; i++) topStrip[2 * i] = values[2 * PLASMA_NY + i];
    bind(0, targets[current].psi);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, PLASMA_NY, gl.RG, gl.FLOAT, leftStrip);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, PLASMA_NX - 1, 0, 1, PLASMA_NY, gl.RG, gl.FLOAT, rightStrip);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, PLASMA_NY - 1, PLASMA_NX, 1, gl.RG, gl.FLOAT, topStrip);
    bind(0, null);
  };

  // Each column's squeeze from the gas as it stands, for the step that follows.
  const squeeze = () => {
    const from = targets[current];
    gl.useProgram(squeezer);
    gl.uniform1i(zloc.state, 0);
    gl.uniform1i(zloc.scalar, 1);
    gl.uniform1i(zloc.line, 2);
    gl.uniform1f(zloc.gamma, gamma);
    common(zloc.grid, zloc.dx, zloc.ship);
    bind(6, null);
    bind(0, from.state);
    bind(1, from.scalar);
    bind(2, lineTexture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, squeezeFbo);
    gl.viewport(0, 0, PLASMA_NX, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // A reading over the whole grid, into the one-cell target: blocks first, then the blocks.
  const reduce = (mode: number, blocksOnly = false) => {
    const from = targets[current];
    gl.useProgram(reducer);
    gl.uniform1i(qloc.src, 0);
    gl.uniform1i(qloc.srcS, 1);
    gl.uniform1i(qloc.srcP, 2);
    gl.uniform1i(qloc.mode, mode);
    gl.uniform1i(qloc.fixed, fixed ? 1 : 0);
    gl.uniform1i(qloc.squeeze, 6);
    bind(6, squeezeTexture);
    gl.uniform1f(qloc.gamma, gamma);
    common(qloc.grid, qloc.dx, qloc.ship);
    bind(1, from.scalar);
    bind(2, from.psi);
    const pass = (src: WebGLTexture, width: number, height: number, block: number[], first: number, fbo: WebGLFramebuffer, outW: number, outH: number) => {
      bind(0, src);
      gl.uniform2i(qloc.srcSize, width, height);
      gl.uniform2i(qloc.block, block[0], block[1]);
      gl.uniform1i(qloc.first, first);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, outW, outH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(from.state, PLASMA_NX, PLASMA_NY, [BLOCK, BLOCK], 1, blocksFbo, SMALL_NX, SMALL_NY);
    if (!blocksOnly) pass(blocks, SMALL_NX, SMALL_NY, [SMALL_NX, SMALL_NY], 0, oneFbo, 1, 1);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
  };
  // The currents in every block, asked for without waiting, and the edges moved when they come.
  const askCurrents = () => {
    reduce(2, true);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, currentsBuffer);
    gl.readPixels(0, 0, SMALL_NX, SMALL_NY, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) currentsPending = { sync, pulse };
    gl.flush();
  };
  const pickUpCurrents = () => {
    if (!currentsPending) return;
    const status = gl.clientWaitSync(currentsPending.sync, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(currentsPending.sync);
    if (status !== gl.WAIT_FAILED && currentsPending.pulse === pulse && edges) {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, currentsBuffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, currentsRaw);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const { model, base, start, shift, now } = edges;
      edgeShift(model, currentsRaw, start, shift);
      for (let e = 0; e < model.count; e++) {
        const want = Number.isFinite(shift[e]) ? base[e] + shift[e] : base[e];
        now[e] += EDGE_EASE * (want - now[e]);
      }
      writeEdges(now);
    }
    currentsPending = null;
  };
  // The same reading, waited for: only while a pulse is being set up.
  const currentsNow = (): Float32Array => {
    reduce(2, true);
    const out = new Float32Array(SMALL_NX * SMALL_NY * 4);
    gl.readPixels(0, 0, SMALL_NX, SMALL_NY, gl.RGBA, gl.FLOAT, out);
    return out;
  };
  const askFastest = () => {
    reduce(0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, speedBuffer);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) speedPending = { sync, pulse };
    gl.flush();
  };
  const pickUpFastest = () => {
    if (!speedPending) return;
    const status = gl.clientWaitSync(speedPending.sync, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(speedPending.sync);
    if (status !== gl.WAIT_FAILED && speedPending.pulse === pulse) {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, speedBuffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, speedRaw);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      if (Number.isFinite(speedRaw[0])) fastest = Math.max(SLOWEST, speedRaw[0]);
    }
    speedPending = null;
  };

  // The field solve on the current target's psi: each sweep is one pass for each colour, out to
  // the spare copy and back.
  const sweep = (sweeps: number, scale = 1) => {
    if (sweeps < 1) return;
    const at = targets[current];
    gl.useProgram(relaxer);
    gl.uniform1i(xloc.psi, 0);
    gl.uniform1f(xloc.scale, 1);
    gl.uniform1f(xloc.omega, Math.min(2, Math.max(1, sim.fieldSolve.omega ?? PLASMA_FIELD_SOLVE.omega)));
    common(xloc.grid, xloc.dx, xloc.ship);
    gl.viewport(0, 0, PLASMA_NX, PLASMA_NY);
    if (scale !== 1) {
      // Out to the spare copy scaled, and back as it is: no cell is relaxed.
      bind(0, at.psi);
      gl.uniform1i(xloc.colour, 2);
      gl.uniform1f(xloc.scale, scale);
      gl.bindFramebuffer(gl.FRAMEBUFFER, spareFbo);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      bind(0, spare);
      gl.uniform1f(xloc.scale, 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, at.psiFbo);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }
    for (let n = 0; n < sweeps; n++) {
      bind(0, at.psi);
      gl.uniform1i(xloc.colour, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, spareFbo);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      bind(0, spare);
      gl.uniform1i(xloc.colour, 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, at.psiFbo);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };

  const sim = {
    texture: targets[0].state,
    scalarTexture: targets[0].scalar,
    psiTexture: targets[0].psi,
    fieldSolve: { ...PLASMA_FIELD_SOLVE } as PlasmaSim['fieldSolve'],
    get time() {
      return time;
    },
    get lastSteps() {
      return lastSteps;
    },
    get settledFrom() {
      return settledFrom;
    },
    start(cells: PlasmaCells, setup: PlasmaSetup) {
      gamma = setup.gamma;
      ambient = { ...cells.ambient };
      cell = setup.span / PLASMA_NX;
      ship = [setup.shipCols, setup.shipRows];
      fastest = Math.max(SLOWEST, setup.maxFast);
      wholePush = setup.gridPush === 'whole';
      weightAll = setup.weight === 'all';
      fixed = setup.field === 'fixed';
      const n = PLASMA_NX * PLASMA_NY;
      const scalar = new Float32Array(4 * n);
      const psi = new Float32Array(2 * n);
      for (let k = 0; k < n; k++) {
        const material = cells.scalar[2 * k];
        scalar[4 * k] = material;
        const i = k % PLASMA_NX;
        const j = (k - i) / PLASMA_NX;
        const edge = i === 0 || i === PLASMA_NX - 1 || j === PLASMA_NY - 1;
        psi[2 * k] = cells.psi[k];
        psi[2 * k + 1] = cells.hold[k] ? -1 : edge ? 0 : 1 - plasmaShare(Math.min(1, material / Math.max(cells.state[4 * k], 1e-6)));
      }
      edges = null;
      currentsPending = null;
      settledFrom = null;
      upload(cells.state, scalar, psi);
      if (fixed) {
        // The nozzle's line for the squeeze rule, and the squeeze as the pulse starts.
        bind(0, lineTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PLASMA_NX, 1, gl.RED, gl.FLOAT, nozzleLine(cells.hold, cell, setup.upstream));
        squeeze();
        done();
        return;
      }
      if (setup.edges === 'held') return;

      // Settle the starting field onto the grid, then let the edges follow the currents.
      const model = edgeModel(cell, setup.upstream, cells.hold);
      let ready = settled.get(cells);
      if (ready) {
        bind(0, targets[current].psi);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PLASMA_NX, PLASMA_NY, gl.RG, gl.FLOAT, ready.psi);
        bind(0, null);
      } else {
        const base = new Float32Array(model.count);
        for (let e = 0; e < model.count; e++) base[e] = cells.psi[model.at[2 * e + 1] * PLASMA_NX + model.at[2 * e]];
        let start: Float32Array;
        let from: number | null = null;
        const hoopCurrents = (now: Float32Array) => {
          const each = new Float64Array(model.hoops.length);
          for (let b = 0; b < model.nBlocks; b++) if (model.hoopOf[b] >= 0) each[model.hoopOf[b]] += now[4 * b + 1];
          return each;
        };
        if (model.hoops.length > 0) {
          // What the loop formula's field carries in all: the currents the hoops are meant to have.
          const asGiven = blockCurrents(cells.psi, cells.hold, cell);
          let meant = 0;
          for (let b = 0; b < model.nBlocks; b++) meant += asGiven[4 * b] + asGiven[4 * b + 1];
          // Each round: let empty space settle about the hoops' held flux, read the currents
          // that takes, and put at the edges what those currents give in open space.
          for (let round = 0; round < SETTLE_ROUNDS; round++) {
            sweep(SETTLE_SWEEPS);
            const each = hoopCurrents(currentsNow());
            for (let e = 0; e < model.count; e++) {
              let value = 0;
              for (let h = 0; h < each.length; h++) value += each[h] * model.hoopTable[e * each.length + h];
              base[e] = value;
            }
            writeEdges(base);
          }
          sweep(SETTLE_SWEEPS);
          start = currentsNow();
          let got = 0;
          for (const one of hoopCurrents(start)) got += one;
          // A round wire made of square cells carries a little less for the flux it holds.
          // Scale the whole field so the hoops carry what the slider says.
          const scale = got > 0 && meant > 0 ? meant / got : 1;
          from = scale !== 1 ? got / meant : null;
          if (scale !== 1) {
            sweep(1, scale);
            for (let n = 0; n < start.length; n++) start[n] *= scale;
            for (let e = 0; e < model.count; e++) base[e] *= scale;
          }
        } else {
          start = currentsNow();
        }
        // Keep the settled field for the next pulse from these cells.
        gl.bindFramebuffer(gl.FRAMEBUFFER, targets[current].psiFbo);
        gl.readBuffer(gl.COLOR_ATTACHMENT0);
        const whole = new Float32Array(4 * n);
        gl.readPixels(0, 0, PLASMA_NX, PLASMA_NY, gl.RGBA, gl.FLOAT, whole);
        const kept = new Float32Array(2 * n);
        for (let k = 0; k < n; k++) {
          kept[2 * k] = whole[4 * k];
          kept[2 * k + 1] = whole[4 * k + 1];
        }
        ready = { psi: kept, base, start, from };
        settled.set(cells, ready);
      }
      settledFrom = ready.from;
      edges = { model, base: ready.base, start: ready.start, shift: new Float32Array(model.count), now: ready.base.slice() };
      done();
    },
    clear(still: { density: number; pressure: number }, g: number) {
      gamma = g;
      ambient = { ...still };
      ship = [0, 0];
      fixed = false;
      edges = null;
      currentsPending = null;
      settledFrom = null;
      const n = PLASMA_NX * PLASMA_NY;
      const state = new Float32Array(4 * n);
      const psi = new Float32Array(2 * n);
      for (let k = 0; k < n; k++) {
        state[4 * k] = still.density;
        state[4 * k + 3] = still.pressure / (g - 1);
        psi[2 * k + 1] = 1;
      }
      fastest = Math.max(SLOWEST, Math.sqrt((g * still.pressure) / still.density));
      upload(state, new Float32Array(4 * n), psi);
    },
    advance(until: number, maxSteps: number) {
      lastSteps = 0;
      if (!started) return;
      pickUpFastest();
      pickUpCurrents();
      // One step for the whole call, from the fastest signal known as it starts.
      const dt = plasmaStep(cell, fastest);
      if (!(dt > 0) || time + dt > until || maxSteps < 1) return;
      const sweeps = Math.max(0, Math.round(sim.fieldSolve.sweeps));
      while (lastSteps < maxSteps && time + dt <= until) {
        if (fixed) squeeze();
        gl.useProgram(program);
        if (lastSteps === 0 || sweeps > 0 || fixed) {
          common(loc.grid, loc.dx, loc.ship);
          gl.uniform1f(loc.dt, dt);
          gl.uniform1f(loc.gamma, gamma);
          gl.uniform1i(loc.wholePush, wholePush ? 1 : 0);
          gl.uniform1i(loc.weightAll, weightAll ? 1 : 0);
          gl.uniform1i(loc.fixed, fixed ? 1 : 0);
          gl.uniform1i(loc.squeeze, 6);
          bind(6, squeezeTexture);
          gl.uniform2f(loc.amb, ambient.density, ambient.pressure);
          gl.uniform1i(loc.prev, 0);
          gl.uniform1i(loc.cur, 1);
          gl.uniform1i(loc.prevS, 2);
          gl.uniform1i(loc.curS, 3);
          gl.uniform1i(loc.prevP, 4);
          gl.uniform1i(loc.curP, 5);
          gl.viewport(0, 0, PLASMA_NX, PLASMA_NY);
        }
        const a = targets[current];
        const b = targets[(current + 1) % 3];
        const c = targets[(current + 2) % 3];
        bind(0, a.state);
        bind(2, a.scalar);
        bind(4, a.psi);
        // Stage one: a -> b
        bind(1, a.state);
        bind(3, a.scalar);
        bind(5, a.psi);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
        gl.uniform1i(loc.stage, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // Stage two: (a, b) -> c
        bind(1, b.state);
        bind(3, b.scalar);
        bind(5, b.psi);
        gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
        gl.uniform1i(loc.stage, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        current = (current + 2) % 3;
        time += dt;
        lastSteps++;
        for (const unit of [5, 4, 3, 2, 1]) bind(unit, null);
        // The empty space's field settles to the plasma's new place.
        if (!fixed) sweep(sweeps);
      }
      if (!speedPending) askFastest();
      if (edges && !currentsPending) askCurrents();
      done();
    },
    relax(sweeps: number) {
      if (!started) return;
      sweep(Math.max(0, Math.round(sweeps)));
      done();
    },
    readPush(stamp: number, ask: boolean) {
      if (pushPending) {
        const status = gl.clientWaitSync(pushPending.sync, 0, 0);
        if (status === gl.TIMEOUT_EXPIRED) return readingReady ? reading : null;
        gl.deleteSync(pushPending.sync);
        if (status !== gl.WAIT_FAILED && pushPending.pulse === pulse) {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pushBuffer);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pushRaw);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          reading.hoopsNs = pushRaw[0];
          reading.shipNs = pushRaw[1];
          reading.gridNs = pushRaw[2];
          reading.hoopCurrent = pushRaw[3];
          reading.peakHoopCurrent = Math.max(reading.peakHoopCurrent, pushRaw[3]);
          reading.stamp = pushPending.stamp;
          readingReady = true;
        }
        pushPending = null;
      }
      if (ask && started) {
        reduce(1);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pushBuffer);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) pushPending = { sync, stamp, pulse };
        gl.flush();
        done();
      }
      return readingReady ? reading : null;
    },
  };
  return sim;
}
