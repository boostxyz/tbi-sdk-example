import { TbiError } from "@boostxyz/tbi-sdk";
import { BaseError, UserRejectedRequestError } from "viem";

/** One line for the UI from SDK, viem/wagmi or plain errors. */
export function describeError(error: unknown): string {
  if (error instanceof TbiError && error.code === "COUNTRY_RESTRICTED") {
    return "Not available in your region.";
  }
  if (error instanceof TbiError) {
    return error.status ? `${error.message} (${error.code}, HTTP ${error.status})` : `${error.message} (${error.code})`;
  }
  if (error instanceof BaseError) return error.shortMessage;
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Whether the user declined the request in their wallet (EIP-1193 code 4001). */
export function isUserRejection(error: unknown): boolean {
  return error instanceof BaseError && error.walk((cause) => cause instanceof UserRejectedRequestError) !== null;
}
