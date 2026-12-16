"use client";

import type { Campaign } from "@boostxyz/tbi-sdk";
import Link from "next/link";
import { formatBpsShort, formatInterval, formatRelative, formatToken, unixToDate } from "@/lib/format";
import type { CampaignRewardSummary } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { RewardsCredit } from "./apy";

const dateOnly = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

function countryName(code: string): string {
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * The rewards add-on for one vault: what the extra APY is and until when, what
 * the connected wallet has earned, and the fine print (eligibility only when
 * the wallet does not qualify, `restrictedCountries` as a footnote).
 */
export function RewardsCallout({
  campaign,
  summary,
  connected,
}: {
  campaign: Campaign;
  summary: CampaignRewardSummary | undefined;
  connected: boolean;
}) {
  const now = useNow(30_000);
  const token = campaign.rewardToken;
  const start = unixToDate(campaign.startTime);
  const end = unixToDate(campaign.endTime);
  const live = campaign.status === "active";
  const upcoming = campaign.status === "pending";
  const rate = campaign.boostApyBps ?? campaign.modes.fixedApy?.rateBps ?? campaign.modes.apyCap?.capRateBps ?? null;
  const upTo = campaign.boostApyBps === null && !campaign.modes.fixedApy;
  const restricted = campaign.metadata?.restrictedCountries ?? [];
  const notEligible = campaign.userPosition !== null && !campaign.userPosition.isEligible;
  const cadence = campaign.claimability ? formatInterval(campaign.claimability.buildIntervalSeconds) : null;

  if (!live && !upcoming && !summary) return null;

  return (
    <section className="flex flex-col gap-3 border border-line border-l-2 border-l-lime bg-panel px-4 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex flex-col gap-1">
          {live || upcoming ? (
            <p className="text-[14px]">
              {rate !== null && (
                <>
                  {upTo ? "Up to " : ""}
                  <span className="num font-medium text-lime">
                    {upTo ? "" : "+"}
                    {formatBpsShort(rate)}
                  </span>{" "}
                </>
              )}
              {rate === null ? "Extra" : "extra"} APY in {token.symbol} rewards on this vault
              {upcoming ? ` from ${dateOnly.format(start)}` : ""} until {dateOnly.format(end)}
            </p>
          ) : (
            <p className="text-[14px]">Rewards on this vault ended {dateOnly.format(end)}.</p>
          )}
          <p className="text-[12px] text-muted">
            {upcoming && start.getTime() > now ? `Rewards start ${formatRelative(start, now)}. ` : ""}
            {live || upcoming
              ? `Earned every second you hold shares${cadence ? `, claimable as rewards update about every ${cadence}` : ""}.`
              : "Anything you earned stays claimable on the Rewards page."}
          </p>
        </div>
        {connected && summary && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-[13px] text-muted">
              You&apos;ve earned{" "}
              <span className="num text-fg">
                {formatToken(summary.accumulatedRewards, token.decimals)} {token.symbol}
              </span>
            </span>
            <Link
              href="/rewards"
              className="inline-flex h-8 items-center bg-lime px-3 text-[12px] font-medium whitespace-nowrap text-ink hover:bg-lime-deep"
            >
              {summary.claimableNow !== null && summary.claimableNow > 0n
                ? `Claim ${formatToken(summary.claimableNow, token.decimals, 2)} ${token.symbol}`
                : "View rewards"}
            </Link>
          </div>
        )}
      </div>
      {notEligible && <p className="text-[12px] text-amber">This wallet isn&apos;t eligible for these rewards.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-dim">
          {restricted.length > 0 ? `Rewards not available in: ${restricted.map(countryName).join(", ")}.` : ""}
        </p>
        <RewardsCredit />
      </div>
    </section>
  );
}
