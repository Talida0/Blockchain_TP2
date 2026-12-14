let assemblyAddress = "";
let deploymentConfig = null;
let selectedAssemblyId = "";
let assemblyRecords = [];
let connectionPromise = null;
// Adresses inscrites pendant cette session, au cas où le RPC des événements
// aurait un bloc de retard sur celui de MetaMask.
const recentlyRegistered = new Set();
const supportedNetworks = {
  31337: {
    chainId: "0x7a69",
    chainName: "Hardhat Local",
    rpcUrl: "http://127.0.0.1:8545",
  },
  11155111: {
    chainId: "0xaa36a7",
    chainName: "Sepolia",
    rpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
    // La plupart des RPC publics limitent la lecture des anciens événements ;
    // celui-ci accepte toute la plage depuis le déploiement.
    logsRpcUrl: "https://sepolia.gateway.tenderly.co",
  },
};
const assemblyAbi = [
  "function getPropertyInformation() view returns (string,string,string)",
  "function owner() view returns (address)",
  "function DEFAULT_ADMIN_ROLE() view returns (bytes32)",
  "function SYNDIC_ROLE() view returns (bytes32)",
  "function hasRole(bytes32,address) view returns (bool)",
  "function grantRole(bytes32,address)",
  "function revokeRole(bytes32,address)",
  "function transferOwnership(address)",
  "function assemblyCount() view returns (uint256)",
  "function getAssembly(uint256) view returns (string,uint64,uint256)",
  "function resolutionCount(uint256) view returns (uint256)",
  "function getResolution(uint256,uint256) view returns (string,uint8,uint8,uint256,uint256,uint256,uint256)",
  "function getVote(uint256,uint256,address) view returns (uint8,uint256)",
  "function closeResolution(uint256,uint256)",
  "function createAssembly(string,uint64) returns (uint256)",
  "function createResolution(uint256,string,uint256) returns (uint256)",
  "function registerCoproprietaire(address,uint256)",
  "function removeCoproprietaire(address)",
  "function totalLockedTokens(address) view returns (uint256)",
  "function hasCoproprietaire(address) view returns (bool)",
  "function distributeInitialTokens(address)",
  "function vote(uint256,uint256,uint8,uint256)",
  "function token() view returns (address)",
  "function registry() view returns (address)",
  "event CoproprietaireRegistered(address indexed account, uint256 tantiemes)"
];
let signer, assembly, token, registry;

function connect() {
  if (connectionPromise) return connectionPromise;
  connectionPromise = connectWallet().finally(() => {
    connectionPromise = null;
  });
  return connectionPromise;
}

async function connectWallet() {
  if (!window.ethereum) throw new Error("Installez MetaMask");
  if (!deploymentConfig) {
    const response = await fetch(`deployment.json?cache=${Date.now()}`);
    if (!response.ok) throw new Error("Déploiement introuvable. Lancez le déploiement Hardhat.");
    deploymentConfig = await response.json();
    assemblyAddress = deploymentConfig.generalAssembly || "";
  }
  if (!ethers.isAddress(assemblyAddress)) {
    throw new Error("Adresse GeneralAssembly non configurée. Lancez le déploiement Hardhat.");
  }

  const targetChainId = Number(deploymentConfig.chainId ?? 31337);
  const targetNetwork = supportedNetworks[targetChainId];
  if (!targetNetwork) {
    throw new Error(`Réseau non pris en charge : Chain ID ${targetChainId}`);
  }
  const isLocalHost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  if (!isLocalHost && targetChainId === 31337) {
    throw new Error(
      "Le site public est encore configuré pour Hardhat Local. Déployez les contrats sur Sepolia avant de connecter MetaMask."
    );
  }

  const chainId = await window.ethereum.request({ method: "eth_chainId" });
  if (chainId.toLowerCase() !== targetNetwork.chainId) {
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: targetNetwork.chainId }],
      });
    } catch (error) {
      if (error.code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId: targetNetwork.chainId,
            chainName: targetNetwork.chainName,
            nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
            rpcUrls: [targetNetwork.rpcUrl],
          }],
        });
      } else {
        throw error;
      }
    }
  }

  const provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  signer = await provider.getSigner();
  assembly = new ethers.Contract(assemblyAddress, assemblyAbi, signer);
  const tokenAddress = await assembly.token();
  token = new ethers.Contract(tokenAddress, [
    "function balanceOf(address) view returns (uint256)",
    "function approve(address,uint256) returns (bool)"
  ], signer);
  registry = new ethers.Contract(await assembly.registry(), [
    "function getCoproprietaire(address) view returns (bool,uint256)"
  ], signer);
  const account = await signer.getAddress();
  document.querySelector("#account").textContent = account;
  document.querySelector("#balance").textContent = (await token.balanceOf(account)).toString();
  await loadProperty();
  await loadAssemblies();
  await loadCoproprietaires();
}

