/**
 * Production network chosen at the Phase 7 gate. Nothing in this repository is deployed.
 * Sepolia is still the only named test network, and it is not connected either.
 */
export const CONNECTED_NETWORK = { name: "sepolia", chainId: 11_155_111, deployed: false } as const;

export const PRODUCTION_NETWORK = {
  kind: "ethereum-l2",
  name: "op-mainnet",
  chainId: 10,
  deployed: false,
  custody: "customer-held",
} as const;

export const NETWORK_CRITERIA = ["fee", "finality", "data_availability", "customer_policy", "custody"] as const;
