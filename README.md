# Mini Projet Blockchain - AG de Copropriété

Projet Hardhat complet pour gérer une assemblée générale de copropriété avec des jetons ERC-20 représentant les tantièmes.

## Architecture

- `WhitelistRegistry.sol` : registre whitelist et tantièmes.
- `TantiemeToken.sol` : ERC-20 non transférable hors whitelist et hors moteur de vote.
- `GeneralAssembly.sol` : rôles syndic/copropriétaire, résolutions, dépôts temporaires, clôture et restitution.
- `frontend/` : interface MetaMask de démonstration.

## Installation

```powershell
npm install
npm run build
npm test
```

## Déploiement local

Dans un premier terminal, démarrez le nœud local et laissez-le ouvert :

```powershell
npx hardhat node
```

Dans un second terminal, compilez puis déployez les contrats :

```powershell
npm run build
npm run deploy -- --network localhost
```

Copiez l'adresse `GeneralAssembly` affichée par le déploiement dans `frontend/app.js`, à la place de `A_CONFIGURER`.
Dans MetaMask, ajoutez le réseau local avec l'URL RPC `http://127.0.0.1:8545`, l'identifiant de chaîne `31337`
et la devise `ETH`. Pour effectuer les opérations réservées au syndic, utilisez le premier compte de test affiché
par Hardhat (clé privée de test locale uniquement).

Démarrez ensuite l'interface :

```powershell
npm run demo
```