function connectionErrorMessage(error) {
  const detail = error?.shortMessage || error?.message || String(error);
  const code = error?.code ?? error?.error?.code ?? error?.info?.error?.code;
  if (code === -32002 || /already pending|-32002/i.test(detail)) {
    return "Une demande MetaMask est déjà en attente. Ouvrez MetaMask et acceptez ou annulez cette demande avant de réessayer.";
  }
  if (code === 4001 || /user rejected|user denied/i.test(detail)) {
    return "La demande de connexion a été refusée dans MetaMask.";
  }
  return detail;
}

async function loadProperty() {
  const info = await assembly.getPropertyInformation();
  document.querySelector("#registration").textContent = info[0];
  document.querySelector("#address").textContent = info[1];
  const ownerAddress = await assembly.owner();
  document.querySelector("#current-owner").textContent = ownerAddress;

  const account = await signer.getAddress();
  const [adminRole, syndicRole] = await Promise.all([
    assembly.DEFAULT_ADMIN_ROLE(),
    assembly.SYNDIC_ROLE(),
  ]);
  const [
    hasAdminAccess,
    hasSyndicAccess,
    ownerHasAdminRole,
    ownerHasSyndicRole,
  ] = await Promise.all([
    assembly.hasRole(adminRole, account),
    assembly.hasRole(syndicRole, account),
    assembly.hasRole(adminRole, ownerAddress),
    assembly.hasRole(syndicRole, ownerAddress),
  ]);
  const accountIsOwner = account.toLowerCase() === ownerAddress.toLowerCase();
  document.querySelector("#syndic-tools").hidden = !hasSyndicAccess;
  document.querySelector("#syndic-note").textContent = hasSyndicAccess
    ? "Votre compte dispose des droits du syndic."
    : accountIsOwner
      ? "Le propriétaire actuel n’a pas les rôles du syndic sur ce déploiement."
      : "Accès réservé au syndic actuellement désigné.";
  document.querySelector("#role-repair").hidden =
    !hasAdminAccess ||
    accountIsOwner ||
    (ownerHasAdminRole && ownerHasSyndicRole);
}

async function fetchRegistrationEvents() {
  const fromBlock = Number(deploymentConfig.deploymentBlock ?? 0);
  const chainId = Number(deploymentConfig.chainId ?? 31337);
  const { logsRpcUrl } = supportedNetworks[chainId];
  const filter = assembly.filters.CoproprietaireRegistered();

  if (logsRpcUrl) {
    try {
      const request = new ethers.FetchRequest(logsRpcUrl);
      request.timeout = 15000;
      const provider = new ethers.JsonRpcProvider(request, chainId, { staticNetwork: true });
      return await assembly.connect(provider).queryFilter(filter, fromBlock);
    } catch (error) {
      console.warn("RPC des événements indisponible, essai avec MetaMask.", error);
    }
  }
  return assembly.queryFilter(filter, fromBlock);
}

/// Un mapping Solidity ne se parcourt pas : les événements donnent toutes les
/// adresses inscrites un jour, y compris celles retirées depuis.
async function fetchKnownAddresses() {
  const events = await fetchRegistrationEvents();
  return [...new Set([
    ...events.map((event) => event.args.account),
    ...recentlyRegistered,
  ])];
}

