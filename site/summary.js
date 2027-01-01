// Texts for the coverage card, the Secondary Lanes header and the data time (#74).
// Pure, so the tests can check them without a page.
import { fmtDay } from "./format.js";

export const LANE_LABELS = { "real-estate": "Real Estate", commodity: "Commodity", equity: "Equity" };

// "1 Jan, 05:52 UTC", the form the other tools use. The day comes from the shared fmtDay; a
// missing or bad time reads "unknown".
export function fmtStamp(iso) {
  const when = typeof iso === "string" && iso ? new Date(iso) : null;
  if (!when || !Number.isFinite(when.getTime())) return "unknown";
  const s = when.toISOString();
  return `${fmtDay(s.slice(0, 10))}, ${s.slice(11, 16)} UTC`;
}

// the card counts funds, not lanes
export const secondaryLabel = (n) => `secondary fund${n === 1 ? "" : "s"}`;

// Lanes with at least one fund, in the data's order. The tables and the header both use this,
// so the header never names a lane the page does not show.
export const shownLanes = (lanes) => Object.keys(lanes || {}).filter((k) => Array.isArray(lanes[k]) && lanes[k].length > 0);

// "real estate · equity"
export const lanesLabel = (lanes) => shownLanes(lanes).map((k) => (LANE_LABELS[k] || k).toLowerCase()).join(" · ");
