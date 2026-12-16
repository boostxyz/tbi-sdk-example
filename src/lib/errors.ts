import { TbiError } from "@boostxyz/tbi-sdk";
import { BaseError, UserRejectedRequestError } from "viem";

/** One line for the UI from SDK, viem/wagmi or plain errors. */
export function describeError(error: unknown): string {
  if (error instanceof TbiError) {
    return error.status ? `${error.message} (${error.code}, HTTP ${error.status})` : `${error.message} (${error.code})`;
  }
  if (error instanceof BaseError) {
    if (error.walk((cause) => cause instanceof UserRejectedRequestError)) return "Rejected in the wallet.";
    return error.shortMessage;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}
