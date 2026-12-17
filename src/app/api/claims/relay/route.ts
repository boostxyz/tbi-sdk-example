import { type CampaignId, TbiNotFoundError } from "@boostxyz/tbi-sdk";
import { type NextRequest, NextResponse } from "next/server";
import { type Address, createPublicClient, createWalletClient, type Hex, isAddress, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { describeError } from "@/lib/errors";
import { restrictsVisitor } from "@/lib/restrictions";
import { rpcTransport } from "@/lib/rpc";
import { tbi } from "@/lib/tbi";
import { visitorCountry } from "@/lib/visitor-country";

/** Claims this server sends for one address per UTC day. */
const PER_ADDRESS_PER_DAY = 5;
/** Most this server spends on claim gas per UTC day, across every address. */
const GAS_PER_DAY = parseEther("0.01");

// Kept in memory: a restart resets them, and each serverless instance keeps
// its own. Enough for a demo that few people use.
const usage = { day: "", claims: new Map<string, number>(), spent: 0n };

function usageToday() {
  const day = new Date().toISOString().slice(0, 10);
  if (usage.day !== day) {
    usage.day = day;
    usage.claims.clear();
    usage.spent = 0n;
  }
  return usage;
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

function isCampaignId(value: unknown): value is CampaignId {
  if (typeof value !== "object" || value === null) return false;
  const { chainId, campaignIndex } = value as Record<string, unknown>;
  return Number.isInteger(chainId) && Number.isInteger(campaignIndex);
}

/**
 * Sends a wallet's reward claim on Base Sepolia and pays its gas, for a
 * wallet without the ETH to send it itself. The TBI Manager pays the
 * rewarded address whoever sends the claim, so the relayer can only ever
 * deliver rewards to their owner. `tbi.claims.build` builds the transaction
 * (several claims batch through Multicall3), tagged with this app's refId
 * like the client's own claims; it is dry-run from the relayer first.
 *
 * Body: `{ address, ids? }`; without `ids`, everything claimable on Base
 * Sepolia within the client's scope. Returns the hash and what it claims.
 */
export async function POST(request: NextRequest) {
  const key = process.env.CLAIM_RELAYER_PRIVATE_KEY;
  if (!key) return fail(503, "Claims without gas aren't set up on this server.");

  const body: unknown = await request.json().catch(() => null);
  const { address, ids } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (typeof address !== "string" || !isAddress(address)) return fail(400, "Expected an address.");
  if (ids !== undefined && (!Array.isArray(ids) || ids.length === 0 || !ids.every(isCampaignId))) {
    return fail(400, "Expected ids to be campaign ids.");
  }

  const wallet = address.toLowerCase();
  if ((usageToday().claims.get(wallet) ?? 0) >= PER_ADDRESS_PER_DAY) {
    return fail(429, `This wallet has had its ${PER_ADDRESS_PER_DAY} claims without gas for today.`);
  }

  let built;
  try {
    built = await tbi.claims.build(address as Address, { chainId: baseSepolia.id, ids: ids as CampaignId[] | undefined });
  } catch (error) {
    if (error instanceof TbiNotFoundError) return fail(404, "Nothing to claim yet.");
    return fail(502, describeError(error));
  }
  const transaction = built.transactions.find((tx) => tx.chainId === baseSepolia.id);
  const claims = built.claims.filter((claim) => claim.id.chainId === baseSepolia.id);
  if (!transaction || claims.length === 0) return fail(404, "Nothing to claim yet.");

  // The same rule as the UI: no claims for a visitor from a country one of the campaigns restricts.
  const country = visitorCountry(request.headers);
  if (country) {
    const campaigns = await Promise.all(claims.map((claim) => tbi.campaigns.get(claim.id)));
    if (campaigns.some((campaign) => restrictsVisitor(campaign, country))) {
      return fail(451, "Not available in your region.");
    }
  }

  let account;
  try {
    account = privateKeyToAccount(key as Hex);
  } catch {
    return fail(503, "The relayer key isn't a valid private key.");
  }
  const transport = rpcTransport(baseSepolia.id);
  const publicClient = createPublicClient({ chain: baseSepolia, transport });
  const walletClient = createWalletClient({ account, chain: baseSepolia, transport });
  const { to, data, value, gasEstimate: gas } = transaction;

  try {
    await publicClient.call({ account, to, data, value, gas });
  } catch (error) {
    return fail(422, `The claim would fail: ${describeError(error)}`);
  }

  try {
    const fees = await publicClient.estimateFeesPerGas();
    const cost = gas * fees.maxFeePerGas;
    const today = usageToday();
    if (today.spent + cost > GAS_PER_DAY) return fail(429, "Claims without gas are used up for today.");
    const hash = await walletClient.sendTransaction({
      to,
      data,
      value,
      gas,
      maxFeePerGas: fees.maxFeePerGas,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    });
    today.spent += cost;
    today.claims.set(wallet, (today.claims.get(wallet) ?? 0) + 1);
    return NextResponse.json({
      chainId: baseSepolia.id,
      hash,
      claims: claims.map((claim) => ({ id: claim.id, amount: claim.claimable.toString() })),
    });
  } catch (error) {
    return fail(502, `The claim could not be sent: ${describeError(error)}`);
  }
}
