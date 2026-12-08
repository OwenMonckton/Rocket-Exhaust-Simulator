// The picture of a nuclear pulse engine: the end of the ship, its shock absorbers and pusher
// plate, and each charge going off behind it. Drawn on the 2D canvas. With the blast simulated,
// the gas is drawn from the gas solver's grid on the layer underneath (plume.ts, blast.frag.ts)
// and this leaves out the shell, the fireball and the glow on the plate's face.
//
// The plate's swing is shown at its true speed, about a pulse a second. The blast itself is over
// in a fraction of a thousandth of a second, so it is slowed to take a quarter of a second on
// screen, and a caption says by how much.
import { BLAST_SHARE, CONE_HALF, KT_J, type PulseFigures } from '../physics/pulse';
import type { EngineConfig, RGB, SimResult } from '../physics/types';
import { css, drawFailure, drawScaleBar, lerp3 } from './drawUtil';
import type { EngineAnim } from './engineView';
import { engineProfile, type View } from './geometry';

/** Seconds on screen from a charge going off to its blast reaching the plate. */
export const ARRIVAL_S = 0.25;
/** Seconds on screen a charge takes to travel from the plate out to where it goes off. */
const CHARGE_S = 0.3;
/** Seconds the flash lasts on screen. */
const FLASH_S = 0.12;
/** Seconds after it arrives over which what is left of the blast fades. */
const FADE_S = 0.4;

/** The Sedov-Taylor constant for air: a point blast's radius is this x (energy x time squared / density) to the fifth root. */
const SEDOV = 1.03;

/**
 * How far the front of the blast has got, m, a time `t` (real seconds) after the charge went off.
 * In a vacuum the debris keeps its speed. In air it is stopped within metres, and what spreads is
 * a fireball, which slows as it grows.
 */
export function shellRadius(t: number, cfg: EngineConfig, result: SimResult): number {
  const p = result.pulse;
  if (!p || !(t > 0)) return 0;
  const free = p.debrisSpeed * t;
  if (!p.inAir) return free;
  const ball = SEDOV * ((BLAST_SHARE * cfg.pulseYieldKt * KT_J * t * t) / p.airDensity) ** 0.2;
  return Math.min(free, ball);
}

/** How long the front of the blast takes to reach the plate, real seconds. */
export function blastArrival(cfg: EngineConfig, result: SimResult): number {
  const p = result.pulse;
  if (!p) return 0;
  const L = cfg.pulseStandoffM;
  const free = L / p.debrisSpeed;
  if (!p.inAir) return free;
  const ball = Math.sqrt((p.airDensity * (L / SEDOV) ** 5) / (BLAST_SHARE * cfg.pulseYieldKt * KT_J));
  return Math.max(free, ball);
}

/** How many times the blast is slowed down to be seen. */
export function slowdown(cfg: EngineConfig, result: SimResult): number {
  const t = blastArrival(cfg, result);
  return t > 0 ? ARRIVAL_S / t : 0;
}

/** The line under the blast that says how far it has been slowed, to two figures. */
export function pulseCaption(cfg: EngineConfig, result: SimResult): string {
  return slowdownCaption(slowdown(cfg, result), result.pulse?.inAir === true);
}

/** The same line for a slowdown worked out some other way, such as the one the gas simulation achieved. */
export function slowdownCaption(slow: number, inAir: boolean): string {
  const air = inAir ? ': a fireball in this air' : '';
  // In thick air over a long standoff the fireball takes seconds to arrive, and is hurried instead.
  if (slow > 0 && slow < 1) return `Blast shown ${Number((1 / slow).toPrecision(2)).toLocaleString('en-US')} times faster than life${air}`;
  return `Blast slowed ${Number(slow.toPrecision(2)).toLocaleString('en-US')} times${air}`;
}

/**
 * Where one cycle has got to, `t` seconds (on screen) after a charge went off, with `periodS`
 * between charges. `charge` is how far the next charge has travelled out to its place (0 when
 * there is none on its way), `flash` how bright the flash still is, `shell` how far the blast has
 * got toward the plate (1 once it has arrived), and `sinceKick` the seconds since a blast last
 * struck the plate. `arrivalS` is the seconds on screen the blast takes to arrive (the drawn
 * blast's, unless the gas simulation's is asked for).
 */
