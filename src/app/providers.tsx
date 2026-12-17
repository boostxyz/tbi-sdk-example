"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type State, WagmiProvider } from "wagmi";
import { VisitorCountryProvider } from "@/lib/region";
import { getWagmiConfig } from "@/lib/wagmi";

export function Providers({
  children,
  initialState,
  country,
}: {
  children: ReactNode;
  initialState: State | undefined;
  /** The visitor's country from the host's geolocation header (see `visitorCountry`). */
  country: string | null;
}) {
  const [config] = useState(() => getWagmiConfig());
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } }),
  );

  return (
    <WagmiProvider config={config} initialState={initialState}>
      <QueryClientProvider client={queryClient}>
        <VisitorCountryProvider country={country}>{children}</VisitorCountryProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
