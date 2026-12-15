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
