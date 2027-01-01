// Tests for the Yield vs Trust chart's shapes, names, tier bands and tap/keyboard access
// (site/scatter-layout.js and site/scatter.js, #75). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { BACKING_COLORS } from "../site/fmt.js";
import {
  BACKING_SHAPES, shapeOf, shapePoints, shapePath, shapeBox, markStyle, sizeScale, bandX,
  shortName, wrapName, labelPlan, hitsRect, placeLabels, spotsFor, tooltipPos, legendHtml, dotLabel,
} from "../site/scatter-layout.js";

const read = (p) => readFile(new URL(p, import.meta.url), "utf8");
const fund = (slug, over = {}) => ({ slug, name: slug.toUpperCase(), issuer: "I", backing_type: "government-debt", apyBase: 4, tvl: 1e8, trust_tier: 1, ...over });
const area = (pts) => Math.abs(pts.reduce((s, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return s + x * y2 - x2 * y; }, 0)) / 2;

// ── a second cue for backing type: the shape ──

test("every backing type has its own shape, and credit and mixed/other are told apart without colour", () => {
  assert.deepEqual(Object.keys(BACKING_SHAPES).sort(), Object.keys(BACKING_COLORS).sort());
  const shapes = Object.values(BACKING_SHAPES);
  assert.equal(new Set(shapes).size, shapes.length, "no two types share a shape");
  assert.equal(shapeOf("private-credit"), "square");
  assert.equal(shapeOf("mixed/other"), "ring", "hollow, so it never reads as a filled grey dot");
  assert.equal(shapeOf("government-debt"), "circle");
  assert.equal(shapeOf("not-a-type"), "circle", "an unknown type keeps the plain dot (drawn hollow by its colour)");
  assert.notEqual(markStyle("private-credit").fill, markStyle("mixed/other").fill);
  assert.match(markStyle("mixed/other").fill, /color-mix\(in srgb, var\(--faint\) \d+%, transparent\)/, "the ring is mostly empty");
  assert.equal(markStyle("private-credit").fill, BACKING_COLORS["private-credit"].fill, "a filled shape keeps the table's colour");
  assert.equal(markStyle("not-a-type").fill, "transparent");
});

test("each shape has the area of a dot of the same radius, so size still reads as TVL, and is centred on its point", () => {
  for (const shape of new Set(Object.values(BACKING_SHAPES))) {
    const pts = shapePoints(shape, 10);
    if (shape === "circle" || shape === "ring") { assert.equal(pts, null); continue; }
    assert.ok(Math.abs(area(pts) - Math.PI * 100) < 0.01, `${shape}: ${area(pts)}`);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    assert.ok(Math.abs(Math.min(...ys) + Math.max(...ys)) < 1e-9, `${shape} centred up and down`);
    assert.ok(Math.abs(Math.min(...xs) + Math.max(...xs)) < 1e-9, `${shape} centred left and right`);
    const box = shapeBox(shape, 10);
    assert.ok(Math.abs(box.hw - Math.max(...xs)) < 1e-9 && Math.abs(box.hh - Math.max(...ys)) < 1e-9, `${shape} box`);
  }
  assert.deepEqual(shapeBox("circle", 10), { hw: 10, hh: 10 });
  assert.match(shapePath("circle", 10), /^M10,0A10,10 0 1,1 -10,0A10,10 0 1,1 10,0Z$/);
  assert.match(shapePath("square", 10), /^M[-\d.]+,[-\d.]+(L[-\d.]+,[-\d.]+){3}Z$/);
  // the square is level, the diamond stands on a point, the triangles point up and down
  assert.ok(shapePoints("square", 10).every(([x, y]) => Math.abs(Math.abs(x) - Math.abs(y)) < 1e-9));
  assert.ok(shapePoints("diamond", 10).some(([x, y]) => Math.abs(x) < 1e-9 && y < 0));
  assert.ok(shapeBox("triangle", 10).hh > 0 && shapePoints("triangle", 10).filter(([, y]) => y < 0).length === 1);
  assert.equal(shapePoints("triangle-down", 10).filter(([, y]) => y > 0).length, 1);
});

