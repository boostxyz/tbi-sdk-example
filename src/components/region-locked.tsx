"use client";

import { useId } from "react";
import { countryName, useVisitorCountry } from "@/lib/region";
import { Button, cx } from "./ui";

/** Why an action is off for this visitor, naming their country when the host reported it. */
export function useRegionNote(): string {
  const country = useVisitorCountry();
  return `Rewards aren't available in your region${country ? ` (${countryName(country)})` : ""}.`;
}

/**
 * A greyed-out button in place of one the visitor's region rules out, with
 * the reason shown on hover or keyboard focus.
 */
export function RegionLockedButton({
  label,
  size,
  className,
}: {
  label: string;
  size?: "sm";
  className?: string;
}) {
  const note = useRegionNote();
  const id = useId();
  return (
    <span tabIndex={0} aria-describedby={id} className={cx("group relative inline-flex outline-none", className)}>
      <Button size={size} disabled className="w-full">
        {label}
      </Button>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 w-max max-w-[260px] -translate-x-1/2 border border-line-strong bg-raised px-2 py-1 text-[11px] leading-snug whitespace-normal text-fg opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {note}
      </span>
    </span>
  );
}
