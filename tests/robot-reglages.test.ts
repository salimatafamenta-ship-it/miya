// Ce que le robot lit des réglages du magasin : tout arrive en clair, dit une seule fois.
import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTONOMIE, consignesAutorisations, fusionner, reglagesEnClair, reponsesAdmises, reponsesDepuis,
  type CatalogueInscription, type FicheInscription,
} from "../lib/inscription";
import { connaissancesEnTexte, reglagesPourRobot, sansConnaissances } from "../lib/connaissances-serveur";
import type { ChampNorme } from "../lib/norme";

const champ = (genre: string, cle: string, plus: Partial<ChampNorme> = {}): ChampNorme => ({
  id: `${genre}-${cle}`, genre, cle, nom: cle, question: `Question ${cle}`, type: "choix", options: [], plusieurs: false, qui: "opticien", fiches: [], ordre: 10,
  facultatif: false, options_fiche: {}, onglet: "", ...plus,
} as ChampNorme);
const fiche = (genre: FicheInscription["genre"], nom: string): FicheInscription => ({ id: `${genre[0]}:${nom}`, genre, nom, norme: {}, acces: "aucun", methode: false });
const CATALOGUE: CatalogueInscription = {
  logiciels: [fiche("logiciel", "Logiciel d'essai")], plateformes: [fiche("plateforme", "Portail Essai")], mutuelles: [], verriers: [fiche("verrier", "Verrier Essai")],
  champs: [
    champ("plateforme", "canal", { options: ["Sur son site (portail)", "Par email"] }),
    champ("plateforme", "delai_reponse", { ordre: 20, type: "texte" }),
    champ("verrier", "compte", { type: "texte" }),
  ],
};
const DATE = "2027-01-05T10:00:00.000Z";

/** Enregistre des réponses comme le fait l'inscription (réglages en clair et autorisations compris). */
function inscrire(avant: Record<string, unknown>, reponses: Record<string, unknown>, nouveau = true): Record<string, unknown> {
  const p = fusionner(avant, reponsesAdmises(reponses), DATE);
  p.inscription = { version: 2, nouveau };
  p.reglages_magasin = reglagesEnClair(CATALOGUE, reponsesDepuis(p).reponses);
  const autorisations = consignesAutorisations(p);
  if (autorisations) p.autorisations_miya = autorisations; else delete p.autorisations_miya;
  return p;
}
const compter = (texte: string, morceau: string) => texte.split(morceau).length - 1;

const REPONSES = {
  plateformes: ["Portail Essai"], verriers: ["Verrier Essai"], logiciel: "Logiciel d'essai", monture_min: "101", monture_max: "137",
  "auto.pec": AUTONOMIE[1].valeur, "auto.commande": AUTONOMIE[2].valeur, "auto.facture": AUTONOMIE[0].valeur, "prix.rac_max_pourcent": "17",
  "plateforme-portail-essai.canal": "Par email", "plateforme-portail-essai.delai_reponse": "Réponse sous 48 h", "verrier-verrier-essai.compte": "C-204",
  "grille:Verrier Essai": { "Panier A · Unifocaux": [{ libelle: "Unifocal essai", indice: "1.5", prix_ttc_par_verre: "63" }], "Suppléments": [{ libelle: "Teinte", couleurs: "gris, brun", prix_ttc_par_verre: "29" }] },
};

test("un magasin sans réglage d'inscription (ancien compte) reçoit exactement le même texte qu'avant", () => {
  const pilote = {
    acompte: "30 %", traitements: ["Antireflet"], inscription: { position: "x" },
    connaissances: { "prix.acompte": { valeur: "30 %", source: "opticien", date: DATE }, "auto.pec": { valeur: AUTONOMIE[0].valeur, source: "opticien", date: DATE } },
  };
  const defauts = { "plateforme-almerys.canal": "Sur son site (portail)" };
  assert.equal(reglagesPourRobot(pilote, defauts), `Règles générales du magasin : ${JSON.stringify(sansConnaissances(pilote))}\n${connaissancesEnTexte(pilote, defauts)}`);
  assert.equal(reglagesPourRobot(null), `Règles générales du magasin : {}\n${connaissancesEnTexte(null)}`);
});