test("the legend lists each backing type on the chart once, with its shape and colour, in the table's order", () => {
  const html = legendHtml([fund("a", { backing_type: "mixed/other" }), fund("b", { backing_type: "private-credit" }), fund("c", { backing_type: "private-credit" }), fund("d", { backing_type: "equity" })]);
  const names = [...html.matchAll(/<\/svg>\s*([^<]+)<\/span>/g)].map((m) => m[1].trim());
  assert.deepEqual(names, ["Private credit", "Equity", "Mixed / other"]);
  assert.equal((html.match(/<svg /g) || []).length, 3);
  assert.match(html, /<svg class="legend-shape"[^>]*aria-hidden="true"/, "the words carry the meaning for a screen reader");
  assert.ok(html.includes(`d="${shapePath("square", 4.5)}"`), "the same square as the chart");
  assert.ok(html.includes(markStyle("mixed/other").fill), "the same hollow ring as the chart");
  assert.equal(legendHtml([]), "");
  assert.equal(legendHtml([fund("x", { backing_type: "nope" })]), "", "no entry for a type with no colour");
});

// ── dots stay inside their tier band ──

test("a dot stays inside its tier band, off the tier lines", () => {
  assert.equal(bandX(150, 10, 100, 200, 2), 150, "room: unchanged");
  assert.equal(bandX(105, 10, 100, 200, 2), 112, "pushed in from the left line");
  assert.equal(bandX(199, 10, 100, 200, 2), 188, "pushed in from the right line");
  assert.equal(bandX(120, 60, 100, 200, 2), 150, "wider than the band: centred");
});

test("on a narrow chart every dot shrinks by the same factor so the widest fits its band; wide charts keep their size", () => {
  assert.equal(sizeScale(40, 300, 2), 1);
  const k = sizeScale(42.6, 62, 2);
  assert.ok(k < 1);
  assert.ok(Math.abs(42.6 * k - (62 / 2 - 2)) < 1e-9, "the widest dot just fits");
  assert.equal(sizeScale(0, 62, 2), 1);
});

// ── names next to the biggest dots ──

test("short names for the chart: the part before a slash or a bracket", () => {
  assert.equal(shortName("Ethena USDe / sUSDe"), "Ethena USDe");
  assert.equal(shortName("USD AI (sUSDai)"), "USD AI");
  assert.equal(shortName("BlackRock BUIDL"), "BlackRock BUIDL");
  assert.equal(shortName("  Spiko "), "Spiko");
});

test("the six biggest funds get a name, the mislabeled ones a NOT RWA warning, warnings first", () => {
  const funds = [
    fund("s1", { tvl: 9e9 }), fund("m1", { tvl: 8e9, mislabel: true, name: "Big / B" }), fund("s2", { tvl: 7e9 }), fund("s3", { tvl: 6e9 }),
    fund("s4", { tvl: 5e9 }), fund("s5", { tvl: 4e9 }), fund("s6", { tvl: 3e9 }), fund("m2", { tvl: 1e8, mislabel: true }),
  ];
  const plan = labelPlan(funds);
  assert.deepEqual(plan.map((p) => p.slug), ["m1", "m2", "s1", "s2", "s3", "s4", "s5"]);
  assert.deepEqual(plan[0].variants, [[{ text: "Big", kind: "name" }, { text: "NOT RWA", kind: "warn" }], [{ text: "NOT RWA", kind: "warn" }]], "a big mislabeled fund: name and warning, or the warning alone");
  assert.deepEqual(plan[1].variants, [[{ text: "NOT RWA", kind: "warn" }]]);
  assert.deepEqual(plan[2].variants, [[{ text: "S1", kind: "name" }]]);
  assert.ok(!plan.some((p) => p.slug === "s6"), "the seventh biggest is not named");
});

