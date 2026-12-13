# Mini Projet Blockchain - AG de Copropriété

Projet Hardhat complet pour gérer plusieurs assemblées générales d'une même copropriété avec des jetons ERC-20 représentant les tantièmes.

## Architecture

- `WhitelistRegistry.sol` : registre whitelist et tantièmes.
- `TantiemeToken.sol` : ERC-20 que seul le moteur de vote peut émettre, déplacer ou détruire, uniquement vers des adresses de la whitelist. Le jeton n'a pas de décimales : 1 TANT = 1 tantième.
- `GeneralAssembly.sol` : informations de la copropriété, assemblées datées avec références uniques, résolutions par assemblée, votes, restitution des jetons et transfert coordonné du syndic.
- `frontend/` : interface MetaMask de démonstration.

## Règles de vote et limites

- Le résultat approuvé est calculé sur les tantièmes « Pour » et « Contre » ; les abstentions sont comptabilisées, mais exclues du dénominateur. Aucun quorum minimal n'est appliqué.
- Le seuil d'approbation va de 50 % (majorité simple) à 100 % (unanimité). En cas d'égalité, la résolution est rejetée.
- Chaque copropriétaire reçoit ses jetons une seule fois et ne peut pas les céder à un autre. Retirer un copropriétaire détruit ses jetons ; c'est aussi la démarche à suivre pour corriger des tantièmes, avant de le réinscrire.
- Les bulletins et les totaux sont regroupés dans des emplacements de stockage uniques pour réduire le gas. Le choix et le poids de chaque vote restent consultables après la clôture.
- Les jetons ne peuvent être déposés dans le contrat de vote que par `vote()`, ce qui évite les dépôts directs non associés à un scrutin.
- La clôture restitue les jetons en parcourant les copropriétaires ayant voté. Cette approche est adaptée à une démonstration de taille limitée ; un grand nombre de votants peut rendre la transaction coûteuse ou impossible à inclure dans un bloc.
- Le transfert de propriété du contrat principal met à jour simultanément le propriétaire et les rôles d'administration et de syndic.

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

Le script écrit les adresses déployées dans `frontend/deployment.json`. La première assemblée est créée lors du déploiement.
Les assemblées suivantes se créent depuis l'espace syndic en choisissant une date. La référence est générée au format `AG-AAAA-MM-JJ-01`; le suffixe augmente si plusieurs assemblées ont lieu le même jour.
Dans MetaMask, ajoutez le réseau local avec l'URL RPC `http://127.0.0.1:8545`, l'identifiant de chaîne `31337`
et la devise `ETH`. Pour effectuer les opérations réservées au syndic, utilisez le premier compte de test affiché
par Hardhat (clé privée de test locale uniquement).

Après une modification du smart contract, redéployez-le sur le nœud local : les anciennes adresses et données ne sont pas compatibles avec la nouvelle version.

Démarrez ensuite l'interface :

```powershell
npm run demo
```

## Déploiement partageable (Sepolia + GitHub Pages)

Le réseau local Hardhat n'est pas accessible depuis les autres ordinateurs. Pour partager les mêmes assemblées, déployez les contrats sur Sepolia et faites connecter les deux portefeuilles MetaMask à ce réseau.

1. Configurez localement `SEPOLIA_RPC_URL` et `SEPOLIA_PRIVATE_KEY` dans le terminal. Utilisez un portefeuille de test dédié, approvisionné en ETH Sepolia. Ne partagez jamais sa clé privée et ne la commitez pas.
2. Déployez les contrats :

   ```powershell
   npm run build
   npm run deploy -- --network sepolia
   ```

   Le script met à jour `frontend/deployment.json` avec les adresses des contrats et le Chain ID `11155111`. Ce fichier ne contient pas la clé privée.
3. Envoyez les changements de `main` sur GitHub. Le workflow `.github/workflows/deploy-pages.yml` publie le contenu de `frontend/`. Dans les paramètres du dépôt, réglez **Pages → Build and deployment → Source** sur **GitHub Actions**.
4. L'adresse du site sera `https://talida0.github.io/Blockchain_TP2/`. Connectez les deux portefeuilles MetaMask à Sepolia ; chacun aura besoin d'ETH Sepolia pour payer ses transactions.
