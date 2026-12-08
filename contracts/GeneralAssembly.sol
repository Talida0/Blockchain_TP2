// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./TantiemeToken.sol";
import "./WhitelistRegistry.sol";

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

    uint256 public assemblyCount;
    mapping(uint256 => Assembly) private assemblies;
    mapping(bytes32 => bool) private usedAssemblyReferences;
    mapping(uint256 => mapping(uint256 => Resolution)) private resolutions;
    mapping(uint256 => mapping(uint256 => mapping(address => Choice))) private votes;
    mapping(uint256 => mapping(uint256 => mapping(address => uint256))) private lockedTokens;
    mapping(uint256 => mapping(uint256 => address[])) private voters;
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
        require(totalLockedTokens[account] == 0, "Jetons immobilises");
        registry.removeCoproprietaire(account);
        _revokeRole(COPROPRIETAIRE_ROLE, account);
    }

    function createResolution(uint256 assemblyId, string calldata title, uint256 approbationThreshold)
        external
        onlyRole(SYNDIC_ROLE)
        returns (uint256)
    {
        Assembly storage meeting = assemblies[assemblyId];
        require(meeting.exists, "Assemblee invalide");
        require(bytes(title).length > 0, "Titre requis");
        require(approbationThreshold > 0 && approbationThreshold <= 100, "Seuil invalide");

        uint256 resolutionId = meeting.resolutionCount++;
        resolutions[assemblyId][resolutionId] = Resolution({
            title: title,
            status: ResolutionStatus.EnCours,
            outcome: ResolutionOutcome.EnAttente,
            totalPour: 0,
            totalContre: 0,
            totalAbstention: 0,
            approbationThreshold: approbationThreshold
        });

        emit ResolutionCreated(assemblyId, resolutionId, title);
        return resolutionId;
    }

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
        require(lockedTokens[assemblyId][resolutionId][msg.sender] == 0, "Vote deja soumis");
        require(token.balanceOf(msg.sender) >= amount, "Solde insuffisant");

        bool success = token.transferFrom(msg.sender, address(this), amount);
        require(success, "Depot echoue");

        lockedTokens[assemblyId][resolutionId][msg.sender] = amount;
        totalLockedTokens[msg.sender] += amount;
        votes[assemblyId][resolutionId][msg.sender] = choice;
        voters[assemblyId][resolutionId].push(msg.sender);

        if (choice == Choice.Pour) resolution.totalPour += amount;
        else if (choice == Choice.Contre) resolution.totalContre += amount;
        else resolution.totalAbstention += amount;

        emit VoteSubmitted(assemblyId, resolutionId, msg.sender, choice, amount);
    }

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

        uint256 expressed = resolution.totalPour + resolution.totalContre;
        resolution.outcome = expressed > 0 &&
            resolution.totalPour * 100 >= expressed * resolution.approbationThreshold
            ? ResolutionOutcome.Approuvee
            : ResolutionOutcome.Rejetee;
        resolution.status = ResolutionStatus.Cloturee;

        address[] storage resolutionVoters = voters[assemblyId][resolutionId];
        for (uint256 i = 0; i < resolutionVoters.length; i++) {
            address voter = resolutionVoters[i];
            uint256 amount = lockedTokens[assemblyId][resolutionId][voter];
            if (amount > 0) {
                lockedTokens[assemblyId][resolutionId][voter] = 0;
                totalLockedTokens[voter] -= amount;
                bool success = token.transfer(voter, amount);
                require(success, "Restitution echouee");
                emit TokensReturned(assemblyId, resolutionId, voter, amount);
            }
        }

        emit ResolutionClosed(
            assemblyId,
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

    function getVote(uint256 assemblyId, uint256 resolutionId, address account)
        external
        view
        returns (Choice choice, uint256 amount)
    {
        Assembly storage meeting = assemblies[assemblyId];
        require(meeting.exists, "Assemblee invalide");
        require(resolutionId < meeting.resolutionCount, "Resolution invalide");
        return (
            votes[assemblyId][resolutionId][account],
            lockedTokens[assemblyId][resolutionId][account]
        );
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
