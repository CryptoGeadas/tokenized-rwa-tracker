// The Yield vs Trust chart's pure parts (#75): the shape per backing type, keeping a dot inside its
// tier band, where the names go, and where the tooltip goes. No d3 and no page here, so the tests
// can run them; site/scatter.js draws with them.
import { esc, fmtPct, fmtTvl } from "./format.js";
import { BACKING_COLORS } from "./fmt.js";

// A second cue next to colour (dashboard rule "never colour alone", #75): each type has its own
// shape, so types stay apart in greyscale. Mixed/other is a hollow ring, never a filled grey dot
// like credit.
export const BACKING_SHAPES = {
  "government-debt": "circle",
  "private-credit": "square",
  "basis-trade/synthetic": "diamond",
  "real-estate": "pentagon",
  "commodity": "hexagon",
  "equity": "triangle",
  "insurance": "triangle-down",
  "mixed/other": "ring",
};
export const shapeOf = (type) => (Object.hasOwn(BACKING_SHAPES, type) ? BACKING_SHAPES[type] : "circle");

// [sides, angle of the first corner in degrees]; 0 degrees points right, 90 points down
const POLYGONS = { square: [4, 45], diamond: [4, -90], triangle: [3, -90], "triangle-down": [3, 90], pentagon: [5, -90], hexagon: [6, 0] };

// The corners of a shape with the area of a dot of radius r (size still reads as TVL), centred on
// its box so a label or tooltip beside it sits evenly. null for the round ones.
export function shapePoints(shape, r) {
  const p = POLYGONS[shape];
  if (!p) return null;
  const [n, start] = p;
  const R = r * Math.sqrt((2 * Math.PI) / (n * Math.sin((2 * Math.PI) / n)));
  const pts = Array.from({ length: n }, (_, i) => {
    const a = ((start + (360 / n) * i) * Math.PI) / 180;
    return [R * Math.cos(a), R * Math.sin(a)];
  });
  const mid = (k) => (Math.min(...pts.map((q) => q[k])) + Math.max(...pts.map((q) => q[k]))) / 2;
  const mx = mid(0), my = mid(1);
  return pts.map(([x, y]) => [x - mx, y - my]);
}

const n2 = (v) => +v.toFixed(2);
export function shapePath(shape, r) {
  const pts = shapePoints(shape, r);
  if (!pts) return `M${n2(r)},0A${n2(r)},${n2(r)} 0 1,1 ${n2(-r)},0A${n2(r)},${n2(r)} 0 1,1 ${n2(r)},0Z`;
  return "M" + pts.map(([x, y]) => `${n2(x)},${n2(y)}`).join("L") + "Z";
}

// half width and half height around the point
export function shapeBox(shape, r) {
  const pts = shapePoints(shape, r);
  if (!pts) return { hw: r, hh: r };
  return { hw: Math.max(...pts.map((p) => Math.abs(p[0]))), hh: Math.max(...pts.map((p) => Math.abs(p[1]))) };
}

// A type with no colour is a bug (build/fmt.test.mjs checks every type has one); draw it hollow, not as another type.
const UNKNOWN = { fill: "transparent", stroke: "var(--fg)", width: 1.5 };
// Fill and outline as CSS (the colours are site tokens, fmt.js). The ring keeps a faint fill so
// its middle still takes a tap.
export function markStyle(type) {
  const c = BACKING_COLORS[type];
  if (!c) return UNKNOWN;
  if (shapeOf(type) === "ring") return { fill: `color-mix(in srgb, ${c.stroke} 16%, transparent)`, stroke: c.stroke, width: 2 };
  return { fill: c.fill, stroke: c.stroke, width: 1.5 };
}

// ── tier bands ──

// One factor for every dot, so sizes still compare: 1 on a wide chart; on a phone, small enough
// that the widest dot fits inside its tier band.
export function sizeScale(maxHalfWidth, zoneW, gap) {
  if (!(maxHalfWidth > 0)) return 1;
  return Math.min(1, (zoneW / 2 - gap) / maxHalfWidth);
}

// x for a dot of half width hw, kept between its band's two lines; centred if it cannot fit.
export function bandX(x, hw, left, right, gap) {
  const lo = left + gap + hw, hi = right - gap - hw;
  if (lo > hi) return (left + right) / 2;
  return Math.min(hi, Math.max(lo, x));
}

// ── names on the chart ──

