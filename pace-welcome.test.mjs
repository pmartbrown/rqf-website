import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { _clearGoogleTokenCache } from "./lib/pace-google.mjs";
import {
  createWelcomePoller, formatMt, isTestRow, maskEmail, parseClaim, parseMt, planWelcome, welcomeKey,
  WELCOME_CLAIM_TTL_MS, WELCOME_CLAIM_WAIT_MS, WELCOME_CLAIM_WRITE_MAX_MS, WELCOME_CLOCK_SKEW_MS, WELCOME_LOCK_TTL_MS,
  WELCOME_MIN_AGE_MS, WELCOME_SEND_MARGIN_MS, WELCOME_SEND_TIMEOUT_MS, WELCOME_STALE_CLAIM_MS,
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

// Eligible fake rows use @example.net: @example.com and "Test" names are test rows the poller skips.
function lead(ts, { first = "Jane", last = "Sample", email = "jane@example.net", track = "borrower", deal = "no" } = {}) {
  return [ts, first, last, email, "555-0100", track, deal, "", "", "", "", "", "", "", "pace-burner-2026-12-01", "no"];
}

/** In-memory Sheet + Gmail. grid is 0-based rows/cols; row 1 = grid[0]. */
function fakeGoogle(rows, { header = HEADER, gmail, profile = "connor@realquickfunds.com", sheetWrite, deliverOnFail = false } = {}) {
  const grid = [header.slice(), ...rows.map((r) => r.slice())];
  const calls = [];
  const writes = [];
  const sends = [];
  const sentBox = []; // connor@ Sent folder, oldest first: { id, key, to, at }
  const g = { now: () => T0 + 135 * 1000 };
  const file = (raw, id) =>
    sentBox.push({ id, to: /\r\nTo: (.*)\r\n/.exec(raw)[1], key: /\r\nX-RQF-Welcome-Key: (.*)\r\n/.exec(raw)?.[1] || "", at: g.now() });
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
    if (url.includes("/users/me/messages?")) {
      const u = new URL(url);
      assert.equal(u.searchParams.get("q"), null, "no q= with gmail.metadata");
      assert.equal(u.searchParams.get("labelIds"), "SENT");
      const all = sentBox.slice().reverse();
      const from = Number(u.searchParams.get("pageToken") || 0);
      const size = Number(u.searchParams.get("maxResults") || 100);
      const page = all.slice(from, from + size).map((m) => ({ id: m.id, threadId: m.id }));
      return ok({ ...(page.length ? { messages: page } : {}), ...(from + size < all.length ? { nextPageToken: String(from + size) } : {}) });
    }
    const meta = /\/users\/me\/messages\/([^/?]+)\?format=metadata/.exec(url);
    if (meta) {
      const m = sentBox.find((x) => x.id === decodeURIComponent(meta[1]));
      if (!m) return ok({}, 404);
      const headers = [{ name: "To", value: m.to }, ...(m.key ? [{ name: "X-RQF-Welcome-Key", value: m.key }] : [])];
      return ok({ id: m.id, internalDate: String(m.at), payload: { headers } });
    }
    if (url.endsWith("/users/me/messages/send")) {
      const raw = Buffer.from(JSON.parse(init.body).raw, "base64url").toString("utf8");
      sends.push(raw);
      if (gmail) {
        const r = gmail(sends.length, raw);
        if (r instanceof Error) {
          if (deliverOnFail) file(raw, `msg${sends.length}`);
          throw r;
        }
        if (r.ok) file(raw, (await r.json()).id);
        else if (deliverOnFail) file(raw, `msg${sends.length}`);
        return r;
      }
      file(raw, `msg${sends.length}`);
      return ok({ id: `msg${sends.length}` });
    }
    return ok({}, 404);
  };
  return Object.assign(g, { grid, calls, writes, sends, sentBox, fetch, cell: (row, col) => grid[row - 1]?.[col] ?? "" });
}

function poller(g, { now = T0 + 135 * 1000, env = {}, instanceId = "i1", sleep, startupGraceMs = 0 } = {}) {
  _clearGoogleTokenCache();
  const logs = [];
  const clock = { now };
  g.now = () => clock.now;
  const p = createWelcomePoller({
    fetch: (...a) => g.fetch(...a),
    log: (l) => logs.push(l),
    sleep: sleep || (async () => {}),
    env: { ...BASE_ENV, ...env },
    now: () => clock.now,
    instanceId,
    random: () => 0.5,
    ...(startupGraceMs === null ? {} : { startupGraceMs }), // null = the real 3 min default
  });
  return { p, logs, clock };
}

