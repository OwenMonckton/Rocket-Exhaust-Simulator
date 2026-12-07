// Drawing one Orion charge's blast from the gas solver's grid (blastSim.ts), as a second pass
// blended over the sky the plume shader has drawn. The grid holds the upper half of the blast on
// a plate that stands still; on screen it is mirrored about the centreline, and stretched so its
// gas stays on the plate as the plate swings.
//
// Colour, one rule: brightness rises with temperature and with density; the hottest gas is white;
// as it cools the charge's own material (tungsten) goes through PLASMA, air through FIREBALL to
// EMBER, the colours of the drawn blast (pulseView.ts), which come in as uniforms.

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
 * shows; the stand-in for a vacuum, a hundred times thinner, barely does.
 */
export const OPAQUE_DENSITY = 0.02;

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
uniform float uOpaque;        // density at which gas is two thirds opaque
uniform vec2 uFace;           // device pixels: the plate's face at rest, and the centreline
uniform float uRadiusPx;
uniform float uStandoffPx;
uniform float uSwingPx;
uniform float uFade;          // the whole, as the engine runs down or the blast ends
uniform vec3 uPlasma;
uniform vec3 uFireball;
uniform vec3 uEmber;

out vec4 outColor;

const float GLOW_FROM_K = ${GLOW_FROM_K.toFixed(1)};
const float WHITE_AT_K = ${WHITE_AT_K.toFixed(1)};
// How far in from the grid's edges the gas fades out, as shares of its length and height.
const vec2 EDGE = vec2(0.08, 0.1);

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
  vec4 U = texture(uGas, uv);
  float rho = max(U.x, 1e-6);
  vec2 vel = U.yz / rho;
  float p = max((uGamma - 1.0) * (U.w - 0.5 * rho * dot(vel, vel)), 1e-8);
  float own = clamp(texture(uOwn, uv).r / rho, 0.0, 1.0);

  // Nothing where the gas is the still gas round the engine.
  float stirred = smoothstep(0.03, 0.3, max(abs(log(rho / uAmb.x)), abs(log(p / uAmb.y))));
  // 0 at a dull red heat, 1 white hot, evenly in the logarithm of temperature.
  float heat = clamp(log(p / rho * uTempK / GLOW_FROM_K) / log(WHITE_AT_K / GLOW_FROM_K), 0.0, 1.0);
  // Thinner is fainter.
  float thick = 1.0 - exp(-rho / uOpaque);

  // The charge's material cools through its tint, air through the fireball's yellow to its ember.
  vec3 air = mix(uEmber, uFireball, smoothstep(0.0, 0.6, heat));
  vec3 tint = mix(air, uPlasma, own);
  vec3 colour = mix(tint, vec3(1.0), smoothstep(0.6, 1.0, heat));
  // Cold gas glows a little where it is thick, so a blast wave in cold air still shows.
  float glow = thick * (0.15 + 0.85 * heat);

  // Faded out toward the grid's far end, its outer edge and the strip behind the plate, so the gas
  // never ends in a straight line.
  vec2 edge = EDGE * uGrid;
  float inside = smoothstep(0.0, edge.x, c.x) * smoothstep(0.0, edge.x, uGrid.x - c.x) * smoothstep(0.0, edge.y, uGrid.y - c.y);
  float a = clamp(glow * stirred * inside * uFade, 0.0, 1.0);
  // Premultiplied, for blending over the sky.
  outColor = vec4(colour * a, a);
}
`;
