export { erc20Abi, erc4626Abi } from "viem";

/** The two YO vault views the example reads on top of ERC-4626. */
export const yoVaultAbi = [
  {
    type: "function",
    name: "pendingRedeemRequest",
    stateMutability: "view",
    inputs: [{ name: "user", type: "address" }],
    outputs: [
      { name: "assets", type: "uint256" },
      { name: "pendingShares", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "totalPendingAssets",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;
