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
    return { registry, token, assembly, syndic, owner1, owner2 };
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

  it("blocks token transfers to non-whitelisted addresses", async function () {
    const { token, assembly, owner1, owner2 } = await deployFixture();
    await assembly.write.registerCoproprietaire([owner1.account.address, 100n]);
    await assembly.write.distributeInitialTokens([owner1.account.address]);

    await assert.rejects(
      token.write.transfer([owner2.account.address, 100n], {
        account: owner1.account,
      }),
    );
  });

  it("only accepts voting deposits through the vote function", async function () {
    const { token, assembly, owner1 } = await deployFixture();
    await assembly.write.registerCoproprietaire([owner1.account.address, 100n]);
    await assembly.write.distributeInitialTokens([owner1.account.address]);

    await assert.rejects(
      token.write.transfer([assembly.address, 100n], {
        account: owner1.account,
      }),
    );
    assert.equal(await token.read.balanceOf([owner1.account.address]), 100n);
    assert.equal(await token.read.balanceOf([assembly.address]), 0n);
  });

  it("keeps coproprietaire roles tied to whitelist management", async function () {
    const { assembly, registry, owner1, owner2 } = await deployFixture();
    const coproprietaireRole = await assembly.read.COPROPRIETAIRE_ROLE();

    await assert.rejects(
      assembly.write.grantRole([coproprietaireRole, owner1.account.address]),
    );
    await assembly.write.registerCoproprietaire([owner1.account.address, 100n]);
    assert.equal(
      await assembly.read.hasCoproprietaire([owner1.account.address]),
      true,
    );
    await assert.rejects(
      assembly.write.revokeRole([coproprietaireRole, owner1.account.address]),
    );
    await assert.rejects(
      assembly.write.renounceRole(
        [coproprietaireRole, owner1.account.address],
        { account: owner1.account },
      ),
    );

    await assembly.write.removeCoproprietaire([owner1.account.address]);
    assert.equal(
      await assembly.read.hasCoproprietaire([owner1.account.address]),
      false,
    );
    assert.equal(
      await registry.read.isWhitelisted([owner2.account.address]),
      false,
    );
  });

  it("transfers ownership together with syndic administration", async function () {
    const { assembly, syndic, owner1 } = await deployFixture();
    const adminRole = await assembly.read.DEFAULT_ADMIN_ROLE();
    const syndicRole = await assembly.read.SYNDIC_ROLE();

    await assembly.write.transferOwnership([owner1.account.address], {
      account: syndic.account,
    });

    assert.equal(
      (await assembly.read.owner()).toLowerCase(),
      owner1.account.address.toLowerCase(),
    );
    assert.equal(await assembly.read.hasRole([adminRole, owner1.account.address]), true);
    assert.equal(await assembly.read.hasRole([syndicRole, owner1.account.address]), true);
    assert.equal(await assembly.read.hasRole([adminRole, syndic.account.address]), false);
    assert.equal(await assembly.read.hasRole([syndicRole, syndic.account.address]), false);

    await assert.rejects(
      assembly.write.createAssembly(
        ["AG-2027-01-15-01", BigInt(Date.UTC(2027, 0, 15) / 1000)],
        { account: syndic.account },
      ),
    );
    await assert.rejects(
      assembly.write.registerCoproprietaire(
        [syndic.account.address, 100n],
        { account: syndic.account },
      ),
    );
    await assert.rejects(
      assembly.write.distributeInitialTokens(
        [syndic.account.address],
        { account: syndic.account },
      ),
    );
    await assert.rejects(
      assembly.write.createResolution(
        [0n, "Ancienne administration", 50n],
        { account: syndic.account },
      ),
    );
    await assembly.write.createResolution(
      [0n, "Résolution du nouveau syndic", 50n],
      { account: owner1.account },
    );
    await assert.rejects(
      assembly.write.closeResolution(
        [0n, 0n],
        { account: syndic.account },
      ),
    );
    await assert.rejects(
      assembly.write.transferOwnership(
        [syndic.account.address],
        { account: syndic.account },
      ),
    );
    await assembly.write.createAssembly(
      ["AG-2027-01-15-01", BigInt(Date.UTC(2027, 0, 15) / 1000)],
      { account: owner1.account },
    );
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
