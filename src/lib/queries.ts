import type {
  Campaign,
  CampaignId,
  Claimability,
  ClaimHistoryPage,
  ClaimStatus,
  TokenMeta,
  UserCampaignReward,
} from "@boostxyz/tbi-sdk";
import {
  type InfiniteData,
  keepPreviousData,
  queryOptions,
  useInfiniteQuery,
  useQueries,
  useQuery,
} from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { campaignKey, LISTED_STATUSES } from "./campaigns";
import type { VaultActivityItem } from "./vault-activity";
import type { VaultHistory } from "./vault-history";
import { tbi } from "./tbi";

export const tbiKeys = {
  all: ["tbi"] as const,
  campaigns: (user: Address | undefined) => ["tbi", "campaigns", user ?? null] as const,
  rewards: (user: Address | undefined) => ["tbi", "rewards", user ?? null] as const,
  claimStatuses: (user: Address | undefined, ids: readonly CampaignId[]) =>
    ["tbi", "claim-statuses", user ?? null, ids.map(campaignKey)] as const,
  claimHistory: (user: Address | undefined) => ["tbi", "claim-history", user ?? null] as const,
  thirdParty: (user: Address | undefined) => ["tbi", "third-party", user ?? null] as const,
  transaction: (chainId: number, hash: Hex) => ["tbi", "transaction", chainId, hash] as const,
};

/**
 * Every campaign in the client's scope (this protocol's budget). With a
 * wallet, each campaign also carries `userPosition`, which is how the app
 * reads eligibility before the wallet deposits.
 */
export function useCampaigns(user: Address | undefined) {
  return useQuery({
    queryKey: tbiKeys.campaigns(user),
    queryFn: async ({ signal }) => {
      const data: Campaign[] = [];
      for (;;) {
        const page = await tbi.campaigns.list(
          { status: LISTED_STATUSES, userAddress: user, limit: 100, offset: data.length },
          { signal },
        );
        data.push(...page.data);
        if (page.data.length === 0 || data.length >= page.total) return { data, total: page.total };
      }
    },
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

/**
 * `rewards.forUser` can name campaigns that `campaigns.list` leaves out
 * (discovery hides some by design), so the rewards panel fetches those one by
 * one with `campaigns.get` to get their reward token, status and target.
 */
export function useCampaignsById(ids: readonly CampaignId[]) {
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ["tbi", "campaign", campaignKey(id)] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => tbi.campaigns.get(id, { signal }),
      staleTime: 60_000,
    })),
    combine: (results) => ({
      data: results.flatMap((result) => (result.data ? [result.data] : [])),
      isPending: results.some((result) => result.isPending),
      error: results.find((result) => result.error)?.error ?? null,
    }),
  });
}

export function useUserRewards(user: Address | undefined) {
  return useQuery({
    queryKey: tbiKeys.rewards(user),
    queryFn: ({ signal }) => tbi.rewards.forUser(user!, { limit: 100 }, { signal }),
    enabled: !!user,
    refetchInterval: 60_000,
  });
}

/**
 * The wallet's rewards from other programs, as the vaults' own protocol
 * serves them (`rewards.thirdParty`): per chain and claim contract, every
 * token the wallet earned there, with claimable and pending amounts.
 */
export function useThirdPartyRewards(user: Address | undefined) {
  return useQuery({
    queryKey: tbiKeys.thirdParty(user),
    queryFn: ({ signal }) => tbi.rewards.thirdParty(user!, { signal }),
    enabled: !!user,
    staleTime: 60_000,
  });
}

/** `alreadyClaimed` per campaign, which `rewards.forUser` rows do not carry. */
export function useClaimStatuses(user: Address | undefined, ids: readonly CampaignId[]) {
  return useQuery({
    queryKey: tbiKeys.claimStatuses(user, ids),
    queryFn: async ({ signal }) => {
      const chunks: CampaignId[][] = [];
      for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
      const pages = await Promise.all(chunks.map((chunk) => tbi.claims.statuses(user!, chunk, { signal })));
      return pages.flat();
    },
    enabled: !!user && ids.length > 0,
    refetchInterval: 60_000,
    select: (statuses: readonly ClaimStatus[]) => new Map(statuses.map((status) => [campaignKey(status.id), status])),
  });
}

/** Lowercased hashes of the claim transactions in loaded history pages. */
export function indexedClaimHashes(data: InfiniteData<ClaimHistoryPage> | undefined): Set<string> {
  return new Set(data?.pages.flatMap((page) => page.data.map((entry) => entry.transactionHash.toLowerCase())));
}

/**
 * The wallet's claim history. While `awaiting` names claims the API has not
 * indexed yet, it refetches every 5 seconds until they all show up.
 */
