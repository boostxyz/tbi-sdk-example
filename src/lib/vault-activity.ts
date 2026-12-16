import { unstable_cache } from "next/cache";
import { type Address, createPublicClient, erc4626Abi, formatUnits, type Hex, http, isAddressEqual } from "viem";
import { base } from "viem/chains";
import { appConfig, VAULTS } from "@/config";

/** One deposit into or withdrawal from a vault, in plain values so it can be cached as JSON. */
export interface VaultActivityItem {
  slug: string;
  kind: "deposit" | "withdraw";
  /** The wallet whose shares were minted or burned: the event's `owner` (viem calls it `receiver` on `Deposit`). */
  account: Address;
  /** Underlying asset amount, raw, as a decimal string. */
  assets: string;
  /** What `assets` is worth in US dollars at DefiLlama's current price; `null` when it has none. */
  usd: number | null;
  txHash: Hex;
  logIndex: number;
  /** Unix seconds of the block. */
  t: number;
}

/** How many items the feed shows. */
const LIMIT = 6;
/** Deposits and withdrawals worth less than this many US dollars are left out, so dust doesn't crowd the feed. */
const MIN_USD = 1;
/** The logs endpoint's largest block range per `eth_getLogs` (PublicNode's): about 2.8 hours of 200 ms Base blocks. */
const WINDOW = 50_000n;
/** How far back to look for `LIMIT` items before settling for fewer: about 2.8 days. */
const MAX_WINDOWS = 24;

const client = createPublicClient({ chain: base, transport: http(appConfig.baseLogsRpc) });
const events = erc4626Abi.filter(
  (item) => item.type === "event" && (item.name === "Deposit" || item.name === "Withdraw"),
);

/** Each vault's underlying asset (`asset()`), which never changes, so it is cached for a day. */
const getVaultAssets = unstable_cache(
  async (): Promise<Record<string, Address>> => {
    const assets = await client.multicall({
      allowFailure: false,
      contracts: VAULTS.map((vault) => ({ address: vault.address, abi: erc4626Abi, functionName: "asset" }) as const),
    });
    return Object.fromEntries(VAULTS.map((vault, i) => [vault.slug, assets[i]!]));
  },
  ["vault-assets-v1"],
  { revalidate: 86_400 },
);

interface AssetPrice {
  price: number;
  decimals: number;
}

/**
 * DefiLlama's current USD price and decimals for each vault's asset, by vault
 * slug. A vault DefiLlama has no price for is absent; if the request fails,
 * all are, and every row is kept unpriced rather than the feed failing.
 */
async function currentPrices(assets: Record<string, Address>): Promise<Map<string, AssetPrice>> {
  const keys = Object.entries(assets).map(([slug, asset]) => [slug, `base:${asset}`] as const);
  const response = await fetch(`https://coins.llama.fi/prices/current/${keys.map(([, key]) => key).join(",")}`).catch(
    () => null,
  );
  if (!response?.ok) return new Map();
  const body: unknown = await response.json();
  const coins = (body as { coins?: Record<string, { price?: unknown; decimals?: unknown }> } | null)?.coins ?? {};
  const prices = new Map<string, AssetPrice>();
  for (const [slug, key] of keys) {
    const coin = Object.entries(coins).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1];
    if (typeof coin?.price === "number" && typeof coin.decimals === "number") {
      prices.set(slug, { price: coin.price, decimals: coin.decimals });
    }
  }
  return prices;
}

/**
 * The latest ERC-4626 `Deposit` and `Withdraw` events across the protocol's
 * vaults worth at least `MIN_USD` (rows that can't be priced are kept),
 * newest first: scans back from the head one block range at a time until it
 * has `LIMIT` of them.
 */
async function loadVaultActivity(assets: Record<string, Address>): Promise<VaultActivityItem[]> {
  const [head, prices] = await Promise.all([client.getBlockNumber(), currentPrices(assets)]);
  const vaultOf = (address: Address) => VAULTS.find((vault) => isAddressEqual(vault.address, address));
  const usdOf = (address: Address, assets: bigint) => {
    const vault = vaultOf(address);
    const priced = vault && prices.get(vault.slug);
    return priced ? Number(formatUnits(assets, priced.decimals)) * priced.price : null;
  };

  const logs = [];
  for (let i = 0; i < MAX_WINDOWS && logs.length < LIMIT; i++) {
    const toBlock = head - BigInt(i) * WINDOW;
    const found = await client.getLogs({
      address: VAULTS.map((vault) => vault.address),
      events,
      strict: true,
      fromBlock: toBlock - WINDOW + 1n,
      toBlock,
    });
    logs.push(
      ...found.filter((log) => {
        const usd = usdOf(log.address, log.args.assets);
        return usd === null || usd >= MIN_USD;
      }),
    );
  }

  const latest = logs
    .toSorted((a, b) => Number(b.blockNumber - a.blockNumber) || b.logIndex - a.logIndex)
    .slice(0, LIMIT);

  const missing = [...new Set(latest.filter((log) => log.blockTimestamp === undefined).map((log) => log.blockNumber))];
  const fetched = new Map(
    await Promise.all(
      missing.map(async (blockNumber) => [blockNumber, (await client.getBlock({ blockNumber })).timestamp] as const),
    ),
  );

  return latest.flatMap((log): VaultActivityItem[] => {
    const vault = vaultOf(log.address);
    const timestamp = log.blockTimestamp ?? fetched.get(log.blockNumber);
    if (!vault || timestamp === undefined) return [];
    return [
      {
        slug: vault.slug,
        kind: log.eventName === "Deposit" ? "deposit" : "withdraw",
        account: log.eventName === "Deposit" ? log.args.receiver : log.args.owner,
        assets: log.args.assets.toString(),
        usd: usdOf(log.address, log.args.assets),
        txHash: log.transactionHash,
        logIndex: log.logIndex,
        t: Number(timestamp),
      },
    ];
  });
}

const cachedActivity = unstable_cache(loadVaultActivity, ["vault-activity-v4"], { revalidate: 30 });

/**
 * The feed, cached for 30 seconds so every visitor's poll shares one scan.
 * The vaults' assets are looked up first, outside that cache: an
 * `unstable_cache` called inside another one skips its read.
 */
export async function getVaultActivity(): Promise<VaultActivityItem[]> {
  return cachedActivity(await getVaultAssets());
}
