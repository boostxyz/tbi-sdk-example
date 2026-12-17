"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useConnection } from "wagmi";
import { VAULTS } from "@/config";
import { primaryCampaignFor } from "@/lib/campaigns";
import { chainName } from "@/lib/chains";
import { describeError } from "@/lib/errors";
import { DASH, formatCompact, formatToken, formatUsd6 } from "@/lib/format";
import { useCampaigns, useVaultHistories } from "@/lib/queries";
import { useVisitorCountry } from "@/lib/region";
import { restrictsVisitor } from "@/lib/restrictions";
import { type TokenInfo, useVaultsMeta, useVaultsOverview } from "@/lib/vault-reads";
import { ActivityFeed } from "./activity-feed";
import { RewardsCredit, VaultApy } from "./apy";
import { PortfolioStrip } from "./portfolio-strip";
import { PriceSparkline } from "./price-sparkline";
import { RewardsSeasonBanner } from "./rewards-season-banner";
import { VaultLogo } from "./vault-logo";
import { cx, ErrorNote, Skeleton } from "./ui";

/**
 * USD TVL when the SDK reports the vault's own TVL (`protocolTvl`), else the
 * on-chain `totalAssets()` in the vault's asset, which need not be a dollar token.
 */
export function VaultTvl({
  usd,
  totalAssets,
  asset,
}: {
  usd: bigint | null;
  totalAssets: bigint | undefined;
  asset: TokenInfo | undefined;
}) {
  if (usd !== null) return <>{formatUsd6(usd, { compact: true })}</>;
  if (totalAssets === undefined || !asset) return <>{DASH}</>;
  return (
    <>
      {formatCompact(totalAssets, asset.decimals)} <span className="text-[11px] text-muted">{asset.symbol}</span>
    </>
  );
}

/**
 * Phones get a card per vault: name, then APY, then TVL and position side by
 * side. From `md` it is a table; the price column needs room, so it only
 * shows from `lg`.
 */
const COLUMNS =
  "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_minmax(0,0.8fr)_minmax(0,1fr)_16px] lg:grid-cols-[minmax(220px,1.1fr)_minmax(150px,1fr)_minmax(0,2fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_16px]";

/** A table cell that carries its own label on phones, where there is no header row. */
function Cell({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1", className)}>
      <span className="label md:hidden">{label}</span>
      {children}
    </div>
  );
}

export function VaultList() {
  const { address } = useConnection();
  const campaigns = useCampaigns(address);
  const country = useVisitorCountry();
  const { overview } = useVaultsOverview(address);
  const { meta } = useVaultsMeta();
  const prices = useVaultHistories(VAULTS.map((vault) => vault.slug));

  const rows = VAULTS.map((vault) => ({
    vault,
    campaign: campaigns.data ? primaryCampaignFor(campaigns.data.data, vault) : undefined,
    onchain: overview.get(vault.slug),
    info: meta.get(vault.slug),
  }));
  // Every vault's rewards are kept from this visitor's country (or there are none): leave out the copy that promises them.
  const noRewardsOffered =
    campaigns.data !== undefined && rows.every((row) => !row.campaign || restrictsVisitor(row.campaign, country));
  const tvls = rows.map((row) => row.campaign?.protocolTvl ?? null);
  const totalTvl =
    campaigns.data && tvls.every((tvl) => tvl !== null) ? tvls.reduce<bigint>((a, b) => a + (b ?? 0n), 0n) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-[28px] leading-none font-bold tracking-[-0.03em]">Vaults</h1>
          <p className="max-w-[560px] text-muted">
            {noRewardsOffered
              ? "Deposit and earn the vault's yield."
              : "Deposit, earn the vault's yield, and collect extra rewards on top while you hold."}
          </p>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <span className="label">Total value locked</span>
          {totalTvl === null ? (
            <Skeleton className="h-7 w-24" />
          ) : (
            <span className="num text-[24px] font-medium">{formatUsd6(totalTvl, { compact: true })}</span>
          )}
        </div>
      </div>

      <RewardsSeasonBanner />

      <PortfolioStrip />

      {campaigns.error && <ErrorNote>Could not load APYs: {describeError(campaigns.error)}</ErrorNote>}

      <div className="border border-line">
        <div className={`hidden items-center gap-4 border-b border-line bg-panel px-4 py-2.5 md:grid ${COLUMNS}`}>
          <span className="label">Vault</span>
          <span className="label">APY</span>
          <span className="label hidden lg:block">Price · 30d</span>
          <span className="label">TVL</span>
          <span className="label">Your position</span>
          <span />
        </div>
        {rows.map(({ vault, campaign, onchain, info }) => (
          <Link
            key={vault.slug}
            href={`/vaults/${vault.slug}`}
            className={`group grid grid-cols-2 gap-x-4 gap-y-3 border-b border-line px-4 py-4 last:border-b-0 hover:bg-raised md:items-center md:gap-4 ${COLUMNS}`}
          >
            <div className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
              <VaultLogo logo={vault.logo} />
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-[15px] font-medium group-hover:text-lime">{vault.name}</span>
                <span className="num truncate text-[11px] text-dim">
                  {info ? info.asset.symbol : "…"} · {chainName(vault.chainId)}
                </span>
              </div>
            </div>
            <Cell label="APY" className="col-span-2 md:col-span-1">
              {campaigns.isPending ? <Skeleton className="h-5 w-32" /> : <VaultApy campaign={campaign} />}
            </Cell>
            <div className="hidden min-w-0 lg:block">
              <PriceSparkline history={prices.histories.get(vault.slug)} isPending={prices.isPending} />
            </div>
            <Cell label="TVL">
              <span className="num">
                {campaigns.isPending ? (
                  <Skeleton className="h-4 w-14" />
                ) : (
                  <VaultTvl usd={campaign?.protocolTvl ?? null} totalAssets={onchain?.totalAssets} asset={info?.asset} />
                )}
              </span>
            </Cell>
            <Cell label="Your position">
              <span className="num">
                {!address ? (
                  <span className="text-dim">{DASH}</span>
                ) : onchain?.assets === undefined || !info ? (
                  <Skeleton className="h-4 w-16" />
                ) : onchain.assets === 0n ? (
                  <span className="text-dim">0</span>
                ) : (
                  <>
                    {formatToken(onchain.assets, info.asset.decimals)}{" "}
                    <span className="text-[11px] text-muted">{info.asset.symbol}</span>
                  </>
                )}
              </span>
            </Cell>
            <span
              aria-hidden
              className="hidden text-dim transition-transform group-hover:translate-x-0.5 group-hover:text-lime md:block"
            >
              →
            </span>
          </Link>
        ))}
      </div>

      {!noRewardsOffered && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-[640px] text-[12px] text-dim">
            APY is the vault&apos;s own yield. Rewards are paid on top in a separate token and are not included in it.
          </p>
          <RewardsCredit />
        </div>
      )}

      <div className="mt-6">
        <ActivityFeed />
      </div>
    </div>
  );
}
