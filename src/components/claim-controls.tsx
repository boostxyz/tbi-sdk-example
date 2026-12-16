"use client";

import type { Campaign, Claimability, TbiClaimAllSimulationResult } from "@boostxyz/tbi-sdk";
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useState } from "react";
import type { Hex, WalletClient } from "viem";
import { useConnection } from "wagmi";
import { campaignKey } from "@/lib/campaigns";
import { formatToken, unixToDate } from "@/lib/format";
import type { CampaignRewardSummary, TrackedTx } from "@/lib/queries";
import type { RewardGroup } from "@/lib/reward-groups";
import { tbi } from "@/lib/tbi";
import { useOnChain } from "@/lib/use-on-chain";
import { ActionError } from "./action-error";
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
  ]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

function ReasonButton({ children }: { children: ReactNode }) {
  return (
    <Button size="sm" disabled className="h-auto min-h-8 w-full py-1.5 text-left whitespace-normal">
      {children}
    </Button>
  );
}

type ClaimStep = "switch" | "check" | "sign";

const STEP_LABEL: Record<ClaimStep, string> = {
  switch: "Switching network…",
  check: "Checking claim…",
  sign: "Confirm in wallet…",
};

interface ClaimCalls {
  simulate: (walletClient: WalletClient) => Promise<{ willSucceed: boolean; revertReason?: string }>;
  send: (walletClient: WalletClient) => Promise<Hex>;
}

/** A claim-all dry run that found no claims fails, instead of succeeding with nothing to send. */
function nothingToClaim(result: TbiClaimAllSimulationResult): Pick<TbiClaimAllSimulationResult, "willSucceed" | "revertReason"> {
  if (result.claims.length > 0) return result;
  return { willSucceed: false, revertReason: result.revertReason ?? "nothing to claim" };
}

/**
 * A claim run from one click: switch the wallet to the reward chain if it is
 * on another one, dry-run the claim with the SDK's `simulate` so one that
 * would revert stops with its reason before the wallet asks to sign, then
 * send it. Both run through the wallet, so the switch comes first.
 */
function useClaimFlow(rewardChainId: number, onSent: (hash: Hex) => void) {
  const { needsSwitch, walletClient } = useOnChain(rewardChainId);
  const [step, setStep] = useState<ClaimStep>("check");
  const mutation = useMutation({
    mutationFn: async (calls: ClaimCalls) => {
      setStep(needsSwitch ? "switch" : "check");
      const client = await walletClient();
      setStep("check");
      const preview = await calls.simulate(client);
      if (!preview.willSucceed) throw new Error(`Can't claim: ${preview.revertReason ?? "the claim would revert"}`);
      setStep("sign");
      return calls.send(client);
    },
    onSuccess: onSent,
  });
  return { run: mutation.mutate, busy: mutation.isPending ? STEP_LABEL[step] : null, error: mutation.error };
}

function ClaimAction({
  label,
  busy,
  error,
  onClick,
  size,
}: {
  label: string;
  busy: string | null;
  error: Error | null;
  onClick: () => void;
  size?: "sm";
}) {
  return (
    <div className="flex flex-col gap-1">
      <Button size={size} className="w-full" disabled={busy !== null} onClick={onClick}>
        {busy ?? label}
      </Button>
      <ActionError error={error} compact />
    </div>
  );
}