async function loadCoproprietaires() {
  const container = document.querySelector("#owner-list");
  const summary = document.querySelector("#owner-count");
  try {
    const addresses = await fetchKnownAddresses();
    const records = await Promise.all(addresses.map(async (address) => {
      const [[registered, tantiemes], balance, locked] = await Promise.all([
        registry.getCoproprietaire(address),
        token.balanceOf(address),
        assembly.totalLockedTokens(address),
      ]);
      return { address, registered, tantiemes, balance, locked };
    }));
    const owners = records
      .filter((record) => record.registered)
      .sort((a, b) => (a.tantiemes < b.tantiemes ? 1 : a.tantiemes > b.tantiemes ? -1 : 0));
    renderCoproprietaires(owners, await signer.getAddress());
  } catch (error) {
    console.error(error);
    summary.textContent = "Liste indisponible";
    container.replaceChildren(createEmptyState(
      "Impossible de lire la liste",
      "Le réseau n’a pas répondu. Reconnectez votre portefeuille pour réessayer."
    ));
  }
}

function renderCoproprietaires(owners, account) {
  const container = document.querySelector("#owner-list");
  const total = owners.reduce((sum, owner) => sum + owner.tantiemes, 0n);
  const plural = owners.length > 1 ? "s" : "";
  document.querySelector("#owner-count").textContent =
    `${owners.length} copropriétaire${plural} · ${total} tantièmes`;

  if (owners.length === 0) {
    container.replaceChildren(createEmptyState(
      "Aucun copropriétaire inscrit",
      "Le syndic peut les inscrire depuis son espace."
    ));
    return;
  }

  const table = document.createElement("table");
  table.className = "owner-table";
  const headerRow = table.createTHead().insertRow();
  for (const label of ["Adresse", "Tantièmes", "Part", "Jetons"]) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    headerRow.appendChild(cell);
  }

  const body = table.createTBody();
  for (const owner of owners) {
    const row = body.insertRow();
    const addressCell = row.insertCell();
    addressCell.className = "owner-table-address";
    addressCell.textContent = owner.address;
    if (owner.address === account) {
      const badge = document.createElement("span");
      badge.className = "owner-badge";
      badge.textContent = "Vous";
      addressCell.appendChild(badge);
    }
    row.insertCell().textContent = owner.tantiemes.toString();
    const share = Number(owner.tantiemes * 10000n / total) / 100;
    row.insertCell().textContent = `${share.toLocaleString("fr-FR")} %`;
    row.insertCell().textContent =
      owner.locked > 0n
        ? `${owner.locked} déposés dans un vote`
        : owner.balance > 0n
          ? "Distribués"
          : "Non distribués";
  }
  container.replaceChildren(table);
}

function formatAssemblyDate(timestamp) {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Number(timestamp) * 1000));
}

function dateKey(timestamp) {
  return new Date(timestamp * 1000).toISOString().slice(0, 10);
}

function generateAssemblyReference(date) {
  const sameDayCount = assemblyRecords.filter(
    (meeting) => dateKey(meeting.date) === date
  ).length;
  return `AG-${date}-${String(sameDayCount + 1).padStart(2, "0")}`;
}

function updateAssemblyReference() {
  const date = document.querySelector("#assembly-date").value;
  document.querySelector("#assembly-reference").value =
    date ? generateAssemblyReference(date) : "";
}

async function loadAssemblies(selectLatest = false) {
  const count = Number(await assembly.assemblyCount());
  const history = document.querySelector("#assembly-history");
  history.replaceChildren();
  assemblyRecords = [];

  for (let id = 0; id < count; id++) {
    const [reference, date, resolutionCount] = await assembly.getAssembly(id);
    const dateTimestamp = Number(date);
    assemblyRecords.push({
      id,
      reference,
      date: dateTimestamp,
      resolutionCount: Number(resolutionCount),
    });
  }

  if (count === 0) {
    selectedAssemblyId = "";
    document.querySelector("#assembly-history-count").textContent = "0 assemblée";
    document.querySelector("#reference").textContent = "—";
    history.appendChild(createEmptyState(
      "Aucune assemblée enregistrée",
      "Le syndic doit créer la première assemblée générale."
    ));
    await loadResolutions();
    return;
  }

  if (
    selectLatest ||
    selectedAssemblyId === "" ||
    Number(selectedAssemblyId) >= count
  ) {
    selectedAssemblyId = (count - 1).toString();
  }

  const selectedMeeting = assemblyRecords.find(
    (meeting) => meeting.id.toString() === selectedAssemblyId
  );
  document.querySelector("#reference").textContent = selectedMeeting?.reference || "—";
  renderAssemblyHistory();
  await loadResolutions();
}

