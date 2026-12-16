"use client";

import { useEffect, useRef, useState } from "react";
import {
  ProviderNotFoundError,
  useChains,
  useConnect,
  useConnection,
  useConnectors,
  useDisconnect,
  useSwitchChain,
} from "wagmi";
import { describeError, isUserRejection } from "@/lib/errors";
import { shortHex } from "@/lib/format";
import { Button, cx } from "./ui";

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

export function WalletButton() {
  const { address, chainId, status } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();
  const chains = useChains();
  const { open, setOpen, ref } = usePopover();

  const discovered = connectors.filter((connector) => connector.id !== "injected");
  const choices = discovered.length > 0 ? discovered : connectors;
  const chain = chains.find((c) => c.id === chainId);

  if (status !== "connected" || !address) {
    return (
      <div ref={ref} className="relative">
        <Button size="sm" onClick={() => setOpen(!open)} disabled={status === "connecting"}>
          {status === "connecting" || status === "reconnecting" ? "Connecting…" : "Connect wallet"}
        </Button>
        {open && (
          <div className="absolute right-0 mt-2 w-64 border border-line-strong bg-panel p-1.5">
            <p className="label px-2 pt-1 pb-2">Browser wallets</p>
            {choices.map((connector) => (
              <button
                key={connector.uid}
                type="button"
                onClick={() => connect.mutate({ connector }, { onSuccess: () => setOpen(false) })}
                className="flex w-full items-center justify-between px-2 py-2 text-left text-[13px] hover:bg-raised"
              >
                {connector.id === "injected" ? "Browser wallet" : connector.name}
                <span className="font-mono text-[11px] text-dim">injected</span>
              </button>
            ))}
            {connect.error && !isUserRejection(connect.error) && (
              <p className="px-2 pt-2 pb-1 text-[12px] text-red">
                {(connect.error as Error) instanceof ProviderNotFoundError
                  ? "No browser wallet found. Install one, then reload."
                  : describeError(connect.error)}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex h-8 items-center gap-2.5 rounded-[3px] border border-line-strong px-2.5 text-[12px] whitespace-nowrap hover:border-fg/60"
      >
        <span className="flex items-center gap-1.5 text-muted">
          <span className={cx("size-1.5", chain ? "bg-lime" : "bg-red")} />
          <span className="hidden sm:inline">{chain?.name ?? "Unsupported network"}</span>
        </span>
        <span className="num text-fg">{shortHex(address)}</span>
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-60 border border-line-strong bg-panel p-1.5">
          <p className="label px-2 pt-1 pb-2">Network</p>
          {chains.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={c.id === chainId || switchChain.isPending}
              onClick={() => switchChain.mutate({ chainId: c.id })}
              className="flex w-full items-center justify-between px-2 py-2 text-left text-[13px] hover:bg-raised disabled:hover:bg-transparent"
            >
              <span>{c.name}</span>
              <span className="num text-[11px] text-dim">{c.id === chainId ? "current" : c.id}</span>
            </button>
          ))}
          {switchChain.error && !isUserRejection(switchChain.error) && (
            <p className="px-2 py-1 text-[12px] text-red">{describeError(switchChain.error)}</p>
          )}
          <div className="my-1.5 border-t border-line" />
          <button
            type="button"
            onClick={() => {
              disconnect.mutate();
              setOpen(false);
            }}
            className="w-full px-2 py-2 text-left text-[13px] text-muted hover:bg-raised hover:text-fg"
          >
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
