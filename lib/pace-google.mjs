/**
 * Google access for /api/pace, with no npm dependencies.
 *
 * - Service account (GOOGLE_SA_JSON): signs an RS256 JWT with node:crypto and
 *   trades it for an access token (scope: spreadsheets). Used for the Sheet.
 * - OAuth refresh token: trades a refresh token for an access token. Used by
 *   the delayed welcome sender (lib/pace-welcome.mjs, PACE_WELCOME_GMAIL_*).
 *
 * Access tokens are cached in memory until 60 s before they expire.
 * All network calls go through the `fetch` passed in, so tests can mock them.
 */
import crypto from "node:crypto";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const TOKEN_SLACK_MS = 60 * 1000;
const CALL_TIMEOUT_MS = 8000;

const tokenCache = new Map();

/** Test hook. */
export function _clearGoogleTokenCache() {
  tokenCache.clear();
}

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

/** Parses GOOGLE_SA_JSON. Throws a short error (never echoing the value) if unusable. */
export function parseServiceAccount(json) {
  if (!json) throw new Error("no-sheet-config");
  let sa;
  try {
    sa = typeof json === "string" ? JSON.parse(json) : json;
  } catch {
    throw new Error("bad-sa-json");
  }
  if (!sa || !sa.client_email || !sa.private_key) throw new Error("bad-sa-json");
  // Env editors sometimes keep the "\n" escapes literally.
  return { ...sa, private_key: String(sa.private_key).replace(/\\n/g, "\n") };
}

