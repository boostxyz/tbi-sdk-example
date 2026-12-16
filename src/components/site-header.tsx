"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletButton } from "./wallet-button";
import { cx } from "./ui";

const NAV = [
  { href: "/", label: "Vaults", match: (path: string) => path === "/" || path.startsWith("/vaults") },
  { href: "/rewards", label: "Rewards", match: (path: string) => path.startsWith("/rewards") },
];

export function Wordmark() {
  return (
    <Link href="/" aria-label="Vaults home" className="group flex items-center font-display text-[17px] leading-none">
      <span className="grid h-[26px] w-[24px] place-items-center bg-lime font-extrabold text-ink transition-transform group-hover:-rotate-6">
        v
      </span>
      <span className="pl-[3px] font-bold tracking-[-0.02em]">aults</span>
    </Link>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink">
      <div className="mx-auto flex h-14 max-w-[1180px] items-center gap-5 px-4 sm:gap-8 sm:px-6">
        <Wordmark />
        <nav className="flex h-full items-stretch gap-4 sm:gap-6">
          {NAV.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex items-center border-b-2 pt-0.5 text-[13px] font-medium transition-colors",
                  active ? "border-lime text-fg" : "border-transparent text-muted hover:text-fg",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto">
          <WalletButton />
        </div>
      </div>
    </header>
  );
}
