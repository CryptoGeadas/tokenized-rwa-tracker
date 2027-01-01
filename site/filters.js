// Trust Filter chips (#65): narrow the main-stage table by tier and backing type. The choice lives
// in the URL (?tier=1,2&backing=government-debt), so a shared link opens the same view. Within a
// group a fund matches any chosen chip; the two groups combine (tier AND backing).
import { esc } from "./format.js";
import { BACKING_COLORS } from "./fmt.js";

const GROUPS = ["tier", "backing"];
const TIERS = ["1", "2", "3", "4"];
// the values a chip can have; anything else in the URL is dropped
const KNOWN = { tier: new Set(TIERS), backing: new Set(Object.keys(BACKING_COLORS)) };
const valueOf = { tier: (f) => String(f.trust_tier), backing: (f) => f.backing_type };
const GROUP_LABELS = { tier: "Tier", backing: "Backing" };

export const clearFilters = () => ({ tier: new Set(), backing: new Set() });
export const anyActive = (filters) => GROUPS.some((g) => filters[g].size > 0);

export function parseFilters(search) {
  const params = new URLSearchParams(search);
  const filters = clearFilters();
  for (const g of GROUPS) {
    for (const v of (params.get(g) || "").split(",")) if (KNOWN[g].has(v)) filters[g].add(v);
  }
  return filters;
}

// The query string for this choice, keeping any other URL parts; "" when nothing is left.
export function filtersQuery(filters, search) {
  const params = new URLSearchParams(search);
  for (const g of GROUPS) {
    params.delete(g);
    // a fixed order (the chips' order), so the same choice always gives the same link
    const chosen = [...KNOWN[g]].filter((v) => filters[g].has(v));
    if (chosen.length) params.set(g, chosen.join(","));
  }
  // commas and slashes stay readable in a shared link (both are allowed in a query string)
  const q = params.toString().replace(/%2C/g, ",").replace(/%2F/g, "/");
  return q ? `?${q}` : "";
}

// Drop URL choices no chip can show (a backing type the table does not have), so a link never
// hides rows behind a choice the reader cannot see or undo.
export function keepShownFilters(filters, funds) {
  const present = new Set(funds.map((f) => f.backing_type));
  return { tier: new Set(filters.tier), backing: new Set([...filters.backing].filter((v) => present.has(v))) };
}

export function toggleFilter(filters, group, value) {
  const next = { tier: new Set(filters.tier), backing: new Set(filters.backing) };
  if (next[group].has(value)) next[group].delete(value); else next[group].add(value);
  return next;
}

export const matches = (fund, filters) => GROUPS.every((g) => filters[g].size === 0 || filters[g].has(valueOf[g](fund)));
export const filterFunds = (funds, filters) => funds.filter((f) => matches(f, filters));

// How many funds this chip would show if it were the only choice in its group, with the other
// group's choice applied: a chip that would show nothing reads 0 before it is pressed.
export function chipCount(funds, filters, group, value) {
  const trial = { ...filters, [group]: new Set([value]) };
  return filterFunds(funds, trial).length;
}

const chipLabel = { tier: (v) => `Tier ${v}`, backing: (v) => BACKING_COLORS[v].label };

function chipHtml(funds, filters, group, value) {
  const on = filters[group].has(value);
  const n = chipCount(funds, filters, group, value);
  const cls = `fchip${on ? " on" : ""}${n === 0 ? " zero" : ""}`;
  return `<button type="button" class="${cls}" aria-pressed="${on}" data-group="${group}" data-value="${esc(value)}">${esc(chipLabel[group](value))}<span class="fchip-n"> · ${n}</span></button>`;
}

export function filtersHtml(funds, filters) {
  // backing chips only for the types the table has, in the legend's order
  const present = new Set(funds.map((f) => f.backing_type));
  const values = { tier: TIERS, backing: [...KNOWN.backing].filter((v) => present.has(v)) };
  const groups = GROUPS.map((g) =>
    `<div class="fgroup" role="group" aria-label="Filter by ${g}"><span class="fgroup-label">${GROUP_LABELS[g]}</span>${values[g].map((v) => chipHtml(funds, filters, g, v)).join("")}</div>`
  ).join("");
  const shown = filterFunds(funds, filters).length;
  const status = anyActive(filters)
    ? `Showing ${shown} of ${funds.length} funds · <button type="button" class="filter-clear">Clear filters</button>`
    : `Showing all ${funds.length} funds`;
  return `${groups}<p class="filter-status" aria-live="polite">${status}</p>`;
}

export const noMatchHtml = () =>
  `<div class="tbl-empty"><p>No funds match these filters.</p><button type="button" class="btn btn-sm filter-clear">Clear filters</button></div>`;