test("a name of two or more words can also go on two lines, split near the middle, when one line finds no room", () => {
  assert.deepEqual(wrapName("BlackRock BUIDL"), ["BlackRock", "BUIDL"]);
  assert.deepEqual(wrapName("Ondo Finance Yield Fund"), ["Ondo Finance", "Yield Fund"]);
  assert.equal(wrapName("Spiko"), null);
  const N = (text) => ({ text, kind: "name" }), W = { text: "NOT RWA", kind: "warn" };
  const [bad, plain] = labelPlan([fund("b", { name: "BlackRock BUIDL", tvl: 2e9 }), fund("e", { name: "Ethena USDe / sUSDe", tvl: 5e9, mislabel: true })]);
  assert.deepEqual(bad.variants, [[N("Ethena USDe"), W], [N("Ethena"), N("USDe"), W], [W]]);
  assert.deepEqual(plain.variants, [[N("BlackRock BUIDL")], [N("BlackRock"), N("BUIDL")]]);
});

const dot = (x, y, r, shape = "circle") => ({ x, y, r, shape, ...shapeBox(shape, r) });

test("hit test: a round dot uses its circle, a shape uses its outline", () => {
  const rect = { x0: 8, y0: 8, x1: 20, y1: 20 };
  assert.equal(hitsRect(dot(0, 0, 10), rect, 0), false, "the box corner is outside the circle");
  assert.equal(hitsRect(dot(0, 0, 12), rect, 0), true);
  assert.equal(hitsRect(dot(0, 0, 10, "diamond"), rect, 0), false, "beside the diamond's slope");
  assert.equal(hitsRect(dot(0, 0, 10, "square"), rect, 0), true, "the square fills its corner");
  assert.equal(hitsRect(dot(0, 0, 10), { x0: 11, y0: -2, x1: 30, y1: 2 }, 0), false);
  assert.equal(hitsRect(dot(0, 0, 10), { x0: 11, y0: -2, x1: 30, y1: 2 }, 2), true, "the padding counts");
});

const bounds = { x0: 0, y0: 0, x1: 400, y1: 300 };
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("a name goes beside its dot when there is room, and never covers a dot, another name or the chart's edge", () => {
  const dots = [dot(100, 100, 20), dot(300, 150, 30, "diamond")];
  const items = [{ key: "a", at: dots[0], variants: [{ w: 60, h: 12 }] }, { key: "b", at: dots[1], variants: [{ w: 90, h: 12 }] }];
  const out = placeLabels(items, dots, bounds);
  assert.equal(out.get("a").pos, "right");
  assert.ok(out.get("a").x >= 100 + 20, "starts past the dot");
  assert.equal(out.get("b").pos, "left", "no room on the right at the chart's edge");
  for (const p of out.values()) {
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= 400 && p.y + p.h <= 300);
    for (const d of dots) assert.equal(hitsRect(d, { x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h }, 0), false);
  }
});

test("crowded: each label tries other spots, then its shorter form, then is left out", () => {
  // a dot boxed in by neighbours on both sides
  const dots = [dot(200, 150, 10), dot(160, 150, 12), dot(240, 150, 12)];
  const a = placeLabels([{ key: "a", at: dots[0], variants: [{ w: 60, h: 12 }] }], dots, bounds).get("a");
  assert.ok(a && (a.pos === "top" || a.pos === "bottom"), "above or below when the sides are taken");
  // the long form fits nowhere, the short form does
  const b = placeLabels([{ key: "b", at: dots[0], variants: [{ w: 500, h: 26 }, { w: 40, h: 12 }] }], dots, bounds).get("b");
  assert.equal(b.variant, 1);
  // no room at all: left out rather than drawn over a dot
  const walls = [dot(200, 150, 10), dot(200, 118, 20), dot(200, 182, 20), dot(168, 150, 20), dot(232, 150, 20), dot(175, 125, 14), dot(225, 125, 14), dot(175, 175, 14), dot(225, 175, 14)];
  assert.equal(placeLabels([{ key: "c", at: walls[0], variants: [{ w: 60, h: 12 }] }], walls, bounds).has("c"), false);
  // two labels never overlap each other
  const two = placeLabels([{ key: "x", at: dot(100, 100, 5), variants: [{ w: 80, h: 12 }] }, { key: "y", at: dot(100, 112, 5), variants: [{ w: 80, h: 12 }] }], [dot(100, 100, 5), dot(100, 112, 5)], bounds);
  const [p, q] = [two.get("x"), two.get("y")];
  assert.ok(p && q && !overlap(p, q));
});

