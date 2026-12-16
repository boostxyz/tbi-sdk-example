import { formatUnits } from "viem";

export const DASH = "—";

/** Basis points to a percent string; `null` (no data) renders as a dash. */
export function formatBps(bps: bigint | null | undefined): string {
  if (bps === null || bps === undefined) return DASH;
  return `${(Number(bps) / 100).toFixed(2)}%`;
}

/** Like `formatBps` without trailing zeros: `10%`, `4.5%`, `12.34%`. */
export function formatBpsShort(bps: bigint | null | undefined): string {
  if (bps === null || bps === undefined) return DASH;
  return `${Number((Number(bps) / 100).toFixed(2))}%`;
}

const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});

const usdFull = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** USD with 6 decimals, the unit the SDK uses for every `*Usd`, `tvl` and price field. */
export function formatUsd6(value: bigint | null | undefined, opts: { compact?: boolean } = {}) {
  if (value === null || value === undefined) return DASH;
  const usd = Number(formatUnits(value, 6));
  if (usd > 0 && usd < 0.01) return "<$0.01";
  return (opts.compact ? usdCompact : usdFull).format(usd);
}

/** A USD amount already in dollars, such as a token amount times a DefiLlama price. */
export function formatUsdNumber(usd: number): string {
  if (usd > 0 && usd < 0.01) return "<$0.01";
  return usdFull.format(usd);
}

/** A raw token amount scaled by its decimals, trimmed for display. */
export function formatToken(raw: bigint | null | undefined, decimals: number | null, maxFraction = 4) {
  if (raw === null || raw === undefined) return DASH;
  if (decimals === null) return raw.toString();
  const [whole = "0", fraction = ""] = formatUnits(raw, decimals).split(".");
  const wholeGrouped = BigInt(whole).toLocaleString("en-US");
  const trimmed = fraction.slice(0, maxFraction).replace(/0+$/, "");
  if (raw > 0n && whole === "0" && trimmed === "") return maxFraction === 0 ? "<1" : `<0.${"0".repeat(maxFraction - 1)}1`;
  return trimmed ? `${wholeGrouped}.${trimmed}` : wholeGrouped;
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });

/** A raw token amount in compact notation, such as `2.18M`. */
export function formatCompact(raw: bigint, decimals: number): string {
  return compact.format(Number(formatUnits(raw, decimals)));
}

/** Adds USD-6 amounts; `null` if any of them is unknown, so a total never silently leaves one out. */
export function sumUsd(values: readonly (bigint | null | undefined)[]): bigint | null {
  let total = 0n;
  for (const value of values) {
    if (value === null || value === undefined) return null;
    total += value;
  }
  return total;
}

/** Converts a raw token amount to USD-6 using a USD-6 price for one whole token. */
export function tokenToUsd6(raw: bigint, decimals: number | null, price6: bigint | null): bigint | null {
  if (price6 === null || decimals === null) return null;
  return (raw * price6) / 10n ** BigInt(decimals);
}

export function unixToDate(seconds: bigint): Date {
  return new Date(Number(seconds) * 1000);
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

export function formatDateUtc(date: Date | null | undefined): string {
  if (!date) return DASH;
  return `${dateFormat.format(date)} UTC`;
}

/** Compact duration such as `2d 4h`, `3h 12m` or `45s`. */
function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3_600);
  const m = Math.floor((s % 3_600) / 60);
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

/** A recurring interval in words: `4 hours`, `30 minutes`, `1 day`. */
export function formatInterval(totalSeconds: number): string {
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (totalSeconds % 86_400 === 0) return unit(totalSeconds / 86_400, "day");
  if (totalSeconds >= 3_600) return unit(Math.round(totalSeconds / 3_600), "hour");
  return unit(Math.max(1, Math.round(totalSeconds / 60)), "minute");
}

/** `in 3h 12m` or `2d ago`, relative to `now`. */
export function formatRelative(target: Date, now: number): string {
  const diff = (target.getTime() - now) / 1000;
  return diff >= 0 ? `in ${formatDuration(diff)}` : `${formatDuration(-diff)} ago`;
}

export function shortHex(value: string, lead = 6, tail = 4): string {
  return value.length <= lead + tail + 1 ? value : `${value.slice(0, lead)}…${value.slice(-tail)}`;
}
