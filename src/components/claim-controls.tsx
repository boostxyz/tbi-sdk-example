"use client";

import type { Campaign, Claimability } from "@boostxyz/tbi-sdk";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useState } from "react";
import { useConnection, useSwitchChain, useWalletClient } from "wagmi";
import { campaignKey } from "@/lib/campaigns";
import { asAppChainId, chainName } from "@/lib/chains";
import { describeError } from "@/lib/errors";
import { formatToken, unixToDate } from "@/lib/format";
import type { CampaignRewardSummary, TrackedTx } from "@/lib/queries";
import type { RewardGroup } from "@/lib/reward-groups";
import { tbi } from "@/lib/tbi";
import { TxTracker } from "./tx-tracker";
import { Button } from "./ui";

const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayAndTime = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** `2:00 PM` today, `Dec 16, 2:00 PM` otherwise, in the viewer's time zone. */
function when(date: Date): string {
  return date.toDateString() === new Date().toDateString() ? timeOfDay.format(date) : dayAndTime.format(date);
}

/** When accrued rewards next become claimable, in words, from the campaign's `claimability`. */
export function nextUpdateText(claimability: Claimability | null): string | null {
  if (!claimability) return null;
  if (claimability.overdue) return "next update any minute";
  if (claimability.nextExpectedAt) return `next update ~${when(claimability.nextExpectedAt)}`;
  if (claimability.awaitingFinalization) return "claimable when the rewards period closes";
  return null;
}

