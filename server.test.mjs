import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import crypto from "node:crypto";
import { _paceIdle, _setPaceDeps, createServer, isGone, maskPhone, PACE_SHEET_COLUMNS } from "./server.mjs";
import { _clearGoogleTokenCache, lastCellOf, serviceAccountJwt, sheetSafe } from "./lib/pace-google.mjs";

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

test("HTTP: merged answers and old stubs 301 with slash, no-slash, and query string", async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const req = (p, method = "GET") =>
    new Promise((resolve, reject) => {
      const r = http.request({ host: "127.0.0.1", port, path: p, method, headers: { "cache-control": "no-cache" } }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            location: res.headers.location || "",
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      });
      r.on("error", reject);
      r.end();
    });

  const redirects = [
    ["/answers/what-is-stack-funding", "/answers/what-is-the-stack-method/"],
    ["/answers/what-is-a-stack-deal", "/answers/what-is-the-stack-method/"],
    ["/answers/how-the-stack-method-works-from-funding-to-closing", "/answers/how-does-a-stack-method-deal-work/"],
    ["/answers/is-gator-lending-a-real-thing", "/answers/what-is-a-gator-lender/"],
    ["/morby-method", "/stack/"],
    ["/echo-method", "/echo/"],
    ["/hard-money", "/hml/"],
    ["/pace/live-call.ics", "https://www.skool.com/fundinghub/calendar"],
  ];

  try {
    for (const [from, to] of redirects) {
      for (const path of [from, from + "/"]) {
        const res = await req(path);
        assert.equal(res.status, 301, path);
        assert.equal(res.location, to, path);
        const head = await req(path, "HEAD");
        assert.equal(head.status, 301, "HEAD " + path);
        assert.equal(head.location, to, "HEAD " + path);
      }
      const withQuery = await req(from + "?utm_source=gsc&x=1");
      assert.equal(withQuery.status, 301, from + " query");
      assert.equal(withQuery.location, to + "?utm_source=gsc&x=1", from + " query");
      if (!/^https?:\/\//.test(to)) {
        const target = await req(to);
        assert.equal(target.status, 200, to);
      }
    }
    for (const keep of ["/answers/what-are-stack-offers/", "/answers/what-is-the-gator-method/"]) {
      const res = await req(keep);
      assert.equal(res.status, 200, keep);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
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
    assert.match(sitemap.body, /<loc>https:\/\/realquickfunds\.com\/llms\.txt<\/loc>/);
    assert.match(sitemap.body, /<loc>https:\/\/realquickfunds\.com\/llms-full\.txt<\/loc>/);

    // AI search files are plain text, not the HTML 404 page
    for (const p of ["/llms.txt", "/llms-full.txt", "/robots.txt"]) {
      const f = await get(p);
      assert.equal(f.status, 200, p);
      assert.match(f.type, /^text\/plain/, p);
      assert.doesNotMatch(f.body, /<html/i, p);
      assert.doesNotMatch(f.robots, /noindex/, p);
    }
    const llms = await get("/llms.txt");
    assert.match(llms.body, /^# RealQuick Funds/);
    assert.match(llms.body, /Across Paul's companies, \$40M in transactional funding in the last 12 months/);
    assert.doesNotMatch(llms.body, /\$30M|800\+/);
    const robots = await get("/robots.txt");
    assert.match(robots.body, /^User-agent: GPTBot$/m);
    assert.match(robots.body, /^User-agent: ClaudeBot$/m);
    assert.match(robots.body, /^Sitemap: https:\/\/realquickfunds\.com\/sitemap\.xml$/m);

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
    assert.doesNotMatch(pace.body + thanks.body, /Dec 8|December 8|utv-sqhb-rbj/);
    assert.match(thanks.body, /https:\/\/www\.skool\.com\/fundinghub\/calendar/);
    assert.doesNotMatch(pace.body + thanks.body, /meetings-na2\.hubspot\.com/);
    assert.doesNotMatch(pace.body + thanks.body, /id="dealcall"|id="booksmall"|Get Funding|Skool Community|Same day decisions/);
    assert.match(pace.body, /name="referrer"/);
    assert.match(pace.body, /name="track"/);
    assert.match(pace.body, /name="lastname"/);
    assert.match(pace.body, /name="phone"/);
    assert.match(pace.body, /name="deal_call"/);
    assert.doesNotMatch(pace.body, /name="intent"/);
    assert.match(pace.body, /<nav><div class="wrap nav-in"><a class="brand"/);
    assert.doesNotMatch(pace.body, /<div class="nav-links"/);
    assert.match(pace.body, /Get the Free Playbook/);
    assert.doesNotMatch(pace.body, /Get the Playbook \+ my seat/);
    assert.match(pace.body, /about funding and upcoming calls/);
    assert.match(pace.body, /Instant PDF download\. No credit card, no fluff\./);
    assert.match(pace.body, /What's inside the Playbook\./);
    assert.match(pace.body, /All 4 funding types, side by side/);
    assert.match(pace.body, /Real example deals &amp; numbers/);
    assert.match(pace.body, /Instant PDF \+ Funding Hub bonus/);
    assert.match(pace.body, /<title>Free Transactional Funding Playbook \| Real Quick Funds<\/title>/);
    assert.match(pace.body, /Get the free Transactional Funding Playbook from Paul Brown: real example deals and actual numbers for EMD, Double Closes, Stack Method, and Echo Deals\./);
    assert.match(pace.body, /Bonus: Live funding calls most Tuesdays &amp; Thursdays/);
    assert.match(pace.body, /Bonus: Tue &amp; Thu live calls/);
    assert.match(pace.body, /1,000\+ deals reviewed in the last 12 months\. Funding available nationwide, depending on the state and the deal\./);
    assert.match(thanks.body, /You're in · Instant download/);
    assert.match(thanks.body, /Your <span class="grad">Transactional Funding Playbook<\/span> is ready\./);
    assert.match(thanks.body, /1\. Download your Playbook/);
    assert.match(thanks.body, /2\. Want to see live deals walked through\?/);
    assert.match(thanks.body, /We host live funding calls most Tuesdays and Thursdays inside the Funding Hub\. Check the calendar and jump on the next one\./);
    assert.match(thanks.body, /See Upcoming Calls in the Funding Hub/);
    assert.match(thanks.body, /Have a live deal that needs EMD, Double Close, Stack Method, or Echo funding\?/);
    assert.match(thanks.body, /href="https:\/\/realquickfunds\.com"[^>]*>Explore funding options at realquickfunds\.com →/);
    assert.match(thanks.body, /Download the Playbook PDF/);
    assert.match(thanks.body, /\/pace\/transactional-funding-playbook\.pdf\?v=5/);
    assert.doesNotMatch(pace.body + thanks.body, /Submit/);
    assert.match(pace.body + thanks.body, /not affiliated with, sponsored by, or endorsed by Pace Morby/);
    assert.match(pace.body + thanks.body, /We do not provide consumer funding/);
for (const a of thanks.body.match(/<a\b[^>]*>/gi) || []) {
      assert.match(a, /target="_blank"/);
      assert.match(a, /noopener/);
    }

    for (const p of [
      "/server.mjs", "/server.test.mjs", "/pace-welcome.test.mjs", "/package.json", "/lib/pace-google.mjs", "/lib/pace-welcome.mjs",
      "/scripts/pace-welcome-dry-run.mjs", "/test/fixtures/pace-welcome-leads.csv", "/docs/pace-welcome.md",
    ]) {
      assert.equal((await get(p)).status, 404, p);
    }

    const pdf = await get("/pace/transactional-funding-playbook.pdf");
    assert.equal(pdf.status, 200);
    assert.match(pdf.type, /application\/pdf/);

    const ics = await get("/pace/live-call.ics");
    assert.equal(ics.status, 301);

    assert.match(pace.body, /Free Playbook from Paul Brown/);
    assert.match(pace.body, /Get the FREE Playbook<br><span class="hl">Transactional Funding<\/span>/);
    assert.match(pace.body, /Fund EMD, Double Closes, Stack Method, and Echo Deals with real deal examples and actual numbers\./);
    assert.doesNotMatch(pace.body, /See exactly how real estate investors fund EMD/);
    assert.match(pace.body, /\.pacehero\{[^}]*padding:18px 0 40px/);
    assert.match(pace.body, /\.pacehero h1 \.hl\{[^}]*padding:\.02em \.26em \.06em/);
    assert.match(pace.body, /\.pacehero h1 \.hl\{[^}]*margin-top:\.10em/);
    assert.doesNotMatch(pace.body + thanks.body, /Tuesday, December 8|Tue, Dec 8/);
    assert.doesNotMatch(pace.body + thanks.body, /tonight|Dec 1\b|December 1\b|TBD/i);
    assert.match(pace.body, /<img src="\/pace\/playbook-spread-560\.webp\?v=1" srcset="[^"]+" sizes="[^"]+" alt="[^"]+"/);
    assert.match(pace.body, /<source type="image\/avif" srcset="\/pace\/playbook-spread-360\.avif\?v=1 360w,/);
    for (const [file, type] of [["/pace/playbook-spread-560.webp", /image\/webp/], ["/pace/playbook-spread-1120.avif", /image\/avif/]]) {
      const img = await get(file);
      assert.equal(img.status, 200, file);
      assert.match(img.type, type, file);
    }

    assert.doesNotMatch(sitemap.body, /\/pace/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("HTTP: /pace PDF gets short cache + ETag (304 on match); HTML and other assets unchanged", async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const req = (p, method = "GET", headers = {}) =>
    new Promise((resolve, reject) => {
      const r = http.request({ host: "127.0.0.1", port, path: p, method, headers }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, length: Buffer.concat(chunks).length }));
      });
      r.on("error", reject);
      r.end();
    });

  try {
    const pdfCache = "public, max-age=300, must-revalidate";
    const pdf = await req("/pace/transactional-funding-playbook.pdf");
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers["cache-control"], pdfCache);
    assert.match(pdf.headers.etag || "", /^"[0-9a-f]+-[0-9a-f]+"$/);
    assert.ok(pdf.length > 0);

    const v4 = await req("/pace/transactional-funding-playbook.pdf?v=4");
    assert.equal(v4.status, 200);
    assert.equal(v4.headers["cache-control"], pdfCache);
    assert.equal(v4.headers.etag, pdf.headers.etag);

    const head = await req("/pace/transactional-funding-playbook.pdf", "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.headers["cache-control"], pdfCache);
    assert.equal(head.headers.etag, pdf.headers.etag);

    const notModified = await req("/pace/transactional-funding-playbook.pdf", "GET", { "if-none-match": pdf.headers.etag });
    assert.equal(notModified.status, 304);
    assert.equal(notModified.length, 0);
    assert.equal(notModified.headers.etag, pdf.headers.etag);

    const stale = await req("/pace/transactional-funding-playbook.pdf", "GET", { "if-none-match": '"0-0"' });
    assert.equal(stale.status, 200);

    const page = await req("/pace/");
    assert.equal(page.headers["cache-control"], "public, max-age=0, s-maxage=300");
    assert.equal(page.headers.etag, undefined);

    const ics = await req("/pace/live-call.ics");
    assert.equal(ics.status, 301);
    assert.equal(ics.headers.location, "https://www.skool.com/fundinghub/calendar");
    assert.equal(ics.headers.etag, undefined);

    const sitemap = await req("/sitemap.xml");
    assert.equal(sitemap.headers["cache-control"], "public, max-age=86400");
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

const { privateKey: TEST_KEY, publicKey: TEST_PUB } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const TEST_SA = {
  type: "service_account",
  client_email: "pace-writer@test-project.iam.gserviceaccount.com",
  private_key_id: "kid123",
  private_key: TEST_KEY.export({ type: "pkcs8", format: "pem" }),
};
const SHEET_ENV = { PACE_SHEET_ID: "sheet-abc", GOOGLE_SA_JSON: JSON.stringify(TEST_SA) };
const GMAIL_ENV = { GMAIL_CLIENT_ID: "cid", GMAIL_CLIENT_SECRET: "csecret", GMAIL_REFRESH_TOKEN: "rtok" };

/**
 * Mocks every outside call. `routes` maps a kind (token, append, update,
 * hubspot, gmail) to a function (call, nthOfKind) returning { status, json }
 * or an Error to throw.
 */
function paceHarness({ env = { ...SHEET_ENV }, routes = {} } = {}) {
  _clearGoogleTokenCache();
  const calls = [];
  const logs = [];
  const sleeps = [];
  const kindOf = (url, method) => {
    if (url.startsWith("https://oauth2.googleapis.com/token")) return "token";
    if (url.includes("sheets.googleapis.com") && url.includes(":append")) return "append";
    if (url.includes("sheets.googleapis.com") && method === "PUT") return "update";
    if (url.startsWith("https://api.hubapi.com/")) return "hubspot";
    if (url.startsWith("https://gmail.googleapis.com/")) return "gmail";
    return "other";
  };
  const defaults = {
    token: () => ({ status: 200, json: { access_token: "ya29.test", expires_in: 3599 } }),
    append: () => ({ status: 200, json: { updates: { updatedRange: "'RQF Leads'!A2:P2" } } }),
    update: () => ({ status: 200, json: {} }),
    hubspot: () => ({ status: 201, json: {} }),
    gmail: () => ({ status: 200, json: { id: "m1" } }),
  };
  _setPaceDeps({
    env,
    log: (line) => logs.push(line),
    appendFile: async () => {},
    sleep: async (ms) => sleeps.push(ms),
    fetch: async (url, init) => {
      const kind = kindOf(url, init.method);
      let body = init.body;
      try {
        body = JSON.parse(init.body);
      } catch {}
      const call = { kind, url, init, body };
      calls.push(call);
      const n = calls.filter((c) => c.kind === kind).length;
      const r = (routes[kind] || defaults[kind] || (() => ({ status: 404 })))(call, n);
      if (r instanceof Error) throw r;
      return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.json || {} };
    },
  });
  const of = (kind) => calls.filter((c) => c.kind === kind);
  const summary = () => logs.find((l) => l.startsWith("pace: lead "));
  const fallback = () => {
    const line = logs.find((l) => l.startsWith("PACE_LEAD "));
    return line && JSON.parse(line.slice("PACE_LEAD ".length));
  };
  return { calls, logs, sleeps, of, summary, fallback };
}

async function submit(body, opts) {
  let r;
  await withServer(async (port) => {
    r = await post(port, "/api/pace", body, opts);
    await _paceIdle();
  });
  return r;
}

const VALID = {
  firstname: "Jane",
  lastname: "Q Investor",
  email: "Jane@Example.com",
  phone: "(801) 555-0199",
  track: "borrower",
  deal_call: "on",
  page_url: "https://realquickfunds.com/pace/?utm_source=pace",
  referrer: "https://www.skool.com/",
  utm_source: "pace",
  utm_campaign: "morby-call",
  company_website: "",
};

test("/api/pace: Sheet success appends one RAW row in column order; no HubSpot without token", async () => {
  const h = paceHarness();
  const r = await submit(VALID);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, redirect: "/pace/thanks/?first=Jane&track=borrower&deal=1" });

  // Service account token: signed JWT, verifiable with the public key.
  const [tok] = h.of("token");
  const params = new URLSearchParams(tok.init.body);
  assert.equal(params.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const [hdr, claims, sig] = params.get("assertion").split(".");
  assert.deepEqual(JSON.parse(Buffer.from(hdr, "base64url")), { alg: "RS256", typ: "JWT", kid: "kid123" });
  const c = JSON.parse(Buffer.from(claims, "base64url"));
  assert.equal(c.iss, TEST_SA.client_email);
  assert.equal(c.scope, "https://www.googleapis.com/auth/spreadsheets");
  assert.equal(c.aud, "https://oauth2.googleapis.com/token");
  assert.equal(c.exp - c.iat, 3600);
  assert.ok(crypto.verify("RSA-SHA256", Buffer.from(`${hdr}.${claims}`), TEST_PUB, Buffer.from(sig, "base64url")));

  const [app] = h.of("append");
  assert.equal(
    app.url,
    "https://sheets.googleapis.com/v4/spreadsheets/sheet-abc/values/A%3AP:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS&includeValuesInResponse=false",
  );
  assert.equal(app.init.method, "POST");
  assert.equal(app.init.headers.authorization, "Bearer ya29.test");
  const row = app.body.values[0];
  assert.equal(row.length, PACE_SHEET_COLUMNS.length);
  assert.equal(row.length, 16, "A:P only; Q and R stay free for the welcome poller");
  const byCol = Object.fromEntries(PACE_SHEET_COLUMNS.map((k, i) => [k, row[i]]));
  assert.match(byCol.timestamp_mt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.deepEqual({ ...byCol, timestamp_mt: "" }, {
    timestamp_mt: "",
    first_name: "Jane",
    last_name: "Q Investor",
    email: "jane@example.com",
    phone: "(801) 555-0199",
    track: "borrower",
    deal_call_requested: "yes",
    utm_source: "pace",
    utm_medium: "",
    utm_campaign: "morby-call",
    utm_content: "",
    utm_term: "",
    referrer: "https://www.skool.com/",
    page_url: VALID.page_url,
    lead_source: "pace-burner-2026-12-01",
    hubspot_synced: "no",
  });

  assert.equal(h.of("hubspot").length, 0);
  assert.equal(h.of("update").length, 0);
  assert.equal(h.of("gmail").length, 0);
  assert.equal(h.fallback(), undefined);
  assert.equal(h.summary(), "pace: lead sheet=ok hubspot=skipped email=off track=borrower deal_call=true phone=***99");
  assert.ok(h.logs.every((l) => !l.includes("555-0199")));
  assert.equal(maskPhone(VALID.phone), "***99");
});

test("/api/pace: access token is cached across submissions", async () => {
  const h = paceHarness();
  await withServer(async (port) => {
    await post(port, "/api/pace", VALID);
    await post(port, "/api/pace", { ...VALID, email: "b@example.com" });
    await _paceIdle();
  });
  assert.equal(h.of("token").length, 1);
  assert.equal(h.of("append").length, 2);
});

test("/api/pace: Sheet failure falls back to a PACE_LEAD line and still shows thank-you", async () => {
  const h = paceHarness({ routes: { append: () => ({ status: 403 }) } });
  const r = await submit(VALID);
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(h.of("append").length, 1, "403 is not retried");
  const lead = h.fallback();
  assert.ok(lead, "expected a PACE_LEAD fallback line");
  assert.equal(lead.reason, "sheet status 403");
  assert.equal(lead.email, "jane@example.com");
  assert.equal(lead.phone, "(801) 555-0199");
  assert.equal(lead.lead_track, "borrower");
  assert.equal(lead.deal_call_requested, true);
  assert.equal(lead.hubspot_synced, "no");
  assert.equal(lead.referrer, "https://www.skool.com/");
  assert.deepEqual(lead.utm, { utm_source: "pace", utm_campaign: "morby-call" });
  assert.match(h.summary(), /^pace: lead sheet=fail hubspot=skipped email=off .* sheet_reason="sheet status 403"$/);
});

test("/api/pace: Sheet 429/5xx is retried once; success on retry means no fallback", async () => {
  let h = paceHarness({ routes: { append: (c, n) => (n === 1 ? { status: 503 } : { status: 200, json: {} }) } });
  assert.equal((await submit(VALID)).json.ok, true);
  assert.equal(h.of("append").length, 2);
  assert.deepEqual(h.sleeps, [400]);
  assert.equal(h.fallback(), undefined);

  h = paceHarness({ routes: { append: () => ({ status: 429 }) } });
  assert.equal((await submit(VALID)).json.ok, true);
  assert.equal(h.of("append").length, 2, "only one retry");
  assert.equal(h.fallback().reason, "sheet status 429");

  h = paceHarness({ routes: { append: () => new TypeError("fetch failed") } });
  assert.equal((await submit(VALID)).json.ok, true);
  assert.equal(h.of("append").length, 2);
  assert.equal(h.fallback().reason, "fetch failed");
});

test("/api/pace: formula injection is escaped with a leading apostrophe", async () => {
  assert.equal(sheetSafe("=HYPERLINK(\"http://x\")"), "'=HYPERLINK(\"http://x\")");
  assert.equal(sheetSafe("+1 801 555 0199"), "+1 801 555 0199");
  assert.equal(sheetSafe("-2+3"), "'-2+3");
  assert.equal(sheetSafe("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(sheetSafe("Jane"), "Jane");
  assert.equal(sheetSafe("a=b"), "a=b");
  assert.equal(sheetSafe(""), "");

  const h = paceHarness();
  await submit({ ...VALID, firstname: "=IMPORTXML(\"http://evil\",\"//a\")", lastname: "@Smith", phone: "+1 801 555 0199", utm_source: "-cmd" });
  const row = h.of("append")[0].body.values[0];
  assert.equal(row[1], "'=IMPORTXML(\"http://evil\",\"//a\")");
  assert.equal(row[2], "'@Smith");
  assert.equal(row[4], "+1 801 555 0199");
  assert.equal(row[7], "'-cmd");
});

test("/api/pace: missing Sheet env or bad service account JSON falls back without calling Google", async () => {
  for (const [env, reason] of [
    [{}, "no-sheet-config"],
    [{ PACE_SHEET_ID: "sheet-abc" }, "no-sheet-config"],
    [{ GOOGLE_SA_JSON: SHEET_ENV.GOOGLE_SA_JSON }, "no-sheet-config"],
    [{ PACE_SHEET_ID: "sheet-abc", GOOGLE_SA_JSON: "{not json" }, "bad-sa-json"],
    [{ PACE_SHEET_ID: "sheet-abc", GOOGLE_SA_JSON: "{}" }, "bad-sa-json"],
  ]) {
    const h = paceHarness({ env });
    const r = await submit(VALID);
    assert.equal(r.json.ok, true);
    assert.equal(h.calls.length, 0);
    assert.equal(h.fallback().reason, reason);
    assert.ok(h.logs.every((l) => !l.includes("BEGIN PRIVATE KEY")), "never logs the key");
  }
});

test("/api/pace: with HubSpot token, Sheet first then HubSpot, then hubspot_synced=yes written back", async () => {
  const h = paceHarness({ env: { ...SHEET_ENV, HUBSPOT_PACE_TOKEN: "test-token" } });
  const r = await submit(VALID);
  assert.equal(r.json.ok, true);
  assert.deepEqual(h.calls.map((c) => c.kind), ["token", "append", "hubspot", "update"]);
  assert.equal(h.of("append")[0].body.values[0][15], "pending");
  const [hs] = h.of("hubspot");
  assert.equal(hs.url, "https://api.hubapi.com/crm/v3/objects/contacts");
  assert.equal(hs.init.headers.authorization, "Bearer test-token");
  assert.deepEqual(hs.body.properties, {
    firstname: "Jane",
    lastname: "Q Investor",
    email: "jane@example.com",
    phone: "(801) 555-0199",
    lead_source_detail: "pace-burner-2026-12-01",
    lead_track: "borrower",
    deal_call_requested: "true",
    playbook_requested_at: hs.body.properties.playbook_requested_at,
  });
  const [up] = h.of("update");
  assert.equal(up.init.method, "PUT");
  assert.match(up.url, /values\/'RQF%20Leads'!P2\?valueInputOption=RAW$/);
  assert.deepEqual(up.body.values, [["yes"]]);
  assert.equal(h.fallback(), undefined);
  assert.match(h.summary(), /sheet=ok hubspot=yes email=off/);
});

test("/api/pace: HubSpot 409 updates by email; HubSpot failure writes hubspot_synced=no, no fallback", async () => {
  let h = paceHarness({
    env: { ...SHEET_ENV, HUBSPOT_PACE_TOKEN: "t" },
    routes: { hubspot: (c, n) => ({ status: n === 1 ? 409 : 200 }) },
  });
  await submit({ ...VALID, track: "funder", deal_call: "" });
  const hs = h.of("hubspot");
  assert.equal(hs.length, 2);
  assert.equal(hs[1].init.method, "PATCH");
  assert.match(hs[1].url, /contacts\/jane%40example\.com\?idProperty=email$/);
  assert.equal(hs[1].body.properties.deal_call_requested, "false");
  assert.deepEqual(h.of("update")[0].body.values, [["yes"]]);

  h = paceHarness({ env: { ...SHEET_ENV, HUBSPOT_PACE_TOKEN: "t" }, routes: { hubspot: () => ({ status: 500 }) } });
  assert.equal((await submit(VALID)).json.ok, true);
  assert.deepEqual(h.of("update")[0].body.values, [["no"]]);
  assert.equal(h.fallback(), undefined, "Sheet has the lead, so no PACE_LEAD line");
  assert.match(h.summary(), /hubspot=no .*hubspot_reason="hubspot status 500"/);

  // Sheet and HubSpot both down: fallback line records hubspot_synced=no.
  h = paceHarness({
    env: { ...SHEET_ENV, HUBSPOT_PACE_TOKEN: "t" },
    routes: { append: () => ({ status: 500 }), hubspot: () => new TypeError("fetch failed") },
  });
  assert.equal((await submit(VALID)).json.ok, true);
  assert.equal(h.fallback().hubspot_synced, "no");
  assert.equal(h.of("update").length, 0);
});

test("/api/pace: missing email is rejected", async () => {
  const h = paceHarness();
  await withServer(async (port) => {
    const r = await post(port, "/api/pace", { ...VALID, email: "" });
    assert.equal(r.status, 400);
    assert.equal(r.json.ok, false);
    assert.equal(r.json.field, "email");
    const bad = await post(port, "/api/pace", { ...VALID, email: "not-an-email" });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.field, "email");
  });
  assert.equal(h.calls.length, 0);
});

test("/api/pace: first and last name are required; a single name field still works", async () => {
  const h = paceHarness();
  await withServer(async (port) => {
    const noFirst = await post(port, "/api/pace", { ...VALID, firstname: "" });
    assert.equal(noFirst.status, 400);
    assert.equal(noFirst.json.field, "firstname");
    const noLast = await post(port, "/api/pace", { ...VALID, lastname: " ", email: "nolast@example.com" });
    assert.equal(noLast.status, 400);
    assert.equal(noLast.json.field, "lastname");
    const bad = await post(port, "/api/pace", { ...VALID, phone: "12" });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.field, "phone");
    const { firstname, lastname, ...rest } = VALID;
    const single = await post(port, "/api/pace", { ...rest, name: "Sam Lee", email: "single@example.com" });
    assert.equal(single.status, 200);
    await _paceIdle();
  });
  const rows = h.of("append");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].body.values[0][1], "Sam");
  assert.equal(rows[0].body.values[0][2], "Lee");
});

test("/api/pace: missing or invalid track is rejected", async () => {
  const h = paceHarness();
  await withServer(async (port) => {
    const { track, ...noTrack } = VALID;
    const r = await post(port, "/api/pace", noTrack);
    assert.equal(r.status, 400);
    assert.equal(r.json.field, "track");
    const bad = await post(port, "/api/pace", { ...VALID, track: "lender" });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.field, "track");
  });
  assert.equal(h.calls.length, 0);
});

test("/api/pace: intent maps to track and deal_call; invalid intent is rejected", async () => {
  const h = paceHarness();
  await withServer(async (port) => {
    const base = { firstname: "Jane", lastname: "Q Investor", email: "intent@example.com" };
    const borrower = await post(port, "/api/pace", { ...base, email: "borrower@example.com", intent: "borrower" });
    assert.equal(borrower.status, 200);
    assert.equal(borrower.json.redirect, "/pace/thanks/?first=Jane&track=borrower");
    const dealNow = await post(port, "/api/pace", { ...base, email: "dealnow@example.com", intent: "deal_now" });
    assert.equal(dealNow.status, 200);
    assert.equal(dealNow.json.redirect, "/pace/thanks/?first=Jane&track=borrower&deal=1");
    const funder = await post(port, "/api/pace", { ...base, email: "funder@example.com", intent: "funder" });
    assert.equal(funder.status, 200);
    assert.equal(funder.json.redirect, "/pace/thanks/?first=Jane&track=funder");
    const bad = await post(port, "/api/pace", { ...base, intent: "lender" });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.field, "intent");
    // Intent wins over a conflicting legacy track/deal_call payload.
    const override = await post(port, "/api/pace", { ...VALID, email: "override@example.com", intent: "funder", track: "borrower", deal_call: "on" });
    assert.equal(override.status, 200);
    assert.equal(override.json.redirect, "/pace/thanks/?first=Jane&track=funder");
    await _paceIdle();
  });
  const rows = h.of("append");
  assert.equal(rows.length, 4);
  assert.equal(rows[0].body.values[0][5], "borrower");
  assert.equal(rows[0].body.values[0][6], "no");
  assert.equal(rows[1].body.values[0][5], "borrower");
  assert.equal(rows[1].body.values[0][6], "yes");
  assert.equal(rows[2].body.values[0][5], "funder");
  assert.equal(rows[2].body.values[0][6], "no");
  assert.equal(rows[3].body.values[0][5], "funder");
  assert.equal(rows[3].body.values[0][6], "no");
});

test("/api/pace: honeypot submissions get a fake success and nothing is written or sent", async () => {
  const h = paceHarness({ env: { ...SHEET_ENV, HUBSPOT_PACE_TOKEN: "t", PACE_EMAIL_ENABLED: "true", ...GMAIL_ENV } });
  const r = await submit({ ...VALID, company_website: "http://spam.example" });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(h.calls.length, 0);
  assert.equal(h.logs.length, 0);
});

test("/api/pace: the retired instant email never sends, even with PACE_EMAIL_ENABLED=true", async () => {
  for (const flag of [undefined, "true"]) {
    const env = { ...SHEET_ENV, ...GMAIL_ENV, PACE_WELCOME_ENABLED: "true" };
    if (flag !== undefined) env.PACE_EMAIL_ENABLED = flag;
    const h = paceHarness({ env });
    const r = await submit(VALID);
    assert.equal(r.json.ok, true);
    assert.equal(h.of("gmail").length, 0, `flag ${JSON.stringify(flag)}`);
    assert.equal(h.of("token").length, 1, "only the Sheet service account token");
    assert.equal(h.summary(), "pace: lead sheet=ok hubspot=skipped email=off track=borrower deal_call=true phone=***99");
  }
});

test("pace google helpers: lastCellOf and the JWT shape", () => {
  assert.equal(lastCellOf("'RQF Leads'!A7:P7"), "'RQF Leads'!P7");
  assert.equal(lastCellOf("Sheet1!A7"), "Sheet1!A7");
  assert.equal(serviceAccountJwt(TEST_SA, "s", 1000).split(".").length, 3);
});

test("/api/pace: no-JS form post redirects; GET is 405; rate limit returns 429", async () => {
  paceHarness();
  await withServer(async (port) => {
    const ok = await post(port, "/api/pace", { ...VALID, deal_call: "" }, { json: false });
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.location, "/pace/thanks/?first=Jane&track=borrower");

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
    await _paceIdle();
  });

  paceHarness();
  await withServer(async (port) => {
    const headers = { "x-forwarded-for": "203.0.113.9" };
    const statuses = [];
    for (let i = 0; i < 9; i++) statuses.push((await post(port, "/api/pace", VALID, { headers })).status);
    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200, 200, 200, 429]);
    const other = await post(port, "/api/pace", VALID, { headers: { "x-forwarded-for": "198.51.100.4" } });
    assert.equal(other.status, 200);
    await _paceIdle();
  });
});
