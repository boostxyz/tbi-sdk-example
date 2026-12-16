/**
 * Runs the SDK reads the app depends on against the configured API and prints
 * what came back, so you can check the data before opening the UI.
 *
 *   pnpm check:sdk                              campaigns only
 *   pnpm check:sdk <wallet>                     plus that wallet's rewards, claim statuses and history
 *   pnpm check:sdk <wallet> <chainId>:<txHash>  plus the status of one transaction
 */
import { TbiError } from "@boostxyz/tbi-sdk";
import { getAddress, type Hex, isAddress, isAddressEqual, isHex } from "viem";
import { appConfig, VAULTS } from "../src/config";
import { campaignKey, LISTED_STATUSES, primaryCampaignFor } from "../src/lib/campaigns";
import { summarizeRewards } from "../src/lib/queries";
import { tbi } from "../src/lib/tbi";

const json = (value: unknown) =>
  JSON.stringify(value, (_, v) => (typeof v === "bigint" ? `${v}n` : v instanceof Date ? v.toISOString() : v), 2);

function section(title: string) {
  console.log(`\n== ${title}`);
}

async function main() {
  const [walletArg, txArg] = process.argv.slice(2);
  const wallet = walletArg && isAddress(walletArg, { strict: false }) ? getAddress(walletArg) : undefined;

  section(`API ${tbi.baseUrl} · scope budget ${appConfig.budget}`);
  const list = await tbi.campaigns.list({ status: LISTED_STATUSES, limit: 100 });
  console.log(`${list.total} campaign(s) in scope`);
  for (const campaign of list.data) {
    const inScope = campaign.budget !== null && isAddressEqual(campaign.budget, appConfig.budget);
    console.log(
      `  ${campaignKey(campaign.id)} ${campaign.status.padEnd(9)} target ${campaign.target.chainId}:${campaign.target.address}` +
        ` reward ${campaign.rewardToken.symbol}${inScope ? "" : "  <-- budget does not match the scope"}`,
    );
    if (!inScope) process.exitCode = 1;
  }

  section("Vault → campaign match (by target chain + address)");
  for (const vault of VAULTS) {
    const campaign = primaryCampaignFor(list.data, vault);
    console.log(`  ${vault.name.padEnd(24)} ${campaign ? campaignKey(campaign.id) : "no campaign"}`);
  }

  const first = list.data[0];
  if (first) {
    section(`campaigns.get(${campaignKey(first.id)})`);
    const campaign = await tbi.campaigns.get(first.id);
    console.log(
      json({
        status: campaign.status,
        startTime: campaign.startTime,
        endTime: campaign.endTime,
        boostApyBps: campaign.boostApyBps,
        protocolApyBps: campaign.protocolApyBps,
        incentiveApyBps: campaign.incentiveApyBps,
        protocolTvl: campaign.protocolTvl,
        rewardToken: campaign.rewardToken,
        totalRewards: campaign.totalRewards,
        rewardsRemaining: campaign.rewardsRemaining,
        rewardTokenPrice: campaign.rewardTokenPrice,
        modes: campaign.modes,
        eligibility: campaign.eligibility,
        restrictedCountries: campaign.metadata?.restrictedCountries,
        claimExpirySeconds: campaign.claimExpirySeconds,
        claimability: campaign.claimability,
      }),
    );
  }

  if (wallet) {
    section(`campaigns.list({ userAddress: ${wallet} }) → userPosition`);
    const withUser = await tbi.campaigns.list({ status: LISTED_STATUSES, userAddress: wallet, limit: 100 });
    for (const campaign of withUser.data) console.log(`  ${campaignKey(campaign.id)} ${json(campaign.userPosition)}`);

    section("rewards.forUser (scoped)");
    const rewards = await tbi.rewards.forUser(wallet, { limit: 100 });
    console.log(`${rewards.total} row(s)`);
    for (const summary of summarizeRewards(rewards.data).values()) {
      console.log(
        `  ${campaignKey(summary.id)} claimableNow ${summary.claimableNow} accruedPending ${summary.accruedPending}` +
          ` next root ${summary.claimability?.nextExpectedAt?.toISOString() ?? "n/a"}`,
      );
    }

    section("claims.statuses");
    const ids = list.data.map((campaign) => campaign.id);
    if (ids.length > 0) console.log(json(await tbi.claims.statuses(wallet, ids)));

    section("claims.history (first page, scoped)");
    const history = await tbi.claims.history(wallet, { limit: 5 });
    console.log(json(history));
  }

  if (txArg) {
    const [chain, hash] = txArg.split(":");
    if (!chain || !hash || !isHex(hash)) throw new Error("Pass the transaction as <chainId>:<txHash>");
    section(`transactions.status(${chain}, ${hash})`);
    console.log(json(await tbi.transactions.status(Number(chain), hash as Hex)));
  }
}

main().catch((error: unknown) => {
  if (error instanceof TbiError) console.error(`${error.name} ${error.code} ${error.status ?? ""}: ${error.message}`, error.details ?? "");
  else console.error(error);
  process.exitCode = 1;
});
