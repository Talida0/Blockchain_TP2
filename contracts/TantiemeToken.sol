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

    function setVotingContract(address votingContract_) external onlyOwner {
        require(votingContract_ != address(0), "Contrat invalide");
        require(votingContract == address(0), "Deja configure");
        votingContract = votingContract_;
    }

    function mint(address account, uint256 amount) external {
        require(
            msg.sender == owner() || msg.sender == votingContract,
            "Seul l'administration peut distribuer"
        );
        require(registry.isWhitelisted(account), "Adresse non whitelist");
        require(amount == registry.getTantiemes(account), "Montant != tantiemes");
        _mint(account, amount);
    }

    function _update(address from, address to, uint256 amount) internal override {
        if (to == votingContract && from != address(0)) {
            require(msg.sender == votingContract, "Depot via vote requis");
        }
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
        super._update(from, to, amount);
    }
}
