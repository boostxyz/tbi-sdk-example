"use client";

import type { ReactNode } from "react";
import { useConnection } from "wagmi";

/** Renders `children` once a wallet is connected; otherwise asks for one. */
export function WalletGate({ purpose, children }: { purpose: string; children: ReactNode }) {
  const { status } = useConnection();
  if (status !== "connected") return <p className="text-[13px] text-muted">Connect a wallet to {purpose}.</p>;
  return <>{children}</>;
}
