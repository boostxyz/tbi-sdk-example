"use client";

import { useId } from "react";
import { DASH } from "@/lib/format";
import type { VaultHistory } from "@/lib/vault-history";
import { cx, Skeleton } from "./ui";

/** Theme colors as literals: SVG presentation attributes don't resolve CSS variables reliably. */
const LIME = "#c8f53c";
const RED = "#ff6257";

const DAY = 86_400;
/** viewBox units; the SVG stretches to its column's width. */
const WIDTH = 100;
const HEIGHT = 36;
const PAD = 2;

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

function percent(change: number): string {
  return `${change >= 0 ? "+" : ""}${(change * 100).toFixed(2)}%`;
}

/** The asset's daily prices over the trailing `days`, oldest first. */
function trailingPrices(history: VaultHistory, days: number): { t: number; price: number }[] {
  const lastT = history.points.at(-1)?.t ?? 0;
  return history.points
    .filter((point) => point.t >= lastT - days * DAY)
    .flatMap((point) => (point.price === null ? [] : [{ t: point.t, price: point.price }]));
}

function linePath(values: readonly number[]): string {
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  return values
    .map((value, i) => {
      const x = (i / (values.length - 1)) * WIDTH;
      const y = span === 0 ? HEIGHT / 2 : PAD + (1 - (value - min) / span) * (HEIGHT - 2 * PAD);
      return `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join("");
}

/**
 * The vault asset's price over the last 30 days as a sparkline, coloured by
 * the 30-day direction, with the latest daily price and its change from the
 * day before. Daily DefiLlama prices from the app's history route, so the
 * change is day on day rather than a live 24 hours.
 */
export function PriceSparkline({ history, isPending }: { history: VaultHistory | undefined; isPending: boolean }) {
  const gradientId = `spark${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  if (!history) {
    return isPending ? <Skeleton className="h-8 w-40" /> : <span className="num text-dim">{DASH}</span>;
  }

  const series = trailingPrices(history, 30);
  const last = series.at(-1);
  const previous = series.at(-2);
  if (!last || !previous) return <span className="num text-dim">{DASH}</span>;

  const dayChange = (last.price - previous.price) / previous.price;
  const up = last.price >= series[0]!.price;
  const color = up ? LIME : RED;
  const line = linePath(series.map((point) => point.price));

  return (
    <div className="flex min-w-0 items-center gap-3">
      <svg
        role="img"
        aria-label={`${history.asset.symbol} price, last 30 days`}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="h-9 max-w-[220px] min-w-[88px] flex-1 overflow-visible"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.2} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <path d={`${line}L${WIDTH},${HEIGHT}L0,${HEIGHT}Z`} fill={`url(#${gradientId})`} />
        <path
          d={line}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="flex shrink-0 flex-col gap-0.5">
        <span className="num text-[14px]">{usd.format(last.price)}</span>
        <span className={cx("num text-[11px]", dayChange >= 0 ? "text-lime" : "text-red")}>
          {percent(dayChange)} <span className="text-dim">24h</span>
        </span>
      </div>
    </div>
  );
}
