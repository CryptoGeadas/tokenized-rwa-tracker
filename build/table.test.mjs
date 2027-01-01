// Tests for keyboard access to the Trust Filter rows (site/table.js, #22). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { renderTable } from "../site/table.js";

const fund = (slug, name) => ({ slug, name, issuer: "I", backing_type: "government-debt", apyBase: 4, tvl: 1e8, chains: ["ethereum"], trust_tier: 1, one_liner: "x" });
const render = (expanded) => { const el = { innerHTML: "" }; renderTable(el, [fund("a", "Fund A"), fund("b", "Fund <B>")], "trust_tier", "asc", expanded); return el.innerHTML; };

test("each row's fund name is a button that says whether its card is open, and which card it controls", () => {
  const closed = render(null);
  assert.match(closed, /<button type="button" class="row-toggle" aria-expanded="false" aria-controls="detail-a">Fund A<\/button>/);
  assert.match(closed, /aria-controls="detail-b">Fund &lt;B&gt;<\/button>/, "names stay escaped");
  const open = render("a");
  assert.match(open, /aria-expanded="true" aria-controls="detail-a">Fund A/);
  assert.match(open, /<tr class="detail-row" id="detail-a">/);
  assert.match(open, /aria-expanded="false" aria-controls="detail-b"/);
});

