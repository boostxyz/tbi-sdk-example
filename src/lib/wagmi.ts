import { cookieStorage, createConfig, createStorage, http } from "wagmi";
import { base, baseSepolia } from "wagmi/chains";
import { injected } from "wagmi/connectors";
import { appConfig } from "@/config";

export function getWagmiConfig() {
  return createConfig({
    chains: [base, baseSepolia],
    connectors: [injected()],
    ssr: true,
    storage: createStorage({ storage: cookieStorage }),
    transports: {
      [base.id]: http(appConfig.rpc[base.id]),
      [baseSepolia.id]: http(appConfig.rpc[baseSepolia.id]),
    },
  });
}

declare module "wagmi" {
  interface Register {
    config: ReturnType<typeof getWagmiConfig>;
  }
}
