"use client";

import type { Campaign, ThirdPartyReward, ThirdPartyRewardGroup, TokenMeta } from "@boostxyz/tbi-sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { useConfig, useConnection } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { campaignKey } from "@/lib/campaigns";
import { asAppChainId, chainName } from "@/lib/chains";
import { describeError } from "@/lib/errors";
import { formatToken } from "@/lib/format";
import { type CampaignRewardSummary, tbiKeys, useThirdPartyRewards } from "@/lib/queries";
import { useRegionRestricted } from "@/lib/region";
import { tbi } from "@/lib/tbi";
import { useOnChain } from "@/lib/use-on-chain";
import { ActionError } from "./action-error";
import { RegionLockedButton } from "./region-locked";
import { Button, ErrorNote, Skeleton } from "./ui";

/** A token the vaults' own protocol pays on top, with the wallet's amounts in it. */
interface IncentiveRow {
  key: string;
  chainId: number;
  token: TokenMeta;
  /** The campaigns whose vaults pay this token (`incentiveRewards`). */
  campaigns: Campaign[];
  /** The wallet's amounts; `undefined` when it has earned none. */
  reward: ThirdPartyReward | undefined;
  claimContract: Address | undefined;
}

/**
 * One row per token the vaults list as an incentive the app can claim
 * (`incentiveRewards` with `claimable`), matched by chain and address to the
 * wallet's `rewards.thirdParty` groups. Tokens the wallet earned from other
 * programs are left out: the section is about these vaults.
 */
function incentiveRows(campaigns: readonly Campaign[], groups: readonly ThirdPartyRewardGroup[] | undefined) {
  const rows = new Map<string, IncentiveRow>();
  for (const campaign of campaigns) {
    for (const incentive of campaign.incentiveRewards) {
      if (!incentive.claimable) continue;
      const key = `${incentive.chainId}:${incentive.token.address.toLowerCase()}`;
      const row = rows.get(key) ?? {
        key,
        chainId: incentive.chainId,
        token: incentive.token,
        campaigns: [],
        reward: undefined,
        claimContract: undefined,
      };
      row.campaigns.push(campaign);
      rows.set(key, row);
    }
  }
  for (const group of groups ?? []) {
    for (const reward of group.rewards) {
      const row = rows.get(`${group.chainId}:${reward.token.address.toLowerCase()}`);
      if (!row) continue;
      row.reward = reward;
      row.token = reward.token;
      row.claimContract = group.claimContract;
    }
  }
  return [...rows.values()];
}

type ClaimStep = "switch" | "check" | "sign" | "confirm";

const STEP_LABEL: Record<ClaimStep, string> = {
  switch: "Switching network…",
  check: "Checking claim…",
  sign: "Confirm in wallet…",
  confirm: "Claiming…",
};

const CLAIMED_NOTE_MS = 6_000;

/**
 * Claims one token: switch to its chain if needed, dry-run with
 * `rewards.claimThirdParty.simulate`, send `rewards.claimThirdParty` (which
 * fetches a fresh proof), wait for the receipt and refetch the amounts.
 */
function IncentiveClaim({ row, address }: { row: IncentiveRow; address: Address }) {
  const config = useConfig();
  const queryClient = useQueryClient();
  const { needsSwitch, walletClient } = useOnChain(row.chainId);
  const restricted = useRegionRestricted(...row.campaigns);
  const [step, setStep] = useState<ClaimStep>("check");
  const [claimed, setClaimed] = useState(false);
  useEffect(() => {
    if (!claimed) return;
    const timer = setTimeout(() => setClaimed(false), CLAIMED_NOTE_MS);
    return () => clearTimeout(timer);
  }, [claimed]);

  const claim = useMutation({
    mutationFn: async (claimContract: Address) => {
      setStep(needsSwitch ? "switch" : "check");
      const client = await walletClient();
      setStep("check");
      const args = { walletClient: client, address, chainId: row.chainId, claimContract, token: row.token.address };
      const preview = await tbi.rewards.claimThirdParty.simulate(args);
      if (!preview.willSucceed) throw new Error(`Can't claim: ${preview.revertReason ?? "nothing to claim"}`);
      setStep("sign");
      const { hash } = await tbi.rewards.claimThirdParty(args);
      setStep("confirm");
      const receipt = await waitForTransactionReceipt(config, { chainId: asAppChainId(row.chainId)!, hash });
      if (receipt.status !== "success") throw new Error("The claim failed on-chain.");
    },
    onSuccess: () => {
      setClaimed(true);
      void queryClient.invalidateQueries({ queryKey: tbiKeys.thirdParty(address) });
    },
  });

  if (restricted) return <RegionLockedButton size="sm" label="Not available in your region" className="w-full" />;
  if (claimed) return <p className="text-[12px] text-lime">✓ Claimed</p>;
  const amount = row.reward?.claimable ?? 0n;
  if (amount === 0n || !row.claimContract) {
    return <p className="text-[12px] text-muted">Nothing to claim yet</p>;
  }
  const claimContract = row.claimContract;
  return (
    <div className="flex flex-col gap-1">
      <Button size="sm" className="w-full" disabled={claim.isPending} onClick={() => claim.mutate(claimContract)}>
        {claim.isPending ? STEP_LABEL[step] : `Claim ${formatToken(amount, row.token.decimals)} ${row.token.symbol}`}
      </Button>
      <ActionError error={claim.error} compact />
    </div>
  );
}

