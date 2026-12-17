"use client";

import type { Campaign } from "@boostxyz/tbi-sdk";
import { createContext, type ReactNode, useContext } from "react";
import { restrictsVisitor } from "./restrictions";

const VisitorCountry = createContext<string | null>(null);

/** Makes the visitor's country, read from the request on the server, available to client components. */
export function VisitorCountryProvider({ country, children }: { country: string | null; children: ReactNode }) {
  return <VisitorCountry value={country}>{children}</VisitorCountry>;
}

/** The visitor's ISO 3166-1 alpha-2 country, or `null` when the host doesn't say. */
export function useVisitorCountry(): string | null {
  return useContext(VisitorCountry);
}

/** Whether any of these campaigns restricts the current visitor (see `restrictsVisitor`). */
export function useRegionRestricted(...campaigns: (Campaign | undefined)[]): boolean {
  const country = useVisitorCountry();
  return campaigns.some((campaign) => restrictsVisitor(campaign, country));
}

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

export function countryName(code: string): string {
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}
