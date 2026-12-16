import { unstable_cache } from "next/cache";
import { createPublicClient, erc20Abi, erc4626Abi, http, multicall3Abi } from "viem";
import { base } from "viem/chains";
import { appConfig, vaultBySlug } from "@/config";

/** One daily sample of a vault, in plain numbers so it can be cached as JSON. */
export interface VaultHistoryPoint {
  /** Unix seconds of the sampled block. */
  t: number;
  /** Underlying assets per whole share. */
  sharePrice: number;
  /** Vault TVL in whole underlying tokens. */
  totalAssets: number;
  /** USD price of one underlying token that day, when DefiLlama has it. */
  price: number | null;
  /** Annualized growth of `sharePrice` over the trailing 7 days, when that much history exists. */
  apy: number | null;
}

export interface VaultHistory {
  asset: { symbol: string; decimals: number };
  points: VaultHistoryPoint[];
}

const DAY = 86_400;
const MAX_DAYS = 120;
const APY_WINDOW = 7 * DAY;
const CONCURRENCY = 6;
/** Extra decimals on the share amount priced, so `sharePrice` keeps precision for low-decimal shares. */
const PRICE_SCALE_DECIMALS = 6;

const client = createPublicClient({ chain: base, transport: http(appConfig.rpc[base.id]) });
const multicall3 = base.contracts.multicall3.address;

const GRID_STEP = 2_000_000n;

interface BlockStamp {
  number: bigint;
  timestamp: number;
}

async function stampOf(blockNumber: bigint): Promise<BlockStamp> {
  const block = await client.getBlock({ blockNumber });
  return { number: block.number, timestamp: Number(block.timestamp) };
}

const secondsPerBlock = (newer: BlockStamp, older: BlockStamp) =>
  (newer.timestamp - older.timestamp) / Number(newer.number - older.number);

/**
 * Splits a grid cell until each part has a steady block time, so linear
 * interpolation inside it is accurate. Run only on cells whose block time
 * differs from both neighbours, i.e. where it changed.
 */
async function refineCell(newer: BlockStamp, older: BlockStamp): Promise<BlockStamp[]> {
  if (newer.timestamp - older.timestamp <= 3_600 || newer.number - older.number <= 1n) return [];
  const mid = await stampOf((newer.number + older.number) / 2n);
  const a = secondsPerBlock(newer, mid);
  const b = secondsPerBlock(mid, older);
  if (Math.abs(a - b) / Math.max(a, b) < 0.01) return [mid];
  const [upper, lower] = await Promise.all([refineCell(newer, mid), refineCell(mid, older)]);
  return [...upper, mid, ...lower];
}

/**
 * Block numbers for the given timestamps. Base's block time has changed over
 * its life (2 s, now 200 ms), so a fixed blocks-per-day step drifts by weeks.
 * Instead, read the timestamps of a coarse grid of blocks back to the oldest
 * target, split the cells whose block time was not steady, and interpolate.
 */
async function blocksAt(latest: BlockStamp, targets: number[]): Promise<bigint[]> {
  const oldest = Math.min(...targets);
  const coarse: BlockStamp[] = [latest];
  for (let batch = 1n; coarse.at(-1)!.timestamp > oldest && coarse.at(-1)!.number > 0n; batch += 8n) {
    const numbers = Array.from({ length: 8 }, (_, i) => latest.number - (batch + BigInt(i)) * GRID_STEP).filter(
      (n) => n > 0n,
    );
    if (numbers.length === 0) break;
    coarse.push(...(await Promise.all(numbers.map(stampOf))));
  }
  const rates = coarse.slice(1).map((older, i) => secondsPerBlock(coarse[i]!, older));
  const steady = (a: number, b: number | undefined) => b !== undefined && Math.abs(a - b) / Math.max(a, b) < 0.01;
  const refined = await Promise.all(
    coarse.slice(1).map((older, i) =>
      steady(rates[i]!, rates[i - 1]) || steady(rates[i]!, rates[i + 1]) ? [] : refineCell(coarse[i]!, older),
    ),
  );
  const grid = coarse.flatMap((stamp, i) => (i === 0 ? [stamp] : [...refined[i - 1]!, stamp]));
  return targets.map((t) => {
    const i = grid.findIndex((stamp) => stamp.timestamp <= t);
    if (i <= 0) return i === 0 ? latest.number : grid.at(-1)!.number;
    const newer = grid[i - 1]!;
    const older = grid[i]!;
    const fraction = (t - older.timestamp) / (newer.timestamp - older.timestamp);
    return older.number + BigInt(Math.round(Number(newer.number - older.number) * fraction));
  });
}

interface LlamaPoint {
  timestamp: number;
  price: number;
}

