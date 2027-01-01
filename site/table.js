import { esc, fmtPct, fmtTvl } from "./format.js";
import { chainName, tvlCell, backingBadge, tierBadge, BACKING_COLORS } from "./fmt.js";
import { flowsCardHtml, flagTagsHtml } from "./flows.js";

const COLS = [
  { key: "name", label: "Fund" },
  { key: "issuer", label: "Issuer", cls: "issuer-cell" },
  { key: "backing_type", label: "Backing", cls: "backing-cell" },
  { key: "apyBase", label: "Yield", cls: "num" },
  { key: "tvl", label: "TVL", cls: "num" },
  { key: "chains", label: "Chains", cls: "chains-cell" },
  { key: "trust_tier", label: "Tier", cls: "num" },
  { key: "one_liner", label: "What you're actually holding", cls: "oneliner" },
];

const WRAPPER_LABELS = {
  "regulated-fund": "Regulated fund",
  "on-chain-pool": "On-chain pool",
  protocol: "Protocol",
  none: "None",
  LLC: "LLC",
  note: "Note (a debt of the issuer)",
  "token-wrapper": "Wrapper (holds other RWA tokens)",
};

const REDEMPTION_LABELS = {
  daily: "Daily",
  instant: "Instant",
  "epoch-based": "Epoch-based",
  variable: "Variable",
  varies: "Varies",
  "secondary-market": "Secondary market",
  "market-hours": "Market hours",
};

// No yield figure means one of two things (#70): the registry says holding the token pays
// nothing (pays_no_yield), or we do not know the yield. Unknown is not none. A snapshot from
// before #70 has no pays_no_yield, so a fund with no figure there reads Unknown.
export function yieldKind(f) {
  if (f.pays_no_yield === true) return "none";
  return typeof f.apyBase === "number" && Number.isFinite(f.apyBase) ? "figure" : "unknown";
}
const YIELD_WORD = { none: "No yield", unknown: "Unknown" };
// figures first in either sort direction, then No yield, then Unknown
const YIELD_GROUP = { figure: 0, none: 1, unknown: 2 };

// A first press on a header (#78): amounts start highest first, text A to Z, and Tier at Tier 1,
// because a tier is a rank, not an amount. A column not listed here (the holding text) has no sort.
export const FIRST_DIR = { name: "asc", issuer: "asc", backing_type: "asc", apyBase: "desc", tvl: "desc", chains: "desc", trust_tier: "asc" };

// a press on the column in use flips it; a press on another starts that one in its own direction (#78)
export function nextSort({ sortKey, sortDir }, key) {
  if (sortKey === key) return { sortKey: key, sortDir: sortDir === "asc" ? "desc" : "asc" };
  return { sortKey: key, sortDir: FIRST_DIR[key] };
}

function yieldCell(f) {
  const kind = yieldKind(f);
  return kind === "figure" ? fmtPct(f.apyBase) : `<span class="yield-missing">${YIELD_WORD[kind]}</span>`;
}

// the open row says why there is no figure
function yieldWhy(f) {
  const kind = yieldKind(f);
  if (kind === "none") return "No yield. Holding this token pays nothing.";
  if (kind === "unknown") return f.poolCount > 0 ? "Unknown. DefiLlama lists pools for this fund, but no yield figure." : "Unknown. No yield pool for this fund on DefiLlama.";
  return null;
}

// the value a column sorts on, or null when the fund has none (#78)
function sortVal(f, key) {
  if (key === "chains") return f.chains?.length || null;
  // Backing goes A to Z by the word on its badge, not the registry key (#78)
  if (key === "backing_type") return f.backing_type ? (BACKING_COLORS[f.backing_type]?.label || f.backing_type).toLowerCase() : null;
  if (key === "name" || key === "issuer") return f[key] ? String(f[key]).toLowerCase() : null;
  return typeof f[key] === "number" && Number.isFinite(f[key]) ? f[key] : null;
}

