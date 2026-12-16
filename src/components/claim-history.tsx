"use client";

import type { Campaign } from "@boostxyz/tbi-sdk";
import type { Address } from "viem";
import { VAULTS } from "@/config";
import { rewardLabel, sameCampaign, vaultForCampaign } from "@/lib/campaigns";
import { explorerUrl } from "@/lib/chains";
import { describeError } from "@/lib/errors";
import { formatDateUtc, formatToken, shortHex } from "@/lib/format";
import { useClaimHistory } from "@/lib/queries";
import { Button, ErrorNote, ExternalLink, SectionTitle, Skeleton } from "./ui";
import { VaultLogo } from "./vault-logo";

const GRID = "grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-4";

/** The wallet's past reward claims from `tbi.claims.history`, newest first, within the client's scope, by vault name. */
export function ClaimHistory({ address, campaigns }: { address: Address; campaigns: readonly Campaign[] }) {
  const history = useClaimHistory(address);
  const entries = history.data?.pages.flatMap((page) => page.data) ?? [];

  return (
    <section>
      <SectionTitle aside={<span className="text-[11px] text-dim">New claims show up a minute or so after they land</span>}>
        History
      </SectionTitle>
      {history.error && <ErrorNote>Could not load claim history: {describeError(history.error)}</ErrorNote>}
      <div className="overflow-x-auto border border-line">
        <div className="min-w-[640px]">
          <div className={`${GRID} border-b border-line bg-panel px-4 py-2.5`}>
            <span className="label">Claimed (UTC)</span>
            <span className="label">Vault</span>
            <span className="label">Amount</span>
            <span className="label">Transaction</span>
          </div>
          {history.isPending ? (
            <div className="flex flex-col gap-3 px-4 py-4">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ) : entries.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted">No claims yet.</p>
          ) : (
            entries.map((entry) => {
              const campaign = campaigns.find((c) => sameCampaign(c.id, entry.id));
              const link = explorerUrl(entry.id.chainId, "tx", entry.transactionHash);
              return (
                <div
                  key={`${entry.transactionHash}:${entry.logIndex}`}
                  className={`${GRID} border-b border-line px-4 py-3 last:border-b-0`}
                >
                  <span className="num text-[12px] text-muted">{formatDateUtc(entry.claimedAt)}</span>
                  <span className="flex min-w-0 items-center gap-2">
                    <VaultLogo logo={campaign ? vaultForCampaign(VAULTS, campaign)?.logo : undefined} size={20} />
                    <span className="truncate">{campaign ? rewardLabel(campaign) : "Vault"}</span>
                  </span>
                  <span className="num">
                    {formatToken(entry.amount, entry.rewardToken.decimals)}{" "}
                    <span className="text-[11px] text-muted">{entry.rewardToken.symbol}</span>
                  </span>
                  <span className="num text-[12px]">
                    {link ? (
                      <ExternalLink href={link}>{shortHex(entry.transactionHash, 6, 4)} ↗</ExternalLink>
                    ) : (
                      shortHex(entry.transactionHash, 6, 4)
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
