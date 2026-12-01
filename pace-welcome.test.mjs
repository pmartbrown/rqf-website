import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { _clearGoogleTokenCache } from "./lib/pace-google.mjs";
import {
  createWelcomePoller, formatMt, maskEmail, parseMt, planWelcome,
  WELCOME_MIN_AGE_MS, WELCOME_STALE_CLAIM_MS,
} from "./lib/pace-welcome.mjs";
import {
  buildWelcomeMime, PACE_WELCOME_CALL_SWITCH, PACE_WELCOME_FROM, renderWelcome,
} from "./lib/pace-welcome-email.mjs";

// All data here is fake. No network: every call goes to the fake below.

const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const SA = { client_email: "w@test.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) };
const CUTOVER = "2026-12-01 13:00:00"; // MT
const BASE_ENV = {
  PACE_SHEET_ID: "sheet-xyz",
  GOOGLE_SA_JSON: JSON.stringify(SA),
  PACE_WELCOME_ENABLED: "true",
  PACE_WELCOME_FROM_MT: CUTOVER,
  PACE_WELCOME_GMAIL_CLIENT_ID: "wcid",
  PACE_WELCOME_GMAIL_CLIENT_SECRET: "wsecret",
  PACE_WELCOME_GMAIL_REFRESH_TOKEN: "wrtok",
};
const HEADER = [
  "timestamp_mt", "first_name", "last_name", "email", "phone", "track", "deal_call_requested",
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "referrer", "page_url", "lead_source", "hubspot_synced",
];
const T0 = parseMt("2026-12-01 14:00:00"); // a submit time after the cutover, before the call switch

function lead(ts, { first = "Jane", email = "jane@example.com", track = "borrower", deal = "no" } = {}) {
  return [ts, first, "Tester", email, "555-0100", track, deal, "", "", "", "", "", "", "", "pace-burner-2026-12-01", "no"];
}

/** In-memory Sheet + Gmail. grid is 0-based rows/cols; row 1 = grid[0]. */
function fakeGoogle(rows, { header = HEADER, gmail, profile = "connor@realquickfunds.com", sheetWrite } = {}) {
  const grid = [header.slice(), ...rows.map((r) => r.slice())];
  const calls = [];
  const writes = [];
  const sends = [];
  const colIdx = (letters) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const parseRange = (r) => {
    const m = /^(?:.*!)?([A-Z]+)(\d+)(?::([A-Z]+)(\d*))?$/.exec(decodeURIComponent(r));
    return { c1: colIdx(m[1]), r1: +m[2] - 1, c2: m[3] ? colIdx(m[3]) : colIdx(m[1]), r2: m[4] ? +m[4] - 1 : m[3] ? Infinity : +m[2] - 1 };
  };
  const read = (r) => {
    const { c1, r1, c2, r2 } = parseRange(r);
    const out = [];
    for (let i = r1; i < grid.length && i <= r2; i++) out.push((grid[i] || []).slice(c1, c2 + 1).map((v) => v ?? ""));
    while (out.length && !out[out.length - 1].some((v) => v !== "")) out.pop();
    return out;
  };
  const fetch = async (url, init = {}) => {
    const method = init.method || "GET";
    calls.push({ url, method, body: init.body });
    const ok = (json, status = 200) => ({ status, ok: status < 300, json: async () => json });
    if (url.startsWith("https://oauth2.googleapis.com/token")) return ok({ access_token: "tok", expires_in: 3600 });
    if (url.includes("values:batchGet")) {
      const ranges = new URL(url).searchParams.getAll("ranges");
      return ok({ valueRanges: ranges.map((r) => ({ range: r, values: read(r) })) });
    }
    if (url.includes("sheets.googleapis.com") && method === "PUT") {
      const range = decodeURIComponent(url.split("/values/")[1].split("?")[0]);
      const values = JSON.parse(init.body).values[0];
      if (sheetWrite) {
        const r = sheetWrite(range, values);
        if (r) return r;
      }
      const { c1, r1 } = parseRange(range);
      writes.push({ range, values });
      grid[r1] = grid[r1] || [];
      values.forEach((v, i) => (grid[r1][c1 + i] = v));
      return ok({});
    }
    if (url.endsWith("/users/me/profile")) return ok({ emailAddress: profile });
    if (url.endsWith("/users/me/messages/send")) {
      const raw = Buffer.from(JSON.parse(init.body).raw, "base64url").toString("utf8");
      sends.push(raw);
      if (gmail) {
        const r = gmail(sends.length, raw);
        if (r instanceof Error) throw r;
        return r;
      }
      return ok({ id: `msg${sends.length}` });
    }
    return ok({}, 404);
  };
  return { grid, calls, writes, sends, fetch, cell: (row, col) => grid[row - 1]?.[col] ?? "" };
}

function poller(g, { now = T0 + 135 * 1000, env = {}, instanceId = "i1", sleep } = {}) {
  _clearGoogleTokenCache();
  const logs = [];
  const clock = { now };
  const p = createWelcomePoller({
    fetch: g.fetch,
    log: (l) => logs.push(l),
    sleep: sleep || (async () => {}),
    env: { ...BASE_ENV, ...env },
    now: () => clock.now,
    instanceId,
  });
  return { p, logs, clock };
}

const Q = 16;
const R = 17;
const S = 18;
const mimeText = (raw) => {
  const parts = raw.split(/\r\n--pacew_[^\r\n]+/);
  const decode = (part) => Buffer.from(part.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8");
  return { text: decode(parts[1]), html: decode(parts[2]) };
};

// --------------------------------------------------------------------------- time

test("parseMt: DST-correct America/Denver parsing (March and November)", () => {
  assert.equal(new Date(parseMt("2026-03-08 01:59:59")).toISOString(), "2026-03-08T08:59:59.000Z"); // MST
  assert.equal(new Date(parseMt("2026-03-08 03:00:00")).toISOString(), "2026-03-08T09:00:00.000Z"); // MDT
  assert.ok(Number.isNaN(parseMt("2026-03-08 02:30:00")), "skipped hour does not exist");
  assert.equal(new Date(parseMt("2026-11-01 00:30:00")).toISOString(), "2026-11-01T06:30:00.000Z"); // MDT
  assert.equal(new Date(parseMt("2026-11-01 03:00:00")).toISOString(), "2026-11-01T10:00:00.000Z"); // MST
  assert.equal(new Date(parseMt("2026-12-01 19:00:00")).toISOString(), "2026-12-02T02:00:00.000Z");
  assert.equal(new Date(parseMt("2026-07-04 12:00:00")).toISOString(), "2026-07-04T18:00:00.000Z");
  for (const bad of ["", "2026-02-30 10:00:00", "2026-12-01 24:00:00", "12/01/2026 10:00", "2026-12-01", null]) assert.ok(Number.isNaN(parseMt(bad)));
  for (const s of ["2026-03-08 03:00:00", "2026-11-01 03:00:00", "2026-12-01 14:00:00"]) assert.equal(formatMt(new Date(parseMt(s))), s);
  assert.equal(maskEmail("jane@example.com"), "j***@example.com");
});

// --------------------------------------------------------------------------- planning

test("plan: age gate 129 s no, 130 s yes; 24 h max", () => {
  const ts = formatMt(new Date(T0));
  const values = [HEADER, lead(ts)];
  const cutoverMs = parseMt(CUTOVER);
  assert.equal(WELCOME_MIN_AGE_MS, 130000);
  assert.equal(planWelcome(values, { now: T0 + 129000, cutoverMs })[0].reason, "too-new");
  assert.equal(planWelcome(values, { now: T0 + 130000, cutoverMs })[0].action, "send");
  assert.equal(planWelcome(values, { now: T0 + 24 * 3600e3, cutoverMs })[0].action, "send");
  assert.equal(planWelcome(values, { now: T0 + 24 * 3600e3 + 1000, cutoverMs })[0].reason, "too-old");
});

test("plan: bad track, bad email, duplicate email, already sent, claims", () => {
  const ts = formatMt(new Date(T0));
  const sentRow = lead(ts, { email: "dup@example.com" });
  sentRow[Q] = "2026-12-01 14:02:20";
  const values = [
    HEADER,
    lead(ts, { track: "lender" }),
    lead(ts, { email: "not-an-email" }),
    sentRow,
    lead(ts, { email: "DUP@example.com" }),
    lead(ts, { email: "twice@example.com" }),
    lead(ts, { email: "Twice@Example.com" }),
  ];
  const plans = planWelcome(values, { now: T0 + 200000, cutoverMs: parseMt(CUTOVER) });
  assert.deepEqual(plans.map((p) => p.reason || p.action), ["bad-track", "bad-email", "already-sent", "dup-email", "send", "dup-email"]);
});

// --------------------------------------------------------------------------- email copy

test("render: both tracks, both call blocks, P.S., bold, name fallback, no dashes", () => {
  const before = PACE_WELCOME_CALL_SWITCH - 1;
  const at = PACE_WELCOME_CALL_SWITCH;
  assert.equal(new Date(PACE_WELCOME_CALL_SWITCH).toISOString(), "2026-12-02T02:00:00.000Z");
  const all = [];
  for (const track of ["borrower", "funder"]) {
    for (const deal of [false, true]) {
      for (const now of [before, at]) {
        const m = renderWelcome({ firstName: "  ", track, deal }, now);
        all.push(m);
        assert.equal(m.subject, "Your Transactional Funding Playbook is here");
        assert.match(m.text, /^Hi there,\n\nHere's your Transactional Funding Playbook:\nhttps:\/\/realquickfunds\.com\/pace\/transactional-funding-playbook\.pdf\?v=5\n\n/);
        assert.equal(m.block, now === before ? "tonight" : "evergreen");
        if (now === before) {
          assert.match(m.text, /Your second gift is tonight\..*\nhttps:\/\/meet\.google\.com\/utv-sqhb-rbj\n\nAdd it to your calendar:\nhttps:\/\/realquickfunds\.com\/pace\/live-call\.ics/);
          assert.match(m.preview, /tonight/i);
        } else {
          assert.doesNotMatch(m.text + m.html, /meet\.google|live-call\.ics|Dec \d|tonight/i);
          assert.match(m.text, /Your second gift: free live Funding Hub calls\..*\nhttps:\/\/www\.skool\.com\/fundinghub\/calendar/);
          assert.match(m.html, /<a href="https:\/\/www\.skool\.com\/fundinghub\/calendar"/);
        }
        assert.match(m.html, new RegExp(`<div style="display:none[^"]*">${m.preview.replace("'", "&#39;")}</div>`));
        const ps = /P\.S\. You said you have a deal/;
        if (deal) {
          assert.match(m.text, /depending on the state and the deal\.\n\nP\.S\. You said you have a deal.*within business hours of the submission\.\n\nThanks,\n\nConnor\n\nReal Quick Funds\nconnor@realquickfunds\.com\nrealquickfunds\.com\n\n/);
        } else assert.doesNotMatch(m.text + m.html, ps);
        assert.match(m.text, /\n\nBusiness purpose funding for investment property only\. We do not provide consumer funding\.\n$/);
        assert.match(m.text, /Real Quick Funds is not affiliated with, sponsored by, or endorsed by Pace Morby or his companies\./);
        assert.match(m.html, /<a href="mailto:connor@realquickfunds\.com"[^>]*>connor@realquickfunds\.com<\/a>/);
        assert.match(m.html, /<br><a href="https:\/\/realquickfunds\.com"[^>]*>realquickfunds\.com<\/a><\/p>/);
        assert.match(m.html, /<a href="https:\/\/realquickfunds\.com\/pace\/transactional-funding-playbook\.pdf\?v=5"/);
        assert.doesNotMatch(m.text, /<|\*\*|\{\{|-->/);
        if (track === "funder") {
          assert.match(m.html, /<strong>we split our profit 50\/50 with you<\/strong> as a referral partner/);
          assert.match(m.text, /When a deal you bring us funds, we split our profit 50\/50 with you as a referral partner\./);
          assert.match(m.text, /\n\nSubmit a deal through your white label site, or https:\/\/realquickfunds\.com if you don't have one\./);
          assert.match(m.html, /<a href="https:\/\/www\.skool\.com\/fundinghub"/);
          assert.match(m.preview, /referral partners get paid/);
        } else {
          assert.doesNotMatch(m.html, /<strong>/);
          assert.match(m.text, /Stack Method Calculator: https:\/\/realquickfunds\.com\/calculators\/stack\n\nEcho Calculator: https:\/\/realquickfunds\.com\/calculators\/echo/);
          assert.match(m.html, /<a href="https:\/\/realquickfunds\.com\/calculators\/echo"/);
        }
      }
    }
  }
  for (const m of all) assert.doesNotMatch(m.subject + m.preview + m.text + m.html, /[‒–—―]/, "no en or em dashes");
  assert.match(renderWelcome({ firstName: " Al<b> ", track: "borrower", deal: false }, at).html, /Hi Al&lt;b&gt;,/);
  assert.throws(() => renderWelcome({ firstName: "x", track: "lender" }), /bad-track/);
});

test("mime: From header, single recipient, multipart text + HTML, no Cc/Bcc", () => {
  assert.equal(PACE_WELCOME_FROM, '"Connor, Real Quick Funds" <connor@realquickfunds.com>');
  const raw = buildWelcomeMime({ to: "jane@example.com", ...renderWelcome({ firstName: "Jane", track: "funder", deal: true }, 0) });
  assert.match(raw, /^From: "Connor, Real Quick Funds" <connor@realquickfunds\.com>\r\nTo: jane@example\.com\r\nSubject: Your Transactional Funding Playbook is here\r\n/);
  assert.doesNotMatch(raw, /^(Cc|Bcc|Reply-To):/im);
  assert.match(raw, /multipart\/alternative/);
  const { text, html } = mimeText(raw);
  assert.match(text, /^Hi Jane,/);
  assert.match(html, /<strong>we split our profit 50\/50 with you<\/strong>/);
  for (const to of ["a@b.com\r\nBcc: x@y.com", "a@b.com, c@d.com", "", "x"]) {
    assert.throws(() => buildWelcomeMime({ to, subject: "s", text: "t", html: "h" }), /bad-recipient/);
  }
});

// --------------------------------------------------------------------------- poller

test("poller: sends one email after 130 s, marks Q and R, never resends", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)), { first: "Jane", deal: "yes" })]);
  const { p, logs, clock } = poller(g, { now: T0 + 129000 });
  assert.equal((await p.cycle()).sent, 0);
  assert.equal(g.sends.length, 0);
  assert.equal(g.cell(1, Q), "welcome_sent_at", "headers written");
  assert.equal(g.cell(1, R), "welcome_message_id");

  clock.now = T0 + 130000;
  assert.equal((await p.cycle()).sent, 1);
  assert.equal(g.sends.length, 1);
  assert.equal(g.cell(2, Q), formatMt(new Date(clock.now)));
  assert.equal(g.cell(2, R), "msg1");
  const raw = g.sends[0];
  assert.match(raw, /^From: "Connor, Real Quick Funds" <connor@realquickfunds\.com>\r\nTo: jane@example\.com\r\n/);
  const { text } = mimeText(raw);
  assert.match(text, /^Hi Jane,/);
  assert.match(text, /P\.S\. You said you have a deal/);
  assert.match(text, /meet\.google\.com/, "before the switch: tonight block");

  // Profile was checked before the first send, once per process.
  assert.equal(g.calls.filter((c) => c.url.endsWith("/profile")).length, 1);
  const order = g.calls.map((c) => (c.url.endsWith("/profile") ? "profile" : c.url.endsWith("/send") ? "send" : "")).filter(Boolean);
  assert.deepEqual(order, ["profile", "send"]);

  // Token request used the new connor@ env names.
  const rt = g.calls.find((c) => c.url.startsWith("https://oauth2") && String(c.body).includes("refresh_token"));
  assert.equal(new URLSearchParams(rt.body).get("client_id"), "wcid");

  clock.now += 60000;
  await p.cycle();
  assert.equal(g.sends.length, 1);
  const sentLog = logs.find((l) => l.startsWith("welcome: sent "));
  assert.match(sentLog, /row=2 track=borrower deal=yes block=tonight to=j\*\*\*@example\.com age=130s id=msg1/);
  assert.ok(logs.every((l) => !/jane@|Jane|Tester|555-0100/.test(l)), "no PII in logs");
});

