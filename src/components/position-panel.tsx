"use client";

import { attributionDataSuffix, type Campaign } from "@boostxyz/tbi-sdk";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { type Address, formatUnits, type Hex } from "viem";
import {
  useConnection,
  useReadContract,
  useSimulateContract,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";
import { appConfig, PAY_WITH, type PayToken, type VaultDefinition } from "@/config";
import { erc20Abi, erc4626Abi } from "@/lib/abi";
import { chainName } from "@/lib/chains";
import { describeError } from "@/lib/errors";
import { DASH, formatToken } from "@/lib/format";
import type { TrackedTx } from "@/lib/queries";
import { countryName, useRegionRestricted, useVisitorCountry } from "@/lib/region";
import { useOnChain } from "@/lib/use-on-chain";
import type { useVaultPosition, VaultMeta } from "@/lib/vault-reads";
import { ActionError } from "./action-error";
import { AmountInput, parseAmount } from "./amount-input";
import { RoutedDeposit } from "./routed-deposit";
import { TxTracker } from "./tx-tracker";
import { Button, cx, ErrorNote, ExternalLink, Note, Skeleton } from "./ui";
import { WalletGate } from "./wallet-gate";

type Position = ReturnType<typeof useVaultPosition>;

export function PositionPanel({
  vault,
  meta,
  position,
  campaign,
}: {
  vault: VaultDefinition;
  meta: VaultMeta;
  position: Position;
  campaign: Campaign | undefined;
}) {
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");

  return (
    <div className="border border-line bg-panel">
      <div role="tablist" className="grid grid-cols-2 border-b border-line">
        {(["deposit", "withdraw"] as const).map((key) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cx(
              "h-10 border-b-2 text-[13px] font-medium capitalize transition-colors",
              tab === key ? "border-lime text-fg" : "border-transparent text-muted hover:text-fg",
            )}
          >
            {key}
          </button>
        ))}
      </div>

      <div className="p-4">
        {tab === "deposit" ? (
          <DepositForm vault={vault} meta={meta} position={position} campaign={campaign} />
        ) : vault.withdraw === "external" ? (
          <ExternalWithdraw vault={vault} />
        ) : (
          <WithdrawForm vault={vault} meta={meta} position={position} campaign={campaign} />
        )}
      </div>
    </div>
  );
}

function useTrackedVaultTx(vault: VaultDefinition, campaign: Campaign | undefined, position: Position) {
  const { address } = useConnection();
  const queryClient = useQueryClient();
  const [tx, setTx] = useState<TrackedTx | null>(null);
  const track = useCallback(
    (hash: Hex) =>
      setTx({
        chainId: vault.chainId,
        hash,
        watch: campaign && address ? { address, campaignId: campaign.id } : undefined,
        sentAt: Date.now(),
      }),
    [vault.chainId, campaign, address],
  );
  const onSettled = useCallback(() => {
    void position.refetch();
    void queryClient.invalidateQueries({ queryKey: ["tbi", "campaigns"] });
  }, [position, queryClient]);
  return { tx, track, onSettled };
}

interface FormProps {
  vault: VaultDefinition;
  meta: VaultMeta;
  position: Position;
  campaign: Campaign | undefined;
}

function ExternalWithdraw({ vault }: { vault: VaultDefinition }) {
  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <p className="text-muted">
        Withdrawals from this vault are processed asynchronously: you request one, and the vault pays it out later.
        Requests are made on the vault&apos;s own app.
      </p>
      {vault.withdrawUrl && (
        <ExternalLink href={vault.withdrawUrl} className="self-start text-fg">
          Withdraw on the vault&apos;s app ↗
        </ExternalLink>
      )}
    </div>
  );
}

/**
 * The protocol's own deposit: approve the vault's asset, then
 * `deposit(assets, receiver)`. Rabbithole is not involved; the campaign
 * picks up the share balance from chain events. The deposit's calldata ends
 * in `attributionDataSuffix(refId)`, the ERC-8021 tag the SDK puts on its own
 * transactions, so it can be traced to this app on-chain; the vault ignores
 * the trailing bytes.
 */