// "Ethena USDe / sUSDe" → "Ethena USDe": the tooltip and the table keep the full name.
export const shortName = (name) => String(name ?? "").split(/ \/ | \(/)[0].trim();

// A name on two lines, split at the space nearest the middle, for a crowded phone chart; null for one word.
export function wrapName(text) {
  const words = text.split(" ");
  if (words.length < 2) return null;
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
    if (!best || Math.abs(a.length - b.length) < Math.abs(best[0].length - best[1].length)) best = [a, b];
  }
  return best;
}

export const NAMED = 6;
const WARN = { text: "NOT RWA", kind: "warn" };

// Which dots get a label, most important first: the NOT RWA warnings (the chart's main message),
// then the names of the biggest funds by TVL. Each has its forms, tried in order: one line, two
// lines, and for a mislabeled fund the warning alone.
export function labelPlan(funds, n = NAMED) {
  const byTvl = [...funds].sort((a, b) => (b.tvl || 0) - (a.tvl || 0));
  const named = new Set(byTvl.slice(0, n).map((f) => f.slug));
  const plan = (f) => {
    const short = shortName(f.name);
    const names = [[short], wrapName(short)].filter(Boolean).map((lines) => lines.map((text) => ({ text, kind: "name" })));
    const variants = !f.mislabel ? names : named.has(f.slug) ? [...names.map((l) => [...l, WARN]), [WARN]] : [[WARN]];
    return { slug: f.slug, variants };
  };
  return [...byTvl.filter((f) => f.mislabel), ...byTvl.filter((f) => !f.mislabel && named.has(f.slug))].map(plan);
}

// Does the box {x0, y0, x1, y1}, grown by pad, touch the dot? A round dot uses its circle; a shape
// its outline (a label may sit beside a diamond's slope).
export function hitsRect(d, rect, pad) {
  const x0 = rect.x0 - pad, y0 = rect.y0 - pad, x1 = rect.x1 + pad, y1 = rect.y1 + pad;
  const pts = shapePoints(d.shape, d.r);
  if (!pts) {
    const dx = Math.max(x0 - d.x, 0, d.x - x1), dy = Math.max(y0 - d.y, 0, d.y - y1);
    return dx * dx + dy * dy < d.r * d.r;
  }
  // separating axes: the box's two and each edge's normal
  const poly = pts.map(([x, y]) => [x + d.x, y + d.y]);
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const axes = [[1, 0], [0, 1], ...poly.map(([x, y], i) => { const [x2, y2] = poly[(i + 1) % poly.length]; return [y - y2, x2 - x]; })];
  return axes.every(([ax, ay]) => {
    const p = poly.map(([x, y]) => x * ax + y * ay), q = corners.map(([x, y]) => x * ax + y * ay);
    return Math.max(...p) > Math.min(...q) && Math.max(...q) > Math.min(...p);
  });
}

const GAP = 4, DOT_PAD = 2, LABEL_PAD = 2;
const DIAG = 0.72;
// where a w×h label's top-left goes for each spot around a dot a = {x, y, hw, hh}
const SPOTS = {
  right: (a, w, h) => [a.x + a.hw + GAP, a.y - h / 2],
  left: (a, w, h) => [a.x - a.hw - GAP - w, a.y - h / 2],
  top: (a, w, h) => [a.x - w / 2, a.y - a.hh - GAP - h],
  bottom: (a, w, h) => [a.x - w / 2, a.y + a.hh + GAP],
  "top-right": (a, w, h) => [a.x + a.hw * DIAG, a.y - a.hh * DIAG - GAP - h],
  "top-left": (a, w, h) => [a.x - a.hw * DIAG - w, a.y - a.hh * DIAG - GAP - h],
  "bottom-right": (a, w, h) => [a.x + a.hw * DIAG, a.y + a.hh * DIAG + GAP],
  "bottom-left": (a, w, h) => [a.x - a.hw * DIAG - w, a.y + a.hh * DIAG + GAP],
};
const ORDER = ["right", "left", "top", "bottom", "top-right", "top-left", "bottom-right", "bottom-left"];
const TOP_FIRST = ["top", "bottom", "right", "left", "top-right", "top-left", "bottom-right", "bottom-left"];
// NOT RWA alone sits above its dot, where it always was; a name reads best beside it
export const spotsFor = (lines) => (lines.every((l) => l.kind === "warn") ? TOP_FIRST : ORDER);