test("poller: evergreen block after the switch instant", async () => {
  const ts = formatMt(new Date(PACE_WELCOME_CALL_SWITCH - 130000));
  const g = fakeGoogle([lead(ts, { track: "funder" })]);
  const { p } = poller(g, { now: PACE_WELCOME_CALL_SWITCH });
  await p.cycle();
  const { text, html } = mimeText(g.sends[0]);
  assert.doesNotMatch(text, /meet\.google|live-call\.ics/);
  assert.match(text, /fundinghub\/calendar/);
  assert.match(html, /<strong>we split our profit 50\/50 with you<\/strong>/);
});

test("poller: cutover blocks older rows and never writes to them", async () => {
  const old = lead("2026-12-01 12:59:59", { email: "old@example.com" });
  const g = fakeGoogle([old, lead(formatMt(new Date(T0)))]);
  const { p } = poller(g);
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.match(g.sends[0], /To: jane@example\.com/);
  assert.ok(g.writes.every((w) => !/!?[A-Z]+2(:|$)/.test(w.range)), "row 2 (before cutover) never written");
  assert.equal(g.grid[1].length, 16, "row 2 still has only A:P");
});

test("poller: missing or bad cutover sends nothing and logs no-cutover", async () => {
  for (const from of [undefined, "", "yesterday"]) {
    const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
    const env = { PACE_WELCOME_FROM_MT: from };
    const { p, logs } = poller(g, { env });
    await p.cycle();
    await p.cycle();
    assert.equal(g.calls.length, 0, "not even a Sheet read");
    assert.deepEqual(logs, ["welcome: off reason=no-cutover"]);
  }
});

