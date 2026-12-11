/**
 * Origin server for realquickfunds.com.
 *
 * Render static sites cannot return 410 for /?p= (index.html already exists)
 * or match query strings. This server 410s leftover spam and otherwise
 * serves the existing static files.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appendSheetRow, lastCellOf, updateSheetRange } from "./lib/pace-google.mjs";
import { createWelcomePoller, formatMt } from "./lib/pace-welcome.mjs";

export const ROOT = path.dirname(fileURLToPath(import.meta.url));

const GONE_PATHS = new Set([
  "/50-free-spins-register-card-canada/",
  "/best-canada-online-live-casino/",
  "/best-casino-odds/",
  "/best-casino-to-visit-in-canada/",
  "/best-no-deposit-bonus-canada/",
  "/best-online-slot-games-to-win-real-money/",
  "/best-slots-to-win/",
  "/best-spin-games-to-win-money/",
  "/biggest-gambling-companies/",
  "/biggest-gambling-sites/",
  "/bingo-games-canada/",
  "/canada-casino-list/",
  "/cherry-gold-casino-review-and-free-chips-bonus/",
  "/cities-in-canada-with-casinos/",
  "/codere-casino-no-deposit-bonus-codes-for-free-spins-2026/",
  "/free-canada-casino-games/",
  "/las-vegas-usa-casino-review-and-free-chips-bonus/",
  "/latest-online-canada-casinos/",
  "/live-bet-casino/",
  "/live-roulette-sites/",
  "/low-wager-casinos/",
  "/men-clothing",
  "/men-clothing/",
  "/new-free-spins-no-deposit-casino/",
  "/online-casino-wins/",
  "/online-gambling-in-nc-canada/",
  "/phone-casino-games/",
  "/plovdiv-casino-no-deposit-bonus-codes-for-free-spins-2026/",
  "/roulette-real-money-online/",
  "/safe-online-gambling/",
  "/slot-machines-games/",
  "/slot-machines-real-money/",
  "/slots-sign-up-offer/",
  "/the-star-casino-review-and-free-chips-bonus/",
  "/top-canada-online-casino/",
  "/top-slot-games/",
  "/sitemap_index.xml",
]);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json",
  ".pdf": "application/pdf",
  ".ics": "text/calendar; charset=utf-8",
};

export function isGone(url) {
  const u = typeof url === "string" ? new URL(url, "https://realquickfunds.com") : url;
  let pathname = u.pathname || "/";
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // keep the raw path
  }
  if (pathname.length > 1 && pathname.endsWith("/")) {
    // keep trailing slash for exact set membership; also try trimmed below
  }
  const pathLower = pathname.toLowerCase();

  if (
    (pathname === "/" || pathname === "") &&
    [...u.searchParams.keys()].some((k) => k.toLowerCase() === "p")
  ) {
    return true;
  }
  if (pathLower === "/shop.php" || pathLower.startsWith("/shop.php")) return true;
  if (pathLower === "/goods.php" || pathLower.startsWith("/goods.php")) return true;
  if (
    pathLower.startsWith("/wp-content/") ||
    pathLower.startsWith("/wp-admin/") ||
    pathLower.startsWith("/wp-includes/")
  ) {
    return true;
  }
  if (pathLower.startsWith("/productsearch")) return true;
  if (pathLower.endsWith(".php") || pathLower.includes(".php/")) return true;
  if (/^\/sitemap\d+\.xml$/i.test(pathname)) return true;
  if (GONE_PATHS.has(pathname) || GONE_PATHS.has(pathLower)) return true;
  if (pathname.length > 1 && pathname.endsWith("/") && GONE_PATHS.has(pathname.slice(0, -1))) {
    return true;
  }
  if (GONE_PATHS.has(pathname + "/")) return true;
  return false;
}

export function goneHeaders() {
  return {
    "content-type": "text/plain; charset=utf-8",
    "x-robots-tag": "noindex, nofollow",
    "cache-control": "public, max-age=3600",
  };
}

function isSafeSegment(seg) {
  return seg !== "" && seg !== "." && seg !== ".." && !seg.startsWith(".");
}

// Server-side code is never served as a static file.
const PRIVATE_TOP = new Set([
  "lib", "scripts", "test", "docs", "server.mjs", "server.test.mjs", "pace-welcome.test.mjs", "package.json", "package-lock.json",
]);

export function resolveStatic(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0] || "/");
  } catch {
    return null;
  }
  if (!decoded.startsWith("/")) decoded = "/" + decoded;
  const parts = decoded.split("/").filter(Boolean);
  if (!parts.every(isSafeSegment)) return null;
  if (parts.length && PRIVATE_TOP.has(parts[0].toLowerCase())) return null;
  const abs = path.resolve(ROOT, ...parts);
  const rel = path.relative(ROOT, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return abs;
  const asIndex = path.resolve(ROOT, ...parts, "index.html");
  const relIndex = path.relative(ROOT, asIndex);
  if (relIndex.startsWith("..") || path.isAbsolute(relIndex)) return null;
  if (fs.existsSync(asIndex) && fs.statSync(asIndex).isFile()) return asIndex;
  return null;
}

// ---------------------------------------------------------------------------
// Social redirects: realquickfunds.com/instagram, /tiktok, ... -> Paul's profiles.
// Edit targets HERE ONLY. Each path works with or without a trailing slash.
// PLACEHOLDER: the final @askpaulbrown profile URLs arrive on rename day,
// Thu Dec 17. Until then each entry points at Paul's CURRENT profile.
// tiktok and threads have no known profile yet and point at the home page.
// ---------------------------------------------------------------------------
export const SOCIAL_REDIRECTS = {
  instagram: "https://www.instagram.com/paul_brown_funds/",
  tiktok: "https://realquickfunds.com/", // PLACEHOLDER: no current TikTok profile found
  youtube: "https://www.youtube.com/@paul_brown_funds",
  x: "https://x.com/pmartbrown",
  linkedin: "https://www.linkedin.com/in/paulmartellbrown/",
  facebook: "https://www.facebook.com/pmartbrown",
  threads: "https://realquickfunds.com/", // PLACEHOLDER: no current Threads profile found
};

/** Redirect target for /<network> or /<network>/, else null. Case-sensitive. */
export function socialRedirectTarget(pathname) {
  const m = /^\/([a-z]+)\/?$/.exec(pathname);
  if (!m || !Object.hasOwn(SOCIAL_REDIRECTS, m[1])) return null;
  return SOCIAL_REDIRECTS[m[1]];
}

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  res.end(body);
}