const Q = 16;
const R = 17;
const SENT_MARK = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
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
  assert.equal(maskEmail("jane@example.net"), "j***@example.net");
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
  const sentRow = lead(ts, { email: "dup@example.net" });
  sentRow[Q] = "2026-12-01 14:02:20";
  const values = [
    HEADER,
    lead(ts, { track: "lender" }),
    lead(ts, { email: "not-an-email" }),
    sentRow,
    lead(ts, { email: "DUP@example.net" }),
    lead(ts, { email: "twice@example.net" }),
    lead(ts, { email: "Twice@Example.net" }),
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
  const raw = buildWelcomeMime({ to: "jane@example.net", ...renderWelcome({ firstName: "Jane", track: "funder", deal: true }, 0) });
  assert.match(raw, /^From: "Connor, Real Quick Funds" <connor@realquickfunds\.com>\r\nTo: jane@example\.net\r\nSubject: Your Transactional Funding Playbook is here\r\n/);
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
  assert.match(raw, /^From: "Connor, Real Quick Funds" <connor@realquickfunds\.com>\r\nTo: jane@example\.net\r\n/);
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
  assert.match(sentLog, /row=2 track=borrower deal=yes block=tonight to=j\*\*\*@example\.net age=130s id=msg1/);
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
  const old = lead("2026-12-01 12:59:59", { email: "old@example.net" });
  const g = fakeGoogle([old, lead(formatMt(new Date(T0)))]);
  const { p } = poller(g);
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.match(g.sends[0], /To: jane@example\.net/);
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
    assert.deepEqual(logs, ["welcome: off reason=no-cutover", "welcome: ALERT no-cutover row=-"]);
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
    createWelcomePoller({ fetch: g.fetch, log: (l) => logs.push(`${id} ${l}`), sleep: tick, env: BASE_ENV, now: () => T0 + 140000, instanceId: id, startupGraceMs: 0 });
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

test("poller: Gmail hard 4xx clears the claim, retries on later cycles, then failed:<status> after 3; 400 fails at once", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))], { gmail: () => ({ status: 403, ok: false, json: async () => ({}) }) });
  const { p, clock, logs } = poller(g);
  await p.cycle();
  assert.equal(g.cell(2, Q), "");
  clock.now += 30000;
  await p.cycle();
  assert.equal(g.cell(2, Q), "");
  clock.now += 30000;
  await p.cycle();
  assert.equal(g.cell(2, Q), "failed:403");
  clock.now += 30000;
  await p.cycle();
  assert.equal(g.sends.length, 3);
  assert.ok(logs.some((l) => /^welcome: gmail-failed .*status=403 attempt=3/.test(l)));
  assert.ok(logs.some((l) => /^welcome: ALERT gmail-failed row=2 status=403 attempt=3 to=j\*\*\*@example\.net$/.test(l)));
  assert.match(g.cell(1, 20), /^ALERT .* gmail-failed row=2$/);

  const g2 = fakeGoogle([lead(formatMt(new Date(T0)))], { gmail: () => ({ status: 400, ok: false, json: async () => ({}) }) });
  const second = poller(g2);
  await second.p.cycle();
  assert.equal(g2.cell(2, Q), "failed:400", "invalid address: no retries");
  second.clock.now += 120000;
  await second.p.cycle();
  assert.equal(g2.sends.length, 1);
});

test("poller: Gmail 429 and 503 keep the claim, check Sent before every retry, back off, then send once", async () => {
  for (const status of [429, 503]) {
    const g = fakeGoogle([lead(formatMt(new Date(T0)))], {
      gmail: (n) =>
        n <= 3
          ? { status, ok: false, headers: { get: (h) => (h === "retry-after" && status === 429 ? "45" : null) }, json: async () => ({}) }
          : { status: 200, ok: true, json: async () => ({ id: `msg${n}` }) },
    });
    const { p, clock, logs } = poller(g);
    const lists = () => g.calls.filter((c) => c.url.includes("/messages?labelIds=SENT")).length;
    await p.cycle();
    assert.match(g.cell(2, Q), /^claim:i1:\d+:\d+$/, "claim kept: never resent without a Sent check");
    assert.ok(logs.some((l) => l === `welcome: ALERT gmail-transient row=2 status=${status} to=j***@example.net`));
    const waits = [];
    for (let i = 0; i < 40 && g.sends.length < 4; i++) {
      const before = { sends: g.sends.length, lists: lists() };
      clock.now += 15000;
      await p.cycle();
      if (g.sends.length > before.sends) {
        assert.ok(lists() > before.lists, "Sent was listed before the retry");
        waits.push(i);
      }
    }
    assert.equal(g.sends.length, 4);
    assert.equal(g.sentBox.length, 1, "exactly one email delivered");
    assert.match(g.cell(2, Q), SENT_MARK);
    assert.equal(g.cell(2, R), "msg4");
    assert.ok(logs.some((l) => /^welcome: retry-later row=2 reason=gmail-\d+ wait=(30|45|60|120)s$/.test(l)));
    assert.ok(waits[1] - waits[0] >= 2, `backoff grows: ${waits}`);
  }
});

