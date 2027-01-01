import { esc, fmtPct, fmtTvl } from "./format.js";
import { BACKING_COLORS } from "./fmt.js";

// A type with no color is a bug (build/fmt.test.mjs checks every type has one); draw it hollow, not as another type.
const UNKNOWN = { fill: "transparent", stroke: "var(--fg)" };
const MONO = "Geist Mono, ui-monospace, monospace";

// isDim(fund): true for a dot the Trust Filter chips leave out (#65); it stays, faded, behind the rest
export function renderScatter(container, tooltip, funds, isDim = () => false) {
  container.innerHTML = "";
  if (!funds.length) return;

  const rect = container.getBoundingClientRect();
  const W = Math.max(rect.width, 320);
  const H = 420;
  const PAD = { top: 30, right: 30, bottom: 55, left: 60 };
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

  const dots = svg.selectAll(".dot")
    .data(funds)
    .join("g")
    .attr("class", "dot")
    .classed("dim", isDim)
    .attr("transform", (f) => {
      const jitter = jitterSeed[f.slug] * zoneW * 0.5;
      const x = tierX(f.trust_tier ?? 4) + jitter;
      const y = yScale(f.apyBase);
      return `translate(${x},${y})`;
    });
  // the dots still chosen draw on top of the faded ones
  dots.filter((f) => !isDim(f)).raise();

  dots.append("circle")
    .attr("r", (f) => rScale(f.tvl))
    .style("fill", (f) => (BACKING_COLORS[f.backing_type] || UNKNOWN).fill)
    .style("stroke", (f) => (BACKING_COLORS[f.backing_type] || UNKNOWN).stroke)
    .attr("stroke-width", 1.5)
    .style("cursor", "pointer");

  dots.filter((f) => f.mislabel)
    .append("text")
    .attr("y", (f) => -rScale(f.tvl) - 5)
    .attr("text-anchor", "middle")
    .style("fill", "var(--warn)").attr("font-size", 10)
    .attr("font-family", MONO).attr("font-weight", 500)
    .text("NOT RWA");

  dots.on("mouseenter", function (event, f) {
    const mislabelLine = f.mislabel ? `<div class="tt-mislabel">⚠ NOT AN RWA</div>` : "";
    tooltip.innerHTML =
      `<div class="tt-name">${esc(f.name)}</div>${mislabelLine}` +
      `<div class="tt-row">${esc(f.issuer)} · Tier ${f.trust_tier}</div>` +
      `<div class="tt-row">${fmtPct(f.apyBase)} · ${fmtTvl(f.tvl)}${f.tvlPartial ? " (partial)" : ""}</div>`;
    tooltip.classList.add("visible");
  })
  .on("mousemove", function (event) {
    const wrap = container.closest(".scatter-wrap").getBoundingClientRect();
    let left = event.clientX - wrap.left + 14;
    let top = event.clientY - wrap.top - 20;
    const tw = tooltip.offsetWidth;
    const th = tooltip.offsetHeight;
    if (left + tw > wrap.width - 8) left = event.clientX - wrap.left - tw - 14;
    if (top + th > wrap.height - 8) top = wrap.height - th - 8;
    if (top < 4) top = 4;
    tooltip.style.left = left + "px";
    tooltip.style.top = top + "px";
  })
  .on("mouseleave", () => { tooltip.classList.remove("visible"); });
}
