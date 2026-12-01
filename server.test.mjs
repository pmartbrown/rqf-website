import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { _setPaceDeps, createServer, isGone, maskPhone } from "./server.mjs";

function gone(path) {
  return isGone(new URL(path, "https://realquickfunds.com"));
}

test("isGone: homepage query p is gone; other home queries and real pages are not", () => {
  assert.equal(gone("/?p=2348"), true);
  assert.equal(gone("/?p=4395"), true);
  assert.equal(gone("/?p="), true);
  assert.equal(gone("/?p=2545&utm=1"), true);
  assert.equal(gone("/?P=2348"), true);
  assert.equal(gone("/"), false);
  assert.equal(gone("/?utm_source=google"), false);
  assert.equal(gone("/about/?p=1"), false);
  assert.equal(gone("/stack/"), false);
  assert.equal(gone("/sitemap.xml"), false);
  assert.equal(gone("/robots.txt"), false);
  assert.equal(gone("/faq/"), false);
});

test("isGone: shop.php, goods.php, wp-*, productSearch, men-clothing, numbered sitemaps", () => {
  assert.equal(gone("/shop.php"), true);
  assert.equal(gone("/shop.php?y=37812464971100"), true);
  assert.equal(gone("/shop.php?sitemap.xml"), true);
  assert.equal(gone("/goods.php"), true);
  assert.equal(gone("/goods.php?sitemap.xml"), true);
  assert.equal(gone("/wp-content/sitemap317.xml"), true);
  assert.equal(gone("/wp-admin/index.php"), true);
  assert.equal(gone("/productSearch/pictureSearch?id=2453142451100"), true);
  assert.equal(gone("/men-clothing"), true);
  assert.equal(gone("/men-clothing/"), true);
  assert.equal(gone("/sitemap_index.xml"), true);
  assert.equal(gone("/sitemap317.xml"), true);
  assert.equal(gone("/sitemap484.xml"), true);
  assert.equal(gone("/sitemap.xml"), false);
});

test("isGone: casino slugs, including referring leftover", () => {
  assert.equal(gone("/best-casino-odds/"), true);
  assert.equal(gone("/best-casino-odds"), true);
  assert.equal(gone("/best-casino-to-visit-in-canada/"), true);
  assert.equal(gone("/50-free-spins-register-card-canada/"), true);
  assert.equal(gone("/live-bet-casino/"), true);
});

test("HTTP: 410 spam, 200 real pages, 404 unknown, sitemap preserved", async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const get = (p) =>
    new Promise((resolve, reject) => {
      http
        .get({ host: "127.0.0.1", port, path: p, headers: { "cache-control": "no-cache" } }, (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              robots: res.headers["x-robots-tag"] || "",
              type: res.headers["content-type"] || "",
              body: Buffer.concat(chunks).toString("utf8"),
            }),
          );
        })
        .on("error", reject);
    });

  try {
    const home = await get("/");
    assert.equal(home.status, 200);
    assert.doesNotMatch(home.robots, /noindex/);

    const pQuery = await get("/?p=2348");
    assert.equal(pQuery.status, 410);
    assert.match(pQuery.robots, /noindex/);
    assert.equal(pQuery.body, "Gone");

    const shop = await get("/shop.php?y=1");
    assert.equal(shop.status, 410);
    assert.match(shop.robots, /noindex/);

    const casino = await get("/best-casino-odds/");
    assert.equal(casino.status, 410);

    const sitemap = await get("/sitemap.xml");
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.body, /<urlset/);

    const about = await get("/about/");
    assert.equal(about.status, 200);
    assert.match(about.body, /RealQuick Funds|about/i);

    const unknown = await get("/this-page-does-not-exist-xyz/");
    assert.equal(unknown.status, 404);
    assert.match(unknown.robots, /noindex/);

    const numbered = await get("/sitemap317.xml");
    assert.equal(numbered.status, 410);

    const realIndex = await get("/sitemap_index.xml");
    assert.equal(realIndex.status, 410);

    const pace = await get("/pace/");
    assert.equal(pace.status, 200);
    assert.match(pace.robots, /noindex/);
    assert.match(pace.body, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(pace.body, /action="\/api\/pace"/);

    const thanks = await get("/pace/thanks/");
    assert.equal(thanks.status, 200);
    assert.match(thanks.robots, /noindex/);

    assert.doesNotMatch(pace.body + thanks.body, /PACE_|TODO-LILA|—/);
    assert.match(thanks.body, /https:\/\/meet\.google\.com\/utv-sqhb-rbj/);
    assert.match(thanks.body, /https:\/\/meetings-na2\.hubspot\.com\/justin-pilakka/);

    const pdf = await get("/pace/transactional-funding-playbook.pdf");
    assert.equal(pdf.status, 200);
    assert.match(pdf.type, /application\/pdf/);

    const ics = await get("/pace/live-call.ics");
    assert.equal(ics.status, 200);
    assert.match(ics.type, /text\/calendar/);
    assert.match(ics.body, /DTSTART:20261202T010000Z/);

    assert.doesNotMatch(sitemap.body, /\/pace/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// ---------------------------------------------------------------------------
// /api/pace
// ---------------------------------------------------------------------------

async function withServer(fn) {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await fn(port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function post(port, path, body, { json = true, headers = {} } = {}) {
  const data = json ? JSON.stringify(body) : new URLSearchParams(body).toString();
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: "POST",
        headers: {
          "content-type": json ? "application/json" : "application/x-www-form-urlencoded",
          "content-length": Buffer.byteLength(data),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed = null;
          try {
            parsed = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text, json: parsed });
        });
      },
    );
    req.on("error", reject);
    req.end(data);
  });
}

