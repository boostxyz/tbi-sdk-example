import type { Campaign, CampaignStatus, Claimability, ClaimStatus, TokenMeta } from "@boostxyz/tbi-sdk";
import { VAULTS, type VaultDefinition } from "@/config";
import { campaignKey, rewardLabel, STATUS_RANK, vaultForCampaign } from "./campaigns";
import { tokenToUsd6 } from "./format";
import type { CampaignRewardSummary } from "./queries";

/**
 * One row of the rewards page: every campaign that rewards the same vault in
 * the same token on the same reward chain, added up. A protocol usually runs
 * one campaign per vault at a time, but a vault can have an ended one and a
 * new one, and users think in vaults, not campaigns.
 */
export interface RewardGroup {
  key: string;
  label: string;
  vault: VaultDefinition | undefined;
  campaigns: Campaign[];
  /** The group's most relevant status: live, then upcoming, then ended. */
  status: CampaignStatus;
  rewardChainId: number;
  token: TokenMeta;
  earned: bigint;
  claimableNow: bigint | null;
  accruedPending: bigint | null;
  claimableNowUsd: bigint | null;
  accruedPendingUsd: bigint | null;
  claimed: bigint | null;
  claimedUsd: bigint | null;
  earnedUsd: bigint | null;
  /** Whether the wallet has entered any of the group's campaigns. */
  earning: boolean;
  /** The soonest expected update among campaigns with rewards waiting for one. */
  claimability: Claimability | null;
  startTime: bigint;
}

const add = (a: bigint | null, b: bigint | null) => (a === null || b === null ? null : a + b);

export function buildRewardGroups(
  campaigns: readonly Campaign[],
  summaries: Map<string, CampaignRewardSummary>,
  statuses: Map<string, ClaimStatus> | undefined,
): RewardGroup[] {
  const groups = new Map<string, RewardGroup>();
  const sorted = [...campaigns].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]);

  for (const campaign of sorted) {
    const key = [
      campaign.id.chainId,
      campaign.target.chainId,
      campaign.target.address.toLowerCase(),
      campaign.rewardToken.address.toLowerCase(),
    ].join(":");
    const summary = summaries.get(campaignKey(campaign.id));
    const status = statuses?.get(campaignKey(campaign.id));
    const price = campaign.rewardTokenPrice;
    const decimals = campaign.rewardToken.decimals;
    const earned = summary?.accumulatedRewards ?? 0n;
    const claimed = statuses ? (status?.alreadyClaimed ?? 0n) : null;

    const contribution = {
      earned,
      earnedUsd: tokenToUsd6(earned, decimals, price),
      claimableNow: summary ? summary.claimableNow : 0n,
      claimableNowUsd: summary ? summary.claimableNowUsd : 0n,
      accruedPending: summary ? summary.accruedPending : 0n,
      accruedPendingUsd: summary ? summary.accruedPendingUsd : 0n,
      claimed,
      claimedUsd: claimed === null ? null : tokenToUsd6(claimed, decimals, price),
    };
    const waiting = (summary?.accruedPending ?? 0n) > 0n ? (summary?.claimability ?? null) : null;

    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, {
        key,
        label: rewardLabel(campaign),
        vault: vaultForCampaign(VAULTS, campaign),
        campaigns: [campaign],
        status: campaign.status,
        rewardChainId: campaign.id.chainId,
        token: campaign.rewardToken,
        ...contribution,
        earning: !!summary,
        claimability: waiting ?? campaign.claimability,
        startTime: campaign.startTime,
      });
      continue;
    }
    const sooner =
      waiting?.nextExpectedAt &&
      (!existing.claimability?.nextExpectedAt || waiting.nextExpectedAt < existing.claimability.nextExpectedAt);
    groups.set(key, {
      ...existing,
      campaigns: [...existing.campaigns, campaign],
      earned: existing.earned + contribution.earned,
      earnedUsd: add(existing.earnedUsd, contribution.earnedUsd),
      claimableNow: add(existing.claimableNow, contribution.claimableNow),
      claimableNowUsd: add(existing.claimableNowUsd, contribution.claimableNowUsd),
      accruedPending: add(existing.accruedPending, contribution.accruedPending),
      accruedPendingUsd: add(existing.accruedPendingUsd, contribution.accruedPendingUsd),
      claimed: add(existing.claimed, contribution.claimed),
      claimedUsd: add(existing.claimedUsd, contribution.claimedUsd),
      earning: existing.earning || !!summary,
      claimability: sooner ? waiting : existing.claimability,
    });
  }

  return [...groups.values()].sort(
    (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.label.localeCompare(b.label),
  );
}

/** Campaigns in a group with something claimable now, for building the claim. */
export function claimableCampaigns(group: RewardGroup, summaries: Map<string, CampaignRewardSummary>): Campaign[] {
  return group.campaigns.filter((c) => (summaries.get(campaignKey(c.id))?.claimableNow ?? 0n) > 0n);
}
