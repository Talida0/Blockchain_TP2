// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title WhitelistRegistry
 * @author Blockchain TP2
 * @notice Enregistre les copropriétaires autorisés et leurs tantièmes.
 * @dev Seul le propriétaire du contrat peut inscrire ou retirer un
 * copropriétaire. Dans le déploiement prévu, le propriétaire du registre est
 * le contrat GeneralAssembly. Pour corriger des tantièmes, on retire puis on
 * réinscrit le copropriétaire, afin que ses jetons restent toujours alignés.
 *
 * Ce contrat permet de :
 * - Ajouter une adresse à la whitelist avec ses tantièmes.
 * - Retirer une adresse de la whitelist.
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

    constructor(address owner_) Ownable(owner_) {}

    function addCoproprietaire(address account, uint256 tantiemes) external onlyOwner {
        require(account != address(0), "Adresse invalide");
        require(tantiemes > 0, "Tantiemes requis");
        require(tantiemes <= type(uint64).max, "Tantiemes trop eleves");
        require(!coproprietaires[account].whitelisted, "Deja inscrit");

        coproprietaires[account] = Coproprietaire(true, tantiemes);
        emit CoproprietaireAdded(account, tantiemes);
    }

    function removeCoproprietaire(address account) external onlyOwner {
        require(coproprietaires[account].whitelisted, "Non inscrit");
        delete coproprietaires[account];
        emit CoproprietaireRemoved(account);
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
