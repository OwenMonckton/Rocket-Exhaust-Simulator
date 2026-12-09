// Drawing one Orion charge's blast from the gas solver's grid (blastSim.ts), as a second pass
// blended over the sky the plume shader has drawn. The grid holds the upper half of the blast on
// a plate that stands still; on screen it is mirrored about the centreline, and stretched so its
// gas stays on the plate as the plate swings.
//
// Colour, one rule: brightness rises with temperature and with density; the hottest gas is white;
// as it cools the charge's own material (tungsten) goes through PLASMA, air through FIREBALL to
// EMBER, the colours of the drawn blast (pulseView.ts), which come in as uniforms.
//
// What is visible has two parts, added: the charge's own material, by the same rule at every
// height, vacuum included; and real air, only where there is air. The thin gas that stands in for
// a vacuum (blastInputs.ts) is not there, so it is never drawn.

/**
 * Where on the grid (plate radii from the face) a pixel `px` right of the charge's place looks,
 * with the plate swung `swingPx` toward the ship. Between the charge's place and the swung face the
 * gas is stretched, so the face's gas stays on the plate; behind the face it moves with the plate;
 * beyond the charge it is where it is. `standoffPx` is the charge's distance from the face at rest.
 */
export function stretchedX(px: number, standoffPx: number, swingPx: number, radiusPx: number): number {
  const gap = standoffPx + swingPx;
  const standoff = standoffPx / radiusPx;
  if (px >= 0) return (px + standoffPx) / radiusPx;
  if (px >= -gap && gap > 0) return ((px + gap) / gap) * standoff;
  return (px + gap) / radiusPx;
}

/**
 * The temperatures between which the gas goes from not glowing at all to white hot, kelvin. The
 * builder's: a dull red heat, and a fireball's heart (about 300,000 K once it is a ball of air, the
 * charge's own gas far hotter while it is still debris). Temperatures are read with air's gas
 * constant for all the gas: tungsten plasma, being heavier per particle, is hotter than drawn.
 */
export const GLOW_FROM_K = 2000;
export const WHITE_AT_K = 3e5;
/** Air's gas constant, J/(kg K): turns the grid's pressure over density into a temperature. */
export const AIR_R = 287;
/**
 * The density at which gas is two thirds opaque, in units of the charge's mass over a cube one plate
 * radius on a side. The builder's: debris spread over the plate's face is of this order, so it
 * shows. (The stand-in for a vacuum is never drawn at all: see `blastAlpha`.)
 */
export const OPAQUE_DENSITY = 0.02;
/**
 * How brightly cold gas still shows, as a share of white-hot gas of the same density: the charge's
 * material, and air. The builder's: debris in a vacuum cools as it spreads and must stay visible;
 * cold air shows only faintly, so a blast wave in it is a ripple, not a wall.
 */
export const OWN_COLD_GLOW = 0.4;
export const AIR_COLD_GLOW = 0.15;
/** How quickly glow becomes cover: alpha = 1 - exp(-SOFT x glow), a soft knee, so nothing is cut off flat at full strength. */
export const SOFT = 2;
/** How far in from the grid's edges a plate engine's blast fades out, as shares of the grid's length and height. */
export const BLAST_EDGE: [number, number] = [0.08, 0.1];

/**
 * How opaque the gas in one place is drawn. `own` is the density of the charge's material and
 * `air` that of the rest, in units of the charge's mass over a cube one plate radius on a side;
 * `heat` 0 (dull red) to 1 (white hot); `stirred` 0 for gas as still as the surroundings, 1 for
 * gas the blast has moved. With no air round the engine the rest is the stand-in, and counts for
 * nothing. The shader's `blastAlpha` is the same rule.
 */
export function blastAlpha(g: { own: number; air: number; heat: number; stirred: number; inAir: boolean }): number {
  const glow = (density: number, cold: number) => (1 - Math.exp(-Math.max(0, density) / OPAQUE_DENSITY)) * (cold + (1 - cold) * g.heat);
  const own = glow(g.own, OWN_COLD_GLOW);
  const air = g.inAir ? glow(g.air, AIR_COLD_GLOW) * g.stirred : 0;
  return 1 - Math.exp(-SOFT * (own + air));
}

export const BLAST_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D uGas;       // density, momentum along and across the axis, energy
uniform sampler2D uOwn;       // R: density of the charge's own material
uniform vec2 uGrid;           // cells along, cells out from the centreline
uniform float uCell;          // plate radii a cell
uniform float uUp;            // plate radii of grid behind the plate's face
uniform float uPlateT;        // the plate's thickness on the grid, plate radii
uniform float uPlateR;        // the plate's radius on the grid, plate radii
uniform float uGamma;
uniform vec2 uAmb;            // the still gas: density, pressure
uniform float uTempK;         // kelvin for each unit of pressure over density
uniform vec2 uFace;           // device pixels: the plate's face at rest, and the centreline
uniform float uRadiusPx;
uniform float uStandoffPx;
uniform float uSwingPx;
uniform float uFade;          // the whole, as the engine runs down or the blast ends
uniform float uInAir;         // 1 where there is real air round the engine, 0 in a vacuum
uniform float uShutFront;     // 1 where a wall shuts the grid's forward end, so the gas is not faded out toward it
uniform vec3 uPlasma;
uniform vec3 uFireball;
uniform vec3 uEmber;

