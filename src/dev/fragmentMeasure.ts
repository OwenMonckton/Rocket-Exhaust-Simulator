// Stage 2's measuring: the share of fission fragments the dust engine's magnets steer out of the
// bore. Run with: npx vite-node src/dev/fragmentMeasure.ts [fissions] [case ...]
import { fragmentCount, studyFragmentEngine, type StudyMagnets } from '../physics/fragmentPaths';

declare const process: { argv: string[] };

const CASES: Record<string, StudyMagnets> = {
  'as described (1 T)': {},
  'no magnets': { fieldT: 0, mirrorT: 0, nozzleT: 0 },
  'no mirror magnet': { mirrorT: 0 },
  'mirror magnet x3': { mirrorT: 3 },
  'no nozzle coils': { nozzleT: 0 },
  'side coil only': { mirrorT: 0, nozzleT: 0 },
  'half the field': { fieldT: 0.5, mirrorT: 0.5, nozzleT: 0.5 },
  'twice the field': { fieldT: 2, mirrorT: 2, nozzleT: 2 },
  'seven times the field': { fieldT: 7, mirrorT: 7, nozzleT: 7 },
  'mirror reversed (cusp)': { mirrorT: -1 },
  'mirror reversed x3': { mirrorT: -3 },
  'mirror reversed x3, 7x': { fieldT: 7, mirrorT: -21, nozzleT: 7 },
};

const fissions = Number(process.argv[2] ?? 500);
const wanted = process.argv.slice(3);
const pct = (v: number) => (100 * v).toFixed(1).padStart(5) + '%';
console.log(`${fissions} fissions (${2 * fissions} fragments) a run, seeds 1 and 2`);
for (const [name, magnets] of Object.entries(CASES)) {
  if (wanted.length && !wanted.some((w) => name.includes(w))) continue;
  const engine = studyFragmentEngine(magnets);
  for (const seed of [1, 2]) {
    const t0 = Date.now();
    const c = fragmentCount(engine, fissions, seed);
    const n = c.fragments;
    console.log(
      `${name.padEnd(24)} seed ${seed}: out ${pct(c.shareOut)} energy ${pct(c.energyShareOut)} push ${pct(c.pushShare)} | walls fwd ${pct(c.wall.forward / n)} side ${pct(c.wall.side / n)} aft ${pct(c.wall.aft / n)} bore ${pct(c.wall.bore / n)} nozzle ${pct(c.wall.nozzle / n)} | circling ${pct(c.circling / n)} | lean mean ${c.meanAngleDeg.toFixed(1)} 90% ${c.angle90Deg.toFixed(1)} deg | drift speed ${c.worstSpeedDrift.toExponential(1)} spin ${c.worstSpinDrift.toExponential(1)} | sum ${c.out + c.wall.forward + c.wall.side + c.wall.aft + c.wall.bore + c.wall.nozzle + c.circling}/${n} | ${((Date.now() - t0) / 1000).toFixed(1)} s`,
    );
  }
}
