import type { CampaignId, ClaimStatus, TokenMeta } from "@boostxyz/tbi-sdk";
import { type QueryClient, useMutationState, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import type { Address, Hex } from "viem";
import { campaignKey } from "./campaigns";
import { tokenToUsd6 } from "./format";
import { type CampaignRewardSummary, indexedClaimHashes, summarizeRewards, useClaimHistory, useUserRewards } from "./queries";

/** One campaign paid by a claim transaction. */
export interface ClaimLine {
  id: CampaignId;
  /** Raw, in `token`'s decimals. */
  amount: bigint;
  token: TokenMeta;
}

/** A claim transaction this session sent and saw confirmed. */
export interface SentClaim {
  chainId: number;
  hash: Hex;
  lines: readonly ClaimLine[];
  /** When the receipt came back, in ms. */
  confirmedAt: number;
}

/**
 * Every claim button runs its claim as a TanStack Query mutation under this
 * key, so any component can read the wallet's confirmed claims from the
 * mutation cache with `useMutationState`, whichever button sent them.
 */
export const claimMutationKey = (address: Address | undefined) => ["tbi", "claim", address ?? null] as const;

/** Refetches everything a claim changes. */
export function refreshRewards(queryClient: QueryClient) {
  for (const key of [
    ["tbi", "rewards"],
    ["tbi", "claim-statuses"],
    ["tbi", "claim-history"],
    ["tbi", "campaigns"],
  ]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

/**
 * Claims confirmed on-chain that the API has not indexed yet. The API learns
 * of a claim a minute or so after it lands, and until then still reports the
 * claimed rewards as claimable, so the app subtracts these itself. Claim
 * history is polled until each one appears there, and the rewards data is
 * refetched once it does.
 */
export function usePendingClaims(address: Address | undefined): SentClaim[] {
  const queryClient = useQueryClient();
  const confirmed = useMutationState({
    filters: { mutationKey: claimMutationKey(address), status: "success" },
    select: (mutation) => mutation.state.data as SentClaim,
  });
  const history = useClaimHistory(
    address,
    confirmed.map((claim) => claim.hash),
  );
  const pending = useMemo(() => {
    if (!history.data) return confirmed;
    const indexed = indexedClaimHashes(history.data);
    return confirmed.filter((claim) => !indexed.has(claim.hash.toLowerCase()));
  }, [confirmed, history.data]);

  const pendingKey = pending.map((claim) => claim.hash).join(",");
  const lastKey = useRef(pendingKey);
  useEffect(() => {
    const was = lastKey.current;
    lastKey.current = pendingKey;
    if (was !== "" && was !== pendingKey) refreshRewards(queryClient);
  }, [pendingKey, queryClient]);

  return pending;
}

/** Reward summaries with pending claims taken off what is claimable now. */
export function applyPendingClaims(
  summaries: Map<string, CampaignRewardSummary>,
  pending: readonly SentClaim[],
): Map<string, CampaignRewardSummary> {
  if (pending.length === 0) return summaries;
  const adjusted = new Map(summaries);
  for (const line of pending.flatMap((claim) => claim.lines)) {
    const key = campaignKey(line.id);
    const summary = adjusted.get(key);
    if (!summary) continue;
    const claimableNow = summary.claimableNow === null ? null : bigMax(0n, summary.claimableNow - line.amount);
    adjusted.set(key, {
      ...summary,
      claimable: bigMax(0n, summary.claimable - line.amount),
      claimableNow,
      claimableNowUsd:
        claimableNow === null ? null : tokenToUsd6(claimableNow, summary.rewardToken.decimals, summary.rewardTokenPrice),
    });
  }
  return adjusted;
}

/** Claim statuses with pending claims added to what has been claimed. */
export function applyPendingToStatuses(
  statuses: Map<string, ClaimStatus> | undefined,
  pending: readonly SentClaim[],
): Map<string, ClaimStatus> | undefined {
  if (!statuses || pending.length === 0) return statuses;
  const adjusted = new Map(statuses);
  for (const line of pending.flatMap((claim) => claim.lines)) {
    const key = campaignKey(line.id);
    const status = adjusted.get(key);
    if (status) adjusted.set(key, { ...status, alreadyClaimed: status.alreadyClaimed + line.amount });
  }
  return adjusted;
}

/**
 * `rewards.forUser` added up per campaign, with claims this session sent
 * and the API has not indexed yet already taken off.
 */
export function useRewardSummaries(address: Address | undefined) {
  const rewards = useUserRewards(address);
  const pending = usePendingClaims(address);
  const reported = useMemo(() => (rewards.data ? summarizeRewards(rewards.data.data) : undefined), [rewards.data]);
  const summaries = useMemo(() => reported && applyPendingClaims(reported, pending), [reported, pending]);
  return { summaries, pending, error: rewards.error };
}

const bigMax = (a: bigint, b: bigint) => (a > b ? a : b);
