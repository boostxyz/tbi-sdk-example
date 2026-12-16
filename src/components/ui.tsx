import type { ButtonHTMLAttributes, ReactNode } from "react";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

type Tone = "lime" | "amber" | "muted" | "red" | "solid";

const toneClass: Record<Tone, string> = {
  solid: "border-lime bg-lime text-ink",
  lime: "border-lime/50 text-lime",
  amber: "border-amber/50 text-amber",
  muted: "border-line-strong text-muted",
  red: "border-red/50 text-red",
};

export function Pill({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex h-5 items-center gap-1.5 border px-1.5 font-mono text-[10.5px] font-medium tracking-[0.06em] whitespace-nowrap uppercase",
        toneClass[tone],
      )}
    >
      {children}
    </span>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost";

const buttonClass: Record<ButtonVariant, string> = {
  primary:
    "bg-lime text-ink hover:bg-lime-deep active:translate-y-px disabled:bg-raised disabled:text-dim disabled:hover:bg-raised",
  secondary:
    "border border-line-strong text-fg hover:border-fg/70 hover:bg-raised active:translate-y-px disabled:border-line disabled:text-dim disabled:hover:bg-transparent",
  ghost: "text-muted hover:text-fg disabled:text-dim",
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-[3px] font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed",
        size === "md" ? "h-9 px-3.5 text-[13px]" : "h-7 px-2.5 text-[12px]",
        buttonClass[variant],
        className,
      )}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx("block animate-pulse rounded-[2px] bg-raised", className)} />;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="border-l-2 border-red bg-red/5 px-3 py-2 text-[13px] text-red">
      {children}
    </p>
  );
}

export function Note({ tone = "muted", children }: { tone?: "muted" | "amber" | "lime"; children: ReactNode }) {
  return (
    <p
      className={cx(
        "border-l-2 px-3 py-2 text-[13px]",
        tone === "amber" && "border-amber bg-amber/5 text-amber",
        tone === "lime" && "border-lime bg-lime/5 text-fg",
        tone === "muted" && "border-line-strong text-muted",
      )}
    >
      {children}
    </p>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-4">
      <h2 className="font-display text-[13px] font-bold tracking-wide uppercase">{children}</h2>
      {aside}
    </div>
  );
}

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cx("underline decoration-line-strong underline-offset-2 hover:text-lime hover:decoration-lime", className)}
    >
      {children}
    </a>
  );
}
