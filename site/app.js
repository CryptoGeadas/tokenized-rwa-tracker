import { esc, fmtTvl } from "./format.js";
import { chainName, tvlCell, backingBadge, BACKING_COLORS } from "./fmt.js";
import { renderScatter } from "./scatter.js";
import { legendHtml } from "./scatter-layout.js";
import { renderTable, nextSort } from "./table.js";
import { flagTagsHtml } from "./flows.js";
import { renderStrip } from "./strip.js";
import { anyActive, keepShownFilters, parseFilters, filtersQuery, toggleFilter, clearFilters, matches, filterFunds, filtersHtml, noMatchHtml } from "./filters.js";
import { LANE_LABELS, fmtStamp, secondaryLabel, shownLanes, lanesLabel } from "./summary.js";
import { chartFunds, missingLineHtml } from "./chart-missing.js";

const $ = (s) => document.querySelector(s);
// filters (#65): the Trust Filter chips, read from the URL so a shared link opens the same view
const state = { data: null, sortKey: "trust_tier", sortDir: "asc", expandedSlug: null, filters: parseFilters(location.search) };
// the build's switches (#21: Money flows card, off until go-live)
const tableOpts = () => ({ flowsCard: state.data?.config?.flowsCard === true });

// ─── Data loading ──────────────────────────────────────────────────────────

async function load() {
  try {
    const res = await fetch("./data/latest.json", { cache: "no-cache" });
    state.data = await res.json();
  } catch {
    $("#scatter-section").innerHTML = `<p style="color:var(--muted);padding:20px">No data — run <code>node build/build.mjs</code> first.</p>`;
    return;
  }
  // a link may name a backing type the table no longer has (#65): drop it and tidy the URL
  state.filters = keepShownFilters(state.filters, state.data.mainStage);
  history.replaceState(null, "", (filtersQuery(state.filters, location.search) || location.pathname) + location.hash);
  rerender();
  renderChartMissing();
  // the legend names each backing type on the chart, with its shape (#75)
  $("#legend-types").innerHTML = legendHtml(chartFunds(state.data.mainStage));
  // #29, behind the flowsCard switch; a bad record must never stop the rest of the page
  try { renderStrip($("#flows-strip"), state.data); } catch (e) { console.error("flows strip:", e); const el = $("#flows-strip"); el.innerHTML = `<div class="fl-strip"><p class="fl-strip-quiet">Money flows unavailable right now.</p></div>`; el.hidden = !state.data?.config?.flowsCard; }
  renderUnclassified();
  renderSecondary();
  renderSmaller();
  renderFooter();
  renderSummary();
}

// The hero's coverage panel (once per data load).
function renderSummary() {
  const panel = $("#rwa-panel");
  const d = state.data;
  if (!panel || !d?.stats) return;
  const s = d.stats;
  const set = (k, v) => { const el = panel.querySelector(`[data-${k}]`); if (el) el.textContent = v; };
  set("main", s.mainStageCount);
  set("secondary", s.secondaryCount);
  set("secondary-label", secondaryLabel(s.secondaryCount));
  set("review", s.unclassifiedCount);
  set("smaller", Array.isArray(d.smaller) ? d.smaller.length : "—");
  const review = panel.querySelector("[data-review]");
  if (review) review.style.color = s.unclassifiedCount > 0 ? "var(--warn)" : "var(--accent)";
  const when = new Date(d.generatedAt);
  const ageH = Math.round((Date.now() - when) / 3.6e6);
  const age = panel.querySelector("[data-age]");
  age.innerHTML = `<span class="dot-live${ageH > 36 ? " warn" : ""}" aria-hidden="true"></span>${Number.isFinite(ageH) ? `${ageH}h old` : "—"}`;
  age.classList.toggle("stale", ageH > 36);
  // same rule as the coverage line under the table: only claim "all reviewed" when it is true
  const c = s.coverage;
  const allReviewed = c && Array.isArray(d.unclassified) && d.unclassified.length === 0 && c.overLine === c.classifiedOverLine;
  const cov = panel.querySelector("[data-coverage]");
  const stamp = `data ${fmtStamp(d.generatedAt)}`;
  if (cov) cov.textContent = allReviewed
    ? `All funds over $50M on DefiLlama reviewed · ${c.classifiedTvlShare == null ? "share of RWA TVL unknown" : `${Math.round(c.classifiedTvlShare * 100)}% of TVL in its RWA funds over $5M`} · ${stamp}`
    : `${s.unclassifiedCount} fund${s.unclassifiedCount === 1 ? "" : "s"} over $50M waiting for review · ${stamp}`;
}

function rerender() {
  $("#table-filters").innerHTML = filtersHtml(state.data.mainStage, state.filters);
  drawScatter();
  drawTable();
}

// the chart keeps every dot; the ones the chips leave out are faded. A dot opens its row like a name under the chart (#75).
let chartW = 0;
function drawScatter() {
  chartW = $("#scatter-chart").clientWidth;
  renderScatter($("#scatter-chart"), $(".scatter-tooltip"), chartFunds(state.data.mainStage), (f) => !matches(f, state.filters), openFundRow);
}

