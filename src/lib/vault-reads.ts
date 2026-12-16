import { useCallback } from "react";
import { type Address, isAddress } from "viem";
import { useReadContracts } from "wagmi";
import { VAULTS, type VaultDefinition } from "@/config";
import { erc20Abi, erc4626Abi, yoVaultAbi } from "./abi";

const ZERO = "0x0000000000000000000000000000000000000000" as const;

/** `useReadContracts` over mixed calls types each result as the union of all; narrow per slot. */
const asString = (value: unknown) => (typeof value === "string" ? value : undefined);
const asNumber = (value: unknown) => (typeof value === "number" ? value : undefined);
const asAddress = (value: unknown) => (typeof value === "string" && isAddress(value) ? value : undefined);

export interface TokenInfo {
  address: Address;
  symbol: string;
  decimals: number;
}

/** What the app reads about a vault instead of hardcoding it. */
export interface VaultMeta {
  /** The underlying token deposits are made in (`asset()`). */
  asset: TokenInfo;
  /** The vault's own share token. */
  share: TokenInfo;
}

/**
 * Reads each vault's underlying asset (`asset()`, then the token's `symbol()`
 * and `decimals()`) and its share token's `symbol()` and `decimals()`. These
 * never change, so they are fetched once per session.
 */
export function useVaultsMeta(vaults: readonly VaultDefinition[] = VAULTS) {
  const shareReads = useReadContracts({
    contracts: vaults.flatMap((vault) => [
      { chainId: vault.chainId, address: vault.address, abi: erc4626Abi, functionName: "asset" } as const,
      { chainId: vault.chainId, address: vault.address, abi: erc4626Abi, functionName: "symbol" } as const,
      { chainId: vault.chainId, address: vault.address, abi: erc4626Abi, functionName: "decimals" } as const,
    ]),
    query: { staleTime: Infinity },
  });

  const assetAddresses = vaults.map((_, i) => asAddress(shareReads.data?.[i * 3]?.result));

  const assetReads = useReadContracts({
    contracts: vaults.flatMap((vault, i) => [
      { chainId: vault.chainId, address: assetAddresses[i] ?? ZERO, abi: erc20Abi, functionName: "symbol" } as const,
      { chainId: vault.chainId, address: assetAddresses[i] ?? ZERO, abi: erc20Abi, functionName: "decimals" } as const,
    ]),
    query: { enabled: assetAddresses.every((address) => address !== undefined), staleTime: Infinity },
  });

  const meta = new Map<string, VaultMeta>();
  vaults.forEach((vault, i) => {
    const assetAddress = assetAddresses[i];
    const shareSymbol = asString(shareReads.data?.[i * 3 + 1]?.result);
    const shareDecimals = asNumber(shareReads.data?.[i * 3 + 2]?.result);
    const assetSymbol = asString(assetReads.data?.[i * 2]?.result);
    const assetDecimals = asNumber(assetReads.data?.[i * 2 + 1]?.result);
    if (
      assetAddress === undefined ||
      shareSymbol === undefined ||
      shareDecimals === undefined ||
      assetSymbol === undefined ||
      assetDecimals === undefined
    ) {
      return;
    }
    meta.set(vault.slug, {
      asset: { address: assetAddress, symbol: assetSymbol, decimals: assetDecimals },
      share: { address: vault.address, symbol: shareSymbol, decimals: shareDecimals },
    });
  });

  return { meta, error: shareReads.error ?? assetReads.error };
}

export interface VaultOverview {
  /** Vault TVL in the underlying asset's units. */
  totalAssets: bigint | undefined;
  shares: bigint | undefined;
  assets: bigint | undefined;
}