test("NOT RWA alone goes above its dot first, as it always did; names try the side first", () => {
  assert.equal(spotsFor([{ text: "NOT RWA", kind: "warn" }])[0], "top");
  assert.equal(spotsFor([{ text: "A", kind: "name" }, { text: "NOT RWA", kind: "warn" }])[0], "right");
  const d = dot(200, 150, 10);
  const out = placeLabels([{ key: "w", at: d, variants: [{ w: 40, h: 10, order: spotsFor([{ text: "NOT RWA", kind: "warn" }]) }] }], [d], bounds);
  assert.equal(out.get("w").pos, "top");
});

test("a label above a dot near the edge slides inside the chart, still over its dot", () => {
  const dots = [dot(20, 100, 10), dot(50, 100, 10)];
  const p = placeLabels([{ key: "a", at: dots[0], variants: [{ w: 60, h: 12 }] }], dots, bounds).get("a");
  assert.equal(p.pos, "top");
  assert.equal(p.x, 0, "slid right to the chart's edge");
  assert.ok(p.x <= 20 && p.x + p.w >= 20, "still over the dot's middle");
  // too far to slide: the label would no longer be over its dot
  const far = [dot(5, 100, 4), dot(30, 100, 10)];
  const q = placeLabels([{ key: "b", at: far[0], variants: [{ w: 60, h: 12 }] }], far, { ...bounds, x0: 10 }).get("b");
  assert.ok(!q || q.x <= 5, "never placed where it no longer points at its dot");
});

// ── the tooltip on hover, tap and focus ──

test("the tooltip sits beside the dot, flips to the other side at the edge, and goes below on a phone", () => {
  const box = { w: 800, h: 450 };
  const tip = { w: 180, h: 70 };
  const right = tooltipPos({ left: 100, right: 140, top: 200, bottom: 240 }, tip, box);
  assert.deepEqual(right, { left: 154, top: 185 });
  const left = tooltipPos({ left: 700, right: 740, top: 200, bottom: 240 }, tip, box);
  assert.equal(left.left, 700 - 14 - 180);
  const phone = tooltipPos({ left: 150, right: 190, top: 200, bottom: 240 }, tip, { w: 343, h: 450 });
  assert.equal(phone.top, 240 + 10, "below the dot, so it never covers the dot a second tap needs");
  assert.ok(phone.left >= 8 && phone.left + 180 <= 343 - 8);
  const low = tooltipPos({ left: 150, right: 190, top: 380, bottom: 420 }, tip, { w: 343, h: 450 });
  assert.equal(low.top, 380 - 10 - 70, "above when there is no room below");
});

test("each dot's spoken name says the fund, yield, tier and backing", () => {
  assert.equal(dotLabel(fund("a", { name: "Fund A", apyBase: 4.2, trust_tier: 1, tvl: 2.67e9 })), "Fund A: yield 4.20%, Tier 1, Government debt, TVL $2.67B");
  assert.equal(dotLabel(fund("b", { name: "B", mislabel: true, trust_tier: 4, backing_type: "basis-trade/synthetic" })), "B: yield 4.00%, Tier 4, Basis trade / synthetic, TVL $100.0M, not an RWA");
});

// ── the drawing (d3; checked on the source, in the repo's style) ──

