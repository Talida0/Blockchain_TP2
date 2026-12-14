import hre from "hardhat";
import { writeFileSync } from "node:fs";

async function main() {
  const { viem } = hre;
  const [deployer] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const chainId = hre.network.config.chainId ?? 31337;
  // Sur un réseau public, on attend un bloc de plus pour que tous les nœuds RPC
  // connaissent la transaction précédente. Le nœud local ne mine qu'à la demande.
  const confirmations = chainId === 31337 ? 1 : 2;

  async function confirm(label: string, hash: `0x${string}`) {
    console.log(`${label} : en attente de validation...`);
    const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations });
    if (receipt.status !== "success") throw new Error(`${label} : transaction échouée (${hash})`);
  }

  console.log(`Déploiement sur ${hre.network.name} (chain ID ${chainId})`);
  console.log("Compte syndic :", deployer.account.address);
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  const initialAssemblyDate = `${year}-${month}-${day}`;
  const initialAssemblyTimestamp = BigInt(
    Math.floor(Date.UTC(year, today.getMonth(), today.getDate()) / 1000),
  );

  // Point de départ de la lecture des événements par l'interface.
  const deploymentBlock = Number(await publicClient.getBlockNumber());

  const registry = await viem.deployContract("WhitelistRegistry", [deployer.account.address], {
    confirmations,
  });
  const token = await viem.deployContract("TantiemeToken", [
    deployer.account.address,
    registry.address,
  ], { confirmations });
  const assembly = await viem.deployContract("GeneralAssembly", [
    deployer.account.address,
    token.address,
    registry.address,
    "DEMO-COP-001",
    "38 rue Molière, 94200 Ivry-sur-Seine",
    `AG-${initialAssemblyDate}-01`,
    initialAssemblyTimestamp,
  ], { confirmations });

  await confirm("Liaison du jeton", await token.write.setVotingContract([assembly.address]));
  await confirm("Transfert du registre", await registry.write.transferOwnership([assembly.address]));
  await confirm("Transfert du jeton", await token.write.transferOwnership([assembly.address]));

  console.log("WhitelistRegistry:", registry.address);
  console.log("TantiemeToken:", token.address);
  console.log("GeneralAssembly:", assembly.address);

  writeFileSync(
    "frontend/deployment.json",
    JSON.stringify(
      {
        chainId,
        deploymentBlock,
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
