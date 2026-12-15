// FLAG RULES (#21, #28) — the one place the money-flow flags are set. Each number is a share of
// the fund's dollar supply on Ethereum at the START of the window (today's supply minus the net
// flow), so an outflow can never read more than 100%. Record the reason for any change here.
//   2026-10-30: 10% / 5% / 20%, picked by eye, as a share of today's supply.
//   2026-12-15 (#55): 15% / 10% / 20% of the start supply. In the first full month funds sat on
//   the old lines and switched on and off (26 times; 14 with these), and a share of today's
//   supply read up to 9,728% for a fund most people had left.
export const FLAG_RULES = {
  outflow: 0.15,       // Outflow: net redemptions over the window reach this share
  bigRedemption: 0.10, // Big redemption: one redemption reaches this share
  inflow: 0.20,        // Inflow: net mints over the window reach this share
};
// A supply read older than this, against the data's last day, is too old to judge a share by.
export const SUPPLY_MAX_AGE_DAYS = 7;
