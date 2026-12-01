/**
 * Delayed welcome emails for /pace signups. OFF unless PACE_WELCOME_ENABLED is exactly "true".
 *
 * The leads Sheet is the queue. Every 30 s the poller reads the first visible
 * tab (A1:R plus T1), picks rows that are old enough, claims each one in column Q,
 * sends the welcome from connor@realquickfunds.com through the Gmail API, then
 * writes Q = send time (MT) and R = Gmail message id. All state lives in the
 * Sheet, so restarts and deploys lose nothing. See docs/pace-welcome.md.
 *
 *   Q welcome_sent_at     "YYYY-MM-DD HH:MM:SS" MT, or claim:<instance>:<ms>, or failed:<status>
 *   R welcome_message_id  Gmail message id
 *   S1                    cycle lock: claim:<instance>:<ms> while one process runs a send cycle
 *   T1                    "PAUSE" (any case) stops all sends
 *
 * At most once: only one process sends at a time (S1 lock), a row is only
 * claimed when Q is empty on a fresh read, it is only sent after our claim
 * survives a re-read, and a send that may have gone out (timeout, network
 * error, unmarked) is never retried.
 */
import crypto from "node:crypto";
import { readSheetRanges, refreshTokenAccess, forgetToken, sheetTabPrefix, updateSheetRange } from "./pace-google.mjs";
import { buildWelcomeMime, isValidRecipient, PACE_WELCOME_FROM_ADDRESS, renderWelcome } from "./pace-welcome-email.mjs";

export const WELCOME_POLL_MS = 30 * 1000;
export const WELCOME_MIN_AGE_MS = 130 * 1000; // Paul: at least 2 min after submit; +10 s for truncated seconds and skew
export const WELCOME_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const WELCOME_MAX_PER_CYCLE = 10;
export const WELCOME_MAX_PER_DAY = 300;
export const WELCOME_CLAIM_WAIT_MS = 1500;
export const WELCOME_STALE_CLAIM_MS = 15 * 60 * 1000;
export const WELCOME_MAX_ATTEMPTS = 3;
export const WELCOME_CYCLE_LOCK_STALE_MS = 3 * 60 * 1000;
export const WELCOME_CYCLE_BUDGET_MS = 90 * 1000; // stop starting new rows well before our lock looks stale
const MARK_RETRIES = 5;
const SEND_TIMEOUT_MS = 15000;
const COL = { ts: 0, first: 1, email: 3, track: 5, deal: 6, sent: 16, msgId: 17 };
const HEADERS = ["welcome_sent_at", "welcome_message_id"];
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

const MT_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Denver",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function mtParts(ms) {
  return Object.fromEntries(MT_FMT.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
}

/** Mountain Time as "YYYY-MM-DD HH:MM:SS". */
export function formatMt(now = new Date()) {
  const p = mtParts(+now);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** "YYYY-MM-DD HH:MM:SS" read as America/Denver wall time (DST aware) -> epoch ms, or NaN. */
export function parseMt(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(String(value ?? "").trim());
  if (!m) return NaN;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  if (new Date(wall).toISOString().slice(0, 19) !== `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`) return NaN; // Feb 30, 25:00
  let t = wall + 7 * 3600 * 1000; // MST first guess, then correct with the real offset
  for (let i = 0; i < 3; i++) {
    const p = mtParts(t);
    const seen = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    if (seen === wall) return t;
    t += wall - seen;
  }
  const p = mtParts(t);
  // No exact match: the wall time falls in the skipped spring-forward hour.
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) === wall ? t : NaN;
}

/** "jane@example.com" -> "j***@example.com". */
export function maskEmail(email) {
  const s = String(email || "");
  const at = s.lastIndexOf("@");
  return at > 0 ? `${s[0]}***${s.slice(at)}` : "***";
}

const cell = (row, i) => String(row?.[i] ?? "").trim();

/**
 * S1 value -> "free" | "stale" | "held" | "mismatch". Empty is free; a claim:
 * from this instance is free (an earlier release of ours failed); a foreign
 * claim is held until it is older than WELCOME_CYCLE_LOCK_STALE_MS.
 */
