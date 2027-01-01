// Tests for the line under the Yield vs Trust chart that names the funds with no dot (site/chart-missing.js, #71).
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { hasDot, chartFunds, missingLineHtml } from "../site/chart-missing.js";

const fund = (slug, over = {}) => ({ slug, name: slug.toUpperCase(), issuer: "I", backing_type: "government-debt", apyBase: 4, tvl: 1e8, chains: ["ethereum"], trust_tier: 1, one_liner: "x", ...over });
const noFigure = (slug, over = {}) => fund(slug, { apyBase: null, ...over });
const read = (p) => readFile(new URL(p, import.meta.url), "utf8");
const linked = (html) => [...html.matchAll(/<a href="#detail-([^"]+)" data-fund="([^"]+)">/g)].map((m) => { assert.equal(m[1], m[2]); return m[2]; });
const text = (html) => html.replace(/<[^>]+>/g, "");

// the rule the acceptance asks for: every main-stage fund is either a dot or a name in the line, never both
function assertAddsUp(mainStage) {
  const dots = chartFunds(mainStage).map((f) => f.slug);
  const names = linked(missingLineHtml(mainStage));
  assert.equal(names.length + dots.length, mainStage.length, "names in the line plus dots = main-stage count");
  assert.deepEqual([...names, ...dots].sort(), mainStage.map((f) => f.slug).sort(), "each fund once: a dot or a name");
}

test("the line names every fund with no dot, with the count, grouped as the table's Yield column words them", () => {
  const funds = [fund("a"), noFigure("unk1", { tvl: 2e8 }), noFigure("none", { pays_no_yield: true }), fund("b", { apyBase: 0 }), noFigure("unk2", { name: "Fund <2>", tvl: 9e8 })];
  const html = missingLineHtml(funds);
  assert.equal(text(html), "3 funds are not on the chart because they have no yield figure. No yield: NONE. Unknown yield: Fund &lt;2&gt;, UNK1.");
  assert.deepEqual(linked(html), ["none", "unk2", "unk1"], "No yield first, then Unknown; biggest first in each");
  assert.match(html, /<a href="#detail-unk2" data-fund="unk2">Fund &lt;2&gt;<\/a>/, "each name links to its row; names stay escaped");
  assert.doesNotMatch(html, /data-fund="a"|data-fund="b"/, "a fund with a figure, even 0%, has a dot");
  assertAddsUp(funds);
});

test("one fund reads as one; a snapshot from before the pays_no_yield field never says No yield", () => {
  const html = missingLineHtml([fund("a"), noFigure("x")]);
  assert.equal(text(html), "1 fund is not on the chart because it has no yield figure. Unknown yield: X.");
  assert.doesNotMatch(missingLineHtml([noFigure("x"), noFigure("y", { pays_no_yield: false })]), /No yield:/);
  assert.equal(text(missingLineHtml([noFigure("x", { pays_no_yield: true })])), "1 fund is not on the chart because it has no yield figure. No yield: X.");
});

test("the line is empty, so the page hides it, when every fund has a dot", () => {
  assert.equal(missingLineHtml([fund("a"), fund("b", { apyBase: 0 })]), "");
  assert.equal(missingLineHtml([]), "");
  assertAddsUp([fund("a"), fund("b")]);
});

test("the chart and the line use one rule: a dot needs a yield figure", () => {
  assert.equal(hasDot(fund("a")), true);
  assert.equal(hasDot(fund("a", { apyBase: 0 })), true);
  assert.equal(hasDot(noFigure("a")), false);
  const { apyBase, ...noField } = fund("a");
  assert.equal(hasDot(noField), false, "a fund with no apyBase field has no dot");
  assert.deepEqual(chartFunds([fund("a"), noFigure("b"), fund("c")]).map((f) => f.slug), ["a", "c"]);
});

