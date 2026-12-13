// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "./WhitelistRegistry.sol";

/**
 * @title TantiemeToken
 * @author Blockchain TP2
 * @notice Ce Smart Contract permet de créer et gérer les tokens ERC-20
 * représentant les tantièmes des copropriétaires.
 * @dev Chaque token TANT représente exactement un tantième de copropriété.
 * Le contrat utilise la bibliothèque OpenZeppelin ERC20.
 *
 * Il permet de :
 * - Créer les tokens correspondant aux tantièmes de chaque copropriétaire.
 * - Distribuer les tokens uniquement aux copropriétaires autorisés.
 * - Vérifier que les transferts respectent les règles de la whitelist.
 * - Autoriser le contrat de vote à recevoir temporairement les tokens
 *   pendant une Assemblée Générale.
 *
 * Les tokens déposés dans le contrat de vote pourront être restitués
 * aux copropriétaires après la clôture des résolutions.
 */
contract TantiemeToken is ERC20, Ownable {
    WhitelistRegistry public immutable registry;
    address public votingContract;

    constructor(address owner_, WhitelistRegistry registry_)
        ERC20("Jeton Tantieme Copropriete", "TANT")
        Ownable(owner_)
    {
        require(address(registry_) != address(0), "Registre invalide");
        registry = registry_;
    }

    /// @notice Un jeton est indivisible : 1 TANT = 1 tantième.
    /// @dev ERC20 utilise 18 décimales par défaut ; sans cette redéfinition, un
    /// portefeuille afficherait 600 tantièmes comme 0,0000000000000006 TANT.
    function decimals() public pure override returns (uint8) {
        return 0;
    }

    function setVotingContract(address votingContract_) external onlyOwner {
        require(votingContract_ != address(0), "Contrat invalide");
        require(votingContract == address(0), "Deja configure");
        votingContract = votingContract_;
    }

    modifier onlyVotingContract() {
        require(msg.sender == votingContract, "Reserve au contrat AG");
        _;
    }

    function mint(address account, uint256 amount) external onlyVotingContract {
        require(registry.isWhitelisted(account), "Adresse non whitelist");
        require(amount == registry.getTantiemes(account), "Montant != tantiemes");
        _mint(account, amount);
    }

    /// @notice Détruit les jetons d'un copropriétaire retiré de la whitelist.
    function burn(address account, uint256 amount) external onlyVotingContract {
        _burn(account, amount);
    }

    /// @dev Aucun jeton ne peut rejoindre une adresse hors whitelist. De plus, seul
    /// le contrat de vote déplace les jetons (émission, dépôt, restitution,
    /// destruction) : deux copropriétaires ne peuvent pas s'en échanger, ce qui
    /// romprait l'association stricte entre une adresse et ses tantièmes.
    function _update(address from, address to, uint256 amount) internal override {
        if (from != address(0)) {
            require(
                registry.isWhitelisted(from) || from == votingContract,
                "Source non autorisee"
            );
        }
        if (to != address(0)) {
            require(
                registry.isWhitelisted(to) || to == votingContract,
                "Destinataire non autorise"
            );
        }
        require(msg.sender == votingContract, "Transfert via contrat AG requis");
        super._update(from, to, amount);
    }
}