// rows with no value go last in either direction (#78); for Yield, No yield comes before Unknown (#70)
const sortGroup = (f, key) => key === "apyBase" ? YIELD_GROUP[yieldKind(f)] : sortVal(f, key) == null ? 1 : 0;

function renderDetailCard(f, colCount, opts) {
  const tierHtml = f.trust_tier != null
    ? `${tierBadge(f.trust_tier)} <span style="margin-left:6px;font-size:13px;color:var(--muted)">Tier ${f.trust_tier}</span>`
    : `<span style="font-size:13px;color:var(--muted)">Not rated</span>`;
  const overrideHtml = f.tier_overrides
    ? `<div class="override-note">${esc(f.tier_overrides)}</div>`
    : "";
  const mislabelHtml = f.mislabel
    ? `<div class="detail-item"><div class="dk">Mislabel</div><div class="dv"><span class="mislabel-badge">&#9888; Not RWA</span></div></div>`
    : "";

  const holdsHtml = f.holds?.length
    ? `<div class="detail-item full"><div class="dk">Holds</div><div class="dv">${f.holds.map((h) => esc(h.name)).join(", ")}</div></div>`
    : "";

  const partialHtml = f.tvlPartial
    ? `<div class="detail-item full"><div class="dk">TVL is partial</div><div class="dv">${esc(f.tvlPartial)}</div></div>`
    : "";

  // TVL counted from on-chain supply (#58): show where the money is
  const byChainHtml = f.tvlByChain
    ? `<div class="detail-item full"><div class="dk">TVL by chain</div><div class="dv">${Object.entries(f.tvlByChain).map(([c, v]) => `${esc(chainName(c))} ${fmtTvl(v)}`).join(" · ")}. Counted on-chain: each token's supply × its price.</div></div>`
    : "";

  // a chain DefiLlama's pools miss, added to its total (#61)
  const addedHtml = f.tvlAdded
    ? `<div class="detail-item full"><div class="dk">Added to DefiLlama's TVL</div><div class="dv">${Object.entries(f.tvlAdded).map(([c, v]) => `${esc(chainName(c))} ${fmtTvl(v)}`).join(" · ")}. Its pools do not include it, so we count it on-chain: each token's supply × its price.</div></div>`
    : "";

  const why = yieldWhy(f);
  const yieldHtml = why ? `<div class="detail-item full"><div class="dk">Yield</div><div class="dv">${why}</div></div>` : "";

  return `<tr class="detail-row" id="detail-${esc(f.slug)}"><td colspan="${colCount}">
    <div class="detail-card">
      <div class="detail-grid">
        <div class="detail-item">
          <div class="dk">Trust Tier</div>
          <div class="dv">${tierHtml}${overrideHtml}</div>
        </div>
        <div class="detail-item">
          <div class="dk">Wrapper</div>
          <div class="dv">${esc(WRAPPER_LABELS[f.wrapper] || f.wrapper || "—")}</div>
        </div>
        <div class="detail-item">
          <div class="dk">Jurisdiction</div>
          <div class="dv">${esc(f.jurisdiction || "—")}</div>
        </div>
        <div class="detail-item">
          <div class="dk">Redemption</div>
          <div class="dv">${esc(REDEMPTION_LABELS[f.redemption] || f.redemption || "—")}</div>
        </div>
        <div class="detail-item">
          <div class="dk">Chains</div>
          <div class="dv">${(f.chains || []).map((c) => esc(chainName(c))).join(", ") || "—"}</div>
        </div>
        ${mislabelHtml}
        ${yieldHtml}
        ${partialHtml}
        ${byChainHtml}
        ${addedHtml}
        ${holdsHtml}
        <div class="detail-item full">
          <div class="dk">What you're actually holding</div>
          <div class="dv editorial">${esc(f.one_liner || "—")}</div>
        </div>
        ${opts.flowsCard ? safeCard(f) : ""}
      </div>
    </div>
  </td></tr>`;
}

// a bad flows record must never stop the table (#32): that card says unavailable instead
function safeCard(f) {
  try { return flowsCardHtml(f); }
  catch (e) { console.error("flows card:", e); return flowsCardHtml({ ...f, flows: { status: "unavailable" } }); }
}