// The funds with no dot, named under the chart (#71). The chips fade dots but never remove them,
// so the line uses every fund and is drawn once per data load.
function renderChartMissing() {
  const el = $("#chart-missing");
  const html = missingLineHtml(state.data.mainStage);
  el.innerHTML = html;
  el.hidden = !html;
}

// A name under the chart (#71): open that fund's row and bring it into view. A fund the chips
// hide has no row, so clear the chips first rather than do nothing.
function openFundRow(slug) {
  const fund = state.data.mainStage.find((f) => f.slug === slug);
  if (!fund) return;
  const button = `.row-toggle[aria-controls="detail-${CSS.escape(slug)}"]`;
  state.expandedSlug = slug;
  if (matches(fund, state.filters)) drawTable(); else setFilters(clearFilters(), button);
  $(button)?.closest("tr").scrollIntoView({ block: "start" });
  // keyboard users land on the opened row, as after a click on the row itself (#22)
  $(button)?.focus({ preventScroll: true });
}

function drawTable() {
  const shown = filterFunds(state.data.mainStage, state.filters);
  // the no-match box only when a filter is on: an empty snapshot is not a filter result
  renderTable($("#table-container"), shown, state.sortKey, state.sortDir, state.expandedSlug, { ...tableOpts(), emptyHtml: anyActive(state.filters) ? noMatchHtml() : undefined });
}

// A chip press or Clear: redraw, keep the choice in the URL, and put focus back where it was,
// because the redraw replaced the buttons.
function setFilters(filters, focusSelector) {
  state.filters = filters;
  history.replaceState(null, "", (filtersQuery(state.filters, location.search) || location.pathname) + location.hash);
  rerender();
  $(focusSelector)?.focus();
}

// ─── Unclassified section ──────────────────────────────────────────────────

const UNCL_VISIBLE = 15;

const unclRows = (list) => list.map((u) =>
  `<div class="uncl-row"><a class="uncl-name" href="${esc(u.url || `https://defillama.com/protocol/${u.slug}`)}" rel="noopener" target="_blank">${esc(u.name)} ↗</a><span class="uncl-chains">${esc((u.chains || []).join(", "))}</span><span class="uncl-tvl">${fmtTvl(u.tvl)}</span></div>`
).join("");

// In review: unclassified funds over $50M. When there are none, the coverage line shows instead.
function renderUnclassified() {
  // The filter only matters for a snapshot built before the $50M line existed.
  const items = (state.data.unclassified || []).filter((u) => u.tvl >= 50e6);
  const section = $("#unclassified-section");
  renderCoverage();
  if (!items.length) { section.style.display = "none"; return; }
  section.style.display = "block";

  state.unclExpanded = false;


  const listEl = $("#unclassified-list");
  const toggleBtn = $("#uncl-toggle");

  const update = () => {
    const visible = state.unclExpanded ? items : items.slice(0, UNCL_VISIBLE);
    listEl.innerHTML = unclRows(visible);
    if (items.length > UNCL_VISIBLE) {
      toggleBtn.style.display = "inline-flex";
      toggleBtn.textContent = state.unclExpanded
        ? "Show less"
        : `Show ${items.length - UNCL_VISIBLE} more`;
    } else {
      toggleBtn.style.display = "none";
    }
  };

  toggleBtn.onclick = () => { state.unclExpanded = !state.unclExpanded; update(); };
  update();
}

// Shown only when the build's own numbers say every fund over $50M is classified.
function renderCoverage() {
  const el = $("#coverage-line");
  const c = state.data.stats?.coverage;
  const allReviewed = c && Array.isArray(state.data.unclassified) && state.data.unclassified.length === 0 && c.overLine === c.classifiedOverLine;
  if (!allReviewed) { el.style.display = "none"; return; }
  const share = c.classifiedTvlShare == null ? "share of RWA TVL unknown" : `${Math.round(c.classifiedTvlShare * 100)}% of TVL in its RWA funds over $5M`;
  const day = new Date(state.data.generatedAt).toISOString().slice(0, 10);
  el.textContent = `All funds over $50M on DefiLlama reviewed · ${c.classifiedOverLine} funds, ${share} · checked ${day}`;
  el.style.display = "block";
}

function renderSmaller() {
  const items = state.data.smaller || [];
  const section = $("#smaller-section");
  if (!items.length) { section.style.display = "none"; return; }
  section.style.display = "block";
  $("#smaller-summary").textContent = `Smaller funds, not reviewed (${items.length})`;
  $("#smaller-list").innerHTML = unclRows(items);
}

// ─── Secondary lane tables ────────────────────────────────────────────────

const LANE_COLS = [
  { key: "name", label: "Fund" },
  { key: "issuer", label: "Issuer" },
  { key: "backing_type", label: "Backing" },
  { key: "tvl", label: "TVL", cls: "num" },
  { key: "chains", label: "Chains", cls: "chains-cell" },
  { key: "one_liner", label: "One-liner" },
];