function DirectDeposit({
  vault,
  meta,
  position,
  onSent,
}: {
  vault: VaultDefinition;
  meta: VaultMeta;
  position: Position;
  onSent: (hash: Hex) => void;
}) {
  const { address } = useConnection();
  const [input, setInput] = useState("");
  const amount = parseAmount(input, meta.asset.decimals);

  const { isSwitching, switchError, switchThen } = useOnChain(vault.chainId);
  const approve = useWriteContract();
  const approval = useWaitForTransactionReceipt({ hash: approve.data, chainId: vault.chainId });
  const deposit = useWriteContract();

  const preview = useReadContract({
    chainId: vault.chainId,
    address: vault.address,
    abi: erc4626Abi,
    functionName: "previewDeposit",
    args: [amount ?? 0n],
    query: { enabled: amount !== undefined && amount > 0n },
  });

  const approvalLanded = approval.isSuccess && approval.data.status === "success";
  const approvedArg = approve.variables?.args?.[1];
  const approvedAmount = approvalLanded && typeof approvedArg === "bigint" ? approvedArg : undefined;
  const allowance = position.allowance;
  const coveredByApproval = amount !== undefined && approvedAmount !== undefined && approvedAmount >= amount;
  const needsApproval = amount !== undefined && allowance !== undefined && allowance < amount && !coveredByApproval;
  const { refetch } = position;

  useEffect(() => {
    if (approvalLanded) void refetch();
  }, [approvalLanded, refetch]);
  const insufficient = amount !== undefined && position.walletAssets !== undefined && amount > position.walletAssets;
  const invalid = input !== "" && amount === undefined;
  const canAct = !!address && amount !== undefined && amount > 0n && !insufficient;

  return (
    <div className="flex flex-col gap-3">
      <AmountInput
        label="Deposit"
        value={input}
        onChange={setInput}
        symbol={meta.asset.symbol}
        invalid={invalid || insufficient}
        hint={
          position.walletAssets !== undefined
            ? `wallet ${formatToken(position.walletAssets, meta.asset.decimals, 2)}`
            : undefined
        }
        onMax={
          position.walletAssets !== undefined
            ? () => setInput(formatUnits(position.walletAssets!, meta.asset.decimals))
            : undefined
        }
      />
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-muted">You receive about</span>
        <span className="num">
          {preview.data !== undefined && amount
            ? `${formatToken(preview.data, meta.share.decimals)} ${meta.share.symbol}`
            : DASH}
        </span>
      </div>
      {insufficient && <ErrorNote>Amount is more than your {meta.asset.symbol} balance.</ErrorNote>}

      <WalletGate purpose="deposit">
        {needsApproval ? (
          <Button
            className="w-full"
            disabled={!canAct || isSwitching || approve.isPending || approval.isLoading}
            onClick={() =>
              switchThen(() =>
                approve.mutate({
                  chainId: vault.chainId,
                  address: meta.asset.address,
                  abi: erc20Abi,
                  functionName: "approve",
                  args: [vault.address, amount!],
                }),
              )
            }
          >
            {isSwitching
              ? "Switching network…"
              : approve.isPending
                ? "Confirm in wallet…"
                : approval.isLoading
                  ? "Approving…"
                  : `Approve ${input || "0"} ${meta.asset.symbol}`}
          </Button>
        ) : (
          <Button
            className="w-full"
            disabled={!canAct || isSwitching || deposit.isPending || allowance === undefined}
            onClick={() =>
              switchThen(() =>
                deposit.mutate(
                  {
                    chainId: vault.chainId,
                    address: vault.address,
                    abi: erc4626Abi,
                    functionName: "deposit",
                    args: [amount!, address as Address],
                    dataSuffix: attributionDataSuffix(appConfig.refId),
                  },
                  {
                    onSuccess: (hash) => {
                      onSent(hash);
                      setInput("");
                      approve.reset();
                    },
                  },
                ),
              )
            }
          >
            {isSwitching ? "Switching network…" : deposit.isPending ? "Confirm in wallet…" : "Deposit"}
          </Button>
        )}
      </WalletGate>

      <ActionError error={switchError} />
      <ActionError error={approve.error} />
      {approval.data?.status === "reverted" && <ErrorNote>The approval reverted.</ErrorNote>}
      <ActionError error={deposit.error} />
    </div>
  );
}

