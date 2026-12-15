import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runPipeline, DROP } from "./pipeline.mjs";
import { checkRegistry, registryWarnings, registryLog } from "./registry.mjs";
import { fetchFallbackTvl } from "./coingecko.mjs";
import { fetchSupplyTvl } from "./supply.mjs";
import { withFlows, FLAG_RULES } from "./flows.mjs";
import { loadLedgerForBuild } from "./flows-file.mjs";
import { netFetch } from "./net.mjs";

// SWITCH: show the "Money flows" card, row flags and strip (#21). On since go-live (#33, 2026-11-09);
// FLOWS_CARD=1 turns it on for a local build only.
const FLOWS_CARD = true;

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = join(HERE, "..", "site");
const OUT = join(SITE, "data", "latest.json");
const LEDGER = join(HERE, "state", "flows-ledger.json");

const POOLS_FEED = "https://yields.llama.fi/pools";
const PROTOCOLS_FEED = "https://api.llama.fi/protocols";

async function fetchJSON(url) {
  console.log("fetching", url, "…");
  const res = await netFetch(url, {}, { timeoutMs: 120_000 }); // a timeout and retries (#49)
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

async function main() {
  // Check the registry before fetching, so a registry typo is the error you see.
  const registry = checkRegistry(JSON.parse(await readFile(join(HERE, "rwa-registry.json"), "utf8")));
  const [protocols, { data: pools }, fallback, counted, missing] = await Promise.all([fetchJSON(PROTOCOLS_FEED), fetchJSON(POOLS_FEED), fetchFallbackTvl(registry), fetchSupplyTvl(registry), fetchSupplyTvl(registry, { field: "supply_missing" })]);

  console.log(`  ${protocols.length} protocols · ${pools.length} pools`);

  const result = withFlows(runPipeline(registry, pools, protocols, fallback, counted, missing), registry, await loadLedgerForBuild(LEDGER), Date.now());
  const flowsCard = process.env.FLOWS_CARD ? process.env.FLOWS_CARD === "1" : FLOWS_CARD;
  if (process.env.FLOWS_CARD === "1" && !FLOWS_CARD) console.warn("  ⚠ FLOWS_CARD=1: Money flows card on — local check only, do NOT commit site/data/latest.json from this build");

  const payload = {
    generatedAt: new Date().toISOString(),
    source: "https://defillama.com",
    config: { flowsCard, flagRules: FLAG_RULES }, // the page states the rules it flags by (#29)
    ...result,
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(payload, null, 2) + "\n");

  console.log(
    `\nwrote ${OUT}` +
    `\n  main-stage: ${result.stats.mainStageCount}` +
    `\n  secondary:  ${result.stats.secondaryCount}` +
    `\n  in review (over $50M, unclassified): ${result.stats.unclassifiedCount}` +
    `\n  smaller funds, not reviewed: ${result.smaller.length}`
  );
  for (const f of result.dropped.filter((d) => d.reason === DROP.small)) console.log(`  dropped (under $5M): ${f.name} [${f.slug}] $${(f.tvl / 1e6).toFixed(1)}M`);
  for (const line of registryLog(registryWarnings(result.dropped), process.env)) console.log(line);

  for (const f of result.mainStage) {
    const yld = f.apyBase != null ? f.apyBase.toFixed(2) + "%" : "n/a";
    const flag = f.mislabel ? " ⚠ NOT AN RWA" : "";
    console.log(`  T${f.trust_tier} | ${f.name.padEnd(25)} | ${yld.padStart(7)} | $${(f.tvl / 1e6).toFixed(0)}M${flag}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
