// ─────────────────────────────────────────────────────────────────────────────
// COUNTED TVL (#58). For registry funds with `supply_tokens`, DefiLlama's pools miss a large
// part of the fund. Each refresh reads every token's supply on every listed chain from free
// public RPCs (no key) and multiplies it by the token's price from DefiLlama's price API.
//
//   fetchSupplyTvl(registry, { fetchImpl?, sleep?, now?, log? }) → { slug: { tvl, byChain } }
//     All or nothing per fund: one failed read, or a price that is missing, old or doubtful,
//     leaves the fund out, and the page shows DefiLlama's number with the "partial" mark.
//     Never a half-counted total.
//   With { field: "supply_missing" } it counts only the tokens DefiLlama's pools leave out (#61);
//     the pipeline adds that to DefiLlama's total.
//   readSupplies(chain, tokens, opts) → [units]   tokens = [{ id, decimals }]
//     Tries the chain's RPCs in order; throws when none gives every supply.
// ─────────────────────────────────────────────────────────────────────────────
import { netFetch } from "./net.mjs";

const EVM = (...urls) => ({ kind: "evm", urls });
export const SUPPLY_CHAINS = {
  ethereum: EVM("https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"),
  polygon: EVM("https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"),
  arbitrum: EVM("https://arbitrum-one-rpc.publicnode.com", "https://arb1.arbitrum.io/rpc"),
  base: EVM("https://base-rpc.publicnode.com", "https://mainnet.base.org"),
  binance: EVM("https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org", "https://bsc-dataseed1.defibit.io"),
  solana: { kind: "solana", urls: ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"] },
  stellar: { kind: "stellar", urls: ["https://mainnet.sorobanrpc.com", "https://rpc.lightsail.network", "https://soroban-rpc.creit.tech"] },
};
// what a token id looks like on each kind of chain (registry.mjs checks entries with it)
export const ID_FORMAT = { evm: /^0x[0-9a-fA-F]{40}$/, solana: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, stellar: /^C[A-Z2-7]{55}$/ };

const PRICES = "https://coins.llama.fi/prices/current/";
const PRICE_MAX_AGE_S = 4 * 86400; // funds publish no price on weekends and holidays
const PRICE_MIN_CONFIDENCE = 0.9;
const TOTAL_SUPPLY = "0x18160ddd"; // totalSupply()

// ── Stellar: a token contract keeps TotalSupply in its instance storage, read as raw XDR ──
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function contractHash(id) {
  const out = [];
  let bits = 0, value = 0;
  for (const ch of id) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((value >> bits) & 255); value &= (1 << bits) - 1; }
  }
  return Buffer.from(out).subarray(1, 33); // drop the version byte and the checksum
}
// ledger key: contract data (6) · contract address (1) · instance (20) · persistent (1)
export const stellarKey = (id) => Buffer.concat([u32(6), u32(1), contractHash(id), u32(20), u32(1)]).toString("base64");

export function stellarSupply(xdr) {
  const b = Buffer.from(xdr, "base64"), name = "TotalSupply", at = b.indexOf(name);
  if (at < 0) throw new Error("no TotalSupply in the Stellar contract");
  const v = at + Math.ceil(name.length / 4) * 4; // XDR pads text to 4 bytes
  if (b.readUInt32BE(v) !== 10) throw new Error("TotalSupply is not an i128"); // 10 = SCV_I128
  return (b.readBigInt64BE(v + 4) << 64n) + b.readBigUInt64BE(v + 12);
}