test("poller: PAUSE in T1 stops sends (any case), resumes when cleared", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  g.grid[0][19] = "pause";
  const { p, logs } = poller(g);
  await p.cycle();
  assert.equal(g.sends.length, 0);
  assert.equal(g.writes.length, 0);
  assert.ok(logs.includes("welcome: paused"));
  g.grid[0][19] = "";
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.ok(logs.includes("welcome: resumed"));
});

test("poller: PAUSE set during the claim wait stops before sending", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const { p } = poller(g, { sleep: async () => (g.grid[0][19] = "PAUSE") });
  await p.cycle();
  assert.equal(g.sends.length, 0);
  assert.equal(g.cell(2, Q), "", "claim released");
  assert.equal(g.cell(1, S), "", "cycle lock released after PAUSE");
});

test("poller: disabled flag runs nothing", async () => {
  for (const flag of [undefined, "", "TRUE", "1", "yes", " true"]) {
    const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
    const { p, logs } = poller(g, { env: { PACE_WELCOME_ENABLED: flag } });
    assert.equal(p.start(), false);
    assert.deepEqual(await p.cycle(), { state: "disabled" });
    assert.equal(g.calls.length, 0);
    assert.deepEqual(logs, ["welcome: off reason=disabled"]);
  }
});

test("poller: wrong mailbox blocks every send and rechecks next cycle", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))], { profile: "paul@realquickfunds.com" });
  const { p, logs } = poller(g);
  await p.cycle();
  await p.cycle();
  assert.equal(g.sends.length, 0);
  assert.equal(g.writes.filter((w) => w.range.includes("Q2")).length, 0, "no claim written");
  assert.equal(logs.filter((l) => l === "welcome: wrong-mailbox").length, 2);
  assert.equal(g.calls.filter((c) => c.url.endsWith("/profile")).length, 2);
});

