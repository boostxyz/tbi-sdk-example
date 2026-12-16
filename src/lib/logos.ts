import { type SimpleIcon, siApple, siNvidia, siTesla } from "simple-icons";

/** A brand mark drawn on a round tile. */
export interface LogoMark {
  /** CSS colour of the tile behind the mark. */
  tile: string;
  viewBox: string;
  paths: readonly { d: string; fill: string }[];
}

/** WCAG relative luminance of a `rrggbb` colour, 0 (black) to 1 (white). */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * A one-colour Simple Icons mark in white on a tile of the brand's colour. A
 * colour too dark to see on the page (Apple's black) flips to a light tile
 * with the mark in that colour.
 */
function simpleIconMark(icon: SimpleIcon): LogoMark {
  const brand = `#${icon.hex}`;
  const dark = luminance(icon.hex) < 0.05;
  return {
    tile: dark ? "var(--color-fg)" : brand,
    viewBox: "0 0 24 24",
    paths: [{ d: icon.path, fill: dark ? brand : "#fff" }],
  };
}

/** Google's four-colour "G", which Simple Icons only has in one colour. */
const googleMark: LogoMark = {
  tile: "var(--color-fg)",
  viewBox: "0 0 48 48",
  paths: [
    {
      fill: "#EA4335",
      d: "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z",
    },
    {
      fill: "#4285F4",
      d: "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z",
    },
    {
      fill: "#FBBC05",
      d: "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z",
    },
    {
      fill: "#34A853",
      d: "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z",
    },
  ],
};

export const LOGOS = {
  nvidia: simpleIconMark(siNvidia),
  google: googleMark,
  tesla: simpleIconMark(siTesla),
  apple: simpleIconMark(siApple),
} as const satisfies Record<string, LogoMark>;
