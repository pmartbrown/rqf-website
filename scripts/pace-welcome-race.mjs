#!/usr/bin/env node
/**
 * Heavy seeded race run for the welcome poller. No network: mocked Sheet and
 * Gmail in virtual time (test/pace-welcome-sim.mjs), fake @example.net data.
 *
 *   node scripts/pace-welcome-race.mjs [--seeds 1000] [--from 1] [--verbose-fail]
 *
 * 1. Chaos: two instances (a third after a simulated crash in ~30% of runs),
 *    2 or 5 rows, a storm phase with 0 to 7.5 s Sheet and Gmail latency, Sheet
 *    429/503, Gmail 429/503 (some 503s did send), send timeouts that land late,
 *    late Sheet writes, clock skew up to +-10 s, random start gaps, then a calm
 *    phase. Pass = every address delivered exactly once and every row marked.
 * 2. The audit's race4 grid (432 configs) with the shared S1 lock and with a
 *    private lock per instance (per-row claim alone).
 * Exits 1 on any failure.
 */
import { chaosRun, race4Run } from "../test/pace-welcome-sim.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const seeds = Number(arg("--seeds", 1000));
const from = Number(arg("--from", 1));
const verbose = process.argv.includes("--verbose-fail");

const t0 = Date.now();
let chaosFail = 0;
let deliveries = 0;
let doubles = 0;
const shapes = { rows2: 0, rows5: 0, crash: 0, isolate: 0, ghost: 0, grace0: 0 };
for (let seed = from; seed < from + seeds; seed++) {
  const r = await chaosRun(seed);
  deliveries += r.deliveries;
  doubles += r.summary.double.length;
  shapes[r.info.n === 2 ? "rows2" : "rows5"]++;
  if (r.info.crash) shapes.crash++;
  if (r.info.isolate) shapes.isolate++;
  if (r.info.ghost) shapes.ghost++;
  if (r.info.grace === 0) shapes.grace0++;
  if (!r.ok) {
    chaosFail++;
    console.log(`chaos FAIL seed=${seed} ${JSON.stringify(r.summary)} ${JSON.stringify(r.info)}`);
    if (verbose) console.log(r.logs.join("\n"));
  }
}
console.log(`chaos: ${seeds} seeded runs, ${chaosFail} failed, ${deliveries} emails delivered, ${doubles} double sends; ${JSON.stringify(shapes)}`);

let gridRuns = 0;
let gridFail = 0;
for (const isolateLock of [false, true]) {
  for (const gapMs of [0, 100, 250, 500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7000]) {
    for (const slowWriteMs of [2000, 4000, 5000, 6000, 7000, 7500]) {
      for (const profileSlowMs of [0, 1000, 2000, 2500, 3000, 5000]) {
        const s = await race4Run({ gapMs, slowWriteMs, profileSlowMs, isolateLock });
        gridRuns++;
        if (s.double.length || s.unsent.length || s.unmarked.length) {
          gridFail++;
          console.log(`race4 FAIL ${JSON.stringify({ isolateLock, gapMs, slowWriteMs, profileSlowMs, s })}`);
        }
      }
    }
  }
}
console.log(`race4 grid: ${gridRuns} runs, ${gridFail} failed`);
console.log(`total: ${seeds + gridRuns} runs in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(chaosFail || gridFail ? 1 : 0);