export function cyclePhase(t: number, periodS: number, arrivalS = ARRIVAL_S): { charge: number; flash: number; shell: number; sinceKick: number } {
  const tau = ((t % periodS) + periodS) % periodS;
  const out = Math.min(CHARGE_S, 0.6 * periodS);
  return {
    charge: tau > periodS - out ? (tau - (periodS - out)) / out : 0,
    flash: Math.max(0, 1 - tau / FLASH_S),
    shell: Math.min(1, tau / arrivalS),
    sinceKick: tau >= arrivalS ? tau - arrivalS : tau + periodS - arrivalS,
  };
}

/**
 * The moment of the cycle that is drawn, seconds after a charge went off. For anyone who has
 * asked for less motion it is always the moment the blast arrives: a steady picture, nothing pulsing.
 */
export function shownTau(timeS: number, periodS: number, still: boolean): number {
  return still ? ARRIVAL_S : ((timeS % periodS) + periodS) % periodS;
}

/**
 * How far the plate has swung toward the ship, m, `t` seconds after a kick. The absorbers push
 * back steadily: it leaves at half the kick, is slowed, and is back, at half the kick the other
 * way, in time for the next. Furthest at half time: kick x period / 8.
 */
export function plateOffset(t: number, kick: number, periodS: number): number {
  const u = Math.min(1, Math.max(0, t / periodS));
  return (kick * periodS * u * (1 - u)) / 2;
}

/**
 * How far the drawn plate has swung toward the ship, m, `sinceKick` seconds after a kick, with the
 * engine run up to `fire`. It never goes further than the absorbers let it in the picture.
 */
export function plateSwing(cfg: EngineConfig, p: Pick<PulseFigures, 'kick' | 'periodS'>, fire: number, sinceKick: number): number {
  const layout = engineProfile(cfg).pulse;
  if (!layout) return 0;
  const room = layout.plateX - layout.shipLen - 0.1 * cfg.exitDia;
  return Math.min(room, Math.min(1, fire) * plateOffset(sinceKick, p.kick, p.periodS));
}

/**
 * Where the cylinder fixed to the ship ends, along the engine. At rest it covers a little over
 * half the gap to the plate. It telescopes: as the plate swings in and the rod's far end comes
 * closer than that, the cylinder closes up with it, so it never reaches through the plate.
 */
export function absorberSleeve(shipEnd: number, restPlate: number, rodEnd: number): number {
  return Math.min(shipEnd + 0.55 * (restPlate - shipEnd), rodEnd);
}

/**
 * Where the debris that struck the plate may be drawn, as rectangles in pixels: anywhere behind
 * where the plate's face stood at rest, and, once the plate has swung in from there, the strip
 * between the two, no wider than the plate. So it stays against the plate and none passes its rim.
 */
export function struckRegion(restFace: number, plateBack: number, cy: number, R: number, widthPx: number, heightPx: number): { x: number; y: number; w: number; h: number }[] {
  return [
    { x: restFace, y: 0, w: widthPx - restFace, h: heightPx },
    { x: plateBack, y: cy - R, w: Math.max(0, restFace - plateBack), h: 2 * R },
  ];
}

/** How loud the thump of a pulse still is, 0 to 1, `t` seconds after it struck. */
export function thump(t: number): number {
  return Math.exp(-Math.max(0, t) / 0.11);
}

const METAL = '#5b6670';
const METAL_DARK = '#39424a';
const EDGE = 'rgba(255,255,255,0.55)';
/** Tungsten plasma: white hot, cooling through a pale blue-violet. */
export const PLASMA: RGB = [0.72, 0.78, 1];
/** A fireball in air: white hot, cooling through yellow. */
export const FIREBALL: RGB = [1, 0.8, 0.42];
/** What it cools to before it is gone. */
export const EMBER: RGB = [1, 0.5, 0.18];
const WHITE: RGB = [1, 1, 1];

