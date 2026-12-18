import type { ImageResponse } from "next/og";
import { brandMarkImage } from "@/lib/brand-mark";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon(): ImageResponse {
  return brandMarkImage(size.width);
}