// ---------------------------------------------------------------------------
// /api/pace: lead capture for the /pace landing page.
// 1. Appends one row to the Google Sheet (PACE_SHEET_ID, service account in
//    GOOGLE_SA_JSON). The Sheet is the source of truth.
// 2. If HUBSPOT_PACE_TOKEN is set, creates or updates the HubSpot contact
//    (CRM v3) and writes hubspot_synced yes/no back to the row.
// 3. If the Sheet append fails (or isn't configured), the lead is written as
//    one "PACE_LEAD {json}" line to stdout (and appended to PACE_FALLBACK_FILE
//    when set). The visitor gets the thank-you page either way.
// 4. Logs one summary line. No email is sent here: the instant paul@ email
//    (PACE_EMAIL_ENABLED) is retired. Welcome emails go out 2+ minutes later
//    from the Sheet poller in lib/pace-welcome.mjs (PACE_WELCOME_ENABLED).
// The Sheet row and the fallback line are the only places a full phone number
// is ever written.
// ---------------------------------------------------------------------------

export const PACE_LEAD_SOURCE = "pace-burner-2026-12-01";
const PACE_TRACKS = new Set(["borrower", "funder"]);
const PACE_MAX_BODY = 16 * 1024;
const PACE_RATE_LIMIT = 8;
const PACE_RATE_WINDOW_MS = 10 * 60 * 1000;
const PACE_UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
const HUBSPOT_CONTACTS = "https://api.hubapi.com/crm/v3/objects/contacts";

export const PACE_SHEET_COLUMNS = [
  "timestamp_mt", "first_name", "last_name", "email", "phone", "track", "deal_call_requested",
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
  "referrer", "page_url", "lead_source", "hubspot_synced",
];

const paceDeps = {
  fetch: (...args) => globalThis.fetch(...args),
  log: (line) => console.log(line),
  appendFile: (file, data) => fs.promises.appendFile(file, data),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  env: process.env,
};
const paceHits = new Map();
const paceBackground = new Set();

/** Test hook: swap fetch/log/env/sleep and clear the rate limiter. */
export function _setPaceDeps(overrides = {}) {
  Object.assign(paceDeps, overrides);
  paceHits.clear();
}

