// The fission fragment rocket with its fragments followed: the engine cut away as the sums have
// it (src/physics/fragmentPaths.ts), and single fragments running along the paths worked out for
// them (fragmentSpecks.ts). Drawn on the 2D canvas, in place of the drawn beam and the drawn drum.
import type { EngineConfig, RGB, SimResult } from '../physics/types';
import { beamAlpha, beamColour } from './beamView';
import { css, drawScaleBar } from './drawUtil';
import { showSpeed, speckAt, speckCaption, speckDistance, wrapSentences, type SpeckPool } from './fragmentSpecks';
import { engineProfile, type View } from './geometry';

const METAL = '#5b6670';
const EDGE = 'rgba(255,255,255,0.55)';
const COPPER = '#a0683a';
const DARK = '#10151a';
/** Under this width the line under the picture goes at the left, above the scale, clear of the zoom buttons. */
const NARROW_PX = 560;
/** Under this height, as on a phone, the picture is framed less close and says what it is in fewer words. */
export const SPECK_SHORT_PX = 360;

export interface SpeckAnim {
  /** 0 to 1: how far the reactor has run up */
  fire: number;
  timeS: number;
  pool: SpeckPool;
}

export function drawFragmentStudy(
  ctx: CanvasRenderingContext2D,
  cfg: EngineConfig,
  result: SimResult,
  view: View,
  anim: SpeckAnim,
  widthPx: number,
  heightPx: number,
): void {
  const { pool } = anim;
  const e = pool.engine;
  const layout = e.layout!;
  const ppm = view.ppm;
  const cy = view.centreY;
  const exitX = e.chamberLengthM + e.boreLengthM;
  // The bore's mouth sits where the engine's aft face is in the app's own layout.
  const aft = view.originX + engineProfile(cfg).length * ppm;
  const sx = (x: number) => aft - (exitX - x) * ppm;
  const colour = beamColour(cfg);
  const alpha = beamAlpha(result, cfg, anim.fire);
  const k = pool.diameterM / 5.7;

  // --- The moderator block, and the hollow in it: the flat drum the dust hangs in, and the bore.
  const bx0 = sx(layout.block.fromM), bx1 = sx(layout.block.toM);
  const br = layout.block.radiusM * ppm;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = EDGE;
  ctx.fillStyle = METAL;
  ctx.fillRect(bx0, cy - br, bx1 - bx0, 2 * br);
  ctx.strokeRect(bx0, cy - br, bx1 - bx0, 2 * br);
  const dx0 = sx(0), dx1 = sx(e.chamberLengthM);
  const dr = e.chamberRadiusM * ppm;
  const bore = e.boreRadiusM * ppm;
  ctx.fillStyle = DARK;
  ctx.fillRect(dx0, cy - dr, dx1 - dx0, 2 * dr);
  ctx.fillRect(dx1 - 0.5, cy - bore, bx1 - dx1 + 1.5, 2 * bore);
  // The dust: a dim grey haze cold, white-hot when the reactor runs.
  const haze = ctx.createLinearGradient(0, cy - dr, 0, cy + dr);
  const mid = alpha > 0 ? css([1, 0.97, 0.88], 0.22 * alpha) : 'rgba(150,160,170,0.3)';
  const rim = alpha > 0 ? css(colour, 0.06 * alpha) : 'rgba(150,160,170,0.08)';
  haze.addColorStop(0, rim);
  haze.addColorStop(0.5, mid);
  haze.addColorStop(1, rim);
  ctx.fillStyle = haze;
  const inset = 0.16 * (dx1 - dx0);
  ctx.fillRect(dx0 + inset, cy - 0.96 * dr, dx1 - dx0 - 2 * inset, 1.92 * dr);
  // The heat shield lining the drum.
  ctx.strokeStyle = 'rgba(200,96,70,0.9)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(dx1, cy - bore);
  ctx.lineTo(dx1, cy - dr);
  ctx.lineTo(dx0, cy - dr);
  ctx.lineTo(dx0, cy + dr);
  ctx.lineTo(dx1, cy + dr);
  ctx.lineTo(dx1, cy + bore);
  ctx.stroke();

  // --- The nozzle's frame: a line from the bore's lip out through each coil, above and below.
  const nozzle = layout.coils.filter((c) => c.part === 'nozzle');
  if (nozzle.length > 0) {
    ctx.strokeStyle = 'rgba(160,170,180,0.45)';
    ctx.lineWidth = 1;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(bx1, cy + side * (e.boreRadiusM + 0.3 * k) * ppm);
      for (const c of nozzle) ctx.lineTo(sx(c.x), cy + side * c.r * ppm);
      ctx.stroke();
    }
  }

  // --- The fragments. Each runs its own path over and over, out of step with the rest.
  if (alpha > 0 && pool.paths.length > 0) {
    const speed = showSpeed(pool.diameterM);
    const tailM = 0.07 * pool.diameterM;
    const flashM = 0.15 * speed;
    const light: RGB = [0.5 + 0.5 * colour[0], 0.5 + 0.5 * colour[1], 0.5 + 0.5 * colour[2]];
    const heavy: RGB = [colour[0], 0.75 * colour[1], 0.55 * colour[2]];
    const dot = Math.max(0.8, Math.min(1.6, 0.009 * pool.diameterM * ppm));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineWidth = dot;
    pool.paths.forEach((path, i) => {
      const d = speckDistance(path, i, anim.timeS, speed);
      const tint = path.heavy ? heavy : light;
      if (d > path.lengthM) {
        // Where it struck: a spark that dies away.
        if (path.fate !== 'wall' || d - path.lengthM > flashM) return;
        const fade = 1 - (d - path.lengthM) / flashM;
        const n = path.pts.length;
        ctx.fillStyle = css([1, 0.75, 0.5], 0.45 * alpha * fade);
        ctx.beginPath();
        ctx.arc(sx(path.pts[n - 3]), cy - path.pts[n - 2] * ppm, dot * (1 + 0.8 * (1 - fade)), 0, 2 * Math.PI);
        ctx.fill();
        return;
      }
      const at = speckAt(path, d);
      const from = speckAt(path, Math.max(0, d - tailM));
      if (!at || !from) return;
      // One that leaves, or is still going round when its path was cut short, fades out toward the end.
      const fade = path.fate === 'wall' ? 1 : Math.min(1, (path.lengthM - d) / (0.2 * path.lengthM));
      ctx.strokeStyle = css(tint, 0.45 * alpha * fade);
      ctx.beginPath();
      ctx.moveTo(sx(from[0]), cy - from[1] * ppm);
      ctx.lineTo(sx(at[0]), cy - at[1] * ppm);
      ctx.stroke();
      ctx.fillStyle = css(tint, 0.95 * alpha * fade);
      ctx.beginPath();
      ctx.arc(sx(at[0]), cy - at[1] * ppm, dot, 0, 2 * Math.PI);
      ctx.fill();
    });
    ctx.restore();
  }

  // --- The coils, cut through: copper squares where the sums have each turn.
  const size = Math.max(3, 0.2 * k * ppm);
  ctx.fillStyle = COPPER;
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1;
  for (const c of layout.coils) {
    const x = sx(c.x);
    for (const side of [-1, 1]) {
      const y = cy + side * c.r * ppm;
      // The side winding lies on the block's skin and the mirror magnet on its forward face; a nozzle coil stands in the open.
      const cx = c.part === 'mirror' ? x - size / 2 : Math.min(Math.max(x, bx0 + size / 2), c.part === 'side' ? bx1 - size / 2 : Infinity);
      const yc = c.part === 'side' ? y + (side * size) / 2 : y;
      ctx.fillRect(cx - size / 2, yc - size / 2, size, size);
      ctx.strokeRect(cx - size / 2, yc - size / 2, size, size);
    }
  }

  // --- What the picture is, under it.
  if (alpha > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    const narrow = widthPx < NARROW_PX;
    const lines = wrapSentences(speckCaption(pool, heightPx < SPECK_SHORT_PX), narrow ? widthPx - 130 : widthPx - 280, (s) => ctx.measureText(s).width);
    ctx.textAlign = narrow ? 'left' : 'center';
    lines.forEach((line, i) => ctx.fillText(line, narrow ? 18 : widthPx / 2, heightPx - (narrow ? 44 : 14) - 15 * (lines.length - 1 - i)));
    ctx.textAlign = 'left';
  }
  drawScaleBar(ctx, ppm, heightPx);
}
