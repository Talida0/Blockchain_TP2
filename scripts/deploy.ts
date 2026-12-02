import hre from "hardhat";
import { writeFileSync } from "node:fs";

async function main() {
  const { viem } = hre;
  const [deployer] = await viem.getWalletClients();
  const chainId = hre.network.config.chainId ?? 31337;
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  const initialAssemblyDate = `${year}-${month}-${day}`;
  const initialAssemblyTimestamp = BigInt(
    Math.floor(Date.UTC(year, today.getMonth(), today.getDate()) / 1000),
  );

  const registry = await viem.deployContract("WhitelistRegistry", [deployer.account.address]);
  const token = await viem.deployContract("TantiemeToken", [
    deployer.account.address,
    registry.address,
  ]);
  const assembly = await viem.deployContract("GeneralAssembly", [
    deployer.account.address,
    token.address,
    registry.address,
    "DEMO-COP-001",
    "38 rue Molière, 94200 Ivry-sur-Seine",
    `AG-${initialAssemblyDate}-01`,
    initialAssemblyTimestamp,
  ]);

  await token.write.setVotingContract([assembly.address]);
  await registry.write.transferOwnership([assembly.address]);
  await token.write.transferOwnership([assembly.address]);

  console.log("WhitelistRegistry:", registry.address);
  console.log("TantiemeToken:", token.address);
  console.log("GeneralAssembly:", assembly.address);

  writeFileSync(
    "frontend/deployment.json",
    JSON.stringify(
      {
        chainId,
        whitelistRegistry: registry.address,
        tantiemeToken: token.address,
        generalAssembly: assembly.address,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