test("poller: send timeout where Gmail did and did not send: exactly one email either way", async () => {
  const timeout = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
  for (const delivered of [true, false]) {
    const g = fakeGoogle([lead(formatMt(new Date(T0)))], {
      deliverOnFail: delivered,
      gmail: (n) => (n === 1 ? timeout() : { status: 200, ok: true, json: async () => ({ id: `msg${n}` }) }),
    });
    const { p, clock, logs } = poller(g);
    await p.cycle();
    assert.match(g.cell(2, Q), /^claim:i1:\d+:\d+$/, "claim kept after a timeout");
    assert.ok(logs.some((l) => /^welcome: ALERT send-uncertain row=2 reason=timeout to=j\*\*\*@example\.net$/.test(l)));
    assert.ok(logs.some((l) => /^welcome: uncertain row=2 .*reason=timeout$/.test(l)));
    clock.now += 60000;
    await p.cycle();
    assert.equal(g.sends.length, 1, "still settling: no retry before 90 s");
    clock.now += 60000;
    await p.cycle();
    clock.now += 60000;
    await p.cycle();
    assert.equal(g.sentBox.length, 1, `delivered=${delivered}: exactly one email`);
    assert.equal(g.sends.length, delivered ? 1 : 2);
    assert.match(g.cell(2, Q), SENT_MARK);
    assert.equal(g.cell(2, R), delivered ? "msg1" : "msg2");
    if (delivered) assert.ok(logs.some((l) => /^welcome: recovered row=2 .*id=msg1$/.test(l)));

    // A fresh process later never resends either.
    const fresh = poller(g, { now: clock.now + 600000, instanceId: "i2" });
    await fresh.p.cycle();
    assert.equal(g.sentBox.length, 1);
  }
});

test("poller: a stale claim from a dead instance is recovered (old and new claim formats)", async () => {
  const now = T0 + 20 * 60 * 1000;
  for (const [q, recoverable] of [
    [`claim:dead:${now - WELCOME_STALE_CLAIM_MS - 1}`, true], // old 3-part form, older than 15 min
    [`claim:dead:${now - 10 * 60000}`, false], // old form, still live
    [`claim:dead:${now - 6 * 60000}:${now - 60000}`, true], // new form, expired 60 s ago (> 30 s skew)
    [`claim:dead:${now - 5 * 60000}:${now - 10000}`, false], // inside the 30 s skew allowance
  ]) {
    const row = lead(formatMt(new Date(T0)));
    row[Q] = q;
    const g = fakeGoogle([row]);
    const { p, logs } = poller(g, { now });
    await p.cycle();
    assert.equal(g.sends.length, recoverable ? 1 : 0, q);
    if (recoverable) {
      assert.match(g.cell(2, Q), SENT_MARK);
      assert.ok(logs.some((l) => l.startsWith("welcome: ALERT stale-claim row=2")));
    } else assert.equal(g.cell(2, Q), q, "a live claim is left alone");
  }
});

test("poller: crash after Gmail accepted but before the mark: another instance marks it from Sent, no resend", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const killed = poller(g, { now: T0 + 140000, instanceId: "dead" });
  // Simulate the crash: the send lands in Sent, then every Sheet write fails (process gone).
  const inner = g.fetch;
  let dead = false;
  g.fetch = async (url, init) => {
    if (dead && url.includes("sheets.googleapis.com")) throw Object.assign(new Error("fetch failed"), { name: "TypeError" });
    const res = await inner(url, init);
    if (url.endsWith("/messages/send")) dead = true;
    return res;
  };
  await killed.p.cycle();
  assert.equal(g.sentBox.length, 1);
  assert.match(g.cell(2, Q), /^claim:dead:\d+:\d+$/, "the dead instance's claim is left in Q");
  g.fetch = inner;

  const other = poller(g, { now: T0 + 140000 + 60000, instanceId: "b" });
  await other.p.cycle();
  assert.equal(g.sends.length, 1, "claim not expired yet: nothing happens");
  other.clock.now = T0 + 140000 + 6 * 60000;
  await other.p.cycle();
  assert.ok(other.logs.includes("welcome: cycle-lock-held"), "the dead instance's S1 lock holds until it expires (8 min + 30 s)");
  other.clock.now = T0 + 140000 + 9 * 60000;
  await other.p.cycle();
  assert.ok(other.logs.some((l) => l.startsWith("welcome: ALERT stale-cycle-lock row=1")));
  assert.equal(g.sends.length, 1, "no resend");
  assert.match(g.cell(2, Q), SENT_MARK);
  assert.equal(g.cell(2, R), "msg1");
  assert.ok(other.logs.some((l) => /^welcome: recovered row=2 .*id=msg1$/.test(l)));
});

test("poller: crash before the send: the row is sent once after the claim expires", async () => {
  const row = lead(formatMt(new Date(T0)));
  const claimAt = T0 + 140000;
  row[Q] = `claim:dead:${claimAt}:${claimAt + 5 * 60000}`;
  const g = fakeGoogle([row]);
  const { p, clock } = poller(g, { now: claimAt + 60000, instanceId: "b" });
  await p.cycle();
  assert.equal(g.sends.length, 0);
  clock.now = claimAt + 5 * 60000 + 31000;
  await p.cycle();
  clock.now += 60000;
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.equal(g.sentBox.length, 1);
  assert.match(g.cell(2, Q), SENT_MARK);
});