function paceHarness({ token = "test-token", respond } = {}) {
  const calls = [];
  const logs = [];
  _setPaceDeps({
    env: token ? { HUBSPOT_PACE_TOKEN: token } : {},
    log: (line) => logs.push(line),
    appendFile: async () => {},
    fetch: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      const r = respond ? respond(url, init, calls.length) : { status: 201 };
      if (r instanceof Error) throw r;
      return { status: r.status, ok: r.status >= 200 && r.status < 300 };
    },
  });
  return { calls, logs };
}

const VALID = {
  firstname: "Jane",
  lastname: "Q Investor",
  email: "Jane@Example.com",
  phone: "(801) 555-0199",
  track: "borrower",
  deal_call: "on",
  page_url: "https://realquickfunds.com/pace/?utm_source=pace",
  utm_source: "pace",
  utm_campaign: "morby-call",
  company_website: "",
};

test("/api/pace: valid lead creates HubSpot contact and never logs the full phone", async () => {
  const { calls, logs } = paceHarness();
  await withServer(async (port) => {
    const r = await post(port, "/api/pace", VALID);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true, redirect: "/pace/thanks/?track=borrower&deal=1" });
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.hubapi.com/crm/v3/objects/contacts");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, "Bearer test-token");
  assert.deepEqual(calls[0].body.properties, {
    firstname: "Jane",
    lastname: "Q Investor",
    email: "jane@example.com",
    phone: "(801) 555-0199",
    lead_source_detail: "pace-burner-2026-12-01",
    lead_track: "borrower",
    deal_call_requested: "true",
    playbook_requested_at: calls[0].body.properties.playbook_requested_at,
  });
  assert.match(calls[0].body.properties.playbook_requested_at, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(logs.every((l) => !l.includes("555-0199") && !l.startsWith("PACE_LEAD")));
  assert.equal(maskPhone(VALID.phone), "***99");
});

test("/api/pace: existing contact (409) is updated by email", async () => {
  const { calls } = paceHarness({ respond: (url, init, n) => ({ status: n === 1 ? 409 : 200 }) });
  await withServer(async (port) => {
    const r = await post(port, "/api/pace", { ...VALID, track: "funder", deal_call: "" });
    assert.equal(r.status, 200);
    assert.equal(r.json.redirect, "/pace/thanks/?track=funder");
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].init.method, "PATCH");
  assert.match(calls[1].url, /contacts\/jane%40example\.com\?idProperty=email$/);
  assert.equal(calls[1].body.properties.lead_track, "funder");
  assert.equal(calls[1].body.properties.deal_call_requested, "false");
});

test("/api/pace: missing email is rejected", async () => {
  const { calls } = paceHarness();
  await withServer(async (port) => {
    const r = await post(port, "/api/pace", { ...VALID, email: "" });
    assert.equal(r.status, 400);
    assert.equal(r.json.ok, false);
    assert.equal(r.json.field, "email");
    const bad = await post(port, "/api/pace", { ...VALID, email: "not-an-email" });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.field, "email");
  });
  assert.equal(calls.length, 0);
});

