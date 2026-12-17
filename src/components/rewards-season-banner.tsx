"use client";

import { useMemo } from "react";
import { useConnection } from "wagmi";
import { VAULTS } from "@/config";
import { formatBpsShort, formatRelative } from "@/lib/format";
import { useCampaigns } from "@/lib/queries";
import { useVisitorCountry } from "@/lib/region";
import { restrictsVisitor } from "@/lib/restrictions";
import { rewardsSeason } from "@/lib/rewards-season";
import { useNow } from "@/lib/use-now";

const DAY_MS = 86_400_000;
const dateOnly = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function timeLeft(end: Date, now: number): string {
  const ms = end.getTime() - now;
  return ms >= 2 * DAY_MS ? `${Math.floor(ms / DAY_MS)} days left` : `ends ${formatRelative(end, now)}`;
}

/**
 * The rewards running across the vaults, as the protocol would announce them:
 * the extra APY, which vaults, until when, and a bar for how much of the
 * period has gone. Hidden when no vault has live or upcoming rewards the
 * visitor's country may take part in.
 */
export function RewardsSeasonBanner() {
  const { address } = useConnection();
  const campaigns = useCampaigns(address);
  const now = useNow(60_000);
  const country = useVisitorCountry();
  const season = useMemo(
    () =>
      campaigns.data
        ? rewardsSeason(
            campaigns.data.data.filter((campaign) => !restrictsVisitor(campaign, country)),
            VAULTS,
          )
        : null,
    [campaigns.data, country],
  );
  if (!season) return null;

  const started = season.status === "active";
  const where = season.everyVault
    ? "on every vault"
    : `on ${season.vaultCount} vault${season.vaultCount === 1 ? "" : "s"}`;
  const span = season.end ? season.end.getTime() - season.start.getTime() : 0;
  const elapsed = started && season.end && span > 0 ? Math.min(1, Math.max(0, (now - season.start.getTime()) / span)) : null;

  return (
    <section aria-label="Rewards" className="border border-line border-l-2 border-l-lime bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-3">
        <p className="text-[14px]">
          {season.rateBps !== null ? (
            <>
              {season.upTo ? "Up to " : ""}
              <span className="num font-medium text-lime">+{formatBpsShort(season.rateBps)}</span> extra APY
            </>
          ) : (
            "Extra rewards"
          )}{" "}
          {where}
          {season.tokenSymbol ? `, paid in ${season.tokenSymbol}` : ""}
        </p>
        <p className="num text-[12px] text-muted">
          {started ? (
            season.end && (
              <>
                <span className="text-fg">{timeLeft(season.end, now)}</span> · ends {dateOnly.format(season.end)}
              </>
            )
          ) : (
            <>
              <span className="text-fg">starts {formatRelative(season.start, now)}</span>
              {season.end ? ` · until ${dateOnly.format(season.end)}` : ""}
            </>
          )}
        </p>
      </div>
      {elapsed !== null && (
        <div
          role="progressbar"
          aria-label="Time elapsed in the rewards period"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(elapsed * 100)}
          className="h-[3px] bg-line"
        >
          <div className="h-full min-w-[3px] bg-lime" style={{ width: `${elapsed * 100}%` }} />
        </div>
      )}
    </section>
  );
}
