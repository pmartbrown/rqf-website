#!/usr/bin/env node
/**
 * Dry run for the delayed welcome poller. No network, no Sheet, no Gmail.
 *
 *   node scripts/pace-welcome-dry-run.mjs <csv-path> [--from "YYYY-MM-DD HH:MM:SS"] [--now <ISO time>] [--out <dir>]
 *
 * Reads a local CSV in the leads Sheet format (header row + columns A to R),
 * prints for each row "row N, would send track/deal/age" or the skip reason,
 * and renders one sample of each email variant (track x deal P.S. x call block)
 * as .txt and .html into --out (default ./pace-welcome-samples).
 * --from defaults to PACE_WELCOME_FROM_MT; --now defaults to the current time.
 * Use fake data only; never point this at a real lead export.
 */
import fs from "node:fs";
import path from "node:path";
import { parseMt, planWelcome } from "../lib/pace-welcome.mjs";
import { PACE_WELCOME_CALL_SWITCH, renderWelcome } from "../lib/pace-welcome-email.mjs";

/** Minimal RFC 4180 CSV parser (quotes, doubled quotes, CRLF). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
}

const csvPath = process.argv[2];
if (!csvPath || csvPath.startsWith("--")) {
  console.error('usage: node scripts/pace-welcome-dry-run.mjs <csv-path> [--from "YYYY-MM-DD HH:MM:SS"] [--now ISO] [--out dir]');
  process.exit(2);
}
const from = arg("--from", process.env.PACE_WELCOME_FROM_MT);
const cutoverMs = parseMt(from);
if (Number.isNaN(cutoverMs)) {
  console.log("welcome: off reason=no-cutover");
  process.exit(1);
}
const now = arg("--now") ? Date.parse(arg("--now")) : Date.now();
if (Number.isNaN(now)) {
  console.error("bad --now");
  process.exit(2);
}

const values = parseCsv(fs.readFileSync(csvPath, "utf8"));
for (const p of planWelcome(values, { now, cutoverMs })) {
  console.log(
    p.action === "send"
      ? `row ${p.rowNumber}, would send ${p.track}/${p.deal ? "yes" : "no"}/${p.ageSec}s`
      : `row ${p.rowNumber}, skip ${p.reason}`,
  );
}

const out = arg("--out", "pace-welcome-samples");
fs.mkdirSync(out, { recursive: true });
for (const track of ["borrower", "funder"]) {
  for (const deal of [false, true]) {
    for (const [block, at] of [["tonight", PACE_WELCOME_CALL_SWITCH - 1], ["evergreen", PACE_WELCOME_CALL_SWITCH]]) {
      const m = renderWelcome({ firstName: "Sample", track, deal }, at);
      const base = path.join(out, `${track}-${deal ? "deal" : "nodeal"}-${block}`);
      fs.writeFileSync(`${base}.txt`, `Subject: ${m.subject}\nPreview: ${m.preview}\n\n${m.text}`);
      fs.writeFileSync(`${base}.html`, m.html);
    }
  }
}
console.log(`samples: 8 variants written to ${out}`);
