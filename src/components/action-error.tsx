import { describeError, isUserRejection } from "@/lib/errors";
import { ErrorNote } from "./ui";

/**
 * The error from a wallet action (connect, switch network, approve, deposit,
 * claim). Nothing when there is none, or when the user cancelled it in the
 * wallet: that was their choice, so the button just goes back to its label.
 */
export function ActionError({ error, compact = false }: { error: unknown; compact?: boolean }) {
  if (!error || isUserRejection(error)) return null;
  if (compact) return <p className="text-[11px] text-red">{describeError(error)}</p>;
  return <ErrorNote>{describeError(error)}</ErrorNote>;
}
