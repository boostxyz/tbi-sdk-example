import type { CampaignId } from "@boostxyz/tbi-sdk";
import type { Address, Hex } from "viem";
import { parseEther } from "viem";
import { baseSepolia } from "viem/chains";
import { campaignKey } from "./campaigns";
import type { ClaimLine } from "./claims";
import type { CampaignRewardSummary } from "./queries";

/**
 * Below this much ETH on the reward chain, a claim is sent by this app's
 * server (`/api/claims/relay`) instead of the wallet. Base Sepolia claims
 * cost a fraction of that.
 */
const RELAY_BELOW = parseEther("0.00001");

/** Whether a wallet with `balance` on `rewardChainId` should have its claim sent for it. */
export function shouldRelay(rewardChainId: number, balance: bigint | undefined): boolean {
  return rewardChainId === baseSepolia.id && balance !== undefined && balance < RELAY_BELOW;
}

/**
 * Has this app's server send the claim and pay its gas. `ids` names the
 * campaigns; without it, everything claimable on the reward chain. The
 * claim lines come back with each campaign's token from the wallet's reward
 * rows, as a claim the wallet sends does.
 */
export async function relayClaim(
  address: Address,
  ids: readonly CampaignId[] | undefined,
  summaries: Map<string, CampaignRewardSummary>,
): Promise<{ hash: Hex; lines: ClaimLine[] }> {
  const response = await fetch("/api/claims/relay", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address, ids }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    hash?: Hex;
    claims?: { id: CampaignId; amount: string }[];
    error?: string;
  };
  if (!response.ok || !body.hash) throw new Error(body.error ?? "The claim could not be sent.");
  const lines = (body.claims ?? []).flatMap((claim) => {
    const token = summaries.get(campaignKey(claim.id))?.rewardToken;
    return token ? [{ id: claim.id, amount: BigInt(claim.amount), token }] : [];
  });
  return { hash: body.hash, lines };
}
