// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/SafeCast.sol";
import "./TantiemeToken.sol";
import "./WhitelistRegistry.sol";

/**
 * @title GeneralAssembly
 * @author Blockchain TP2
 * @notice Moteur de vote : assemblées, résolutions, dépôt des jetons lors du
 * vote et restitution automatique à la clôture.
 * @dev Ce contrat est propriétaire du registre et seul habilité à déplacer les
 * jetons. Pour un copropriétaire ayant reçu ses jetons, la somme de son solde
 * et de ses jetons verrouillés est donc toujours égale à ses tantièmes.
 */
contract GeneralAssembly is AccessControl, Ownable, ReentrancyGuard {
    bytes32 public constant SYNDIC_ROLE = keccak256("SYNDIC_ROLE");
    bytes32 public constant COPROPRIETAIRE_ROLE = keccak256("COPROPRIETAIRE_ROLE");

    enum Choice { Pour, Contre, Abstention }
    enum ResolutionStatus { EnCours, Cloturee }
    enum ResolutionOutcome { EnAttente, Approuvee, Rejetee }

    struct Assembly {
        string assemblyReference;
        uint64 date;
        uint256 resolutionCount;
        bool exists;
    }

    struct Resolution {
        string title;
        // Les champs suivants partagent un seul emplacement de stockage.
        uint64 totalPour;
        uint64 totalContre;
        uint64 totalAbstention;
        uint8 approbationThreshold;
        ResolutionStatus status;
        ResolutionOutcome outcome;
    }

    /// @dev Un bulletin tient dans un seul emplacement de stockage (29 octets),
    /// ce qui limite le coût du vote et de la boucle de restitution.
    struct Ballot {
        address voter;
        uint64 amount;
        Choice choice;
    }

    TantiemeToken public immutable token;
    WhitelistRegistry public immutable registry;

    string public registrationNumber;
    string public propertyAddress;
    string public generalAssemblyReference;

    uint256 public assemblyCount;
    mapping(uint256 => Assembly) private assemblies;
    mapping(bytes32 => bool) private usedAssemblyReferences;
    mapping(uint256 => mapping(uint256 => Resolution)) private resolutions;
    mapping(uint256 => mapping(uint256 => Ballot[])) private ballots;
    /// @dev Position du bulletin dans `ballots`, plus un. Zéro : pas encore voté.
    mapping(uint256 => mapping(uint256 => mapping(address => uint256))) private ballotPositions;
    mapping(address => uint256) public totalLockedTokens;

    event AssemblyCreated(uint256 indexed assemblyId, string assemblyReference_, uint64 date);
    event ResolutionCreated(uint256 indexed assemblyId, uint256 indexed resolutionId, string title);
    event VoteSubmitted(
        uint256 indexed assemblyId,
        uint256 indexed resolutionId,
        address indexed voter,
        Choice choice,
        uint256 amount
    );
    event ResolutionClosed(
        uint256 indexed assemblyId,
        uint256 indexed resolutionId,
        ResolutionOutcome outcome,
        uint256 pour,
        uint256 contre,
        uint256 abstention
    );
    event TokensReturned(
        uint256 indexed assemblyId,
        uint256 indexed resolutionId,
        address indexed voter,
        uint256 amount
    );
    event CoproprietaireRegistered(address indexed account, uint256 tantiemes);
    event CoproprietaireRemoved(address indexed account);

    constructor(
        address owner_,
        TantiemeToken token_,
        WhitelistRegistry registry_,
        string memory registrationNumber_,
        string memory propertyAddress_,
        string memory generalAssemblyReference_,
        uint64 initialAssemblyDate_
    ) Ownable(owner_) {
        require(address(token_) != address(0), "Token invalide");
        require(address(registry_) != address(0), "Registre invalide");
        require(bytes(generalAssemblyReference_).length > 0, "Reference requise");
        require(initialAssemblyDate_ > 0, "Date invalide");

        token = token_;
        registry = registry_;
        registrationNumber = registrationNumber_;
        propertyAddress = propertyAddress_;
        generalAssemblyReference = generalAssemblyReference_;

        _grantRole(DEFAULT_ADMIN_ROLE, owner_);
        _grantRole(SYNDIC_ROLE, owner_);
        _setRoleAdmin(SYNDIC_ROLE, DEFAULT_ADMIN_ROLE);
        _setRoleAdmin(COPROPRIETAIRE_ROLE, SYNDIC_ROLE);

        assemblies[0] = Assembly({
            assemblyReference: generalAssemblyReference_,
            date: initialAssemblyDate_,
            resolutionCount: 0,
            exists: true
        });
        usedAssemblyReferences[keccak256(bytes(generalAssemblyReference_))] = true;
        assemblyCount = 1;
        emit AssemblyCreated(0, generalAssemblyReference_, initialAssemblyDate_);
    }

    function transferOwnership(address newOwner) public override onlyOwner {
        require(newOwner != address(0), "Nouveau syndic invalide");
        address previousOwner = owner();
        require(newOwner != previousOwner, "Deja proprietaire");

        _grantRole(DEFAULT_ADMIN_ROLE, newOwner);
        _grantRole(SYNDIC_ROLE, newOwner);
        _revokeRole(SYNDIC_ROLE, previousOwner);
        _revokeRole(DEFAULT_ADMIN_ROLE, previousOwner);
        _transferOwnership(newOwner);
    }

    function renounceOwnership() public override onlyOwner {
        address previousOwner = owner();
        _revokeRole(SYNDIC_ROLE, previousOwner);
        _revokeRole(DEFAULT_ADMIN_ROLE, previousOwner);
        _transferOwnership(address(0));
    }

    function grantRole(bytes32 role, address account) public override {
        require(role != COPROPRIETAIRE_ROLE, "Utilisez registerCoproprietaire");
        super.grantRole(role, account);
    }

    function revokeRole(bytes32 role, address account) public override {
        require(role != COPROPRIETAIRE_ROLE, "Utilisez removeCoproprietaire");
        super.revokeRole(role, account);
    }

    function renounceRole(bytes32 role, address callerConfirmation) public override {
        require(role != COPROPRIETAIRE_ROLE, "Utilisez removeCoproprietaire");
        super.renounceRole(role, callerConfirmation);
    }

    function createAssembly(string calldata reference_, uint64 date_)
        external
        onlyRole(SYNDIC_ROLE)
        returns (uint256)
    {
        require(bytes(reference_).length > 0, "Reference requise");
        require(date_ > 0, "Date invalide");
        bytes32 referenceHash = keccak256(bytes(reference_));
        require(!usedAssemblyReferences[referenceHash], "Reference deja utilisee");

        uint256 assemblyId = assemblyCount++;
        assemblies[assemblyId] = Assembly({
            assemblyReference: reference_,
            date: date_,
            resolutionCount: 0,
            exists: true
        });
        usedAssemblyReferences[referenceHash] = true;

        emit AssemblyCreated(assemblyId, reference_, date_);
        return assemblyId;
    }

    function getAssembly(uint256 assemblyId)
        external
        view
        returns (string memory reference_, uint64 date_, uint256 resolutionsCount)
    {
        Assembly storage meeting = assemblies[assemblyId];
        require(meeting.exists, "Assemblee invalide");
        return (meeting.assemblyReference, meeting.date, meeting.resolutionCount);
    }

    function resolutionCount(uint256 assemblyId) external view returns (uint256) {
        Assembly storage meeting = assemblies[assemblyId];
        require(meeting.exists, "Assemblee invalide");
        return meeting.resolutionCount;
    }

    function registerCoproprietaire(address account, uint256 tantiemes)
        external
        onlyRole(SYNDIC_ROLE)
    {
        require(!registry.isWhitelisted(account), "Deja inscrit");
        registry.addCoproprietaire(account, tantiemes);
        _grantRole(COPROPRIETAIRE_ROLE, account);
        emit CoproprietaireRegistered(account, tantiemes);
    }

    /// @notice Émet une seule fois les jetons d'un copropriétaire, à hauteur de ses tantièmes.
    function distributeInitialTokens(address account)
        external
        onlyRole(SYNDIC_ROLE)
    {
        require(registry.isWhitelisted(account), "Non inscrit");
        // Les jetons déposés pour un vote comptent aussi : sans cela, une seconde
        // émission serait possible pendant que le solde est à zéro.
        require(
            balanceOf(account) + totalLockedTokens[account] == 0,
            "Jetons deja distribues"
        );
        uint256 tantiemes = registry.getTantiemes(account);
        token.mint(account, tantiemes);
    }

    /// @notice Retire un copropriétaire (ex. vente du lot) et détruit ses jetons.
    /// @dev Impossible tant que des jetons sont déposés dans un vote en cours.
    function removeCoproprietaire(address account)
        external
        onlyRole(SYNDIC_ROLE)
    {
        require(registry.isWhitelisted(account), "Non inscrit");
        require(totalLockedTokens[account] == 0, "Jetons immobilises");
        uint256 balance = balanceOf(account);
        if (balance > 0) token.burn(account, balance);
        registry.removeCoproprietaire(account);
        _revokeRole(COPROPRIETAIRE_ROLE, account);
        emit CoproprietaireRemoved(account);
    }

    /// @param approbationThreshold Pourcentage des voix exprimées requis, de 50
    /// (majorité simple, une égalité est rejetée) à 100 (unanimité).
    function createResolution(uint256 assemblyId, string calldata title, uint256 approbationThreshold)
        external
        onlyRole(SYNDIC_ROLE)
        returns (uint256)
    {
        Assembly storage meeting = assemblies[assemblyId];
        require(meeting.exists, "Assemblee invalide");
        require(bytes(title).length > 0, "Titre requis");
        require(approbationThreshold >= 50 && approbationThreshold <= 100, "Seuil invalide");

        uint256 resolutionId = meeting.resolutionCount++;
        resolutions[assemblyId][resolutionId] = Resolution({
            title: title,
            totalPour: 0,
            totalContre: 0,
            totalAbstention: 0,
            approbationThreshold: uint8(approbationThreshold),
            status: ResolutionStatus.EnCours,
            outcome: ResolutionOutcome.EnAttente
        });

        emit ResolutionCreated(assemblyId, resolutionId, title);
        return resolutionId;
    }

    /// @notice Dépose `amount` jetons sur la résolution ; ils pèsent sur le choix exprimé.
    /// @dev Le copropriétaire doit d'abord appeler `approve` sur le jeton.
    function vote(uint256 assemblyId, uint256 resolutionId, Choice choice, uint256 amount)
        external
        onlyRole(COPROPRIETAIRE_ROLE)
        nonReentrant
    {
        Assembly storage meeting = assemblies[assemblyId];
        require(meeting.exists, "Assemblee invalide");
        require(resolutionId < meeting.resolutionCount, "Resolution invalide");
        Resolution storage resolution = resolutions[assemblyId][resolutionId];
        require(resolution.status == ResolutionStatus.EnCours, "Resolution cloturee");
        require(registry.isWhitelisted(msg.sender), "Non whitelist");
        require(amount > 0, "Montant requis");
        require(ballotPositions[assemblyId][resolutionId][msg.sender] == 0, "Vote deja soumis");
        require(token.balanceOf(msg.sender) >= amount, "Solde insuffisant");

        uint64 weight = SafeCast.toUint64(amount);
        Ballot[] storage resolutionBallots = ballots[assemblyId][resolutionId];
        resolutionBallots.push(Ballot({voter: msg.sender, amount: weight, choice: choice}));
        ballotPositions[assemblyId][resolutionId][msg.sender] = resolutionBallots.length;
        totalLockedTokens[msg.sender] += amount;

        if (choice == Choice.Pour) resolution.totalPour += weight;
        else if (choice == Choice.Contre) resolution.totalContre += weight;
        else resolution.totalAbstention += weight;

        bool success = token.transferFrom(msg.sender, address(this), amount);
        require(success, "Depot echoue");

        emit VoteSubmitted(assemblyId, resolutionId, msg.sender, choice, amount);
    }

    /// @notice Fige le résultat puis rend leurs jetons à tous les votants.
    /// @dev Le statut et le résultat sont écrits avant tout transfert, en
    /// complément de `nonReentrant`, pour empêcher une double restitution.
    function closeResolution(uint256 assemblyId, uint256 resolutionId)
        external
        onlyRole(SYNDIC_ROLE)
        nonReentrant
    {
        Assembly storage meeting = assemblies[assemblyId];
        require(meeting.exists, "Assemblee invalide");
        require(resolutionId < meeting.resolutionCount, "Resolution invalide");
        Resolution storage resolution = resolutions[assemblyId][resolutionId];
        require(resolution.status == ResolutionStatus.EnCours, "Resolution deja cloturee");

        uint256 pour = resolution.totalPour;
        uint256 contre = resolution.totalContre;
        resolution.outcome = pour > contre &&
            pour * 100 >= (pour + contre) * resolution.approbationThreshold
            ? ResolutionOutcome.Approuvee
            : ResolutionOutcome.Rejetee;
        resolution.status = ResolutionStatus.Cloturee;

        Ballot[] storage resolutionBallots = ballots[assemblyId][resolutionId];
        uint256 ballotCount = resolutionBallots.length;
        for (uint256 i = 0; i < ballotCount; i++) {
            Ballot memory ballot = resolutionBallots[i];
            totalLockedTokens[ballot.voter] -= ballot.amount;
            bool success = token.transfer(ballot.voter, ballot.amount);
            require(success, "Restitution echouee");
            emit TokensReturned(assemblyId, resolutionId, ballot.voter, ballot.amount);
        }

        emit ResolutionClosed(
            assemblyId,
            resolutionId,
            resolution.outcome,
            pour,
            contre,
            resolution.totalAbstention
        );
    }

    function balanceOf(address account) public view returns (uint256) {
        return token.balanceOf(account);
    }

    function getResolution(uint256 assemblyId, uint256 resolutionId)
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
        Assembly storage meeting = assemblies[assemblyId];
        require(meeting.exists, "Assemblee invalide");
        require(resolutionId < meeting.resolutionCount, "Resolution invalide");
        Resolution storage resolution = resolutions[assemblyId][resolutionId];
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

    /// @notice Choix et poids du vote d'un compte, consultables aussi après la clôture.
    /// @dev Un montant nul signifie que le compte n'a pas voté.
    function getVote(uint256 assemblyId, uint256 resolutionId, address account)
        external
        view
        returns (Choice choice, uint256 amount)
    {
        Assembly storage meeting = assemblies[assemblyId];
        require(meeting.exists, "Assemblee invalide");
        require(resolutionId < meeting.resolutionCount, "Resolution invalide");
        uint256 position = ballotPositions[assemblyId][resolutionId][account];
        if (position == 0) return (Choice.Pour, 0);
        Ballot memory ballot = ballots[assemblyId][resolutionId][position - 1];
        return (ballot.choice, ballot.amount);
    }

    function hasCoproprietaire(address account) external view returns (bool) {
        return hasRole(COPROPRIETAIRE_ROLE, account);
    }

    function getPropertyInformation()
        external
        view
        returns (string memory, string memory, string memory)
    {
        return (registrationNumber, propertyAddress, generalAssemblyReference);
    }
}
