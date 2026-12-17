"use client";

import type { Campaign, Claimability, TbiClaimAllSimulationResult } from "@boostxyz/tbi-sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import type { Hex, WalletClient } from "viem";
import { useBalance, useConfig, useConnection } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { campaignKey } from "@/lib/campaigns";
import { asAppChainId } from "@/lib/chains";
import { type ClaimLine, claimMutationKey, refreshRewards, type SentClaim } from "@/lib/claims";
import { formatToken, unixToDate } from "@/lib/format";
import type { CampaignRewardSummary } from "@/lib/queries";
import { useRegionRestricted } from "@/lib/region";
import { relayClaim, shouldRelay } from "@/lib/relay-claim";
import type { RewardGroup } from "@/lib/reward-groups";
import { tbi } from "@/lib/tbi";
import { useOnChain } from "@/lib/use-on-chain";
import { ActionError } from "./action-error";
import { RegionLockedButton } from "./region-locked";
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

/** Why there is no claim button, as plain text where the button would be. */
function Reason({ children }: { children: ReactNode }) {
  return <p className="text-[12px] text-muted">{children}</p>;
}

/** What a confirmed claim paid. The transaction is linked from the claim history. */
function Claimed({ claim }: { claim: SentClaim }) {
  const token = claim.lines[0]?.token;
  const oneToken = !!token && claim.lines.every((line) => line.token.address === token.address);
  const total = claim.lines.reduce((sum, line) => sum + line.amount, 0n);
  return (
    <p className="text-[12px] text-lime">
      ✓ Claimed{oneToken ? ` ${formatToken(total, token.decimals)} ${token.symbol}` : ""}
    </p>
  );
}

type ClaimStep = "switch" | "check" | "sign" | "confirm";

/** How long "✓ Claimed" shows before the spot goes back to its usual state. */
const CLAIMED_NOTE_MS = 6_000;

const STEP_LABEL: Record<ClaimStep, string> = {
  switch: "Switching network…",
  check: "Checking claim…",
  sign: "Confirm in wallet…",
  confirm: "Claiming…",
};

interface ClaimPreview {
  willSucceed: boolean;
  revertReason?: string;
  lines: readonly ClaimLine[];
}

interface ClaimCalls {
  simulate: (walletClient: WalletClient) => Promise<ClaimPreview>;
  send: (walletClient: WalletClient) => Promise<Hex>;
  /** Has this app's server send the same claim and pay its gas (`relayClaim`). */
  relay: () => Promise<{ hash: Hex; lines: readonly ClaimLine[] }>;
}

/**
 * A claim run from one click: switch the wallet to the reward chain if it is
 * on another one, dry-run the claim with the SDK's `simulate` so one that
 * would revert stops with its reason before the wallet asks to sign, send it,
 * and wait for the receipt. A wallet with next to no ETH on the reward chain
 * (`shouldRelay`) has the claim sent by this app's server instead, which pays
 * the gas; the button looks the same either way. It runs under
 * {@link claimMutationKey}, so the confirmed claim is in the mutation cache
 * for `usePendingClaims` to find.
 */
