import { unstable_cache } from "next/cache";
import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  createPublicClient,
  erc20Abi,
  erc4626Abi,
  multicall3Abi,
} from "viem";
import { base } from "viem/chains";
import { vaultBySlug } from "@/config";
import { rpcTransport } from "./rpc";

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
/** Days read at once, one multicall each, when a vault's history is read from scratch. */
const CONCURRENCY = 6;
/** How many days back to look for a stored day to extend before reading from scratch: the whole window. */
const EXTEND_FROM_DAYS = MAX_DAYS;
/** Extra decimals on the share amount priced, so `sharePrice` keeps precision for low-decimal shares. */
const PRICE_SCALE_DECIMALS = 6;

/**
 * Base's public RPC, with the configured one taking what it refuses (see
 * `rpcTransport`). When both refuse, the request is retried with backoff
 * (0.5 s doubling, three times) rather than failing the read.
 */
const client = createPublicClient({
  chain: base,
  transport: rpcTransport(base.id, { retryCount: 3, retryDelay: 500 }),
});
const multicall3 = base.contracts.multicall3.address;

/** RPC requests in flight at once across every vault, so even a cold start stays under an RPC's rate limit. */
const MAX_IN_FLIGHT = 4;
let inFlight = 0;
const waiting: (() => void)[] = [];

/** Runs an RPC request once fewer than `MAX_IN_FLIGHT` are running; a finished request hands its slot to the next. */
async function limited<T>(request: () => Promise<T>): Promise<T> {
  if (inFlight < MAX_IN_FLIGHT) inFlight++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await request();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else inFlight--;
  }
}

const GRID_STEP = 2_000_000n;

interface BlockStamp {
  number: bigint;
  timestamp: number;
}

