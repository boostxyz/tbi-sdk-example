import type { Metadata } from "next";
import { IBM_Plex_Sans, JetBrains_Mono, Unbounded } from "next/font/google";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { cookieToInitialState } from "wagmi";
import { RegionNotice } from "@/components/region-notice";
import { SiteHeader } from "@/components/site-header";
import { visitorCountry } from "@/lib/visitor-country";
import { getWagmiConfig } from "@/lib/wagmi";
import { Providers } from "./providers";
import "./globals.css";

const display = Unbounded({ subsets: ["latin"], weight: ["500", "700", "800"], variable: "--font-unbounded" });
const sans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex-sans" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-jetbrains-mono" });

const description =
  "An example @boostxyz/tbi-sdk integration: vaults on Base with Rabbithole rewards on top, earned and claimed in the app.";

export const metadata: Metadata = {
  title: { default: "Vaults", template: "%s · Vaults" },
  description,
  openGraph: { title: "Vaults: a Rabbithole SDK example", description, siteName: "Vaults", type: "website" },
  twitter: { card: "summary_large_image", title: "Vaults: a Rabbithole SDK example", description },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const initialState = cookieToInitialState(getWagmiConfig(), requestHeaders.get("cookie"));

  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body className="min-h-dvh">
        <Providers initialState={initialState} country={visitorCountry(requestHeaders)}>
          <SiteHeader />
          <RegionNotice />
          <main className="mx-auto w-full max-w-[1180px] px-4 pt-8 pb-24 sm:px-6">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