/** Daily USD prices from DefiLlama's coins API; an empty list when it has none or answers oddly. */
async function fetchDailyPrices(assetAddress: string, days: number): Promise<LlamaPoint[]> {
  const key = `base:${assetAddress}`;
  const response = await fetch(`https://coins.llama.fi/chart/${key}?span=${days + 2}&period=1d`, {
    next: { revalidate: 3600 },
  });
  if (!response.ok) return [];
  const body: unknown = await response.json();
  const coins = (body as { coins?: Record<string, { prices?: unknown }> } | null)?.coins;
  const entry = coins && Object.entries(coins).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1];
  if (!entry || !Array.isArray(entry.prices)) return [];
  return entry.prices.filter(
    (p): p is LlamaPoint =>
      typeof p === "object" && p !== null && typeof p.timestamp === "number" && typeof p.price === "number",
  );
}

function nearestPrice(prices: LlamaPoint[], t: number): number | null {
  let best: LlamaPoint | undefined;
  for (const p of prices) {
    if (!best || Math.abs(p.timestamp - t) < Math.abs(best.timestamp - t)) best = p;
  }
  return best && Math.abs(best.timestamp - t) <= 1.5 * DAY ? best.price : null;
}

/**
 * Samples one block per day, newest first, reading the vault's share price
 * (`convertToAssets`) and `totalAssets` in a single multicall per block, and
 * stops at the first day the vault did not exist yet.
 */
async function computeVaultHistory(slug: string): Promise<VaultHistory> {
  const vault = vaultBySlug(slug);
  if (!vault) throw new Error(`Unknown vault ${slug}`);

  const [assetAddress, shareDecimals] = await client.multicall({
    allowFailure: false,
    contracts: [
      { address: vault.address, abi: erc4626Abi, functionName: "asset" },
      { address: vault.address, abi: erc4626Abi, functionName: "decimals" },
    ],
  });
  const [assetSymbol, assetDecimals] = await client.multicall({
    allowFailure: false,
    contracts: [
      { address: assetAddress, abi: erc20Abi, functionName: "symbol" },
      { address: assetAddress, abi: erc20Abi, functionName: "decimals" },
    ],
  });

  const head = await client.getBlock();
  const latest = { number: head.number, timestamp: Number(head.timestamp) };
  const dayTargets = Array.from({ length: MAX_DAYS + 1 }, (_, day) => latest.timestamp - day * DAY);
  const dayBlocks = await blocksAt(latest, dayTargets);
  const sharesPriced = 10n ** BigInt(shareDecimals + PRICE_SCALE_DECIMALS);
  const assetUnit = 10 ** assetDecimals;

  const sampleDay = async (day: number) => {
    const blockNumber = dayBlocks[day];
    if (blockNumber === undefined || blockNumber <= 0n) return null;
    try {
      const [assets, total, timestamp] = await client.multicall({
        blockNumber,
        contracts: [
          { address: vault.address, abi: erc4626Abi, functionName: "convertToAssets", args: [sharesPriced] },
          { address: vault.address, abi: erc4626Abi, functionName: "totalAssets" },
          { address: multicall3, abi: multicall3Abi, functionName: "getCurrentBlockTimestamp" },
        ],
      });
      if (assets.status !== "success" || total.status !== "success" || timestamp.status !== "success") return null;
      return {
        t: Number(timestamp.result),
        sharePrice: Number(assets.result) / assetUnit / 10 ** PRICE_SCALE_DECIMALS,
        totalAssets: Number(total.result) / assetUnit,
      };
    } catch {
      return null;
    }
  };

  const samples: { t: number; sharePrice: number; totalAssets: number }[] = [];
  for (let day = 0; day <= MAX_DAYS; day += CONCURRENCY) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, MAX_DAYS - day + 1) }, (_, i) => sampleDay(day + i)),
    );
    const firstGap = batch.indexOf(null);
    samples.push(...(batch.slice(0, firstGap === -1 ? batch.length : firstGap) as typeof samples));
    if (firstGap !== -1) break;
  }
  samples.sort((a, b) => a.t - b.t);
  const firstFunded = samples.findIndex((sample) => sample.totalAssets > 0);
  if (firstFunded > 0) samples.splice(0, firstFunded);
  if (samples.length === 0) throw new Error(`No on-chain history for ${slug}`);

  const days = Math.ceil((samples[samples.length - 1]!.t - samples[0]!.t) / DAY) + 1;
  const prices = await fetchDailyPrices(assetAddress, days).catch(() => []);

  const points = samples.map((sample, i): VaultHistoryPoint => {
    let base: (typeof samples)[number] | undefined;
    for (let j = i - 1; j >= 0; j--) {
      if (sample.t - samples[j]!.t >= APY_WINDOW) {
        base = samples[j];
        break;
      }
    }
    const apy =
      base && base.sharePrice > 0
        ? (sample.sharePrice / base.sharePrice) ** ((365 * DAY) / (sample.t - base.t)) - 1
        : null;
    return { ...sample, price: nearestPrice(prices, sample.t), apy };
  });

  return { asset: { symbol: assetSymbol, decimals: assetDecimals }, points };
}

/** Cached for an hour per vault, so page views don't each replay ~50 archive reads on the public RPC. */
export const getVaultHistory = unstable_cache(computeVaultHistory, ["vault-history-v5"], { revalidate: 3600 });
