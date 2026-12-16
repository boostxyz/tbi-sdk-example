import { useCallback, useState } from "react";
import { useConfig, useConnection, useSwitchChain } from "wagmi";
import { getWalletClient } from "wagmi/actions";
import { type AppChainId, asAppChainId, chainName } from "./chains";

/**
 * Gets the wallet onto `chainId` as the first step of an action. Buttons name
 * the action ("Deposit", "Claim 12 USDC"), and a click asks the wallet to
 * switch networks first when it is on another one, then carries on. Wallets
 * expect a switch request to follow something the user did, and this app
 * spans two chains (deposits on Base, claims on the reward chain), so it
 * switches on click, never on page load.
 */
export function useOnChain(chainId: number) {
  const config = useConfig();
  const { chainId: current } = useConnection();
  const { mutateAsync, isPending } = useSwitchChain();
  const [switchError, setSwitchError] = useState<unknown>(null);
  const target = asAppChainId(chainId);

  const ensureChain = useCallback(async (): Promise<AppChainId> => {
    if (target === undefined) throw new Error(`${chainName(chainId)} is not set up in this app`);
    if (current !== target) await mutateAsync({ chainId: target });
    return target;
  }, [target, current, mutateAsync, chainId]);

  /** Switches if needed, then returns a viem wallet client on the chain (what the SDK's claim helpers take). */
  const walletClient = useCallback(
    async () => getWalletClient(config, { chainId: await ensureChain() }),
    [config, ensureChain],
  );

  /**
   * For click handlers around a wagmi write: switches if needed, then calls
   * `send`. A declined or failed switch skips `send` and is reported through
   * `switchError`.
   */
  const switchThen = useCallback(
    (send: () => void) => {
      setSwitchError(null);
      void ensureChain().then(send, setSwitchError);
    },
    [ensureChain],
  );

  return { needsSwitch: current !== chainId, isSwitching: isPending, switchError, walletClient, switchThen };
}
