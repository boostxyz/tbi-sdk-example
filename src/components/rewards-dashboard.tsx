"use client";

import type { Campaign, TokenMeta } from "@boostxyz/tbi-sdk";
import Link from "next/link";
import { useMemo } from "react";
import { type Address, isAddressEqual } from "viem";
import { useConnection } from "wagmi";
import { campaignKey, rewardLabel, STATUS_RANK } from "@/lib/campaigns";
import { chainName } from "@/lib/chains";
import { describeError } from "@/lib/errors";
import { formatInterval, formatToken, formatUsd6, shortHex, sumUsd } from "@/lib/format";
import { buildRewardGroups, claimableCampaigns, type RewardGroup } from "@/lib/reward-groups";
import { applyPendingToStatuses, useRewardSummaries } from "@/lib/claims";
import { type CampaignRewardSummary, useCampaigns, useCampaignsById, useClaimStatuses } from "@/lib/queries";
import { useRegionRestricted } from "@/lib/region";
import { RewardsCredit } from "./apy";
import { ClaimAllButton, ClaimButton, nextUpdateText } from "./claim-controls";
import { ClaimHistory } from "./claim-history";
import { ErrorNote, Skeleton } from "./ui";
import { VaultIncentives } from "./vault-incentives";
import { VaultLogo } from "./vault-logo";

function Amount({ raw, usd, token, tone }: { raw: bigint | null; usd: bigint | null; token: TokenMeta; tone?: "lime" }) {
  if (raw === null) return <span className="num text-dim">—</span>;
  return (
    <div className="flex flex-col gap-0.5">
      <span className={`num text-[14px] ${raw === 0n ? "text-dim" : tone === "lime" ? "text-lime" : ""}`}>
        {formatToken(raw, token.decimals)} <span className="text-[11px] text-muted">{token.symbol}</span>
      </span>
      {raw > 0n && <span className="num text-[11px] text-dim">{formatUsd6(usd)}</span>}
    </div>
  );
}

const ROW_GRID =
  "grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,1.3fr)] md:items-start md:gap-4";

function RewardRow({
  group,
  claimable,
  summaries,
  readOnly,
}: {
  group: RewardGroup;
  claimable: readonly Campaign[];
  summaries: Map<string, CampaignRewardSummary>;
  readOnly: boolean;
}) {
  const next = nextUpdateText(group.claimability);
  const restricted = useRegionRestricted(...group.campaigns);

  return (
    <div className={`${ROW_GRID} border-b border-line px-4 py-4 last:border-b-0`}>
      <div className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
        <VaultLogo logo={group.vault?.logo} />
        <div className="flex min-w-0 flex-col gap-1">
          {group.vault ? (
            <Link href={`/vaults/${group.vault.slug}`} className="truncate font-medium hover:text-lime">
              {group.label}
            </Link>
          ) : (
            <span className="truncate font-medium" title={group.label}>
              {group.label}
            </span>
          )}
          <span className="text-[11px] text-dim">
            {group.status === "pending"
              ? "Rewards not started"
              : group.status === "active"
                ? group.earning
                  ? "Earning"
                  : restricted
                    ? "Not earning"
                    : "Not earning yet: deposit to start"
                : "Rewards ended"}
          </span>
        </div>
      </div>
      <Cell label="Earned">
        <Amount raw={group.earned} usd={group.earnedUsd} token={group.token} />
      </Cell>
      <Cell label="Claimable now">
        <Amount raw={group.claimableNow} usd={group.claimableNowUsd} token={group.token} tone="lime" />
      </Cell>
      <Cell label="Pending">
        <Amount raw={group.accruedPending} usd={group.accruedPendingUsd} token={group.token} />
        {(group.accruedPending ?? 0n) > 0n && next && <span className="num text-[11px] text-amber">{next}</span>}
      </Cell>
      <Cell label="Claimed">
        <Amount raw={group.claimed} usd={group.claimedUsd} token={group.token} />
      </Cell>
      <div className="col-span-2 flex min-h-7 flex-col justify-center md:col-span-1">
        <ClaimButton group={group} claimable={claimable} summaries={summaries} readOnly={readOnly} />
      </div>
    </div>
  );
}

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="label md:hidden">{label}</span>
      {children}
    </div>
  );
}

/**
 * The wallet's rewards across this protocol's vaults. `watch` (from
 * `?address=`) shows another wallet read-only.
 */
