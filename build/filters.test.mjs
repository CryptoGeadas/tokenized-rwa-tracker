// Tests for the Trust Filter chips (site/filters.js, #65): tier and backing type, kept in the URL.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { keepShownFilters, parseFilters, filtersQuery, toggleFilter, clearFilters, anyActive, matches, filterFunds, chipCount, filtersHtml, noMatchHtml } from "../site/filters.js";
import { renderTable } from "../site/table.js";

const fund = (slug, trust_tier, backing_type, apyBase = 4) => ({ slug, name: slug.toUpperCase(), issuer: "I", backing_type, apyBase, tvl: 1e8, chains: ["ethereum"], trust_tier, one_liner: "x" });
const FUNDS = [
  fund("a", 1, "government-debt", 4.2),
  fund("b", 1, "government-debt", 3.8),
  fund("c", 2, "private-credit", 6.8),
  fund("d", 2, "government-debt", 3.7),
  fund("e", 3, "private-credit", 8.0),
  fund("f", 4, "basis-trade/synthetic", 5.0),
];
const slugs = (list) => list.map((f) => f.slug);
const read = (p) => readFile(new URL(p, import.meta.url), "utf8");

test("the URL gives the chosen tiers and backing types; values it does not know are dropped", () => {
  const f = parseFilters("?tier=1,2,9&backing=government-debt,nonsense");
  assert.deepEqual([...f.tier], ["1", "2"]);
  assert.deepEqual([...f.backing], ["government-debt"]);
  assert.equal(anyActive(parseFilters("")), false);
  assert.equal(anyActive(parseFilters("?tier=&backing=")), false);
});

test("the choice goes back into the URL, in a fixed order, and other URL parts stay", () => {
  let f = toggleFilter(parseFilters(""), "tier", "2");
  f = toggleFilter(f, "tier", "1");
  f = toggleFilter(f, "backing", "basis-trade/synthetic");
  assert.equal(filtersQuery(f, "?ref=x"), "?ref=x&tier=1,2&backing=basis-trade/synthetic");
  assert.deepEqual(parseFilters(filtersQuery(f, "")), f, "a shared link opens the same view");
  assert.equal(filtersQuery(clearFilters(), "?tier=1"), "", "no choice leaves a clean URL");
});

test("a backing type the table does not have is dropped, so a link never hides rows behind a chip that is not there", () => {
  const f = keepShownFilters(parseFilters("?tier=2&backing=real-estate,private-credit"), FUNDS);
  assert.deepEqual([...f.backing], ["private-credit"]);
  assert.deepEqual([...f.tier], ["2"]);
  assert.equal(anyActive(keepShownFilters(parseFilters("?backing=real-estate"), FUNDS)), false);
});

test("a chip press turns the choice on and off, and never changes the old filters", () => {
  const before = parseFilters("?tier=1");
  const after = toggleFilter(before, "tier", "1");
  assert.equal(after.tier.has("1"), false);
  assert.equal(before.tier.has("1"), true, "the old filters are unchanged");
});

test("Tier 1 and Tier 2 leave only those rows; tier and backing combine", () => {
  const t12 = parseFilters("?tier=1,2");
  assert.deepEqual(slugs(filterFunds(FUNDS, t12)), ["a", "b", "c", "d"]);
  assert.deepEqual(slugs(filterFunds(FUNDS, parseFilters("?tier=1,2&backing=private-credit"))), ["c"]);
  assert.deepEqual(slugs(filterFunds(FUNDS, parseFilters("?backing=private-credit,basis-trade/synthetic"))), ["c", "e", "f"]);
  assert.equal(filterFunds(FUNDS, parseFilters("")).length, FUNDS.length, "no choice shows every fund");
  assert.equal(matches(fund("x", null, "government-debt"), parseFilters("?backing=government-debt")), true);
  assert.equal(matches(fund("x", null, "government-debt"), parseFilters("?tier=1")), false, "a fund with no tier only shows when no tier is chosen");
});

test("each chip counts the funds it would show, with the other group's choice applied", () => {
  const none = parseFilters("");
  assert.equal(chipCount(FUNDS, none, "tier", "1"), 2);
  assert.equal(chipCount(FUNDS, none, "backing", "government-debt"), 3);
  const credit = parseFilters("?backing=private-credit");
  assert.equal(chipCount(FUNDS, credit, "tier", "2"), 1, "tier 2 credit funds only");
  assert.equal(chipCount(FUNDS, credit, "tier", "1"), 0);
  const t1 = parseFilters("?tier=1,2");
  assert.equal(chipCount(FUNDS, t1, "tier", "1"), 2, "a tier chip's count ignores the other tiers chosen");
  const gc = parseFilters("?backing=government-debt,private-credit");
  assert.equal(chipCount(FUNDS, gc, "backing", "private-credit"), 2, "a backing chip's count ignores the other backing types chosen");
});

