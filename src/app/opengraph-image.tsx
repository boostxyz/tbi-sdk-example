import { ImageResponse } from "next/og";
import { BRAND, BrandMark } from "@/lib/brand-mark";
import { googleFont } from "@/lib/google-font";

export const alt = "Vaults: an example app that adds Rabbithole rewards to vaults with @boostxyz/tbi-sdk";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const HEADLINE = ["Rabbithole rewards,", "built into your app"];
const BODY = "An example @boostxyz/tbi-sdk integration: extra APY on four Base vaults, earned and claimed without leaving the app.";
const LABEL = "SDK EXAMPLE";
const FOOTER = ["sdk-demo.rabbithole.gg", "github.com/boostxyz/tbi-sdk-example"];

export default async function OpengraphImage(): Promise<ImageResponse> {
  const [display, wordmark, sans, mono] = await Promise.all([
    googleFont("Unbounded:wght@800", HEADLINE.join("")),
    googleFont("Unbounded:wght@700", "aults"),
    googleFont("IBM+Plex+Sans:wght@400", BODY),
    googleFont("JetBrains+Mono:wght@500", LABEL + FOOTER.join("")),
  ]);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: BRAND.ink,
          backgroundImage: `radial-gradient(circle at 100% 0%, rgba(200, 245, 60, 0.16), rgba(200, 245, 60, 0) 55%)`,
          color: BRAND.fg,
          fontFamily: "Plex",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <BrandMark size={60} />
            <div style={{ display: "flex", fontFamily: "Unbounded", fontWeight: 700, fontSize: 46, letterSpacing: -1, marginLeft: 6 }}>
              aults
            </div>
          </div>
          <div
            style={{
              display: "flex",
              fontFamily: "Mono",
              fontSize: 20,
              letterSpacing: 3,
              color: BRAND.lime,
              border: `1px solid ${BRAND.lime}`,
              padding: "10px 18px",
            }}
          >
            {LABEL}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontFamily: "Unbounded", fontWeight: 800, fontSize: 70, lineHeight: 1.12, letterSpacing: -2 }}>
            {HEADLINE[0]}
          </div>
          <div style={{ display: "flex", fontFamily: "Unbounded", fontWeight: 800, fontSize: 70, lineHeight: 1.12, letterSpacing: -2, color: BRAND.lime }}>
            {HEADLINE[1]}
          </div>
          <div style={{ display: "flex", marginTop: 28, maxWidth: 900, fontSize: 30, lineHeight: 1.4, color: BRAND.muted }}>{BODY}</div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            borderTop: `1px solid ${BRAND.line}`,
            paddingTop: 24,
            fontFamily: "Mono",
            fontSize: 22,
            color: BRAND.dim,
          }}
        >
          <div style={{ display: "flex", color: BRAND.fg }}>{FOOTER[0]}</div>
          <div style={{ display: "flex" }}>{FOOTER[1]}</div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Unbounded", data: display, weight: 800, style: "normal" },
        { name: "Unbounded", data: wordmark, weight: 700, style: "normal" },
        { name: "Plex", data: sans, weight: 400, style: "normal" },
        { name: "Mono", data: mono, weight: 500, style: "normal" },
      ],
    },
  );
}