/** The vault's own asset, or one of `PAY_WITH` to be swapped into it. `null` is the vault's asset. */
function PayWithPicker({
  assetSymbol,
  value,
  onChange,
}: {
  assetSymbol: string;
  value: PayToken | null;
  onChange: (token: PayToken | null) => void;
}) {
  const options = [{ label: assetSymbol, token: null }, ...PAY_WITH.map((token) => ({ label: token.symbol, token }))];
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="label">Pay with</span>
      <div role="radiogroup" aria-label="Pay with" className="flex border border-line">
        {options.map(({ label, token }) => {
          const selected = (token?.address ?? null) === (value?.address ?? null);
          return (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(token)}
              className={cx(
                "num h-7 px-2.5 text-[12px] transition-colors not-first:border-l not-first:border-line",
                selected ? "bg-raised text-fg" : "text-muted hover:text-fg",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The deposit tab: pay with the vault's own asset (the protocol's own
 * deposit, `DirectDeposit`) or with another token on the vault's chain,
 * swapped in by the Rabbithole Forwarder (`RoutedDeposit`). Either way the
 * deposit is tracked the same way below. A visitor from a country the
 * vault's campaign restricts gets a notice instead: this app turns deposits
 * off for them, and the Forwarder would refuse them anyway
 * (`COUNTRY_RESTRICTED`).
 */
function DepositForm({ vault, meta, position, campaign }: FormProps) {
  const [payWith, setPayWith] = useState<PayToken | null>(null);
  const { tx, track, onSettled } = useTrackedVaultTx(vault, campaign, position);
  const restricted = useRegionRestricted(campaign);
  const country = useVisitorCountry();

  if (restricted) {
    return (
      <Note>
        Deposits into this vault aren&apos;t available in your region{country ? ` (${countryName(country)})` : ""}.
      </Note>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <PayWithPicker assetSymbol={meta.asset.symbol} value={payWith} onChange={setPayWith} />
      {payWith ? (
        <RoutedDeposit key={payWith.address} vault={vault} meta={meta} token={payWith} onSent={track} />
      ) : (
        <DirectDeposit vault={vault} meta={meta} position={position} onSent={track} />
      )}
      {tx && (
        <TxTracker
          key={tx.hash}
          tx={tx}
          label={`Deposit on ${chainName(tx.chainId)}`}
          onSettled={onSettled}
          renderIndexer={
            campaign?.status === "active"
              ? (indexer) =>
                  indexer.balance > 0n ? (
                    <>
                      Earning rewards on{" "}
                      <span className="num text-fg">
                        {formatToken(indexer.balance, meta.share.decimals)} {meta.share.symbol}
                      </span>
                    </>
                  ) : (
                    "Rewards pick up new deposits within a few minutes."
                  )
              : undefined
          }
        />
      )}
    </div>
  );
}

/**
 * The protocol's own withdraw for a `redeem` vault: `redeem(shares,
 * receiver, owner)`, simulated first so the form shows what it pays out.
 */
function WithdrawForm({ vault, meta, position, campaign }: FormProps) {
  const { address } = useConnection();
  const [input, setInput] = useState("");
  const [max, setMax] = useState(false);
  const amount = parseAmount(input, meta.asset.decimals);
  const { tx, track, onSettled } = useTrackedVaultTx(vault, campaign, position);
  const { isSwitching, switchError, switchThen } = useOnChain(vault.chainId);
  const redeem = useWriteContract();

  const sharesForAmount = useReadContract({
    chainId: vault.chainId,
    address: vault.address,
    abi: erc4626Abi,
    functionName: "previewWithdraw",
    args: [amount ?? 0n],
    query: { enabled: !max && amount !== undefined && amount > 0n },
  });

  const balance = position.shares;
  const shares = max ? balance : sharesForAmount.data;
  const exceeds = !max && shares !== undefined && balance !== undefined && shares > balance;
  const ready = !!address && shares !== undefined && shares > 0n && !exceeds;

  const simulation = useSimulateContract({
    chainId: vault.chainId,
    address: vault.address,
    abi: erc4626Abi,
    functionName: "redeem",
    args: [shares ?? 0n, address as Address, address as Address],
    account: address,
    query: { enabled: ready },
  });

  const assetsOut = simulation.data?.result;

  return (
    <div className="flex flex-col gap-3">
      <AmountInput
        label="Withdraw"
        value={
          max && position.sharesInAssets !== undefined ? formatUnits(position.sharesInAssets, meta.asset.decimals) : input
        }
        onChange={(value) => {
          setMax(false);
          setInput(value);
        }}
        symbol={meta.asset.symbol}
        invalid={(input !== "" && !max && amount === undefined) || exceeds}
        hint={
          position.sharesInAssets !== undefined
            ? `deposited ${formatToken(position.sharesInAssets, meta.asset.decimals, 2)}`
            : undefined
        }
        onMax={balance !== undefined && balance > 0n ? () => setMax(true) : undefined}
      />
      <div className="flex flex-col gap-1 text-[12px]">
        <div className="flex items-baseline justify-between">
          <span className="text-muted">Shares redeemed</span>
          <span className="num">{shares !== undefined && shares > 0n ? formatToken(shares, meta.share.decimals) : DASH}</span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-muted">You receive now</span>
          <span className="num">
            {simulation.isFetching ? (
              <Skeleton className="h-4 w-16" />
            ) : assetsOut !== undefined ? (
              `${formatToken(assetsOut, meta.asset.decimals)} ${meta.asset.symbol}`
            ) : (
              DASH
            )}
          </span>
        </div>
      </div>

      {exceeds && <ErrorNote>Amount is more than your deposit.</ErrorNote>}
      {campaign?.modes.cliff && (
        <Note tone="amber">Rewards on this vault require a minimum holding period. Withdrawing early forfeits the rewards earned so far.</Note>
      )}
      {simulation.error && ready && <ErrorNote>This withdrawal would fail: {describeError(simulation.error)}</ErrorNote>}

      <WalletGate purpose="withdraw">
        <Button
          className="w-full"
          disabled={!simulation.data || isSwitching || redeem.isPending}
          onClick={() => {
            const request = simulation.data?.request;
            if (!request) return;
            switchThen(() =>
              redeem.mutate(request, {
                onSuccess: (hash) => {
                  track(hash);
                  setInput("");
                  setMax(false);
                },
              }),
            );
          }}
        >
          {isSwitching ? "Switching network…" : redeem.isPending ? "Confirm in wallet…" : "Withdraw"}
        </Button>
      </WalletGate>
      <ActionError error={switchError} />
      <ActionError error={redeem.error} />
      {tx && (
        <TxTracker
          key={tx.hash}
          tx={tx}
          label={`Withdraw on ${chainName(tx.chainId)}`}
          onSettled={onSettled}
        />
      )}
    </div>
  );
}