test("the chips show their counts, say if they are pressed, and offer Clear only when something is chosen", () => {
  const html = filtersHtml(FUNDS, parseFilters("?tier=1"));
  assert.match(html, /<button type="button" class="fchip on" aria-pressed="true" data-group="tier" data-value="1">Tier 1<span class="fchip-n"> · 2<\/span><\/button>/);
  assert.match(html, /aria-pressed="false" data-group="tier" data-value="4">Tier 4<span class="fchip-n"> · 1<\/span>/);
  assert.match(html, /data-group="backing" data-value="government-debt">Gov debt<span class="fchip-n"> · 2<\/span>/, "backing uses the table's badge words; count within Tier 1");
  assert.match(html, /class="fchip zero" aria-pressed="false" data-group="backing" data-value="private-credit">/, "a chip that would show nothing is marked");
  assert.doesNotMatch(html, /data-value="insurance"/, "only backing types that are in the table get a chip");
  assert.match(html, /role="group" aria-label="Filter by tier"/);
  assert.match(html, /Showing 2 of 6 funds/);
  assert.match(html, /<button type="button" class="filter-clear">Clear filters<\/button>/);
  const all = filtersHtml(FUNDS, parseFilters(""));
  assert.match(all, /Showing all 6 funds/);
  assert.doesNotMatch(all, /filter-clear/);
});

test("a mix of filters can leave nothing: the status says 0 and the table says why, with a Clear button", () => {
  const none = parseFilters("?tier=1&backing=private-credit");
  assert.equal(filterFunds(FUNDS, none).length, 0);
  assert.match(filtersHtml(FUNDS, none), /Showing 0 of 6 funds/);
});

test("no match says so, with a button to clear the filters; the table sorts the rows that are left", () => {
  const el = { innerHTML: "" };
  renderTable(el, [], "trust_tier", "asc", null, { emptyHtml: noMatchHtml() });
  assert.match(el.innerHTML, /No funds match these filters\./);
  assert.match(el.innerHTML, /<button type="button" class="btn btn-sm filter-clear">Clear filters<\/button>/);
  const left = filterFunds(FUNDS, parseFilters("?tier=1,2"));
  renderTable(el, left, "apyBase", "desc", null);
  assert.deepEqual([...el.innerHTML.matchAll(/data-slug="(\w)"/g)].map((m) => m[1]), ["c", "a", "b", "d"]);
});

test("the page wires it up: chips above the table, choice read from and written to the URL, other dots dimmed", async () => {
  const html = await read("../site/index.html");
  // only the one-line hint (#69) may sit between the chips and the table
  assert.match(html, /<div id="table-filters" class="filters"><\/div>\s*(<p class="table-hint">[^<]*<\/p>\s*)?<div id="table-container"><\/div>/);
  const app = await read("../site/app.js");
  assert.match(app, /parseFilters\(location\.search\)/);
  assert.match(app, /state\.filters = keepShownFilters\(state\.filters, state\.data\.mainStage\)/);
  assert.match(app, /history\.replaceState\(null, "", \(filtersQuery\(state\.filters, location\.search\) \|\| location\.pathname\) \+ location\.hash\)/, "an #anchor in the link stays");
  assert.match(app, /emptyHtml: anyActive\(state\.filters\) \? noMatchHtml\(\) : undefined/, "the no-match box only when a filter is on");
  assert.doesNotMatch(app, /renderTable\(\$\("#table-container"\), state\.data\.mainStage/, "every redraw of the table uses the filtered list");
  assert.match(app, /const shown = filterFunds\(state\.data\.mainStage, state\.filters\);[\s\S]{0,200}?renderTable\(\$\("#table-container"\), shown,/, "the table gets the filtered list");
  assert.match(app, /renderScatter\([^;]*, \(f\) => !matches\(f, state\.filters\), openFundRow\)/, "the chart fades the funds that do not match");
  assert.match(app, /\$\("#table-filters"\)\.innerHTML = filtersHtml\(state\.data\.mainStage, state\.filters\)/, "the chips are drawn, counted on the full list");
  assert.match(app, /closest\("\.fchip\[data-group\]"\)[\s\S]*?setFilters\(toggleFilter\(state\.filters, group, value\), `[^`]*CSS\.escape\(value\)/, "a chip press toggles that chip and keeps focus on it");
  assert.match(app, /closest\("\.filter-clear"\)\) \{\s*setFilters\(clearFilters\(\)/, "Clear empties every filter");
  assert.match(app, /function setFilters\([^)]*\) \{[^}]*history\.replaceState\(null, "", \(filtersQuery\(state\.filters, location\.search\)[^}]*\$\(focusSelector\)\?\.focus\(\);/, "each press writes the URL and puts focus back");
  assert.match(app, /th\[data-sort\]"\);\s*if \(th\) \{[^}]*\}[^}]*drawTable\(\);/, "sorting redraws the filtered table");
  const scatter = await read("../site/scatter.js");
  assert.match(scatter, /\.classed\("dim", isDim\)/);
  assert.match(scatter, /dots\.filter\(\(f\) => !isDim\(f\)\)\.raise\(\)/, "the chosen dots draw on top");
  const css = await read("../site/styles.css");
  assert.match(css, /\.dot\.dim \{[^}]*opacity/);
  assert.match(css, /\.filters \{[^}]*flex-wrap: wrap/, "chips wrap on a phone");
  assert.match(css, /\.fgroup \{[^}]*flex-wrap: wrap/);
  assert.match(css, /\.fchip \{[^}]*min-height: 36px/, "chips are big enough to tap");
  assert.match(css, /\.fchip:focus-visible \{[^}]*outline: 2px solid var\(--accent\)/);
  assert.doesNotMatch(css, /^\.filter-clear \{/m, "the link look stays on the status line; the empty box keeps the .btn look");
});
