"use client";

import type { Campaign } from "@boostxyz/tbi-sdk";
import { formatBps, formatBpsShort, formatRelative, unixToDate } from "@/lib/format";
import { useRegionRestricted } from "@/lib/region";
import { useNow } from "@/lib/use-now";
import { cx } from "./ui";

/**
 * The extra APY a Rabbithole campaign pays on top of the vault (`boostApyBps`),
 * as a chip shown next to, never added to, the vault's own APY. Before the
 * campaign starts `boostApyBps` is null, so the chip shows the campaign's
 * cap (`modes.apyCap`) or fixed rate (`modes.fixedApy`) and when it starts.
 * Not shown to visitors from a country the campaign restricts.
 */
function RewardsChip({ campaign, size = "sm" }: { campaign: Campaign | undefined; size?: "sm" | "md" }) {
  const now = useNow(30_000);
  const restricted = useRegionRestricted(campaign);
  if (!campaign || restricted) return null;
  const cap = campaign.modes.fixedApy?.rateBps ?? campaign.modes.apyCap?.capRateBps ?? null;
  const upTo = campaign.modes.fixedApy ? "" : "up to ";
  const chip = cx(
    "inline-flex items-center whitespace-nowrap font-mono font-medium tracking-[-0.01em]",
    size === "md" ? "h-6 px-2 text-[12px]" : "h-5 px-1.5 text-[11px]",
  );

  if (campaign.status === "active") {
    const label =
      campaign.boostApyBps !== null
        ? `+${formatBpsShort(campaign.boostApyBps)} rewards`
        : cap !== null
          ? `+${upTo}${formatBpsShort(cap)} rewards`
          : "+rewards";
    return <span className={cx(chip, "bg-lime text-ink")}>{label}</span>;
  }

  if (campaign.status === "pending") {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={cx(chip, "border border-lime/60 text-lime")}>
          {cap !== null ? `+${upTo}${formatBpsShort(cap)} rewards` : "+rewards"}
        </span>
        <span className="num text-[11px] text-muted">
          {unixToDate(campaign.startTime).getTime() > now
            ? `rewards start ${formatRelative(unixToDate(campaign.startTime), now)}`
            : "rewards starting"}
        </span>
      </span>
    );
  }

  return null;
}

/**
 * The vault's own APY (`protocolApyBps`), with any incentive the vault's
 * protocol pays itself (`incentiveRewards`, e.g. a governance token) on a
 * small line beneath, and the Rabbithole rewards chip beside it.
 */
export function VaultApy({ campaign, size = "sm" }: { campaign: Campaign | undefined; size?: "sm" | "lg" }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cx("num", size === "lg" ? "text-[24px] font-medium" : "text-[14px]")}>
          {formatBps(campaign?.protocolApyBps)}
        </span>
        <RewardsChip campaign={campaign} size={size === "lg" ? "md" : "sm"} />
      </div>
      {campaign?.incentiveRewards.map((reward) => (
        <span
          key={`${reward.chainId}:${reward.token.address}`}
          title={`Paid by the vault's protocol in ${reward.token.symbol}`}
          className="num text-[11px] text-dim"
        >
          +{formatBps(reward.apyBps)} in {reward.token.symbol}
        </span>
      ))}
    </div>
  );
}

/** The small "Rewards by Rabbithole" credit, the way a protocol credits its rewards distributor. */
export function RewardsCredit({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-[11px] text-dim", className)}>
      <span aria-hidden className="size-1.5 bg-lime" />
      Rewards by Rabbithole
    </span>
  );
}
