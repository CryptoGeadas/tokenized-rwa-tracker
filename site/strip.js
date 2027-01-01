// "Large money flows" box (#29), behind the snapshot's config.flowsCard switch. Its own section
// with its own heading, above the Trust Filter, so that heading labels only the table (#76).
// It answers "are people leaving any of these funds?" at a glance: one line per flagged fund
// (all its flags, the card's own words), largest net outflow first; the rule underneath. What
// counts as checked is on the methodology page, not in the box (#76).
// Every sentence must be true for what was actually checked: only funds whose flags were
// applied (flows.flagsChecked: numbers, a price and a fresh supply) count as checked. "No large
// money flows" shows only when at least one fund was checked; the header date is the OLDEST
// data day among them, so it never claims more than the data shows; each line dims on its own
// staleness (the card's rule, with the viewer's clock). Unreadable data: says so.
import { esc, fmtDay } from "./format.js";
import { flagTagsHtml, flagLine, isStale, SQD_CREDIT, METHOD_LINK } from "./flows.js";

const FLAG_KINDS = new Set(["outflow", "big-redemption", "inflow"]);
const pct = (n) => `${Math.round(n * 100)}%`;
// the section's heading travels with the box, so switching it off hides both (#76)
const head = (label = "") => `<div class="section-head"><h2>Large money flows</h2>${label ? `<span class="label">${label}</span>` : ""}</div>`;
// also app.js's fallback when a record cannot be drawn
export const STRIP_UNAVAILABLE = `${head()}<div class="fl-strip"><p class="fl-strip-quiet">Money flows unavailable right now.</p></div>`;

export function stripHtml(data, now = Date.now()) {
  if (data?.config?.flowsCard !== true) return "";
  const funds = [...(data.mainStage ?? []), ...Object.values(data.secondaryLanes ?? {}).flat()].filter((f) => f?.flows);
  const tracked = funds.filter((f) => f.flows.status !== "untracked");
  if (!tracked.length) return "";
  const checked = tracked.filter((f) => f.flows.flagsChecked === true && ["full", "partial"].includes(f.flows.status) && f.flows.asOf);
  const quiet = (text, label = "", cls = "") => `${head(label)}<div class="fl-strip${cls}"><p class="fl-strip-quiet">${text}</p>${foot}</div>`;

  const r = data.config.flagRules;
  const rule = r ? `A fund is flagged when net redemptions reach ${pct(r.outflow)} of its tokens on Ethereum at the start of the 30 days, one redemption reaches ${pct(r.bigRedemption)}, or net mints reach ${pct(r.inflow)}. ` : "";
  // the SQD credit only where the box shows SQD data (#30): a checked fund
  const foot = `<div class="fl-strip-foot"><p class="fl-strip-rule">${rule}${METHOD_LINK}</p>${checked.length ? SQD_CREDIT : ""}</div>`;

  if (!checked.length) {
    // the ledger could not be read, or nothing has enough data yet: never "no large money flows"
    if (tracked.every((f) => f.flows.status === "unavailable")) return STRIP_UNAVAILABLE;
    return quiet("No fund has enough data to check yet.");
  }

  // the oldest data day among the checked funds: the box never claims a later day than all of them have
  const oldest = checked.reduce((a, f) => (f.flows.asOf < a ? f.flows.asOf : a), checked[0].flows.asOf);
  const anyStale = checked.some((f) => isStale(f.flows, now));
  // old data: the date once, as "as of" (#76)
  const when = `last 30 days ${anyStale ? `<span class="fl-asof">As of ${esc(fmtDay(oldest))}</span>` : `to ${esc(fmtDay(oldest))}`}`;

  const flagged = checked
    .filter((f) => (f.flows.flags ?? []).some((g) => FLAG_KINDS.has(g.kind)))
    .sort((a, b) => (a.flows.net30 ?? 0) - (b.flows.net30 ?? 0)); // most money out first
  if (!flagged.length) {
    // a partial window (under 30 days read) says since when, not "the last 30 days"
    const partial = checked.filter((f) => f.flows.status === "partial");
    const since = partial.length ? partial.reduce((a, f) => (f.flows.since > a ? f.flows.since : a), partial[0].flows.since) : null;
    return quiet(`No large money flows ${since ? `since ${esc(fmtDay(since))}` : "in the last 30 days"}.`, when, anyStale ? " is-stale" : "");
  }
  const lines = flagged.map((f) => `<li${isStale(f.flows, now) ? ' class="is-stale"' : ""}><b>${esc(f.name)}</b>${flagTagsHtml(f)} <span>${flagLine(f.flows)}</span></li>`).join("");
  return `${head(when)}<div class="fl-strip fl-strip-loud${anyStale ? " is-stale" : ""}"><ul>${lines}</ul>${foot}</div>`;
}

export function renderStrip(el, data, now = Date.now()) {
  if (!el) return;
  el.innerHTML = stripHtml(data, now);
  el.hidden = !el.innerHTML;
}
