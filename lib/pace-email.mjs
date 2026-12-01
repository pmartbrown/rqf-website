/**
 * Instant confirmation email for /api/pace signups, sent FROM
 * paul@realquickfunds.com through the Gmail API (users.messages.send) with an
 * OAuth refresh token. OFF unless PACE_EMAIL_ENABLED is exactly "true".
 *
 * Copy is Step 1 of each track in Lila's emails.md (inputs/2026-12-01-pace),
 * with the links filled in. Deviations from her draft, for Paul to approve:
 * - The P.S. offers both booking links (Paul and Justin), not one.
 * - The signature leaves out Paul's phone number (house rule).
 * - [FUNDING HUB VIP START HERE] uses the Funding Hub about page.
 * - After the live call ends, the "tonight" call lines are left out.
 */
import { refreshTokenAccess, forgetToken } from "./pace-google.mjs";

export const PACE_LINKS = {
  pdf: "https://realquickfunds.com/pace/transactional-funding-playbook.pdf",
  call: "https://meet.google.com/utv-sqhb-rbj",
  ics: "https://realquickfunds.com/pace/live-call.ics",
  bookPaul: "https://meetings-na2.hubspot.com/admin3005",
  bookJustin: "https://meetings-na2.hubspot.com/justin-pilakka",
  calculators: "https://realquickfunds.com/calculators/",
  fundingHub: "https://www.skool.com/fundinghub/about",
  fundingHubVip: "https://www.skool.com/fundinghub/about",
};
export const PACE_EMAIL_FROM = "Paul Brown <paul@realquickfunds.com>";
export const PACE_CALL_END = Date.parse("2026-12-02T02:00:00Z"); // Tue Dec 1, 7:00 PM MT
const GMAIL_SEND = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

const SIGNATURE = ["Thanks,\nPaul", "Paul Brown\nFounder, Real Quick Funds\npaul@realquickfunds.com\nrealquickfunds.com"];

/** Returns { subject, preview, text, html } for a lead. */
export function renderPaceEmail({ firstname, lead_track, deal_call_requested }, now = Date.now()) {
  const L = PACE_LINKS;
  const name = String(firstname || "").trim() || "there";
  const callLive = now < PACE_CALL_END;
  const callPara =
    "Your second gift is tonight. We're going live on the Morby method at 6:00 PM MT (8:00 PM ET, 5:00 PM PT). " +
    `Join here: ${L.call}`;
  const p = [`Hi ${name},`, `Here's your copy of the Transactional Funding Playbook: ${L.pdf}`];

  if (lead_track === "funder") {
    p.push(
      "You don't need to own a single property to get paid on a real estate deal. You just need to know someone whose deal needs funding.",
      "This year we've paid out $83K in referral fees to our small group of referral partners. When a deal they bring us funds, we split the actual profits 50/50. On one Morby method deal out of Utah County, that was $4,265 to the funding partner who brought it in.",
    );
    if (callLive) p.push(callPara);
    p.push(
      (callLive ? "That's one of our regular live calls. " : "") +
        `Every week we get on calls in the Funding Hub and break down real deals: what came in, how we structured it and what everyone made. It's free to join: ${L.fundingHub}`,
      `For funding partners who want a real pipeline, Funding Hub VIP gives you your own white label funding website under your brand, with nurture campaigns already built and following up on your leads. You bring the traffic, the system does the chasing and we handle the funding. Start here: ${L.fundingHubVip}`,
    );
  } else {
    p.push(
      "Most deals don't die from bad numbers. They die waiting on cash. This playbook shows you exactly how we fund the four deals that stall the most: EMD, double closes, Morby method deals and echo deals.",
    );
    if (callLive) p.push(callPara);
    p.push(
      "When you have a deal, submit it at realquickfunds.com. The form takes about two minutes, there's no credit pull on transactional funding and most deals get written terms the same day.",
      `Not sure it pencils yet? Run it through our free calculators first: ${L.calculators} The Stack Method and Echo calculators show you whether the deal works before you talk to anyone.`,
      "We've reviewed 1,000+ deals in the last 12 months, and funding is available nationwide, depending on the state and the deal. We'd love for yours to be next.",
    );
  }
  if (deal_call_requested) {
    p.push(
      "P.S. You said you have a deal that needs escrow protected or transactional funding, or you know someone who does. Let's talk about it. " +
        `Grab a time with Paul: ${L.bookPaul} or with Justin: ${L.bookJustin} Someone from our team will also reach out today.`,
    );
  }
  p.push(...SIGNATURE);

  const subject = "Your Transactional Funding Playbook is here";
  const preview = callLive ? "Plus your seat on tonight's live Morby method call" : "";
  const text = p.join("\n\n") + "\n";
  const html =
    '<!doctype html><html><body style="margin:0;padding:0">' +
    (preview
      ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preview)}</div>`
      : "") +
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;max-width:600px;padding:16px">' +
    p.map((para) => `<p style="margin:0 0 14px">${linkify(esc(para)).replace(/\n/g, "<br>")}</p>`).join("") +
    "</div></body></html>";
  return { subject, preview, text, html };
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function linkify(escaped) {
  return escaped.replace(/https:\/\/[^\s<]+[^\s<.,)]/g, (u) => `<a href="${u}" style="color:#c46f00">${u}</a>`);
}

function headerValue(s) {
  const clean = String(s).replace(/[\r\n]+/g, " ");
  return /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${Buffer.from(clean).toString("base64")}?=`;
}

function b64lines(s) {
  return Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
}

/** Builds the RFC 2822 message (multipart/alternative: text + HTML). */
export function buildMime({ to, from = PACE_EMAIL_FROM, subject, text, html }, boundary = "pace_" + Date.now().toString(36)) {
  if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(to)) throw new Error("bad-recipient");
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${headerValue(subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64lines(text),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64lines(html),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

/**
 * Sends the confirmation email if enabled. Never throws.
 * Returns "off" (disabled), "yes" (sent) or "no" (enabled but failed), plus a reason.
 */
export async function sendPaceEmail({ fetch: fetchFn, env }, lead) {
  if (env.PACE_EMAIL_ENABLED !== "true") return { email_sent: "off" };
  const creds = {
    clientId: env.GMAIL_CLIENT_ID,
    clientSecret: env.GMAIL_CLIENT_SECRET,
    refreshToken: env.GMAIL_REFRESH_TOKEN,
  };
  if (!creds.clientId || !creds.clientSecret || !creds.refreshToken) {
    return { email_sent: "no", email_reason: "no-gmail-config" };
  }
  try {
    const mail = renderPaceEmail(lead);
    const raw = Buffer.from(buildMime({ to: lead.email, ...mail })).toString("base64url");
    const token = await refreshTokenAccess(fetchFn, creds);
    const res = await fetchFn(GMAIL_SEND, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(10000),
    });
    if (res.status === 401) forgetToken(`rt:${creds.clientId}`);
    if (!res.ok) return { email_sent: "no", email_reason: `gmail status ${res.status}` };
    return { email_sent: "yes" };
  } catch (err) {
    return { email_sent: "no", email_reason: err.name === "TimeoutError" ? "gmail-timeout" : err.message };
  }
}
