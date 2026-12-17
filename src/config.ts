import { type Address, getAddress, zeroAddress } from "viem";
import { base, baseSepolia } from "viem/chains";
import { LOGOS, type LogoMark } from "@/lib/logos";

/**
 * Every knob the example reads lives here. Each value has a default that
 * points at Rabbithole's staging environment; a `NEXT_PUBLIC_*` variable
 * overrides it at build time (see README).
 */
export const appConfig = {
  /** Rabbithole TBI API the SDK talks to. Omit to use the SDK's production default. */
  tbiApiUrl: process.env.NEXT_PUBLIC_TBI_API_URL || "https://api-tbi-staging.boost.xyz",
  /**
   * Budget account that funds this protocol's campaigns. The SDK client is
   * scoped to it, so lists, rewards, claim-all and claim history only ever
   * show campaigns this protocol pays for.
   */
  budget: getAddress(
    process.env.NEXT_PUBLIC_TBI_BUDGET || "0x0f83A8601C0fa459Fe693158668a90216A48E0B6",
  ),
  /**
   * Partner attribution id from Rabbithole: sent with every API call
   * (`X-Boost-Ref-Id`) and appended to the transactions the app sends as the
   * ERC-8021 code `rabbithole:<refId>`. `sdk-demo` is this demo's.
   */
  refId: process.env.NEXT_PUBLIC_TBI_REF_ID || "sdk-demo",
  /**
   * Optional fallback RPCs. Each chain's public RPC is used first, and the
   * requests it refuses (rate limits, outages) go to these (see `rpcTransport`).
   */
  rpc: {
    [base.id]: process.env.NEXT_PUBLIC_BASE_RPC_URL || undefined,
    [baseSepolia.id]: process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || undefined,
  } as Record<number, string | undefined>,
  /**
   * Base RPC the server reads the activity feed's deposit and withdraw logs
   * from. Base's own public endpoint refuses `eth_getLogs`, so this defaults
   * to PublicNode's free one, which serves up to 50,000 blocks a query.
   */
  baseLogsRpc: process.env.BASE_LOGS_RPC_URL || "https://base-rpc.publicnode.com",
} as const;

/** A token users can pay with on Base: swapped into a vault's asset by the Rabbithole Forwarder. */
export interface PayToken {
  symbol: string;
  /** The zero address for the native token. */
  address: Address;
  decimals: number;
}

/**
 * What the deposit form offers besides each vault's own asset. A deposit in
 * one of these goes through `tbi.forwarder`: it is swapped into the vault's
 * asset and deposited for the user in one transaction (plus an approval for
 * an ERC-20). Any token with a route works; these two are the common ones.
 */
export const PAY_WITH: readonly PayToken[] = [
  { symbol: "USDC", address: getAddress("0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"), decimals: 6 },
  { symbol: "ETH", address: zeroAddress, decimals: 18 },
];

/**
 * How a vault's shares come back out:
 * - `redeem`: plain ERC-4626 `redeem(shares, receiver, owner)`, paid in the same transaction.
 * - `external`: the vault redeems asynchronously (ERC-7540 `requestRedeem`)
 *   and this app is deposit-only; users withdraw on the vault's own app.
 */
export type WithdrawMode = "redeem" | "external";

/**
 * A vault the protocol offers. Only identity lives here: the underlying asset,
 * its symbol and decimals, and the share token's symbol and decimals are read
 * from the chain at runtime (see `useVaultsMeta`), and the Rabbithole campaign
 * for each vault is found by matching its target in SDK data.
 */
export interface VaultDefinition {
  slug: string;
  name: string;
  /** Brand mark shown beside the vault's name. */
  logo: LogoMark;
  chainId: typeof base.id;
  address: Address;
  withdraw: WithdrawMode;
  /** For `external` withdrawals: where users go to withdraw. */
  withdrawUrl?: string;
}

export const VAULTS: readonly VaultDefinition[] = [
  {
    slug: "nvidia-supervault",
    name: "NVIDIA SuperVault",
    logo: LOGOS.nvidia,
    chainId: base.id,
    address: "0xC441A2cc3a528B6312740448a70cC4D40F4d7BfC",
    withdraw: "external",
    withdrawUrl: "https://os.superform.xyz/supervaults/base/0xc441a2cc3a528b6312740448a70cc4d40f4d7bfc",
  },
  {
    slug: "alphabet-supervault",
    name: "Alphabet SuperVault",
    logo: LOGOS.google,
    chainId: base.id,
    address: "0x363600AC7173e8D91BcfEe68D711bb93E992c110",
    withdraw: "external",
    withdrawUrl: "https://os.superform.xyz/supervaults/base/0x363600ac7173e8d91bcfee68d711bb93e992c110",
  },
  {
    slug: "tesla-supervault",
    name: "Tesla SuperVault",
    logo: LOGOS.tesla,
    chainId: base.id,
    address: "0xaF0EdF09eC7f9357292F6bc6445a09Aa84a31FA7",
    withdraw: "external",
    withdrawUrl: "https://os.superform.xyz/supervaults/base/0xaf0edf09ec7f9357292f6bc6445a09aa84a31fa7",
  },
  {
    slug: "apple-supervault",
    name: "Apple SuperVault",
    logo: LOGOS.apple,
    chainId: base.id,
    address: "0x301a1CEB684d62833101B373Ab6c395349B24033",
    withdraw: "external",
    withdrawUrl: "https://os.superform.xyz/supervaults/base/0x301a1ceb684d62833101b373ab6c395349b24033",
  },
];

export function vaultBySlug(slug: string): VaultDefinition | undefined {
  return VAULTS.find((vault) => vault.slug === slug);
}
