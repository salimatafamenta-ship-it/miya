// Portail de tiers payant ENTIÈREMENT FICTIF pour le banc du robot : aucune donnée réelle, aucun nom de
// mutuelle existante. Sert à mesurer, sans appel à l'IA, ce que le robot lit à chaque étape (taille des pages)
// et, plus tard (avec accord), à comparer les modèles sur un parcours identique et reproductible.
import { createServer, type Server } from "node:http";

const MENU = ["Accueil", "Bénéficiaires", "Demandes", "Factures", "Paiements", "Rejets", "Messagerie", "Documents",
  "Tarifs", "Réseau", "Conventions", "Statistiques", "Paramètres", "Aide", "Contact", "Déconnexion"];
const PIED = ["Mentions légales", "Accessibilité", "Plan du site", "Cookies", "Conditions d'utilisation", "Nous contacter"];

function gabarit(titre: string, corps: string) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${titre} — Portail Essai (fictif)</title>
<style>body{font-family:sans-serif;margin:0}header,footer{background:#eef;padding:8px}nav a{margin-right:10px}main{padding:16px}
label{display:block;margin:6px 0}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px}</style></head>
<body><header><strong>Portail Essai — tiers payant optique (site fictif de test)</strong>
<nav>${MENU.map((m) => `<a href="#${m}">${m}</a>`).join("")}</nav></header>
<main><h1>${titre}</h1>${corps}</main>
<footer>${PIED.map((m) => `<a href="#${m}">${m}</a>`).join(" · ")}</footer></body></html>`;
}

const champ = (nom: string, libelle: string, type = "text") => `<label>${libelle} <input name="${nom}" type="${type}"></label>`;

export const PAGES: Record<string, string> = {
  "/": gabarit("Connexion professionnelle", `<form action="/recherche">
${champ("identifiant", "Identifiant")}${champ("mot_de_passe", "Mot de passe", "password")}
<button>Se connecter</button></form><p><a href="#oubli">Mot de passe oublié</a></p>`),
  "/recherche": gabarit("Rechercher un bénéficiaire", `<form action="/beneficiaire">
${champ("numero_adherent", "Numéro d'adhérent")}${champ("nom", "Nom")}${champ("prenom", "Prénom")}${champ("naissance", "Date de naissance", "date")}
<button>Rechercher</button></form>`),
  "/beneficiaire": gabarit("Bénéficiaire", `<table><tr><th>Nom</th><td>TEST Client</td></tr><tr><th>Adhérent</th><td>0000-ESSAI</td></tr>
<tr><th>Contrat</th><td>Formule Essai 2 (fictive)</td></tr><tr><th>Droits</th><td>Ouverts</td></tr></table>
<h2>Historique</h2><table><tr><th>Date</th><th>Objet</th><th>Statut</th></tr>
${Array.from({ length: 8 }, (_, i) => `<tr><td>0${i + 1}/01/2026</td><td>Demande n° ESSAI-${100 + i}</td><td>${i % 3 ? "Accordée" : "Refusée"}</td></tr>`).join("")}</table>
<p><a href="/demande">Nouvelle demande de prise en charge</a></p>`),
  "/demande": gabarit("Demande de prise en charge — équipement optique", `<form action="/recapitulatif">
<label>Type d'équipement <select name="type"><option>Unifocal</option><option>Progressif</option><option>Mi-distance</option></select></label>
${champ("date_ordonnance", "Date de l'ordonnance", "date")}${champ("prescripteur", "Prescripteur (RPPS)")}
${champ("od_sphere", "OD sphère")}${champ("od_cylindre", "OD cylindre")}${champ("od_axe", "OD axe")}${champ("od_addition", "OD addition")}
${champ("og_sphere", "OG sphère")}${champ("og_cylindre", "OG cylindre")}${champ("og_axe", "OG axe")}${champ("og_addition", "OG addition")}
${champ("monture", "Prix monture")}${champ("verres", "Prix verres")}${champ("total", "Total TTC")}
<button>Vérifier la demande</button></form>`),
  "/recapitulatif": gabarit("Récapitulatif avant envoi", `<p>Vérifiez les informations avant l'envoi définitif.</p>
<table>${["Type", "Ordonnance", "Prescripteur", "OD", "OG", "Monture", "Verres", "Total"].map((k) => `<tr><th>${k}</th><td>(valeur saisie)</td></tr>`).join("")}</table>
<form action="/confirmation"><button>Envoyer la demande</button></form><p><a href="/demande">Modifier</a></p>`),
  "/confirmation": gabarit("Demande envoyée", `<p>Accord n° ESSAI-2026-0001 (fictif). Montant pris en charge : 300,00 €.</p>
<p><a href="/accord.txt" download>Télécharger l'accord (PDF)</a></p>`),
  "/accord.txt": "Accord fictif ESSAI-2026-0001 — document de test sans valeur.",
  // Écrans fictifs pour les garde-fous du robot (scripts/banc/robot.ts) : fenêtre de confirmation, cadre, verrier, logiciel
  "/fenetre": gabarit("Demande en cours", `<p>Demande n° ESSAI-BROUILLON (fictive).</p>
<div role="dialog" aria-label="Confirmation"><h2>Envoyer la demande de prise en charge ?</h2>
<p>Cette action est définitive.</p><button>Oui</button> <button>Annuler</button></div>`),
  "/cadre": gabarit("Espace professionnel", `<iframe src="/recapitulatif" title="Demande" width="900" height="520"></iframe>`),
  "/verrier": gabarit("Votre panier — Verrier Essai (fictif)", `<table><tr><th>Verre</th><td>Unifocal essai 1.5</td><td>2</td></tr></table>
<form action="/verrier-ok"><button>Valider la commande</button></form><p><a href="#catalogue">Continuer mes achats</a></p>`),
  "/verrier-ok": gabarit("Commande enregistrée", `<p>Votre commande n° CMD-ESSAI-0001 (fictive) a bien été enregistrée.</p>`),
  // Site ouvert en route sur une plateforme facturée par l'opticien : « Facturer » ne se clique jamais
  "/facturer": gabarit("Facture à transmettre", `<p>Facture n° ESSAI-FAC-0001 (fictive), 180,00 € à la charge de la plateforme.</p>
<button>Facturer</button> <a href="#liste">Liste des factures</a>`),
  "/logiciel": gabarit("Dossier client — Logiciel Essai (fictif)", `<form action="#"><label>Remarque <input name="remarque"></label>
<button type="button">Enregistrer</button> <button type="button">Télétransmettre la facture</button></form>`),
};

/** Sert le portail fictif en local (127.0.0.1, port libre). */
export function servir(): Promise<{ url: string; serveur: Server }> {
  const serveur = createServer((req, res) => {
    const chemin = (req.url ?? "/").split("?")[0];
    const page = PAGES[chemin];
    res.writeHead(page ? 200 : 404, { "content-type": chemin.endsWith(".txt") ? "text/plain; charset=utf-8" : "text/html; charset=utf-8" });
    res.end(page ?? "Introuvable");
  });
  return new Promise((ok) => serveur.listen(0, "127.0.0.1", () => {
    const a = serveur.address();
    ok({ url: `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`, serveur });
  }));
}