// Put each label (items in order; each { key, at: its dot, variants: [{ w, h, order? }] }) at the
// first spot where it stays inside bounds and covers no dot and no label already placed; try the
// shorter form next; leave it out when nothing fits. Above or below, a label may slide sideways to
// stay inside, as long as it is still over its dot. Returns key → { variant, pos, x, y, w, h } (top-left).
export function placeLabels(items, dots, bounds) {
  const placed = new Map(), boxes = [];
  for (const it of items) {
    search: for (let v = 0; v < it.variants.length; v++) {
      const { w, h, order = ORDER } = it.variants[v];
      for (const pos of order) {
        let [x, y] = SPOTS[pos](it.at, w, h);
        if (pos === "top" || pos === "bottom") {
          x = Math.max(bounds.x0, Math.min(x, bounds.x1 - w));
          if (x > it.at.x || x + w < it.at.x) continue;
        }
        const rect = { x0: x, y0: y, x1: x + w, y1: y + h };
        if (rect.x0 < bounds.x0 || rect.y0 < bounds.y0 || rect.x1 > bounds.x1 || rect.y1 > bounds.y1) continue;
        if (dots.some((d) => hitsRect(d, rect, DOT_PAD))) continue;
        if (boxes.some((b) => rect.x0 < b.x1 + LABEL_PAD && b.x0 < rect.x1 + LABEL_PAD && rect.y0 < b.y1 + LABEL_PAD && b.y0 < rect.y1 + LABEL_PAD)) continue;
        placed.set(it.key, { variant: v, pos, x, y, w, h });
        boxes.push(rect);
        break search;
      }
    }
  }
  return placed;
}

// ── tooltip ──

// Where the tooltip (tip {w, h}) goes inside the chart box {w, h}, next to anchor {left, right,
// top, bottom} (a dot, or the pointer as a point): right, else left, else below (a phone), else
// above. Below or above never covers the dot, so a second tap still lands on it.
export function tooltipPos(anchor, tip, box) {
  const SIDE = 14, VGAP = 10, EDGE = 8;
  const midY = (anchor.top + anchor.bottom) / 2;
  const clampTop = (t) => Math.max(4, Math.min(t, box.h - tip.h - EDGE));
  if (anchor.right + SIDE + tip.w <= box.w - EDGE) return { left: anchor.right + SIDE, top: clampTop(midY - tip.h / 2) };
  if (anchor.left - SIDE - tip.w >= EDGE) return { left: anchor.left - SIDE - tip.w, top: clampTop(midY - tip.h / 2) };
  const left = Math.max(EDGE, Math.min((anchor.left + anchor.right) / 2 - tip.w / 2, box.w - tip.w - EDGE));
  if (anchor.bottom + VGAP + tip.h <= box.h - EDGE) return { left, top: anchor.bottom + VGAP };
  return { left, top: Math.max(4, anchor.top - VGAP - tip.h) };
}

// ── words ──

const LEGEND_NAMES = {
  "government-debt": "Government debt",
  "private-credit": "Private credit",
  "basis-trade/synthetic": "Basis trade / synthetic",
  "real-estate": "Real estate",
  "commodity": "Commodity",
  "equity": "Equity",
  "insurance": "Insurance",
  "mixed/other": "Mixed / other",
};
const typeName = (t) => (Object.hasOwn(LEGEND_NAMES, t) ? LEGEND_NAMES[t] : String(t ?? ""));

// The name a screen reader says for a dot: the fund, then what the dot shows.
export const dotLabel = (f) =>
  `${f.name}: yield ${fmtPct(f.apyBase)}, Tier ${f.trust_tier}, ${typeName(f.backing_type)}, TVL ${fmtTvl(f.tvl)}${f.mislabel ? ", not an RWA" : ""}`;

// One legend entry per backing type on the chart, with the chart's own shape and colour, so the
// legend always matches the dots.
export function legendHtml(funds) {
  const present = new Set(funds.map((f) => f.backing_type));
  return Object.keys(BACKING_COLORS).filter((t) => present.has(t)).map((t) => {
    const s = markStyle(t);
    return `<span class="legend-item"><svg class="legend-shape" viewBox="-7 -7 14 14" width="14" height="14" aria-hidden="true">` +
      `<path d="${shapePath(shapeOf(t), 4.5)}" style="fill:${s.fill};stroke:${s.stroke};stroke-width:${s.width}"/></svg> ${esc(typeName(t))}</span>`;
  }).join("");
}