/** Vault TVL and, with a wallet, its shares and their asset value, for every vault in the list. */
export function useVaultsOverview(user: Address | undefined) {
  const base = useReadContracts({
    contracts: VAULTS.flatMap((vault) => [
      { chainId: vault.chainId, address: vault.address, abi: erc4626Abi, functionName: "totalAssets" } as const,
      {
        chainId: vault.chainId,
        address: vault.address,
        abi: erc4626Abi,
        functionName: "balanceOf",
        args: [user ?? ZERO],
      } as const,
    ]),
    query: { refetchInterval: 30_000 },
  });

  const shares = VAULTS.map((_, i) => (user ? base.data?.[i * 2 + 1]?.result : undefined));

  const converted = useReadContracts({
    contracts: VAULTS.map(
      (vault, i) =>
        ({
          chainId: vault.chainId,
          address: vault.address,
          abi: erc4626Abi,
          functionName: "convertToAssets",
          args: [shares[i] ?? 0n],
        }) as const,
    ),
    query: { enabled: !!user && shares.every((value) => value !== undefined) },
  });

  const overview = new Map<string, VaultOverview>();
  VAULTS.forEach((vault, i) => {
    overview.set(vault.slug, {
      totalAssets: base.data?.[i * 2]?.result,
      shares: shares[i],
      assets: user ? converted.data?.[i]?.result : undefined,
    });
  });
  return { overview, isLoading: base.isLoading, error: base.error };
}

/** Everything the vault page reads on-chain for one vault and wallet. */
export function useVaultPosition(vault: VaultDefinition, meta: VaultMeta | undefined, user: Address | undefined) {
  const owner = user ?? ZERO;
  const assetAddress = meta?.asset.address ?? ZERO;
  const queues = vault.withdraw === "redeem-or-queue";

  const core = useReadContracts({
    contracts: [
      { chainId: vault.chainId, address: vault.address, abi: erc4626Abi, functionName: "totalAssets" },
      { chainId: vault.chainId, address: vault.address, abi: erc4626Abi, functionName: "balanceOf", args: [owner] },
      { chainId: vault.chainId, address: assetAddress, abi: erc20Abi, functionName: "balanceOf", args: [owner] },
      {
        chainId: vault.chainId,
        address: assetAddress,
        abi: erc20Abi,
        functionName: "allowance",
        args: [owner, vault.address],
      },
      { chainId: vault.chainId, address: assetAddress, abi: erc20Abi, functionName: "balanceOf", args: [vault.address] },
    ],
    query: { enabled: !!meta, refetchInterval: 20_000 },
  });

  const queue = useReadContracts({
    contracts: [
      { chainId: vault.chainId, address: vault.address, abi: yoVaultAbi, functionName: "totalPendingAssets" },
      {
        chainId: vault.chainId,
        address: vault.address,
        abi: yoVaultAbi,
        functionName: "pendingRedeemRequest",
        args: [owner],
      },
    ],
    query: { enabled: queues, refetchInterval: 20_000 },
  });

  const shares = user ? core.data?.[1]?.result : undefined;

  const converted = useReadContracts({
    contracts: [
      {
        chainId: vault.chainId,
        address: vault.address,
        abi: erc4626Abi,
        functionName: "convertToAssets",
        args: [shares ?? 0n],
      },
    ],
    query: { enabled: shares !== undefined },
  });

  const { refetch: refetchCore } = core;
  const { refetch: refetchQueue } = queue;
  const { refetch: refetchConverted } = converted;
  const refetch = useCallback(async () => {
    await Promise.all([refetchCore(), refetchQueue()]);
    await refetchConverted();
  }, [refetchCore, refetchQueue, refetchConverted]);

  const idleAssets = core.data?.[4]?.result;
  const pendingTotal = queue.data?.[0]?.result;
  const pendingRequest = user ? queue.data?.[1]?.result : undefined;

  return {
    totalAssets: core.data?.[0]?.result,
    shares,
    sharesInAssets: user ? converted.data?.[0]?.result : undefined,
    walletAssets: user ? core.data?.[2]?.result : undefined,
    allowance: user ? core.data?.[3]?.result : undefined,
    /** For `redeem-or-queue` vaults: idle assets not reserved for queued requests, i.e. what pays out at once. */
    instantLiquidity:
      queues && idleAssets !== undefined && pendingTotal !== undefined ? idleAssets - pendingTotal : undefined,
    queuedRedeem: pendingRequest ? { assets: pendingRequest[0], shares: pendingRequest[1] } : undefined,
    isLoading: core.isLoading,
    error: core.error,
    refetch,
  };
}
