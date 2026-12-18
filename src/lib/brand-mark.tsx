import { ImageResponse } from "next/og";

/**
 * The wordmark's "v" (Unbounded ExtraBold, as in `Wordmark`) traced to a path
 * on a 32×32 grid, so the icons need no font. Ink on lime, like the header.
 */
const V_PATH = "M6 8.7h6.44l3.64 9.38 3.73-9.38H26l-6.69 14.58h-6.61z";

export function brandMarkImage(size: number): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#c8f53c" }}>
        <svg width={size} height={size} viewBox="0 0 32 32">
          <path d={V_PATH} fill="#090a09" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