function renderAssemblyHistory() {
  const container = document.querySelector("#assembly-history");
  container.replaceChildren();
  document.querySelector("#assembly-history-count").textContent =
    `${assemblyRecords.length} assemblée${assemblyRecords.length > 1 ? "s" : ""} enregistrée${assemblyRecords.length > 1 ? "s" : ""}`;

  for (const meeting of assemblyRecords) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = `assembly-card${meeting.id.toString() === selectedAssemblyId ? " is-selected" : ""}`;
    card.dataset.assemblyId = meeting.id.toString();
    card.setAttribute(
      "aria-pressed",
      (meeting.id.toString() === selectedAssemblyId).toString()
    );

    const top = document.createElement("span");
    top.className = "assembly-card-top";

    const reference = document.createElement("strong");
    reference.className = "assembly-card-reference";
    reference.textContent = meeting.reference;

    const state = document.createElement("span");
    state.className = "assembly-card-state";
    state.textContent =
      meeting.id.toString() === selectedAssemblyId ? "Sélectionnée" : "Consulter";
    top.append(reference, state);

    const metadata = document.createElement("span");
    metadata.className = "assembly-card-meta";
    const resolutionLabel = meeting.resolutionCount > 1 ? "résolutions" : "résolution";
    metadata.textContent =
      `${formatAssemblyDate(meeting.date)} · ${meeting.resolutionCount} ${resolutionLabel}`;

    card.append(top, metadata);
    container.appendChild(card);
  }
}

function createVoteDetails(assemblyId, resolutionId) {
  const details = document.createElement("details");
  details.className = "vote-details";
  const summary = document.createElement("summary");
  summary.textContent = "Voir qui a voté quoi";
  const content = document.createElement("div");
  content.className = "vote-details-content";
  details.append(summary, content);

  // Les votes ne sont lus qu'à l'ouverture, pour limiter les appels au réseau.
  let loaded = false;
  details.addEventListener("toggle", async () => {
    if (!details.open || loaded) return;
    loaded = true;
    content.textContent = "Chargement des votes…";
    try {
      const account = await signer.getAddress();
      const addresses = await fetchKnownAddresses();
      const votes = await Promise.all(addresses.map(async (address) => {
        const [choice, amount] = await assembly.getVote(assemblyId, resolutionId, address);
        return { address, choice: Number(choice), amount };
      }));
      const ballots = votes
        .filter((vote) => vote.amount > 0n)
        .sort((a, b) => a.choice - b.choice || Number(b.amount - a.amount));
      content.replaceChildren(createVoteTable(ballots, account));
    } catch (error) {
      console.error(error);
      loaded = false;
      content.textContent = "Impossible de lire les votes. Refermez puis rouvrez pour réessayer.";
    }
  });
  return details;
}

function createVoteTable(ballots, account) {
  const table = document.createElement("table");
  table.className = "vote-table";
  const headerRow = table.createTHead().insertRow();
  for (const label of ["Copropriétaire", "Vote", "Tantièmes"]) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    headerRow.appendChild(cell);
  }
  const body = table.createTBody();
  for (const ballot of ballots) {
    const row = body.insertRow();
    const addressCell = row.insertCell();
    addressCell.className = "owner-table-address";
    addressCell.title = ballot.address;
    addressCell.textContent = `${ballot.address.slice(0, 6)}…${ballot.address.slice(-4)}`;
    if (ballot.address === account) {
      const badge = document.createElement("span");
      badge.className = "owner-badge";
      badge.textContent = "Vous";
      addressCell.appendChild(badge);
    }
    row.insertCell().textContent = ["Pour", "Contre", "Abstention"][ballot.choice];
    row.insertCell().textContent = ballot.amount.toString();
  }
  return table;
}