export function RewardsDashboard({ watch }: { watch?: Address }) {
  const { address: connected } = useConnection();
  const address = watch ?? connected;
  const readOnly = !!watch && !(connected && isAddressEqual(watch, connected));
  const campaigns = useCampaigns(address);
  const rewards = useRewardSummaries(address);
  const { summaries } = rewards;
  const listed = campaigns.data?.data;
  const unlisted = useMemo(() => {
    if (!summaries || !listed) return [];
    const known = new Set(listed.map((c) => campaignKey(c.id)));
    return [...summaries.values()].map((s) => s.id).filter((id) => !known.has(campaignKey(id)));
  }, [summaries, listed]);
  const extra = useCampaignsById(unlisted);

  const shown = useMemo(() => {
    if (!summaries || !listed) return [];
    return [...listed, ...extra.data]
      .filter((c) => summaries.has(campaignKey(c.id)) || c.status === "active" || c.status === "pending")
      .sort(
        (a, b) =>
          STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
          rewardLabel(a).localeCompare(rewardLabel(b)) ||
          b.id.campaignIndex - a.id.campaignIndex,
      );
  }, [summaries, listed, extra.data]);
  const statuses = useClaimStatuses(
    address,
    shown.map((campaign) => campaign.id),
  );
  const claimStatuses = useMemo(
    () => applyPendingToStatuses(statuses.data, rewards.pending),
    [statuses.data, rewards.pending],
  );
  const groups = useMemo(
    () => (summaries ? buildRewardGroups(shown, summaries, claimStatuses) : []),
    [shown, summaries, claimStatuses],
  );

  const rewardChains = [...new Set(shown.map((campaign) => campaign.id.chainId))];
  const cadence = shown.find((c) => c.claimability)?.claimability?.buildIntervalSeconds;
  const tokens = [...new Set(shown.map((c) => c.rewardToken.symbol))];

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-[28px] leading-none font-bold tracking-[-0.03em]">Rewards</h1>
        <p className="max-w-[640px] text-muted">
          Extra rewards for holding vault shares{tokens.length > 0 ? `, paid in ${tokens.join(", ")}` : ""}. They
          accrue every second and become claimable as rewards update
          {cadence ? `, about every ${formatInterval(cadence)}` : ""}.
          {rewardChains.length > 0 ? ` Claims are made on ${rewardChains.map(chainName).join(", ")}.` : ""}
        </p>
      </div>
      <RewardsCredit />
    </div>
  );

  if (!address) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="border border-dashed border-line-strong px-5 py-10">
          <p className="font-medium">No wallet connected.</p>
          <p className="mt-1 text-[13px] text-muted">Connect a wallet to see what it has earned and claim it.</p>
        </div>
      </div>
    );
  }

  const loaded = !!summaries && !!listed && !extra.isPending;
  const claimableNowUsd = loaded ? sumUsd([...summaries.values()].map((s) => s.claimableNowUsd)) : null;
  const pendingUsd = loaded ? sumUsd([...summaries.values()].map((s) => s.accruedPendingUsd)) : null;
  const claimedUsd = statuses.data ? sumUsd(groups.map((g) => g.claimedUsd)) : null;
  const nextUpdate = groups
    .filter((g) => (g.accruedPending ?? 0n) > 0n)
    .map((g) => nextUpdateText(g.claimability))
    .find(Boolean);
  const error = campaigns.error ?? rewards.error ?? extra.error ?? statuses.error;

  return (
    <div className="flex flex-col gap-8">
      {header}
      {watch && (
        <p className="num border-l-2 border-amber px-3 py-2 text-[12px] text-amber">
          Viewing {shortHex(watch)}
          {readOnly ? " (read-only)" : ""}
        </p>
      )}
      {error && <ErrorNote>{describeError(error)}</ErrorNote>}

      <div className="grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="col-span-2 flex flex-col gap-3 bg-ink px-4 py-4 md:col-span-1">
          <span className="label">Claimable now</span>
          {loaded ? (
            <span className="num text-[30px] leading-none font-medium text-lime">{formatUsd6(claimableNowUsd)}</span>
          ) : (
            <Skeleton className="h-8 w-32" />
          )}
          <div className="flex min-h-9 flex-col justify-center gap-2">
            {loaded &&
              rewardChains.map((chainId) => (
                <ClaimAllButton
                  key={chainId}
                  rewardChainId={chainId}
                  campaigns={shown}
                  summaries={summaries}
                  readOnly={readOnly}
                />
              ))}
          </div>
        </div>
        <div className="flex flex-col gap-2 bg-ink px-4 py-4">
          <span className="label">Pending</span>
          {loaded ? (
            <span className="num text-[22px] font-medium">{formatUsd6(pendingUsd)}</span>
          ) : (
            <Skeleton className="h-6 w-24" />
          )}
          <span className="num text-[11px] text-amber">{nextUpdate ?? ""}</span>
        </div>
        <div className="flex flex-col gap-2 bg-ink px-4 py-4">
          <span className="label">Claimed</span>
          {loaded && (statuses.data || shown.length === 0) ? (
            <span className="num text-[22px] font-medium">{formatUsd6(claimedUsd ?? 0n)}</span>
          ) : (
            <Skeleton className="h-6 w-24" />
          )}
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-[13px] font-bold tracking-wide uppercase">By vault</h2>
        <div className="border border-line">
          <div className={`${ROW_GRID} hidden border-b border-line bg-panel px-4 py-2.5 md:grid`}>
            <span className="label">Vault</span>
            <span className="label">Earned</span>
            <span className="label">Claimable now</span>
            <span className="label">Pending</span>
            <span className="label">Claimed</span>
            <span />
          </div>
          {!loaded ? (
            <div className="flex flex-col gap-3 px-4 py-5">
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-3/4" />
            </div>
          ) : groups.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted">No rewards on any vault yet.</p>
          ) : (
            groups.map((group) => (
              <RewardRow
                key={group.key}
                group={group}
                claimable={claimableCampaigns(group, summaries)}
                summaries={summaries}
                readOnly={readOnly}
              />
            ))
          )}
        </div>
      </section>

      {loaded && <VaultIncentives address={address} campaigns={shown} summaries={summaries} readOnly={readOnly} />}

      <ClaimHistory address={address} campaigns={shown} />
    </div>
  );
}
