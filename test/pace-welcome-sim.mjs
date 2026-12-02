/**
 * Deterministic virtual-time simulator for the welcome poller: one shared fake
 * Sheet and one fake Gmail mailbox, several poller instances, seeded random
 * latencies, 429/5xx storms, timeouts, late ("ghost") writes, crashes and
 * clock skew. No network and no real timers: time only moves when every
 * instance is waiting. All data is fake (@example.net).
 *
 * Used by pace-welcome.test.mjs (small seeded batches) and
 * scripts/pace-welcome-race.mjs (500+ seeded runs).
 */
import crypto from "node:crypto";
import { _clearGoogleTokenCache } from "../lib/pace-google.mjs";
import { createWelcomePoller, formatMt } from "../lib/pace-welcome.mjs";

const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
export const SIM_SA = { client_email: "sim@test.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) };
export const SIM_START = Date.parse("2026-12-02T03:00:00Z"); // 8:00 PM MT Dec 1, 2026
export const SIM_ENV = {
  PACE_SHEET_ID: "sim-sheet",
  GOOGLE_SA_JSON: JSON.stringify(SIM_SA),
  PACE_WELCOME_ENABLED: "true",
  PACE_WELCOME_FROM_MT: "2026-12-01 13:00:00",
  PACE_WELCOME_GMAIL_CLIENT_ID: "simcid",
  PACE_WELCOME_GMAIL_CLIENT_SECRET: "simsecret",
  PACE_WELCOME_GMAIL_REFRESH_TOKEN: "simrt",
};
const HEADER = [
  "timestamp_mt", "first_name", "last_name", "email", "phone", "track", "deal_call_requested",
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "referrer", "page_url", "lead_source", "hubspot_synced",
  "welcome_sent_at", "welcome_message_id",
];
const Q = 16;
const R = 17;
const SENT_MARK = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const timeoutError = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
const colIdx = (letters) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
function parseRange(r) {
  const m = /^(?:.*!)?([A-Z]+)(\d+)(?::([A-Z]+)(\d*))?$/.exec(r);
  return { c1: colIdx(m[1]), r1: +m[2] - 1, c2: m[3] ? colIdx(m[3]) : colIdx(m[1]), r2: m[4] ? +m[4] - 1 : m[3] ? Infinity : +m[2] - 1 };
}

/**
 * opts.net(kind, who, info) -> { ms, status?, retryAfter?, deliver? } decides each call:
 *   kind "read" | "write" | "token" | "profile" | "list" | "get" | "send"; who = instance id.
 *   ms over the client timeout (8 s Sheet/Gmail reads, 15 s send) means the client times out;
 *   a write or send still takes effect at a random point inside ms (late landing).
 *   status 429/5xx: answered without effect (send: deliver=true makes a 5xx that did send).
 *   effect (0..1): where inside ms the call takes effect (default random).
 */
export function createSim({ seed = 1, net, rows = [], rewrite }) {
  const rng = mulberry32(seed);
  let t = SIM_START;
  let seq = 0;
  const queue = [];
  const grid = [HEADER.slice(), ...rows.map((r) => r.slice())];
  const sentBox = []; // { id, key, to, at }
  const deliveries = []; // { to, at, who }
  const qHistory = [];
  const instances = new Map();

  function at(ms, fn, owner) {
    queue.push({ at: t + Math.max(0, ms), seq: seq++, fn, owner });
  }
  function sleep(ms, owner) {
    return new Promise((resolve) => at(ms, resolve, owner));
  }
  const read = (r) => {
    const { c1, r1, c2, r2 } = parseRange(r);
    const out = [];
    for (let i = r1; i < grid.length && i <= r2; i++) out.push((grid[i] || []).slice(c1, c2 + 1).map((v) => v ?? ""));
    while (out.length && !out[out.length - 1].some((v) => v !== "")) out.pop();
    return out;
  };
  const write = (range, values, who) => {
    const { c1, r1 } = parseRange(range);
    grid[r1] = grid[r1] || [];
    values.forEach((v, i) => {
      if (c1 + i === Q && r1 > 0) qHistory.push({ row: r1 + 1, from: grid[r1][Q] ?? "", to: v, who, at: t });
      grid[r1][c1 + i] = v;
    });
  };
  const ok = (json, status = 200, headers = {}) => ({
    status,
    ok: status < 300,
    headers: { get: (h) => headers[h.toLowerCase()] ?? null },
    json: async () => json,
  });

  function mkFetch(who) {
    const inst = () => instances.get(who);
    const wait = (ms) => sleep(ms, inst());
    return async (url, init = {}) => {
      if (rewrite) url = rewrite(who, url);
      const method = init.method || "GET";
      const kind = url.startsWith("https://oauth2") ? "token"
        : url.includes("values:batchGet") ? "read"
          : url.includes("sheets.googleapis.com") && method === "PUT" ? "write"
            : url.endsWith("/profile") ? "profile"
              : url.includes("/messages?") ? "list"
                : url.includes("format=metadata") ? "get"
                  : url.endsWith("/messages/send") ? "send" : "other";
      const limit = kind === "send" ? 15000 : 8000;
      const d = net(kind, who, { url, t, rng }) || { ms: 0 };
      const ms = Math.max(0, d.ms || 0);
      const effectAt = (d.effect ?? rng()) * ms; // when the call takes effect inside its latency
      const answer = async (fn) => {
        if (ms > limit) {
          await wait(limit);
          throw timeoutError();
        }
        await wait(ms);
        return fn();
      };
      if (d.status) {
        if (kind === "send" && d.deliver) at(effectAt, () => deliver(init, who));
        return answer(() => ok({}, d.status, d.retryAfter != null ? { "retry-after": String(d.retryAfter) } : {}));
      }
      if (kind === "token") return answer(() => ok({ access_token: "simtok", expires_in: 3600 }));
      if (kind === "profile") return answer(() => ok({ emailAddress: "connor@realquickfunds.com" }));
      if (kind === "read") {
        const ranges = new URL(url).searchParams.getAll("ranges").map(decodeURIComponent);
        let snap;
        at(effectAt, () => (snap = ranges.map((r) => ({ range: r, values: read(r) }))));
        return answer(() => ok({ valueRanges: snap }));
      }
      if (kind === "write") {
        const range = decodeURIComponent(url.split("/values/")[1].split("?")[0]);
        const values = JSON.parse(init.body).values[0];
        at(effectAt, () => write(range, values, who)); // lands even if the client times out
        return answer(() => ok({}));
      }
      if (kind === "list") {
        const u = new URL(url);
        if (u.searchParams.get("q") !== null) throw new Error("q= is not allowed with gmail.metadata");
        let page;
        at(effectAt, () => {
          const all = sentBox.slice().reverse();
          const from = Number(u.searchParams.get("pageToken") || 0);
          const size = Number(u.searchParams.get("maxResults") || 100);
          const msgs = all.slice(from, from + size).map((m) => ({ id: m.id, threadId: m.id }));
          page = { ...(msgs.length ? { messages: msgs } : {}), ...(from + size < all.length ? { nextPageToken: String(from + size) } : {}) };
        });
        return answer(() => ok(page));
      }
      if (kind === "get") {
        const id = decodeURIComponent(/\/messages\/([^/?]+)\?/.exec(url)[1]);
        const m = sentBox.find((x) => x.id === id);
        return answer(() =>
          m
            ? ok({ id, internalDate: String(m.at), payload: { headers: [{ name: "To", value: m.to }, ...(m.key ? [{ name: "X-RQF-Welcome-Key", value: m.key }] : [])] } })
            : ok({}, 404),
        );
      }
      if (kind === "send") {
        let id;
        at(effectAt, () => (id = deliver(init, who)));
        return answer(() => ok({ id }));
      }
      throw new Error(`unexpected ${method} ${url}`);
    };
  }

  function deliver(init, who) {
    const raw = Buffer.from(JSON.parse(init.body).raw, "base64url").toString("utf8");
    const to = /\r\nTo: (.*)\r\n/.exec(raw)[1];
    const key = /\r\nX-RQF-Welcome-Key: (.*)\r\n/.exec(raw)?.[1] || "";
    const id = `m${sentBox.length + 1}`;
    sentBox.push({ id, key, to, at: t });
    deliveries.push({ to, at: t, who });
    return id;
  }

  /** Adds a poller instance that runs a cycle every 30 s from startAt (like setInterval). */
  function addInstance(id, { startAt = 0, skewMs = 0, env = {}, startupGraceMs, log } = {}) {
    const inst = { id, dead: false, logs: [], poller: null, cycles: 0 };
    instances.set(id, inst);
    at(startAt, () => {
      const p = createWelcomePoller({
        fetch: mkFetch(id),
        log: (l) => {
          inst.logs.push(`${formatMt(new Date(t))} ${id} ${l}`);
          log?.(`${id} ${l}`);
        },
        sleep: (ms) => sleep(ms, inst),
        env: { ...SIM_ENV, ...env },
        now: () => t + skewMs,
        instanceId: id,
        random: rng,
        ...(startupGraceMs !== undefined ? { startupGraceMs } : {}),
      });
      inst.poller = p;
      const tick = () => {
        if (inst.dead || inst.stopped) return;
        inst.cycles++;
        void p.cycle();
        at(30000, tick, inst);
      };
      at(5000, tick, inst);
    });
    return inst;
  }

  /** The instance dies: its pending timers and calls never resolve (writes already sent still land). */
  function kill(id, atMs) {
    at(atMs, () => (instances.get(id).dead = true));
  }

  /** SIGTERM-style stop: no new cycles; current cycle finishes or backs out. */
  function stop(id, atMs) {
    at(atMs, () => {
      const inst = instances.get(id);
      inst.stopped = true;
      inst.stopPromise = inst.poller?.stop();
    });
  }

  function appendRow(row, atMs) {
    at(atMs, () => grid.push(row.slice()));
  }

  async function run(durationMs) {
    _clearGoogleTokenCache();
    const end = SIM_START + durationMs;
    for (;;) {
      await new Promise((r) => setImmediate(r));
      if (!queue.length) break;
      let best = 0;
      for (let i = 1; i < queue.length; i++) {
        if (queue[i].at < queue[best].at || (queue[i].at === queue[best].at && queue[i].seq < queue[best].seq)) best = i;
      }
      const ev = queue[best];
      if (ev.at > end) break;
      queue.splice(best, 1);
      t = ev.at;
      if (ev.owner?.dead) continue;
      ev.fn();
    }
    await new Promise((r) => setImmediate(r));
  }

  /** Per address: deliveries count; rows left without a sent mark; Q sent -> claim regressions. */
  function summary() {
    const count = {};
    for (const d of deliveries) count[d.to] = (count[d.to] || 0) + 1;
    const rowsOut = grid.slice(1).map((r, i) => ({ row: i + 2, email: r[3], q: r[Q] ?? "", r: r[R] ?? "" }));
    return {
      count,
      double: Object.entries(count).filter(([, n]) => n > 1).map(([to]) => to),
      unsent: rowsOut.filter((r) => !count[r.email]).map((r) => r.row),
      unmarked: rowsOut.filter((r) => !SENT_MARK.test(r.q)).map((r) => `${r.row}:${r.q}`),
      regressions: qHistory.filter((h) => SENT_MARK.test(h.from) && String(h.to).startsWith("claim:")).length,
    };
  }

  return { grid, sentBox, deliveries, instances, addInstance, kill, stop, appendRow, run, summary, now: () => t, sleep };
}

export function simLead(tsMs, i, { track = i % 2 ? "funder" : "borrower", deal = i % 3 ? "no" : "yes" } = {}) {
  return [formatMt(new Date(tsMs)), `Lead${i}`, "Sample", `lead${i}@example.net`, "555-0100", track, deal, "", "", "", "", "", "", "", "pace-burner-2026-12-01", "no"];
}

/**
 * One seeded chaos run: two instances (plus a restart after a crash in some runs),
 * 2 or 5 eligible rows, a storm phase with slow (0 to 7.5 s) Sheet and Gmail calls,
 * Sheet 429s, Gmail 429/503 and rare send timeouts, then a calm phase.
 * Returns { seed, ok, summary, info, logs }.
 */
export async function chaosRun(seed, { rowsN, durationMs = 75 * 60 * 1000, verbose = false } = {}) {
  const r0 = mulberry32(seed * 7919 + 13);
  const n = rowsN ?? (r0() < 0.5 ? 2 : 5);
  const stormMs = (5 + r0() * 15) * 60 * 1000;
  const sheet429 = r0() * 0.2;
  const gmailErr = r0() * 0.1;
  const crash = r0() < 0.3;
  const ghost = r0() < 0.3; // some writes take longer than the 8 s timeout and land late
  const isolate = r0() < 0.3; // B gets its own S1, so only the per-row claims keep sends apart
  const grace = r0() < 0.5 ? 0 : undefined; // 0 or the real 3 min default
  const gap = Math.floor(r0() < 0.6 ? r0() * 5000 : r0() * 60000); // mostly near-simultaneous starts
  const skewA = Math.floor((r0() - 0.5) * 20000);
  const skewB = Math.floor((r0() - 0.5) * 20000);
  const rows = [];
  const later = [];
  for (let i = 0; i < n; i++) {
    const ts = SIM_START - (130 + Math.floor(r0() * 600)) * 1000 + (r0() < 0.4 ? Math.floor(r0() * 10 * 60000) : 0);
    (ts <= SIM_START ? rows : later).push({ ts, row: simLead(ts, i) });
  }
  const storm = (now) => now - SIM_START < stormMs;
  const net = (kind, who, { t, rng }) => {
    const s = storm(t);
    const slow = () => (s ? rng() * 7500 : 30 + rng() * 300);
    if (kind === "token" || kind === "profile") return { ms: slow() };
    if (kind === "read" || kind === "write") {
      if (s && rng() < sheet429) return { ms: 50 + rng() * 500, status: rng() < 0.2 ? 503 : 429, retryAfter: rng() < 0.3 ? 1 + Math.floor(rng() * 4) : undefined };
      if (s && ghost && kind === "write" && rng() < 0.05) return { ms: 8000 + rng() * 6000 };
      if (kind === "write" && rng() < 0.5) return { ms: slow(), effect: 1 }; // lands just before the ack
      return { ms: slow() };
    }
    if (kind === "list" || kind === "get") return { ms: slow() };
    if (kind === "send") {
      if (s && rng() < gmailErr) {
        const x = rng();
        if (x < 0.35) return { ms: 100 + rng() * 2000, status: 429 };
        if (x < 0.7) return { ms: 100 + rng() * 3000, status: 503, deliver: rng() < 0.2 };
        return { ms: 15000 + rng() * 10000 }; // timeout; Gmail may still send within 25 s
      }
      return { ms: s ? 200 + rng() * 7300 : 200 + rng() * 800, effect: 1 }; // in Sent only when the call returns
    }
    return { ms: 10 };
  };
  const rewrite = isolate ? (who, url) => (who === "B" ? url.replace(/S1(?=[?&]|$)/g, "V1") : url) : undefined;
  const sim = createSim({ seed, net, rows: rows.map((x) => x.row), rewrite });
  for (const x of later) sim.appendRow(x.row, x.ts - SIM_START);
  const log = verbose ? (l) => console.log(formatMt(new Date(sim.now())), l) : undefined;
  sim.addInstance("A", { startAt: 0, skewMs: skewA, startupGraceMs: grace, log });
  sim.addInstance("B", { startAt: gap, skewMs: skewB, startupGraceMs: grace, log });
  let crashAt = 0;
  if (crash) {
    crashAt = Math.floor(r0() * stormMs) + 1000;
    sim.kill("A", crashAt);
    sim.addInstance("C", { startAt: crashAt + Math.floor(r0() * 60000), skewMs: skewA, startupGraceMs: grace, log });
  }
  await sim.run(durationMs);
  const summary = sim.summary();
  const ok = summary.double.length === 0 && summary.unsent.length === 0 && summary.unmarked.length === 0;
  const info = { n, stormMin: Math.round(stormMs / 60000), sheet429: +sheet429.toFixed(2), gmailErr: +gmailErr.toFixed(2), crash, crashAt, ghost, isolate, grace: grace ?? 180000, gap, skewA, skewB };
  const logs = ok ? [] : [...sim.instances.values()].flatMap((i) => i.logs).sort();
  return { seed, ok, summary, info, logs, deliveries: sim.deliveries.length };
}

/**
 * The audit's race4 case, in virtual time: a new instance (A) reads S1 empty
 * while its first Gmail call (profile) is slow, and the other instance's (B)
 * first Q claim write takes slowWriteMs; reads 200 ms, writes 300 ms, first
 * send 6 s, later sends 600 ms. Before this fix: 7 of 36 runs double-sent.
 * isolateLock gives each instance its own S1 so only the per-row claim protects.
 */
export async function race4Run({ gapMs, slowWriteMs, profileSlowMs, isolateLock = false, rowsN = 2, seed = 1 }) {
  let slowWriteDone = false;
  let slowSendDone = false;
  const net = (kind, who, { url }) => {
    if (kind === "profile") return { ms: who === "A" ? profileSlowMs : 100 };
    if (kind === "read") return { ms: 200 };
    if (kind === "write") {
      const range = decodeURIComponent(url.split("/values/")[1].split("?")[0]);
      if (who === "B" && /^Q\d+$/.test(range) && !slowWriteDone) {
        slowWriteDone = true;
        return { ms: slowWriteMs, effect: 1 }; // lands at the very end, as in the audit
      }
      return { ms: 300 };
    }
    if (kind === "send") {
      if (!slowSendDone) {
        slowSendDone = true;
        return { ms: 6000, effect: 1 }; // shows up in Sent only when the call returns
      }
      return { ms: 600, effect: 1 };
    }
    return { ms: 100 };
  };
  const rows = Array.from({ length: rowsN }, (_, i) => simLead(SIM_START - 10 * 60000, i));
  const rewrite = isolateLock ? (who, url) => (who === "B" ? url.replace(/S1(?=[?&]|$)/g, "V1") : url) : undefined;
  const sim = createSim({ seed, net, rows, rewrite });
  sim.addInstance("A", { startAt: 0, startupGraceMs: 0 });
  sim.addInstance("B", { startAt: gapMs, startupGraceMs: 0 });
  await sim.run(30 * 60 * 1000);
  return sim.summary();
}
