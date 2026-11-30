let assemblyAddress = "";
const assemblyAbi = [
  "function getPropertyInformation() view returns (string,string,string)",
  "function resolutionCount() view returns (uint)",
  "function getResolution(uint) view returns (string,uint8,uint8,uint,uint,uint,uint)",
  "function closeResolution(uint)",
  "function createResolution(string,uint)",
  "function registerCoproprietaire(address,uint)",
  "function distributeInitialTokens(address)",
  "function vote(uint,uint8,uint)",
  "function token() view returns (address)"
];
let signer, assembly, token;

async function connect() {
  if (!window.ethereum) throw new Error("Installez MetaMask");
  if (!assemblyAddress) {
    const response = await fetch(`deployment.json?cache=${Date.now()}`);
    if (!response.ok) throw new Error("Déploiement introuvable. Lancez le déploiement Hardhat.");
    const deployment = await response.json();
    assemblyAddress = deployment.generalAssembly || "";
  }
  if (!ethers.isAddress(assemblyAddress)) {
    throw new Error("Adresse GeneralAssembly non configurée. Lancez le déploiement Hardhat.");
  }

  const chainId = await window.ethereum.request({ method: "eth_chainId" });
  if (chainId.toLowerCase() !== "0x7a69") {
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: "0x7A69" }],
      });
    } catch (error) {
      if (error.code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId: "0x7A69",
            chainName: "Hardhat Local",
            nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
            rpcUrls: ["http://127.0.0.1:8545"],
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
    "function balanceOf(address) view returns (uint)",
    "function approve(address,uint) returns (bool)"
  ], signer);
  const account = await signer.getAddress();
  document.querySelector("#account").textContent = account;
  document.querySelector("#balance").textContent = (await token.balanceOf(account)).toString();
  await loadProperty();
  await loadResolutions();
}

async function loadProperty() {
  const info = await assembly.getPropertyInformation();
  document.querySelector("#registration").textContent = info[0];
  document.querySelector("#address").textContent = info[1];
  document.querySelector("#reference").textContent = info[2];
}

async function loadResolutions() {
  const count = Number(await assembly.resolutionCount());
  const container = document.querySelector("#resolution-list");
  container.innerHTML = "";
  for (let id = 0; id < count; id++) {
    const r = await assembly.getResolution(id);
    const isOpen = Number(r[1]) === 0; // 0 = En cours, 1 = Clôturée
    const status = ["En cours", "Clôturée"][r[1]];
    const outcome = ["En attente", "Approuvée", "Rejetée"][r[2]];
    const buttons = isOpen
      ? `<div class="choices">
           <button data-choice="0" data-id="${id}">Pour</button>
           <button data-choice="1" data-id="${id}">Contre</button>
           <button data-choice="2" data-id="${id}">Abstention</button>
           <button data-close="${id}">Clôturer</button>
         </div>`
      : `<p><em>Vote terminé : les jetons ont été restitués.</em></p>`;
    const element = document.createElement("div");
    element.className = "resolution";
    element.innerHTML = `<strong>${r[0]}</strong><p>${status} — ${outcome}</p>
      <p>Pour: ${r[3]} | Contre: ${r[4]} | Abstention: ${r[5]} | Seuil: ${r[6]}%</p>
      ${buttons}`;
    container.appendChild(element);
  }
}

document.querySelector("#connect").addEventListener("click", () => connect().catch(alert));
document.querySelector("#resolution-list").addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  try {
    if (button.dataset.choice !== undefined) {
      const id = Number(button.dataset.id);
      const account = await signer.getAddress();
      const amount = await token.balanceOf(account);
      await (await token.approve(assemblyAddress, amount)).wait();
      await (await assembly.vote(id, Number(button.dataset.choice), amount)).wait();
    } else {
      await (await assembly.closeResolution(Number(button.dataset.close))).wait();
    }
    await connect();
  } catch (error) { alert(error.shortMessage || error.message); }
});
document.querySelector("#register").addEventListener("click", async () => {
  try {
    await (await assembly.registerCoproprietaire(
      document.querySelector("#owner-address").value,
      document.querySelector("#owner-tantiemes").value
    )).wait();
  } catch (error) { alert(error.shortMessage || error.message); }
});
document.querySelector("#distribute").addEventListener("click", async () => {
  try {
    await (await assembly.distributeInitialTokens(document.querySelector("#owner-address").value)).wait();
  } catch (error) { alert(error.shortMessage || error.message); }
});
document.querySelector("#create").addEventListener("click", async () => {
  try {
    await (await assembly.createResolution(
      document.querySelector("#resolution-title").value,
      document.querySelector("#resolution-threshold").value
    )).wait();
    await loadResolutions();
  } catch (error) { alert(error.shortMessage || error.message); }
});