async function loadResolutions() {
  const container = document.querySelector("#resolution-list");
  container.replaceChildren();

  if (selectedAssemblyId === "") {
    container.appendChild(createEmptyState(
      "Aucune assemblée sélectionnée",
      "Le syndic doit d’abord créer une assemblée générale."
    ));
    return;
  }

  const count = Number(await assembly.resolutionCount(selectedAssemblyId));
  if (count === 0) {
    container.appendChild(createEmptyState(
      "Aucune résolution pour le moment",
      "Les nouvelles propositions apparaîtront ici."
    ));
    return;
  }

  const account = await signer.getAddress();
  const [hasCoproprietaireRole, availableBalance, lockedBalance, syndicRole] = await Promise.all([
    assembly.hasCoproprietaire(account),
    token.balanceOf(account),
    assembly.totalLockedTokens(account),
    assembly.SYNDIC_ROLE(),
  ]);
  const canVote = hasCoproprietaireRole && availableBalance > 0n;
  const canClose = await assembly.hasRole(syndicRole, account);

  for (let id = 0; id < count; id++) {
    const resolution = await assembly.getResolution(selectedAssemblyId, id);
    const statusIndex = Number(resolution[1]);
    const outcomeIndex = Number(resolution[2]);
    const isOpen = statusIndex === 0;
    const element = document.createElement("article");
    element.className = "resolution";

    const header = document.createElement("div");
    header.className = "resolution-header";

    const title = document.createElement("h3");
    title.className = "resolution-title";
    title.textContent = resolution[0];

    const status = document.createElement("span");
    status.className = `resolution-status${isOpen ? "" : " is-closed"}`;
    status.textContent = isOpen ? "En cours" : "Clôturée";
    header.append(title, status);

    const outcome = document.createElement("p");
    outcome.className = "resolution-outcome";
    outcome.textContent =
      `Résultat : ${["En attente", "Approuvée", "Rejetée"][outcomeIndex] ?? "Inconnu"}`;

    const votes = document.createElement("div");
    votes.className = "resolution-votes";
    for (const [label, amount] of [
      ["Pour", resolution[3]],
      ["Contre", resolution[4]],
      ["Abstention", resolution[5]],
    ]) {
      const total = document.createElement("div");
      total.className = "vote-total";

      const totalLabel = document.createElement("span");
      totalLabel.textContent = label;

      const totalAmount = document.createElement("strong");
      totalAmount.textContent = amount.toString();
      total.append(totalLabel, totalAmount);
      votes.appendChild(total);
    }

    const threshold = document.createElement("p");
    threshold.className = "resolution-threshold";
    const thresholdLabel = document.createElement("span");
    thresholdLabel.textContent = "Seuil d’approbation";
    const thresholdValue = document.createElement("strong");
    thresholdValue.textContent = `${resolution[6]} %`;
    threshold.append(thresholdLabel, thresholdValue);

    element.append(header, outcome, votes, threshold);

    const choices = document.createElement("div");
    choices.className = "choices";
    let note = "";

    if (!isOpen) {
      note = "Vote terminé : les jetons ont été restitués.";
    } else if (hasCoproprietaireRole) {
      const [votedChoice, votedAmount] = await assembly.getVote(
        selectedAssemblyId,
        id,
        account,
      );
      if (votedAmount > 0n) {
        const choiceLabel = ["Pour", "Contre", "Abstention"][Number(votedChoice)];
        note = `Votre vote est enregistré : ${choiceLabel} (${votedAmount} tantièmes). Vos jetons seront restitués à la clôture.`;
      } else if (canVote) {
        for (const [choice, label] of [[0, "Pour"], [1, "Contre"], [2, "Abstention"]]) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "choice-button";
          button.dataset.choice = choice.toString();
          button.dataset.id = id.toString();
          button.textContent = label;
          choices.appendChild(button);
        }
      } else if (lockedBalance > 0n) {
        note = "Vos jetons sont déposés sur une autre résolution en cours. Vous pourrez voter ici après sa clôture.";
      } else {
        note = "Le syndic ne vous a pas encore distribué vos jetons de vote.";
      }
    } else if (!canClose) {
      note = "Seuls les copropriétaires inscrits peuvent voter.";
    }

    if (isOpen && canClose) {
      const closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.className = "choice-button choice-button-close";
      closeButton.dataset.close = id.toString();
      closeButton.textContent = "Clôturer";
      choices.appendChild(closeButton);
    }

    if (note) {
      const noteElement = document.createElement("p");
      noteElement.className = "resolution-closed-note";
      noteElement.textContent = note;
      element.appendChild(noteElement);
    }
    if (choices.childElementCount > 0) element.appendChild(choices);
    if (resolution[3] + resolution[4] + resolution[5] > 0n) {
      element.appendChild(createVoteDetails(selectedAssemblyId, id));
    }

    container.appendChild(element);
  }
}

