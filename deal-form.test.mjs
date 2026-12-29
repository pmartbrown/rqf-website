import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
await import("./assets/deal-money.js");
const { parseMoney, formatMoneyInput, dealMinimum, DEFAULT_DEAL_MINIMUMS } = globalThis;
const ROOT = path.dirname(fileURLToPath(import.meta.url));

const MAGNOLIA = {
  purchase: ["$610,000", "610000", "610,000", "610K", "610 000", "$ 610 000", "610.000"],
  seller: ["$183,000", "183000", "183K"],
  requested: ["$175,000", "175000", "175K", "175 000"],
};

test("parseMoney accepts the ways borrowers type Magnolia-like amounts", () => {
  for (const raw of MAGNOLIA.purchase) assert.equal(parseMoney(raw), 610000, raw);
  for (const raw of MAGNOLIA.seller) assert.equal(parseMoney(raw), 183000, raw);
  for (const raw of MAGNOLIA.requested) assert.equal(parseMoney(raw), 175000, raw);
  assert.equal(parseMoney("$610,000"), 610000);
  assert.equal(parseMoney("610K"), 610000);
  assert.equal(parseMoney("1.5M"), 1500000);
  assert.equal(parseMoney("175.50"), 175.5);
});

test("parseMoney rejects empty and non-numeric junk", () => {
  for (const raw of ["", "   ", "abc", "$", "K", "12K3", "--5"]) {
    assert.equal(Number.isNaN(parseMoney(raw)), true, raw);
  }
});

test("formatMoneyInput writes en-US thousands for parsed values", () => {
  assert.equal(formatMoneyInput("$610,000"), "610,000");
  assert.equal(formatMoneyInput("610K"), "610,000");
  assert.equal(formatMoneyInput("175 000"), "175,000");
});

test("deal minimums apply to the requested amount for each product", () => {
  assert.equal(dealMinimum("STACK"), 10000);
  assert.equal(dealMinimum("ECHO"), 10000);
  assert.equal(dealMinimum("DC"), 10000);
  assert.equal(dealMinimum("EMD"), 3000);
  assert.equal(dealMinimum("HARDMONEY"), 50000);
  assert.equal(dealMinimum("STACK", { STACK: { threshold_amount: 10000 } }), 10000);
  assert.equal(parseMoney("175K") >= DEFAULT_DEAL_MINIMUMS.STACK, true);
  assert.equal(parseMoney("175") >= DEFAULT_DEAL_MINIMUMS.STACK, false);
});

function htmlFilesWithForm() {
  const out = [];
  function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      if (name === "node_modules" || name === ".git" || name === "src") continue;
      const fp = path.join(dir, name);
      const st = fs.statSync(fp);
      if (st.isDirectory()) walk(fp);
      else if (name === "index.html") {
        const html = fs.readFileSync(fp, "utf8");
        if (html.includes("function collect(t)")) out.push(fp);
      }
    }
  }
  walk(ROOT);
  return out;
}

test("every funding form parses currency before validation and sending", () => {
  const files = htmlFilesWithForm();
  assert.ok(files.length >= 20, "expected the shared funding form on product pages");
  for (const fp of files) {
    const html = fs.readFileSync(fp, "utf8");
    const rel = path.relative(ROOT, fp);
    assert.match(html, /deal-money\.js/, rel + " loads deal-money.js");
    assert.match(html, /parseMoney\(/, rel + " uses parseMoney");
    assert.doesNotMatch(html, /data-money'\)==='1'\)v=v\.replace\(\/,\/g,''\)/, rel + " still only strips commas");
    assert.match(html, /dealMinimum\(/, rel + " checks the product minimum on the parsed requested amount");
    assert.match(html, /STACK/, rel);
  }
});

test("funding form buttons do not use the word Submit", () => {
  const files = htmlFilesWithForm();
  for (const fp of files) {
    const html = fs.readFileSync(fp, "utf8");
    const rel = path.relative(ROOT, fp);
    const btn = html.match(/id="subBtn"[\s\S]{0,280}/);
    assert.ok(btn, rel + " missing send button");
    assert.doesNotMatch(btn[0], /'Submit|>Submit|Submit —|Submit this deal/, rel + " send button still says Submit");
    assert.doesNotMatch(html, /Submitting/, rel + " busy state still says Submitting");
    assert.doesNotMatch(html, />Submit this deal</, rel + " calculator button still says Submit this deal");
  }
});

test("apply page Stack fields are the Magnolia deal fields", () => {
  const html = fs.readFileSync(path.join(ROOT, "apply/index.html"), "utf8");
  assert.match(html, /purchase_price/);
  assert.match(html, /seller_financed_amount/);
  assert.match(html, /requested_amount/);
  assert.match(html, /morby:'STACK'/);
});
