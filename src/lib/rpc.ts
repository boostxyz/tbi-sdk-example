import { fallback, http, type Transport } from "viem";
import { appConfig } from "@/config";

/**
 * A chain's public RPC first, then the RPC configured for it (if any) for
 * the requests the public one refuses. viem's `fallback` moves a request to
 * the next transport on a rate limit, timeout or server error, and throws
 * straight away on a revert or a wallet rejection, which another RPC would
 * answer the same way. So a paid RPC only carries the overflow.
 *
 * `retries` re-runs the whole list with backoff (`retryDelay` ms, doubling)
 * when every transport failed.
 */
export function rpcTransport(chainId: number, retries: { retryCount?: number; retryDelay?: number } = {}): Transport {
  const configured = appConfig.rpc[chainId];
  return configured ? fallback([http(), http(configured)], retries) : http(undefined, retries);
}
