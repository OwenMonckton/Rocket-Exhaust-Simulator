// The picture of a beam thruster: a gridded ion thruster or a Hall-effect thruster, cut away, and
// the beam of charged atoms it throws out. Drawn on the 2D canvas; the gas simulation has no part
// in it, because a beam of charged atoms in a vacuum is not a gas it can follow.
import { BEAM_PROPELLANTS, isBeamPropellant, isBeamType, type BeamType } from '../physics/electric';
import type { EngineConfig, RGB, SimResult } from '../physics/types';
import { css, drawScaleBar } from './drawUtil';
import { captionLines } from './magPulseView';
import { engineProfile, type View } from './geometry';

/** How far each side of straight back a thruster's beam spreads, degrees: grids aim it, a Hall channel does not. */
const HALF_ANGLE: Record<BeamType, number> = { ion: 12, hall: 35, mpd: 40, vasimr: 24, fragment: 8 };
/** How far the beam is drawn, in thruster diameters, before it has faded from sight. */
const BEAM_DIAMETERS = 12;
/** Power per square metre of the thruster's face at which the beam is as bright as it is drawn. */
const BRIGHT_W_PER_M2 = 1e5;

/** A thruster's body as a share of its diameter, as the layout has it (geometry.ts). */
export const BEAM_BODY_LENGTH: Record<BeamType, number> = { ion: 0.6, hall: 0.35, mpd: 0.8, vasimr: 1.6, fragment: 0.5 };
/** The bore the fragments leave a fission fragment rocket by, as a share of its radius: 2 m of the study's 5.7. */
export const FRAGMENT_BORE = 0.35;
/** Where the channel in each moderator of a fuel-disk engine runs, as a share of its radius from the middle. */
export const DISK_CHANNEL = 0.84;
/** A Hall thruster's channel runs from this share of its radius out to its edge. */
export const HALL_CHANNEL_INNER = 0.6;

/** How strongly the middle of the beam shows at its brightest, where it leaves the thruster. */
const BEAM_PEAK = 0.7;

/**
 * How dense the beam is across its width: `t` runs from one edge (0) to the other (1). Nothing at
 * either edge, everything down the middle, and smooth between.
 */
export function beamAcross(t: number): number {
  const u = 1 - (2 * t - 1) ** 2;
  return u <= 0 ? 0 : u ** 1.5;
}

/** The shape of the beam: how wide it spreads and how far it is drawn. */
export function beamShape(cfg: EngineConfig): { halfAngleDeg: number; lengthM: number } {
  return { halfAngleDeg: HALF_ANGLE[cfg.energy as BeamType] ?? HALF_ANGLE.ion, lengthM: BEAM_DIAMETERS * cfg.exitDia };
}

/** The beam's colour: its propellant's own glow. */
export function beamColour(cfg: EngineConfig): RGB {
  return BEAM_PROPELLANTS[isBeamPropellant(cfg.propellant) ? cfg.propellant : 'xenon'].colour;
}

/**
 * How strongly the beam shows, 0 to 1: nothing unlit or in air, then brighter with the power
 * passing through each square metre of the thruster's face. Always faint: a real beam is.
 */
export function beamAlpha(result: SimResult, cfg: EngineConfig, fire: number): number {
  if (!(fire > 0) || result.failure === 'noVacuum' || !result.electric || !(result.thrust > 0)) return 0;
  const density = result.electric.power / ((Math.PI / 4) * cfg.exitDia ** 2);
  return Math.min(1, fire) * Math.min(1, 0.45 + 0.55 * Math.min(1, density / BRIGHT_W_PER_M2));
}

const METAL = '#5b6670';
const METAL_DARK = '#39424a';
const EDGE = 'rgba(255,255,255,0.55)';

export interface BeamAnim {
  /** 0 to 1: how far the thruster has run up */
  fire: number;
  /**
   * Set while the plume is drawn from the gas solver underneath (an MPD thruster's or a VASIMR's):
   * the drawn beam is left out, the line under the picture says what is shown, and the stretch
   * from the face to where the gas starts (`startM`, a VASIMR's magnetic nozzle) is drawn.
   */
  plasma?: { caption: string; startM: number };
}