const REQUEST = {
  evm: (ids) => ids.map((to, id) => ({ jsonrpc: "2.0", id, method: "eth_call", params: [{ to, data: TOTAL_SUPPLY }, "latest"] })),
  solana: (ids) => ({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [ids, { encoding: "jsonParsed" }] }),
  stellar: (ids) => ({ jsonrpc: "2.0", id: 1, method: "getLedgerEntries", params: { keys: ids.map(stellarKey) } }),
};
// each returns the raw supplies as BigInt, in the order asked; a missing one throws
const PARSE = {
  evm: (body, tokens) => {
    const byId = new Map((Array.isArray(body) ? body : []).map((r) => [r.id, r.result]));
    return tokens.map((t, i) => {
      if (!/^0x[0-9a-fA-F]{1,64}$/.test(byId.get(i) ?? "")) throw new Error(`no supply for ${t.id}`);
      return BigInt(byId.get(i));
    });
  },
  solana: (body, tokens) => tokens.map((t, i) => {
    const info = body?.result?.value?.[i]?.data?.parsed?.info;
    if (!/^\d+$/.test(info?.supply ?? "")) throw new Error(`no supply for ${t.id}`);
    if (info.decimals !== t.decimals) throw new Error(`${t.id} has ${info.decimals} decimals, the registry says ${t.decimals}`);
    return BigInt(info.supply);
  }),
  stellar: (body, tokens) => {
    const byKey = new Map((body?.result?.entries ?? []).map((e) => [e.key, e.xdr]));
    return tokens.map((t) => {
      const xdr = byKey.get(stellarKey(t.id));
      if (!xdr) throw new Error(`no supply for ${t.id}`);
      return stellarSupply(xdr);
    });
  },
};

export async function readSupplies(chain, tokens, { fetchImpl, sleep, log = console } = {}) {
  const { kind, urls } = SUPPLY_CHAINS[chain];
  const errors = [];
  for (const url of urls) {
    try {
      const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(REQUEST[kind](tokens.map((t) => t.id))) };
      const res = await netFetch(url, init, { timeoutMs: 20_000, tries: 2, rateLimitWaitMs: 5_000, fetchImpl, sleep, log });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = PARSE[kind](await res.json(), tokens);
      return raw.map((v, i) => {
        if (v < 0n) throw new Error(`negative supply for ${tokens[i].id}`);
        return Number(v) / 10 ** tokens[i].decimals;
      });
    } catch (e) {
      errors.push(`${new URL(url).host}: ${e.message}`);
    }
  }
  throw new Error(`${chain} supplies not read (${errors.join("; ")})`);
}

async function fetchPrices(keys, { fetchImpl, sleep, now, log }) {
  const res = await netFetch(PRICES + keys.join(","), {}, { timeoutMs: 30_000, fetchImpl, sleep, log });
  if (!res.ok) throw new Error(`prices HTTP ${res.status}`);
  const coins = (await res.json())?.coins ?? {};
  return new Map(keys.map((k) => {
    const c = coins[k];
    if (!(Number.isFinite(c?.price) && c.price > 0)) throw new Error(`no price for ${k}`);
    if (!(c.confidence >= PRICE_MIN_CONFIDENCE)) throw new Error(`doubtful price for ${k}`);
    if (!(now / 1000 - c.timestamp <= PRICE_MAX_AGE_S)) throw new Error(`old price for ${k}`);
    return [k, c.price];
  }));
}

export async function fetchSupplyTvl(registry, { field = "supply_tokens", fetchImpl, sleep, now = Date.now(), log = console } = {}) {
  const out = {};
  for (const [slug, e] of Object.entries(registry)) {
    const tokens = e[field];
    if (!tokens) continue;
    try {
      const prices = await fetchPrices([...new Set(tokens.map((t) => t.price))], { fetchImpl, sleep, now, log });
      const chains = [...new Set(tokens.flatMap((t) => Object.keys(t.on)))];
      const totals = await Promise.all(chains.map(async (chain) => {
        const list = tokens.filter((t) => t.on[chain]);
        const units = await readSupplies(chain, list.map((t) => ({ id: t.on[chain], decimals: t.decimals })), { fetchImpl, sleep, log });
        return [chain, units.reduce((sum, u, i) => sum + u * prices.get(list[i].price), 0)];
      }));
      const tvl = totals.reduce((s, [, v]) => s + v, 0);
      if (!(tvl > 0)) throw new Error("the counted total is zero");
      out[slug] = { tvl, byChain: Object.fromEntries(totals.sort((a, b) => b[1] - a[1])) };
      log.log(`  counted on-chain${field === "supply_missing" ? " (missing part)" : ""}: ${slug} $${(tvl / 1e6).toFixed(0)}M`);
    } catch (err) {
      log.warn(`  ⚠ ${slug} not counted on-chain (${err.message}): DefiLlama's number is used this refresh`);
    }
  }
  return out;
}