test("poller: two instances racing on one row send once", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const tick = () => new Promise((r) => setTimeout(r, 20));
  _clearGoogleTokenCache();
  const logs = [];
  const mk = (id) =>
    createWelcomePoller({ fetch: g.fetch, log: (l) => logs.push(`${id} ${l}`), sleep: tick, env: BASE_ENV, now: () => T0 + 140000, instanceId: id });
  await Promise.all([mk("a").cycle(), mk("b").cycle()]);
  assert.equal(g.sends.length, 1);
  assert.match(g.cell(2, Q), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

test("poller: claim lost means skip", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))], {
    sheetWrite: (range, values) => {
      if (/Q2$/.test(range) && String(values[0]).startsWith("claim:")) {
        g.grid[1][Q] = "claim:other:1"; // another instance overwrote us
        return { status: 200, ok: true, json: async () => ({}) };
      }
    },
  });
  const { p, logs } = poller(g);
  await p.cycle();
  assert.equal(g.sends.length, 0);
  assert.ok(logs.includes("welcome: claim-lost row=2"));
});

test("poller: Gmail non-2xx resets the claim, retries on later cycles, then failed:<status> after 3", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))], { gmail: () => ({ status: 500, ok: false, json: async () => ({}) }) });
  const { p, clock, logs } = poller(g);
  await p.cycle();
  assert.equal(g.cell(2, Q), "");
  clock.now += 30000;
  await p.cycle();
  assert.equal(g.cell(2, Q), "");
  clock.now += 30000;
  await p.cycle();
  assert.equal(g.cell(2, Q), "failed:500");
  clock.now += 30000;
  await p.cycle();
  assert.equal(g.sends.length, 3);
  assert.ok(logs.some((l) => /^welcome: gmail-failed .*status=500 attempt=3/.test(l)));
});

