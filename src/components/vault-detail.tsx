"use client";

import type { ReactNode } from "react";
import { useConnection } from "wagmi";
import { vaultBySlug } from "@/config";
import { campaignKey, primaryCampaignFor } from "@/lib/campaigns";
import { chainName, explorerUrl } from "@/lib/chains";
import { describeError } from "@/lib/errors";
import { DASH, formatToken } from "@/lib/format";
import { summarizeRewards, useCampaigns, useUserRewards, useVaultHistory } from "@/lib/queries";
import { useVaultPosition, useVaultsMeta } from "@/lib/vault-reads";
import { VaultApy } from "./apy";
import { PositionPanel } from "./position-panel";
import { RewardsCallout } from "./rewards-callout";
import { ErrorNote, ExternalLink, Skeleton } from "./ui";
import { VaultChart } from "./vault-chart";
import { VaultTvl } from "./vault-list";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[84px] flex-col gap-2 bg-ink px-4 py-3.5">
      <span className="label">{label}</span>
      {children}
    </div>
  );
}

export function VaultDetail({ slug }: { slug: string }) {
  const vault = vaultBySlug(slug)!;
  const { address } = useConnection();
  const campaigns = useCampaigns(address);
  const campaign = campaigns.data ? primaryCampaignFor(campaigns.data.data, vault) : undefined;
  const { meta: metas } = useVaultsMeta([vault]);
  const meta = metas.get(vault.slug);
  const position = useVaultPosition(vault, meta, address);
  const rewards = useUserRewards(address);
  const history = useVaultHistory(vault.slug);
  const summary =
    campaign && rewards.data ? summarizeRewards(rewards.data.data).get(campaignKey(campaign.id)) : undefined;
  const contractLink = explorerUrl(vault.chainId, "address", vault.address);
  const latestPrice = history.data?.points.at(-1)?.price ?? null;
  const positionUsd =
    position.sharesInAssets !== undefined && meta && latestPrice !== null
      ? (Number(position.sharesInAssets) / 10 ** meta.asset.decimals) * latestPrice
      : null;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-[32px] leading-none font-bold tracking-[-0.03em]">{vault.name}</h1>
          <p className="num flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
            <span>{meta ? `Deposit ${meta.asset.symbol}, receive ${meta.share.symbol}` : "…"}</span>
            <span>{chainName(vault.chainId)}</span>
            {contractLink && <ExternalLink href={contractLink}>Contract ↗</ExternalLink>}
          </p>
        </div>

        {campaigns.error && <ErrorNote>Could not load APY: {describeError(campaigns.error)}</ErrorNote>}

        <div className="grid gap-px border border-line bg-line sm:grid-cols-3">
          <Stat label="TVL">
            <span className="num text-[24px] font-medium">
              {campaigns.isPending ? (
                <Skeleton className="h-7 w-20" />
              ) : (
                <VaultTvl usd={campaign?.protocolTvl ?? null} totalAssets={position.totalAssets} asset={meta?.asset} />
              )}
            </span>
          </Stat>
          <Stat label="APY">
            {campaigns.isPending ? <Skeleton className="h-7 w-32" /> : <VaultApy campaign={campaign} size="lg" />}
          </Stat>
          <Stat label="Your position">
            {!address ? (
              <span className="num text-[24px] font-medium text-dim">{DASH}</span>
            ) : position.sharesInAssets === undefined || !meta ? (
              <Skeleton className="h-7 w-24" />
            ) : (
              <span className="flex flex-col gap-0.5">
                <span className="num text-[24px] font-medium">
                  {formatToken(position.sharesInAssets, meta.asset.decimals)}{" "}
                  <span className="text-[12px] text-muted">{meta.asset.symbol}</span>
                </span>
                {positionUsd !== null && <span className="num text-[11px] text-dim">≈ {usd.format(positionUsd)}</span>}
              </span>
            )}
          </Stat>
        </div>

        {campaign && <RewardsCallout campaign={campaign} summary={summary} connected={!!address} />}

        <VaultChart slug={vault.slug} />
      </div>

      <aside className="max-lg:order-first lg:sticky lg:top-20">
        {meta ? (
          <PositionPanel vault={vault} meta={meta} position={position} campaign={campaign} />
        ) : (
          <div className="flex flex-col gap-3 border border-line bg-panel p-4">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        )}
        {position.error && (
          <div className="mt-3">
            <ErrorNote>{describeError(position.error)}</ErrorNote>
          </div>
        )}
      </aside>
    </div>
  );
}