function renderSecondary() {
  const lanes = state.data.secondaryLanes || {};
  const section = $("#secondary-section");
  const container = $("#secondary-lanes");

  const laneKeys = shownLanes(lanes);
  if (!laneKeys.length) { section.style.display = "none"; return; }
  section.style.display = "block";
  // the header names only the lanes shown below (#74)
  const head = section.querySelector("[data-lanes]");
  if (head) head.textContent = lanesLabel(lanes);

  container.innerHTML = laneKeys.map((key) => {
    const funds = lanes[key].slice().sort((a, b) => (b.tvl || 0) - (a.tvl || 0)).slice(0, 10);
    const ths = LANE_COLS.map((c) =>
      `<th class="${c.cls || ""}">${c.label}</th>`
    ).join("");
    const rows = funds.map((f) =>
      `<tr>
        <td class="name-cell">${esc(f.name)}${f.holds?.length ? `<span class="wrapper-tag" title="Holds other RWA tokens">wrapper</span>` : ""}${tableOpts().flowsCard ? flagTagsHtml(f) : ""}</td>
        <td>${esc(f.issuer)}</td>
        <td>${backingBadge(f.backing_type)}</td>
        <td class="num">${tvlCell(f)}</td>
        <td class="chains-cell">${esc((f.chains || []).map(chainName).join(", "))}</td>
        <td class="oneliner">${esc(f.one_liner)}${f.holds?.length ? `<br>Holds: ${esc(f.holds.map((h) => h.name).join(", "))}` : ""}</td>
      </tr>`
    ).join("");
    return `<div class="lane-block">
      <div class="lane-title">${LANE_LABELS[key] || key} <span class="lane-count">${funds.length} fund${funds.length !== 1 ? "s" : ""}</span></div>
      <table class="lane-tbl"><thead><tr>${ths}</tr></thead><tbody>${rows}</tbody></table>
    </div>`;
  }).join("");
}

// ─── Footer ────────────────────────────────────────────────────────────────

function renderFooter() {
  const d = state.data;
  const when = new Date(d.generatedAt);
  const ageH = Math.round((Date.now() - when) / 3.6e6);
  const s = d.stats;
  const stamp = fmtStamp(d.generatedAt);
  $("#foot").innerHTML = `
    ${s.mainStageCount} main-stage · ${s.secondaryCount} secondary · ${s.unclassifiedCount} in review ·${Array.isArray(d.smaller) ? ` ${d.smaller.length} smaller, not reviewed ·` : ""}
    data ${ageH}h old (${stamp}) ·
    source <a href="https://defillama.com">DefiLlama</a> ·
    <a href="./data/latest.json">raw JSON</a> ·
    <a href="methodology.html">methodology</a>
    <div style="margin-top:6px">Classification is editorial opinion, not financial advice.</div>`;

  // shared site footer: the tool fills its own data-health line
  const line = $("[data-tool-dataline]");
  if (line) line.textContent = `Data as of ${stamp} · Source: DefiLlama · Funds tracked: ${s.mainStageCount + s.secondaryCount + s.unclassifiedCount + (Array.isArray(d.smaller) ? d.smaller.length : 0)} · Not financial advice`;
  $("[data-tool-dot]")?.classList.toggle("stale", ageH > 36);
}

// ─── Event handlers ───────────────────────────────────────────────────────

document.addEventListener("click", (e) => {
  const fundLink = e.target.closest("#chart-missing a[data-fund]");
  if (fundLink) {
    e.preventDefault();
    openFundRow(fundLink.dataset.fund);
    return;
  }
  const chip = e.target.closest(".fchip[data-group]");
  if (chip) {
    const { group, value } = chip.dataset;
    setFilters(toggleFilter(state.filters, group, value), `.fchip[data-group="${group}"][data-value="${CSS.escape(value)}"]`);
    return;
  }
  if (e.target.closest(".filter-clear")) {
    setFilters(clearFilters(), ".fchip[data-group]");
    return;
  }
  const th = e.target.closest(".tbl th[data-sort]");
  if (th) {
    const key = th.dataset.sort;
    // a new column starts in its own direction: Yield highest first, Tier at Tier 1 (#78)
    Object.assign(state, nextSort(state, key));
    drawTable();
    // keyboard users (#78): the redraw replaced the header, so put focus back on its button
    if (e.target.closest(".sort-btn")) $(`.tbl th[data-sort="${CSS.escape(key)}"] .sort-btn`)?.focus();
    return;
  }
  const tr = e.target.closest(".tbl tbody tr[data-slug]");
  if (tr) {
    const slug = tr.dataset.slug;
    state.expandedSlug = state.expandedSlug === slug ? null : slug;
    drawTable();
    // keyboard users (#22): the redraw replaced the row, so put focus back on its button
    if (e.target.closest(".row-toggle")) $(`.row-toggle[aria-controls="detail-${CSS.escape(slug)}"]`)?.focus();
  }
});

// a phone fires resize when its address bar hides on scroll: redraw only for a new width, so a tapped tooltip stays open (#75)
window.addEventListener("resize", () => {
  if (state.data && $("#scatter-chart").clientWidth !== chartW) drawScatter();
});

load();
