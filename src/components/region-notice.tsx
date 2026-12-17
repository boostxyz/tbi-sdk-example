"use client";

import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { useConnection } from "wagmi";
import { useCampaigns } from "@/lib/queries";
import { countryName, useVisitorCountry } from "@/lib/region";
import { restrictsVisitor } from "@/lib/restrictions";
import { Button } from "./ui";

const ackKey = (country: string) => `vaults:region-notice:${country}`;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Whether this browser has acknowledged the notice for `country`; always true on the server, so it never renders there. */
function useAcknowledged(country: string | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => country === null || localStorage.getItem(ackKey(country)) === "1",
    () => true,
  );
}

function acknowledge(country: string) {
  localStorage.setItem(ackKey(country), "1");
  for (const listener of listeners) listener();
}

/**
 * A modal for a visitor from a country this protocol's campaigns restrict,
 * shown once per browser and country: deposits and rewards aren't available
 * to them. It closes only through its button, which records the
 * acknowledgement in `localStorage`.
 */
export function RegionNotice() {
  const { address } = useConnection();
  const campaigns = useCampaigns(address);
  const country = useVisitorCountry();
  const acknowledged = useAcknowledged(country);
  const restricted = campaigns.data?.data.some((campaign) => restrictsVisitor(campaign, country)) ?? false;
  const open = restricted && !acknowledged && country !== null;
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  if (country === null) return null;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => event.preventDefault()}
      className="m-auto w-[min(400px,calc(100vw-32px))] border border-line-strong bg-panel p-0 text-fg backdrop:bg-black/75"
    >
      <div className="flex flex-col items-center gap-4 px-6 pt-8 pb-6 text-center">
        <BlockedGlobe />
        <h2 id={titleId} className="font-display text-[22px] leading-tight font-bold tracking-[-0.02em]">
          Deposits and rewards aren&apos;t available in your location
        </h2>
        <p className="text-[14px] text-muted">
          Vaults deposits and rewards aren&apos;t available in your country or region ({countryName(country)}) at
          this time.
        </p>
        <Button className="mt-2 w-full" onClick={() => acknowledge(country)}>
          I understand
        </Button>
      </div>
    </dialog>
  );
}

/** A globe with a "no" sign over its corner. */
function BlockedGlobe() {
  return (
    <svg aria-hidden width="64" height="64" viewBox="0 0 64 64" fill="none" className="text-muted">
      <g stroke="currentColor" strokeWidth="2.5">
        <circle cx="28" cy="28" r="22" />
        <ellipse cx="28" cy="28" rx="9" ry="22" />
        <path d="M6 28h44M9.5 17h37M9.5 39h37" />
      </g>
      <circle cx="47" cy="47" r="13" fill="var(--color-panel)" stroke="var(--color-red)" strokeWidth="4" />
      <path d="M38 56l18-18" stroke="var(--color-red)" strokeWidth="4" />
    </svg>
  );
}