test("the page keeps focus on the row's button after the table redraws, and rows stay clickable", async () => {
  const app = await readFile(new URL("../site/app.js", import.meta.url), "utf8");
  assert.match(app, /\.row-toggle\[aria-controls="detail-\$\{CSS\.escape\(slug\)\}"\]/);
  assert.match(app, /e\.target\.closest\("\.tbl tbody tr\[data-slug\]"\)/, "a click anywhere on the row still opens it");
  const css = await readFile(new URL("../site/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.row-toggle:focus-visible \{[^}]*outline: 2px solid var\(--accent\)/);
});

test("a partial TVL is marked in the row and explained in the open row; other funds are unchanged (#56)", () => {
  const draw = (expanded) => { const el = { innerHTML: "" }; renderTable(el, [{ ...fund("a", "A"), tvlPartial: "Stellar <b> is not counted." }, fund("b", "B")], "name", "asc", expanded); return el.innerHTML; };
  assert.equal(draw(null).match(/>partial<\/span>/g).length, 1);
  assert.match(draw("a"), /TVL is partial<\/div><div class="dv">Stellar &lt;b&gt; is not counted\./);
  assert.doesNotMatch(draw("b"), /TVL is partial/);
});

test("a counted TVL shows the total by chain in the open row (#58)", () => {
  const el = { innerHTML: "" };
  renderTable(el, [{ ...fund("a", "A"), tvl: 3e9, tvlByChain: { stellar: 2.5e9, base: 5e8 } }], "name", "asc", "a");
  assert.match(el.innerHTML, /TVL by chain<\/div><div class="dv">Stellar \$2\.50B · Base \$500\.0M\. Counted on-chain/);
  assert.doesNotMatch(el.innerHTML, />partial</);
});

test("the open row says which chain was added to DefiLlama's TVL (#61)", () => {
  const el = { innerHTML: "" };
  renderTable(el, [{ ...fund("a", "A"), tvlAdded: { binance: 254e6 } }], "name", "asc", "a");
  assert.match(el.innerHTML, /Added to DefiLlama's TVL.*BNB Chain \$254\.0M/s);
});

test("chains read as names people know, in the open row and the flows card (#62)", async () => {
  const { chainName } = await import("../site/fmt.js");
  assert.deepEqual(["binance", "xrpl", "ethereum", "constructor"].map(chainName), ["BNB Chain", "XRP Ledger", "Ethereum", "Constructor"]);
  const el = { innerHTML: "" };
  renderTable(el, [{ ...fund("a", "A"), chains: ["binance", "ethereum"] }], "name", "asc", "a");
  assert.match(el.innerHTML, /BNB Chain, Ethereum/);
});

// #70: no yield figure means one of two things: the token pays none, or we do not know its yield
const yieldCells = (html) => Object.fromEntries([...html.matchAll(/data-slug="([^"]+)"[\s\S]*?<td class="num yield-cell">([\s\S]*?)<\/td>/g)].map((m) => [m[1], m[2].replace(/<[^>]+>/g, "")]));
const noFigure = (slug, over = {}) => ({ ...fund(slug, slug.toUpperCase()), apyBase: null, poolCount: 0, ...over });

test("the Yield column reads No yield when the token pays nothing and Unknown when there is no figure (#70)", async () => {
  const el = { innerHTML: "" };
  renderTable(el, [{ ...fund("num", "N"), apyBase: 4.5 }, noFigure("none", { pays_no_yield: true }), noFigure("unk")], "name", "asc", null);
  assert.deepEqual(yieldCells(el.innerHTML), { none: "No yield", num: "4.50%", unk: "Unknown" }, "a snapshot without the field reads Unknown, never No yield");
  assert.doesNotMatch(el.innerHTML, /yield-cell">—/);
  assert.match(el.innerHTML, /<td class="num yield-cell"><span class="yield-missing">No yield<\/span><\/td>/);
  const css = await readFile(new URL("../site/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.tbl \.yield-missing \{[^}]*color: var\(--muted\)/, "the words are quieter than a figure");
});

test("the open row says why a fund has no yield figure; a fund with a figure gets no such line (#70)", () => {
  const open = (f) => { const el = { innerHTML: "" }; renderTable(el, [f], "name", "asc", f.slug); return el.innerHTML; };
  assert.match(open(noFigure("none", { pays_no_yield: true })), /<div class="dk">Yield<\/div><div class="dv">No yield\. Holding this token pays nothing\.<\/div>/);
  assert.match(open(noFigure("unk")), /<div class="dk">Yield<\/div><div class="dv">Unknown\. No yield pool for this fund on DefiLlama\.<\/div>/);
  assert.match(open(noFigure("unk", { poolCount: 2 })), /<div class="dk">Yield<\/div><div class="dv">Unknown\. DefiLlama lists pools for this fund, but no yield figure\.<\/div>/);
  assert.doesNotMatch(open(fund("num", "N")), /<div class="dk">Yield<\/div>/);
});

test("funds with no yield figure sort after every number, in either direction: No yield first, then Unknown (#70)", () => {
  const funds = [{ ...fund("a", "A"), apyBase: 3 }, noFigure("unk1", { tvl: 2e8 }), { ...fund("b", "B"), apyBase: 7 }, noFigure("none", { pays_no_yield: true, tvl: 5e8 }), noFigure("unk2", { tvl: 9e8 }), { ...fund("c", "C"), apyBase: 5 }];
  const order = (dir) => { const el = { innerHTML: "" }; renderTable(el, funds, "apyBase", dir, null); return [...el.innerHTML.matchAll(/<tr data-slug="([^"]+)"/g)].map((m) => m[1]); };
  assert.deepEqual(order("desc"), ["b", "c", "a", "none", "unk2", "unk1"]);
  assert.deepEqual(order("asc"), ["a", "c", "b", "none", "unk2", "unk1"]);
});

test("with the real registry, USD0, USDtb and frxUSD read No yield; JTRSY, Theo, Valos and Sky read Unknown (#70)", async () => {
  const { checkRegistry } = await import("./registry.mjs");
  const { runPipeline } = await import("./pipeline.mjs");
  const registry = checkRegistry(JSON.parse(await readFile(new URL("./rwa-registry.json", import.meta.url), "utf8")));
  const want = { "usual-usd0": "No yield", "ethena-usdtb": "No yield", "frax-usd": "No yield", "anemoy-capital": "Unknown", "theo-network-thusd": "Unknown", valos: "Unknown", "sky-rwa": "Unknown" };
  // none of them has a yield pool on DefiLlama today; each has a TVL
  const protocols = Object.keys(want).map((slug) => ({ slug, name: slug, category: "RWA", tvl: 100e6 }));
  const { mainStage } = JSON.parse(JSON.stringify(runPipeline(registry, [], protocols))); // the snapshot goes through JSON
  const el = { innerHTML: "" };
  renderTable(el, mainStage, "name", "asc", null);
  assert.deepEqual(yieldCells(el.innerHTML), want);
});

// #67: on a phone (760 px or less) Backing moves under the fund name, so Fund, Yield, TVL and Tier fit
const phoneCss = (css) => css.match(/@media \(max-width: 760px\) \{([\s\S]*?)\n\}/)[1];

test("each row carries its backing under the fund name too, and the Backing column is marked so a phone can hide it (#67)", () => {
  const el = { innerHTML: "" };
  renderTable(el, [{ ...fund("a", "A"), mislabel: true }, { ...fund("b", "B"), backing_type: "private-credit" }], "name", "asc", null);
  const html = el.innerHTML;
  assert.match(html, /<th class="backing-cell [^"]*" data-sort="backing_type">Backing/);
  assert.match(html, /<td class="backing-cell"><span class="bt bt-gov">Gov debt<\/span><\/td>/);
  assert.match(html, /<td class="name-cell"><button [^>]*>A<\/button> <span class="mislabel-badge">⚠ Not RWA<\/span><span class="name-backing"><span class="bt bt-gov">Gov debt<\/span><\/span><\/td>/, "after the name and its badges, before the flow tags");
  assert.match(html, /<span class="name-backing"><span class="bt bt-credit">Credit<\/span><\/span>/);
  assert.match(html, /<th class="num [^"]*" data-sort="trust_tier">Tier/, "the Tier header stays, so a phone can still sort by tier");
});

test("the backing under the name shows only on a phone, where the Backing column hides: one copy on screen and for screen readers (#67)", async () => {
  const css = await readFile(new URL("../site/styles.css", import.meta.url), "utf8");
  assert.match(css, /^\.tbl \.name-backing \{ display: none; \}/m, "hidden on a wide screen");
  const phone = phoneCss(css);
  assert.match(phone, /\.tbl \.backing-cell[,{ ]/, "the Backing column hides on a phone");
  assert.doesNotMatch(phone, /\.tbl \.oneliner, [^{]*\.tbl \.num/, "Yield, TVL and Tier stay");
  assert.match(phone, /\.tbl \.name-backing \{ display: block;/);
  assert.match(phone, /\.fl-tags \{[^}]*flex-wrap: wrap/, "two flow tags can wrap, so they do not widen the Fund column");
  assert.match(phone, /\.tbl \.yield-missing \{ white-space: nowrap; \}/, "No yield stays on one line");
});
