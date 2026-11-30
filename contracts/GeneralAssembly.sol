// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./TantiemeToken.sol";
import "./WhitelistRegistry.sol";

/**
 * @title GeneralAssembly
 * @author Blockchain TP2
 * @notice Gère les copropriétaires, les résolutions et les votes d'une
 * Assemblée Générale de copropriété.
 * @dev Le syndic inscrit les copropriétaires, distribue leurs jetons
 * représentant les tantièmes et crée les résolutions soumises au vote.
 * Les copropriétaires déposent leurs jetons pour voter. À la clôture,
 * le résultat est calculé selon le seuil d'approbation défini et les
 * jetons déposés sont restitués.
 *
 * Le seuil est calculé sur les votes « pour » et « contre » ; les
 * abstentions sont comptabilisées séparément et exclues de ce calcul.
 *
 * Ce contrat permet de :
 * - Gérer les rôles du syndic et des copropriétaires.
 * - Conserver les informations de la copropriété et de l'assemblée.
 * - Créer et consulter les résolutions.
 * - Enregistrer les votes pondérés par le montant de jetons déposé.
 * - Clôturer les résolutions et restituer les jetons aux votants.
 */
contract GeneralAssembly is AccessControl, Ownable, ReentrancyGuard {
    bytes32 public constant SYNDIC_ROLE = keccak256("SYNDIC_ROLE");
    bytes32 public constant COPROPRIETAIRE_ROLE = keccak256("COPROPRIETAIRE_ROLE");

    enum Choice { Pour, Contre, Abstention }
    enum ResolutionStatus { EnCours, Cloturee }
    enum ResolutionOutcome { EnAttente, Approuvee, Rejetee }

    struct Resolution {
        string title;
        ResolutionStatus status;
        ResolutionOutcome outcome;
        uint256 totalPour;
        uint256 totalContre;
        uint256 totalAbstention;
        uint256 approbationThreshold;
    }

    TantiemeToken public immutable token;
    WhitelistRegistry public immutable registry;

    string public registrationNumber;
    string public propertyAddress;
    string public generalAssemblyReference;

    uint256 public resolutionCount;
    mapping(uint256 => Resolution) private resolutions;
    mapping(uint256 => mapping(address => Choice)) private votes;
    mapping(uint256 => mapping(address => uint256)) private lockedTokens;
    mapping(uint256 => address[]) private voters;
    mapping(address => bool) private hasCoproprietaireRole;

    event ResolutionCreated(uint256 indexed resolutionId, string title);
    event VoteSubmitted(uint256 indexed resolutionId, address indexed voter, Choice choice, uint256 amount);
    event ResolutionClosed(
        uint256 indexed resolutionId,
        ResolutionOutcome outcome,
        uint256 pour,
        uint256 contre,
        uint256 abstention
    );
    event TokensReturned(uint256 indexed resolutionId, address indexed voter, uint256 amount);
    event CoproprietaireRegistered(address indexed account, uint256 tantiemes);

    constructor(
        address owner_,
        TantiemeToken token_,
        WhitelistRegistry registry_,
        string memory registrationNumber_,
        string memory propertyAddress_,
        string memory generalAssemblyReference_
    ) Ownable(owner_) {
        require(address(token_) != address(0), "Token invalide");
        require(address(registry_) != address(0), "Registre invalide");

        token = token_;
        registry = registry_;
        registrationNumber = registrationNumber_;
        propertyAddress = propertyAddress_;
        generalAssemblyReference = generalAssemblyReference_;

        _grantRole(DEFAULT_ADMIN_ROLE, owner_);
        _grantRole(SYNDIC_ROLE, owner_);
        _setRoleAdmin(SYNDIC_ROLE, DEFAULT_ADMIN_ROLE);
        _setRoleAdmin(COPROPRIETAIRE_ROLE, SYNDIC_ROLE);
    }

    function registerCoproprietaire(address account, uint256 tantiemes)
        external
        onlyRole(SYNDIC_ROLE)
    {
        require(!registry.isWhitelisted(account), "Deja inscrit");
        registry.addCoproprietaire(account, tantiemes);
        _grantRole(COPROPRIETAIRE_ROLE, account);
        hasCoproprietaireRole[account] = true;
        emit CoproprietaireRegistered(account, tantiemes);
    }

    function distributeInitialTokens(address account)
        external
        onlyRole(SYNDIC_ROLE)
    {
        require(registry.isWhitelisted(account), "Non inscrit");
        require(balanceOf(account) == 0, "Jetons deja distribues");
        uint256 tantiemes = registry.getTantiemes(account);
        token.mint(account, tantiemes);
    }

    function removeCoproprietaire(address account)
        external
        onlyRole(SYNDIC_ROLE)
    {
        require(registry.isWhitelisted(account), "Non inscrit");
        require(balanceOf(account) == 0, "Jetons encore detenus");
        registry.removeCoproprietaire(account);
        _revokeRole(COPROPRIETAIRE_ROLE, account);
        hasCoproprietaireRole[account] = false;
    }

    function createResolution(string calldata title, uint256 approbationThreshold)
        external
        onlyRole(SYNDIC_ROLE)
        returns (uint256)
    {
        require(bytes(title).length > 0, "Titre requis");
        require(approbationThreshold > 0 && approbationThreshold <= 100, "Seuil invalide");

        uint256 resolutionId = resolutionCount++;
        resolutions[resolutionId] = Resolution({
            title: title,
            status: ResolutionStatus.EnCours,
            outcome: ResolutionOutcome.EnAttente,
            totalPour: 0,
            totalContre: 0,
            totalAbstention: 0,
            approbationThreshold: approbationThreshold
        });

        emit ResolutionCreated(resolutionId, title);
        return resolutionId;
    }

    function vote(uint256 resolutionId, Choice choice, uint256 amount)
        external
        onlyRole(COPROPRIETAIRE_ROLE)
        nonReentrant
    {
        Resolution storage resolution = resolutions[resolutionId];
        require(resolution.status == ResolutionStatus.EnCours, "Resolution cloturee");
        require(registry.isWhitelisted(msg.sender), "Non whitelist");
        require(amount > 0, "Montant requis");
        require(lockedTokens[resolutionId][msg.sender] == 0, "Vote deja soumis");
        require(token.balanceOf(msg.sender) >= amount, "Solde insuffisant");

        bool success = token.transferFrom(msg.sender, address(this), amount);
        require(success, "Depot echoue");

        lockedTokens[resolutionId][msg.sender] = amount;
        votes[resolutionId][msg.sender] = choice;
        voters[resolutionId].push(msg.sender);

        if (choice == Choice.Pour) resolution.totalPour += amount;
        else if (choice == Choice.Contre) resolution.totalContre += amount;
        else resolution.totalAbstention += amount;

        emit VoteSubmitted(resolutionId, msg.sender, choice, amount);
    }

    function closeResolution(uint256 resolutionId)
        external
        onlyRole(SYNDIC_ROLE)
        nonReentrant
    {
        Resolution storage resolution = resolutions[resolutionId];
        require(resolution.status == ResolutionStatus.EnCours, "Resolution deja cloturee");

        uint256 expressed = resolution.totalPour + resolution.totalContre;
        resolution.outcome = expressed > 0 &&
            resolution.totalPour * 100 >= expressed * resolution.approbationThreshold
            ? ResolutionOutcome.Approuvee
            : ResolutionOutcome.Rejetee;
        resolution.status = ResolutionStatus.Cloturee;

        address[] storage resolutionVoters = voters[resolutionId];
        for (uint256 i = 0; i < resolutionVoters.length; i++) {
            address voter = resolutionVoters[i];
            uint256 amount = lockedTokens[resolutionId][voter];
            if (amount > 0) {
                lockedTokens[resolutionId][voter] = 0;
                bool success = token.transfer(voter, amount);
                require(success, "Restitution echouee");
                emit TokensReturned(resolutionId, voter, amount);
            }
        }

        emit ResolutionClosed(
            resolutionId,
            resolution.outcome,
            resolution.totalPour,
            resolution.totalContre,
            resolution.totalAbstention
        );
    }

    function balanceOf(address account) public view returns (uint256) {
        return token.balanceOf(account);
    }

    function getResolution(uint256 resolutionId)
        external
        view
        returns (
            string memory title,
            ResolutionStatus status,
            ResolutionOutcome outcome,
            uint256 pour,
            uint256 contre,
            uint256 abstention,
            uint256 approbationThreshold
        )
    {
        Resolution storage resolution = resolutions[resolutionId];
        return (
            resolution.title,
            resolution.status,
            resolution.outcome,
            resolution.totalPour,
            resolution.totalContre,
            resolution.totalAbstention,
            resolution.approbationThreshold
        );
    }

    function getVote(uint256 resolutionId, address account)
        external
        view
        returns (Choice choice, uint256 amount)
    {
        return (votes[resolutionId][account], lockedTokens[resolutionId][account]);
    }

    function hasCoproprietaire(address account) external view returns (bool) {
        return hasCoproprietaireRole[account];
    }

    function getPropertyInformation()
        external
        view
        returns (string memory, string memory, string memory)
    {
        return (registrationNumber, propertyAddress, generalAssemblyReference);
    }
}