/** True when the person has asked for less motion: the blast is then held still, and drawn. */
export const prefersCalm = (): boolean => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

export function drawPulseEngine(
  ctx: CanvasRenderingContext2D,
  cfg: EngineConfig,
  result: SimResult,
  view: View,
  anim: Pick<EngineAnim, 'fire' | 'timeS' | 'failure' | 'failT' | 'blastSimulated' | 'arrivalS' | 'sinceKickS' | 'blastCaption'>,
  widthPx: number,
  heightPx: number,
): void {
  const profile = engineProfile(cfg);
  const layout = profile.pulse!;
  const p = result.pulse;
  const ppm = view.ppm;
  const X = (x: number) => view.originX + x * ppm;
  const cy = view.centreY;
  const R = (cfg.exitDia / 2) * ppm;
  const lit = anim.fire > 0 && !anim.failure && !!p;
  const still = prefersCalm();
  // The gas solver's grid is drawing the gas underneath: no shell, fireball or glow on the face here.
  const gasDrawn = !!anim.blastSimulated;
  // Held still, the blast has just arrived, no charge is on its way and the plate's face glows at half.
  const phase = !lit ? null : still ? { charge: 0, flash: 0, shell: 1, sinceKick: FADE_S / 2 } : cyclePhase(anim.timeS, p!.periodS, anim.arrivalS);
  // The plate rides its absorbers. It never goes further than they let it in the picture.
  const swing = lit && !still ? plateSwing(cfg, p!, anim.fire, anim.sinceKickS ?? phase!.sinceKick) : 0;
  const plateFront = X(layout.plateX - swing);
  const plateBack = X(profile.length - swing);
  const plateW = Math.max(3, plateBack - plateFront);
  const chargeX = X(profile.length + cfg.pulseStandoffM);

  // --- The blast: behind the engine, so the plate stands dark against it.
  if (lit && !gasDrawn) {
    const colour = p!.inAir ? FIREBALL : PLASMA;
    const tau = shownTau(anim.timeS, p!.periodS, still);
    const real = (tau / ARRIVAL_S) * blastArrival(cfg, result);
    const reach = shellRadius(real, cfg, result) * ppm;
    const fade = tau <= ARRIVAL_S ? 1 : Math.max(0, 1 - (tau - ARRIVAL_S) / FADE_S);
    const strength = Math.min(1, anim.fire) * fade * (still ? 0.6 : 1);
    if (reach > 1 && strength > 0.01) {
      const cool = Math.min(1, tau / (ARRIVAL_S + FADE_S));
      const tone = lerp3(WHITE, colour, cool);
      ctx.save();
      // The plate stops what strikes it: nothing of the blast is drawn in its shadow.
      ctx.beginPath();
      ctx.rect(plateBack, 0, widthPx - plateBack, heightPx);
      ctx.rect(0, 0, plateBack, cy - R);
      ctx.rect(0, cy + R, plateBack, heightPx - (cy + R));
      ctx.clip();
      if (p!.inAir) {
        // A ball of fire, brightest at its heart.
        // It stays lit longer than debris in a vacuum does, cooling from white through yellow to orange.
        const glow = Math.min(1, anim.fire) * Math.sqrt(fade);
        const core = lerp3(WHITE, FIREBALL, 0.7 * cool);
        const edge = lerp3(FIREBALL, EMBER, cool);
        const ball = ctx.createRadialGradient(chargeX, cy, 0, chargeX, cy, reach);
        ball.addColorStop(0, css(core, 0.97 * glow));
        ball.addColorStop(0.55, css(lerp3(core, edge, 0.5), 0.95 * glow));
        ball.addColorStop(0.9, css(edge, 0.8 * glow));
        ball.addColorStop(1, css(edge, 0));
        ctx.fillStyle = ball;
        ctx.beginPath();
        ctx.arc(chargeX, cy, reach, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // A thin shell all round, and the debris itself: a dense cap of it in the cone toward the plate.
        const shell = ctx.createRadialGradient(chargeX, cy, 0.72 * reach, chargeX, cy, reach);
        shell.addColorStop(0, css(tone, 0));
        shell.addColorStop(0.8, css(tone, 0.16 * strength));
        shell.addColorStop(1, css(tone, 0));
        ctx.fillStyle = shell;
        ctx.beginPath();
        ctx.arc(chargeX, cy, reach, 0, Math.PI * 2);
        ctx.fill();
        const cap = ctx.createRadialGradient(chargeX, cy, 0.55 * reach, chargeX, cy, reach);
        cap.addColorStop(0, css(tone, 0));
        cap.addColorStop(0.75, css(tone, 0.85 * strength));
        cap.addColorStop(1, css(WHITE, 0.95 * strength));
        ctx.fillStyle = cap;
        const wedge = (from: number, to: number) => {
          ctx.beginPath();
          ctx.moveTo(chargeX, cy);
          ctx.arc(chargeX, cy, reach, from, to);
          ctx.closePath();
          ctx.fill();
        };
        // The part of the cone the plate fills is stopped at the plate. Any of it wider than the
        // plate misses, and flies on past.
        const struck = Math.min(CONE_HALF, Math.atan(cfg.exitDia / 2 / cfg.pulseStandoffM));
        if (CONE_HALF > struck + 1e-6) {
          wedge(Math.PI - CONE_HALF, Math.PI - struck);
          wedge(Math.PI + struck, Math.PI + CONE_HALF);
        }
        // It is stopped by the plate, and follows it in as the plate swings toward the ship.
        ctx.beginPath();
        for (const r of struckRegion(X(profile.length), plateBack, cy, R, widthPx, heightPx)) ctx.rect(r.x, r.y, r.w, r.h);
        ctx.clip();
        wedge(Math.PI - struck, Math.PI + struck);
      }
      ctx.restore();
    }
  }
  if (lit) {
    // The flash where the charge went off. Steady, not a pop, for anyone who has asked for less motion.
    const flash = still ? 0.35 : phase!.flash;
    if (flash > 0.01) {
      const size = Math.max(10, 0.5 * R);
      const glow = ctx.createRadialGradient(chargeX, cy, 0, chargeX, cy, size);
      glow.addColorStop(0, css(WHITE, Math.min(1, anim.fire) * flash));
      glow.addColorStop(1, css(WHITE, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(chargeX - size, cy - size, 2 * size, 2 * size);
    }
    // The next charge on its way out to its place.
    if (phase!.charge > 0) {
      const cx = plateBack + (chargeX - plateBack) * phase!.charge;
      const len = Math.max(5, 0.045 * cfg.exitDia * ppm);
      ctx.fillStyle = '#c9ced4';
      ctx.fillRect(cx - len / 2, cy - len / 4, len, len / 2);
    }
  }

  // --- The end of the ship.
  const shipR = layout.shipRadius * ppm;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = EDGE;
  ctx.fillStyle = METAL;
  ctx.fillRect(X(0) - 0.5 * shipR, cy - shipR, X(layout.shipLen) - X(0) + 0.5 * shipR, 2 * shipR);
  ctx.strokeRect(X(0) - 0.5 * shipR, cy - shipR, X(layout.shipLen) - X(0) + 0.5 * shipR, 2 * shipR);
  // The tube the charges are fired down, through the middle of everything.
  const bore = Math.max(2, 0.03 * cfg.exitDia * ppm);
  ctx.fillStyle = '#10151a';
  ctx.fillRect(X(0) - 0.5 * shipR, cy - bore, X(layout.shipLen) - X(0) + 0.5 * shipR, 2 * bore);

  // --- The shock absorbers: pistons from the ship, and a ring of gas-filled tyres behind the plate.
  const shipEnd = X(layout.shipLen);
  const tyres = Math.max(4, 0.07 * cfg.exitDia * ppm);
  const rodEnd = plateFront - tyres;
  for (const side of [-1, 1]) {
    for (const at of [0.45, 0.8]) {
      const y = cy + side * at * shipR;
      const sleeve = Math.max(2, 0.05 * shipR);
      // The cylinder is fixed to the ship; the rod slides into it as the plate comes forward.
      const sleeveEnd = absorberSleeve(shipEnd, X(layout.plateX), rodEnd);
      ctx.fillStyle = '#c9ced4';
      ctx.fillRect(sleeveEnd, y - sleeve / 2, Math.max(0, rodEnd - sleeveEnd), sleeve);
      ctx.fillStyle = METAL_DARK;
      ctx.fillRect(shipEnd, y - sleeve, sleeveEnd - shipEnd, 2 * sleeve);
      ctx.strokeRect(shipEnd, y - sleeve, sleeveEnd - shipEnd, 2 * sleeve);
      // The joints of its stages, which close up as it shortens.
      for (const at of [1 / 3, 2 / 3]) {
        const jx = shipEnd + at * (sleeveEnd - shipEnd);
        ctx.beginPath();
        ctx.moveTo(jx, y - sleeve);
        ctx.lineTo(jx, y + sleeve);
        ctx.stroke();
      }
    }
  }
  // The frame the pistons push on, and the tyres between it and the plate.
  ctx.fillStyle = METAL;
  const frame = Math.max(2, 0.012 * cfg.exitDia * ppm);
  ctx.fillRect(rodEnd - frame, cy - 0.9 * R, frame, 1.8 * R);
  ctx.fillStyle = '#23262d';
  const rows = 5;
  for (let i = 0; i < rows; i++) {
    const y = cy - 0.86 * R + ((i + 0.5) / rows) * 1.72 * R;
    if (Math.abs(y - cy) < 1.5 * bore) continue;
    ctx.beginPath();
    ctx.ellipse(rodEnd + tyres / 2, y, tyres / 2, Math.min((0.8 * 1.72 * R) / rows / 2, tyres), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // --- The pusher plate, with the hole the charges leave through.
  ctx.fillStyle = METAL;
  ctx.fillRect(plateFront, cy - R, plateW, 2 * R);
  ctx.strokeRect(plateFront, cy - R, plateW, 2 * R);
  ctx.fillStyle = '#10151a';
  ctx.fillRect(plateFront, cy - bore, plateW, 2 * bore);
  // Its face lit where the blast has struck it.
  if (lit && !gasDrawn && phase!.sinceKick < FADE_S) {
    const glow = (1 - phase!.sinceKick / FADE_S) * Math.min(1, anim.fire);
    const span = R * Math.min(1, Math.sqrt(p!.caught) + 0.15);
    ctx.fillStyle = css(WHITE, 0.9 * glow);
    ctx.fillRect(plateBack - 1, cy - span, 3, 2 * span);
    const bloom = ctx.createLinearGradient(plateBack, 0, plateBack + 0.35 * R, 0);
    bloom.addColorStop(0, css(p!.inAir ? FIREBALL : PLASMA, 0.55 * glow));
    bloom.addColorStop(1, css(p!.inAir ? FIREBALL : PLASMA, 0));
    ctx.fillStyle = bloom;
    ctx.fillRect(plateBack, cy - span, 0.35 * R, 2 * span);
  }

  // --- How far the blast has been slowed, under where it goes off.
  if (lit) {
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    // Centred under the picture; on a phone, where the scale and the zoom buttons take that line, above the scale.
    const narrow = widthPx < 560;
    ctx.textAlign = narrow ? 'left' : 'center';
    // With the gas simulated, the slowdown it achieved, never one it only aimed for (blastCycle.ts).
    const caption = gasDrawn ? (anim.blastCaption ?? '') : pulseCaption(cfg, result);
    ctx.fillText(caption, narrow ? 18 : widthPx / 2, heightPx - (narrow ? 44 : 16));
    ctx.textAlign = 'left';
  }

  if (anim.failure) {
    // The plate is what breaks, or what strikes the ship.
    const at = anim.failure === 'absorberBottomed' ? shipEnd : plateFront;
    drawFailure(ctx, anim as EngineAnim, at, cy, [{ x: at, y: cy - 0.45 * R, seed: 3 }, { x: at, y: cy + 0.5 * R, seed: 11 }], Math.max(26, 0.5 * R), widthPx, heightPx);
  }
  drawScaleBar(ctx, ppm, heightPx);
}
