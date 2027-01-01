// Tests for the "Large money flows" strip (site/strip.js, #29). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripHtml, renderStrip, STRIP_UNAVAILABLE } from "../site/strip.js";

const read = (p) => readFile(new URL(p, import.meta.url), "utf8");
// the plain words of each fund line, without its name (#76)
const lineWords = (html) => [...html.matchAll(/<li[^>]*><b>[^<]*<\/b>([\s\S]*?)<\/li>/g)]
  .map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/[↗():,]|\.(?=\s|$)/g, " ").toLowerCase().split(/\s+/).filter(Boolean));

const NOW = Date.parse("2026-11-05T06:00:00Z");
const rules = { outflow: 0.15, bigRedemption: 0.1, inflow: 0.2 };
const base = { status: "full", flagsChecked: true, since: null, asOf: "2026-11-04", updatedAt: "2026-11-05T04:40:00Z", in30: 0, out30: 0, net7: 0, net30: 0, maxOut30: 0 };
const fund = (slug, name, flows) => ({ slug, name, flows: { ...base, ...flows } });
const buidl = fund("buidl", "BlackRock BUIDL", { net30: -30.8e6, maxOut30: 21.5e6, maxOutDay: "2026-10-21", flags: [{ kind: "outflow", share: 0.18 }, { kind: "big-redemption", share: 0.12 }] });
const usyc = fund("usyc", "Hashnote USYC", { net30: -3e6, maxOut30: 19.4e6, maxOutDay: "2026-10-09", flags: [{ kind: "big-redemption", share: 0.49 }] });
const ondo = fund("ondo", "Ondo", { status: "partial", since: "2026-10-20", net30: 83.9e6, flags: [{ kind: "inflow", share: 0.25 }] });
const quiet = fund("quiet", "Quiet Fund", { net30: 1e6 });
const untracked = { slug: "huma", name: "Huma", flows: { status: "untracked", reason: "chain" } };
const data = (main, lanes = {}, flowsCard = true) => ({ config: { flowsCard, flagRules: rules }, mainStage: main, secondaryLanes: lanes });

test("off while the switch is off", () => {
  assert.equal(stripHtml(data([buidl], {}, false), NOW), "");
});

test("one line per flagged fund with all its flags, largest net outflow first, inflow last", () => {
  const html = stripHtml(data([ondo, usyc, quiet, buidl], { equity: [untracked] }), NOW);
  const order = [...html.matchAll(/<li[^>]*><b>([^<]+)<\/b>/g)].map((m) => m[1]);
  assert.deepEqual(order, ["BlackRock BUIDL", "Hashnote USYC", "Ondo"]);
  const buidlLine = html.slice(html.indexOf("BlackRock BUIDL"), html.indexOf("Hashnote USYC"));
  assert.match(buidlLine, /fl-flag-outflow">Outflow<.*fl-flag-big-redemption">Big redemption</s);
  // the share's words once per line; a second flag gives only its number (#76)
  assert.ok(buidlLine.includes("$30.8M net outflow in 30 days (18% of its tokens on Ethereum at the start). Biggest: $21.5M on 21 Oct (12%)."), buidlLine);
  assert.ok(html.includes("Biggest: $19.4M on 9 Oct (49% of its tokens on Ethereum at the start)."), "a lone Big redemption names what its share is of");
  assert.ok(html.includes("$83.9M net inflow since 20 Oct (25% of its tokens on Ethereum at the start)."));
  assert.equal((html.match(/<b>BlackRock BUIDL<\/b>/g) || []).length, 1, "a fund with two flags appears once");
});

test("its own section heading names the period and end date; the rule sits under the lines, the counts on the methodology page (#76)", () => {
  const html = stripHtml(data([buidl, quiet], { equity: [untracked] }), NOW);
  assert.match(html, /^<div class="section-head"><h2>Large money flows<\/h2><span class="label">last 30 days to 4 Nov<\/span><\/div><div class="fl-strip fl-strip-loud">/);
  assert.match(html, /<p class="fl-strip-rule">A fund is flagged when net redemptions reach 15% of its tokens on Ethereum at the start of the 30 days, one redemption reaches 10%, or net mints reach 20%\. <a href="methodology\.html#flows">How money flows work<\/a><\/p>/);
  assert.doesNotMatch(html, /checked|not tracked|checkable/, "the counts moved to the methodology");
  assert.doesNotMatch(html, /unusual|exit/i);
});

