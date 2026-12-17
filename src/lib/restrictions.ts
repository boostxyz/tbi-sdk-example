import type { Campaign } from "@boostxyz/tbi-sdk";

/**
 * Whether a campaign keeps its rewards from a visitor: only when their
 * country is known and the campaign lists it in `restrictedCountries`. A
 * visitor whose country is unknown is served, as the API serves them
 * Forwarder deposits.
 */
export function restrictsVisitor(campaign: Campaign | undefined, country: string | null): boolean {
  return !!campaign && country !== null && (campaign.metadata?.restrictedCountries.includes(country) ?? false);
}
