import type { Campaign } from "@boostxyz/tbi-sdk";
import type { VaultDefinition } from "@/config";
import { primaryCampaignFor } from "./campaigns";
import { unixToDate } from "./format";

/** The rewards running across the protocol's vaults, summed up for one banner. */
export interface RewardsSeason {
  /** `pending` until the first of them starts. */
  status: "active" | "pending";
  /** Vaults with live or upcoming rewards, and whether that is all of them. */
  vaultCount: number;
  everyVault: boolean;
  /** The highest extra APY among them, in basis points; `null` when none states one. */
  rateBps: bigint | null;
  /** The rate is a cap rather than what is paid now, or the vaults pay different rates. */
  upTo: boolean;
  /** The reward token's symbol when they all pay the same one. */
  tokenSymbol: string | null;
  start: Date;
  /** When they all end, if that is the same moment for every vault; otherwise `null`. */
  end: Date | null;
}

/**
 * The extra APY a campaign states: what it pays now (`boostApyBps`), else its
 * fixed rate, else its cap. `upTo` when the figure is a cap.
 */
function statedRate(campaign: Campaign): { bps: bigint | null; upTo: boolean } {
  if (campaign.boostApyBps !== null) return { bps: campaign.boostApyBps, upTo: false };
  if (campaign.modes.fixedApy) return { bps: campaign.modes.fixedApy.rateBps, upTo: false };
  return { bps: campaign.modes.apyCap?.capRateBps ?? null, upTo: true };
}

/**
 * The vaults' live or upcoming rewards as one season, from each vault's
 * featured campaign; `null` when no vault has any.
 */
export function rewardsSeason(campaigns: readonly Campaign[], vaults: readonly VaultDefinition[]): RewardsSeason | null {
  const running = vaults
    .map((vault) => primaryCampaignFor(campaigns, vault))
    .filter((c): c is Campaign => c?.status === "active" || c?.status === "pending");
  const first = running[0];
  if (!first) return null;

  const rates = running.map(statedRate);
  const stated = rates.flatMap((rate) => (rate.bps === null ? [] : [rate.bps]));
  const rateBps = stated.length > 0 ? stated.reduce((max, bps) => (bps > max ? bps : max)) : null;
  const symbols = new Set(running.map((c) => c.rewardToken.symbol));
  const ends = new Set(running.map((c) => c.endTime));

  return {
    status: running.some((c) => c.status === "active") ? "active" : "pending",
    vaultCount: running.length,
    everyVault: running.length === vaults.length,
    rateBps,
    upTo: rates.some((rate) => rate.upTo) || new Set(stated).size > 1,
    tokenSymbol: symbols.size === 1 ? first.rewardToken.symbol : null,
    start: unixToDate(running.reduce((min, c) => (c.startTime < min ? c.startTime : min), first.startTime)),
    end: ends.size === 1 ? unixToDate(first.endTime) : null,
  };
}