function refreshRewards(queryClient: QueryClient) {
  for (const key of [
    ["tbi", "rewards"],
    ["tbi", "claim-statuses"],
    ["tbi", "claim-history"],
    ["tbi", "campaigns"],
    ["tbi", "claim-simulation"],
  ]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

/**
 * The connected wallet on a reward chain. The SDK's claim helpers take a viem
 * `WalletClient`, and its simulations run on the wallet's own network, so
 * both only work once the wallet is on the reward chain.
 */
function useRewardChainWallet(rewardChainId: number) {
  const { address, chainId } = useConnection();
  const target = asAppChainId(rewardChainId);
  const onChain = target !== undefined && chainId === target;
  const { data: walletClient } = useWalletClient({ chainId: target, query: { enabled: onChain } });
  return { address, target, onChain, walletClient: onChain ? walletClient : undefined };
}

function ReasonButton({ children }: { children: ReactNode }) {
  return (
    <Button size="sm" disabled className="h-auto min-h-8 w-full py-1.5 text-left whitespace-normal">
      {children}
    </Button>
  );
}

function SwitchButton({ target }: { target: number }) {
  const switchChain = useSwitchChain();
  const chainId = asAppChainId(target);
  return (
    <div className="flex flex-col gap-1">
      <Button
        size="sm"
        variant="secondary"
        className="w-full"
        disabled={!chainId || switchChain.isPending}
        onClick={() => chainId && switchChain.mutate({ chainId })}
      >
        {switchChain.isPending ? "Check your wallet…" : `Switch to ${chainName(target)} to claim`}
      </Button>
      {switchChain.error && <p className="text-[11px] text-red">{describeError(switchChain.error)}</p>}
    </div>
  );
}

interface ClaimPreview {
  willSucceed: boolean;
  revertReason: string | undefined;
  amount: bigint;
}

/**
 * Claims one vault's rewards. Once the wallet is on the reward chain the
 * claim is dry-run automatically and the button is labelled with what it
 * would pay, or disabled with why not. A single campaign goes through
 * `tbi.claim.simulate` / `tbi.claim`; a vault with several (an ended one and
 * a live one) goes through `tbi.claimAll.simulate` / `tbi.claimAll({ ids })`.
 */
export function ClaimButton({
  group,
  claimable,
  readOnly = false,
}: {
  group: RewardGroup;
  claimable: readonly Campaign[];
  readOnly?: boolean;
}) {
  const queryClient = useQueryClient();
  const { address, onChain, walletClient } = useRewardChainWallet(group.rewardChainId);
  const [tx, setTx] = useState<TrackedTx | null>(null);
  const { token } = group;
  const claimableNow = group.claimableNow ?? 0n;
  const ids = claimable.map((c) => c.id);
  const single = ids.length === 1 ? ids[0] : undefined;

  const simulation = useQuery({
    queryKey: ["tbi", "claim-simulation", ids.map(campaignKey), address ?? null, claimableNow.toString()],
    queryFn: async (): Promise<ClaimPreview> => {
      if (!single) {
        const result = await tbi.claimAll.simulate({ walletClient: walletClient!, address: address!, ids });
        return {
          willSucceed: result.willSucceed,
          revertReason: result.revertReason,
          amount: result.claims.reduce((sum, line) => sum + line.amount, 0n),
        };
      }
      const result = await tbi.claim.simulate({ walletClient: walletClient!, id: single, address: address! });
      return { willSucceed: result.willSucceed, revertReason: result.revertReason, amount: result.amountClaimable };
    },
    enabled: !readOnly && !!walletClient && !!address && ids.length > 0,
    staleTime: 30_000,
    retry: false,
  });

  const claim = useMutation({
    mutationFn: async () =>
      single
        ? (await tbi.claim({ walletClient: walletClient!, id: single, address: address! })).hash
        : (await tbi.claimAll({ walletClient: walletClient!, address: address!, ids })).hash,
    onSuccess: (hash) =>
      setTx({
        chainId: group.rewardChainId,
        hash,
        watch: single ? { address: address!, campaignId: single } : undefined,
        sentAt: Date.now(),
      }),
  });
  const onSettled = useCallback(() => refreshRewards(queryClient), [queryClient]);

  if (tx) return <TxTracker tx={tx} label="Claim" onSettled={onSettled} />;
  if (readOnly) return null;
  if (group.claimableNow === null) return <ReasonButton>Claim unavailable right now</ReasonButton>;

  if (ids.length === 0) {
    if (group.status === "pending") {
      return <ReasonButton>Rewards start {when(unixToDate(group.startTime))}</ReasonButton>;
    }
    const next = nextUpdateText(group.claimability);
    const hasPending = (group.accruedPending ?? 0n) > 0n;
    return <ReasonButton>{hasPending && next ? `Nothing to claim yet — ${next}` : "Nothing to claim"}</ReasonButton>;
  }

  if (!onChain) return <SwitchButton target={group.rewardChainId} />;
  if (simulation.isPending) return <ReasonButton>Checking claim…</ReasonButton>;
  if (simulation.error) return <ReasonButton>Can&apos;t check this claim: {describeError(simulation.error)}</ReasonButton>;

  const preview = simulation.data;
  if (!preview.willSucceed || preview.amount === 0n) {
    return <ReasonButton>Can&apos;t claim: {preview.revertReason ?? "nothing to claim"}</ReasonButton>;
  }

  return (
    <div className="flex flex-col gap-1">
      <Button size="sm" className="w-full" disabled={claim.isPending} onClick={() => claim.mutate()}>
        {claim.isPending ? "Confirm in wallet…" : `Claim ${formatToken(preview.amount, token.decimals)} ${token.symbol}`}
      </Button>
      {claim.error && <p className="text-[11px] text-red">{describeError(claim.error)}</p>}
    </div>
  );
}

/**
 * Claims every vault on one reward chain in a single transaction. Dry-run
 * with `tbi.claimAll.simulate` as soon as the wallet is on the reward chain;
 * `tbi.claimAll({ chainId })` finds the claimable campaigns within the
 * client's scope itself.
 */
export function ClaimAllButton({
  rewardChainId,
  campaigns,
  summaries,
  readOnly = false,
}: {
  rewardChainId: number;
  campaigns: readonly Campaign[];
  summaries: Map<string, CampaignRewardSummary>;
  readOnly?: boolean;
}) {
  const queryClient = useQueryClient();
  const { address, onChain, walletClient } = useRewardChainWallet(rewardChainId);
  const [tx, setTx] = useState<TrackedTx | null>(null);

  const onThisChain = campaigns.filter((c) => c.id.chainId === rewardChainId);
  const claimable = onThisChain
    .map((c) => ({ campaign: c, summary: summaries.get(campaignKey(c.id)) }))
    .filter(({ summary }) => (summary?.claimableNow ?? 0n) > 0n);
  const fingerprint = claimable.map(({ campaign, summary }) => `${campaignKey(campaign.id)}=${summary?.claimableNow}`);

  const simulation = useQuery({
    queryKey: ["tbi", "claim-simulation", "all", rewardChainId, address ?? null, fingerprint],
    queryFn: () => tbi.claimAll.simulate({ walletClient: walletClient!, address: address!, chainId: rewardChainId }),
    enabled: !readOnly && !!walletClient && !!address && claimable.length > 0,
    staleTime: 30_000,
    retry: false,
  });

  const claimAll = useMutation({
    mutationFn: () => tbi.claimAll({ walletClient: walletClient!, address: address!, chainId: rewardChainId }),
    onSuccess: ({ hash }) => setTx({ chainId: rewardChainId, hash, sentAt: Date.now() }),
  });
  const onSettled = useCallback(() => refreshRewards(queryClient), [queryClient]);

  if (tx) return <TxTracker tx={tx} label="Claim all" onSettled={onSettled} />;
  if (readOnly) return null;

  if (claimable.length === 0) {
    const next = onThisChain
      .map((c) => summaries.get(campaignKey(c.id)))
      .filter((s) => (s?.accruedPending ?? 0n) > 0n)
      .map((s) => s?.claimability?.nextExpectedAt)
      .filter((d): d is Date => !!d)
      .sort((a, b) => a.getTime() - b.getTime())[0];
    return <ReasonButton>{next ? `Nothing to claim yet — next update ~${when(next)}` : "Nothing to claim yet"}</ReasonButton>;
  }

  if (!onChain) return <SwitchButton target={rewardChainId} />;
  if (simulation.isPending) return <ReasonButton>Checking claim…</ReasonButton>;
  if (simulation.error) return <ReasonButton>Can&apos;t check this claim: {describeError(simulation.error)}</ReasonButton>;

  const preview = simulation.data;
  if (!preview.willSucceed || preview.claims.length === 0) {
    return <ReasonButton>Can&apos;t claim: {preview.revertReason ?? "nothing to claim"}</ReasonButton>;
  }

  const tokens = new Set(
    preview.claims.map((line) => onThisChain.find((c) => campaignKey(c.id) === campaignKey(line.id))?.rewardToken.address),
  );
  const token = onThisChain.find((c) => campaignKey(c.id) === campaignKey(preview.claims[0]!.id))?.rewardToken;
  const total = preview.claims.reduce((sum, line) => sum + line.amount, 0n);
  const label =
    tokens.size === 1 && token
      ? `Claim all · ${formatToken(total, token.decimals)} ${token.symbol}`
      : `Claim all (${preview.claims.length})`;

  return (
    <div className="flex flex-col gap-1">
      <Button className="w-full" disabled={claimAll.isPending} onClick={() => claimAll.mutate()}>
        {claimAll.isPending ? "Confirm in wallet…" : label}
      </Button>
      {claimAll.error && <p className="text-[11px] text-red">{describeError(claimAll.error)}</p>}
    </div>
  );
}