function useClaimFlow(rewardChainId: number) {
  const config = useConfig();
  const queryClient = useQueryClient();
  const { address } = useConnection();
  const { needsSwitch, walletClient } = useOnChain(rewardChainId);
  const gas = useBalance({ address, chainId: asAppChainId(rewardChainId), query: { enabled: !!address } });
  const [step, setStep] = useState<ClaimStep>("check");
  const [justClaimed, setJustClaimed] = useState<SentClaim | null>(null);
  useEffect(() => {
    if (!justClaimed) return;
    const timer = setTimeout(() => setJustClaimed(null), CLAIMED_NOTE_MS);
    return () => clearTimeout(timer);
  }, [justClaimed]);
  const mutation = useMutation({
    mutationKey: claimMutationKey(address),
    gcTime: 30 * 60_000,
    mutationFn: async (calls: ClaimCalls): Promise<SentClaim> => {
      let hash: Hex;
      let lines: readonly ClaimLine[];
      if (shouldRelay(rewardChainId, gas.data?.value)) {
        setStep("confirm");
        ({ hash, lines } = await calls.relay());
      } else {
        setStep(needsSwitch ? "switch" : "check");
        const client = await walletClient();
        setStep("check");
        const preview = await calls.simulate(client);
        if (!preview.willSucceed || preview.lines.length === 0) {
          throw new Error(`Can't claim: ${preview.revertReason ?? "nothing to claim"}`);
        }
        setStep("sign");
        hash = await calls.send(client);
        lines = preview.lines;
      }
      setStep("confirm");
      const receipt = await waitForTransactionReceipt(config, { chainId: asAppChainId(rewardChainId)!, hash });
      if (receipt.status !== "success") throw new Error("The claim failed on-chain.");
      return { chainId: rewardChainId, hash, lines, confirmedAt: Date.now() };
    },
    onSuccess: (claim) => {
      setJustClaimed(claim);
      refreshRewards(queryClient);
    },
  });
  return {
    run: mutation.mutate,
    busy: mutation.isPending ? STEP_LABEL[step] : null,
    error: mutation.error,
    claimed: justClaimed,
  };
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
  error: unknown;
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

/** A claim-all dry run as claim lines, with each campaign's token from the wallet's reward rows. */
function claimAllPreview(
  result: TbiClaimAllSimulationResult,
  summaries: Map<string, CampaignRewardSummary>,
): ClaimPreview {
  const lines = result.claims.flatMap((claim) => {
    const token = summaries.get(campaignKey(claim.id))?.rewardToken;
    return token ? [{ id: claim.id, amount: claim.amount, token }] : [];
  });
  return { willSucceed: result.willSucceed, revertReason: result.revertReason, lines };
}

/**
 * Claims one vault's rewards. The label comes from the API's `claimableNow`;
 * the click runs {@link useClaimFlow}. A single campaign goes through
 * `tbi.claim.simulate` / `tbi.claim`; a vault with several (an ended one and
 * a live one) goes through `tbi.claimAll.simulate` / `tbi.claimAll({ ids })`.
 * Greyed out, with the reason on hover, for a visitor from a country one of
 * the vault's campaigns restricts.
 */
export function ClaimButton({
  group,
  claimable,
  summaries,
  readOnly = false,
}: {
  group: RewardGroup;
  claimable: readonly Campaign[];
  summaries: Map<string, CampaignRewardSummary>;
  readOnly?: boolean;
}) {
  const { address } = useConnection();
  const flow = useClaimFlow(group.rewardChainId);
  const restricted = useRegionRestricted(...group.campaigns);
  const ids = claimable.map((c) => c.id);
  const single = ids.length === 1 ? ids[0] : undefined;

  if (readOnly || !address) return null;
  if (restricted) return <RegionLockedButton size="sm" label="Not available in your region" className="w-full" />;
  if (group.claimableNow === null) return <Reason>Claim unavailable right now</Reason>;
  if (ids.length === 0 && !flow.busy) {
    if (flow.claimed) return <Claimed claim={flow.claimed} />;
    return (
      <Reason>
        {group.status === "pending" ? `Rewards start ${when(unixToDate(group.startTime))}` : "Nothing to claim yet"}
      </Reason>
    );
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
                simulate: async (walletClient) => {
                  const result = await tbi.claim.simulate({ walletClient, id: single, address });
                  const lines =
                    result.amountClaimable > 0n ? [{ id: single, amount: result.amountClaimable, token: group.token }] : [];
                  return { willSucceed: result.willSucceed, revertReason: result.revertReason, lines };
                },
                send: async (walletClient) => (await tbi.claim({ walletClient, id: single, address })).hash,
                relay: () => relayClaim(address, ids, summaries),
              }
            : {
                simulate: async (walletClient) =>
                  claimAllPreview(await tbi.claimAll.simulate({ walletClient, address, ids }), summaries),
                send: async (walletClient) => (await tbi.claimAll({ walletClient, address, ids })).hash,
                relay: () => relayClaim(address, ids, summaries),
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
 * claimable campaigns within the client's scope themselves. Renders nothing
 * when there is nothing to claim: its callers already say when there will be.
 * Greyed out, with the reason on hover, when a campaign it would claim
 * restricts the visitor's country.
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
  const { address } = useConnection();
  const flow = useClaimFlow(rewardChainId);

  const claimable = campaigns
    .filter((c) => c.id.chainId === rewardChainId)
    .map((c) => ({ campaign: c, amount: summaries.get(campaignKey(c.id))?.claimableNow ?? 0n }))
    .filter(({ amount }) => amount > 0n);
  const restricted = useRegionRestricted(...claimable.map(({ campaign }) => campaign));

  if (readOnly || !address) return null;
  if (claimable.length === 0 && !flow.busy) return flow.claimed ? <Claimed claim={flow.claimed} /> : null;
  if (restricted) return <RegionLockedButton label="Claims not available in your region" className="w-full" />;

  const tokens = new Set(claimable.map(({ campaign }) => campaign.rewardToken.address.toLowerCase()));
  const token = claimable[0]?.campaign.rewardToken;
  const total = claimable.reduce((sum, { amount }) => sum + amount, 0n);
  const label =
    tokens.size === 1 && token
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
            claimAllPreview(await tbi.claimAll.simulate({ walletClient, address, chainId: rewardChainId }), summaries),
          send: async (walletClient) => (await tbi.claimAll({ walletClient, address, chainId: rewardChainId })).hash,
          relay: () => relayClaim(address, undefined, summaries),
        })
      }
    />
  );
}
