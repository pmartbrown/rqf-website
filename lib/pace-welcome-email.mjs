/**
 * Welcome email for /pace signups, sent by the delayed poller in
 * lib/pace-welcome.mjs FROM connor@realquickfunds.com.
 *
 * Copy is Paul's approved emails-v2.md (lila-jobs inputs/2026-12-01-aa-pace-welcome-1-build),
 * sections A (borrower), B (funder) and C (deal P.S.), with the drafting notes and
 * HTML comments left out. Plain code: no AI runs per send.
 *
 * The call block is picked by SEND time: before PACE_WELCOME_CALL_SWITCH the
 * tonight-only block (Meet link + .ics), at or after it the evergreen block.
 */

export const PACE_WELCOME_CALL_SWITCH = Date.parse("2026-12-02T02:00:00Z"); // Tue Dec 1, 2026, 7:00 PM MT
export const PACE_WELCOME_FROM_ADDRESS = "connor@realquickfunds.com";
export const PACE_WELCOME_FROM_NAME = "Connor, Real Quick Funds";
export const PACE_WELCOME_SUBJECT = "Your Transactional Funding Playbook is here";
const FUNDER_BOLD = "we split our profit 50/50 with you";

const PDF = "https://realquickfunds.com/pace/transactional-funding-playbook.pdf?v=5";
const SUBMIT =
  "When you have a deal, submit it through your white label site, or https://realquickfunds.com if you don't have one. " +
  "The form takes about two minutes. There's no credit pull on transactional funding, and most complete transactional " +
  "funding submissions get written terms the same day, or within business hours of the submission.";
const REVIEWED =
  "1,000+ deals reviewed in the last 12 months. Funding available nationwide, depending on the state and the deal.";

const CALL_TONIGHT = [
  "Your second gift is tonight. We're going live on the Morby method on Tuesday, Dec 1 at 6 PM MT (8 PM ET, 5 PM PT). Join here:\nhttps://meet.google.com/utv-sqhb-rbj",
  "Add it to your calendar:\nhttps://realquickfunds.com/pace/live-call.ics",
];
const CALL_EVERGREEN = [
  "Your second gift: free live Funding Hub calls. We go live most Tuesdays and Thursdays to break down funding real deals. See upcoming calls and join from the calendar:\nhttps://www.skool.com/fundinghub/calendar",
];

const PREVIEW = {
  borrower: { tonight: "Plus your seat on tonight's live Morby method call", evergreen: "Plus our upcoming live funding calls" },
  funder: {
    tonight: "Tonight's call link is inside, plus how referral partners get paid",
    evergreen: "Upcoming live funding calls, plus how referral partners get paid",
  },
};

const DEAL_PS =
  "P.S. You said you have a deal that needs escrow protected or transactional funding, or you know someone who does. " +
  "The fastest next step is to submit it through your white label site, or https://realquickfunds.com if you don't have one. " +
  "The form takes about two minutes, and most complete transactional funding submissions get written terms the same day, " +
  "or within business hours of the submission.";

const SIGNATURE = [
  "Thanks,",
  "Connor",
  "Real Quick Funds\nconnor@realquickfunds.com\nrealquickfunds.com",
  "Pace Morby and Morby Method are associated with Pace Morby. Real Quick Funds is not affiliated with, sponsored by, or endorsed by Pace Morby or his companies.",
  "Business purpose funding for investment property only. We do not provide consumer funding.",
];

/**
 * Returns { subject, preview, text, html, block } for one Sheet row.
 * track: "borrower" | "funder"; deal: boolean; now: send time (ms).
 */
