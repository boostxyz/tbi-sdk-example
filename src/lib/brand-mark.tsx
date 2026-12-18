import { ImageResponse } from "next/og";

/** The site's colors (see `@theme` in globals.css), for images rendered outside CSS. */
export const BRAND = {
  ink: "#090a09",
  fg: "#eaefe6",
  muted: "#8d968b",
  dim: "#5f685e",
  line: "#222722",
  lime: "#c8f53c",
} as const;

/**
 * The wordmark's "v" (Unbounded ExtraBold, as in `Wordmark`) traced to a path
 * on a 32×32 grid, so the icons need no font. Ink on lime, like the header.
 */
export const V_PATH = "M6 8.7h6.44l3.64 9.38 3.73-9.38H26l-6.69 14.58h-6.61z";

export function BrandMark({ size }: { size: number }) {
  return (
    <div style={{ width: size, height: size, display: "flex", background: BRAND.lime }}>
      <svg width={size} height={size} viewBox="0 0 32 32">
        <path d={V_PATH} fill={BRAND.ink} />
      </svg>
    </div>
  );
}

export function brandMarkImage(size: number): ImageResponse {
  return new ImageResponse(<BrandMark size={size} />, { width: size, height: size });
}
