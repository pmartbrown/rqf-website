/**
 * Delayed welcome emails for /pace signups. OFF unless PACE_WELCOME_ENABLED is exactly "true".
 *
 * The leads Sheet is the queue. Every 30 s the poller reads the first visible
 * tab (A1:R plus S1, T1), picks rows that are old enough, claims each one in
 * column Q, checks connor@'s Sent folder for the row's idempotency key, sends
 * the welcome from connor@realquickfunds.com through the Gmail API, then writes
 * Q = send time (MT) and R = Gmail message id. All state lives in the Sheet and
 * in Gmail Sent, so restarts and deploys lose nothing. See docs/pace-welcome.md.
 *
 *   Q welcome_sent_at     "YYYY-MM-DD HH:MM:SS" MT, claim:<instance>:<claimMs>:<expiresMs>,
 *                         or failed:<status>  (old claim:<instance>:<ms> still read)
 *   R welcome_message_id  Gmail message id
 *   S1                    cycle lock: claim:<instance>:<lockMs>:<expiresMs>
 *   T1                    "PAUSE" (any case) stops all sends
 *   U1                    status: "ok <MT>" or "ALERT <MT> <reason> row=<n>"
 *
 * Exactly once:
 * - Mutual exclusion without compare-and-set (Fischer's timed mutex): read the
 *   cell, write our claim, and give up unless read-start to write-ack took at
 *   most WELCOME_CLAIM_WRITE_MAX_MS; then wait WELCOME_CLAIM_WAIT_MS (longer than
 *   that bound) and re-read. Any rival that saw the cell free has landed its
 *   write by then, so only the last writer sees its own claim. Used for the S1
 *   lock and again for each row's Q claim.
 * - Claims and the lock carry an expiry. We never start a send unless our claim
 *   and lock still have WELCOME_SEND_TIMEOUT_MS + WELCOME_SEND_MARGIN_MS left by
 *   our clock; others only take over after expiry + WELCOME_CLOCK_SKEW_MS.
 * - Every outgoing email carries X-RQF-Welcome-Key (hash of sheet id, row
 *   timestamp, email). Before every send we look for that key in Sent; if it
 *   is there we only write the sent mark ("recovered"). That makes recovery of
 *   expired claims, timeouts and crashes safe.
 * - Every failure path logs "welcome: ALERT <reason> row=<n>" and sets U1.
 */
import crypto from "node:crypto";
import {
  forgetToken, httpError, readSheetRanges, refreshTokenAccess, sheetTabPrefix, updateSheetRange, withRetry,
} from "./pace-google.mjs";
import {
  buildWelcomeMime, isValidRecipient, PACE_WELCOME_FROM_ADDRESS, PACE_WELCOME_KEY_HEADER, renderWelcome,
} from "./pace-welcome-email.mjs";

export const WELCOME_POLL_MS = 30 * 1000;
export const WELCOME_MIN_AGE_MS = 130 * 1000; // Paul: at least 2 min after submit; +10 s for truncated seconds and skew
export const WELCOME_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const WELCOME_MAX_PER_CYCLE = 10;
export const WELCOME_MAX_PER_DAY = 300;
export const WELCOME_MAX_ATTEMPTS = 3;

// Timed mutex. A Sheet call times out at 8 s, so fresh read + claim write fit in 16 s
// unless something is badly slow, in which case we give up the attempt.
export const WELCOME_CLAIM_WRITE_MAX_MS = 16 * 1000;
export const WELCOME_CLAIM_WAIT_MS = 17 * 1000; // must be > WELCOME_CLAIM_WRITE_MAX_MS
// Worst case from claim write to send start: write 16 + wait 17 + Sent check 38
// + final re-read 25 = 96 s; send 15 s; margin 60 s; skew 30 s = 201 s < 300 s.
export const WELCOME_CLAIM_TTL_MS = 5 * 60 * 1000;
export const WELCOME_LOCK_TTL_MS = 8 * 60 * 1000; // rows start only while >= one claim TTL is left
export const WELCOME_CLOCK_SKEW_MS = 30 * 1000;
export const WELCOME_SEND_TIMEOUT_MS = 15 * 1000;
export const WELCOME_SEND_MARGIN_MS = 60 * 1000; // a timed-out send has this long to land in Sent before expiry
export const WELCOME_SHEET_OP_BUDGET_MS = 25 * 1000; // one Sheet read/write including retries
export const WELCOME_SENT_CHECK_BUDGET_MS = 30 * 1000; // per-row Sent check (incremental)
export const WELCOME_SENT_SYNC_BUDGET_MS = 120 * 1000; // first full Sent scan of a process
export const WELCOME_SENT_WINDOW_MS = 48 * 60 * 60 * 1000;
export const WELCOME_SENT_MAX_PAGES = 20; // x 100 = 2,000 Sent messages in 48 h
export const WELCOME_UNCERTAIN_SETTLE_MS = 90 * 1000; // after a timeout or network error, wait before the Sent check
export const WELCOME_RETRY_BASE_MS = 30 * 1000;
export const WELCOME_RETRY_CAP_MS = 10 * 60 * 1000;
export const WELCOME_STARTUP_GRACE_MS = 3 * 60 * 1000; // covers a Render zero-downtime deploy overlap
export const WELCOME_U1_IDLE_MS = 10 * 60 * 1000;
// Old 3-part claims (claim:<instance>:<ms>) from the previous version.
export const WELCOME_STALE_CLAIM_MS = 15 * 60 * 1000;
export const WELCOME_CYCLE_LOCK_STALE_MS = 3 * 60 * 1000;

