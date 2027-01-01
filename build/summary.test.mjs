// The coverage card, the Secondary Lanes header and the data time (#74): the card counts funds,
// the header names only lanes on the page, and times read "1 Jan, 05:52 UTC". Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fmtStamp, secondaryLabel, shownLanes, lanesLabel } from "../site/summary.js";

const read = (p) => readFile(new URL(p, import.meta.url), "utf8");
const LANES = { "real-estate": [{ name: "A" }, { name: "B" }], commodity: [], equity: [{ name: "C" }] };

test("the data time reads like the other tools: day, short month, UTC time", () => {
  assert.equal(fmtStamp("2027-01-01T05:52:32.238Z"), "1 Jan, 05:52 UTC", "no leading zero on the day");
  assert.equal(fmtStamp("2026-12-31T14:38:00Z"), "31 Dec, 14:38 UTC");
  assert.equal(fmtStamp("2026-12-31T23:30:00-02:00"), "1 Jan, 01:30 UTC", "always UTC, whatever the offset");
  for (const bad of [null, undefined, "", "not a date", 12]) assert.equal(fmtStamp(bad), "unknown");
});

test("the card counts secondary funds, with one fund in the singular", () => {
  assert.equal(secondaryLabel(3), "secondary funds");
  assert.equal(secondaryLabel(1), "secondary fund");
  assert.equal(secondaryLabel(0), "secondary funds");
});

test("the header names only the lanes that have funds, in page order", () => {
  assert.deepEqual(shownLanes(LANES), ["real-estate", "equity"]);
  assert.equal(lanesLabel(LANES), "real estate · equity");
  // a commodity fund appears: the header follows the data
  assert.equal(lanesLabel({ ...LANES, commodity: [{ name: "G" }] }), "real estate · commodity · equity");
  assert.deepEqual(shownLanes(undefined), []);
  assert.deepEqual(shownLanes({ equity: null, "real-estate": [{}] }), ["real-estate"], "a broken lane is left out, not a crash");
});

test("the page wires the card label, the header and both footer times to these helpers", async () => {
  const app = await read("../site/app.js");
  const html = await read("../site/index.html");
  assert.match(html, /<b data-secondary>—<\/b><span data-secondary-label>secondary funds<\/span>/);
  assert.doesNotMatch(html, /secondary lanes<\/span>/);
  assert.match(html, /<h2>Secondary Lanes<\/h2>\s*<span class="label" data-lanes><\/span>/, "no lane names written by hand");
  assert.match(app, /set\("secondary-label", secondaryLabel\(s\.secondaryCount\)\)/);
  // the tables and the header come from the same list, so the header never names a missing lane
  assert.match(app, /const laneKeys = shownLanes\(lanes\);/);
  assert.match(app, /const head = section\.querySelector\("\[data-lanes\]"\);\s*if \(head\) head\.textContent = lanesLabel\(lanes\);/);
  // card, footer legend and footer data line all use fmtStamp; no ISO time is left
  assert.equal((app.match(/fmtStamp\(d\.generatedAt\)/g) || []).length, 2, "renderSummary and renderFooter");
  assert.match(app, /data \$\{ageH\}h old \(\$\{stamp\}\)/);
  assert.match(app, /Data as of \$\{stamp\} · Source/);
  assert.doesNotMatch(app, /toISOString\(\)\.slice\((0, 16|11, 16)\)/);
  assert.doesNotMatch(app, /const LANE_LABELS/, "one list of lane names, in summary.js");
});