async function stampOf(blockNumber: bigint): Promise<BlockStamp> {
  const block = await limited(() => client.getBlock({ blockNumber }));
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

/**
 * Daily USD prices from DefiLlama's coins API, through Next's fetch cache for
 * an hour; an empty list when it has none or answers oddly, a throw when it is down.
 */
async function fetchDailyPrices(assetAddress: string, days: number): Promise<LlamaPoint[]> {
  const key = `base:${assetAddress}`;
  const response = await fetch(`https://coins.llama.fi/chart/${key}?span=${days + 2}&period=1d`, {
    next: { revalidate: 3600 },
  });
  if (!response.ok) throw new Error(`DefiLlama chart request failed with HTTP ${response.status}`);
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
 * Whether a multicall result failed inside the contract (no code at that
 * block, or a revert), which means the vault did not exist yet. viem marks a
 * call failed too when the RPC request itself fails (a rate limit, a timeout);
 * those must fail the read, so it is retried on a later request instead of
 * being stored as the start of the vault's life.
 */
function failedInContract(error: Error): boolean {
  return (
    error instanceof BaseError &&
    error.walk((cause) => cause instanceof ContractFunctionZeroDataError || cause instanceof ContractFunctionRevertedError) !==
      null
  );
}

interface Sample {
  t: number;
  sharePrice: number;
  totalAssets: number;
}

/** What the chain says about a vault up to one UTC midnight. None of it changes once read. */
interface StoredSamples {
  asset: { address: Address; symbol: string; decimals: number };
  shareDecimals: number;
  /** The UTC midnight (unix seconds) of the newest sample. */
  day: number;
  /** One per UTC midnight, oldest first, from the vault's first funded day, at most `MAX_DAYS + 1`. */
  samples: Sample[];
}

class NotStored extends Error {}

/**
 * A vault's samples up to one UTC midnight, from Next's data cache. With
 * `samples` it stores them; without, it only reads, and throws `NotStored`
 * when that day was never stored. `unstable_cache` keys an entry by its
 * callback's source and the key parts, so both uses share one entry. Entries
 * never expire, since a past day's on-chain values never change. It must not
 * be called inside another `unstable_cache`, which would skip the read.
 */
function storedSamples(slug: string, day: number, samples?: StoredSamples): Promise<StoredSamples> {
  return unstable_cache(
    async () => {
      if (!samples) throw new NotStored();
      return samples;
    },
    ["vault-samples-v1", slug, String(day)],
    { revalidate: false },
  )();
}

async function readStored(slug: string, day: number): Promise<StoredSamples | null> {
  try {
    return await storedSamples(slug, day);
  } catch (error) {
    if (error instanceof NotStored) return null;
    throw error;
  }
}

/** Reads one day's share price, TVL and block time at each of the given blocks; `null` where the vault did not exist. */
async function sampleBlocks(
  vault: Address,
  shareDecimals: number,
  assetDecimals: number,
  blocks: readonly bigint[],
): Promise<(Sample | null)[]> {
  const sharesPriced = 10n ** BigInt(shareDecimals + PRICE_SCALE_DECIMALS);
  const assetUnit = 10 ** assetDecimals;
  return Promise.all(
    blocks.map(async (blockNumber) => {
      if (blockNumber <= 0n) return null;
      const [assets, total, timestamp] = await limited(() =>
        client.multicall({
          blockNumber,
          contracts: [
            { address: vault, abi: erc4626Abi, functionName: "convertToAssets", args: [sharesPriced] },
            { address: vault, abi: erc4626Abi, functionName: "totalAssets" },
            { address: multicall3, abi: multicall3Abi, functionName: "getCurrentBlockTimestamp" },
          ],
        }),
      );
      const failure = [assets, total, timestamp].find((result) => result.status === "failure");
      if (failure?.status === "failure") {
        if (failedInContract(failure.error)) return null;
        throw failure.error;
      }
      if (assets.status !== "success" || total.status !== "success" || timestamp.status !== "success") return null;
      return {
        t: Number(timestamp.result),
        sharePrice: Number(assets.result) / assetUnit / 10 ** PRICE_SCALE_DECIMALS,
        totalAssets: Number(total.result) / assetUnit,
      };
    }),
  );
}

async function latestBlock(): Promise<BlockStamp> {
  const head = await limited(() => client.getBlock());
  return { number: head.number, timestamp: Number(head.timestamp) };
}

/**
 * A vault's history from scratch: its asset, then one sample per UTC midnight
 * back from `day`, `CONCURRENCY` days at a time, stopping at the first day the
 * vault did not exist. About one `eth_call` per day of history.
 */
async function readSamples(slug: string, day: number): Promise<StoredSamples> {
  const vault = vaultBySlug(slug);
  if (!vault) throw new Error(`Unknown vault ${slug}`);
  const [assetAddress, shareDecimals] = await limited(() =>
    client.multicall({
      allowFailure: false,
      contracts: [
        { address: vault.address, abi: erc4626Abi, functionName: "asset" },
        { address: vault.address, abi: erc4626Abi, functionName: "decimals" },
      ],
    }),
  );
  const [assetSymbol, assetDecimals] = await limited(() =>
    client.multicall({
      allowFailure: false,
      contracts: [
        { address: assetAddress, abi: erc20Abi, functionName: "symbol" },
        { address: assetAddress, abi: erc20Abi, functionName: "decimals" },
      ],
    }),
  );

  const days = Array.from({ length: MAX_DAYS + 1 }, (_, i) => day - i * DAY);
  const blocks = await blocksAt(await latestBlock(), days);
  const newestFirst: Sample[] = [];
  for (let i = 0; i < blocks.length; i += CONCURRENCY) {
    const batch = await sampleBlocks(vault.address, shareDecimals, assetDecimals, blocks.slice(i, i + CONCURRENCY));
    const gap = batch.indexOf(null);
    newestFirst.push(...(batch.slice(0, gap === -1 ? batch.length : gap) as Sample[]));
    if (gap !== -1) break;
  }
  const samples = newestFirst.toReversed();
  const firstFunded = samples.findIndex((sample) => sample.totalAssets > 0);
  if (firstFunded > 0) samples.splice(0, firstFunded);
  if (samples.length === 0) throw new Error(`No on-chain history for ${slug}`);

  return {
    asset: { address: assetAddress, symbol: assetSymbol, decimals: assetDecimals },
    shareDecimals,
    day,
    samples,
  };
}

/** A stored history extended with the UTC midnights after it, up to `day`: one `eth_call` per new day. */
async function extendSamples(slug: string, stored: StoredSamples, day: number): Promise<StoredSamples> {
  const vault = vaultBySlug(slug);
  if (!vault) throw new Error(`Unknown vault ${slug}`);
  const days = Array.from({ length: (day - stored.day) / DAY }, (_, i) => stored.day + (i + 1) * DAY);
  const blocks = await blocksAt(await latestBlock(), days);
  const added = await sampleBlocks(vault.address, stored.shareDecimals, stored.asset.decimals, blocks);
  if (added.includes(null)) throw new Error(`${slug} could not be read on a day after its history began`);
  return { ...stored, day, samples: [...stored.samples, ...(added as Sample[])].slice(-(MAX_DAYS + 1)) };
}

/**
 * A vault's samples up to `day`: stored when this day was already read,
 * else the newest stored day within `EXTEND_FROM_DAYS` extended to it, else
 * read from scratch. Whatever is read is stored for later requests.
 */
async function samplesUpTo(slug: string, day: number): Promise<StoredSamples> {
  const stored = await readStored(slug, day);
  if (stored) return stored;
  let samples: StoredSamples | undefined;
  for (let back = 1; back <= EXTEND_FROM_DAYS && !samples; back++) {
    const earlier = await readStored(slug, day - back * DAY);
    if (earlier) samples = await extendSamples(slug, earlier, day);
  }
  return storedSamples(slug, day, samples ?? (await readSamples(slug, day)));
}

async function buildVaultHistory(slug: string): Promise<VaultHistory> {
  const today = Math.floor(Date.now() / 1000 / DAY) * DAY;
  const { asset, samples } = await samplesUpTo(slug, today);
  const prices = await fetchDailyPrices(asset.address, samples.length);

  const points = samples.map((sample, i): VaultHistoryPoint => {
    let base: Sample | undefined;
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

  return { asset: { symbol: asset.symbol, decimals: asset.decimals }, points };
}

const building = new Map<string, Promise<VaultHistory>>();

/**
 * Daily share price, TVL, price and trailing APY for one vault, sampled at
 * each UTC midnight. A day's on-chain samples are read once and stored for
 * good, so a request costs no RPC calls once today is stored, one new day per
 * vault a day after that, and the full history only on an empty cache.
 * Requests for a vault whose history is being built share that build.
 */
export function getVaultHistory(slug: string): Promise<VaultHistory> {
  const running = building.get(slug);
  if (running) return running;
  const build = buildVaultHistory(slug).finally(() => building.delete(slug));
  building.set(slug, build);
  return build;
}
