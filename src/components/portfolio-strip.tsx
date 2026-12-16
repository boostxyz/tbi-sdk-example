"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useMemo } from "react";
import { formatUnits } from "viem";
import { useConnection } from "wagmi";
import { VAULTS } from "@/config";
import { DASH, formatToken, formatUsd6, sumUsd, tokenToUsd6 } from "@/lib/format";
import { latestPrice, summarizeRewards, useCampaigns, useUserRewards, useVaultHistories } from "@/lib/queries";
import { useVaultsMeta, useVaultsOverview } from "@/lib/vault-reads";
import { ClaimAllButton, nextUpdateText } from "./claim-controls";
import { cx, Skeleton } from "./ui";

/** A vault position's USD value in USD-6, from its asset amount and a float USD price. */
function positionUsd6(assets: bigint, decimals: number, price: number): bigint {
  return BigInt(Math.round(Number(formatUnits(assets, decimals)) * price * 1e6));
}

function Cell({
  label,
  aside,
  className,
  children,
}: {
  label: string;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cx("flex flex-col gap-2 bg-ink px-4 py-4 sm:min-h-[104px]", className)}>
      <div className="flex items-center justify-between gap-3">
        <span className="label">{label}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}

/** `undefined` while loading, `null` when a part of it has no USD value. */
function UsdValue({ value, tone }: { value: bigint | null | undefined; tone?: "lime" }) {
  if (value === undefined) return <Skeleton className="h-7 w-28" />;
  return (
    <span
      className={cx(
        "num text-[20px] leading-none font-medium sm:text-[24px]",
        value === null || value === 0n ? "text-dim" : tone === "lime" && "text-lime",
      )}
    >
      {value === null ? DASH : formatUsd6(value)}
    </span>
  );
}

/**
 * The connected wallet at a glance: what it has deposited across the vaults
 * (on-chain balances priced with the vault history's latest DefiLlama price),
 * what it has earned in rewards and what it can claim now (`rewards.forUser`),
 * with the same claim-all button as the rewards page.
 */
export function PortfolioStrip() {
  const { address } = useConnection();
  const campaigns = useCampaigns(address);
  const rewards = useUserRewards(address);
  const { overview, error: overviewError } = useVaultsOverview(address);
  const { meta } = useVaultsMeta();
  const held = VAULTS.filter((vault) => (overview.get(vault.slug)?.assets ?? 0n) > 0n);
  const latest = useVaultHistories(held.map((vault) => vault.slug));
  const summaries = useMemo(() => (rewards.data ? summarizeRewards(rewards.data.data) : undefined), [rewards.data]);

  if (!address) return null;

  const positionsRead =
    VAULTS.every((vault) => overview.get(vault.slug)?.assets !== undefined) &&
    held.every((vault) => meta.has(vault.slug));
  let deposited: bigint | null | undefined;
  if (overviewError) deposited = null;
  else if (positionsRead && !latest.isPending) {
    deposited = sumUsd(
      held.map((vault) => {
        const price = latestPrice(latest.histories.get(vault.slug));
        const decimals = meta.get(vault.slug)?.asset.decimals;
        const assets = overview.get(vault.slug)?.assets;
        return price === null || decimals === undefined || assets === undefined
          ? null
          : positionUsd6(assets, decimals, price);
      }),
    );
  }

  const rows = summaries ? [...summaries.values()] : [];
  const earned = summaries
    ? sumUsd(rows.map((s) => tokenToUsd6(s.accumulatedRewards, s.rewardToken.decimals, s.rewardTokenPrice)))
    : rewards.error
      ? null
      : undefined;
  const claimable = summaries ? sumUsd(rows.map((s) => s.claimableNowUsd)) : rewards.error ? null : undefined;
  const tokens = new Set(rows.map((s) => s.rewardToken.address.toLowerCase()));
  const token = tokens.size === 1 ? rows[0]?.rewardToken : undefined;
  const earnedRaw = rows.reduce((sum, s) => sum + s.accumulatedRewards, 0n);
  const nextUpdate = rows
    .filter((s) => (s.accruedPending ?? 0n) > 0n)
    .map((s) => nextUpdateText(s.claimability))
    .find(Boolean);
  const claimChains = [...new Set(rows.filter((s) => (s.claimableNow ?? 0n) > 0n).map((s) => s.id.chainId))];

  return (
    <section aria-label="Your portfolio" className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-3">
      <Cell label="Your deposits">
        <UsdValue value={deposited} />
        {deposited !== undefined && (
          <span className="text-[12px] text-muted">
            {held.length === 0
              ? "No deposits yet"
              : `In ${held.length} vault${held.length === 1 ? "" : "s"}`}
          </span>
        )}
      </Cell>

      <Cell label="Rewards earned">
        <UsdValue value={earned} />
        {token && earnedRaw > 0n && (
          <span className="num text-[12px] text-muted">
            {formatToken(earnedRaw, token.decimals)} {token.symbol}
          </span>
        )}
      </Cell>

      <Cell
        label="Claimable now"
        className="col-span-2 sm:col-span-1"
        aside={
          <Link href="/rewards" className="text-[12px] text-muted hover:text-lime">
            Rewards →
          </Link>
        }
      >
        <UsdValue value={claimable} tone="lime" />
        {nextUpdate && <span className="num text-[11px] text-amber">{nextUpdate}</span>}
        {summaries &&
          campaigns.data &&
          claimChains.map((chainId) => (
            <ClaimAllButton
              key={chainId}
              rewardChainId={chainId}
              campaigns={campaigns.data.data}
              summaries={summaries}
            />
          ))}
      </Cell>
    </section>
  );
}