/**
 * Claims one vault's rewards. The label comes from the API's `claimableNow`;
 * the click runs {@link useClaimFlow}. A single campaign goes through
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
  const { address } = useConnection();
  const [tx, setTx] = useState<TrackedTx | null>(null);
  const ids = claimable.map((c) => c.id);
  const single = ids.length === 1 ? ids[0] : undefined;
  const flow = useClaimFlow(group.rewardChainId, (hash) =>
    setTx({
      chainId: group.rewardChainId,
      hash,
      watch: single && address ? { address, campaignId: single } : undefined,
      sentAt: Date.now(),
    }),
  );
  const onSettled = useCallback(() => refreshRewards(queryClient), [queryClient]);

  if (tx) return <TxTracker tx={tx} label="Claim" onSettled={onSettled} />;
  if (readOnly || !address) return null;
  if (group.claimableNow === null) return <ReasonButton>Claim unavailable right now</ReasonButton>;

  if (ids.length === 0) {
    if (group.status === "pending") {
      return <ReasonButton>Rewards start {when(unixToDate(group.startTime))}</ReasonButton>;
    }
    const next = nextUpdateText(group.claimability);
    const hasPending = (group.accruedPending ?? 0n) > 0n;
    return <ReasonButton>{hasPending && next ? `Nothing to claim yet — ${next}` : "Nothing to claim"}</ReasonButton>;
  }

  return (
    <ClaimAction
      size="sm"
      label={`Claim ${formatToken(group.claimableNow, group.token.decimals)} ${group.token.symbol}`}
      busy={flow.busy}
      error={flow.error}
      onClick={() =>
        flow.run(
          single
            ? {
                simulate: (walletClient) => tbi.claim.simulate({ walletClient, id: single, address }),
                send: async (walletClient) => (await tbi.claim({ walletClient, id: single, address })).hash,
              }
            : {
                simulate: async (walletClient) => nothingToClaim(await tbi.claimAll.simulate({ walletClient, address, ids })),
                send: async (walletClient) => (await tbi.claimAll({ walletClient, address, ids })).hash,
              },
        )
      }
    />
  );
}

/**
 * Claims every vault on one reward chain in a single transaction. The label
 * adds up the API's `claimableNow`; the click runs {@link useClaimFlow} with
 * `tbi.claimAll.simulate` / `tbi.claimAll({ chainId })`, which find the
 * claimable campaigns within the client's scope themselves.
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
  const { address } = useConnection();
  const [tx, setTx] = useState<TrackedTx | null>(null);
  const flow = useClaimFlow(rewardChainId, (hash) => setTx({ chainId: rewardChainId, hash, sentAt: Date.now() }));
  const onSettled = useCallback(() => refreshRewards(queryClient), [queryClient]);

  const onThisChain = campaigns.filter((c) => c.id.chainId === rewardChainId);
  const claimable = onThisChain
    .map((c) => ({ campaign: c, amount: summaries.get(campaignKey(c.id))?.claimableNow ?? 0n }))
    .filter(({ amount }) => amount > 0n);

  if (tx) return <TxTracker tx={tx} label="Claim all" onSettled={onSettled} />;
  if (readOnly || !address) return null;

  if (claimable.length === 0) {
    const next = onThisChain
      .map((c) => summaries.get(campaignKey(c.id)))
      .filter((s) => (s?.accruedPending ?? 0n) > 0n)
      .map((s) => s?.claimability?.nextExpectedAt)
      .filter((d): d is Date => !!d)
      .sort((a, b) => a.getTime() - b.getTime())[0];
    return <ReasonButton>{next ? `Nothing to claim yet — next update ~${when(next)}` : "Nothing to claim yet"}</ReasonButton>;
  }

  const tokens = new Set(claimable.map(({ campaign }) => campaign.rewardToken.address.toLowerCase()));
  const token = claimable[0]!.campaign.rewardToken;
  const total = claimable.reduce((sum, { amount }) => sum + amount, 0n);
  const label =
    tokens.size === 1
      ? `Claim all · ${formatToken(total, token.decimals)} ${token.symbol}`
      : `Claim all (${claimable.length})`;

  return (
    <ClaimAction
      label={label}
      busy={flow.busy}
      error={flow.error}
      onClick={() =>
        flow.run({
          simulate: async (walletClient) =>
            nothingToClaim(await tbi.claimAll.simulate({ walletClient, address, chainId: rewardChainId })),
          send: async (walletClient) => (await tbi.claimAll({ walletClient, address, chainId: rewardChainId })).hash,
        })
      }
    />
  );
}
