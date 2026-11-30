import assert from "node:assert/strict";
import { describe, it } from "mocha";
import hre from "hardhat";

const { viem } = hre;

describe("GeneralAssembly", function () {
  async function deployFixture() {
    const [syndic, owner1, owner2] = await viem.getWalletClients();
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
      "AG-2026-01",
    ]);

    await token.write.setVotingContract([assembly.address]);
    await registry.write.transferOwnership([assembly.address]);
    await token.write.transferOwnership([assembly.address]);
    return { registry, token, assembly };
  }

  it("distributes tokens, records votes and restores the balances", async function () {
    const { registry, token, assembly } = await deployFixture();

    await assembly.write.registerCoproprietaire([owner1.account.address, 600n]);
    await assembly.write.registerCoproprietaire([owner2.account.address, 400n]);
    await assembly.write.distributeInitialTokens([owner1.account.address]);
    await assembly.write.distributeInitialTokens([owner2.account.address]);

    assert.equal(await token.read.balanceOf([owner1.account.address]), 600n);
    assert.equal(await token.read.balanceOf([owner2.account.address]), 400n);
    assert.equal(await registry.read.isWhitelisted([owner1.account.address]), true);

    await assembly.write.createResolution(["Travaux de ravalement", 50n]);

    await token.write.approve([assembly.address, 600n], { account: owner1.account });
    await token.write.approve([assembly.address, 400n], { account: owner2.account });
    await assembly.write.vote([0n, 0, 600n], { account: owner1.account });
    await assembly.write.vote([0n, 1, 400n], { account: owner2.account });
    await assembly.write.closeResolution([0n]);

    const resolution = await assembly.read.getResolution([0n]);
    assert.equal(resolution[1], 1);
    assert.equal(resolution[2], 1);
    assert.equal(resolution[3], 600n);
    assert.equal(resolution[4], 400n);
    assert.equal(await token.read.balanceOf([owner1.account.address]), 600n);
    assert.equal(await token.read.balanceOf([owner2.account.address]), 400n);
  });

  it("blocks minting for a non-whitelisted address", async function () {
    const { token } = await deployFixture();
    await assert.rejects(token.write.mint([owner1.account.address, 100n]));
  });
});
