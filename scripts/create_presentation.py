from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN

out = "Mini_Projet_Blockchain_AG.pptx"
prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)

slides = [
    ("Sujet", ["Gestion blockchain des Assemblées Générales de copropriété",
               "Jetons ERC-20 représentant les tantièmes",
               "Whitelist, rôles, vote pondéré, restitution"]),
    ("Équipe", ["Projet Mini-Projet Blockchain",
               "À compléter : noms et rôles des membres",
               "Syndic, développement, tests, présentation"]),
    ("Cas d’usage - Problématique", ["Émargement contestable",
                                      "Résultats difficiles à auditer",
                                      "Organisation administrative coûteuse",
                                      "Besoin d’un registre immuable"]),
    ("Cas d’usage - Parcours", ["1. Le syndic whitelist les copropriétaires",
                                "2. Les tantièmes sont distribués sous forme de jetons",
                                "3. Chaque copropriétaire approuve, refuse ou s’abstient",
                                "4. Les jetons sont restitués après clôture"]),
    ("Architecture applicative - Vue globale", ["MetaMask / Navigateur",
                                                "Interface web HTML/CSS/JavaScript",
                                                "Ethereum / réseau compatible EVM",
                                                "Smart contracts Hardhat"]),
    ("Architecture applicative - Flux", ["Syndic → inscription whitelist",
                                         "Syndic → création de résolution",
                                         "Copropriétaire → approbation ERC-20",
                                         "Smart contract → clôture, résultats, restitution"]),
    ("Conception du Smart Contract - Contrats", ["WhitelistRegistry : whitelist et tantièmes",
                                                  "TantiemeToken : ERC-20 avec contrôle des transferts",
                                                  "GeneralAssembly : résolutions et moteur de vote",
                                                  "Séparation des responsabilités"]),
    ("Conception du Smart Contract - Sécurité", ["Ownable : propriété",
                                                  "AccessControl : SYNDIC_ROLE et COPROPRIETAIRE_ROLE",
                                                  "Transfert de propriété synchronisé avec les rôles syndic",
                                                  "ReentrancyGuard : restitution protégée",
                                                  "Whitelist vérifiée sur mint et transfert"]),
    ("Infrastructure Blockchain", ["Développement local : Hardhat, chain ID 31337",
                                   "Démonstration publique : Sepolia, chain ID 11155111",
                                   "Contrats déployés et adresses dans deployment.json",
                                   "MetaMask signe les transactions"]),
    ("Infrastructure - Infrastructure de démo", ["Frontend statique : HTML, CSS, JavaScript et ethers.js",
                                                  "Hébergement : GitHub Pages",
                                                  "Déploiement : scripts/deploy.ts avec Hardhat et viem",
                                                  "Tests : inscription, vote, clôture et restitution"]),
    ("Budget opérationnel", ["GitHub Pages : hébergement gratuit pour le dépôt public",
                             "Démo Sepolia : ETH de test obtenu via un faucet",
                             "Transactions Sepolia : gas payé en ETH de test",
                             "Mainnet : frais de gas et audit à chiffrer avant production"]),
    ("Conclusion", ["Prototype de vote pondéré traçable",
                    "Jetons restitués à la clôture de la résolution",
                    "Résultats et événements vérifiables sur la blockchain",
                    "Démo MetaMask sur Sepolia ; aucun fonds réel"]),
]

navy = RGBColor(24, 39, 82)
blue = RGBColor(49, 72, 167)
gray = RGBColor(90, 100, 120)

for i, (title, bullets) in enumerate(slides, start=1):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    background = slide.background.fill
    background.solid()
    background.fore_color.rgb = RGBColor(246, 248, 252)

    bar = slide.shapes.add_shape(1, 0, 0, prs.slide_width, Inches(0.18))
    bar.fill.solid()
    bar.fill.fore_color.rgb = blue
    bar.line.fill.background()

    box = slide.shapes.add_textbox(Inches(0.7), Inches(0.55), Inches(12), Inches(0.8))
    p = box.text_frame.paragraphs[0]
    p.text = title
    p.font.size = Pt(28)
    p.font.bold = True
    p.font.color.rgb = navy

    body = slide.shapes.add_textbox(Inches(1.0), Inches(1.55), Inches(11.2), Inches(4.9))
    tf = body.text_frame
    tf.clear()
    for j, text in enumerate(bullets):
        p = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
        p.text = text
        p.level = 0
        p.font.size = Pt(21)
        p.font.color.rgb = gray
        p.space_after = Pt(16)
        p.text = "• " + p.text

    footer = slide.shapes.add_textbox(Inches(11.8), Inches(7.05), Inches(0.8), Inches(0.25))
    p = footer.text_frame.paragraphs[0]
    p.text = f"{i} / 12"
    p.font.size = Pt(10)
    p.font.color.rgb = gray
    p.alignment = PP_ALIGN.RIGHT

prs.save(out)
print(out)