/** Builds the signed JWT assertion for the service account token request. */
export function serviceAccountJwt(sa, scope, nowSec = Math.floor(Date.now() / 1000)) {
  const header = { alg: "RS256", typ: "JWT" };
  if (sa.private_key_id) header.kid = sa.private_key_id;
  const claims = {
    iss: sa.client_email,
    scope,
    aud: sa.token_uri || GOOGLE_TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = crypto.createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
  return `${unsigned}.${signature}`;
}

async function tokenRequest(fetchFn, url, params) {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (!res.ok) throw httpError(`google token status ${res.status}`, res);
  const data = await res.json();
  if (!data.access_token) throw new Error("google token missing");
  return { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
}

async function cachedToken(key, fetchToken) {
  const hit = tokenCache.get(key);
  if (hit && hit.expiresAt - TOKEN_SLACK_MS > Date.now()) return hit.token;
  const fresh = await fetchToken();
  tokenCache.set(key, fresh);
  return fresh.token;
}

export function serviceAccountToken(fetchFn, sa, scope = SHEETS_SCOPE) {
  return cachedToken(`sa:${sa.client_email}:${scope}`, () =>
    tokenRequest(fetchFn, sa.token_uri || GOOGLE_TOKEN_URL, {
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: serviceAccountJwt(sa, scope),
    }),
  );
}

export function refreshTokenAccess(fetchFn, { clientId, clientSecret, refreshToken }) {
  return cachedToken(`rt:${clientId}`, () =>
    tokenRequest(fetchFn, GOOGLE_TOKEN_URL, {
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    }),
  );
}

export function forgetToken(prefix) {
  for (const key of tokenCache.keys()) if (key.startsWith(prefix)) tokenCache.delete(key);
}

/** Blocks spreadsheet formula injection: prefix ' to values starting with = + - @. */
export function sheetSafe(value) {
  const s = String(value ?? "");
  if (/^\+?[\d\s().-]+$/.test(s)) return s; // phone numbers: RAW write never runs formulas, keep them clean
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

const isRetryable = (status) => status === 429 || status >= 500;

/** Error carrying the HTTP status and any Retry-After (ms) from a Google response. */
export function httpError(message, res) {
  const err = new Error(message);
  err.status = res.status;
  const ra = res.headers?.get?.("retry-after");
  if (ra != null && ra !== "") {
    const sec = Number(ra);
    const ms = Number.isFinite(sec) ? sec * 1000 : Date.parse(ra) - Date.now();
    if (Number.isFinite(ms) && ms >= 0) err.retryAfterMs = ms;
  }
  return err;
}

/** True for errors worth retrying: 429, 5xx, timeouts and network errors (not config errors or other 4xx). */
export function isTransientError(err, { timeouts = true } = {}) {
  if (!err) return false;
  if (typeof err.status === "number") return isRetryable(err.status);
  if (/^(no-sheet-config|bad-sa-json|google token missing)$/.test(String(err.message))) return false;
  if (err.name === "TimeoutError" || err.name === "AbortError") return timeouts;
  return timeouts; // fetch network failure (TypeError: fetch failed, ECONNRESET, ...)
}

/**
 * Runs fn() and retries transient failures with exponential backoff and jitter,
 * honoring Retry-After. Never starts an attempt that could run past `deadline`
 * (absolute ms on `now()`), assuming each attempt can take `attemptMs`.
 * opts: { sleep, now, random, deadline, attempts = 4, baseMs = 500, capMs = 8000,
 *         attemptMs = CALL_TIMEOUT_MS, timeouts = true, onRetry(err, attempt, delayMs) }.
 * `timeouts: false` makes timeouts and network errors final (for writes that
 * may have landed). Throws the last error.
 */
export async function withRetry(fn, opts) {
  const { sleep, now = Date.now, random = Math.random, deadline = Infinity, attempts = 4, baseMs = 500, capMs = 8000 } = opts;
  const attemptMs = opts.attemptMs ?? CALL_TIMEOUT_MS;
  for (let i = 1; ; i++) {
    try {
      return await fn(i);
    } catch (err) {
      if (i >= attempts || !isTransientError(err, { timeouts: opts.timeouts !== false })) throw err;
      const backoff = Math.min(capMs, baseMs * 2 ** (i - 1)) * (0.5 + random());
      const delay = Math.max(backoff, Math.min(err.retryAfterMs ?? 0, capMs * 2));
      if (now() + delay + attemptMs > deadline) throw err;
      opts.onRetry?.(err, i, Math.round(delay));
      await sleep(delay);
    }
  }
}

/**
 * Appends one row to the sheet (RAW, INSERT_ROWS). Retries once on 429/5xx or
 * a network error (not on a timeout, which may have written the row).
 * Returns the updated range, e.g. "'Leads'!A7:P7".
 */
export async function appendSheetRow({ fetch: fetchFn, sleep, env }, row) {
  const sheetId = env.PACE_SHEET_ID;
  if (!sheetId) throw new Error("no-sheet-config");
  const sa = parseServiceAccount(env.GOOGLE_SA_JSON);
  const range = env.PACE_SHEET_RANGE || "A:P"; // no tab name = first visible tab
  const url =
    `${SHEETS_API}/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}:append` +
    "?valueInputOption=RAW&insertDataOption=INSERT_ROWS&includeValuesInResponse=false";
  const body = JSON.stringify({ majorDimension: "ROWS", values: [row.map(sheetSafe)] });

  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const token = await serviceAccountToken(fetchFn, sa);
      const res = await fetchFn(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        return data?.updates?.updatedRange || "";
      }
      if (res.status === 401) forgetToken(`sa:${sa.client_email}`);
      lastErr = new Error(`sheet status ${res.status}`);
      if (!isRetryable(res.status) && res.status !== 401) break;
    } catch (err) {
      lastErr = err;
      if (err.name === "TimeoutError" || /^(no-sheet-config|bad-sa-json)$/.test(err.message)) break;
    }
    if (attempt === 1) await sleep(400);
  }
  throw lastErr;
}

/** Overwrites one cell (or range) with RAW values. Throws on failure. */
export async function updateSheetRange({ fetch: fetchFn, env }, range, values) {
  const sa = parseServiceAccount(env.GOOGLE_SA_JSON);
  const token = await serviceAccountToken(fetchFn, sa);
  const url =
    `${SHEETS_API}/${encodeURIComponent(env.PACE_SHEET_ID)}/values/${encodeURIComponent(range)}` +
    "?valueInputOption=RAW";
  const res = await fetchFn(url, {
    method: "PUT",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ range, majorDimension: "ROWS", values: [values.map(sheetSafe)] }),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (!res.ok) throw httpError(`sheet update status ${res.status}`, res);
}

/** "'Leads'!A7:P7" -> "'Leads'!P7" (the last column of the appended row). */
export function lastCellOf(updatedRange) {
  const m = /^(.*!)?\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(String(updatedRange || ""));
  if (!m) return "";
  const [, sheet = "", c1, r1, c2, r2] = m;
  return `${sheet}${c2 || c1}${r2 || r1}`;
}

/** "'Leads'!A:P" -> "'Leads'!", "A:P" -> "" (no tab name = first visible tab). */
export function sheetTabPrefix(range) {
  const s = String(range || "");
  const i = s.lastIndexOf("!");
  return i >= 0 ? s.slice(0, i + 1) : "";
}

/**
 * Reads several ranges in one call (values:batchGet, formatted values).
 * Returns one array of rows per requested range, in order. Throws on failure.
 */
export async function readSheetRanges({ fetch: fetchFn, env }, ranges) {
  const sheetId = env.PACE_SHEET_ID;
  if (!sheetId) throw new Error("no-sheet-config");
  const sa = parseServiceAccount(env.GOOGLE_SA_JSON);
  const token = await serviceAccountToken(fetchFn, sa);
  const qs = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&");
  const url = `${SHEETS_API}/${encodeURIComponent(sheetId)}/values:batchGet?${qs}&majorDimension=ROWS`;
  const res = await fetchFn(url, {
    method: "GET",
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (res.status === 401) forgetToken(`sa:${sa.client_email}`);
  if (!res.ok) throw httpError(`sheet read status ${res.status}`, res);
  const data = await res.json();
  const out = data?.valueRanges || [];
  return ranges.map((_, i) => out[i]?.values || []);
}
