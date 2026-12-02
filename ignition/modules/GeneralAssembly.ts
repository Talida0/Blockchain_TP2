import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("GeneralAssemblyModule", (m) => {
  const owner = m.getAccount(0);
  const initialAssemblyDate = "2026-11-30";
  const initialAssemblyTimestamp = BigInt(
    Date.parse(`${initialAssemblyDate}T00:00:00Z`) / 1000,
  );
  const registry = m.contract("WhitelistRegistry", [owner]);
  const token = m.contract("TantiemeToken", [owner, registry]);
  const assembly = m.contract("GeneralAssembly", [
    owner,
    token,
    registry,
    "DEMO-COP-001",
    "38 rue Molière, 94200 Ivry-sur-Seine",
    `AG-${initialAssemblyDate}-01`,
    initialAssemblyTimestamp,
  ]);

  m.call(token, "setVotingContract", [assembly]);
  m.call(registry, "transferOwnership", [assembly]);
  m.call(token, "transferOwnership", [assembly]);

  return { registry, token, assembly };
});