test("poller: a claimed row past 24 h is marked from Sent if it went out, else failed:too-old with an ALERT", async () => {
  for (const inSent of [true, false]) {
    const row = lead(formatMt(new Date(T0)));
    row[Q] = `claim:dead:${T0 + 140000}:${T0 + 440000}`;
    const g = fakeGoogle([row]);
    const now = T0 + 24 * 3600e3 + 5000;
    if (inSent) {
      const { p } = poller(g, { now });
      // Put the row's email in Sent with its key, as the dead instance would have.
      g.sentBox.push({ id: "old1", to: "jane@example.net", key: welcomeKey("sheet-xyz", row[0], "jane@example.net"), at: T0 + 150000 });
      await p.cycle();
      assert.match(g.cell(2, Q), SENT_MARK);
      assert.equal(g.cell(2, R), "old1");
    } else {
      const { p, logs } = poller(g, { now });
      await p.cycle();
      assert.equal(g.cell(2, Q), "failed:too-old");
      assert.ok(logs.some((l) => l.startsWith("welcome: ALERT too-old-unsent row=2")));
    }
    assert.equal(g.sends.length, 0, "never sends a row older than 24 h");
  }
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
  assert.deepEqual(sleeps, [17000, 17000, 1000, 2000, 4000, 8000], "cycle-lock wait + claim wait + backoff between 5 mark attempts");
  assert.ok(logs.some((l) => l.startsWith("welcome: ALERT mark-failed row=2")));
  g.grid[1][Q] = "";
  failMarks = false;
  clock.now += 60000;
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.match(g.cell(2, Q), SENT_MARK, "marked from the Sent check");
  assert.equal(g.cell(2, R), "msg1");

  // A new process (empty memory) also finds it in Sent and does not resend.
  g.grid[1][Q] = "";
  const fresh = poller(g, { now: clock.now + 60000, instanceId: "i9" });
  await fresh.p.cycle();
  assert.equal(g.sends.length, 1);
  assert.match(g.cell(2, Q), SENT_MARK);
});

test("poller: a repeat submit with the same email gets one welcome", async () => {
  const ts = formatMt(new Date(T0));
  const g = fakeGoogle([lead(ts), lead(formatMt(new Date(T0 + 1000)), { email: "JANE@example.net", track: "funder" })]);
  const { p, clock } = poller(g, { now: T0 + 200000 });
  await p.cycle();
  clock.now += 60000;
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.equal(g.cell(3, Q), "", "duplicate row left untouched");
});

test("poller: at most 10 sends per cycle, in Sheet order", async () => {
  const rows = Array.from({ length: 12 }, (_, i) => lead(formatMt(new Date(T0)), { email: `p${i}@example.net` }));
  const g = fakeGoogle(rows);
  const { p, clock } = poller(g);
  assert.equal((await p.cycle()).sent, 10);
  assert.match(g.sends[0], /To: p0@example\.net/);
  clock.now += 30000;
  assert.equal((await p.cycle()).sent, 2);
});