export function renderWelcome({ firstName, track, deal }, now = Date.now()) {
  if (track !== "borrower" && track !== "funder") throw new Error("bad-track");
  const name = String(firstName ?? "").trim() || "there";
  const block = now < PACE_WELCOME_CALL_SWITCH ? "tonight" : "evergreen";
  const call = block === "tonight" ? CALL_TONIGHT : CALL_EVERGREEN;
  const p = [`Hi ${name},`, `Here's your Transactional Funding Playbook:\n${PDF}`];

  if (track === "borrower") {
    p.push(
      "It walks through the four ways we fund deals that stall on cash: EMD, stack, double close and echo. We wire title, never a person.",
      ...call,
      SUBMIT,
      "Not sure it pencils yet? Use the calculator to analyze your own deals:",
      "Stack Method Calculator: https://realquickfunds.com/calculators/stack",
      "Echo Calculator: https://realquickfunds.com/calculators/echo",
      REVIEWED,
    );
  } else {
    p.push(
      "You don't have to own a single property to get paid on a real estate deal. You just have to know someone whose deal needs funding.",
      `We pay out referral fees to our referral partners on funded deals. When a deal you bring us funds, ${FUNDER_BOLD} as a referral partner.`,
      "The Playbook covers the four deal types we fund: EMD, stack, double close and echo. We wire title, never a person.",
      ...call,
      SUBMIT.replace("When you have a deal, submit it", "Submit a deal"),
      "Want a real pipeline? Funding Hub VIP members start with a white label funding site under their own brand. You bring the deals, and we handle the funding. In the Funding Hub we also break down real deals, with names and addresses removed:\nhttps://www.skool.com/fundinghub",
      REVIEWED,
    );
  }
  if (deal) p.push(DEAL_PS);
  p.push(...SIGNATURE);

  const preview = PREVIEW[track][block];
  const text = p.join("\n\n") + "\n";
  const htmlParas = p.map((para) => {
    let h = linkify(esc(para));
    if (track === "funder") h = h.replace(FUNDER_BOLD, `<strong>${FUNDER_BOLD}</strong>`);
    return `<p style="margin:0 0 14px">${h.replace(/\n/g, "<br>")}</p>`;
  });
  const html =
    '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:0">' +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preview)}</div>` +
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;max-width:600px;padding:16px">' +
    htmlParas.join("") +
    "</div></body></html>";
  return { subject: PACE_WELCOME_SUBJECT, preview, text, html, block };
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const A = (href, label) => `<a href="${href}" style="color:#c46f00">${label}</a>`;

/** Runs on escaped text: URLs, Connor's address and the bare domain become links. */
function linkify(escaped) {
  return escaped.replace(
    /(https:\/\/[^\s<]+[^\s<.,)])|(connor@realquickfunds\.com)|(\brealquickfunds\.com\b)/g,
    (m, url, mail) => (url ? A(url, url) : mail ? A(`mailto:${mail}`, mail) : A("https://realquickfunds.com", m)),
  );
}

/** Header-safe display name + address: quoted when ASCII, RFC 2047 otherwise. */
export function formatAddress(name, address) {
  const clean = String(name).replace(/[\r\n]+/g, " ");
  const display = /^[\x20-\x7e]*$/.test(clean)
    ? `"${clean.replace(/(["\\])/g, "\\$1")}"`
    : `=?UTF-8?B?${Buffer.from(clean).toString("base64")}?=`;
  return `${display} <${address}>`;
}

export const PACE_WELCOME_FROM = formatAddress(PACE_WELCOME_FROM_NAME, PACE_WELCOME_FROM_ADDRESS);

const EMAIL_RE = /^[^\s@<>,;"()\\]+@[^\s@<>,;"()\\]+\.[^\s@<>,;"()\\]+$/;
export function isValidRecipient(email) {
  return EMAIL_RE.test(String(email || "")) && String(email).length <= 254;
}

function b64lines(s) {
  return Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
}

export const PACE_WELCOME_KEY_HEADER = "X-RQF-Welcome-Key";

/**
 * RFC 2822 message, multipart/alternative (text + HTML), one To, no Cc/Bcc.
 * `key` (hex) goes in the X-RQF-Welcome-Key header so the poller can find
 * this exact row's email in connor@'s Sent folder before any resend.
 */
export function buildWelcomeMime({ to, subject, text, html, key }, boundary = "pacew_" + Date.now().toString(36)) {
  if (!isValidRecipient(to)) throw new Error("bad-recipient");
  if (key !== undefined && !/^[0-9a-f]{8,64}$/.test(key)) throw new Error("bad-key");
  return [
    `From: ${PACE_WELCOME_FROM}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    ...(key ? [`${PACE_WELCOME_KEY_HEADER}: ${key}`] : []),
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