export function useClaimHistory(user: Address | undefined, awaiting: readonly Hex[] = []) {
  return useInfiniteQuery({
    queryKey: tbiKeys.claimHistory(user),
    queryFn: ({ pageParam, signal }) => tbi.claims.history(user!, { limit: 10, cursor: pageParam }, { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: !!user,
    refetchInterval: (query) => {
      const indexed = indexedClaimHashes(query.state.data);
      return awaiting.some((hash) => !indexed.has(hash.toLowerCase())) ? 5_000 : false;
    },
  });
}

/** Daily vault history from this app's own route handler (`/api/vaults/[slug]/history`). */
const vaultHistoryQuery = (slug: string) =>
  queryOptions({
    queryKey: ["vault-history", slug],
    queryFn: async ({ signal }): Promise<VaultHistory> => {
      const response = await fetch(`/api/vaults/${slug}/history`, { signal });
      if (!response.ok) throw new Error(`History request failed with HTTP ${response.status}`);
      return (await response.json()) as VaultHistory;
    },
    staleTime: 10 * 60_000,
    retry: 1,
    retryDelay: 15_000,
  });

export function useVaultHistory(slug: string) {
  return useQuery(vaultHistoryQuery(slug));
}

/** {@link useVaultHistory} for several vaults, keyed by slug; a vault still loading or failed is absent. */
export function useVaultHistories(slugs: readonly string[]) {
  return useQueries({
    queries: slugs.map(vaultHistoryQuery),
    combine: (results) => ({
      histories: new Map(
        slugs.flatMap((slug, i) => {
          const data = results[i]?.data;
          return data ? [[slug, data] as const] : [];
        }),
      ),
      isPending: results.some((result) => result.isPending),
      error: results.find((result) => result.error)?.error ?? null,
    }),
  });
}

/** The latest deposits and withdrawals across the vaults, from this app's `/api/activity`, refreshed every 30 seconds. */
export function useVaultActivity() {
  return useQuery({
    queryKey: ["vault-activity"],
    queryFn: async ({ signal }): Promise<VaultActivityItem[]> => {
      const response = await fetch("/api/activity", { signal });
      if (!response.ok) throw new Error(`Activity request failed with HTTP ${response.status}`);
      return ((await response.json()) as { items: VaultActivityItem[] }).items;
    },
    refetchInterval: 30_000,
  });
}

/** The latest daily USD price of a vault's underlying token; `null` when DefiLlama has none. */
export function latestPrice(history: VaultHistory | undefined): number | null {
  return history?.points.at(-1)?.price ?? null;
}

const RECEIPT_POLL_MS = 3_000;
const INDEXER_POLL_MS = 10_000;
const INDEXER_WATCH_MS = 3 * 60_000;

export interface TrackedTx {
  chainId: number;
  hash: Hex;
  /** Wallet and campaign whose indexed position to watch after the receipt lands. */
  watch?: { address: Address; campaignId: CampaignId };
  sentAt: number;
}

/**
 * Polls `tbi.transactions.status` for a sent transaction: every few seconds
 * until the receipt settles, then, when a campaign is being watched, every
 * ten seconds for a few minutes so the UI can show the indexer catching up.
 */
export function useTransactionStatus(tx: TrackedTx | null) {
  return useQuery({
    queryKey: tx ? tbiKeys.transaction(tx.chainId, tx.hash) : ["tbi", "transaction", null],
    queryFn: ({ signal }) => tbi.transactions.status(tx!.chainId, tx!.hash, tx!.watch, { signal }),
    enabled: !!tx,
    refetchInterval: (query) => {
      const state = query.state.data?.receipt.state;
      if (state !== "success" && state !== "reverted") return RECEIPT_POLL_MS;
      if (state === "success" && tx?.watch && Date.now() - tx.sentAt < INDEXER_WATCH_MS) return INDEXER_POLL_MS;
      return false;
    },
  });
}

/** One campaign's reward standing, with a wallet's rows in that campaign added up. */
export interface CampaignRewardSummary {
  id: CampaignId;
  rewardToken: TokenMeta;
  accumulatedRewards: bigint;
  claimable: bigint;
  claimableNow: bigint | null;
  accruedPending: bigint | null;
  claimableNowUsd: bigint | null;
  accruedPendingUsd: bigint | null;
  rewardTokenPrice: bigint | null;
  claimability: Claimability | null;
}

const addNullable = (a: bigint | null, b: bigint | null) => (a === null || b === null ? null : a + b);

/**
 * `rewards.forUser` can return several rows for one campaign (one per
 * position) and says to add them up for the campaign's total.
 */
export function summarizeRewards(rows: readonly UserCampaignReward[]): Map<string, CampaignRewardSummary> {
  const byCampaign = new Map<string, CampaignRewardSummary>();
  for (const row of rows) {
    const key = campaignKey(row.id);
    const prev = byCampaign.get(key);
    if (!prev) {
      byCampaign.set(key, {
        id: row.id,
        rewardToken: row.rewardToken,
        accumulatedRewards: row.accumulatedRewards,
        claimable: row.claimable,
        claimableNow: row.claimableNow,
        accruedPending: row.accruedPending,
        claimableNowUsd: row.claimableNowUsd,
        accruedPendingUsd: row.accruedPendingUsd,
        rewardTokenPrice: row.rewardTokenPrice,
        claimability: row.claimability,
      });
      continue;
    }
    byCampaign.set(key, {
      ...prev,
      accumulatedRewards: prev.accumulatedRewards + row.accumulatedRewards,
      claimable: prev.claimable + row.claimable,
      claimableNow: addNullable(prev.claimableNow, row.claimableNow),
      accruedPending: addNullable(prev.accruedPending, row.accruedPending),
      claimableNowUsd: addNullable(prev.claimableNowUsd, row.claimableNowUsd),
      accruedPendingUsd: addNullable(prev.accruedPendingUsd, row.accruedPendingUsd),
    });
  }
  return byCampaign;
}
