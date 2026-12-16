import { cookieStorage, createConfig, createStorage } from "wagmi";
import { base, baseSepolia } from "wagmi/chains";
import { injected } from "wagmi/connectors";
import { rpcTransport } from "./rpc";

export function getWagmiConfig() {
  return createConfig({
    chains: [base, baseSepolia],
    connectors: [injected()],
    ssr: true,
    storage: createStorage({ storage: cookieStorage }),
    transports: {
      [base.id]: rpcTransport(base.id),
      [baseSepolia.id]: rpcTransport(baseSepolia.id),
    },
  });
}

declare module "wagmi" {
  interface Register {
    config: ReturnType<typeof getWagmiConfig>;
  }
}
