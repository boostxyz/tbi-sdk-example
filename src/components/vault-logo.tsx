import type { LogoMark } from "@/lib/logos";
import { cx } from "./ui";

/** A vault's brand mark on a round tile; with no `logo`, an empty tile that keeps rows aligned. */
export function VaultLogo({ logo, size = 32, className }: { logo: LogoMark | undefined; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx("inline-flex shrink-0 items-center justify-center rounded-full bg-raised", className)}
      style={{ width: size, height: size, backgroundColor: logo?.tile }}
    >
      {logo && (
        <svg viewBox={logo.viewBox} width={size * 0.55} height={size * 0.55}>
          {logo.paths.map((path) => (
            <path key={path.d} d={path.d} fill={path.fill} />
          ))}
        </svg>
      )}
    </span>
  );
}