/** A VASIMR's ceramic tube as a share of its radius. */
const VASIMR_TUBE = 0.42;

export function drawBeamThruster(
  ctx: CanvasRenderingContext2D,
  cfg: EngineConfig,
  result: SimResult,
  view: View,
  anim: BeamAnim,
  widthPx: number,
  heightPx: number,
): void {
  const type: BeamType = isBeamType(cfg.energy) ? cfg.energy : 'ion';
  const r = (cfg.exitDia / 2) * view.ppm;
  const len = engineProfile(cfg).length * view.ppm;
  const x0 = view.originX;
  const x1 = x0 + len;
  const cy = view.centreY;
  const colour = beamColour(cfg);
  const alpha = beamAlpha(result, cfg, anim.fire);
  const { halfAngleDeg, lengthM } = beamShape(cfg);

  const disks = type === 'fragment' && cfg.propellant === 'fission-disks';
  // --- Fuel disks: two thin streams, one from the channel in each moderator.
  if (alpha > 0 && disks) {
    const reach = Math.min(lengthM * view.ppm, widthPx - x1 + 40);
    const spread = Math.tan((halfAngleDeg * Math.PI) / 180) * reach;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const fade = ctx.createLinearGradient(x1, 0, x1 + reach, 0);
    fade.addColorStop(0, css(colour, 0.6 * alpha));
    fade.addColorStop(0.4, css(colour, 0.25 * alpha));
    fade.addColorStop(1, css(colour, 0));
    ctx.fillStyle = fade;
    for (const side of [-1, 1]) {
      const y = cy + side * DISK_CHANNEL * r;
      ctx.beginPath();
      ctx.moveTo(x1, y - 0.07 * r);
      ctx.lineTo(x1 + reach, y - 0.4 * spread);
      ctx.lineTo(x1 + reach, y + 0.4 * spread);
      ctx.lineTo(x1, y + 0.07 * r);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  // --- The beam: a faint steady glow widening from the face. No flicker, no shocks.
  if (alpha > 0 && anim.plasma && anim.plasma.startM > 0) {
    // The magnetic nozzle: the plasma opening out from the tube's mouth along the magnets' field,
    // to where the simulated gas starts. Drawn, not simulated.
    const reach = anim.plasma.startM * view.ppm;
    const tube = VASIMR_TUBE * r;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const fade = ctx.createLinearGradient(x1, 0, x1 + reach, 0);
    // Brightening toward where the simulated gas takes over, so the two meet without a step.
    const hot: RGB = [0.5 + 0.5 * colour[0], 0.5 + 0.5 * colour[1], 0.5 + 0.5 * colour[2]];
    fade.addColorStop(0, css(colour, 0.7 * alpha));
    fade.addColorStop(1, css(hot, 0.8 * alpha));
    ctx.fillStyle = fade;
    ctx.beginPath();
    ctx.moveTo(x1, cy - tube);
    ctx.quadraticCurveTo(x1 + 0.55 * reach, cy - tube, x1 + reach, cy - r);
    ctx.lineTo(x1 + reach, cy + r);
    ctx.quadraticCurveTo(x1 + 0.55 * reach, cy + tube, x1, cy + tube);
    ctx.closePath();
    ctx.fill();
    // Three of the field's lines, faint, to say what is shaping it.
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    for (const share of [0.5, 1]) {
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x1, cy + side * share * tube);
        ctx.quadraticCurveTo(x1 + 0.55 * reach, cy + side * share * tube, x1 + reach, cy + side * share * r);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  if (alpha > 0 && !disks && !anim.plasma) {
    const reach = Math.min(lengthM * view.ppm, widthPx - x1 + 40);
    const theta = (halfAngleDeg * Math.PI) / 180;
    // A Hall thruster's beam leaves a ring near its rim; the grids' beam leaves the whole face.
    // A VASIMR's plasma is a narrow column held well inside its magnets.
    const start = r * (type === 'hall' ? 0.95 : type === 'vasimr' ? 0.4 : type === 'fragment' ? FRAGMENT_BORE : 0.92);
    const spread = Math.tan(theta) * reach;
    // Where the beam's two edges would meet if they ran back through the thruster.
    const apexX = x1 - start / Math.tan(theta);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, cy - start);
    ctx.lineTo(x1 + reach, cy - start - spread);
    ctx.lineTo(x1 + reach, cy + start + spread);
    ctx.lineTo(x1, cy + start);
    ctx.closePath();
    ctx.clip();
    // Across the beam: one gradient swept round that meeting point, densest down the middle. It
    // is painted once at its full strength. (Many faint layers laid over one another round to
    // steps, which showed as bands and a hard end.)
    const share = theta / Math.PI;
    const across = ctx.createConicGradient(-theta, apexX, cy);
    const STOPS = 16;
    for (let k = 0; k <= STOPS; k++) across.addColorStop((k / STOPS) * share, css(colour, BEAM_PEAK * alpha * beamAcross(k / STOPS)));
    across.addColorStop(Math.min(1, share + 1e-4), css(colour, 0));
    ctx.fillStyle = across;
    ctx.fillRect(x1, cy - start - spread, reach, 2 * (start + spread));
    // Along the beam: thin it out with distance, down to nothing where it is last drawn.
    ctx.globalCompositeOperation = 'destination-out';
    const d0 = x1 - apexX;
    const along = ctx.createRadialGradient(apexX, cy, d0, apexX, cy, d0 + reach);
    along.addColorStop(0, 'rgba(0,0,0,0)');
    along.addColorStop(0.3, 'rgba(0,0,0,0.5)');
    along.addColorStop(0.7, 'rgba(0,0,0,0.85)');
    along.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = along;
    ctx.fillRect(x1, cy - start - spread, reach, 2 * (start + spread));
    ctx.restore();
  }

  // --- The body, cut away.
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = EDGE;
  if (type === 'ion') {
    // A can: the discharge chamber, where the propellant is ionised.
    const wall = Math.max(2, 0.04 * r);
    ctx.fillStyle = METAL;
    ctx.fillRect(x0, cy - r, len, 2 * r);
    ctx.fillStyle = '#10151a';
    ctx.fillRect(x0 + wall, cy - r + wall, len - wall, 2 * (r - wall));
    if (alpha > 0) {
      const glow = ctx.createLinearGradient(x0, 0, x1, 0);
      glow.addColorStop(0, css(colour, 0.15 * alpha));
      glow.addColorStop(1, css(colour, 0.7 * alpha));
      ctx.fillStyle = glow;
      ctx.fillRect(x0 + wall, cy - r + wall, len - wall, 2 * (r - wall));
    }
    ctx.strokeRect(x0, cy - r, len, 2 * r);
    // The cathode that feeds the discharge, on the back wall.
    ctx.fillStyle = METAL_DARK;
    ctx.fillRect(x0 + wall, cy - 0.08 * r, 0.22 * len, 0.16 * r);
    // Two grids across the mouth, close together: the screen grid and the accelerator grid.
    const gap = Math.max(3, 0.05 * r);
    ctx.setLineDash([Math.max(2, 0.06 * r), Math.max(2, 0.04 * r)]);
    ctx.lineWidth = Math.max(1.5, 0.02 * r);
    for (const [gx, tone] of [[x1, 'rgba(235,240,245,0.9)'], [x1 + gap, 'rgba(170,180,190,0.9)']] as const) {
      ctx.strokeStyle = tone;
      ctx.beginPath();
      ctx.moveTo(gx, cy - r);
      ctx.lineTo(gx, cy + r);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  } else if (type === 'mpd') {
    // An open cup: the anode is its wall, and the cathode a rod down its middle. The arc runs
    // from one to the other through the gas.
    const wall = Math.max(2, 0.12 * r);
    const back = 0.2 * len;
    ctx.fillStyle = '#d9d2c4';
    ctx.fillRect(x0, cy - r, back, 2 * r);
    ctx.strokeRect(x0, cy - r, back, 2 * r);
    ctx.fillStyle = '#10151a';
    ctx.fillRect(x0 + back, cy - r + wall, len - back, 2 * (r - wall));
    if (alpha > 0) {
      const glow = ctx.createLinearGradient(x0 + back, 0, x1, 0);
      glow.addColorStop(0, css(colour, 0.35 * alpha));
      glow.addColorStop(1, css(colour, 0.8 * alpha));
      ctx.fillStyle = glow;
      ctx.fillRect(x0 + back, cy - r + wall, len - back, 2 * (r - wall));
    }
    ctx.fillStyle = '#a0683a';
    for (const top of [cy - r, cy + r - wall]) {
      ctx.fillRect(x0 + back, top, len - back, wall);
      ctx.strokeRect(x0 + back, top, len - back, wall);
    }
    // The cathode, glowing hot at its tip when lit.
    const rod = 0.2 * r;
    ctx.fillStyle = METAL_DARK;
    ctx.fillRect(x0 + back, cy - rod, 0.6 * (len - back), 2 * rod);
    ctx.strokeRect(x0 + back, cy - rod, 0.6 * (len - back), 2 * rod);
    if (alpha > 0) {
      ctx.fillStyle = css([1, 0.85, 0.6], 0.8 * alpha);
      ctx.fillRect(x0 + back + 0.5 * (len - back), cy - rod, 0.1 * (len - back), 2 * rod);
    }
  } else if (disks) {
    // A stack of thin disks on a shaft along the engine, turned by a motor at the front. A
    // moderator block runs down each side; the disks' rims pass through a slot in it, which is
    // where the atoms split. A channel inside each block, wound with magnet coils, turns the
    // fragments out of the back. The middle of the stack is open, so the disks can cool.
    const motor = 0.1 * len;
    const inner = 0.62 * r;
    const rim = 0.72 * r;
    const xs = x0 + motor + 0.04 * len;
    const xe = x0 + 0.8 * len;
    for (const side of [-1, 1]) {
      const top = side < 0 ? cy - r : cy + inner;
      ctx.fillStyle = METAL;
      ctx.fillRect(x0 + motor, top, len - motor, r - inner);
      ctx.strokeRect(x0 + motor, top, len - motor, r - inner);
      // The coils, as a striped strip along the outside of the block.
      const coilTop = side < 0 ? cy - r : cy + 0.93 * r;
      const step = Math.max(4, 0.03 * len);
      ctx.fillStyle = '#a0683a';
      for (let x = x0 + motor + 0.3 * step; x < x1 - 0.6 * step; x += step) ctx.fillRect(x, coilTop, 0.6 * step, 0.07 * r);
      // The channel, and the slot the rims run in.
      ctx.fillStyle = '#10151a';
      const chan = cy + side * DISK_CHANNEL * r;
      ctx.fillRect(xs, chan - 0.06 * r, x1 - xs, 0.12 * r);
      ctx.fillRect(xs, side < 0 ? cy - rim : cy + inner, xe - xs, rim - inner);
      if (alpha > 0) {
        const glow = ctx.createLinearGradient(xs, 0, x1, 0);
        glow.addColorStop(0, css(colour, 0.15 * alpha));
        glow.addColorStop(1, css(colour, 0.85 * alpha));
        ctx.fillStyle = glow;
        ctx.fillRect(xs, chan - 0.06 * r, x1 - xs, 0.12 * r);
      }
    }
    // The motor and the shaft.
    ctx.fillStyle = METAL_DARK;
    ctx.fillRect(x0, cy - 0.3 * r, motor, 0.6 * r);
    ctx.strokeRect(x0, cy - 0.3 * r, motor, 0.6 * r);
    ctx.fillStyle = '#8a949c';
    ctx.fillRect(x0 + motor, cy - 0.04 * r, xe - x0 - motor + 0.03 * len, 0.08 * r);
    // The disks, edge-on: grey where they cool, glowing at the rims when the reactor runs.
    const count = Math.max(8, Math.min(36, Math.round((xe - xs) / 6)));
    const pitch = (xe - xs) / count;
    const thick = Math.max(1, 0.35 * pitch);
    for (let k = 0; k < count; k++) {
      const x = xs + (k + 0.5) * pitch - thick / 2;
      ctx.fillStyle = alpha > 0 ? css([0.66, 0.42, 0.36], 1) : '#8f99a3';
      ctx.fillRect(x, cy - inner, thick, 2 * inner);
      ctx.fillStyle = alpha > 0 ? css([1, 0.82, 0.54], 0.35 + 0.65 * alpha) : '#8f99a3';
      ctx.fillRect(x, cy - rim, thick, rim - inner);
      ctx.fillRect(x, cy + inner, thick, rim - inner);
    }
  } else if (type === 'fragment') {
    // A squat drum of moderator round a bore. The dust cloud hangs in the bore, glowing white-hot
    // when the reactor runs, and a magnet coil at each end of the bore steers the fragments out.
    const bore = FRAGMENT_BORE * r;
    const back = 0.14 * len;
    ctx.fillStyle = METAL;
    ctx.fillRect(x0, cy - r, len, 2 * r);
    ctx.strokeRect(x0, cy - r, len, 2 * r);
    ctx.fillStyle = '#10151a';
    ctx.fillRect(x0 + back, cy - bore, len - back, 2 * bore);
    // The dust: a dim grey haze cold, white-hot lit.
    const cx = x0 + back + 0.45 * (len - back);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + back, cy - bore, len - back, 2 * bore);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.scale((0.5 * (len - back)) / bore, 1);
    const cloud = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.92 * bore);
    cloud.addColorStop(0, alpha > 0 ? css([1, 0.97, 0.88], 0.95 * alpha) : 'rgba(150,160,170,0.35)');
    cloud.addColorStop(0.6, alpha > 0 ? css(colour, 0.6 * alpha) : 'rgba(150,160,170,0.2)');
    cloud.addColorStop(1, css(colour, 0));
    ctx.fillStyle = cloud;
    ctx.beginPath();
    ctx.arc(0, 0, 0.92 * bore, 0, 2 * Math.PI);
    ctx.fill();
    ctx.restore();
    // The coils, cut through above and below the bore.
    const coil = Math.min(0.3 * r, 0.22 * len);
    ctx.fillStyle = '#a0683a';
    for (const cxl of [x0 + back, x1 - coil]) {
      for (const top of [cy - bore - coil, cy + bore]) {
        ctx.fillRect(cxl, top, coil, coil);
        ctx.strokeRect(cxl, top, coil, coil);
      }
    }
  } else if (type === 'vasimr') {
    // A ceramic tube down the middle, through a row of magnet coils. The first aerial turns the
    // gas to plasma, the second heats it, and the magnets' field opens out at the end as a nozzle.
    const tube = VASIMR_TUBE * r;
    const lining = Math.max(1.5, 0.05 * r);
    ctx.fillStyle = '#d9d2c4';
    ctx.fillRect(x0, cy - tube, len, 2 * tube);
    ctx.fillStyle = '#10151a';
    ctx.fillRect(x0, cy - tube + lining, len, 2 * (tube - lining));
    if (alpha > 0) {
      const glow = ctx.createLinearGradient(x0, 0, x1, 0);
      glow.addColorStop(0, css(colour, 0.05 * alpha));
      glow.addColorStop(0.35, css(colour, 0.45 * alpha));
      glow.addColorStop(1, css(colour, 0.9 * alpha));
      ctx.fillStyle = glow;
      ctx.fillRect(x0, cy - tube + lining, len, 2 * (tube - lining));
    }
    ctx.strokeRect(x0, cy - tube, len, 2 * tube);
    for (const t of [0.06, 0.4, 0.74]) {
      for (const top of [cy - r, cy + 0.55 * r]) {
        ctx.fillStyle = '#a0683a';
        ctx.fillRect(x0 + t * len, top, 0.2 * len, 0.45 * r);
        ctx.strokeRect(x0 + t * len, top, 0.2 * len, 0.45 * r);
      }
    }
    // The two aerials, as bands round the tube between the coils.
    ctx.fillStyle = METAL;
    for (const t of [0.29, 0.63]) ctx.fillRect(x0 + t * len, cy - tube - lining, 0.08 * len, 2 * (tube + lining));
  } else {
    // A disc with a ring-shaped channel in its face, round a centre pole.
    const inner = HALL_CHANNEL_INNER * r;
    const depth = 0.55 * len;
    ctx.fillStyle = METAL;
    ctx.fillRect(x0, cy - r, len, 2 * r);
    ctx.strokeRect(x0, cy - r, len, 2 * r);
    for (const side of [-1, 1]) {
      const top = side < 0 ? cy - 0.94 * r : cy + inner;
      const height = 0.94 * r - inner;
      // The channel, lined with ceramic, and the glow of the gas being ionised in it.
      ctx.fillStyle = '#d9d2c4';
      ctx.fillRect(x1 - depth, top, depth, height);
      ctx.fillStyle = '#10151a';
      const lining = Math.max(1.5, 0.12 * height);
      ctx.fillRect(x1 - depth + lining, top + lining, depth - lining, height - 2 * lining);
      if (alpha > 0) {
        const glow = ctx.createLinearGradient(x1 - depth, 0, x1, 0);
        glow.addColorStop(0, css(colour, 0.1 * alpha));
        glow.addColorStop(1, css(colour, 0.85 * alpha));
        ctx.fillStyle = glow;
        ctx.fillRect(x1 - depth + lining, top + lining, depth - lining, height - 2 * lining);
      }
      // The magnet coil behind the channel.
      ctx.fillStyle = '#a0683a';
      ctx.fillRect(x0 + 0.12 * len, top + 0.15 * height, 0.22 * len, 0.7 * height);
    }
    // The centre pole's coil.
    ctx.fillStyle = '#a0683a';
    ctx.fillRect(x0 + 0.12 * len, cy - 0.35 * inner, 0.5 * len, 0.7 * inner);
  }

  // --- The neutraliser: a small cathode beside the thruster that feeds electrons into the beam,
  // so the spacecraft does not charge up.
  // The plasma thrusters need none: what they throw out is already neutral.
  if (type === 'mpd' || type === 'vasimr' || type === 'fragment') {
    if (alpha > 0 && anim.plasma) {
      // What the simulated plume is, and how it differs from the real one.
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.font = '12px system-ui, sans-serif';
      ctx.textBaseline = 'bottom';
      // Centred under the picture; on a phone, where the scale and the zoom buttons take that line, above the scale.
      const lines = captionLines(anim.plasma.caption, widthPx);
      const narrow = lines.length > 1;
      ctx.textAlign = narrow ? 'left' : 'center';
      lines.forEach((line, i) => ctx.fillText(line, narrow ? 18 : widthPx / 2, heightPx - (narrow ? 44 : 16) - 15 * (lines.length - 1 - i)));
      ctx.textAlign = 'left';
    }
    drawScaleBar(ctx, view.ppm, heightPx);
    return;
  }
  const nLen = Math.max(10, 0.5 * len);
  const nR = Math.max(3, 0.07 * r);
  const nx = x1 - 0.7 * nLen;
  const ny = cy - r - nR - Math.max(4, 0.08 * r);
  ctx.fillStyle = METAL_DARK;
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1;
  ctx.fillRect(nx, ny - nR, nLen, 2 * nR);
  ctx.strokeRect(nx, ny - nR, nLen, 2 * nR);
  if (alpha > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const tip = ctx.createRadialGradient(nx + nLen, ny, 0, nx + nLen, ny, 6 * nR);
    tip.addColorStop(0, css([0.75, 0.85, 1], 0.6 * alpha));
    tip.addColorStop(1, css([0.75, 0.85, 1], 0));
    ctx.fillStyle = tip;
    ctx.beginPath();
    ctx.arc(nx + nLen, ny, 6 * nR, 0, 2 * Math.PI);
    ctx.fill();
    ctx.restore();
  }

  drawScaleBar(ctx, view.ppm, heightPx);
}