// opts.flowsCard: the snapshot's switch for the Money flows card (#21)
// opts.emptyHtml: what to show when no fund is left (#65: the filters matched nothing)
export function renderTable(container, funds, sortKey, sortDir, expandedSlug, opts = {}) {
  if (!funds.length && opts.emptyHtml) { container.innerHTML = opts.emptyHtml; return; }
  const sorted = funds.slice();
  const dir = sortDir === "asc" ? 1 : -1;
  sorted.sort((a, b) => {
    // a fund with no value never jumps to the top when the direction flips (#70, #78)
    const ga = sortGroup(a, sortKey), gb = sortGroup(b, sortKey);
    if (ga !== gb) return ga - gb;
    if (ga === 0) {
      const va = sortVal(a, sortKey), vb = sortVal(b, sortKey);
      if (va < vb) return -dir;
      if (va > vb) return dir;
    }
    return (b.tvl || 0) - (a.tvl || 0);
  });

  const ths = COLS.map((c) => {
    // sorting the holding text has no use, so its header stays plain text (#78)
    if (!Object.hasOwn(FIRST_DIR, c.key)) return `<th class="${c.cls || ""}">${c.label}</th>`;
    const active = sortKey === c.key;
    // a button, so Tab reaches it (#78). aria-sort on the active header says the order, so the
    // signs are hidden from screen readers; the others keep a ↕ that CSS shows on hover and focus
    const aria = active ? ` aria-sort="${sortDir === "asc" ? "ascending" : "descending"}"` : "";
    const caret = active ? `<span class="caret" aria-hidden="true">${sortDir === "asc" ? "&#9650;" : "&#9660;"}</span>` : `<span class="caret idle" aria-hidden="true">&#8597;</span>`;
    return `<th class="${c.cls || ""} ${active ? "active" : ""}" data-sort="${c.key}"${aria}><button type="button" class="sort-btn">${c.label}${caret}</button></th>`;
  }).join("");

  const rows = sorted.map((f) => {
    const mislabelBadge = f.mislabel ? ` <span class="mislabel-badge">⚠ Not RWA</span>` : "";
    const wrapperTag = f.holds?.length ? `<span class="wrapper-tag" title="Holds other RWA tokens">wrapper</span>` : "";
    // a phone hides the Backing column and shows this copy under the name instead, so Tier fits on
    // screen (#67). CSS shows one copy at a time, so a screen reader hears it once
    const nameBacking = `<span class="name-backing">${backingBadge(f.backing_type)}</span>`;
    const isOpen = expandedSlug === f.slug;
    // the arrow shows the row opens (#69); aria-expanded says it to screen readers, so the arrow is hidden from them
    const arrow = `<span class="row-arrow" aria-hidden="true">${isOpen ? "▾" : "▸"}</span>`;
    const row = `<tr data-slug="${esc(f.slug)}" class="${isOpen ? "expanded" : ""}">
      <td class="name-cell"><button type="button" class="row-toggle" aria-expanded="${isOpen}" aria-controls="detail-${esc(f.slug)}">${arrow}${esc(f.name)}</button>${wrapperTag}${mislabelBadge}${nameBacking}${opts.flowsCard ? flagTagsHtml(f) : ""}</td>
      <td class="issuer-cell">${esc(f.issuer)}</td>
      <td class="backing-cell">${backingBadge(f.backing_type)}</td>
      <td class="num yield-cell">${yieldCell(f)}</td>
      <td class="num tvl-cell">${tvlCell(f)}</td>
      <td class="chains-cell">${(f.chains || []).length}</td>
      <td class="num">${tierBadge(f.trust_tier)}</td>
      <td class="oneliner">${esc(f.one_liner)}</td>
    </tr>`;
    return isOpen ? row + renderDetailCard(f, COLS.length, opts) : row;
  }).join("");

  container.innerHTML = `<table class="tbl"><thead><tr>${ths}</tr></thead><tbody>${rows}</tbody></table>`;
}