test("poller: timeout leaves the claim, never resends, then logs stale-claim", async () => {
  const err = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
  const g = fakeGoogle([lead(formatMt(new Date(T0)))], { gmail: () => err });
  const { p, clock, logs } = poller(g);
  await p.cycle();
  assert.match(g.cell(2, Q), /^claim:i1:\d+$/);
  assert.ok(logs.some((l) => /^welcome: uncertain row=2 .*reason=timeout$/.test(l)));
  clock.now += WELCOME_STALE_CLAIM_MS + 60000;
  await p.cycle();
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.match(g.cell(2, Q), /^claim:/);
  assert.equal(logs.filter((l) => l.startsWith("welcome: stale-claim row=2")).length, 1);

  // A fresh process with the claim still in Q also never sends.
  const fresh = poller(g, { now: clock.now, instanceId: "i2" });
  await fresh.p.cycle();
  assert.equal(g.sends.length, 1);
});

test("poller: sent-but-unmarked never resends, even if Q is cleared by hand", async () => {
  let failMarks = true;
  const g = fakeGoogle([lead(formatMt(new Date(T0)))], {
    sheetWrite: (range) => (failMarks && /Q2:R2$/.test(range) ? { status: 503, ok: false, json: async () => ({}) } : undefined),
  });
  const sleeps = [];
  const { p, clock, logs } = poller(g, { sleep: async (ms) => sleeps.push(ms) });
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.ok(logs.some((l) => l.startsWith("welcome: sent-but-unmarked row=2")));
  assert.deepEqual(sleeps, [1500, 1500, 1000, 2000, 4000, 8000], "cycle-lock wait + claim wait + backoff between 5 mark attempts");
  g.grid[1][Q] = "";
  failMarks = false;
  clock.now += 60000;
  await p.cycle();
  assert.equal(g.sends.length, 1);
});