const MARK_RETRIES = 5;
const GMAIL_CALL_TIMEOUT_MS = 8000;
const SENT_FETCH_CONCURRENCY = 8;
const COL = { ts: 0, first: 1, last: 2, email: 3, track: 5, deal: 6, sent: 16, msgId: 17 };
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
 * "claim:<owner>:<ms>:<expiresMs>" (or the old "claim:<owner>:<ms>") ->
 * { owner, at, expires, legacy } | null. Old Q claims expire after 15 min,
 * old S1 locks after 3 min (the previous version's stale rules).
 */
export function parseClaim(value, legacyTtl = WELCOME_STALE_CLAIM_MS) {
  const m = /^claim:([^:\s]+):(\d+)(?::(\d+))?$/.exec(String(value ?? "").trim());
  if (!m) return null;
  const at = Number(m[2]);
  return { owner: m[1], at, expires: m[3] ? Number(m[3]) : at + legacyTtl, legacy: !m[3] };
}

/** Past its expiry by our clock, with clock-skew slack for new-format claims. */
export function claimExpired(claim, now) {
  return now > claim.expires + (claim.legacy ? 0 : WELCOME_CLOCK_SKEW_MS);
}

/** Per row idempotency key: short hash of (sheet id, row timestamp_mt, lowercased email). */
export function welcomeKey(sheetId, ts, email) {
  return crypto
    .createHash("sha256")
    .update(`${sheetId}|${String(ts ?? "").trim()}|${String(email ?? "").trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 24);
}

const TEST_EMAILS = new Set(["paul@realquickfunds.com", "pmartbrown@gmail.com", "paul47ut@gmail.com"]);

/**
 * Test rows never get an email: first or last name starting with "test" (any
 * case), Paul's own addresses (incl. paul+anything@realquickfunds.com) and any
 * @example.com address. liveTestEmail (PACE_WELCOME_LIVE_TEST_EMAIL) exempts
 * rows whose email equals it exactly, case-insensitive.
 */
export function isTestRow(row, liveTestEmail = "") {
  const email = cell(row, COL.email).toLowerCase();
  const live = String(liveTestEmail || "").trim().toLowerCase();
  if (live && email === live) return false;
  if (/^test/i.test(cell(row, COL.first)) || /^test/i.test(cell(row, COL.last))) return true;
  if (TEST_EMAILS.has(email) || /^paul\+[^@]*@realquickfunds\.com$/.test(email)) return true;
  return email.endsWith("@example.com");
}

export const rowKey = (row) => `${cell(row, COL.ts)}|${cell(row, COL.email).toLowerCase()}`;

const SENT_MARK_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/**
 * Pure planning step shared by the poller and the dry-run script.
 * values: Sheet rows from A1 (row 1 = headers). Returns one entry per data row:
 * { rowNumber, action, reason, track, deal, ageSec, email, key, q }.
 *   action "send"    claim and send (reason "" for a fresh row, "recover" for a claim we may take over)
 *          "mark"    the key is already in Sent: write the sent mark only
 *          "expire"  a claimed row past 24 h: Sent check, then mark it or write failed:too-old
 *          "release" a claimed row whose email was already welcomed: clear the claim
 *          "skip"    with reason
 * Rows before the cutover come back as { action: "skip", reason: "before-cutover" }
 * with nothing else read from them.
 * opts.claimFree(q, key): may we take over this claim now? (default: never)
 * opts.retryWait(key): true while a retry backoff is running for the row.
 * opts.sent: { keys: Map(key -> {id, at}), emails: Set } from connor@'s Sent folder.
 */
export function planWelcome(values, opts) {
  const { now, cutoverMs, blockedKeys = new Set(), blockedEmails = new Set(), sheetId = "", liveTestEmail = "" } = opts;
  const claimFree = opts.claimFree || (() => false);
  const retryWait = opts.retryWait || (() => false);
  const sentKeys = opts.sent?.keys || new Map();
  const plans = [];
  const taken = new Set([...blockedEmails, ...(opts.sent?.emails || [])]); // already welcomed or being sent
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
    const key = welcomeKey(sheetId, cell(row, COL.ts), cell(row, COL.email));
    const q = cell(row, COL.sent);
    const claim = parseClaim(q);
    const free = claim ? claimFree(q, key) : false;
    rows.push({ rowNumber, row, ts, key, q, claim, free });
    if (isTestRow(row, liveTestEmail)) continue;
    // Sent marks and live claims block other rows with the same email; failed rows do not.
    if (q && !q.startsWith("failed:") && !(claim && free)) taken.add(cell(row, COL.email).toLowerCase());
  }
  const queued = new Set();
  for (const r of rows) {
    if (r.plan) {
      plans.push(r.plan);
      continue;
    }
    const { row, rowNumber, ts, key, q, claim, free } = r;
    const email = cell(row, COL.email).toLowerCase();
    const track = cell(row, COL.track).toLowerCase();
    const deal = cell(row, COL.deal).toLowerCase() === "yes";
    const ageSec = Math.floor((now - ts) / 1000);
    const base = { rowNumber, track, deal, ageSec, email, ts, firstName: cell(row, COL.first), key, q, rowKey: rowKey(row) };
    const act = (action, reason = "") => plans.push({ ...base, action, reason });
    const skip = (reason) => act("skip", reason);
    if (isTestRow(row, liveTestEmail)) skip("test-row");
    else if (q.startsWith("failed:")) skip("failed");
    else if (claim && !free) skip(retryWait(key) ? "retry-wait" : "claimed");
    else if (!claim && q.startsWith("claim:")) skip("bad-claim"); // unreadable claim: left alone, ALERT
    else if (q && !claim) skip("already-sent");
    else if (sentKeys.has(key)) act("mark", "in-sent");
    else if (blockedKeys.has(base.rowKey)) skip("sent-unmarked");
    else if (retryWait(key)) skip("retry-wait");
    else if (now - ts < WELCOME_MIN_AGE_MS) skip("too-new");
    else if (now - ts > WELCOME_MAX_AGE_MS) (claim ? act("expire", "too-old") : skip("too-old"));
    else if (track !== "borrower" && track !== "funder") skip("bad-track");
    else if (!isValidRecipient(email)) skip("bad-email");
    else if (taken.has(email) || queued.has(email)) (claim ? act("release", "dup-email") : skip("dup-email"));
    else {
      queued.add(email);
      act("send", claim ? "recover" : "");
    }
  }
  return plans;
}

/**
 * deps: { fetch, log, sleep, env, now?, instanceId?, random?, startupGraceMs? }.
 * Returns { cycle, start, stop, instanceId }. cycle() never throws and never
 * overlaps itself. stop() stops the timer, stops starting new rows at once and
 * resolves when the current cycle has finished or abandoned its row.
 */
export function createWelcomePoller(deps) {
  const now = deps.now || (() => Date.now());
  const random = deps.random || Math.random;
  const instanceId = deps.instanceId || crypto.randomBytes(4).toString("hex");
  const startedAt = now();
  const startupGraceMs = deps.startupGraceMs ?? WELCOME_STARTUP_GRACE_MS;
  const log = (line) => deps.log(line);
  const logged = new Set();
  const logOnce = (key, line) => {
    if (logged.has(key)) return;
    logged.add(key);
    log(line);
  };
  const unmarked = new Map(); // rowKey -> { email, at }: sent but Q/R write failed (recovered via Sent)
  const attempts = new Map(); // welcome key -> hard Gmail rejections (4xx) so far
  const retries = new Map(); // welcome key -> { n, notBefore }: backoff after a transient failure
  const sent = { ids: new Map(), keys: new Map(), emails: new Map(), synced: false }; // connor@ Sent, last 48 h
  let mailboxOk = false;
  let paused = false;
  let running = null;
  let stopping = false;
  let timer = null;
  let backoff = { n: 0, until: 0 }; // cycle-level backoff after token, mailbox, Sheet or Sent failures
  let alerts = [];
  let lastStatus = { at: -Infinity, kind: "" };

  const env = () => deps.env;
  const gmailCreds = () => ({
    clientId: env().PACE_WELCOME_GMAIL_CLIENT_ID,
    clientSecret: env().PACE_WELCOME_GMAIL_CLIENT_SECRET,
    refreshToken: env().PACE_WELCOME_GMAIL_REFRESH_TOKEN,
  });
  const reasonOf = (err) => (err?.name === "TimeoutError" ? "timeout" : String(err?.message || err));
  const backoffMs = (n) => Math.min(WELCOME_RETRY_CAP_MS, WELCOME_RETRY_BASE_MS * 2 ** Math.max(0, n - 1));

  function alert(reason, row, extra = "") {
    alerts.push({ reason, row });
    log(`welcome: ALERT ${reason} row=${row ?? "-"}${extra ? ` ${extra}` : ""}`);
  }

  function cycleBackoff(reason) {
    backoff = { n: backoff.n + 1, until: 0 };
    backoff.until = now() + backoffMs(backoff.n);
    log(`welcome: backoff reason=${reason} wait=${Math.round(backoffMs(backoff.n) / 1000)}s`);
  }

  // ------------------------------------------------------------------ Sheet calls (retry + backoff)

  const retryOpts = (op, extra = {}) => ({
    sleep: deps.sleep,
    now,
    random,
    deadline: now() + WELCOME_SHEET_OP_BUDGET_MS,
    onRetry: (err, i, ms) => log(`welcome: retry op=${op} attempt=${i} wait=${ms}ms reason=${reasonOf(err)}`),
    ...extra,
  });
  const sheetRead = (ranges, op = "sheet-read") => withRetry(() => readSheetRanges(deps, ranges), retryOpts(op));
  // timeouts:false for claims: a timed-out claim write may still land, so we stop instead of retrying.
  const sheetWrite = (range, values, { op = "sheet-write", timeouts = true, ...extra } = {}) =>
    withRetry(() => updateSheetRange(deps, range, values), retryOpts(op, { timeouts, ...extra }));

  async function clearIfOurs(range, claim, why, row) {
    try {
      const [v] = await sheetRead([range], "claim-clear-read");
      if (cell(v[0], 0) !== claim) return false;
      await sheetWrite(range, [""], { op: "claim-clear" });
      if (why) log(`welcome: claim-cleared row=${row ?? "-"} reason=${why}`);
      return true;
    } catch (err) {
      // Left in place, it expires and is recovered later via the Sent check.
      alert("claim-clear-failed", row, `reason=${reasonOf(err)}`);
      return false;
    }
  }

  // ------------------------------------------------------------------ Gmail

  async function gmailToken() {
    return refreshTokenAccess(deps.fetch, gmailCreds());
  }

  async function gmailGet(path, token) {
    const res = await deps.fetch(`${GMAIL}${path}`, {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(GMAIL_CALL_TIMEOUT_MS),
    });
    if (res.status === 401) forgetToken(`rt:${gmailCreds().clientId}`);
    if (!res.ok) throw httpError(`gmail status ${res.status}`, res);
    return res.json();
  }

  async function checkMailbox(token) {
    if (mailboxOk) return true;
    const res = await deps.fetch(`${GMAIL}/profile`, {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(GMAIL_CALL_TIMEOUT_MS),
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

  /**
   * Brings the Sent index up to date. With gmail.metadata, messages.list may not
   * use q=, so: list labelIds=SENT newest first, then messages.get format=metadata
   * for ids not seen before (X-RQF-Welcome-Key and To only). Pages stop at the
   * first known id (after the first full scan) or at 48 h. Throws on failure.
   */
  async function syncSent(token, budgetMs) {
    const deadline = now() + budgetMs;
    const cutoff = now() - WELCOME_SENT_WINDOW_MS;
    const call = (path) =>
      withRetry(() => gmailGet(path, token), { sleep: deps.sleep, now, random, deadline, attemptMs: GMAIL_CALL_TIMEOUT_MS });
    let pageToken = "";
    for (let page = 1; ; page++) {
      if (now() > deadline) throw new Error("sent-check-budget");
      const list = await call(`/messages?labelIds=SENT&maxResults=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`);
      const msgs = Array.isArray(list?.messages) ? list.messages : [];
      let sawKnown = false;
      let sawOld = false;
      const fresh = [];
      for (const m of msgs) {
        const hit = sent.ids.get(m.id);
        if (hit) {
          sawKnown = true;
          if (hit.at < cutoff) sawOld = true;
        } else fresh.push(m.id);
      }
      for (let i = 0; i < fresh.length; i += SENT_FETCH_CONCURRENCY) {
        await Promise.all(
          fresh.slice(i, i + SENT_FETCH_CONCURRENCY).map(async (id) => {
            let msg;
            try {
              msg = await call(
                `/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=${PACE_WELCOME_KEY_HEADER}&metadataHeaders=To`,
              );
            } catch (err) {
              if (err.status === 404) return; // deleted between list and get
              throw err;
            }
            const headers = msg?.payload?.headers || [];
            const header = (name) => String(headers.find((h) => String(h.name).toLowerCase() === name.toLowerCase())?.value || "").trim();
            const at = Number(msg?.internalDate) || now();
            const key = header(PACE_WELCOME_KEY_HEADER).toLowerCase();
            const to = (/<([^>]+)>/.exec(header("To"))?.[1] || header("To")).trim().toLowerCase();
            sent.ids.set(id, { key, to, at });
            if (key) {
              sent.keys.set(key, { id, at });
              if (to) sent.emails.set(to, key);
            }
            if (at < cutoff) sawOld = true;
          }),
        );
      }
      if (!list?.nextPageToken || sawOld || (sent.synced && sawKnown)) break;
      if (page >= WELCOME_SENT_MAX_PAGES) throw new Error("sent-scan-too-deep");
      pageToken = list.nextPageToken;
    }
    sent.synced = true;
    for (const [id, v] of sent.ids) {
      if (v.at >= cutoff) continue;
      sent.ids.delete(id);
      if (v.key && sent.keys.get(v.key)?.id === id) sent.keys.delete(v.key);
      if (v.to && sent.emails.get(v.to) === v.key) sent.emails.delete(v.to);
    }
  }

  function noteSent(key, email, id, at) {
    if (!id) return;
    sent.ids.set(id, { key, to: email, at });
    sent.keys.set(key, { id, at });
    sent.emails.set(email, key);
  }

  async function markSent(tab, plan, messageId, atMs = now()) {
    try {
      await sheetWrite(`${tab}Q${plan.rowNumber}:R${plan.rowNumber}`, [formatMt(new Date(atMs)), messageId], {
        op: "mark",
        attempts: MARK_RETRIES,
        baseMs: 1000,
        deadline: now() + 90 * 1000,
      });
      return true;
    } catch {
      return false;
    }
  }

  function scheduleRetry(plan, why, minWait = 0, retryAfterMs = 0) {
    const r = retries.get(plan.key) || { n: 0, notBefore: 0 };
    r.n++;
    r.notBefore = now() + Math.max(backoffMs(r.n), minWait, Math.min(retryAfterMs, WELCOME_RETRY_CAP_MS));
    retries.set(plan.key, r);
    log(`welcome: retry-later row=${plan.rowNumber} reason=${why} wait=${Math.round((r.notBefore - now()) / 1000)}s`);
  }

  // ------------------------------------------------------------------ one row

  const isPauseValue = (t1) => cell(t1[0], 0).toUpperCase() === "PAUSE";
  const tagOf = (plan, block) =>
    `row=${plan.rowNumber} track=${plan.track} deal=${plan.deal ? "yes" : "no"}${block ? ` block=${block}` : ""} to=${maskEmail(plan.email)}`;

  /** "mark" plans: the key is already in Sent; write the sent mark only. */
  async function recoverMark(tab, plan, found) {
    const qCell = `${tab}Q${plan.rowNumber}`;
    const [qNow] = await sheetRead([qCell], "recover-read");
    const q = cell(qNow[0], 0);
    if (q && !parseClaim(q)) return "already-marked";
    if (await markSent(tab, plan, found.id, found.at)) {
      retries.delete(plan.key);
      log(`welcome: recovered ${tagOf(plan)} id=${found.id}`);
      return "recovered";
    }
    alert("mark-failed", plan.rowNumber, `to=${maskEmail(plan.email)}`);
    return "unmarked";
  }

  /**
   * Claim (timed mutex), Sent check, final re-read, send, mark.
   * Returns "sent" | "recovered" | "unmarked" | "lost" | "lock-lost" | "paused" | "stopping"
   *       | "slow" | "dup" | "failed" | "uncertain" | "error" | "check-failed".
   */
  async function sendOne(tab, plan, ctx) {
    const qCell = `${tab}Q${plan.rowNumber}`;
    const sCell = `${tab}S1`;
    const tCell = `${tab}T1`;
    const n = plan.rowNumber;
    if (stopping) return "stopping";

    // 1. Fresh read right before claiming: Q must still be what we planned on.
    const t0 = now();
    let q0, s0, t10;
    try {
      [q0, s0, t10] = await sheetRead([qCell, sCell, tCell], "claim-read");
    } catch (err) {
      alert("sheet-read-failed", n, `reason=${reasonOf(err)}`);
      return "error";
    }
    if (cell(s0[0], 0) !== ctx.lockClaim) {
      log("welcome: cycle-lock-lost");
      return "lock-lost";
    }
    if (isPauseValue(t10)) {
      paused = true;
      log("welcome: paused");
      return "paused";
    }
    const qv = cell(q0[0], 0);
    if (qv !== plan.q || (qv && !claimFreeNow(qv, plan.key))) {
      log(`welcome: claim-lost row=${n}`);
      return "lost";
    }
    if (stopping) return "stopping";

    // 2. Write our claim. Give up if read-start to write-ack exceeded the mutex bound.
    const claimAt = Math.floor(now());
    const claim = `claim:${instanceId}:${claimAt}:${claimAt + WELCOME_CLAIM_TTL_MS}`;
    const claimExpires = claimAt + WELCOME_CLAIM_TTL_MS;
    try {
      await sheetWrite(qCell, [claim], { op: "claim-write", timeouts: false });
    } catch (err) {
      alert("claim-write-failed", n, `reason=${reasonOf(err)}`);
      await clearIfOurs(qCell, claim, "claim-write-failed", n);
      return "error";
    }
    const giveUp = async (why, result) => {
      await clearIfOurs(qCell, claim, why, n);
      return result;
    };
    try {
      if (now() - t0 > WELCOME_CLAIM_WRITE_MAX_MS) {
        log(`welcome: claim-slow row=${n} ms=${now() - t0}`);
        return await giveUp("claim-slow", "slow");
      }

      // 3. Wait out any rival write, then re-read.
      await deps.sleep(WELCOME_CLAIM_WAIT_MS);
      if (stopping) return await giveUp("stopping", "stopping");
      const [q1, s1, t11] = await sheetRead([qCell, sCell, tCell], "claim-verify");
      if (cell(q1[0], 0) !== claim) {
        log(`welcome: claim-lost row=${n}`);
        return "lost";
      }
      if (cell(s1[0], 0) !== ctx.lockClaim) {
        log("welcome: cycle-lock-lost");
        return await giveUp("lock-lost", "lock-lost");
      }
      if (isPauseValue(t11)) {
        paused = true;
        log("welcome: paused");
        return await giveUp("paused", "paused");
      }

      // 4. Idempotency: is this row's key already in connor@'s Sent?
      try {
        await syncSent(ctx.token, WELCOME_SENT_CHECK_BUDGET_MS);
      } catch (err) {
        alert("sent-check-failed", n, `reason=${reasonOf(err)}`);
        scheduleRetry(plan, "sent-check-failed");
        return await giveUp("sent-check-failed", "check-failed");
      }
      const found = sent.keys.get(plan.key);
      if (found) {
        if (await markSent(tab, plan, found.id, found.at)) {
          retries.delete(plan.key);
          log(`welcome: recovered ${tagOf(plan)} id=${found.id}`);
          return "recovered";
        }
        alert("mark-failed", n, `to=${maskEmail(plan.email)}`);
        return "unmarked";
      }
      if (sent.emails.has(plan.email)) {
        log(`welcome: skip reason=dup-email row=${n}`);
        return await giveUp("dup-email", "dup");
      }
      const tries = attempts.get(plan.key) || 0; // hard Gmail rejections so far

      // 5. Final re-read immediately before the send: Q, S1 and T1 in one read.
      const [q2, s2, t12] = await sheetRead([qCell, sCell, tCell], "presend-read");
      const latest = Math.min(claimExpires, ctx.lockExpires) - WELCOME_SEND_TIMEOUT_MS - WELCOME_SEND_MARGIN_MS;
      const why =
        cell(q2[0], 0) !== claim ? "claim-lost"
          : cell(s2[0], 0) !== ctx.lockClaim ? "lock-lost"
            : isPauseValue(t12) ? "paused"
              : now() > latest ? "claim-expiring"
                : stopping ? "stopping" : "";
      if (why) {
        log(`welcome: presend-check-failed row=${n} reason=${why}`);
        if (why === "paused") paused = true;
        if (why === "claim-lost") return "lost";
        return await giveUp(why, why === "paused" ? "paused" : why === "lock-lost" ? "lock-lost" : why === "stopping" ? "stopping" : "slow");
      }

      // 6. Send.
      const mail = renderWelcome(plan, now());
      const raw = Buffer.from(buildWelcomeMime({ to: plan.email, key: plan.key, ...mail })).toString("base64url");
      const tag = tagOf(plan, mail.block);
      let res;
      try {
        res = await deps.fetch(`${GMAIL}/messages/send`, {
          method: "POST",
          headers: { authorization: `Bearer ${ctx.token}`, "content-type": "application/json" },
          body: JSON.stringify({ raw }),
          signal: AbortSignal.timeout(WELCOME_SEND_TIMEOUT_MS),
        });
      } catch (err) {
        // May or may not have sent. Keep the claim; after it settles, the Sent check decides.
        const reason = err?.name === "TimeoutError" ? "timeout" : "network";
        alert("send-uncertain", n, `reason=${reasonOf(err)} to=${maskEmail(plan.email)}`);
        log(`welcome: uncertain ${tag} reason=${reasonOf(err)}`);
        scheduleRetry(plan, reason, WELCOME_UNCERTAIN_SETTLE_MS);
        return "uncertain";
      }
      if (!res.ok) {
        if (res.status === 401) forgetToken(`rt:${gmailCreds().clientId}`);
        if (res.status === 429 || res.status >= 500) {
          // Probably not sent, but the Sent check runs before any retry. Retried with
          // backoff until the row is 24 h old; these do not count toward the 3 attempts.
          alert("gmail-transient", n, `status=${res.status} to=${maskEmail(plan.email)}`);
          scheduleRetry(plan, `gmail-${res.status}`, 0, httpError("", res).retryAfterMs || 0);
          return "uncertain";
        }
        const tryN = tries + 1;
        attempts.set(plan.key, tryN);
        // Other 4xx: rejected, not sent. 400 means a bad address: fail at once.
        const final = res.status === 400 || tryN >= WELCOME_MAX_ATTEMPTS;
        await sheetWrite(qCell, [final ? `failed:${res.status}` : ""], { op: "claim-reset" }).catch((err) =>
          alert("claim-reset-failed", n, `reason=${reasonOf(err)}`),
        );
        if (final) retries.delete(plan.key);
        alert(final ? "gmail-failed" : "gmail-rejected", n, `status=${res.status} attempt=${tryN} to=${maskEmail(plan.email)}`);
        log(`welcome: gmail-${final ? "failed" : "retry"} ${tag} status=${res.status} attempt=${tryN}`);
        return "failed";
      }
      const data = await res.json().catch(() => ({}));
      const messageId = String(data?.id || "");
      noteSent(plan.key, plan.email, messageId, now());
      retries.delete(plan.key);
      if (await markSent(tab, plan, messageId)) {
        log(`welcome: sent ${tag} age=${plan.ageSec}s id=${messageId}`);
        return "sent";
      }
      unmarked.set(plan.rowKey, { email: plan.email, at: now() });
      alert("mark-failed", n, `to=${maskEmail(plan.email)}`);
      log(`welcome: sent-but-unmarked ${tag} id=${messageId}`);
      return "unmarked";
    } catch (err) {
      // A Sheet call failed after our claim and before any send: nothing went out.
      alert("row-error", n, `reason=${reasonOf(err)}`);
      return await giveUp("row-error", "error");
    }
  }

  /** May we take over this claim right now? Ours when no retry backoff is running, anyone's once expired. */
  function claimFreeNow(q, key) {
    const c = parseClaim(q);
    if (!c) return false;
    if (c.owner === instanceId) return !((retries.get(key)?.notBefore || 0) > now());
    return claimExpired(c, now());
  }

  // ------------------------------------------------------------------ cycle

  async function runCycle() {
    const e = env();
    if (e.PACE_WELCOME_ENABLED !== "true") return { state: "disabled" };
    if (stopping) return { state: "stopped" };
    if (now() - startedAt < startupGraceMs) {
      logOnce("grace", `welcome: startup-grace wait=${Math.round(startupGraceMs / 1000)}s`);
      return { state: "startup-grace" };
    }
    const cutoverMs = parseMt(e.PACE_WELCOME_FROM_MT);
    if (Number.isNaN(cutoverMs)) {
      logOnce("no-cutover", "welcome: off reason=no-cutover");
      logOnce("no-cutover-alert", "welcome: ALERT no-cutover row=-");
      return { state: "no-cutover", off: true };
    }
    const creds = gmailCreds();
    if (!creds.clientId || !creds.clientSecret || !creds.refreshToken) {
      logOnce("no-gmail-config", "welcome: off reason=no-gmail-config");
      logOnce("no-gmail-config-alert", "welcome: ALERT no-gmail-config row=-");
      return { state: "no-gmail-config", off: true };
    }
    if (now() < backoff.until) return { state: "backoff" };

    const tab = sheetTabPrefix(e.PACE_SHEET_RANGE);
    const lockCell = `${tab}S1`;
    const readState = (op) => sheetRead([`${tab}A1:R`, `${tab}T1`, lockCell], op);
    let values, t1, s1;
    try {
      [values, t1, s1] = await readState("cycle-read");
    } catch (err) {
      alert("sheet-read-failed", null, `reason=${reasonOf(err)}`);
      cycleBackoff("sheet-read-failed");
      return { state: "sheet-error" };
    }

    if (isPaused(t1)) return { state: "paused" };

    const header = values[0] || [];
    const q1 = cell(header, COL.sent);
    const r1 = cell(header, COL.msgId);
    if (!q1 && !r1) {
      await sheetWrite(`${tab}Q1:R1`, HEADERS, { op: "headers" }); // header row only
      log("welcome: headers-written");
    } else if (q1 !== HEADERS[0] || r1 !== HEADERS[1]) {
      logOnce("header-mismatch", "welcome: off reason=header-mismatch");
      logOnce("header-mismatch-alert", "welcome: ALERT header-mismatch row=1");
      return { state: "header-mismatch", off: true };
    }

    if (!planCycle(values).todo.length) return { state: "idle", sent: 0 };
    const pre = lockState(cell(s1[0], 0));
    if (pre === "held") {
      log("welcome: cycle-lock-held");
      return { state: "cycle-lock-held" };
    }
    if (pre === "mismatch") {
      log("welcome: cycle-lock-mismatch");
      alert("cycle-lock-mismatch", 1);
      return { state: "cycle-lock-held" };
    }

    let token;
    try {
      token = await gmailToken();
    } catch (err) {
      alert("token-refresh", null, `reason=${reasonOf(err)}`);
      log(`welcome: gmail-unavailable reason=${reasonOf(err)}`);
      cycleBackoff("token-refresh");
      return { state: "gmail-unavailable" };
    }
    try {
      if (!(await checkMailbox(token))) {
        alert("wrong-mailbox", null);
        return { state: "wrong-mailbox" };
      }
    } catch (err) {
      alert("mailbox-check", null, `reason=${reasonOf(err)}`);
      log(`welcome: gmail-unavailable reason=${reasonOf(err)}`);
      cycleBackoff("mailbox-check");
      return { state: "gmail-unavailable" };
    }
    // Full Sent scan (first time in this process), done before any lock or claim.
    try {
      await syncSent(token, sent.synced ? WELCOME_SENT_CHECK_BUDGET_MS : WELCOME_SENT_SYNC_BUDGET_MS);
    } catch (err) {
      alert("sent-check-failed", null, `reason=${reasonOf(err)}`);
      cycleBackoff("sent-check-failed");
      return { state: "sent-check-failed" };
    }
    if (!planCycle(values).todo.length) return { state: "idle", sent: 0 };

    // Cycle lock in S1 (timed mutex): fresh read, write, wait, re-read.
    const lock = await acquireLock(lockCell);
    if (!lock) return { state: lock === null ? "cycle-lock-lost" : "cycle-lock-held" };
    try {
      [values, t1, s1] = await readState("lock-verify");
      if (cell(s1[0], 0) !== lock.claim) {
        log("welcome: cycle-lock-lost");
        return { state: "cycle-lock-lost" };
      }
      if (isPaused(t1)) return { state: "paused" };

      const { todo, sentToday: counted } = planCycle(values);
      let sentToday = counted;
      let sentN = 0;
      let tries = 0;
      const ctx = { token, lockClaim: lock.claim, lockExpires: lock.expires };
      for (const plan of todo) {
        if (stopping) break;
        if (tries >= WELCOME_MAX_PER_CYCLE) break;
        if (sentToday >= WELCOME_MAX_PER_DAY && plan.action === "send") {
          logOnce(`daily-cap:${Math.floor(now() / WELCOME_MAX_AGE_MS)}`, "welcome: daily-cap");
          alert("daily-cap", plan.rowNumber);
          break;
        }
        if (lock.expires - now() < WELCOME_CLAIM_TTL_MS) {
          log("welcome: cycle-budget");
          break;
        }
        tries++;
        let out;
        try {
          if (plan.action === "mark") out = await recoverMark(tab, plan, sent.keys.get(plan.key));
          else if (plan.action === "release") {
            await clearIfOurs(`${tab}Q${plan.rowNumber}`, plan.q, "dup-email", plan.rowNumber);
            out = "released";
          } else if (plan.action === "expire") out = await expireRow(tab, plan);
          else out = await sendOne(tab, plan, ctx);
        } catch (err) {
          alert("row-error", plan.rowNumber, `reason=${reasonOf(err)}`);
          continue;
        }
        if (out === "sent" || out === "unmarked") {
          sentN++;
          sentToday++;
        }
        if (out === "paused" || out === "lock-lost" || out === "stopping") break;
      }
      if (!alerts.length) backoff = { n: 0, until: 0 };
      return { state: "ran", sent: sentN };
    } finally {
      await clearIfOurs(lockCell, lock.claim);
    }
  }

  /** Claimed row past 24 h: mark it if its key is in Sent, else failed:too-old. */
  async function expireRow(tab, plan) {
    const qCell = `${tab}Q${plan.rowNumber}`;
    const [qNow] = await sheetRead([qCell], "expire-read");
    if (cell(qNow[0], 0) !== plan.q) return "lost";
    const found = sent.keys.get(plan.key);
    if (found) return recoverMark(tab, plan, found);
    await sheetWrite(qCell, ["failed:too-old"], { op: "fail-mark" });
    alert("too-old-unsent", plan.rowNumber, `to=${maskEmail(plan.email)}`);
    return "failed";
  }

  /** S1 value -> "free" | "own" | "expired" | "held" | "mismatch". */
  function lockState(value) {
    if (!value) return "free";
    const c = parseClaim(value, WELCOME_CYCLE_LOCK_STALE_MS);
    if (!c) return "mismatch";
    if (c.owner === instanceId) return "own";
    return claimExpired(c, now()) ? "expired" : "held";
  }

  /** Returns { claim, expires } once S1 is ours after the wait; null if lost or slow; false if held. */
  async function acquireLock(lockCell) {
    const t0 = now();
    const [s] = await sheetRead([lockCell], "lock-read");
    const state = lockState(cell(s[0], 0));
    if (state === "held") {
      log("welcome: cycle-lock-held");
      return false;
    }
    if (state === "mismatch") {
      log("welcome: cycle-lock-mismatch");
      alert("cycle-lock-mismatch", 1);
      return false;
    }
    if (state === "expired") {
      log("welcome: stale-cycle-lock");
      alert("stale-cycle-lock", 1, "action=take-over");
    }
    const at = Math.floor(now());
    const expires = at + WELCOME_LOCK_TTL_MS;
    const claim = `claim:${instanceId}:${at}:${expires}`;
    try {
      await sheetWrite(lockCell, [claim], { op: "lock-write", timeouts: false });
    } catch (err) {
      alert("lock-write-failed", 1, `reason=${reasonOf(err)}`);
      await clearIfOurs(lockCell, claim);
      return null;
    }
    if (now() - t0 > WELCOME_CLAIM_WRITE_MAX_MS) {
      log(`welcome: cycle-lock-slow ms=${now() - t0}`);
      await clearIfOurs(lockCell, claim);
      return null;
    }
    await deps.sleep(WELCOME_CLAIM_WAIT_MS);
    return { claim, expires };
  }

  function isPaused(t1) {
    if (isPauseValue(t1)) {
      if (!paused) log("welcome: paused");
      paused = true;
      return true;
    }
    if (paused) log("welcome: resumed");
    paused = false;
    return false;
  }

  /** Plans one cycle from a Sheet read: { todo, sentToday }. Logs skips once. */
  function planCycle(values) {
    const cutoverMs = parseMt(env().PACE_WELCOME_FROM_MT);
    const t = now();
    for (const [k, v] of unmarked) if (t - v.at > WELCOME_MAX_AGE_MS) unmarked.delete(k);
    const plans = planWelcome(values, {
      now: t,
      cutoverMs,
      sheetId: env().PACE_SHEET_ID || "",
      liveTestEmail: env().PACE_WELCOME_LIVE_TEST_EMAIL || "",
      blockedKeys: new Set(unmarked.keys()),
      blockedEmails: new Set([...unmarked.values()].map((v) => v.email)),
      sent: { keys: sent.keys, emails: new Set(sent.emails.keys()) },
      claimFree: claimFreeNow,
      retryWait: (key) => (retries.get(key)?.notBefore || 0) > t,
    });

    let sentToday = unmarked.size;
    for (const p of plans) {
      if (p.reason === "already-sent" && t - parseMt(p.q) <= WELCOME_MAX_AGE_MS) sentToday++;
      if (p.q && p.action !== "skip") {
        const c = parseClaim(p.q);
        if (c && c.owner !== instanceId) {
          logOnce(`stale:${p.key}:${p.q}`, `welcome: ALERT stale-claim row=${p.rowNumber} to=${maskEmail(p.email)} action=recover`);
          alerts.push({ reason: "stale-claim", row: p.rowNumber });
        }
      }
      if (p.reason === "bad-claim") {
        logOnce(`bad-claim:${p.rowNumber}:${p.q}`, `welcome: ALERT bad-claim row=${p.rowNumber}`);
        alerts.push({ reason: "bad-claim", row: p.rowNumber });
      }
      if (["too-old", "bad-track", "bad-email", "dup-email", "bad-timestamp", "test-row"].includes(p.reason) && p.action === "skip") {
        logOnce(`skip:${p.reason}:${p.rowNumber}:${p.key || ""}`, `welcome: skip reason=${p.reason} row=${p.rowNumber}`);
      }
    }
    return { todo: plans.filter((p) => p.action !== "skip"), sentToday };
  }

  /** U1 status: ALERT on any failure, ok after a cycle that did work, idle heartbeat at most every 10 min. */
  async function writeStatus(result) {
    if (result.off) return; // config problems: the Sheet layout or settings are not ours to touch
    let text;
    let kind;
    if (alerts.length) {
      const a = alerts[0];
      kind = `ALERT ${a.reason} row=${a.row ?? "-"}`;
      if (kind === lastStatus.kind && now() - lastStatus.at < 60 * 1000) return;
      text = `ALERT ${formatMt(new Date(now()))} ${a.reason} row=${a.row ?? "-"}`;
    } else if (result.state === "ran") {
      kind = "ok";
      text = `ok ${formatMt(new Date(now()))}`;
    } else if (result.state === "idle") {
      if (now() - lastStatus.at < WELCOME_U1_IDLE_MS) return;
      kind = "ok";
      text = `ok ${formatMt(new Date(now()))}`;
    } else return;
    try {
      await sheetWrite(`${sheetTabPrefix(env().PACE_SHEET_RANGE)}U1`, [text], { op: "status" });
      lastStatus = { at: now(), kind };
    } catch (err) {
      log(`welcome: ALERT status-write-failed row=- reason=${reasonOf(err)}`);
    }
  }

  async function cycle() {
    if (running) return { state: "busy" };
    alerts = [];
    let done;
    running = new Promise((r) => (done = r));
    let result;
    try {
      result = await runCycle();
    } catch (err) {
      alert("cycle-error", null, `reason=${reasonOf(err)}`);
      result = { state: "error" };
    }
    try {
      await writeStatus(result);
    } finally {
      running = null;
      done();
    }
    return result;
  }

  function start() {
    if (env().PACE_WELCOME_ENABLED !== "true") {
      log("welcome: off reason=disabled");
      return false;
    }
    if (timer) return true;
    stopping = false;
    log(`welcome: on instance=${instanceId} poll=${WELCOME_POLL_MS / 1000}s grace=${Math.round(startupGraceMs / 1000)}s`);
    timer = setInterval(() => void cycle(), WELCOME_POLL_MS);
    timer.unref?.();
    return true;
  }

  /** Stops the timer and new rows at once; resolves when the current cycle is done. */
  function stop() {
    stopping = true;
    if (timer) clearInterval(timer);
    timer = null;
    return running || Promise.resolve();
  }

  return { cycle, start, stop, instanceId };
}
