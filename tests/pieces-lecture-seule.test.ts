// Recherche de pièces dans le logiciel du magasin : LECTURE SEULE (relecture adverse du 24/12). Seulement naviguer et
// lire ; tout bouton qui écrit, toute saisie ou touche Entrée hors d'un champ de recherche, tout glisser-déposer et
// toute action hors des sites de la mission sont refusés AVANT d'être faits (lib/pieces-lecture-seule.ts). Tests
// GRATUITS : aucun site, aucune base, aucun appel à l'IA. Libellés inventés à partir de ceux d'un logiciel d'optique.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agitSurLaPageEnRecherche, horsDesSites, refusLectureSeule, type ChampVise } from "../lib/pieces-lecture-seule";

const AUCUN: ChampVise = { recherche: false, connexion: false, bascule: false };
const RECHERCHE: ChampVise = { recherche: true, connexion: false, bascule: false };
const CONNEXION: ChampVise = { recherche: false, connexion: true, bascule: false };
const CASE: ChampVise = { recherche: false, connexion: false, bascule: true };
const clic = (libelle: string, ecran = "Fiche client TEST Client", o: { ligne?: boolean; champ?: ChampVise; connexion?: boolean } = {}) =>
  refusLectureSeule({ outil: "clic", libelle, ecran, connexion: !!o.connexion, ligne: o.ligne, champ: o.champ ?? null });

test("les boutons qui écrivent sont refusés, quel que soit l'écran", () => {
  for (const b of ["Enregistrer", "Valider", "Supprimer", "Supprimer le document", "Modifier", "Sauvegarder", "Créer", "Nouvelle facture", "Envoyer",
    "Envoyer par mail", "Facturer", "Valider la facture", "Télétransmettre", "Commander", "Imprimer", "Ajouter un document", "Enregistre",
    "Transforme le devis en vente", "Mettre à jour", "Annuler la facture", "Dupliquer", "Signer", "Joindre", "Corbeille"]) {
    assert.match(clic(b) ?? "", /LECTURE SEULE/, b);
  }
  // Mêmes boutons sur les écrans du constat : télétransmission proposée, facture tiers payant, documents scannés
  assert.match(clic("OK", "Télétransmission de la facture") ?? "", /LECTURE SEULE/);
  assert.match(clic("Oui", "Voulez-vous enregistrer les modifications ?") ?? "", /LECTURE SEULE/);
  assert.match(clic("Enregistrer", "Facture client n° 1234 tiers payant") ?? "", /LECTURE SEULE/);
  assert.match(clic("Supprimer", "Documents scannés") ?? "", /LECTURE SEULE/);
  // Une case cochée change une valeur ; une icône sans libellé sur un écran qui enregistre aussi
  assert.match(clic("Consentement", "Fiche client", { champ: CASE }) ?? "", /LECTURE SEULE/);
  assert.match(clic("", "Confirmer la suppression") ?? "", /LECTURE SEULE/);
});

test("naviguer et lire reste permis : ouvrir, aperçu, télécharger, rechercher, fermer, onglets, lignes d'une liste", () => {
  for (const b of ["Rechercher", "Aperçu", "Télécharger", "Fermer", "Annuler", "Retour", "Facture Client", "Documents scannés", "Ouvrir", "Fiche client",
    "Suivant", "Historique", "Voir le document"]) {
    assert.equal(clic(b), null, b);
  }
  // « OK » d'une fenêtre qui ne parle pas d'écrire ; une ligne de liste (une donnée, pas une action)
  assert.equal(clic("OK", "Aucun résultat pour cette recherche"), null);
  assert.equal(clic("Ordonnance du 12/01/2027 — nouvelle", "Documents scannés", { ligne: true }), null);
  // Une icône sans libellé sur un écran de consultation
  assert.equal(clic("", "Liste des clients"), null);
  // Un filtre coché dans une recherche
  assert.equal(clic("Clients actifs", "Recherche client", { champ: { ...CASE, recherche: true } }), null);
});