out vec4 outColor;

const float GLOW_FROM_K = ${GLOW_FROM_K.toFixed(1)};
const float WHITE_AT_K = ${WHITE_AT_K.toFixed(1)};
uniform float uOpaque;        // the density at which gas is two thirds opaque: OPAQUE_DENSITY for a plate engine's blast
uniform vec2 uEdge;           // how far in from the grid's edges the gas fades out, as shares of its length and height
const float OWN_COLD_GLOW = ${OWN_COLD_GLOW};
const float AIR_COLD_GLOW = ${AIR_COLD_GLOW};
const float SOFT = ${SOFT.toFixed(1)};

float glowOf(float density, float cold, float heat) {
  return (1.0 - exp(-max(density, 0.0) / uOpaque)) * (cold + (1.0 - cold) * heat);
}

// As blastAlpha in blast.frag.ts: the charge's material, plus real air only where there is air.
float blastAlpha(float own, float air, float heat, float stirred, float inAir) {
  float g = glowOf(own, OWN_COLD_GLOW, heat) + inAir * glowOf(air, AIR_COLD_GLOW, heat) * stirred;
  return 1.0 - exp(-SOFT * g);
}

float stretchedX(float px, float standoffPx, float swingPx, float radiusPx) {
  float gap = standoffPx + swingPx;
  float standoff = standoffPx / radiusPx;
  if (px >= 0.0) return (px + standoffPx) / radiusPx;
  if (px >= -gap && gap > 0.0) return (px + gap) / gap * standoff;
  return (px + gap) / radiusPx;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  float x = stretchedX(frag.x - (uFace.x + uStandoffPx), uStandoffPx, uSwingPx, uRadiusPx);
  // Mirrored about the centreline.
  float r = abs(frag.y - uFace.y) / uRadiusPx;
  // Nothing inside the plate.
  if (x >= -uPlateT && x < 0.0 && r < uPlateR) discard;
  vec2 c = vec2(x + uUp, r) / uCell;
  if (c.x < 0.0 || c.x > uGrid.x || c.y > uGrid.y) discard;
  vec2 uv = c / uGrid;
  // Feathered: the cell and four round it, a cell away on the diagonals, so no edge is one cell sharp.
  vec2 d = 0.75 / uGrid;
  vec4 U = vec4(0.0);
  float ownRho = 0.0;
  for (int k = 0; k < 5; k++) {
    vec2 o = k == 0 ? vec2(0.0) : d * vec2(k < 3 ? -1.0 : 1.0, (k == 1 || k == 3) ? -1.0 : 1.0);
    U += texture(uGas, uv + o);
    ownRho += texture(uOwn, uv + o).r;
  }
  U *= 0.2;
  ownRho *= 0.2;
  float rho = max(U.x, 1e-6);
  vec2 vel = U.yz / rho;
  float p = max((uGamma - 1.0) * (U.w - 0.5 * rho * dot(vel, vel)), 1e-8);
  ownRho = clamp(ownRho, 0.0, rho);

  float airRho = rho - ownRho;
  // Air that is as still as the air round the engine is not drawn.
  float stirred = smoothstep(0.03, 0.3, max(abs(log(rho / uAmb.x)), abs(log(p / uAmb.y))));
  // 0 at a dull red heat, 1 white hot, evenly in the logarithm of temperature.
  float heat = clamp(log(p / rho * uTempK / GLOW_FROM_K) / log(WHITE_AT_K / GLOW_FROM_K), 0.0, 1.0);
  float ownGlow = glowOf(ownRho, OWN_COLD_GLOW, heat);
  float airGlow = uInAir * glowOf(airRho, AIR_COLD_GLOW, heat) * stirred;
  float cover = blastAlpha(ownRho, airRho, heat, stirred, uInAir);

  // The charge's material cools through its tint, air through the fireball's yellow to its ember,
  // each in the share it is seen. White only where it is hot and thick, rising toward the heart.
  vec3 airTint = mix(uEmber, uFireball, smoothstep(0.0, 0.6, heat));
  vec3 tint = (ownGlow * uPlasma + airGlow * airTint) / max(ownGlow + airGlow, 1e-6);
  vec3 colour = mix(tint, vec3(1.0), smoothstep(0.6, 1.0, heat) * smoothstep(0.2, 0.9, cover));

  // Faded out toward the grid's far end, its outer edge and the strip behind the plate, so the gas
  // never ends in a straight line.
  vec2 edge = uEdge * uGrid;
  float inside = mix(smoothstep(0.0, edge.x, c.x), 1.0, uShutFront) * smoothstep(0.0, edge.x, uGrid.x - c.x) * smoothstep(0.0, edge.y, uGrid.y - c.y);
  float a = clamp(cover * inside * uFade, 0.0, 1.0);
  // Premultiplied, for blending over the sky.
  outColor = vec4(colour * a, a);
}
`;