// The rewards page's "By vault" columns, so the two tables line up; this one has no Earned or Claimed figures.
const ROW_GRID =
  "grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,1.3fr)] md:items-start md:gap-4";

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="label md:hidden">{label}</span>
      {children}
    </div>
  );
}

/**
 * Rewards the vaults' own protocol pays on top (Superform's sUP, through
 * Merkl, for these vaults), claimed on their own chain with
 * `rewards.claimThirdParty`. Kept apart from the Rabbithole rewards above:
 * another payer and another chain, and amounts per token rather than per
 * vault. Shown when the wallet holds a vault that pays one, or has earned
 * one; claims are greyed out for a visitor from a country those vaults'
 * campaigns restrict.
 */
export function VaultIncentives({
  address,
  campaigns,
  summaries,
  readOnly,
}: {
  address: Address;
  campaigns: readonly Campaign[];
  summaries: Map<string, CampaignRewardSummary> | undefined;
  readOnly: boolean;
}) {
  const { address: connected } = useConnection();
  const thirdParty = useThirdPartyRewards(address);
  const rows = incentiveRows(campaigns, thirdParty.data).filter(
    (row) =>
      row.campaigns.some((campaign) => summaries?.has(campaignKey(campaign.id))) ||
      (row.reward && row.reward.claimable + row.reward.pending > 0n),
  );
  if (rows.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="font-display text-[13px] font-bold tracking-wide uppercase">Vault incentives</h2>
        <span className="text-[11px] text-dim">Paid by the vaults&apos; own protocol</span>
      </div>
      {thirdParty.error && <ErrorNote>Could not load vault incentives: {describeError(thirdParty.error)}</ErrorNote>}
      <div className="border border-line">
        <div className={`${ROW_GRID} hidden border-b border-line bg-panel px-4 py-2.5 md:grid`}>
          <span className="label">Token</span>
          <span />
          <span className="label">Claimable now</span>
          <span className="label">Pending</span>
          <span />
          <span />
        </div>
        {rows.map((row) => (
          <div key={row.key} className={`${ROW_GRID} border-b border-line px-4 py-4 last:border-b-0`}>
            <div className="col-span-2 flex flex-col gap-0.5 md:col-span-1">
              <span className="font-medium">{row.token.symbol}</span>
              <span className="text-[11px] text-dim">Claimed on {chainName(row.chainId)}</span>
            </div>
            <span className="hidden md:block" />
            <Cell label="Claimable now">
              {thirdParty.isPending ? (
                <Skeleton className="h-5 w-20" />
              ) : (
                <span className="num text-lime">
                  {formatToken(row.reward?.claimable ?? 0n, row.token.decimals)}{" "}
                  <span className="text-[11px] text-muted">{row.token.symbol}</span>
                </span>
              )}
            </Cell>
            <Cell label="Pending">
              {thirdParty.isPending ? (
                <Skeleton className="h-5 w-20" />
              ) : (
                <span className="num">
                  {formatToken(row.reward?.pending ?? 0n, row.token.decimals)}{" "}
                  <span className="text-[11px] text-muted">{row.token.symbol}</span>
                </span>
              )}
            </Cell>
            <span className="hidden md:block" />
            <div className="col-span-2 flex min-h-7 flex-col justify-center md:col-span-1">
              {!readOnly && connected && !thirdParty.isPending && <IncentiveClaim row={row} address={address} />}
            </div>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-dim">
        Amounts cover everything this wallet earned in these tokens, not only through these vaults. Pending amounts
        become claimable when the program next updates.
      </p>
    </section>
  );
}
