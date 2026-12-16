"use client";

import type { ReactNode } from "react";
import { useConnection, useSwitchChain } from "wagmi";
import { asAppChainId, chainName } from "@/lib/chains";
import { describeError } from "@/lib/errors";
import { Button } from "./ui";

/**
 * Renders `children` only when a wallet is connected on `chainId`; otherwise
 * the button that gets it there. Deposits need Base, claims need Base Sepolia.
 */
export function NetworkGate({ chainId, purpose, children }: { chainId: number; purpose: string; children: ReactNode }) {
  const { status, chainId: current } = useConnection();
  const switchChain = useSwitchChain();
  const target = asAppChainId(chainId);

  if (status !== "connected") {
    return <p className="text-[13px] text-muted">Connect a wallet to {purpose}.</p>;
  }
  if (!target) {
    return <p className="text-[13px] text-red">Chain {chainId} is not configured in this app.</p>;
  }
  if (current !== target) {
    return (
      <div className="flex flex-col gap-2">
        <Button
          variant="secondary"
          className="w-full"
          disabled={switchChain.isPending}
          onClick={() => switchChain.mutate({ chainId: target })}
        >
          {switchChain.isPending ? "Check your wallet…" : `Switch to ${chainName(target)} to ${purpose}`}
        </Button>
        {switchChain.error && <p className="text-[12px] text-red">{describeError(switchChain.error)}</p>}
      </div>
    );
  }
  return <>{children}</>;
}