test("poller: a repeat submit with the same email gets one welcome", async () => {
  const ts = formatMt(new Date(T0));
  const g = fakeGoogle([lead(ts), lead(formatMt(new Date(T0 + 1000)), { email: "JANE@example.com", track: "funder" })]);
  const { p, clock } = poller(g, { now: T0 + 200000 });
  await p.cycle();
  clock.now += 60000;
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.equal(g.cell(3, Q), "", "duplicate row left untouched");
});

test("poller: at most 10 sends per cycle, in Sheet order", async () => {
  const rows = Array.from({ length: 12 }, (_, i) => lead(formatMt(new Date(T0)), { email: `p${i}@example.com` }));
  const g = fakeGoogle(rows);
  const { p, clock } = poller(g);
  assert.equal((await p.cycle()).sent, 10);
  assert.match(g.sends[0], /To: p0@example\.com/);
  clock.now += 30000;
  assert.equal((await p.cycle()).sent, 2);
});

test("poller: daily cap stops at 300 sends in a rolling 24 h", async () => {
  const now = T0 + 140000;
  const rows = Array.from({ length: 300 }, (_, i) => {
    const r = lead(formatMt(new Date(T0 - 3600e3)), { email: `s${i}@example.com` });
    r[Q] = formatMt(new Date(now - 3600e3));
    return r;
  });
  rows.push(lead(formatMt(new Date(T0))));
  const g = fakeGoogle(rows, {});
  const { p, logs } = poller(g, { now, env: { PACE_WELCOME_FROM_MT: "2026-12-01 00:00:00" } });
  await p.cycle();
  assert.equal(g.sends.length, 0);
  assert.ok(logs.includes("welcome: daily-cap"));
});

test("poller: existing headers kept; a different Q1/R1 stops the poller", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))], { header: [...HEADER, "welcome_sent_at", "welcome_message_id"] });
  await poller(g).p.cycle();
  assert.ok(g.writes.every((w) => !w.range.includes("Q1")));
  assert.equal(g.sends.length, 1);

  const g2 = fakeGoogle([lead(formatMt(new Date(T0)))], { header: [...HEADER, "notes"] });
  const { p, logs } = poller(g2);
  await p.cycle();
  assert.equal(g2.sends.length, 0);
  assert.equal(g2.writes.length, 0);
  assert.ok(logs.includes("welcome: off reason=header-mismatch"));
});

test("poller: cycles never overlap", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  let release;
  const gate = new Promise((r) => (release = r));
  const { p } = poller(g, { sleep: () => gate });
  const first = p.cycle();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(await p.cycle(), { state: "busy" });
  release();
  await first;
  assert.equal(g.sends.length, 1);
});

test("poller: tab name from PACE_SHEET_RANGE is used for every range", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  await poller(g, { env: { PACE_SHEET_RANGE: "'RQF Leads'!A:P" } }).p.cycle();
  const ranges = g.calls.filter((c) => c.url.includes("sheets.googleapis.com")).map((c) => decodeURIComponent(c.url));
  assert.ok(ranges.length > 3);
  assert.ok(ranges.every((u) => u.includes("'RQF Leads'!")), "all ranges carry the tab");
});