/** Test hook: resolves once any post-reply work is done. */
export async function _paceIdle() {
  while (paceBackground.size) await Promise.all([...paceBackground]);
}

function paceRateLimited(ip, now = Date.now()) {
  const recent = (paceHits.get(ip) || []).filter((t) => now - t < PACE_RATE_WINDOW_MS);
  if (recent.length >= PACE_RATE_LIMIT) {
    paceHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  paceHits.set(ip, recent);
  if (paceHits.size > 5000) {
    for (const [key, times] of paceHits) {
      if (!times.some((t) => now - t < PACE_RATE_WINDOW_MS)) paceHits.delete(key);
    }
  }
  return false;
}

function clientIp(req) {
  // Audit fix 12/1: the first X-Forwarded-For hop is client-controlled. Prefer Cloudflare's
  // header (domain is proxied), else the last hop, which Render appends.
  const cf = String(req.headers["cf-connecting-ip"] || "").trim();
  if (cf) return cf;
  const hops = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
  return hops[hops.length - 1] || req.socket?.remoteAddress || "unknown";
}

function str(v, max) {
  return String(v ?? "").trim().slice(0, max);
}

function truthy(v) {
  return v === true || ["1", "true", "on", "yes"].includes(String(v ?? "").toLowerCase());
}

export function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits ? "***" + digits.slice(-2) : "";
}

/** Returns { lead } or { error, field }. */
export function validatePaceLead(body) {
  // The page sends firstname + lastname; a single "name" field still works.
  const [nameFirst = "", ...nameRest] = str(body.name, 120).split(/\s+/);
  const firstname = str(body.firstname, 60) || nameFirst;
  const lastname = str(body.lastname, 60) || nameRest.join(" ");
  const email = str(body.email, 254).toLowerCase();
  const phone = str(body.phone, 40);
  const intent = str(body.intent, 20).toLowerCase();
  const INTENT = {
    borrower: { track: "borrower", deal: false },
    deal_now: { track: "borrower", deal: true },
    funder: { track: "funder", deal: false },
  };
  let track;
  let deal_call;
  if (intent) {
    const mapped = INTENT[intent];
    if (!mapped) return { field: "intent", error: "Please choose what you want to do." };
    track = mapped.track;
    deal_call = mapped.deal;
  } else {
    track = str(body.track, 20).toLowerCase();
    if (!PACE_TRACKS.has(track)) {
      return { field: "track", error: "Please choose how you want to work with us." };
    }
    deal_call = truthy(body.deal_call);
  }
  if (!firstname) return { field: "firstname", error: "Please enter your first name." };
  if (!lastname) return { field: "lastname", error: "Please enter your last name." };
  if (!email) return { field: "email", error: "Please enter your email." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { field: "email", error: "Please enter a valid email." };
  }
  const digits = phone.replace(/\D/g, "");
  if (phone && (digits.length < 7 || digits.length > 15)) {
    return { field: "phone", error: "Please enter a valid phone number, or leave it blank." };
  }
  const utm = {};
  for (const k of PACE_UTM_KEYS) {
    const v = str(body[k], 200);
    if (v) utm[k] = v;
  }
  return {
    lead: {
      firstname,
      lastname,
      email,
      phone,
      lead_source_detail: PACE_LEAD_SOURCE,
      lead_track: track,
      deal_call_requested: deal_call,
      page_url: str(body.page_url, 500),
      referrer: str(body.referrer, 500),
      utm,
    },
  };
}

/** Submit date in Mountain Time as YYYY-MM-DD (HubSpot date property format). */
function paceRequestDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(now);
}

/** Mountain Time as "YYYY-MM-DD HH:MM:SS" for the Sheet. */
export function paceTimestampMt(now = new Date()) {
  return formatMt(now);
}

/** One Sheet row, in PACE_SHEET_COLUMNS order (escaping happens in appendSheetRow). */
export function paceSheetRow(lead, hubspotSynced, now = new Date()) {
  return [
    paceTimestampMt(now), lead.firstname, lead.lastname, lead.email, lead.phone, lead.lead_track,
    lead.deal_call_requested ? "yes" : "no",
    lead.utm.utm_source || "", lead.utm.utm_medium || "", lead.utm.utm_campaign || "",
    lead.utm.utm_content || "", lead.utm.utm_term || "",
    lead.referrer, lead.page_url, lead.lead_source_detail, hubspotSynced,
  ];
}