export function cycleLockState(value, now, instanceId) {
  const v = String(value ?? "").trim();
  if (!v) return "free";
  const m = /^claim:([^:]+):(\d+)$/.exec(v);
  if (!m) return "mismatch";
  if (m[1] === instanceId) return "free";
  return now - Number(m[2]) > WELCOME_CYCLE_LOCK_STALE_MS ? "stale" : "held";
}

export const rowKey = (row) => `${cell(row, COL.ts)}|${cell(row, COL.email).toLowerCase()}`;

/**
 * Pure planning step shared by the poller and the dry-run script.
 * values: Sheet rows from A1 (row 1 = headers). Returns one entry per data row:
 * { rowNumber, action: "send" | "skip", reason, track, deal, ageSec, email }.
 * Rows before the cutover come back as { action: "skip", reason: "before-cutover" }
 * with nothing else read from them.
 */
export function planWelcome(values, { now, cutoverMs, blockedKeys = new Set(), blockedEmails = new Set() }) {
  const plans = [];
  const taken = new Set(blockedEmails); // emails with a send, claim or in-process send
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i] || [];
    const rowNumber = i + 1;
    if (!row.some((v) => String(v ?? "").trim())) {
      rows.push({ rowNumber, plan: { rowNumber, action: "skip", reason: "empty" } });
      continue;
    }
    const ts = parseMt(cell(row, COL.ts));
    if (Number.isNaN(ts)) {
      rows.push({ rowNumber, plan: { rowNumber, action: "skip", reason: "bad-timestamp" } });
      continue;
    }
    if (ts < cutoverMs) {
      rows.push({ rowNumber, plan: { rowNumber, action: "skip", reason: "before-cutover" } });
      continue;
    }
    rows.push({ rowNumber, row, ts });
    const q = cell(row, COL.sent);
    if (q && !q.startsWith("failed:")) taken.add(cell(row, COL.email).toLowerCase());
  }
  const queued = new Set();
  for (const r of rows) {
    if (r.plan) {
      plans.push(r.plan);
      continue;
    }
    const { row, rowNumber, ts } = r;
    const email = cell(row, COL.email).toLowerCase();
    const track = cell(row, COL.track).toLowerCase();
    const deal = cell(row, COL.deal).toLowerCase() === "yes";
    const ageSec = Math.floor((now - ts) / 1000);
    const q = cell(row, COL.sent);
    const base = { rowNumber, track, deal, ageSec, email, ts, firstName: cell(row, COL.first), key: rowKey(row), q };
    const skip = (reason) => plans.push({ ...base, action: "skip", reason });
    if (q.startsWith("claim:")) skip("claimed");
    else if (q.startsWith("failed:")) skip("failed");
    else if (q) skip("already-sent");
    else if (blockedKeys.has(base.key)) skip("sent-unmarked");
    else if (now - ts < WELCOME_MIN_AGE_MS) skip("too-new");
    else if (now - ts > WELCOME_MAX_AGE_MS) skip("too-old");
    else if (track !== "borrower" && track !== "funder") skip("bad-track");
    else if (!isValidRecipient(email)) skip("bad-email");
    else if (taken.has(email) || queued.has(email)) skip("dup-email");
    else {
      queued.add(email);
      plans.push({ ...base, action: "send", reason: "" });
    }
  }
  return plans;
}

/**
 * deps: { fetch, log, sleep, env, now?, instanceId? }. Returns { cycle, start, stop }.
 * cycle() never throws and never overlaps itself.
 */