test("tout arrive en clair : autorisations, réglages, grilles, réponses de fiche", () => {
  const p = inscrire({}, REPONSES);
  const t = reglagesPourRobot(p);
  // Autorisations, opération par opération
  assert.match(t, /Autorisations du magasin, opération par opération \(à respecter strictement\) :/);
  assert.match(t, /- Envoyer une demande de prise en charge : prépare tout jusqu'au dernier écran, n'envoie et ne valide rien/);
  assert.match(t, /- Commander les verres : l'opticien s'en occupe lui-même\. Ne le fais jamais/);
  assert.match(t, /- Facturer le dossier : Miya le fait seule\./);
  assert.match(t, /Sans réponse du magasin \(.*\) : aucune autorisation/);
  // Réglages simples, avec la question posée à l'opticien
  assert.match(t, /Réglages du magasin \(réponses de l'opticien à l'inscription, à respecter\) :/);
  assert.match(t, /\[Votre logiciel\]\n- Quel logiciel utilisez-vous \? → Logiciel d'essai/);
  // Grille de prix de vente, ligne par ligne
  assert.match(t, /Grilles de prix de vente du magasin/);
  assert.match(t, /\[Verrier Essai\] Panier A · Unifocaux\n- Unifocal essai \| indice 1\.5 → prix de vente TTC par verre : 63/);
  assert.match(t, /\[Verrier Essai\] Suppléments\n- Teinte \| couleurs : gris, brun → prix de vente TTC par verre : 29/);
  // Réponses de fiche, même celles dont la question n'est pas connue de « Ce que Miya sait »
  assert.match(t, /\[Plateforme portail-essai\] [^\n]* → Par email/);
  assert.match(t, /\[Plateforme portail-essai\] delai reponse → Réponse sous 48 h/);
  assert.match(t, /\[Verrier verrier-essai\] N° de compte client → C-204/);
  assert.match(t, /Reste à charge maximum[^\n]*→ 17/);
  // Plus de bloc illisible : ni objet imbriqué, ni texte avec des retours à la ligne échappés
  assert.doesNotMatch(t, /reglages_magasin|autorisations_miya|"grilles"|\\n/);
  assert.doesNotMatch(t, /"inscription"|"connaissances"/);
});

test("chaque réponse n'est dite qu'une fois", () => {
  const p = inscrire({}, REPONSES);
  const t = reglagesPourRobot(p);
  for (const unique of ["Logiciel d'essai", "Réponse sous 48 h", "C-204", "→ 17\n", "101 € – 137 €", "Unifocal essai", "→ Par email"]) {
    assert.equal(compter(t, unique), 1, `« ${unique} » : ${compter(t, unique)} fois`);
  }
  // Les opérations ne sont dites que dans les autorisations
  assert.equal(compter(t, "Envoyer une demande de prise en charge"), 1);
  assert.equal(compter(t, "Commander les verres"), 1);
  assert.doesNotMatch(t, /Jamais Miya|Miya prépare, je valide/);
  // La fourchette de monture n'est dite qu'une fois (recopiée par l'inscription dans « Ce que Miya sait »)
  assert.doesNotMatch(t, /Monture proposée : prix m(in|ax)imum|"monture_m(in|ax)"/);
  // Avant : la même réponse arrivait jusqu'à trois fois
  const avant = `Règles générales du magasin : ${JSON.stringify(sansConnaissances(p))}\n${connaissancesEnTexte(p)}`;
  assert.ok(compter(avant, "Logiciel d'essai") >= 2);
  assert.ok(t.length < avant.length);
});

test("rien n'est perdu : un réglage inconnu de l'inscription reste dans les règles générales", () => {
  const p = inscrire({ traitements: ["Antireflet"], regle_maison: "Toujours proposer un étui" }, REPONSES);
  const t = reglagesPourRobot(p);
  assert.match(t, /Règles générales du magasin : \{[^\n]*"regle_maison":"Toujours proposer un étui"/);
  assert.match(t, /"traitements":\["Antireflet"\]/);
  // Un réglage simple changé ailleurs depuis l'inscription : la valeur du jour reste dite
  const change = reglagesPourRobot({ ...p, monture_min: "115" });
  assert.match(change, /"monture_min":"115"/);
});

test("une réponse changée dans « Ce que Miya sait » après l'inscription : seule la réponse du jour est dite", () => {
  const p = inscrire({}, REPONSES);
  const c = p.connaissances as Record<string, unknown>;
  const jour = { ...p, connaissances: {
    ...c,
    "plateforme-portail-essai.canal": { valeur: "Sur son site (portail)", source: "opticien", date: DATE },
    "auto.pec": { valeur: AUTONOMIE[2].valeur, source: "opticien", date: DATE },
    "prix.rac_max_pourcent": { valeur: "22", source: "opticien", date: DATE },
  } };
  const t = reglagesPourRobot(jour);
  assert.match(t, /\[Plateforme portail-essai\] [^\n]* → Sur son site \(portail\)/);
  assert.doesNotMatch(t, /→ Par email/);
  assert.match(t, /→ 22/);
  assert.doesNotMatch(t, /→ 17/);
  // L'autorisation du jour (« jamais ») remplace le texte enregistré à l'inscription (« à valider »)
  assert.match(t, /- Envoyer une demande de prise en charge : l'opticien s'en occupe lui-même\. Ne le fais jamais/);
  assert.doesNotMatch(t, /Envoyer une demande de prise en charge : prépare tout/);
});

test("ancien compte qui a rouvert l'inscription : ses réponses sont dites, sans la règle « sans réponse, aucune autorisation »", () => {
  const p = inscrire({}, { logiciel: "Logiciel d'essai", "auto.pec": AUTONOMIE[0].valeur }, false);
  const t = reglagesPourRobot(p);
  assert.match(t, /- Envoyer une demande de prise en charge : Miya le fait seule\./);
  assert.doesNotMatch(t, /aucune autorisation/);
  // Sans aucune réponse d'autorisation : pas de bloc d'autorisations, et « Ce que Miya sait » reste entier
  const sans = reglagesPourRobot(inscrire({}, { logiciel: "Logiciel d'essai" }, false));
  assert.doesNotMatch(sans, /Autorisations du magasin/);
  assert.match(sans, /Quel logiciel utilisez-vous \? → Logiciel d'essai/);
});

test("« Ce que Miya sait » garde son texte habituel pour les autres appelants", () => {
  const p = inscrire({}, REPONSES);
  const habituel = connaissancesEnTexte(p);
  assert.match(habituel, /Envoyer une demande de prise en charge → Miya prépare, je valide/);
  assert.doesNotMatch(habituel, /delai reponse/);
});