// Property names follow Lila's build spec (page.md): lead_track,
// deal_call_requested, lead_source_detail, playbook_requested_at.
function hubspotProperties(lead, env) {
  const props = {
    firstname: lead.firstname,
    lastname: lead.lastname,
    email: lead.email,
    lead_source_detail: lead.lead_source_detail,
    lead_track: lead.lead_track,
    deal_call_requested: lead.deal_call_requested ? "true" : "false",
    playbook_requested_at: paceRequestDate(),
  };
  if (lead.phone) props.phone = lead.phone;
  if (env.HUBSPOT_PACE_LEAD_STATUS) props.hs_lead_status = env.HUBSPOT_PACE_LEAD_STATUS;
  return props;
}

/** Create the contact; on 409 (already exists) update it by email. Throws on failure. */
async function syncPaceLeadToHubSpot(lead, token) {
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const properties = hubspotProperties(lead, paceDeps.env);
  const call = (url, method) =>
    paceDeps.fetch(url, {
      method,
      headers,
      body: JSON.stringify({ properties }),
      signal: AbortSignal.timeout(8000),
    });
  let res = await call(HUBSPOT_CONTACTS, "POST");
  if (res.status === 409) {
    res = await call(`${HUBSPOT_CONTACTS}/${encodeURIComponent(lead.email)}?idProperty=email`, "PATCH");
  }
  if (!res.ok) throw new Error(`hubspot status ${res.status}`);
}

