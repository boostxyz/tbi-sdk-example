"use client";

import { useId } from "react";
import { parseUnits } from "viem";

/** Parses a user-typed decimal amount; `undefined` for empty, malformed or over-precise input. */
export function parseAmount(value: string, decimals: number): bigint | undefined {
  const trimmed = value.trim();
  if (!/^\d*\.?\d*$/.test(trimmed) || trimmed === "" || trimmed === ".") return undefined;
  const fraction = trimmed.split(".")[1] ?? "";
  if (fraction.length > decimals) return undefined;
  return parseUnits(trimmed, decimals);
}

export function AmountInput({
  label,
  value,
  onChange,
  symbol,
  hint,
  onMax,
  invalid,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  symbol: string;
  hint?: string;
  onMax?: () => void;
  invalid?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="label">
          {label}
        </label>
        {hint && <span className="num text-[11px] text-dim">{hint}</span>}
      </div>
      <div
        className={`flex h-12 items-center border bg-ink pr-2 focus-within:border-lime ${invalid ? "border-red/70" : "border-line-strong"}`}
      >
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={value}
          onChange={(event) => onChange(event.target.value.replace(",", "."))}
          className="num h-full min-w-0 flex-1 bg-transparent px-3 text-[20px] outline-none placeholder:text-dim"
        />
        <span className="num pr-2 text-[12px] text-muted">{symbol}</span>
        {onMax && (
          <button
            type="button"
            onClick={onMax}
            className="h-7 border border-line-strong px-2 font-mono text-[11px] text-muted uppercase hover:border-lime hover:text-lime"
          >
            Max
          </button>
        )}
      </div>
    </div>
  );
}
