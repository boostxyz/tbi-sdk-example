"use client";

import type { Campaign, CampaignId } from "@boostxyz/tbi-sdk";
import type { Address, Hex } from "viem";
import { VAULTS } from "@/config";
import { rewardLabel, sameCampaign, vaultForCampaign } from "@/lib/campaigns";
import { explorerUrl } from "@/lib/chains";
import { usePendingClaims } from "@/lib/claims";
import { describeError } from "@/lib/errors";
import { formatDateUtc, formatToken, shortHex } from "@/lib/format";
import { useClaimHistory } from "@/lib/queries";
import { Button, ErrorNote, ExternalLink, SectionTitle, Skeleton } from "./ui";
import { VaultLogo } from "./vault-logo";

const GRID = "grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-4";

interface HistoryRow {
  key: string;
  id: CampaignId;
  amount: bigint;
  symbol: string;
  decimals: number | null;
  hash: Hex;
  claimedAt: Date;
  /** Confirmed on-chain, not in the API's history yet. */
  indexing: boolean;
}

/**
 * The wallet's past reward claims from `tbi.claims.history`, newest first,
 * within the client's scope, by vault name. Claims sent this session that
 * the API has not indexed yet are listed on top, marked as indexing, until
 * they show up in the history itself.
 */
export function ClaimHistory({ address, campaigns }: { address: Address; campaigns: readonly Campaign[] }) {
  const history = useClaimHistory(address);
  const pending = usePendingClaims(address);
  const rows: HistoryRow[] = [
    ...pending.flatMap((claim) =>
      claim.lines.map((line, i) => ({
        key: `${claim.hash}:pending:${i}`,
        id: line.id,
        amount: line.amount,
        symbol: line.token.symbol,
        decimals: line.token.decimals,
        hash: claim.hash,
        claimedAt: new Date(claim.confirmedAt),
        indexing: true,
      })),
    ),
    ...(history.data?.pages.flatMap((page) =>
      page.data.map((entry) => ({
        key: `${entry.transactionHash}:${entry.logIndex}`,
        id: entry.id,
        amount: entry.amount,
        symbol: entry.rewardToken.symbol,
        decimals: entry.rewardToken.decimals,
        hash: entry.transactionHash,
        claimedAt: entry.claimedAt,
        indexing: false,
      })),
    ) ?? []),
  ];

  return (
    <section>
      <SectionTitle>History</SectionTitle>
      {history.error && <ErrorNote>Could not load claim history: {describeError(history.error)}</ErrorNote>}
      <div className="overflow-x-auto border border-line">
        <div className="min-w-[640px]">
          <div className={`${GRID} border-b border-line bg-panel px-4 py-2.5`}>
            <span className="label">Claimed (UTC)</span>
            <span className="label">Vault</span>
            <span className="label">Amount</span>
            <span className="label">Transaction</span>
          </div>
          {history.isPending && rows.length === 0 ? (
            <div className="flex flex-col gap-3 px-4 py-4">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ) : rows.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted">No claims yet.</p>
          ) : (
            rows.map((row) => {
              const campaign = campaigns.find((c) => sameCampaign(c.id, row.id));
              const link = explorerUrl(row.id.chainId, "tx", row.hash);
              return (
                <div key={row.key} className={`${GRID} border-b border-line px-4 py-3 last:border-b-0`}>
                  <span className="num flex flex-col text-[12px] text-muted">
                    {formatDateUtc(row.claimedAt)}
                    {row.indexing && <span className="text-[11px] text-amber">Indexing…</span>}
                  </span>
                  <span className="flex min-w-0 items-center gap-2">
                    <VaultLogo logo={campaign ? vaultForCampaign(VAULTS, campaign)?.logo : undefined} size={20} />
                    <span className="truncate">{campaign ? rewardLabel(campaign) : "Vault"}</span>
                  </span>
                  <span className="num">
                    {formatToken(row.amount, row.decimals)} <span className="text-[11px] text-muted">{row.symbol}</span>
                  </span>
                  <span className="num text-[12px]">
                    {link ? (
                      <ExternalLink href={link}>{shortHex(row.hash, 6, 4)} ↗</ExternalLink>
                    ) : (
                      shortHex(row.hash, 6, 4)
                    )}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
      {history.hasNextPage && (
        <div className="mt-3">
          <Button variant="secondary" size="sm" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
            {history.isFetchingNextPage ? "Loading…" : "Show older claims"}
          </Button>
        </div>
      )}
    </section>
  );
}
