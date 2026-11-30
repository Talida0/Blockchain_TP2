// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title WhitelistRegistry
 * @author Blockchain TP2
 * @notice Enregistre les copropriétaires autorisés et leurs tantièmes.
 * @dev Seul le propriétaire du contrat peut inscrire, retirer ou mettre
 * à jour les tantièmes d'un copropriétaire. Dans le déploiement prévu,
 * le propriétaire du registre est le contrat GeneralAssembly.
 *
 * Ce contrat permet de :
 * - Ajouter une adresse à la whitelist avec ses tantièmes.
 * - Retirer une adresse de la whitelist.
 * - Mettre à jour les tantièmes d'une adresse inscrite.
 * - Consulter le statut whitelist et les tantièmes d'une adresse.
 */
contract WhitelistRegistry is Ownable {
    struct Coproprietaire {
        bool whitelisted;
        uint256 tantiemes;
    }

    mapping(address => Coproprietaire) private coproprietaires;

    event CoproprietaireAdded(address indexed account, uint256 tantiemes);
    event CoproprietaireRemoved(address indexed account);
    event TantiemesUpdated(address indexed account, uint256 tantiemes);

    constructor(address owner_) Ownable(owner_) {}

    function addCoproprietaire(address account, uint256 tantiemes) external onlyOwner {
        require(account != address(0), "Adresse invalide");
        require(tantiemes > 0, "Tantiemes requis");
        require(!coproprietaires[account].whitelisted, "Deja inscrit");

        coproprietaires[account] = Coproprietaire(true, tantiemes);
        emit CoproprietaireAdded(account, tantiemes);
    }

    function removeCoproprietaire(address account) external onlyOwner {
        require(coproprietaires[account].whitelisted, "Non inscrit");
        delete coproprietaires[account];
        emit CoproprietaireRemoved(account);
    }

    function setTantiemes(address account, uint256 tantiemes) external onlyOwner {
        require(coproprietaires[account].whitelisted, "Non inscrit");
        require(tantiemes > 0, "Tantiemes requis");
        coproprietaires[account].tantiemes = tantiemes;
        emit TantiemesUpdated(account, tantiemes);
    }

    function isWhitelisted(address account) external view returns (bool) {
        return coproprietaires[account].whitelisted;
    }

    function getTantiemes(address account) external view returns (uint256) {
        return coproprietaires[account].tantiemes;
    }

    function getCoproprietaire(address account) external view returns (bool, uint256) {
        Coproprietaire memory value = coproprietaires[account];
        return (value.whitelisted, value.tantiemes);
    }
}