async function savePaceFallback(lead, reason) {
  const line = "PACE_LEAD " + JSON.stringify({ ts: new Date().toISOString(), reason, ...lead });
  paceDeps.log(line);
  const file = paceDeps.env.PACE_FALLBACK_FILE;
  if (file) {
    try {
      await paceDeps.appendFile(file, line.slice("PACE_LEAD ".length) + "\n");
    } catch (err) {
      paceDeps.log(`pace: fallback file write failed (${err.code || err.message})`);
    }
  }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export async function handlePace(req, res) {
  const wantsJson =
    String(req.headers["content-type"] || "").includes("application/json") ||
    String(req.headers.accept || "").includes("application/json");
  const reply = (status, payload) => {
    if (wantsJson) {
      send(res, status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, JSON.stringify(payload));
    } else if (payload.ok) {
      send(res, 303, { location: payload.redirect, "cache-control": "no-store" }, "");
    } else {
      send(res, 303, { location: `/pace/?error=${encodeURIComponent(payload.field || "form")}#form`, "cache-control": "no-store" }, "");
    }
  };

  if (req.method !== "POST") {
    send(res, 405, { allow: "POST", "content-type": "text/plain; charset=utf-8" }, "Method Not Allowed");
    return;
  }

  let body;
  try {
    const raw = await readBody(req, PACE_MAX_BODY);
    body = wantsJson && raw.trim().startsWith("{")
      ? JSON.parse(raw)
      : Object.fromEntries(new URLSearchParams(raw));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("bad body");
  } catch (err) {
    reply(err.status || 400, { ok: false, field: "form", error: "Could not read the form. Please try again." });
    return;
  }

  // Honeypot: real visitors never see or fill this field. Pretend success.
  if (str(body.company_website, 200)) {
    reply(200, { ok: true, redirect: "/pace/thanks/" });
    return;
  }

  if (paceRateLimited(clientIp(req))) {
    reply(429, { ok: false, field: "form", error: "Too many submissions. Please wait a few minutes and try again." });
    return;
  }

  const { lead, field, error } = validatePaceLead(body);
  if (!lead) {
    reply(400, { ok: false, field, error });
    return;
  }

  const qs = new URLSearchParams();
  qs.set("first", lead.firstname);
  qs.set("track", lead.lead_track);
  if (lead.deal_call_requested) qs.set("deal", "1");
  const redirect = `/pace/thanks/?${qs.toString()}`;
  const env = paceDeps.env;
  const token = env.HUBSPOT_PACE_TOKEN;
  const status = { sheet: "ok", hubspot: token ? "no" : "skipped" };
  const reasonOf = (err) => (err.name === "TimeoutError" ? "timeout" : err.message);

  // 1. Sheet first (source of truth).
  let sheetRange = "";
  try {
    sheetRange = await appendSheetRow(paceDeps, paceSheetRow(lead, token ? "pending" : "no"));
  } catch (err) {
    status.sheet = "fail";
    status.sheet_reason = reasonOf(err);
  }

  // 2. HubSpot second, only when configured.
  if (token) {
    try {
      await syncPaceLeadToHubSpot(lead, token);
      status.hubspot = "yes";
    } catch (err) {
      status.hubspot_reason = err.name === "TimeoutError" ? "hubspot-timeout" : err.message;
    }
    const cell = status.sheet === "ok" && lastCellOf(sheetRange);
    if (cell) {
      try {
        await updateSheetRange(paceDeps, cell, [status.hubspot]);
      } catch (err) {
        paceDeps.log(`pace: hubspot_synced cell update failed (${reasonOf(err)})`);
      }
    }
  }

  // 3. No Sheet row means the log line is the record.
  if (status.sheet !== "ok") {
    await savePaceFallback({ ...lead, hubspot_synced: status.hubspot === "yes" ? "yes" : "no" }, status.sheet_reason);
  }
  reply(200, { ok: true, redirect });

  // 4. One summary line. The welcome email is sent later by the Sheet poller.
  const extra = [status.sheet_reason && `sheet_reason="${status.sheet_reason}"`, status.hubspot_reason && `hubspot_reason="${status.hubspot_reason}"`]
    .filter(Boolean).join(" ");
  paceDeps.log(
    `pace: lead sheet=${status.sheet} hubspot=${status.hubspot} email=off ` +
      `track=${lead.lead_track} deal_call=${lead.deal_call_requested} phone=${maskPhone(lead.phone) || "none"}` +
      (extra ? " " + extra : ""),
  );
}

export function handleRequest(req, res) {
  const host = req.headers.host || "realquickfunds.com";
  let url;
  try {
    url = new URL(req.url || "/", `https://${host}`);
  } catch {
    send(res, 400, { "content-type": "text/plain; charset=utf-8" }, "Bad Request");
    return;
  }

  if (isGone(url)) {
    send(res, 410, goneHeaders(), "Gone");
    return;
  }

  if (url.pathname === "/api/pace") {
    handlePace(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, { "content-type": "text/plain; charset=utf-8" }, "Server Error");
    });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    send(res, 405, { allow: "GET, HEAD" }, "Method Not Allowed");
    return;
  }

  const social = socialRedirectTarget(url.pathname);
  if (social) {
    send(res, 302, { location: social, "cache-control": "no-store" }, "");
    return;
  }

  const file = resolveStatic(url.pathname);
  if (file) {
    const ext = path.extname(file).toLowerCase();
    const headers = {
      "content-type": MIME[ext] || "application/octet-stream",
      "cache-control": ext === ".html" ? "public, max-age=0, s-maxage=300" : "public, max-age=86400",
      "x-content-type-options": "nosniff",
    };
    if (url.pathname === "/pace" || url.pathname.startsWith("/pace/")) {
      headers["x-robots-tag"] = "noindex, nofollow";
      if (ext === ".pdf") {
        // Short cache + ETag so a swapped Playbook PDF shows up within minutes.
        const st = fs.statSync(file);
        const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
        headers["cache-control"] = "public, max-age=300, must-revalidate";
        headers.etag = etag;
        const inm = req.headers["if-none-match"];
        if (inm && inm.split(",").some((t) => t.trim().replace(/^W\//, "") === etag)) {
          send(res, 304, headers, "");
          return;
        }
      }
    }
    if (req.method === "HEAD") {
      send(res, 200, headers, "");
      return;
    }
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
    return;
  }

  const notFound = path.join(ROOT, "404.html");
  const body = fs.existsSync(notFound) ? fs.readFileSync(notFound) : "Not Found";
  send(
    res,
    404,
    {
      "content-type": "text/html; charset=utf-8",
      "x-robots-tag": "noindex",
      "cache-control": "public, max-age=300",
    },
    req.method === "HEAD" ? "" : body,
  );
}

export function createServer() {
  return http.createServer(handleRequest);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, "0.0.0.0", () => {
    console.log(`rqf-website listening on ${port}`);
  });
  // Delayed welcome emails: does nothing unless PACE_WELCOME_ENABLED is exactly "true".
  const welcome = createWelcomePoller(paceDeps);
  welcome.start();
  // Deploys and restarts: stop starting welcome rows at once, let the current row
  // finish or back out, then exit. Hard exit after 25 s (Render kills at 30 s).
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.once(signal, () => {
      console.log(`${signal}: stopping`);
      setTimeout(() => process.exit(0), 25000).unref();
      Promise.resolve(welcome.stop()).finally(() => process.exit(0));
    });
  }
}