function createEmptyState(titleText, descriptionText) {
  const emptyState = document.createElement("div");
  emptyState.className = "empty-state";

  const icon = document.createElement("span");
  icon.className = "empty-state-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "AG";

  const title = document.createElement("strong");
  title.textContent = titleText;

  const description = document.createElement("p");
  description.textContent = descriptionText;
  emptyState.append(icon, title, description);
  return emptyState;
}

const connectButton = document.querySelector("#connect");
connectButton.addEventListener("click", async () => {
  connectButton.disabled = true;
  try {
    await connect();
  } catch (error) {
    alert(connectionErrorMessage(error));
  } finally {
    connectButton.disabled = false;
  }
});
document.querySelector("#assembly-history").addEventListener("click", async (event) => {
  const card = event.target.closest("[data-assembly-id]");
  if (!card) return;
  selectedAssemblyId = card.dataset.assemblyId;
  const selectedMeeting = assemblyRecords.find(
    (meeting) => meeting.id.toString() === selectedAssemblyId
  );
  document.querySelector("#reference").textContent = selectedMeeting?.reference || "—";
  renderAssemblyHistory();
  try {
    await loadResolutions();
  } catch (error) {
    alert(error.shortMessage || error.message);
  }
});

document.querySelector("#resolution-list").addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  try {
    if (button.dataset.choice !== undefined) {
      const id = Number(button.dataset.id);
      const account = await signer.getAddress();
      const amount = await token.balanceOf(account);
      await (await token.approve(assemblyAddress, amount)).wait();
      await (await assembly.vote(
        selectedAssemblyId,
        id,
        Number(button.dataset.choice),
        amount
      )).wait();
    } else {
      await (await assembly.closeResolution(selectedAssemblyId, Number(button.dataset.close))).wait();
    }
    await connect();
  } catch (error) {
    alert(error.shortMessage || error.message);
  }
});

document.querySelector("#register").addEventListener("click", async () => {
  try {
    const account = document.querySelector("#owner-address").value.trim();
    if (!ethers.isAddress(account)) {
      throw new Error("Saisissez une adresse Ethereum valide.");
    }
    await (await assembly.registerCoproprietaire(
      account,
      document.querySelector("#owner-tantiemes").value
    )).wait();
    recentlyRegistered.add(ethers.getAddress(account));
    await connect();
    alert("Copropriétaire inscrit. Vous pouvez maintenant distribuer ses jetons.");
  } catch (error) {
    alert(error.shortMessage || error.message);
  }
});

document.querySelector("#distribute").addEventListener("click", async () => {
  try {
    await (await assembly.distributeInitialTokens(
      document.querySelector("#owner-address").value
    )).wait();
    await connect();
    alert("Jetons distribués.");
  } catch (error) {
    alert(error.shortMessage || error.message);
  }
});