test("se connecter au logiciel reste permis (identifiant, mot de passe, code reçu)", () => {
  assert.equal(clic("Se connecter", "Connexion à votre espace"), null);
  assert.equal(clic("Valider", "Saisissez le code de vérification reçu par SMS"), null);
  assert.equal(clic("Valider", "Fiche client", { connexion: true }), null);
  assert.equal(refusLectureSeule({ outil: "saisie", champ: CONNEXION }), null);
  assert.equal(refusLectureSeule({ outil: "entree", champ: CONNEXION }), null);
  // Mais pas un bouton qui écrit sur un écran de connexion
  assert.match(clic("Supprimer le compte", "Connexion") ?? "", /LECTURE SEULE/);
});

test("saisies et touches : seulement dans un champ de recherche (ou de connexion) ; jamais Ctrl+S, Suppr, glisser", () => {
  assert.match(refusLectureSeule({ outil: "saisie", champ: AUCUN }) ?? "", /Saisie refusée/);
  assert.equal(refusLectureSeule({ outil: "saisie", champ: RECHERCHE }), null);
  assert.match(refusLectureSeule({ outil: "entree", champ: AUCUN }) ?? "", /Entrée refusée/);
  assert.equal(refusLectureSeule({ outil: "entree", champ: RECHERCHE }), null);
  assert.equal(refusLectureSeule({ outil: "touche", touche: "Return", champ: RECHERCHE }), null);
  assert.match(refusLectureSeule({ outil: "touche", touche: "Return", champ: AUCUN }) ?? "", /Entrée refusée/);
  for (const t of ["Tab", "shift+Tab", "Down", "Escape", "Page_Down", "ctrl+f", "ctrl+c"]) assert.equal(refusLectureSeule({ outil: "touche", touche: t, champ: AUCUN }), null, t);
  for (const t of ["ctrl+s", "ctrl+Return", "Delete", "BackSpace", "space", "ctrl+p"]) assert.match(refusLectureSeule({ outil: "touche", touche: t, champ: AUCUN }) ?? "", /refusée/, t);
  // Ctrl+S refusé même dans un champ de recherche
  assert.match(refusLectureSeule({ outil: "touche", touche: "ctrl+s", champ: RECHERCHE }) ?? "", /refusée/);
  assert.match(refusLectureSeule({ outil: "glisser" }) ?? "", /Glisser-déposer refusé/);
});

test("hors des sites de la mission (portail ouvert par un lien, connexion unique) : aucune action", () => {
  const domaines = ["myeasy-fictif.test", "exemple.test"];
  assert.equal(horsDesSites("https://app.myeasy-fictif.test/fiche/1", domaines), false);
  assert.equal(horsDesSites("https://myeasy-fictif.test/", domaines), false);
  assert.equal(horsDesSites("https://www.portail-mutuelle.test/accueil", domaines), true);
  assert.equal(horsDesSites("https://faux-myeasy-fictif.test/", domaines), true);
  // Page vide, page du navigateur, recherche Google qui mène au logiciel : pas « hors des sites »
  for (const u of ["about:blank", "chrome://newtab/", "", "https://www.google.fr/search?q=myeasy"]) assert.equal(horsDesSites(u, domaines), false, u);
  assert.equal(horsDesSites("blob:https://app.myeasy-fictif.test/abc", domaines), false);
  for (const o of ["left_click", "type", "key", "scroll", "cliquer", "remplir", "choisir", "choisir_pieces"]) assert.equal(agitSurLaPageEnRecherche(o), true, o);
  for (const o of ["onglets", "screenshot", "lire_page", "terminer_mission", "ouvrir_site", "lire_document", "nommer_document"]) assert.equal(agitSurLaPageEnRecherche(o), false, o);
});

test("branché dans le robot avant chaque geste (clic, saisie, touche, glisser, page hors des sites), et au banc", () => {
  const robot = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  assert.match(robot, /if \(horsDesSites\(page\.url\(\), domaines\)\) return MESSAGE_HORS_DES_SITES;/);
  assert.match(robot, /if \(outil === "type"\) return refusLectureSeule\(\{ outil: "saisie", champ: await champActif\(page\) \}\);/);
  assert.match(robot, /if \(outil === "left_click_drag"\) return refusLectureSeule\(\{ outil: "glisser" \}\);/);
  const banc = readFileSync(new URL("../scripts/banc/robot.ts", import.meta.url), "utf8");
  assert.match(banc, /recuperer_pieces/);
});
