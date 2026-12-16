"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { formatUnits, type Hex, zeroAddress } from "viem";
import { useBalance, useConfig, useConnection, useReadContract } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import type { PayToken, VaultDefinition } from "@/config";
import { erc20Abi, erc4626Abi } from "@/lib/abi";
import { describeError } from "@/lib/errors";
import { DASH, formatToken, formatUsd6 } from "@/lib/format";
import { tbi } from "@/lib/tbi";
import { useDebounced } from "@/lib/use-debounced";
import { useOnChain } from "@/lib/use-on-chain";
import type { VaultMeta } from "@/lib/vault-reads";
import { ActionError } from "./action-error";
import { AmountInput, parseAmount } from "./amount-input";
import { Button, ErrorNote, Skeleton } from "./ui";
import { WalletGate } from "./wallet-gate";

type Step = "switch" | "build" | "approve" | "deposit";

const STEP_LABEL: Record<Step, string> = {
  switch: "Switching network…",
  build: "Preparing deposit…",
  approve: "Approve in wallet…",
  deposit: "Confirm in wallet…",
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-muted">{label}</span>
      <span className="num">{children}</span>
    </div>
  );
}

/**
 * A deposit paid with another token on the vault's chain, through the
 * Rabbithole Forwarder: `tbi.forwarder.quoteDeposit` prices it as the user
 * types, and the click builds it fresh with `tbi.forwarder.buildRoutedDeposit`
 * (an approval when the allowance is short, then one transaction that swaps
 * into the vault's asset and deposits it for the user) and sends each in
 * order. The deposit's hash goes to `onSent`, which tracks it like any other.
 */
export function RoutedDeposit({
  vault,
  meta,
  token,
  onSent,
}: {
  vault: VaultDefinition;
  meta: VaultMeta;
  token: PayToken;
  onSent: (hash: Hex) => void;
}) {
  const config = useConfig();
  const { address } = useConnection();
  const { needsSwitch, walletClient } = useOnChain(vault.chainId);
  const [input, setInput] = useState("");
  const [step, setStep] = useState<Step>("build");
  const amount = parseAmount(input, token.decimals);
  const quoted = useDebounced(amount, 400);
  const target = { chainId: vault.chainId, address: vault.address };
  const native = token.address === zeroAddress;

  const nativeBalance = useBalance({ address, chainId: vault.chainId, query: { enabled: native && !!address } });
  const tokenBalance = useReadContract({
    chainId: vault.chainId,
    address: token.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !native && !!address },
  });
  const balance = native ? nativeBalance.data?.value : tokenBalance.data;

  const quote = useQuery({
    queryKey: ["forwarder-quote", vault.address, token.address, quoted?.toString() ?? null],
    queryFn: ({ signal }) =>
      tbi.forwarder.quoteDeposit(
        { target, amount: quoted!, fromChainId: vault.chainId, inputToken: token.address, sender: address },
        { signal },
      ),
    enabled: quoted !== undefined && quoted > 0n,
    staleTime: 15_000,
    retry: false,
  });
  const settled = quoted === amount;

  const shares = useReadContract({
    chainId: vault.chainId,
    address: vault.address,
    abi: erc4626Abi,
    functionName: "previewDeposit",
    args: [quote.data?.estimatedOutput ?? 0n],
    query: { enabled: settled && quote.data !== undefined },
  });

  const deposit = useMutation({
    mutationFn: async (): Promise<Hex> => {
      setStep(needsSwitch ? "switch" : "build");
      const client = await walletClient();
      setStep("build");
      const built = await tbi.forwarder.buildRoutedDeposit({
        target,
        amount: amount!,
        sender: address!,
        fromChainId: vault.chainId,
        inputToken: token.address,
      });
      let hash: Hex | undefined;
      for (const [i, transaction] of built.transactions.entries()) {
        const last = i === built.transactions.length - 1;
        setStep(last ? "deposit" : "approve");
        hash = await client.sendTransaction({
          account: client.account,
          chain: client.chain,
          to: transaction.to,
          data: transaction.data,
          value: transaction.value,
        });
        if (last) break;
        const receipt = await waitForTransactionReceipt(config, { chainId: vault.chainId, hash });
        if (receipt.status !== "success") throw new Error(`${transaction.description} failed on-chain.`);
      }
      if (!hash) throw new Error("The deposit had no transactions to send.");
      return hash;
    },
    onSuccess: (hash) => {
      onSent(hash);
      setInput("");
    },
  });

  const insufficient = amount !== undefined && balance !== undefined && amount > balance;
  const invalid = input !== "" && amount === undefined;
  const canDeposit = !!address && amount !== undefined && amount > 0n && !insufficient && settled && !!quote.data;

  return (
    <div className="flex flex-col gap-3">
      <AmountInput
        label="Deposit"
        value={input}
        onChange={setInput}
        symbol={token.symbol}
        invalid={invalid || insufficient}
        hint={balance !== undefined ? `wallet ${formatToken(balance, token.decimals, native ? 4 : 2)}` : undefined}
        onMax={!native && balance !== undefined ? () => setInput(formatUnits(balance, token.decimals)) : undefined}
      />

      <div className="flex flex-col gap-1 text-[12px]">
        {quote.isFetching || (amount !== undefined && amount > 0n && !settled) ? (
          <>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </>
        ) : quote.data && settled ? (
          <>
            <Row label="You deposit about">
              {formatToken(quote.data.estimatedOutput, quote.data.depositToken.decimals)} {quote.data.depositToken.symbol}
            </Row>
            <Row label="You receive about">
              {shares.data !== undefined ? `${formatToken(shares.data, meta.share.decimals)} ${meta.share.symbol}` : DASH}
            </Row>
            {quote.data.priceImpactBps !== null && (
              <Row label="Price impact">{(Number(quote.data.priceImpactBps) / 100).toFixed(2)}%</Row>
            )}
            {quote.data.bridgeFeeUsd !== null && <Row label="Route fee">{formatUsd6(quote.data.bridgeFeeUsd)}</Row>}
            {quote.data.estimatedTimeSeconds !== null && <Row label="Takes about">{quote.data.estimatedTimeSeconds}s</Row>}
          </>
        ) : (
          <Row label="You receive about">{DASH}</Row>
        )}
      </div>

      {insufficient && <ErrorNote>Amount is more than your {token.symbol} balance.</ErrorNote>}
      {quote.error && settled && <ErrorNote>No quote for this deposit: {describeError(quote.error)}</ErrorNote>}

      <WalletGate purpose="deposit">
        <Button className="w-full" disabled={!canDeposit || deposit.isPending} onClick={() => deposit.mutate()}>
          {deposit.isPending ? STEP_LABEL[step] : `Deposit with ${token.symbol}`}
        </Button>
      </WalletGate>
      <ActionError error={deposit.error} />
      <p className="text-[11px] text-dim">
        Swapped into {meta.asset.symbol} and deposited for you in one transaction by the Rabbithole Forwarder.
      </p>
    </div>
  );
}
