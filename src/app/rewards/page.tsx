import type { Metadata } from "next";
import { getAddress, isAddress } from "viem";
import { RewardsDashboard } from "@/components/rewards-dashboard";

export const metadata: Metadata = { title: "Rewards" };

export default async function RewardsPage({
  searchParams,
}: {
  searchParams: Promise<{ address?: string | string[] }>;
}) {
  const { address } = await searchParams;
  const watch = typeof address === "string" && isAddress(address, { strict: false }) ? getAddress(address) : undefined;

  return <RewardsDashboard watch={watch} />;
}
