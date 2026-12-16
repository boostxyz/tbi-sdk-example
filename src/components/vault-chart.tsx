"use client";

import { useId, useState } from "react";
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import type { VaultHistoryPoint } from "@/lib/vault-history";
import { useVaultHistory } from "@/lib/queries";
import { cx, Skeleton } from "./ui";

type Tab = "price" | "apy" | "tvl";
type Range = "7D" | "30D" | "All";

/** Theme colors as literals: SVG presentation attributes don't resolve CSS variables reliably. */
const LIME = "#c8f53c";
const INK = "#090a09";
const LINE = "#222722";
const LINE_STRONG = "#333a33";
const DIM = "#5f685e";

const RANGE_DAYS: Record<Range, number> = { "7D": 7, "30D": 30, All: Number.POSITIVE_INFINITY };

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

interface TabSpec {
  label: (assetSymbol: string) => string;
  value: (point: VaultHistoryPoint) => number | null;
  format: (value: number) => string;
  axis: (value: number) => string;
  showChange: boolean;
  empty: string;
}

const TABS: Record<Tab, TabSpec> = {
  price: {
    label: (symbol) => `${symbol} price`,
    value: (point) => point.price,
    format: (value) => usd.format(value),
    axis: (value) => usd.format(value),
    showChange: true,
    empty: "No price data for this asset yet.",
  },
  apy: {
    label: () => "APY, 7-day trailing",
    value: (point) => (point.apy === null ? null : point.apy * 100),
    format: (value) => `${value.toFixed(2)}%`,
    axis: (value) => `${value.toFixed(1)}%`,
    showChange: false,
    empty: "The vault needs a week of history before its APY can be charted.",
  },
  tvl: {
    label: () => "TVL",
    value: (point) => (point.price === null ? null : point.totalAssets * point.price),
    format: (value) => usd.format(value),
    axis: (value) => usdCompact.format(value),
    showChange: true,
    empty: "No price data to value the vault in USD.",
  },
};

function ChartTooltip({
  active,
  payload,
  format,
}: {
  active?: boolean;
  payload?: readonly { value?: unknown; payload?: unknown }[];
  format: (value: number) => string;
}) {
  const entry = payload?.[0];
  if (!active || !entry || typeof entry.value !== "number") return null;
  const t = (entry.payload as { t: number }).t;
  return (
    <div className="border border-line-strong bg-ink px-2.5 py-1.5 font-mono text-[11px]">
      <div className="text-muted">{day.format(new Date(t))}</div>
      <div className="text-fg">{format(entry.value)}</div>
    </div>
  );
}

function Toggle<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { key: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex border border-line">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          role="tab"
          aria-selected={value === option.key}
          onClick={() => onChange(option.key)}
          className={cx(
            "h-7 px-2.5 text-[12px] font-medium transition-colors not-first:border-l not-first:border-line",
            value === option.key ? "bg-raised text-fg" : "text-muted hover:text-fg",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Price, APY and TVL over time, from the app's cached history route. */
export function VaultChart({ slug }: { slug: string }) {
  const history = useVaultHistory(slug);
  const [tab, setTab] = useState<Tab>("price");
  const [range, setRange] = useState<Range>("30D");
  const gradientId = `fill${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const spec = TABS[tab];

  const points = history.data?.points ?? [];
  const lastT = points.at(-1)?.t ?? 0;
  const from = lastT - RANGE_DAYS[range] * 86_400;
  const series = points
    .filter((point) => point.t >= from)
    .map((point) => ({ t: point.t * 1000, v: spec.value(point) }))
    .filter((point): point is { t: number; v: number } => point.v !== null);
  const first = series[0];
  const last = series.at(-1);
  const change = first && last && first.v !== 0 ? (last.v - first.v) / first.v : null;

  return (
    <section className="border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <Toggle
          label="Chart"
          value={tab}
          onChange={setTab}
          options={[
            { key: "price", label: "Price" },
            { key: "apy", label: "APY" },
            { key: "tvl", label: "TVL" },
          ]}
        />
        <Toggle
          label="Range"
          value={range}
          onChange={setRange}
          options={(["7D", "30D", "All"] as const).map((key) => ({ key, label: key }))}
        />
      </div>

      <div className="flex flex-col gap-3 px-4 pt-4 pb-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="label">{spec.label(history.data?.asset.symbol ?? "Asset")}</span>
          {last && <span className="num text-[20px] font-medium">{spec.format(last.v)}</span>}
          {spec.showChange && change !== null && (
            <span className={cx("num text-[12px]", change >= 0 ? "text-lime" : "text-red")}>
              {change >= 0 ? "+" : ""}
              {(change * 100).toFixed(2)}% · {range === "All" ? "all time" : range}
            </span>
          )}
        </div>

        {history.isPending ? (
          <Skeleton className="h-[240px] w-full" />
        ) : history.error ? (
          <p className="grid h-[240px] place-items-center text-[13px] text-muted">Chart unavailable right now.</p>
        ) : series.length < 2 ? (
          <p className="grid h-[240px] place-items-center text-[13px] text-muted">{spec.empty}</p>
        ) : (
          <AreaChart
            responsive
            data={series}
            style={{ width: "100%", height: 240 }}
            margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={LIME} stopOpacity={0.22} />
                <stop offset="100%" stopColor={LIME} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={LINE} strokeDasharray="2 4" />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(t: number) => day.format(new Date(t))}
              tick={{ fill: DIM, fontSize: 11 }}
              axisLine={{ stroke: LINE }}
              tickLine={false}
              minTickGap={40}
            />
            <YAxis
              orientation="right"
              domain={["auto", "auto"]}
              tickFormatter={spec.axis}
              tick={{ fill: DIM, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={64}
            />
            <Tooltip
              content={(props) => <ChartTooltip active={props.active} payload={props.payload} format={spec.format} />}
              cursor={{ stroke: LINE_STRONG }}
            />
            <Area
              type="linear"
              dataKey="v"
              stroke={LIME}
              strokeWidth={1.5}
              fill={`url(#${gradientId})`}
              activeDot={{ r: 3, fill: LIME, stroke: INK }}
              isAnimationActive={false}
            />
          </AreaChart>
        )}
      </div>
      <p className="px-4 pb-3 text-[11px] text-dim">
        Daily. APY is the growth of the vault&apos;s share price over the previous 7 days, annualized. Prices from
        DefiLlama.
      </p>
    </section>
  );
}
