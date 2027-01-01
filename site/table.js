import { esc, fmtPct, fmtTvl } from "./format.js";
import { chainName, tvlCell, backingBadge, tierBadge } from "./fmt.js";
import { flowsCardHtml, flagTagsHtml } from "./flows.js";

const COLS = [
  { key: "name", label: "Fund" },
  { key: "issuer", label: "Issuer", cls: "issuer-cell" },
  { key: "backing_type", label: "Backing" },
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

function sortVal(f, key) {
  if (key === "name") return (f.name || "").toLowerCase();
  if (key === "issuer") return (f.issuer || "").toLowerCase();
  if (key === "backing_type") return f.backing_type || "";
  if (key === "chains") return (f.chains || []).length;
  if (key === "one_liner") return (f.one_liner || "").toLowerCase();
  return f[key] ?? -Infinity;
}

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
    const va = sortVal(a, sortKey), vb = sortVal(b, sortKey);
    if (va < vb) return -dir;
    if (va > vb) return dir;
    return (b.tvl || 0) - (a.tvl || 0);
  });

  const ths = COLS.map((c) => {
    const active = sortKey === c.key;
    const caret = active ? (sortDir === "asc" ? "&#9650;" : "&#9660;") : "";
    return `<th class="${c.cls || ""} ${active ? "active" : ""}" data-sort="${c.key}">${c.label}<span class="caret">${caret}</span></th>`;
  }).join("");

  const rows = sorted.map((f) => {
    const mislabelBadge = f.mislabel ? ` <span class="mislabel-badge">⚠ Not RWA</span>` : "";
    const wrapperTag = f.holds?.length ? `<span class="wrapper-tag" title="Holds other RWA tokens">wrapper</span>` : "";
    const isOpen = expandedSlug === f.slug;
    const row = `<tr data-slug="${esc(f.slug)}" class="${isOpen ? "expanded" : ""}">
      <td class="name-cell"><button type="button" class="row-toggle" aria-expanded="${isOpen}" aria-controls="detail-${esc(f.slug)}">${esc(f.name)}</button>${wrapperTag}${mislabelBadge}${opts.flowsCard ? flagTagsHtml(f) : ""}</td>
      <td class="issuer-cell">${esc(f.issuer)}</td>
      <td>${backingBadge(f.backing_type)}</td>
      <td class="num yield-cell">${fmtPct(f.apyBase)}</td>
      <td class="num tvl-cell">${tvlCell(f)}</td>
      <td class="chains-cell">${(f.chains || []).length}</td>
      <td class="num">${tierBadge(f.trust_tier)}</td>
      <td class="oneliner">${esc(f.one_liner)}</td>
    </tr>`;
    return isOpen ? row + renderDetailCard(f, COLS.length, opts) : row;
  }).join("");

  container.innerHTML = `<table class="tbl"><thead><tr>${ths}</tr></thead><tbody>${rows}</tbody></table>`;
}
