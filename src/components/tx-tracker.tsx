"use client";

import type { IndexedPositionStatus, TransactionReceiptState } from "@boostxyz/tbi-sdk";
import { type ReactNode, useEffect, useRef } from "react";
import { explorerUrl } from "@/lib/chains";
import { type TrackedTx, useTransactionStatus } from "@/lib/queries";
import { ExternalLink, Pill } from "./ui";

const receiptPill: Record<TransactionReceiptState, ReactNode> = {
  not_found: <Pill tone="amber">Submitted</Pill>,
  pending: <Pill tone="amber">Confirming</Pill>,
  success: <Pill tone="lime">Confirmed</Pill>,
  reverted: <Pill tone="red">Failed</Pill>,
};

/**
 * Follows a sent transaction with `tbi.transactions.status`: the receipt
 * first, then, when `tx.watch` is set, the wallet's position as the rewards
 * indexer sees it, which trails the chain by a minute or more.
 */
export function TxTracker({
  tx,
  label,
  onSettled,
  renderIndexer,
}: {
  tx: TrackedTx;
  label: string;
  onSettled?: (state: "success" | "reverted") => void;
  renderIndexer?: (indexer: IndexedPositionStatus) => ReactNode;
}) {
  const status = useTransactionStatus(tx);
  const state = status.data?.receipt.state;
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current || (state !== "success" && state !== "reverted")) return;
    fired.current = true;
    onSettled?.(state);
  }, [state, onSettled]);

  const link = explorerUrl(tx.chainId, "tx", tx.hash);

  return (
    <div className="flex flex-col gap-1.5 border border-line bg-ink px-3 py-2 text-[12px]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted">{label}</span>
        <span className="flex items-center gap-3">
          {link && (
            <ExternalLink href={link} className="text-[11px] text-dim">
              View ↗
            </ExternalLink>
          )}
          {state ? receiptPill[state] : <Pill tone="amber">Submitted</Pill>}
        </span>
      </div>
      {state === "success" && status.data?.indexer && renderIndexer && (
        <div className="text-[11px] text-muted">{renderIndexer(status.data.indexer)}</div>
      )}
      {state === "reverted" && <p className="text-[11px] text-red">The transaction failed on-chain.</p>}
      {status.error && <p className="text-[11px] text-dim">Status unavailable; check the transaction link.</p>}
    </div>
  );
}
