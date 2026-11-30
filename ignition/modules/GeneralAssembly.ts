import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("GeneralAssemblyModule", (m) => {
  const owner = m.getAccount(0);
  const registry = m.contract("WhitelistRegistry", [owner]);
  const token = m.contract("TantiemeToken", [owner, registry]);
  const assembly = m.contract("GeneralAssembly", [
    owner,
    token,
    registry,
    "A_CONFIGURER",
    "A_CONFIGURER",
    "A_CONFIGURER",
  ]);

  m.call(token, "setVotingContract", [assembly]);
  m.call(registry, "transferOwnership", [assembly]);
  m.call(token, "transferOwnership", [assembly]);

  return { registry, token, assembly };
});