// --------------------------------------------------------------------------- single sender

const SENT_MARK = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/**
 * The audit race: two instances, two eligible rows, the first Gmail send takes
 * 6 s. Virtual time runs 20x faster. Each instance gets its own fetch view;
 * isolateLock gives each a private S1 so only the per-row re-read protects.
 */
async function race({ isolateLock = false, startGapMs = 50 } = {}) {
  const SCALE = 0.05;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms * SCALE));
  const g = fakeGoogle([
    lead(formatMt(new Date(T0)), { email: "lead0@example.com" }),
    lead(formatMt(new Date(T0)), { email: "lead1@example.com" }),
  ]);
  const regressions = [];
  const inner = g.fetch;
  let slowDone = false;
  const view = (id) => async (url, init = {}) => {
    if (isolateLock && id === "b") url = url.replace(/S1(?=[?&]|$)/g, "U1"); // b's lock lives in U1
    if (url.endsWith("/messages/send")) {
      if (!slowDone) {
        slowDone = true;
        await wait(6000);
      } else await wait(600);
    } else if (url.includes("values:batchGet")) await wait(200);
    else if (init.method === "PUT") {
      await wait(300);
      const range = decodeURIComponent(url.split("/values/")[1].split("?")[0]);
      const m = /Q(\d+)(:|$)/.exec(range);
      const next = JSON.parse(init.body).values[0][0];
      if (m && SENT_MARK.test(g.cell(+m[1], Q)) && String(next).startsWith("claim:")) regressions.push(range);
    }
    return inner(url, init);
  };
  _clearGoogleTokenCache();
  const logs = [];
  const mk = (id) =>
    createWelcomePoller({ fetch: view(id), log: (l) => logs.push(`${id} ${l}`), sleep: wait, env: BASE_ENV, now: () => T0 + 140000, instanceId: id });
  const a = mk("a");
  const b = mk("b");
  await Promise.all([a.cycle(), wait(startGapMs).then(() => b.cycle())]);
  const to = g.sends.map((raw) => /\r\nTo: (.*)\r\n/.exec(raw)[1]).sort();
  return { g, to, regressions, logs };
}

test("single sender: audit race (2 instances, 2 rows, 6 s first send) emails each address once", async () => {
  for (const startGapMs of [0, 50, 1000, 3000]) {
    const { g, to, regressions, logs } = await race({ startGapMs });
    assert.deepEqual(to, ["lead0@example.com", "lead1@example.com"], `gap ${startGapMs}: ${logs.join(" | ")}`);
    assert.deepEqual(regressions, [], "Q never goes from a sent mark back to a claim");
    assert.match(g.cell(2, Q), SENT_MARK);
    assert.match(g.cell(3, Q), SENT_MARK);
    assert.equal(g.cell(1, S), "", "cycle lock released");
  }
});

test("single sender: per-row re-read alone (cycle lock bypassed) still emails each address once", async () => {
  for (const startGapMs of [0, 50, 1000, 3000]) {
    const { g, to, regressions } = await race({ isolateLock: true, startGapMs });
    assert.deepEqual(to, ["lead0@example.com", "lead1@example.com"], `gap ${startGapMs}`);
    assert.deepEqual(regressions, []);
    assert.match(g.cell(2, Q), SENT_MARK);
    assert.match(g.cell(3, Q), SENT_MARK);
  }
});

test("single sender: pre-claim re-read finds a claim or a sent mark, so no write and no send", async () => {
  for (const found of ["claim:other:1", "2026-12-01 14:02:30"]) {
    const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
    const inner = g.fetch;
    g.fetch = async (url, init) => {
      const u = decodeURIComponent(url);
      if (u.includes("values:batchGet") && u.includes("ranges=Q2&")) g.grid[1][Q] = found; // changed after the plan read
      return inner(url, init);
    };
    const { p, logs } = poller(g);
    await p.cycle();
    assert.equal(g.sends.length, 0);
    assert.equal(g.writes.filter((w) => /Q2/.test(w.range)).length, 0, "Q2 never written");
    assert.equal(g.cell(2, Q), found);
    assert.ok(logs.includes("welcome: claim-lost row=2"));
  }
});