test("poller: daily cap stops at 300 sends in a rolling 24 h", async () => {
  const now = T0 + 140000;
  const rows = Array.from({ length: 300 }, (_, i) => {
    const r = lead(formatMt(new Date(T0 - 3600e3)), { email: `s${i}@example.net` });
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

/**
 * The audit race: two instances, two eligible rows, the first Gmail send takes
 * 6 s. Virtual time runs 20x faster. Each instance gets its own fetch view;
 * isolateLock gives each a private S1 so only the per-row re-read protects.
 */
async function race({ isolateLock = false, startGapMs = 50 } = {}) {
  const SCALE = 0.005;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms * SCALE));
  const g = fakeGoogle([
    lead(formatMt(new Date(T0)), { email: "lead0@example.net" }),
    lead(formatMt(new Date(T0)), { email: "lead1@example.net" }),
  ]);
  const regressions = [];
  const inner = g.fetch;
  let slowDone = false;
  const view = (id) => async (url, init = {}) => {
    if (isolateLock && id === "b") url = url.replace(/S1(?=[?&]|$)/g, "V1"); // b's lock lives in V1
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
    createWelcomePoller({ fetch: view(id), log: (l) => logs.push(`${id} ${l}`), sleep: wait, env: BASE_ENV, now: () => T0 + 140000, instanceId: id, startupGraceMs: 0 });
  const a = mk("a");
  const b = mk("b");
  await Promise.all([a.cycle(), wait(startGapMs).then(() => b.cycle())]);
  const to = g.sends.map((raw) => /\r\nTo: (.*)\r\n/.exec(raw)[1]).sort();
  return { g, to, regressions, logs };
}

test("single sender: audit race (2 instances, 2 rows, 6 s first send) emails each address once", async () => {
  for (const startGapMs of [0, 50, 1000, 3000]) {
    const { g, to, regressions, logs } = await race({ startGapMs });
    assert.deepEqual(to, ["lead0@example.net", "lead1@example.net"], `gap ${startGapMs}: ${logs.join(" | ")}`);
    assert.deepEqual(regressions, [], "Q never goes from a sent mark back to a claim");
    assert.match(g.cell(2, Q), SENT_MARK);
    assert.match(g.cell(3, Q), SENT_MARK);
    assert.equal(g.cell(1, S), "", "cycle lock released");
  }
});

test("single sender: per-row re-read alone (cycle lock bypassed) still emails each address once", async () => {
  for (const startGapMs of [0, 50, 1000, 3000]) {
    const { g, to, regressions } = await race({ isolateLock: true, startGapMs });
    assert.deepEqual(to, ["lead0@example.net", "lead1@example.net"], `gap ${startGapMs}`);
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
    assert.deepEqual(g.writes.filter((w) => !/(Q1:R1|U1)$/.test(w.range)), [], "no claim, no lock write");
    if (s1 === "notes") assert.match(g.cell(1, 20), /^ALERT \d{4}-\d\d-\d\d \d\d:\d\d:\d\d cycle-lock-mismatch row=1$/);
    else assert.equal(g.cell(1, 20), "", "a held lock is normal contention: no status write");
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
  assert.ok(g.writes.some((w) => /S1$/.test(w.range) && w.values[0] === `claim:i1:${now}:${now + 8 * 60 * 1000}`));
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
    lead(formatMt(new Date(T0)), { email: "a@example.net" }),
    lead(formatMt(new Date(T0)), { email: "b@example.net" }),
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
  assert.match(stdout, /^row 9, skip test-row$/m);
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

// --------------------------------------------------------------------------- exactly once (Dec 1 fix 2)

test("design numbers: wait > write bound, claim TTL covers the worst row, lock TTL covers a claim", () => {
  assert.ok(WELCOME_CLAIM_WAIT_MS > WELCOME_CLAIM_WRITE_MAX_MS);
  assert.ok(WELCOME_CLAIM_WRITE_MAX_MS >= 2 * 8000, "fresh read + claim write, each up to the 8 s Sheet timeout");
  // claim write 16 + wait 17 + Sent check (30 + 8) + final re-read 25 + send 15 + margin 60 + skew 30
  const worst = 16e3 + 17e3 + 38e3 + 25e3 + WELCOME_SEND_TIMEOUT_MS + WELCOME_SEND_MARGIN_MS + WELCOME_CLOCK_SKEW_MS;
  assert.ok(WELCOME_CLAIM_TTL_MS > worst, `${WELCOME_CLAIM_TTL_MS} > ${worst}`);
  assert.ok(WELCOME_LOCK_TTL_MS > WELCOME_CLAIM_TTL_MS);
  assert.deepEqual(parseClaim("claim:ab12:1000:2000"), { owner: "ab12", at: 1000, expires: 2000, legacy: false });
  assert.deepEqual(parseClaim("claim:ab12:1000"), { owner: "ab12", at: 1000, expires: 1000 + WELCOME_STALE_CLAIM_MS, legacy: true });
  for (const bad of ["", "claim:", "claim:a:b", "2026-12-01 14:00:00", "failed:500"]) assert.equal(parseClaim(bad), null);
});

test("sent key: header on the MIME, Sent listed by label (no q=), metadata headers only", async () => {
  const ts = formatMt(new Date(T0));
  const g = fakeGoogle([lead(ts, { email: "Jane@Example.net" })]);
  const { p } = poller(g);
  await p.cycle();
  const key = welcomeKey("sheet-xyz", ts, "jane@example.net");
  assert.match(key, /^[0-9a-f]{24}$/);
  assert.equal(welcomeKey("sheet-xyz", ts, "JANE@example.net"), key, "email is lowercased");
  assert.notEqual(welcomeKey("other-sheet", ts, "jane@example.net"), key);
  assert.match(g.sends[0], new RegExp(`\\r\\nSubject: [^\\r]*\\r\\nX-RQF-Welcome-Key: ${key}\\r\\nMIME-Version: 1\\.0\\r\\n`));
  const gm = g.calls.filter((c) => c.url.includes("gmail.googleapis.com")).map((c) => c.url.replace("https://gmail.googleapis.com/gmail/v1/users/me", ""));
  assert.ok(gm.every((u) => !/[?&]q=/.test(u)), "no search query (not allowed with gmail.metadata)");
  assert.ok(gm.some((u) => u === "/messages?labelIds=SENT&maxResults=100"));
  const sendAt = gm.indexOf("/messages/send");
  assert.ok(gm.slice(0, sendAt).filter((u) => u.startsWith("/messages?labelIds=SENT")).length >= 2, "Sent checked at cycle start and right before the send");
  assert.throws(() => buildWelcomeMime({ to: "a@b.net", subject: "s", text: "t", html: "h", key: "x\r\nBcc: y" }), /bad-key/);
});

test("sent key: a row already in Sent is marked, not resent; another row's welcome to the same address blocks a dup", async () => {
  const ts = formatMt(new Date(T0));
  const ts2 = formatMt(new Date(T0 + 5000));
  const g = fakeGoogle([lead(ts), lead(ts2, { email: "other@example.net" }), lead(ts2, { email: "JANE@example.net", first: "J2" })]);
  g.sentBox.push({ id: "old7", to: "jane@example.net", key: welcomeKey("sheet-xyz", ts, "jane@example.net"), at: T0 + 100000 });
  g.sentBox.push({ id: "x1", to: "other@example.net", key: "", at: T0 + 100000 }); // Connor's own email: no key, no effect
  const { p, logs } = poller(g, { now: T0 + 200000 });
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.match(g.sends[0], /\r\nTo: other@example\.net\r\n/);
  assert.match(g.cell(2, Q), SENT_MARK);
  assert.equal(g.cell(2, R), "old7");
  assert.equal(g.cell(4, Q), "", "dup row untouched");
  assert.ok(logs.some((l) => /^welcome: recovered row=2 .*id=old7$/.test(l)));
});

test("sent key: Sent check failure (5xx, timeout) sends nothing that cycle, ALERTs, backs off, then sends once", async () => {
  for (const failure of ["500", "timeout"]) {
    const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
    const inner = g.fetch;
    let broken = true;
    g.fetch = async (url, init) => {
      if (broken && url.includes("/messages?labelIds=SENT")) {
        if (failure === "timeout") throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
        return { status: 500, ok: false, json: async () => ({}) };
      }
      return inner(url, init);
    };
    const { p, clock, logs } = poller(g);
    assert.equal((await p.cycle()).state, "sent-check-failed");
    assert.equal(g.sends.length, 0);
    assert.equal(g.writes.filter((w) => /Q2/.test(w.range)).length, 0, "no claim without a working Sent check");
    assert.ok(logs.some((l) => l.startsWith("welcome: ALERT sent-check-failed row=-")));
    assert.match(g.cell(1, 20), /^ALERT .* sent-check-failed row=-$/);
    clock.now += 10000;
    assert.equal((await p.cycle()).state, "backoff");
    broken = false;
    clock.now += 60000;
    await p.cycle();
    assert.equal(g.sends.length, 1);
    assert.match(g.cell(1, 20), /^ok \d{4}-/);
  }
});

test("sheet 429 storms on reads and writes: retries with backoff and Retry-After, no double send, ALERT when exhausted", async () => {
  let n = 0;
  const g = fakeGoogle([lead(formatMt(new Date(T0))), lead(formatMt(new Date(T0)), { email: "two@example.net" })]);
  const inner = g.fetch;
  const too = (ra) => ({ status: 429, ok: false, headers: { get: (h) => (h === "retry-after" ? ra : null) }, json: async () => ({}) });
  g.fetch = async (url, init) => {
    if (url.includes("sheets.googleapis.com") && ++n % 2 === 1) return too(n % 3 ? "2" : null); // every other Sheet call
    return inner(url, init);
  };
  const sleeps = [];
  const { p, logs } = poller(g, { sleep: async (ms) => sleeps.push(ms) });
  await p.cycle();
  assert.equal(g.sends.length, 2);
  assert.equal(new Set(g.sends.map((r) => /To: (.*)\r/.exec(r)[1])).size, 2, "each address once");
  assert.ok(logs.some((l) => /^welcome: retry op=\S+ attempt=1 wait=2000ms reason=sheet (read|update) status 429$/.test(l)), "Retry-After honored");
  assert.ok(sleeps.includes(500) || sleeps.some((ms) => ms > 0 && ms < 1000), "short jittered backoff without Retry-After");

  // Permanent 429: bounded retries, then ALERT and no send.
  const g2 = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const inner2 = g2.fetch;
  let reads = 0;
  g2.fetch = async (url, init) => (url.includes("sheets.googleapis.com") ? (url.includes("values:batchGet") && reads++, too(null)) : inner2(url, init));
  const second = poller(g2);
  assert.equal((await second.p.cycle()).state, "sheet-error");
  assert.equal(g2.sends.length, 0);
  assert.equal(reads, 4, "4 attempts, then give up");
  assert.ok(second.logs.some((l) => l === "welcome: ALERT sheet-read-failed row=- reason=sheet read status 429"));
  assert.ok(second.logs.some((l) => /^welcome: backoff reason=sheet-read-failed wait=30s$/.test(l)));
});

test("token refresh 400 and 500: ALERT, back off, no send; recovers later", async () => {
  for (const status of [400, 500]) {
    const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
    const inner = g.fetch;
    let broken = true;
    g.fetch = async (url, init) =>
      broken && url.startsWith("https://oauth2") && String(init.body).includes("refresh_token")
        ? { status, ok: false, json: async () => ({}) }
        : inner(url, init);
    const { p, clock, logs } = poller(g);
    assert.equal((await p.cycle()).state, "gmail-unavailable");
    assert.ok(logs.includes(`welcome: ALERT token-refresh row=- reason=google token status ${status}`));
    assert.equal(g.writes.filter((w) => /Q2|S1/.test(w.range)).length, 0, "no claim and no lock");
    clock.now += 15000;
    assert.equal((await p.cycle()).state, "backoff");
    clock.now += 20000;
    assert.equal((await p.cycle()).state, "gmail-unavailable", "still failing");
    assert.ok(logs.some((l) => l === "welcome: backoff reason=token-refresh wait=60s"), "backoff doubles");
    broken = false;
    clock.now += 61000;
    await p.cycle();
    assert.equal(g.sends.length, 1);
  }
});

test("lost lock or lost claim during the claim wait: no send, and our claim is cleared from Q (finding 2)", async () => {
  // S1 taken over while we wait: our Q claim must not stay behind.
  let waits = 0;
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const { p, logs } = poller(g, {
    sleep: async () => {
      if (++waits === 2) g.grid[0][S] = "claim:other:1:9999999999999"; // during the row's claim wait
    },
  });
  await p.cycle();
  assert.equal(g.sends.length, 0);
  assert.equal(g.cell(2, Q), "", "our claim cleared");
  assert.ok(logs.includes("welcome: cycle-lock-lost"));
  assert.ok(logs.includes("welcome: claim-cleared row=2 reason=lock-lost"));
  assert.equal(g.cell(1, S), "claim:other:1:9999999999999", "the other lock is left alone");

  // Lock changes between the Sent check and the send (the audit's patch spot).
  const g2 = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const inner = g2.fetch;
  let lists = 0;
  g2.fetch = async (url, init) => {
    const r = await inner(url, init);
    if (url.includes("/messages?labelIds=SENT") && ++lists === 2) g2.grid[0][S] = "claim:other:1:9999999999999";
    return r;
  };
  const second = poller(g2);
  await second.p.cycle();
  assert.equal(g2.sends.length, 0);
  assert.equal(g2.cell(2, Q), "");
  assert.ok(second.logs.includes("welcome: presend-check-failed row=2 reason=lock-lost"));
});

test("test rows are never emailed; PACE_WELCOME_LIVE_TEST_EMAIL allows exactly that address", async () => {
  const ts = formatMt(new Date(T0));
  const cases = [
    { first: "Test" }, { first: "TESTER" }, { first: "testing", last: "x" }, { last: "test" }, { last: "Tester" },
    { email: "paul@realquickfunds.com" }, { email: "Paul+pace1@RealQuickFunds.com" }, { email: "paul+@realquickfunds.com" },
    { email: "pmartbrown@gmail.com" }, { email: "PAUL47UT@gmail.com" }, { email: "anyone@example.com" }, { email: "x@EXAMPLE.COM" },
  ];
  for (const c of cases) assert.equal(isTestRow(lead(ts, c)), true, JSON.stringify(c));
  for (const c of [{ first: "Atest" }, { email: "paul@example.net" }, { email: "paulx@realquickfunds.com" }, { email: "a@example.community" }]) {
    assert.equal(isTestRow(lead(ts, c)), false, JSON.stringify(c));
  }
  const rows = cases.map((c, i) => lead(ts, { ...c, email: c.email || `t${i}@example.net` }));
  rows.push(lead(ts, { email: "real@example.net" }));
  const g = fakeGoogle(rows);
  const { p, logs } = poller(g, { now: T0 + 200000 });
  await p.cycle();
  assert.equal(g.sends.length, 1);
  assert.match(g.sends[0], /To: real@example\.net/);
  assert.ok(logs.includes("welcome: skip reason=test-row row=2"));
  assert.equal(logs.filter((l) => l.startsWith("welcome: skip reason=test-row")).length, cases.length);

  // The one explicit live test: that exact address (any case) goes through, nothing else does.
  const live = fakeGoogle([lead(ts, { first: "Test", email: "Paul+Live@realquickfunds.com" }), lead(ts, { email: "paul+other@realquickfunds.com" })]);
  const lp = poller(live, { now: T0 + 200000, env: { PACE_WELCOME_LIVE_TEST_EMAIL: "paul+live@RealQuickFunds.com" } });
  await lp.p.cycle();
  assert.equal(live.sends.length, 1);
  assert.match(live.sends[0], /To: paul\+live@realquickfunds\.com/);
});

test("startup grace: no send cycle in the first 3 minutes of a process", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const { p, clock, logs } = poller(g, { startupGraceMs: null });
  assert.equal((await p.cycle()).state, "startup-grace");
  clock.now += 179000;
  assert.equal((await p.cycle()).state, "startup-grace");
  assert.equal(g.calls.length, 0, "not even a Sheet read");
  assert.deepEqual(logs, ["welcome: startup-grace wait=180s"]);
  clock.now += 1000;
  await p.cycle();
  assert.equal(g.sends.length, 1);
});

test("SIGTERM stop: timer stopped, the row in its claim wait backs out and clears Q, no new cycles", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  let release;
  let waits = 0;
  const { p, logs } = poller(g, {
    sleep: (ms) => (++waits === 2 ? new Promise((r) => (release = r)) : Promise.resolve()),
  });
  const running = p.cycle();
  while (!release) await new Promise((r) => setTimeout(r, 1));
  assert.match(g.cell(2, Q), /^claim:i1:/);
  const stopped = p.stop(); // what server.mjs calls on SIGTERM / SIGINT
  release();
  await stopped;
  await running;
  assert.equal(g.sends.length, 0);
  assert.equal(g.cell(2, Q), "", "claim cleared");
  assert.equal(g.cell(1, S), "", "lock released");
  assert.ok(logs.includes("welcome: claim-cleared row=2 reason=stopping"));
  assert.deepEqual(await p.cycle(), { state: "stopped" });

  const src = fs.readFileSync("server.mjs", "utf8");
  assert.match(src, /for \(const signal of \["SIGTERM", "SIGINT"\]\)/);
  assert.match(src, /welcome\.stop\(\)/);
});

test("U1 status: ok after work, ALERT with reason and row (no PII), idle heartbeat at most every 10 min", async () => {
  const g = fakeGoogle([lead(formatMt(new Date(T0)))]);
  const { p, clock } = poller(g);
  await p.cycle();
  assert.equal(g.cell(1, 20), `ok ${formatMt(new Date(clock.now))}`);
  const u1Writes = () => g.writes.filter((w) => /U1$/.test(w.range)).length;
  const after = u1Writes();
  for (let i = 0; i < 19; i++) {
    clock.now += 30000;
    await p.cycle(); // idle
  }
  assert.equal(u1Writes(), after, "no idle write within 10 min");
  clock.now += 30000;
  await p.cycle();
  assert.equal(u1Writes(), after + 1, "one idle heartbeat at 10 min");

  const g2 = fakeGoogle([lead(formatMt(new Date(T0)))], { gmail: () => ({ status: 403, ok: false, json: async () => ({}) }) });
  const second = poller(g2);
  await second.p.cycle();
  assert.match(g2.cell(1, 20), /^ALERT \d{4}-\d\d-\d\d \d\d:\d\d:\d\d gmail-rejected row=2$/);
  assert.ok(second.logs.every((l) => !/jane@|Jane|Sample|555-0100/.test(l)), "no PII in logs");
  assert.ok(second.logs.filter((l) => l.startsWith("welcome: ALERT ")).every((l) => /^welcome: ALERT [a-z0-9-]+ row=(\d+|-)( |$)/.test(l)));
});

test("PAUSE, 24 h cutoff and cutover still hold for claimed and recovered rows", async () => {
  const old = lead("2026-12-01 12:59:59", { email: "old@example.net" });
  old[Q] = "claim:dead:1:2"; // before the cutover: never read, never written
  const tooOld = lead(formatMt(new Date(T0)), { email: "late@example.net" });
  const g = fakeGoogle([old, tooOld]);
  const { p } = poller(g, { now: T0 + 24 * 3600e3 + 1000 });
  await p.cycle();
  assert.equal(g.sends.length, 0);
  assert.equal(g.cell(2, Q), "claim:dead:1:2");
  assert.equal(g.cell(3, Q), "");

  const row = lead(formatMt(new Date(T0)));
  row[Q] = "claim:dead:1:2"; // expired: would be recovered, but PAUSE wins
  const g2 = fakeGoogle([row]);
  g2.grid[0][19] = "PAUSE";
  await poller(g2).p.cycle();
  assert.equal(g2.sends.length, 0);
  assert.equal(g2.writes.length, 0);
});

// --------------------------------------------------------------------------- seeded races (virtual time)

test("race4 re-created (audit's failing case): new instance with a slow mailbox check + slow rival claim write sends once", async () => {
  const { race4Run } = await import("./test/pace-welcome-sim.mjs");
  let runs = 0;
  for (const gapMs of [0, 250, 1000, 2000, 3000, 5000]) {
    for (const slowWriteMs of [2000, 5000, 7500]) {
      for (const profileSlowMs of [0, 2500, 3000]) {
        for (const isolateLock of [false, true]) {
          const s = await race4Run({ gapMs, slowWriteMs, profileSlowMs, isolateLock });
          runs++;
          const tag = JSON.stringify({ gapMs, slowWriteMs, profileSlowMs, isolateLock, s });
          assert.deepEqual(s.double, [], tag);
          assert.deepEqual(s.unsent, [], tag);
          assert.deepEqual(s.unmarked, [], tag);
        }
      }
    }
  }
  assert.equal(runs, 108);
});

test("seeded chaos: 2 instances, 2 or 5 rows, slow Sheet/Gmail (0 to 7.5 s), 429/503, timeouts, crashes: each address exactly once", async () => {
  const { chaosRun } = await import("./test/pace-welcome-sim.mjs");
  const bad = [];
  for (let seed = 1; seed <= 60; seed++) {
    const r = await chaosRun(seed, { rowsN: seed % 2 ? 2 : 5 });
    if (!r.ok) bad.push({ seed, summary: r.summary, info: r.info });
  }
  assert.deepEqual(bad, []);
});