export function createWelcomePoller(deps) {
  const now = deps.now || (() => Date.now());
  const instanceId = deps.instanceId || crypto.randomBytes(4).toString("hex");
  const log = (line) => deps.log(line);
  const logged = new Set();
  const logOnce = (key, line) => {
    if (logged.has(key)) return;
    logged.add(key);
    log(line);
  };
  const unmarked = new Map(); // rowKey -> { email, at }: sent but Q/R write failed; never resend
  const uncertain = new Set(); // rowKey: send outcome unknown; never resend
  const attempts = new Map(); // rowKey -> definitive Gmail failures so far
  let mailboxOk = false;
  let paused = false;
  let running = false;
  let timer = null;

  const env = () => deps.env;
  const gmailCreds = () => ({
    clientId: env().PACE_WELCOME_GMAIL_CLIENT_ID,
    clientSecret: env().PACE_WELCOME_GMAIL_CLIENT_SECRET,
    refreshToken: env().PACE_WELCOME_GMAIL_REFRESH_TOKEN,
  });
  const reasonOf = (err) => (err?.name === "TimeoutError" ? "timeout" : String(err?.message || err));

  async function gmailToken() {
    return refreshTokenAccess(deps.fetch, gmailCreds());
  }

  async function checkMailbox(token) {
    if (mailboxOk) return true;
    const res = await deps.fetch(`${GMAIL}/profile`, {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401) forgetToken(`rt:${gmailCreds().clientId}`);
    if (!res.ok) throw new Error(`gmail profile status ${res.status}`);
    const data = await res.json().catch(() => ({}));
    if (String(data?.emailAddress || "").toLowerCase() !== PACE_WELCOME_FROM_ADDRESS) {
      log("welcome: wrong-mailbox");
      return false;
    }
    mailboxOk = true;
    return true;
  }

  async function markSent(tab, plan, messageId) {
    const range = `${tab}Q${plan.rowNumber}:R${plan.rowNumber}`;
    for (let i = 0; i < MARK_RETRIES; i++) {
      try {
        await updateSheetRange(deps, range, [formatMt(new Date(now())), messageId]);
        return true;
      } catch {
        if (i < MARK_RETRIES - 1) await deps.sleep(1000 * 2 ** i);
      }
    }
    return false;
  }

  /** Returns "sent" | "lost" | "lock-lost" | "paused" | "failed" | "uncertain" | "unmarked". */
  async function sendOne(tab, plan, token, lockClaim) {
    const qCell = `${tab}Q${plan.rowNumber}`;
    // Fresh read right before claiming: never overwrite another claim or a sent mark.
    const [qBefore, sBefore] = await readSheetRanges(deps, [qCell, `${tab}S1`]);
    if (cell(sBefore[0], 0) !== lockClaim) {
      log("welcome: cycle-lock-lost");
      return "lock-lost";
    }
    if (cell(qBefore[0], 0) !== "") {
      log(`welcome: claim-lost row=${plan.rowNumber}`);
      return "lost";
    }
    const claim = `claim:${instanceId}:${now()}`;
    await updateSheetRange(deps, qCell, [claim]);
    await deps.sleep(WELCOME_CLAIM_WAIT_MS);
    const [qNow, t1Now] = await readSheetRanges(deps, [qCell, `${tab}T1`]);
    if (cell(qNow[0], 0) !== claim) {
      log(`welcome: claim-lost row=${plan.rowNumber}`);
      return "lost";
    }
    if (cell(t1Now[0], 0).toUpperCase() === "PAUSE") {
      await updateSheetRange(deps, qCell, [""]).catch(() => {});
      paused = true;
      log("welcome: paused");
      return "paused";
    }

    const mail = renderWelcome(plan, now());
    const raw = Buffer.from(buildWelcomeMime({ to: plan.email, ...mail })).toString("base64url");
    const tag = `row=${plan.rowNumber} track=${plan.track} deal=${plan.deal ? "yes" : "no"} block=${mail.block} to=${maskEmail(plan.email)}`;
    let res;
    try {
      res = await deps.fetch(`${GMAIL}/messages/send`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch (err) {
      // May or may not have sent. Leave the claim; humans resolve it.
      uncertain.add(plan.key);
      log(`welcome: uncertain ${tag} reason=${reasonOf(err)}`);
      return "uncertain";
    }
    if (!res.ok) {
      if (res.status === 401) forgetToken(`rt:${gmailCreds().clientId}`);
      const n = (attempts.get(plan.key) || 0) + 1;
      attempts.set(plan.key, n);
      const final = n >= WELCOME_MAX_ATTEMPTS;
      await updateSheetRange(deps, qCell, [final ? `failed:${res.status}` : ""]).catch((err) =>
        log(`welcome: claim-reset-failed row=${plan.rowNumber} reason=${reasonOf(err)}`),
      );
      log(`welcome: gmail-${final ? "failed" : "retry"} ${tag} status=${res.status} attempt=${n}`);
      return "failed";
    }
    const data = await res.json().catch(() => ({}));
    const messageId = String(data?.id || "");
    if (await markSent(tab, plan, messageId)) {
      log(`welcome: sent ${tag} age=${plan.ageSec}s id=${messageId}`);
      return "sent";
    }
    unmarked.set(plan.key, { email: plan.email, at: now() });
    log(`welcome: sent-but-unmarked ${tag} id=${messageId}`);
    return "unmarked";
  }

  async function runCycle() {
    const e = env();
    if (e.PACE_WELCOME_ENABLED !== "true") return { state: "disabled" };
    const cutoverMs = parseMt(e.PACE_WELCOME_FROM_MT);
    if (Number.isNaN(cutoverMs)) {
      logOnce("no-cutover", "welcome: off reason=no-cutover");
      return { state: "no-cutover" };
    }
    const creds = gmailCreds();
    if (!creds.clientId || !creds.clientSecret || !creds.refreshToken) {
      logOnce("no-gmail-config", "welcome: off reason=no-gmail-config");
      return { state: "no-gmail-config" };
    }
    const tab = sheetTabPrefix(e.PACE_SHEET_RANGE);
    const lockCell = `${tab}S1`;
    const readState = () => readSheetRanges(deps, [`${tab}A1:R`, `${tab}T1`, lockCell]);
    let [values, t1, s1] = await readState();

    if (isPaused(t1)) return { state: "paused" };

    const header = values[0] || [];
    const q1 = cell(header, COL.sent);
    const r1 = cell(header, COL.msgId);
    if (!q1 && !r1) {
      await updateSheetRange(deps, `${tab}Q1:R1`, HEADERS); // header row only
      log("welcome: headers-written");
    } else if (q1 !== HEADERS[0] || r1 !== HEADERS[1]) {
      logOnce("header-mismatch", "welcome: off reason=header-mismatch");
      return { state: "header-mismatch" };
    }

    if (!planCycle(values).todo.length) return { state: "idle", sent: 0 };
    if (!lockAvailable(cell(s1[0], 0))) return { state: "cycle-lock-held" };

    let token;
    try {
      token = await gmailToken();
      if (!(await checkMailbox(token))) return { state: "wrong-mailbox" };
    } catch (err) {
      log(`welcome: gmail-unavailable reason=${reasonOf(err)}`);
      return { state: "gmail-unavailable" };
    }

    // Cycle lock in S1: write, wait, re-read; only an exact match may send.
    const lockAt = now();
    const lockClaim = `claim:${instanceId}:${lockAt}`;
    await updateSheetRange(deps, lockCell, [lockClaim]);
    try {
      await deps.sleep(WELCOME_CLAIM_WAIT_MS);
      [values, t1, s1] = await readState();
      if (cell(s1[0], 0) !== lockClaim) {
        log("welcome: cycle-lock-lost");
        return { state: "cycle-lock-lost" };
      }
      if (isPaused(t1)) return { state: "paused" };

      const { todo, sentToday: counted } = planCycle(values);
      let sentToday = counted;
      let sent = 0;
      let tries = 0;
      for (const plan of todo) {
        if (tries >= WELCOME_MAX_PER_CYCLE) break;
        if (sentToday >= WELCOME_MAX_PER_DAY) {
          logOnce(`daily-cap:${Math.floor(now() / WELCOME_MAX_AGE_MS)}`, "welcome: daily-cap");
          break;
        }
        if (now() - lockAt > WELCOME_CYCLE_BUDGET_MS) {
          log("welcome: cycle-budget");
          break;
        }
        tries++;
        let out;
        try {
          out = await sendOne(tab, plan, token, lockClaim);
        } catch (err) {
          // Claim write or re-read failed before any send: nothing went out.
          log(`welcome: claim-error row=${plan.rowNumber} reason=${reasonOf(err)}`);
          continue;
        }
        if (out === "sent" || out === "unmarked") {
          sent++;
          sentToday++;
        }
        if (out === "paused" || out === "lock-lost") break;
      }
      return { state: "ran", sent };
    } finally {
      await releaseCycleLock(lockCell, lockClaim);
    }
  }

  function isPaused(t1) {
    if (cell(t1[0], 0).toUpperCase() === "PAUSE") {
      if (!paused) log("welcome: paused");
      paused = true;
      return true;
    }
    if (paused) log("welcome: resumed");
    paused = false;
    return false;
  }

  function lockAvailable(value) {
    const state = cycleLockState(value, now(), instanceId);
    if (state === "held") log("welcome: cycle-lock-held");
    else if (state === "mismatch") log("welcome: cycle-lock-mismatch");
    else if (state === "stale") log("welcome: stale-cycle-lock");
    return state === "free" || state === "stale";
  }

  async function releaseCycleLock(lockCell, lockClaim) {
    try {
      const [s1] = await readSheetRanges(deps, [lockCell]);
      if (cell(s1[0], 0) === lockClaim) await updateSheetRange(deps, lockCell, [""]);
    } catch (err) {
      // Left in place, it goes stale after WELCOME_CYCLE_LOCK_STALE_MS.
      log(`welcome: cycle-lock-release-failed reason=${reasonOf(err)}`);
    }
  }

  /** Plans one cycle from a Sheet read: { todo, sentToday }. Logs skips once. */
  function planCycle(values) {
    const cutoverMs = parseMt(env().PACE_WELCOME_FROM_MT);
    const t = now();
    for (const [k, v] of unmarked) if (t - v.at > WELCOME_MAX_AGE_MS) unmarked.delete(k);
    const blockedKeys = new Set([...unmarked.keys(), ...uncertain]);
    const blockedEmails = new Set([...unmarked.values()].map((v) => v.email));
    const plans = planWelcome(values, { now: t, cutoverMs, blockedKeys, blockedEmails });

    let sentToday = unmarked.size;
    for (const p of plans) {
      if (p.reason === "already-sent" && t - parseMt(p.q) <= WELCOME_MAX_AGE_MS) sentToday++;
      if (p.reason === "claimed") {
        const at = Number(p.q.split(":")[2]);
        if (!(t - at < WELCOME_STALE_CLAIM_MS)) {
          logOnce(`stale:${p.key}`, `welcome: stale-claim row=${p.rowNumber} to=${maskEmail(p.email)}`);
        }
      }
      if (["too-old", "bad-track", "bad-email", "dup-email", "bad-timestamp"].includes(p.reason)) {
        logOnce(`skip:${p.reason}:${p.rowNumber}:${p.key || ""}`, `welcome: skip reason=${p.reason} row=${p.rowNumber}`);
      }
    }
    return { todo: plans.filter((p) => p.action === "send"), sentToday };
  }

  async function cycle() {
    if (running) return { state: "busy" };
    running = true;
    try {
      return await runCycle();
    } catch (err) {
      log(`welcome: cycle-error reason=${reasonOf(err)}`);
      return { state: "error" };
    } finally {
      running = false;
    }
  }

  function start() {
    if (env().PACE_WELCOME_ENABLED !== "true") {
      log("welcome: off reason=disabled");
      return false;
    }
    if (timer) return true;
    log(`welcome: on instance=${instanceId} poll=${WELCOME_POLL_MS / 1000}s`);
    timer = setInterval(() => void cycle(), WELCOME_POLL_MS);
    timer.unref?.();
    setTimeout(() => void cycle(), 5000).unref?.();
    return true;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { cycle, start, stop, instanceId };
}