test("with today's snapshot, names in the line plus dots = main-stage count", async () => {
  const { mainStage } = JSON.parse(await read("../site/data/latest.json"));
  assertAddsUp(mainStage);
  const n = mainStage.length - chartFunds(mainStage).length;
  if (n) assert.match(text(missingLineHtml(mainStage)), new RegExp(`^${n} funds? (are|is) not on the chart`));
});

test("with the real registry, USD0, USDtb and frxUSD are under No yield; JTRSY, Theo, Valos and Sky under Unknown yield", async () => {
  const { checkRegistry } = await import("./registry.mjs");
  const { runPipeline } = await import("./pipeline.mjs");
  const registry = checkRegistry(JSON.parse(await read("./rwa-registry.json")));
  const none = ["usual-usd0", "ethena-usdtb", "frax-usd"], unknown = ["theo-network-thusd", "valos", "sky-rwa", "anemoy-capital"];
  // no yield pool for any of them on DefiLlama today; each has a TVL, the biggest first
  const protocols = [...none, ...unknown].map((slug, i) => ({ slug, name: slug, category: "RWA", tvl: (100 - i) * 1e6 }));
  const { mainStage } = JSON.parse(JSON.stringify(runPipeline(registry, [], protocols))); // the snapshot goes through JSON
  const html = missingLineHtml(mainStage);
  assert.match(text(html), /^7 funds are not on the chart/);
  const [noYield, unknownYield] = html.split("Unknown yield:");
  assert.deepEqual(linked(noYield), none);
  assert.deepEqual(linked(unknownYield), unknown);
  assertAddsUp(mainStage);
});

test("the page wires it up: the line under the legend, the chart's dots from the same rule, names that open their row", async () => {
  const html = await read("../site/index.html");
  assert.match(html, /<div class="scatter-legend">[\s\S]*?<\/div>\s*(<!--[^>]*-->\s*)?<p id="chart-missing" class="chart-missing" hidden><\/p>\s*<\/section>/, "under the legend, hidden until there is something to say");
  const app = await read("../site/app.js");
  assert.match(app, /renderScatter\(\$\("#scatter-chart"\), \$\("\.scatter-tooltip"\), chartFunds\(state\.data\.mainStage\),/, "the chart's dots come from the shared rule");
  assert.doesNotMatch(app, /apyBase != null/, "no second copy of the rule");
  assert.match(app, /function renderChartMissing\(\) \{[^}]*missingLineHtml\(state\.data\.mainStage\)[^}]*\.hidden = !html;/, "the line is hidden when it is empty");
  assert.doesNotMatch(app, /missingLineHtml\(filterFunds|missingLineHtml\(shown/, "the chips fade dots but never remove them, so the line uses every fund");
  assert.match(app, /rerender\(\);\s*renderChartMissing\(\);/, "drawn once per data load");
  assert.match(app, /closest\("#chart-missing a\[data-fund\]"\);\s*if \(fundLink\) \{\s*e\.preventDefault\(\);\s*openFundRow\(fundLink\.dataset\.fund\);/, "a click or Enter on a name opens its row");
  const open = app.match(/function openFundRow\(slug\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(open, /state\.expandedSlug = slug;/, "the row opens (never toggles shut)");
  assert.match(open, /if \(matches\(fund, state\.filters\)\) drawTable\(\); else setFilters\(clearFilters\(\), button\);/, "a fund the chips hide is shown by clearing them");
  assert.match(open, /\.row-toggle\[aria-controls="detail-\$\{CSS\.escape\(slug\)\}"\]/);
  assert.match(open, /scrollIntoView\(/, "the row comes into view");
  assert.match(open, /\.focus\(\{ preventScroll: true \}\)/, "focus goes to the opened row's button");
  const css = await read("../site/styles.css");
  assert.match(css, /\.chart-missing \{[^}]*color: var\(--muted\)/, "small and muted like the legend");
  assert.match(css, /\.chart-missing a \{[^}]*text-decoration: underline/, "the names look like links");
});