test("the chart draws shapes, names and NOT RWA labels where they cover no dot, inside the tier bands", async () => {
  const src = await read("../site/scatter.js");
  assert.ok(src.includes("export function renderScatter(container, tooltip, funds, isDim = () => false, onPick = () => {}) {"));
  assert.match(src, /\.attr\("d", \(f\) => shapePath\(/, "each dot is its backing type's shape");
  assert.match(src, /sizeScale\(/, "dots shrink to fit a narrow band");
  assert.match(src, /bandX\(/, "each dot is kept inside its tier band");
  assert.match(src, /placeLabels\(/, "labels are put where they cover no dot");
  assert.match(src, /getBBox\(\)/, "label sizes are measured, not guessed");
  assert.doesNotMatch(src, /\.attr\("y", \(f\) => -rScale\(f\.tvl\) - 5\)/, "NOT RWA is no longer drawn blindly above the dot");
});

test("dots are buttons: Tab focus and tap show the tooltip, click or Enter opens the row, and it never sticks open", async () => {
  const src = await read("../site/scatter.js");
  assert.match(src, /\.attr\("role", "button"\)/);
  assert.match(src, /\.attr\("tabindex", 0\)/);
  assert.match(src, /\.attr\("aria-label", \(f\) => dotLabel\(f\)\)/);
  assert.match(src, /\.on\("focus", [^]*?show\(f, "focus"\)/, "focus shows the tooltip");
  assert.match(src, /\.on\("blur", [^]*?hide\(\)/, "blur closes it");
  assert.match(src, /if \(e\.key !== "Enter" && e\.key !== " "\) return;\s*e\.preventDefault\(\);[^]*?onPick\(f\.slug\)/, "Enter or Space opens the row");
  assert.match(src, /e\.key === "Escape"/, "Escape closes it");
  assert.match(src, /pointerType === "touch"[^]*?show\(f, "tap"\)/, "a first tap shows the tooltip");
  assert.match(src, /open\?\.slug === f\.slug && open\.how === "tap"/, "a second tap on the same dot opens the row");
  assert.match(src, /document\.addEventListener\("pointerdown", [^]*?hide\(\)/, "a tap elsewhere closes it");
  assert.match(src, /\{ signal: ac\.signal \}/, "a redraw drops the old page listeners");
  assert.match(src, /container\.innerHTML = "";\s*[^]*?tooltip\.classList\.remove\("visible"\);/, "a redraw closes a tooltip whose dot is gone");
  const app = await read("../site/app.js");
  assert.match(app, /renderScatter\(\$\("#scatter-chart"\), \$\("\.scatter-tooltip"\), chartFunds\(state\.data\.mainStage\), \(f\) => !matches\(f, state\.filters\), openFundRow\);/, "a dot opens its row the same way a name under the chart does");
  assert.match(app, /legendHtml\(chartFunds\(state\.data\.mainStage\)\)/, "the legend lists the chart's backing types");
  assert.match(app, /if \(state\.data && \$\("#scatter-chart"\)\.clientWidth !== chartW\) drawScatter\(\);/, "a phone's address bar hiding on scroll does not redraw the chart and close the tooltip; no data, no chart to read");
  assert.match(src, /const hitR = HIT_R \* Math\.max\(1, rect\.width > 0 \? W \/ rect\.width : 1\);/, "the tap target is 24 px on screen, also when the chart is drawn smaller than 320 px");
  const css = await read("../site/styles.css");
  assert.match(css, /\.dot:focus-visible \.dot-ring/, "keyboard focus shows a ring");
  assert.match(css, /\.dot\.is-open \.dot-ring/, "the tapped dot shows which one the tooltip is for");
  assert.match(css, /\.scatter-tooltip \.tt-hint \{/);
  const html = await read("../site/index.html");
  assert.match(html, /<div class="scatter-legend">\s*<span id="legend-types" class="legend-types"><\/span>\s*<span class="legend-note">/);
  assert.doesNotMatch(html, /dot-legend/, "the old colour-only legend dots are gone");
});

test("visible chart words stay plain: no > < ~ symbols", async () => {
  const src = await read("../site/scatter.js") + await read("../site/scatter-layout.js");
  const words = [...src.matchAll(/(?:HINT|LEGEND_NAMES)[^=]*=\s*\{([^}]*)\}/g)].map((m) => m[1]).join(" ");
  assert.ok(words.includes("Tap again"), "the hint words are found");
  for (const s of [...words.matchAll(/"([^"]*)"/g)].map((m) => m[1])) assert.doesNotMatch(s, /[<>~]/, s);
});