document.querySelector("#remove").addEventListener("click", async () => {
  try {
    const account = document.querySelector("#owner-address").value.trim();
    if (!ethers.isAddress(account)) {
      throw new Error("Saisissez une adresse Ethereum valide.");
    }
    if (!confirm(`Retirer ${account} de la liste blanche et détruire ses jetons ?`)) return;
    await (await assembly.removeCoproprietaire(account)).wait();
    await connect();
    alert("Copropriétaire retiré de la liste blanche.");
  } catch (error) {
    alert(error.shortMessage || error.message);
  }
});

document.querySelector("#create-assembly").addEventListener("click", async () => {
  try {
    const date = document.querySelector("#assembly-date").value;
    if (!date) {
      throw new Error("Choisissez une date pour l’assemblée.");
    }

    const timestamp = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(timestamp)) {
      throw new Error("La date de l’assemblée est invalide.");
    }

    const reference = generateAssemblyReference(date);
    document.querySelector("#assembly-reference").value = reference;
    await (await assembly.createAssembly(
      reference,
      BigInt(Math.floor(timestamp / 1000))
    )).wait();
    document.querySelector("#assembly-reference").value = "";
    document.querySelector("#assembly-date").value = "";
    await loadAssemblies(true);
  } catch (error) {
    alert(error.shortMessage || error.message);
  }
});

document.querySelector("#assembly-date").addEventListener("input", updateAssemblyReference);

document.querySelector("#create").addEventListener("click", async () => {
  try {
    if (selectedAssemblyId === "") {
      throw new Error("Sélectionnez une assemblée avant de créer une résolution.");
    }
    await (await assembly.createResolution(
      selectedAssemblyId,
      document.querySelector("#resolution-title").value,
      document.querySelector("#resolution-threshold").value
    )).wait();
    await loadResolutions();
  } catch (error) {
    alert(error.shortMessage || error.message);
  }
});

document.querySelector("#transfer-ownership").addEventListener("click", async () => {
  try {
    await connect();
    const newOwner = document.querySelector("#new-owner-address").value.trim();
    if (!ethers.isAddress(newOwner)) {
      throw new Error("Saisissez une adresse Ethereum valide.");
    }

    const previousOwner = await assembly.owner();
    if (newOwner.toLowerCase() === previousOwner.toLowerCase()) {
      throw new Error("Cette adresse est déjà propriétaire du contrat.");
    }

    await (await assembly.transferOwnership(newOwner)).wait();
    document.querySelector("#new-owner-address").value = "";
    await loadProperty();
    alert("Propriété transférée. Votre compte n’a plus les droits du syndic.");
  } catch (error) {
    alert(connectionErrorMessage(error));
  }
});

document.querySelector("#repair-syndic-roles").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await connect();
    const account = await signer.getAddress();
    const ownerAddress = await assembly.owner();
    if (account.toLowerCase() === ownerAddress.toLowerCase()) {
      throw new Error("Connectez l’ancien compte administrateur pour effectuer la synchronisation.");
    }

    const [adminRole, syndicRole] = await Promise.all([
      assembly.DEFAULT_ADMIN_ROLE(),
      assembly.SYNDIC_ROLE(),
    ]);
    if (!(await assembly.hasRole(adminRole, account))) {
      throw new Error("Ce compte n’a plus le rôle administrateur nécessaire.");
    }

    if (!(await assembly.hasRole(adminRole, ownerAddress))) {
      await (await assembly.grantRole(adminRole, ownerAddress)).wait();
    }
    if (!(await assembly.hasRole(syndicRole, ownerAddress))) {
      await (await assembly.grantRole(syndicRole, ownerAddress)).wait();
    }
    if (await assembly.hasRole(syndicRole, account)) {
      await (await assembly.revokeRole(syndicRole, account)).wait();
    }
    if (await assembly.hasRole(adminRole, account)) {
      await (await assembly.revokeRole(adminRole, account)).wait();
    }

    await loadProperty();
    alert("Droits synchronisés : le propriétaire actuel est maintenant le seul syndic.");
  } catch (error) {
    alert(connectionErrorMessage(error));
  } finally {
    button.disabled = false;
  }
});

if (window.ethereum?.on) {
  window.ethereum.on("accountsChanged", () => window.location.reload());
  window.ethereum.on("chainChanged", () => window.location.reload());
}
