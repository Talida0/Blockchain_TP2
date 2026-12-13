import assert from "node:assert/strict";
import { describe, it } from "mocha";
import hre from "hardhat";
import { toFunctionSelector } from "viem";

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

  async function deployWithOwners(tantiemes1 = 500n, tantiemes2 = 500n) {
    const context = await deployFixture();
    const { assembly, token, owner1, owner2 } = context;
    for (const [owner, tantiemes] of [[owner1, tantiemes1], [owner2, tantiemes2]] as const) {
      await assembly.write.registerCoproprietaire([owner.account.address, tantiemes]);
      await assembly.write.distributeInitialTokens([owner.account.address]);
      await token.write.approve([assembly.address, tantiemes], { account: owner.account });
    }
    return context;
  }

  async function outcomeFor(pour: bigint, contre: bigint, threshold: bigint) {
    const { assembly, owner1, owner2 } = await deployWithOwners(pour, contre);
    await assembly.write.createResolution([0n, "Résolution", threshold]);
    await assembly.write.vote([0n, 0n, 0, pour], { account: owner1.account });
    await assembly.write.vote([0n, 0n, 1, contre], { account: owner2.account });
    await assembly.write.closeResolution([0n, 0n]);
    return (await assembly.read.getResolution([0n, 0n]))[2];
  }

  it("never distributes tokens twice, even while they are locked in a vote", async function () {
    const { assembly, token, owner1 } = await deployWithOwners();
    const account = owner1.account.address;

    await assert.rejects(
      assembly.write.distributeInitialTokens([account]),
      /Jetons deja distribues/,
    );
    await assembly.write.createResolution([0n, "Résolution", 50n]);
    await assembly.write.vote([0n, 0n, 0, 500n], { account: owner1.account });
    assert.equal(await token.read.balanceOf([account]), 0n);
    await assert.rejects(
      assembly.write.distributeInitialTokens([account]),
      /Jetons deja distribues/,
    );

    await assembly.write.closeResolution([0n, 0n]);
    assert.equal(await token.read.balanceOf([account]), 500n);
    assert.equal(await token.read.totalSupply(), 1000n);
  });

  it("uses indivisible tokens so that one token equals one tantieme", async function () {
    const { token, registry, owner1 } = await deployWithOwners(600n, 400n);
    const account = owner1.account.address;
    assert.equal(await token.read.decimals(), 0);
    assert.equal(
      await token.read.balanceOf([account]),
      await registry.read.getTantiemes([account]),
    );
  });

  it("blocks transfers between coproprietaires", async function () {
    const { token, owner1, owner2 } = await deployWithOwners();
    await assert.rejects(
      token.write.transfer([owner2.account.address, 1n], { account: owner1.account }),
      /Transfert via contrat AG requis/,
    );
    await token.write.approve([owner2.account.address, 1n], { account: owner1.account });
    await assert.rejects(
      token.write.transferFrom([owner1.account.address, owner2.account.address, 1n], {
        account: owner2.account,
      }),
      /Transfert via contrat AG requis/,
    );
  });

  it("applies the approval threshold and rejects ties", async function () {
    assert.equal(await outcomeFor(500n, 500n, 50n), 2);
    assert.equal(await outcomeFor(501n, 499n, 50n), 1);
    assert.equal(await outcomeFor(660n, 340n, 67n), 2);
    assert.equal(await outcomeFor(670n, 330n, 67n), 1);
    assert.equal(await outcomeFor(999n, 1n, 100n), 2);

    const { assembly } = await deployFixture();
    for (const threshold of [0n, 49n, 101n]) {
      await assert.rejects(
        assembly.write.createResolution([0n, "Seuil", threshold]),
        /Seuil invalide/,
      );
    }
  });

  it("excludes abstentions from the majority and rejects a resolution without votes", async function () {
    const { assembly, owner1, owner2 } = await deployWithOwners(100n, 900n);
    await assembly.write.createResolution([0n, "Avec abstention", 100n]);
    await assembly.write.vote([0n, 0n, 0, 100n], { account: owner1.account });
    await assembly.write.vote([0n, 0n, 2, 900n], { account: owner2.account });
    await assembly.write.closeResolution([0n, 0n]);
    const resolution = await assembly.read.getResolution([0n, 0n]);
    assert.equal(resolution[2], 1);
    assert.equal(resolution[5], 900n);

    await assembly.write.createResolution([0n, "Sans vote", 50n]);
    await assembly.write.closeResolution([0n, 1n]);
    assert.equal((await assembly.read.getResolution([0n, 1n]))[2], 2);
  });

  it("rejects double votes, votes after closure and a second closure", async function () {
    const { assembly, owner1, owner2 } = await deployWithOwners();
    await assembly.write.createResolution([0n, "Résolution", 50n]);
    await assembly.write.vote([0n, 0n, 0, 200n], { account: owner1.account });
    await assert.rejects(
      assembly.write.vote([0n, 0n, 1, 300n], { account: owner1.account }),
      /Vote deja soumis/,
    );
    await assembly.write.closeResolution([0n, 0n]);
    await assert.rejects(
      assembly.write.vote([0n, 0n, 1, 500n], { account: owner2.account }),
      /Resolution cloturee/,
    );
    await assert.rejects(assembly.write.closeResolution([0n, 0n]), /Resolution deja cloturee/);
  });

  it("lets returned tokens be reused and keeps the vote readable after closure", async function () {
    const { assembly, token, owner1, owner2 } = await deployWithOwners();
    await assembly.write.createResolution([0n, "Première", 50n]);
    await assembly.write.createResolution([0n, "Deuxième", 50n]);
    await assembly.write.vote([0n, 0n, 1, 500n], { account: owner1.account });
    await assembly.write.closeResolution([0n, 0n]);

    assert.deepEqual(
      await assembly.read.getVote([0n, 0n, owner1.account.address]),
      [1, 500n],
    );
    assert.deepEqual(
      await assembly.read.getVote([0n, 0n, owner2.account.address]),
      [0, 0n],
    );

    await token.write.approve([assembly.address, 500n], { account: owner1.account });
    await assembly.write.vote([0n, 1n, 0, 500n], { account: owner1.account });
    await assembly.write.closeResolution([0n, 1n]);
    assert.equal((await assembly.read.getResolution([0n, 1n]))[2], 1);
    assert.equal(await token.read.balanceOf([owner1.account.address]), 500n);
  });

  it("burns the tokens of a removed coproprietaire, except during a vote", async function () {
    const { assembly, token, registry, owner1 } = await deployWithOwners();
    const account = owner1.account.address;
    await assembly.write.createResolution([0n, "Résolution", 50n]);
    await assembly.write.vote([0n, 0n, 0, 500n], { account: owner1.account });
    await assert.rejects(
      assembly.write.removeCoproprietaire([account]),
      /Jetons immobilises/,
    );
    await assembly.write.closeResolution([0n, 0n]);

    await assembly.write.removeCoproprietaire([account]);
    assert.equal(await registry.read.isWhitelisted([account]), false);
    assert.equal(await token.read.balanceOf([account]), 0n);
    assert.equal(await token.read.totalSupply(), 500n);

    await assembly.write.registerCoproprietaire([account, 300n]);
    await assembly.write.distributeInitialTokens([account]);
    assert.equal(await token.read.balanceOf([account]), 300n);
  });

  it("reserves voting to registered coproprietaires and closing to the syndic", async function () {
    const { assembly, syndic, owner1 } = await deployWithOwners();
    await assembly.write.createResolution([0n, "Résolution", 50n]);
    await assert.rejects(
      assembly.write.vote([0n, 0n, 0, 1n], { account: syndic.account }),
      /AccessControlUnauthorizedAccount/,
    );
    await assert.rejects(
      assembly.write.closeResolution([0n, 0n], { account: owner1.account }),
      /AccessControlUnauthorizedAccount/,
    );
  });

  it("blocks reentrancy while tokens are being returned", async function () {
    const [syndic, owner1] = await viem.getWalletClients();
    const registry = await viem.deployContract("WhitelistRegistry", [syndic.account.address]);
    const evilToken = await viem.deployContract("ReentrantToken");
    const assembly = await viem.deployContract("GeneralAssembly", [
      syndic.account.address,
      evilToken.address,
      registry.address,
      "RCS-COP-123",
      "12 rue des Lilas, 75000 Paris",
      "AG-2026-01-01",
      1n,
    ]);
    await registry.write.transferOwnership([assembly.address]);
    await assembly.write.registerCoproprietaire([owner1.account.address, 100n]);
    await assembly.write.distributeInitialTokens([owner1.account.address]);
    await assembly.write.createResolution([0n, "Résolution clôturée", 50n]);
    await assembly.write.createResolution([0n, "Résolution attaquée", 50n]);
    await evilToken.write.approve([assembly.address, 100n], { account: owner1.account });
    await assembly.write.vote([0n, 0n, 0, 100n], { account: owner1.account });

    // Pire cas : le jeton malveillant a le rôle syndic et vise une autre résolution
    // encore ouverte. Seul nonReentrant peut alors arrêter l'appel.
    await assembly.write.grantRole([await assembly.read.SYNDIC_ROLE(), evilToken.address]);
    await evilToken.write.arm([assembly.address, 1n]);
    await assembly.write.closeResolution([0n, 0n]);

    assert.equal(await evilToken.read.attempts(), 1n);
    assert.equal(await evilToken.read.attackSucceeded(), false);
    assert.equal(
      await evilToken.read.lastError(),
      toFunctionSelector("ReentrancyGuardReentrantCall()"),
    );
    const attacked = (await assembly.read.getResolution([0n, 1n])) as readonly unknown[];
    assert.equal(attacked[1], 0);
    assert.equal(await evilToken.read.balanceOf([owner1.account.address]), 100n);
  });

  it("does not let an account vote with someone else's tokens", async function () {
    const { assembly, token, owner1, owner2 } = await deployWithOwners(600n, 400n);
    await assembly.write.createResolution([0n, "Résolution", 50n]);
    await token.write.approve([owner2.account.address, 600n], { account: owner1.account });

    await assert.rejects(
      assembly.write.vote([0n, 0n, 0, 1000n], { account: owner2.account }),
      /Solde insuffisant/,
    );
    await assembly.write.vote([0n, 0n, 1, 400n], { account: owner2.account });
    assert.equal(await token.read.balanceOf([owner1.account.address]), 600n);
    await assembly.write.vote([0n, 0n, 0, 600n], { account: owner1.account });
  });
});
