"use client";

import { isAddressEqual } from "viem";
import { useConnection } from "wagmi";
import { vaultBySlug } from "@/config";
import { explorerUrl } from "@/lib/chains";
import { formatRelative, formatToken, formatUsdNumber, shortHex } from "@/lib/format";
import { useVaultActivity } from "@/lib/queries";
import type { VaultActivityItem } from "@/lib/vault-activity";
import { useNow } from "@/lib/use-now";
import { useVaultsMeta } from "@/lib/vault-reads";
import { cx, SectionTitle, Skeleton } from "./ui";
import { VaultLogo } from "./vault-logo";

const itemKey = (item: VaultActivityItem) => `${item.txHash}:${item.logIndex}`;

/**
 * The latest deposits into and withdrawals from the vaults, read from the
 * vaults' own events on Base by this app's `/api/activity` route, which also
 * prices them and leaves out dust. Rows are keyed by log, so
 * after the first load only rows new since the last poll play the fade-in.
 */
export function ActivityFeed() {
  const { address } = useConnection();
  const activity = useVaultActivity();
  const { meta } = useVaultsMeta();
  const now = useNow(15_000);

  return (
    <section>
      <SectionTitle
        aside={
          <span className="inline-flex items-center gap-1.5 text-[11px] text-dim">
            <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-lime" />
            Live
          </span>
        }
      >
        Activity
      </SectionTitle>
      <div className="border border-line">
        {activity.isPending ? (
          <div className="flex flex-col gap-3 px-4 py-4">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : activity.error ? (
          <p className="px-4 py-5 text-[13px] text-muted">Activity is unavailable right now.</p>
        ) : activity.data.length === 0 ? (
          <p className="px-4 py-5 text-[13px] text-muted">No recent deposits or withdrawals.</p>
        ) : (
          <ul>
            {activity.data.map((item) => {
              const vault = vaultBySlug(item.slug);
              const asset = meta.get(item.slug)?.asset;
              const assets = BigInt(item.assets);
              const deposit = item.kind === "deposit";
              const link = explorerUrl(vault?.chainId ?? 0, "tx", item.txHash);
              return (
                <li
                  key={itemKey(item)}
                  className="flex animate-activity-in items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0 motion-reduce:animate-none"
                >
                  <VaultLogo logo={vault?.logo} size={22} />
                  <p className="flex min-w-0 flex-1 flex-col text-[13px] sm:flex-row sm:gap-1">
                    <span className="truncate">
                      <span className="num">
                        {address && isAddressEqual(address, item.account) ? "You" : shortHex(item.account)}
                      </span>{" "}
                      <span className={cx(deposit ? "text-lime" : "text-red")}>{deposit ? "deposited" : "withdrew"}</span>
                    </span>
                    <span className="num truncate">
                      {asset ? `${formatToken(assets, asset.decimals)} ${asset.symbol}` : "…"}
                      {item.usd !== null && <span className="text-dim"> · {formatUsdNumber(item.usd)}</span>}
                    </span>
                  </p>
                  {link ? (
                    <a
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                      className="num shrink-0 text-[11px] text-dim hover:text-lime"
                    >
                      {formatRelative(new Date(item.t * 1000), now)} ↗
                    </a>
                  ) : (
                    <span className="num shrink-0 text-[11px] text-dim">{formatRelative(new Date(item.t * 1000), now)}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