test("/api/pace: first and last name are required; a single name field still works", async () => {
  const { calls } = paceHarness();
  await withServer(async (port) => {
    const noFirst = await post(port, "/api/pace", { ...VALID, firstname: "" });
    assert.equal(noFirst.status, 400);
    assert.equal(noFirst.json.field, "firstname");
    const noLast = await post(port, "/api/pace", { ...VALID, lastname: " " });
    assert.equal(noLast.status, 400);
    assert.equal(noLast.json.field, "lastname");
    const { firstname, lastname, ...rest } = VALID;
    const single = await post(port, "/api/pace", { ...rest, name: "Sam Lee" });
    assert.equal(single.status, 200);
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.properties.firstname, "Sam");
  assert.equal(calls[0].body.properties.lastname, "Lee");
});

test("/api/pace: missing or invalid track is rejected", async () => {
  const { calls } = paceHarness();
  await withServer(async (port) => {
    const { track, ...noTrack } = VALID;
    const r = await post(port, "/api/pace", noTrack);
    assert.equal(r.status, 400);
    assert.equal(r.json.field, "track");
    const bad = await post(port, "/api/pace", { ...VALID, track: "lender" });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.field, "track");
  });
  assert.equal(calls.length, 0);
});

test("/api/pace: honeypot submissions get a fake success and are not sent", async () => {
  const { calls, logs } = paceHarness();
  await withServer(async (port) => {
    const r = await post(port, "/api/pace", { ...VALID, company_website: "http://spam.example" });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
  });
  assert.equal(calls.length, 0);
  assert.equal(logs.length, 0);
});

test("/api/pace: HubSpot failure falls back to a PACE_LEAD line and still succeeds", async () => {
  const { calls, logs } = paceHarness({ respond: () => ({ status: 500 }) });
  await withServer(async (port) => {
    const r = await post(port, "/api/pace", VALID);
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
  });
  assert.equal(calls.length, 1);
  const line = logs.find((l) => l.startsWith("PACE_LEAD "));
  assert.ok(line, "expected a PACE_LEAD fallback line");
  const lead = JSON.parse(line.slice("PACE_LEAD ".length));
  assert.equal(lead.email, "jane@example.com");
  assert.equal(lead.phone, "(801) 555-0199");
  assert.equal(lead.lead_track, "borrower");
  assert.equal(lead.deal_call_requested, true);
  assert.equal(lead.reason, "hubspot status 500");
  assert.deepEqual(lead.utm, { utm_source: "pace", utm_campaign: "morby-call" });
  assert.equal(lead.page_url, VALID.page_url);
});

test("/api/pace: network error and missing token both fall back", async () => {
  let h = paceHarness({ respond: () => new TypeError("fetch failed") });
  await withServer(async (port) => {
    assert.equal((await post(port, "/api/pace", VALID)).json.ok, true);
  });
  assert.ok(h.logs.some((l) => l.startsWith("PACE_LEAD ") && l.includes('"reason":"fetch failed"')));

  h = paceHarness({ token: "" });
  await withServer(async (port) => {
    assert.equal((await post(port, "/api/pace", VALID)).json.ok, true);
  });
  assert.equal(h.calls.length, 0);
  assert.ok(h.logs.some((l) => l.startsWith("PACE_LEAD ") && l.includes('"reason":"no-token"')));
});

test("/api/pace: no-JS form post redirects; GET is 405; rate limit returns 429", async () => {
  paceHarness();
  await withServer(async (port) => {
    const ok = await post(port, "/api/pace", { ...VALID, deal_call: "" }, { json: false });
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.location, "/pace/thanks/?track=borrower");

    const bad = await post(port, "/api/pace", { ...VALID, track: "" }, { json: false });
    assert.equal(bad.status, 303);
    assert.equal(bad.headers.location, "/pace/?error=track#form");

    const get = await new Promise((resolve) =>
      http.get({ host: "127.0.0.1", port, path: "/api/pace" }, (res) => {
        res.resume();
        resolve(res.statusCode);
      }),
    );
    assert.equal(get, 405);
  });

  paceHarness();
  await withServer(async (port) => {
    const headers = { "x-forwarded-for": "203.0.113.9" };
    const statuses = [];
    for (let i = 0; i < 9; i++) statuses.push((await post(port, "/api/pace", VALID, { headers })).status);
    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200, 200, 200, 429]);
    const other = await post(port, "/api/pace", VALID, { headers: { "x-forwarded-for": "198.51.100.4" } });
    assert.equal(other.status, 200);
  });
});
