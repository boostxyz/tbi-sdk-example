import type { Chain } from "viem";
import { base, baseSepolia } from "viem/chains";

const CHAINS: readonly Chain[] = [base, baseSepolia];

export function chainById(chainId: number): Chain | undefined {
  return CHAINS.find((chain) => chain.id === chainId);
}

export function chainName(chainId: number): string {
  return chainById(chainId)?.name ?? `Chain ${chainId}`;
}

export function explorerUrl(chainId: number, kind: "tx" | "address" | "token", value: string): string | undefined {
  const root = chainById(chainId)?.blockExplorers?.default.url;
  return root ? `${root}/${kind}/${value}` : undefined;
}

export type AppChainId = typeof base.id | typeof baseSepolia.id;

/** Narrows an SDK chain id to one the wagmi config knows, for hooks typed by the config's chains. */
export function asAppChainId(chainId: number): AppChainId | undefined {
  return chainId === base.id || chainId === baseSepolia.id ? chainId : undefined;
}
