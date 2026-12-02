import assert from "node:assert/strict";
import { describe, it } from "mocha";
import hre from "hardhat";

const { viem } = hre;

describe("GeneralAssembly", function () {
  async function deployFixture() {
    const [syndic, owner1, owner2] = await viem.getWalletClients();
    const initialAssemblyDate = BigInt(Date.UTC(2026, 0, 1) / 1000);
    const registry = await viem.deployContract("WhitelistRegistry", [syndic.account.address]);
    const token = await viem.deployContract("TantiemeToken", [
      syndic.account.address,
      registry.address,
    ]);
    const assembly = await viem.deployContract("GeneralAssembly", [
      syndic.account.address,
      token.address,
      registry.address,
      "RCS-COP-123",
      "12 rue des Lilas, 75000 Paris",
      "AG-2026-01-01",
      initialAssemblyDate,
    ]);

    await token.write.setVotingContract([assembly.address]);
    await registry.write.transferOwnership([assembly.address]);
    await token.write.transferOwnership([assembly.address]);
    return { registry, token, assembly, owner1, owner2 };
  }

  it("distributes tokens, records votes and restores the balances", async function () {
    const { registry, token, assembly, owner1, owner2 } = await deployFixture();

    await assembly.write.registerCoproprietaire([owner1.account.address, 600n]);
    await assembly.write.registerCoproprietaire([owner2.account.address, 400n]);
    await assembly.write.distributeInitialTokens([owner1.account.address]);
    await assembly.write.distributeInitialTokens([owner2.account.address]);

    assert.equal(await token.read.balanceOf([owner1.account.address]), 600n);
    assert.equal(await token.read.balanceOf([owner2.account.address]), 400n);
    assert.equal(await registry.read.isWhitelisted([owner1.account.address]), true);

    await assembly.write.createResolution([0n, "Travaux de ravalement", 50n]);

    await token.write.approve([assembly.address, 600n], { account: owner1.account });
    await token.write.approve([assembly.address, 400n], { account: owner2.account });
    await assembly.write.vote([0n, 0n, 0, 600n], { account: owner1.account });
    await assembly.write.vote([0n, 0n, 1, 400n], { account: owner2.account });
    await assembly.write.closeResolution([0n, 0n]);

    const resolution = await assembly.read.getResolution([0n, 0n]);
    assert.equal(resolution[1], 1);
    assert.equal(resolution[2], 1);
    assert.equal(resolution[3], 600n);
    assert.equal(resolution[4], 400n);
    assert.equal(await token.read.balanceOf([owner1.account.address]), 600n);
    assert.equal(await token.read.balanceOf([owner2.account.address]), 400n);
  });

  it("blocks minting for a non-whitelisted address", async function () {
    const { token, owner1 } = await deployFixture();
    await assert.rejects(token.write.mint([owner1.account.address, 100n]));
  });

  it("keeps assemblies and their resolutions separate", async function () {
    const { assembly, owner1, token } = await deployFixture();
    const meetingDate = BigInt(Math.floor(Date.UTC(2027, 0, 15) / 1000));
    const firstAssembly = await assembly.read.getAssembly([0n]);
    assert.equal(firstAssembly[0], "AG-2026-01-01");
    assert.equal(firstAssembly[1], BigInt(Date.UTC(2026, 0, 1) / 1000));

    await assembly.write.createAssembly(["COP-123-AG-2027-001", meetingDate]);
    assert.equal(await assembly.read.assemblyCount(), 2n);
    assert.equal(
      (await assembly.read.getAssembly([1n]))[0],
      "COP-123-AG-2027-001",
    );
    await assert.rejects(
      assembly.write.createAssembly(["AG-2026-01-01", meetingDate]),
    );

    await assembly.write.registerCoproprietaire([owner1.account.address, 600n]);
    await assembly.write.distributeInitialTokens([owner1.account.address]);
    await assembly.write.createResolution([0n, "Résolution de la première AG", 50n]);
    await assembly.write.createResolution([1n, "Résolution de la seconde AG", 50n]);

    await token.write.approve([assembly.address, 600n], { account: owner1.account });
    await assembly.write.vote([0n, 0n, 0, 250n], { account: owner1.account });
    await assembly.write.vote([1n, 0n, 1, 350n], { account: owner1.account });

    const firstResolution = await assembly.read.getResolution([0n, 0n]);
    const secondResolution = await assembly.read.getResolution([1n, 0n]);
    assert.equal(firstResolution[3], 250n);
    assert.equal(firstResolution[4], 0n);
    assert.equal(secondResolution[3], 0n);
    assert.equal(secondResolution[4], 350n);
  });
});