test("cycle lock: a live foreign claim in S1 skips the cycle; a mismatch is never overwritten", async () => {
  const now = T0 + 140000;
  for (const [s1, line] of [[`claim:other:${now - 60000}`, "welcome: cycle-lock-held"], ["notes", "welcome: cycle-lock-mismatch"]]) {
    const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
    g.grid[0][S] = s1;
    const { p, logs } = poller(g, { now });
    assert.equal((await p.cycle()).state, "cycle-lock-held");
    assert.equal(g.sends.length, 0);
    assert.deepEqual(g.writes.filter((w) => !/Q1:R1$/.test(w.range)), [], "no claim, no lock write");
    assert.equal(g.cell(1, S), s1);
    assert.ok(logs.includes(line));
  }
});

test("cycle lock: a claim older than 3 min is stale and taken over", async () => {
  const now = T0 + 140000;
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  g.grid[0][S] = `claim:other:${now - 3 * 60 * 1000 - 1}`;
  const { p, logs } = poller(g, { now });
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.ok(logs.includes("welcome: stale-cycle-lock"));
  assert.ok(g.writes.some((w) => /S1$/.test(w.range) && w.values[0] === `claim:i1:${now}`));
  assert.equal(g.cell(1, S), "", "released after the cycle");
});

test("cycle lock: lost on re-read means no claims and no sends; the other lock is left alone", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))], {
    sheetWrite: (range, values) => {
      if (/S1$/.test(range) && String(values[0]).startsWith("claim:i1:")) {
        g.grid[0][S] = "claim:other:9"; // another process wrote after us
        return { status: 200, ok: true, json: async () => ({}) };
      }
    },
  });
  const { p, logs } = poller(g);
  assert.equal((await p.cycle()).state, "cycle-lock-lost");
  assert.equal(g.sends.length, 0);
  assert.equal(g.writes.filter((w) => /Q2/.test(w.range)).length, 0);
  assert.ok(logs.includes("welcome: cycle-lock-lost"));
  assert.equal(g.cell(1, S), "claim:other:9");
});

test("cycle lock: lost mid-cycle stops before the next row", async () => {
  const g = fakeGoogle([
    lead(formatMt(new Date(T0)), { email: "a@example.com" }),
    lead(formatMt(new Date(T0)), { email: "b@example.com" }),
  ], { gmail: (n) => ((g.grid[0][S] = "claim:other:9"), { status: 200, ok: true, json: async () => ({ id: `m${n}` }) }) });
  const { p, logs } = poller(g);
  assert.equal((await p.cycle()).sent, 1);
  assert.equal(g.sends.length, 1);
  assert.equal(g.cell(3, Q), "");
  assert.ok(logs.includes("welcome: cycle-lock-lost"));
  assert.equal(g.cell(1, S), "claim:other:9");
});

test("cycle lock: idle cycles never touch S1", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const { p } = poller(g, { now: T0 + 1000 });
  assert.equal((await p.cycle()).state, "idle");
  assert.equal(g.writes.filter((w) => /S1$/.test(w.range)).length, 0);
});

// --------------------------------------------------------------------------- dry run

test("dry run: reads the fake CSV, plans rows, renders 8 samples, no network", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "pacew-"));
  const stdout = execFileSync(process.execPath, [
    "scripts/pace-welcome-dry-run.mjs", "test/fixtures/pace-welcome-leads.csv",
    "--from", "2026-12-01 13:00:00", "--now", "2026-12-01T21:10:00Z", "--out", out,
  ], { encoding: "utf8", env: { PATH: process.env.PATH } });
  assert.match(stdout, /^row 2, skip before-cutover$/m);
  assert.match(stdout, /^row 3, would send borrower\/no\/\d+s$/m);
  assert.match(stdout, /^row 4, would send funder\/yes\/\d+s$/m);
  assert.match(stdout, /^row 5, skip too-new$/m);
  assert.match(stdout, /^row 6, skip bad-track$/m);
  assert.match(stdout, /^row 7, skip dup-email$/m);
  assert.match(stdout, /^row 8, skip already-sent$/m);
  const files = fs.readdirSync(out).sort();
  assert.equal(files.length, 16);
  assert.ok(files.includes("funder-deal-evergreen.html"));
  assert.doesNotMatch(stdout, /@/, "no emails printed");
});

test("poller: profile check refused (gmail.send-only token) fails closed", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const inner = g.fetch;
  g.fetch = async (url, init) => (url.endsWith("/users/me/profile") ? { status: 403, ok: false, json: async () => ({}) } : inner(url, init));
  const { p, logs } = poller(g);
  await p.cycle();
  assert.equal(g.sends.length, 0);
  assert.equal(g.writes.filter((w) => w.range.includes("Q2")).length, 0);
  assert.ok(logs.includes("welcome: gmail-unavailable reason=gmail profile status 403"));
});
