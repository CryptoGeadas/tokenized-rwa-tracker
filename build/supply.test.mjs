// Tests for the TVL counted from on-chain supply (#58). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchSupplyTvl, readSupplies, stellarKey, stellarSupply, SUPPLY_CHAINS } from "./supply.mjs";

const EVM_ID = "0x0990b149e915cb08e2143a5c6f669c907eddc8b0";
const STELLAR_ID = "CBOOCGZSVRSZFRE4U2NWR2B4RXYVJWRCBTGOUD2JPI2TDJPWMTJX7FZP";
const SOLANA_ID = "6ALgseJyDVHbXVep9hcqEB92xNUZJFLQ66PWoHbGu4P7";
const KEY = `ethereum:${EVM_ID}`;
const NOW = Date.UTC(2026, 11, 15);
const quiet = { log() {}, warn() {} };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

// the storage entry of a Stellar token: …"TotalSupply" (padded to 12 bytes), type 10 (i128), high, low
function entry(units, type = 10) {
  const tail = Buffer.alloc(20);
  tail.writeUInt32BE(type, 0);
  tail.writeBigInt64BE(units >> 64n, 4);
  tail.writeBigUInt64BE(units & 0xffffffffffffffffn, 12);
  return Buffer.concat([Buffer.from([0, 0, 0, 11]), Buffer.from("TotalSupply\0"), tail, Buffer.from("more")]).toString("base64");
}

// 100 tokens on each chain at $2, unless a test overrides one answer
function fakeNet({ price = { price: 2, confidence: 0.99, timestamp: NOW / 1000 }, ...over } = {}) {
  return async (url, init) => {
    if (url.startsWith("https://coins.llama.fi/")) return json({ coins: price ? { [KEY]: price } : {} });
    const chain = Object.keys(SUPPLY_CHAINS).find((c) => SUPPLY_CHAINS[c].urls.includes(url));
    if (over[chain]) return over[chain](url);
    const req = JSON.parse(init.body);
    if (chain === "stellar") return json({ result: { entries: req.params.keys.map((key) => ({ key, xdr: entry(10_000_000n) })) } });
    if (chain === "solana") return json({ result: { value: req.params[0].map(() => ({ data: { parsed: { info: { supply: "10000000", decimals: 5 } } } })) } });
    return json(req.map((r) => ({ id: r.id, result: "0x989680" })).reverse()); // answers can come in any order
  };
}
const registry = { f: { supply_tokens: [{ symbol: "T", decimals: 5, price: KEY, on: { ethereum: EVM_ID, stellar: STELLAR_ID, solana: SOLANA_ID } }] }, other: {} };
const count = (over) => fetchSupplyTvl(registry, { fetchImpl: fakeNet(over), sleep: async () => {}, now: NOW, log: quiet });

test("a fund's TVL is each supply × its price, summed over every chain; other funds are left alone", async () => {
  assert.deepEqual(await count(), { f: { tvl: 600, byChain: { ethereum: 200, stellar: 200, solana: 200 } } });
});

test("one chain that cannot be read leaves the whole fund out, never a half-counted total", async () => {
  assert.deepEqual(await count({ stellar: () => json({}, 500) }), {});
  assert.deepEqual(await count({ stellar: () => json({ result: { entries: [] } }) }), {}, "an empty answer is not zero");
  assert.deepEqual(await count({ ethereum: () => json([{ id: 0, error: { message: "x" } }]) }), {});
  assert.deepEqual(await count({ solana: () => json({ result: { value: [null] } }) }), {});
});

test("a missing, doubtful or old price leaves the fund out", async () => {
  const ok = { price: 2, confidence: 0.99, timestamp: NOW / 1000 };
  for (const price of [null, { ...ok, price: 0 }, { ...ok, confidence: 0.5 }, { ...ok, confidence: undefined }, { ...ok, timestamp: NOW / 1000 - 5 * 86400 }, { ...ok, timestamp: undefined }])
    assert.deepEqual(await count({ price }), {}, JSON.stringify(price));
});

test("the next source is tried when the first one fails", async () => {
  const [first] = SUPPLY_CHAINS.ethereum.urls;
  const out = await count({ ethereum: (url) => (url === first ? json({}, 403) : json([{ id: 0, result: "0x989680" }])) });
  assert.equal(out.f.tvl, 600);
});

test("Solana: decimals that differ from the registry are an error", async () => {
  const fetchImpl = async () => json({ result: { value: [{ data: { parsed: { info: { supply: "1", decimals: 6 } } } }] } });
  await assert.rejects(readSupplies("solana", [{ id: SOLANA_ID, decimals: 5 }], { fetchImpl, sleep: async () => {}, log: quiet }), /6 decimals/);
});

test("Stellar: the supply is read from the contract's storage, also above 64 bits; another type is an error", () => {
  assert.equal(stellarSupply(entry(180_640_404_748_147n)), 180_640_404_748_147n);
  assert.equal(stellarSupply(entry(2n ** 70n + 5n)), 2n ** 70n + 5n);
  assert.throws(() => stellarSupply(entry(1n, 9)), /not an i128/);
  assert.throws(() => stellarSupply(Buffer.from("nothing").toString("base64")), /no TotalSupply/);
  assert.equal(Buffer.from(stellarKey(STELLAR_ID), "base64").length, 48);
});
