import {
  type Campaign,
  type CampaignId,
  type CampaignStatus,
  serializeCampaignId,
} from "@boostxyz/tbi-sdk";
import { isAddressEqual } from "viem";
import { VAULTS, type VaultDefinition } from "@/config";

/** Statuses the app lists. `draft` is reserved by the API; `cancelled` campaigns are hidden. */
export const LISTED_STATUSES = ["pending", "active", "ended", "finalized"] as const satisfies readonly CampaignStatus[];

export const STATUS_RANK: Record<CampaignStatus, number> = {
  active: 0,
  pending: 1,
  ended: 2,
  finalized: 3,
  cancelled: 4,
  draft: 5,
};

/**
 * A campaign rewards a vault when its target is the vault's share token on the
 * vault's chain. `target.chainId` is the event chain (Base here), not the
 * reward chain in `campaign.id.chainId` (Base Sepolia).
 */
function rewardsVault(campaign: Campaign, vault: VaultDefinition): boolean {
  return campaign.target.chainId === vault.chainId && isAddressEqual(campaign.target.address, vault.address);
}

/** The campaign to feature for a vault: running first, then upcoming, then the most recent past one. */
export function primaryCampaignFor(campaigns: readonly Campaign[], vault: VaultDefinition): Campaign | undefined {
  return campaigns
    .filter((campaign) => rewardsVault(campaign, vault))
    .toSorted((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || Number(b.startTime - a.startTime))[0];
}

export function vaultForCampaign(
  vaults: readonly VaultDefinition[],
  campaign: Pick<Campaign, "target">,
): VaultDefinition | undefined {
  return vaults.find(
    (vault) => campaign.target.chainId === vault.chainId && isAddressEqual(campaign.target.address, vault.address),
  );
}

export const campaignKey = (id: CampaignId) => serializeCampaignId(id);

export function sameCampaign(a: CampaignId, b: CampaignId): boolean {
  return a.chainId === b.chainId && a.campaignIndex === b.campaignIndex;
}

/** The name a reward row is shown under: the vault it rewards, else the campaign's own display name. */
export function rewardLabel(campaign: Campaign): string {
  return vaultForCampaign(VAULTS, campaign)?.name ?? campaign.metadata?.name ?? "Vault";
}