test("no phrase repeats within one line: every pair of words shows once (#76)", () => {
  const over = fund("v", "Over Fund", { net30: -8e6, maxOut30: 9e6, maxOutDay: "2026-10-30", flags: [{ kind: "outflow", share: 0.4 }, { kind: "big-redemption", share: 1.6 }] });
  const inBig = fund("i", "In Fund", { status: "partial", since: "2026-10-20", net30: 9e6, maxOut30: 2e6, maxOutDay: "2026-10-21", flags: [{ kind: "big-redemption", share: 0.12 }, { kind: "inflow", share: 0.3 }] });
  const lines = lineWords(stripHtml(data([buidl, usyc, ondo, over, inBig]), NOW));
  assert.equal(lines.length, 5);
  for (const words of lines) {
    const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`);
    assert.equal(new Set(pairs).size, pairs.length, words.join(" "));
  }
});

test("a missing share or day leaves that part out: never a guess, never Invalid Date (#76)", () => {
  const gaps = fund("g", "Gap Fund", { net30: -9e6, maxOut30: 5e6, maxOutDay: null, flags: [{ kind: "outflow", share: null }, { kind: "big-redemption", share: 0.2 }] });
  const html = stripHtml(data([gaps]), NOW);
  assert.ok(html.includes("$9.0M net outflow in 30 days. Biggest: $5.0M (20% of its tokens on Ethereum at the start)."), html);
  assert.doesNotMatch(html, /Invalid|NaN|more than all|[^\d]0%/);
  // a partial window with no start day: no period, never "in 30 days"
  const noSince = fund("n", "No Since", { status: "partial", since: null, net30: 9e6, flags: [{ kind: "inflow", share: 0.3 }] });
  assert.ok(stripHtml(data([noSince]), NOW).includes("$9.0M net inflow (30% of its tokens on Ethereum at the start)."));
});

test("no flags: one quiet line, without the orange border", () => {
  const html = stripHtml(data([quiet]), NOW);
  assert.match(html, /No large money flows in the last 30 days\./);
  assert.doesNotMatch(html, /fl-strip-loud|<li/);
});

test("stale: As of <date> in the header and the lines dimmed (by the build's mark or the viewer's clock)", () => {
  const marked = stripHtml(data([{ ...buidl, flows: { ...buidl.flows, stale: true } }]), NOW);
  assert.match(marked, /class="fl-strip fl-strip-loud is-stale"/);
  assert.match(marked, /<li class="is-stale"><b>BlackRock BUIDL/);
  // the date once: "last 30 days as of 4 Nov", not "to 4 Nov" and then "As of 4 Nov" (#76)
  assert.match(marked, /<span class="label">last 30 days <span class="fl-asof">As of 4 Nov<\/span><\/span>/);
  assert.doesNotMatch(marked, /to 4 Nov/);
  assert.match(stripHtml(data([buidl]), Date.parse("2026-11-09T06:00:00Z")), /is-stale/);
  assert.doesNotMatch(stripHtml(data([buidl]), NOW), /is-stale|As of/);
});

test("unreadable data: says so under its heading and shows no flags", () => {
  const down = { slug: "buidl", name: "BlackRock BUIDL", flows: { status: "unavailable" } };
  const html = stripHtml(data([down, untracked]), NOW);
  assert.equal(html, STRIP_UNAVAILABLE);
  assert.match(html, /<h2>Large money flows<\/h2>[\s\S]*Money flows unavailable right now\./);
  assert.doesNotMatch(html, /<li|fl-flag/);
});

test("nothing tracked at all: no strip", () => {
  assert.equal(stripHtml(data([untracked]), NOW), "");
});

test("fund names are escaped", () => {
  const evil = fund("x", "<img src=x>", { net30: -5e6, flags: [{ kind: "outflow", share: 0.5 }] });
  assert.doesNotMatch(stripHtml(data([evil]), NOW), /<img src=x>/);
});

// ── only what was checked (#29 review) ──
test("nothing checkable yet (all collecting, no price, or no fresh supply): never 'no large money flows'", () => {
  const collecting = { slug: "a", name: "A", flows: { status: "collecting", since: "2026-11-01", asOf: "2026-11-04" } };
  const noSupply = fund("b", "B", { flagsChecked: undefined });
  const noPrice = fund("c", "C", { noPrice: true, flagsChecked: undefined });
  const html = stripHtml(data([collecting, noSupply, noPrice]), NOW);
  assert.match(html, /No fund has enough data to check yet\./);
  assert.doesNotMatch(html, /No large money flows/);
  const unread = { slug: "d", name: "D", flows: { status: "collecting", since: null } };
  assert.doesNotMatch(stripHtml(data([unread]), NOW), /No large money flows|last 30 days to/);
});

test("mixed: one fund unavailable among checked ones does not stop the quiet line", () => {
  const down = { slug: "x", name: "X", flows: { status: "unavailable" } };
  const html = stripHtml(data([quiet, down]), NOW);
  assert.match(html, /No large money flows in the last 30 days\./);
});

test("the header date is the oldest among checked funds; each line dims on its own date", () => {
  const older = fund("o", "Old Fund", { asOf: "2026-11-01", updatedAt: "2026-11-02T04:40:00Z", net30: -9e6, flags: [{ kind: "outflow", share: 0.2 }] });
  const html = stripHtml(data([buidl, older]), NOW);
  assert.match(html, /last 30 days <span class="fl-asof">As of 1 Nov<\/span>/);
  assert.match(html, /<li class="is-stale"><b>Old Fund/);
  assert.match(html, /<li><b>BlackRock BUIDL/);
});

test("a partial window says since when; a stale quiet strip is dimmed", () => {
  const partial = fund("p", "P", { status: "partial", since: "2026-10-28" });
  assert.match(stripHtml(data([partial, quiet]), NOW), /No large money flows since 28 Oct\./);
  assert.match(stripHtml(data([quiet]), Date.parse("2026-11-09T06:00:00Z")), /class="fl-strip is-stale"/);
});

// ── the box's place on the page (#76) ──
test("the box is its own section above the Trust Filter; that heading sits right over the chips, the hint and the table", async () => {
  const html = await read("../site/index.html");
  const table = html.match(/<section id="table-section">([\s\S]*?)<\/section>/)[1];
  assert.match(table, /^\s*<div class="section-head">\s*<h2>Trust Filter<\/h2>\s*<span class="label">[^<]*<\/span>\s*<\/div>\s*<div id="table-filters"/);
  assert.doesNotMatch(table, /flows-strip/);
  assert.match(html, /<section id="flows-strip" hidden><\/section>\s*<section id="table-section">/);
  assert.ok(html.indexOf('id="scatter-section"') < html.indexOf('id="flows-strip"'), "under the chart");
});

test("switch off: the whole section hides, heading and all; a broken record still shows the unavailable line under its heading", async () => {
  const el = { innerHTML: "x", hidden: false };
  renderStrip(el, data([buidl], {}, false), NOW);
  assert.equal(el.innerHTML, "");
  assert.equal(el.hidden, true);
  renderStrip(el, data([buidl]), NOW);
  assert.equal(el.hidden, false);
  assert.match(el.innerHTML, /^<div class="section-head"><h2>Large money flows<\/h2>/);
  const app = await read("../site/app.js");
  assert.match(app, /import \{ renderStrip, STRIP_UNAVAILABLE \} from "\.\/strip\.js";/);
  assert.match(app, /catch \(e\) \{[^}]*el\.innerHTML = STRIP_UNAVAILABLE; el\.hidden = !state\.data\?\.config\?\.flowsCard; \}/);
});

test("the box styles: the date label is warn-coloured when old, and no rule is left for the old in-box head", async () => {
  const css = await read("../site/styles.css");
  assert.match(css, /#flows-strip \.fl-asof \{ color: var\(--warn\);/);
  assert.doesNotMatch(css, /\.fl-strip-head|\.fl-strip-when/);
});
