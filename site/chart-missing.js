// The Yield vs Trust chart can only draw a fund with a yield figure (#71). One rule decides both
// the dots and the line under the chart that names the rest, so the two always add up to the
// main-stage count and the chart never disagrees with the table.
import { esc } from "./format.js";
import { yieldKind } from "./table.js";

export const hasDot = (f) => f.apyBase != null;
export const chartFunds = (funds) => funds.filter(hasDot);

// the table's Yield column words (#70), so the page says the same thing in both places
const GROUPS = [["none", "No yield"], ["unknown", "Unknown yield"]];

const fundLink = (f) => `<a href="#detail-${esc(f.slug)}" data-fund="${esc(f.slug)}">${esc(f.name)}</a>`;

// "" when every fund has a dot: the page then hides the line
export function missingLineHtml(funds) {
  const missing = funds.filter((f) => !hasDot(f)).sort((a, b) => (b.tvl || 0) - (a.tvl || 0));
  if (!missing.length) return "";
  const n = missing.length;
  const head = n === 1 ? "1 fund is not on the chart because it has no yield figure." : `${n} funds are not on the chart because they have no yield figure.`;
  // a fund is No yield only when the snapshot says so (pays_no_yield); with no figure, the rest is Unknown
  const groups = GROUPS.map(([kind, label]) => {
    const list = missing.filter((f) => yieldKind(f) === kind);
    return list.length ? ` <span class="cm-group">${label}: ${list.map(fundLink).join(", ")}.</span>` : "";
  }).join("");
  return head + groups;
}
