import hre from "hardhat";

async function main() {
  const { viem } = hre;
  const [deployer] = await viem.getWalletClients();

  const registry = await viem.deployContract("WhitelistRegistry", [deployer.account.address]);
  const token = await viem.deployContract("TantiemeToken", [
    deployer.account.address,
    registry.address,
  ]);
  const assembly = await viem.deployContract("GeneralAssembly", [
    deployer.account.address,
    token.address,
    registry.address,
    "A_COMPLETER",
    "A_COMPLETER",
    "A_COMPLETER",
  ]);

  await token.write.setVotingContract([assembly.address]);
  await registry.write.transferOwnership([assembly.address]);
  await token.write.transferOwnership([assembly.address]);

  console.log("WhitelistRegistry:", registry.address);
  console.log("TantiemeToken:", token.address);
  console.log("GeneralAssembly:", assembly.address);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
