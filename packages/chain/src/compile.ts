import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256, type Hex } from "viem";

const require = createRequire(import.meta.url);
const solc = require("solc") as { compile: (input: string) => string };

export type CompiledContract = {
  abi: readonly unknown[];
  bytecode: Hex;
  deployedBytecode: Hex;
  runtimeCodeHash: Hex;
};

let cached: CompiledContract | null = null;

export function compileProcessEvidence(): CompiledContract {
  if (cached) return cached;
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "ProcessEvidence.sol"), "utf8").replaceAll(
    "\r\n",
    "\n",
  );
  const compiled = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: { "ProcessEvidence.sol": { content: source } },
        settings: {
          optimizer: { enabled: false },
          evmVersion: "cancun",
          outputSelection: {
            "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] },
          },
        },
      }),
    ),
  ) as {
    errors?: { severity: string; formattedMessage: string }[];
    contracts: {
      "ProcessEvidence.sol": {
        ProcessEvidence: {
          abi: readonly unknown[];
          evm: { bytecode: { object: string }; deployedBytecode: { object: string } };
        };
      };
    };
  };
  const errors = (compiled.errors ?? []).filter((error) => error.severity === "error");
  if (errors.length > 0) throw new Error(errors.map((error) => error.formattedMessage).join("\n"));
  const contract = compiled.contracts["ProcessEvidence.sol"].ProcessEvidence;
  const deployedBytecode = `0x${contract.evm.deployedBytecode.object}` as Hex;
  cached = {
    abi: contract.abi,
    bytecode: `0x${contract.evm.bytecode.object}` as Hex,
    deployedBytecode,
    runtimeCodeHash: keccak256(deployedBytecode),
  };
  return cached;
}
