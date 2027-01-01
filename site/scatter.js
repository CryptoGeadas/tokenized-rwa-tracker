import { esc, fmtPct, fmtTvl } from "./format.js";
import { shapeOf, shapePath, shapeBox, markStyle, sizeScale, bandX, labelPlan, placeLabels, spotsFor, tooltipPos, dotLabel } from "./scatter-layout.js";

const MONO = "Geist Mono, ui-monospace, monospace";
// a dot's gap to its tier line, and the smallest tap target (24 px on screen) for the small dots (#75)
const BAND_GAP = 2, HIT_R = 12;
// how each way of reaching a dot opens its row (#75)
const HINT = { hover: "Click to open it in the table", tap: "Tap again to open it in the table", focus: "Press Enter to open it in the table" };
// one set of page listeners per chart: a redraw drops the old set (#75)
const listeners = new WeakMap();

// isDim(fund): true for a dot the Trust Filter chips leave out (#65); it stays, faded, behind the rest.
// onPick(slug): a click, Enter or second tap on a dot opens that fund's row (#75).
export function renderScatter(container, tooltip, funds, isDim = () => false, onPick = () => {}) {
  listeners.get(container)?.abort();
  container.innerHTML = "";
  // the redraw removed the dots, so a tooltip still open would point at nothing (#75)
  tooltip.classList.remove("visible");
  if (!funds.length) return;
  const ac = new AbortController();
  listeners.set(container, ac);

  const rect = container.getBoundingClientRect();
  const W = Math.max(rect.width, 320);
  const H = 420;
  // a phone has no room to spare on the right (#75)
  const PAD = { top: 30, right: W < 480 ? 12 : 30, bottom: 55, left: 60 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const maxYield = Math.max(...funds.map((f) => f.apyBase)) * 1.15;
  const maxTvl = Math.max(...funds.map((f) => f.tvl));
  const minR = 7, maxR = 34;

  // Dark only (site palette): muted labels, hairline grid.
  // site tokens (/site.css), set as CSS so they follow the site
  const textColor = "var(--faint)";
  const gridColor = "var(--border)";
  const axisColor = "var(--muted)";

  const svg = d3.select(container)
    .append("svg")
    .attr("class", "scatter-svg")
    .attr("viewBox", `0 0 ${W} ${H}`)
    .attr("preserveAspectRatio", "xMidYMid meet");

  const yScale = d3.scaleLinear().domain([0, maxYield]).range([PAD.top + plotH, PAD.top]);
  const rScale = (tvl) => minR + (Math.sqrt(tvl) / Math.sqrt(maxTvl)) * (maxR - minR);
  const zoneW = plotW / 4;
  const tierX = (tier) => PAD.left + zoneW * (tier - 1) + zoneW / 2;

  // Tier 4 (mislabeled) zone: a faint amber hatch, drawn first so it sits behind the dots.
  const defs = svg.append("defs");
  defs.append("pattern").attr("id", "nr-hatch").attr("width", 9).attr("height", 9)
    .attr("patternUnits", "userSpaceOnUse").attr("patternTransform", "rotate(45)")
    .append("rect").attr("width", 1).attr("height", 9).style("fill", "var(--warn)").attr("opacity", 0.14);
  svg.append("rect").attr("x", PAD.left + zoneW * 3).attr("y", PAD.top).attr("width", zoneW).attr("height", plotH)
    .attr("fill", "url(#nr-hatch)");

  const yTicks = d3.range(0, maxYield, maxYield / 4).concat(maxYield);
  svg.selectAll(".grid-line")
    .data(yTicks)
    .join("line")
    .attr("x1", PAD.left).attr("x2", W - PAD.right)
    .attr("y1", (d) => yScale(d)).attr("y2", (d) => yScale(d))
    .style("stroke", gridColor).attr("stroke-width", 1);

  for (let t = 1; t < 4; t++) {
    svg.append("line")
      .attr("class", "tier-line")
      .attr("x1", PAD.left + zoneW * t).attr("x2", PAD.left + zoneW * t)
      .attr("y1", PAD.top).attr("y2", PAD.top + plotH)
      .style("stroke", gridColor).attr("stroke-dasharray", "4,4");
  }

  svg.selectAll(".y-label")
    .data(yTicks)
    .join("text")
    .attr("x", PAD.left - 8).attr("y", (d) => yScale(d) + 4)
    .attr("text-anchor", "end")
    .style("fill", textColor).attr("font-size", 11).attr("font-family", MONO)
    .text((d) => d.toFixed(1) + "%");

  svg.append("text")
    .attr("transform", `translate(14, ${PAD.top + plotH / 2}) rotate(-90)`)
    .attr("text-anchor", "middle")
    .style("fill", axisColor).attr("font-size", 10)
    .attr("font-family", MONO).attr("font-weight", 500)
    .text("YIELD (apyBase)");

  const tierLabels = [
    { tier: 1, line1: "Tier 1", line2: "High trust" },
    { tier: 2, line1: "Tier 2", line2: "Moderate" },
    { tier: 3, line1: "Tier 3", line2: "Low trust" },
    { tier: 4, line1: "Tier 4", line2: "Mislabeled" },
  ];
  tierLabels.forEach((t) => {
    const cx = tierX(t.tier);
    svg.append("text").attr("x", cx).attr("y", H - 24).attr("text-anchor", "middle")
      .style("fill", axisColor).attr("font-size", 10)
      .attr("font-family", MONO).attr("font-weight", 600)
      .text(t.line1);
    svg.append("text").attr("x", cx).attr("y", H - 10).attr("text-anchor", "middle")
      .style("fill", textColor).attr("font-size", 9).attr("font-family", MONO)
      .text(t.line2);
  });

  // Knuth multiplicative hash for deterministic jitter
  const jitterSeed = {};
  funds.forEach((f, i) => { jitterSeed[f.slug] = ((i * 2654435761) % 1000) / 1000 - 0.5; });

  // Each dot's shape, size and place. On a phone every dot shrinks by one factor so the widest
  // fits its tier band, and each is kept off its band's lines (#75).
  const k = sizeScale(Math.max(...funds.map((f) => shapeBox(shapeOf(f.backing_type), rScale(f.tvl)).hw)), zoneW, BAND_GAP);
  const geo = new Map(funds.map((f) => {
    const shape = shapeOf(f.backing_type), r = rScale(f.tvl) * k, { hw, hh } = shapeBox(shape, r);
    const tier = f.trust_tier ?? 4, left = PAD.left + zoneW * (tier - 1);
    const x = bandX(tierX(tier) + jitterSeed[f.slug] * zoneW * 0.5, hw, left, left + zoneW, BAND_GAP);
    return [f.slug, { shape, r, hw, hh, x, y: yScale(f.apyBase) }];
  }));
  const at = (f) => geo.get(f.slug);

  // Each dot is a button (#75): Tab reaches it, its name says what it shows.
  const dots = svg.selectAll(".dot")
    .data(funds)
    .join("g")
    .attr("class", "dot")
    .classed("dim", isDim)
    .attr("transform", (f) => `translate(${at(f).x},${at(f).y})`)
    .attr("role", "button")
    .attr("tabindex", 0)
    .attr("aria-label", (f) => dotLabel(f));
  // the dots still chosen draw on top of the faded ones
  dots.filter((f) => !isDim(f)).raise();

  // an unseen 24 px target under a small dot, so a finger can hit it (#75); a chart drawn under 320 px is scaled down, so grow it back
  const hitR = HIT_R * Math.max(1, rect.width > 0 ? W / rect.width : 1);
  dots.filter((f) => at(f).hw < hitR).append("circle").attr("class", "dot-hit").attr("r", hitR).style("fill", "transparent");
  dots.append("path")
    .attr("class", "dot-shape")
    .attr("d", (f) => shapePath(at(f).shape, at(f).r))
    .style("fill", (f) => markStyle(f.backing_type).fill)
    .style("stroke", (f) => markStyle(f.backing_type).stroke)
    .attr("stroke-width", (f) => markStyle(f.backing_type).width);
  // shown on keyboard focus and on the tapped dot (styles.css)
  dots.append("path").attr("class", "dot-ring").attr("d", (f) => shapePath(at(f).shape, at(f).r + 4));

  // Names for the biggest funds and NOT RWA for the mislabeled ones (#75). Each is measured, then
  // put where it covers no dot; on a phone some find no room and are left out.
  const drawLabel = (parent, lines, anchor = "start", w = 0) => {
    const g = parent.append("g").attr("class", "dot-label");
    const x = anchor === "middle" ? w / 2 : anchor === "end" ? w : 0;
    lines.forEach((l, i) => {
      g.append("text").attr("x", x).attr("y", i * 13).attr("text-anchor", anchor)
        .attr("class", l.kind === "warn" ? "dot-label-warn" : "dot-label-name")
        .text(l.text);
    });
    return g;
  };
  const plan = labelPlan(funds);
  const sizes = new Map(plan.map((p) => [p.slug, p.variants.map((lines) => {
    const g = drawLabel(svg, lines);
    const b = g.node().getBBox();
    g.remove();
    return { w: b.width, h: b.height, dx: b.x, dy: b.y, order: spotsFor(lines) };
  })]));
  const dotBoxes = funds.map(at);
  const bounds = { x0: PAD.left + 2, y0: 2, x1: W - 2, y1: PAD.top + plotH - 2 };
  const placed = placeLabels(plan.map((p) => ({ key: p.slug, at: geo.get(p.slug), variants: sizes.get(p.slug) })), dotBoxes, bounds);
  dots.each(function (f) {
    const spot = placed.get(f.slug);
    if (!spot) return;
    const lines = plan.find((p) => p.slug === f.slug).variants[spot.variant];
    const size = sizes.get(f.slug)[spot.variant];
    const anchor = spot.pos.endsWith("left") ? "end" : spot.pos === "top" || spot.pos === "bottom" ? "middle" : "start";
    drawLabel(d3.select(this), lines, anchor, size.w)
      .attr("transform", `translate(${spot.x - at(f).x - size.dx},${spot.y - at(f).y - size.dy})`);
  });

  // ── tooltip: hover (mouse), focus (keyboard), tap (touch) ──
  const wrap = container.closest(".scatter-wrap");
  let open = null; // { slug, how }
  let byPointer = false; // this focus came from a press, not from Tab
  let pointerType = "mouse";

  function show(f, how) {
    const mislabelLine = f.mislabel ? `<div class="tt-mislabel">⚠ NOT AN RWA</div>` : "";
    tooltip.innerHTML =
      `<div class="tt-name">${esc(f.name)}</div>${mislabelLine}` +
      `<div class="tt-row">${esc(f.issuer)} · Tier ${f.trust_tier}</div>` +
      `<div class="tt-row">${fmtPct(f.apyBase)} · ${fmtTvl(f.tvl)}${f.tvlPartial ? " (partial)" : ""}</div>` +
      `<div class="tt-hint">${HINT[how]}</div>`;
    tooltip.classList.add("visible");
    open = { slug: f.slug, how };
    dots.classed("is-open", (d) => d.slug === f.slug && how !== "hover");
  }
  function hide() {
    tooltip.classList.remove("visible");
    open = null;
    dots.classed("is-open", false);
  }
  // r: a rect on the page (a dot's shape, or the pointer as a point)
  function moveTo(r) {
    const w = wrap.getBoundingClientRect();
    const a = { left: r.left - w.left, right: r.right - w.left, top: r.top - w.top, bottom: r.bottom - w.top };
    const p = tooltipPos(a, { w: tooltip.offsetWidth, h: tooltip.offsetHeight }, { w: w.width, h: w.height });
    tooltip.style.left = p.left + "px";
    tooltip.style.top = p.top + "px";
  }
  const pointAt = (e) => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY });
  const shapeRect = (node) => node.querySelector(".dot-shape").getBoundingClientRect();

  dots.on("pointerdown", (e) => { byPointer = true; pointerType = e.pointerType; })
    .on("pointerenter", function (e, f) {
      if (e.pointerType === "touch") return;
      show(f, "hover");
      moveTo(pointAt(e));
    })
    .on("pointermove", (e) => { if (e.pointerType !== "touch" && open?.how === "hover") moveTo(pointAt(e)); })
    .on("pointerleave", (e, f) => { if (e.pointerType !== "touch" && open?.slug === f.slug && open.how === "hover") hide(); })
    // mouse: a click opens the row. Touch: the first tap shows the tooltip, a second tap on the same dot opens the row.
    .on("click", function (e, f) {
      byPointer = false;
      if (pointerType === "touch" && !(open?.slug === f.slug && open.how === "tap")) {
        show(f, "tap");
        moveTo(shapeRect(this));
        return;
      }
      hide();
      onPick(f.slug);
    })
    .on("focus", function (e, f) {
      if (byPointer) return;
      show(f, "focus");
      moveTo(shapeRect(this));
    })
    .on("blur", (e, f) => { if (open?.slug === f.slug) hide(); })
    .on("keydown", (e, f) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      hide();
      onPick(f.slug);
    });

  // never stuck open: a tap or click anywhere else, or Escape, closes it
  document.addEventListener("pointerdown", (e) => {
    if (open && !(container.contains(e.target) && e.target.closest(".dot"))) hide();
  }, { signal: ac.signal });
  document.addEventListener("keydown", (e) => {
    byPointer = false;
    if (e.key === "Escape" && open) hide();
  }, { signal: ac.signal });

  // label sizes were measured in the fallback font if Geist was still loading: measure again once it is in
  if (document.fonts?.status === "loading") {
    document.fonts.ready.then(() => { if (!ac.signal.aborted) renderScatter(container, tooltip, funds, isDim, onPick); });
  }
}
