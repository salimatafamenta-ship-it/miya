// « Confier à Miya » ne doit jamais être un clic sans effet : ce qui bloque l'envoi est dit en clair (lib/envoi-formulaire.ts).
// Tests GRATUITS, données fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  envoiTropLourd, LIMITE_ENVOI, MESSAGE_ENVOI_INTERROMPU, MESSAGE_REFUSE_TROP_LOURD, MESSAGE_SESSION_EXPIREE, messageChampBloquant, messageDocumentsManquants,
  messageEchecEnvoi, messageTropLourd, poidsEnvoi, raisonChampInvalide, tailleEnClair, typesPiecesEnvoyees,
} from "../lib/envoi-formulaire";

const Mo = 1024 * 1024;
const fichier = (octets: number, nom = "piece.jpg") => new File([new Uint8Array(octets)], nom, { type: "image/jpeg" });

test("la limite reste sous celle de l'hébergeur (4,5 Mo), avec de la marge pour le texte du formulaire", () => {
  assert.equal(LIMITE_ENVOI, 4 * Mo);
  assert.ok(LIMITE_ENVOI + 200_000 < 4.5 * 1000 * 1000);
  assert.equal(envoiTropLourd(LIMITE_ENVOI), false);
  assert.equal(envoiTropLourd(LIMITE_ENVOI + 1), true);
});

test("poids de l'envoi : toutes les pièces comptent, ordonnances lunettes et lentilles comprises", () => {
  const f = new FormData();
  f.append("nom", "Essai");
  f.append("pieces", fichier(726 * 1024));
  f.append("pieces_type", "Carte mutuelle");
  f.append("ordonnance_lunettes", fichier(2.8 * Mo));
  f.append("ordonnance_lentilles", fichier(2.8 * Mo));
  const poids = poidsEnvoi(f);
  assert.ok(poids > 6 * Mo && poids < 6.4 * Mo, `poids ${poids}`);
  assert.equal(envoiTropLourd(poids), true);
  // Le texte compte en octets (accents compris)
  assert.equal(poidsEnvoi([["n", "é"]]), 1 + 2);
});

test("tailles écrites à la française", () => {
  assert.equal(tailleEnClair(6.07 * Mo), "6,1 Mo");
  assert.equal(tailleEnClair(4 * Mo), "4,0 Mo");
  assert.equal(tailleEnClair(726 * 1024), "726 Ko");
  assert.equal(tailleEnClair(10), "1 Ko");
});

test("documents trop lourds : le poids, rien n'est parti, et quoi faire", () => {
  const m = messageTropLourd(6.07 * Mo);
  assert.match(m, /6,1 Mo/);
  assert.match(m, /4,0 Mo au plus/);
  assert.match(m, /Rien n’a été envoyé/);
  assert.match(m, /depuis le dossier, onglet « Documents »/);
});

test("échec de l'envoi : refus de l'hébergeur, réponse inattendue, coupure", () => {
  // Trop lourd d'après le poids : le message dit combien
  assert.equal(messageEchecEnvoi(new Error("An unexpected response was received from the server."), 5 * Mo), messageTropLourd(5 * Mo));
  // Refus « 413 » de l'hébergeur, texte brut repris par le navigateur
  assert.equal(messageEchecEnvoi(new Error("Request Entity Too Large\n\nFUNCTION_PAYLOAD_TOO_LARGE\n"), 3 * Mo), MESSAGE_REFUSE_TROP_LOURD);
  // Réponse illisible (délai dépassé, mise à jour du site) ou coupure réseau
  assert.equal(messageEchecEnvoi(new Error("An unexpected response was received from the server."), 1000), MESSAGE_ENVOI_INTERROMPU);
  assert.equal(messageEchecEnvoi(new TypeError("Failed to fetch"), 1000), MESSAGE_ENVOI_INTERROMPU);
  assert.equal(messageEchecEnvoi(undefined, 0), MESSAGE_ENVOI_INTERROMPU);
  // Jamais d'anglais ni de jargon dans ce que voit l'opticien
  for (const m of [MESSAGE_ENVOI_INTERROMPU, MESSAGE_REFUSE_TROP_LOURD, MESSAGE_SESSION_EXPIREE]) assert.doesNotMatch(m, /error|server|fetch|413|session/i);
  // Connexion expirée : le message dit de se reconnecter sans quitter la page (un nouveau clic seul échouerait pareil)
  assert.match(MESSAGE_SESSION_EXPIREE, /a expiré/);
  assert.match(MESSAGE_SESSION_EXPIREE, /Votre saisie est gardée/);
  assert.match(MESSAGE_SESSION_EXPIREE, /« Se reconnecter »/);
});

test("raison d'un champ qui bloque : en clair, le message de l'écran d'abord", () => {
  assert.equal(raisonChampInvalide({ customError: true }, "select-one", "Choisissez la plateforme : ce point de départ en a besoin."),
    "Choisissez la plateforme : ce point de départ en a besoin");
  assert.equal(raisonChampInvalide({ valueMissing: true }, "text"), "il n’est pas rempli");
  assert.equal(raisonChampInvalide({ valueMissing: true }, "radio"), "aucun choix n’est fait");
  assert.equal(raisonChampInvalide({ valueMissing: true }, "select-one"), "aucun choix n’est fait");
  assert.equal(raisonChampInvalide({ badInput: true }, "date"), "la date n’est pas complète");
  assert.equal(raisonChampInvalide({ typeMismatch: true }, "email"), "l’adresse e-mail n’est pas complète");
  assert.equal(raisonChampInvalide({ rangeUnderflow: true }, "date"), "la date est trop tôt");
  assert.equal(raisonChampInvalide({ rangeOverflow: true }, "number"), "le nombre est trop grand");
  assert.equal(raisonChampInvalide({ stepMismatch: true }, "number"), "le nombre doit être entier");
  assert.equal(raisonChampInvalide({}, "text"), "la valeur n’est pas acceptée");
});

test("message d'un champ qui bloque : lequel, où, et comment repartir", () => {
  const ailleurs = messageChampBloquant({ libelle: "Nombre de jours (du lundi au vendredi)", ou: "5. Après l’accord › 5.2 Facturation et suite",
    manque: true, raison: "il n’est pas rempli", bouton: "Confier à Miya", retour: "6. Récapitulatif et lancement" });
  assert.equal(ailleurs, "Il manque « Nombre de jours (du lundi au vendredi) » dans « 5. Après l’accord › 5.2 Facturation et suite ». "
    + "Complétez ce champ (il est encadré), puis revenez à « 6. Récapitulatif et lancement » et cliquez de nouveau sur « Confier à Miya ».");
  const ici = messageChampBloquant({ libelle: "E-mail", ou: "2. Client et visite › 2.1 Identité", manque: false, raison: "l’adresse e-mail n’est pas complète",
    bouton: "Préparer sans envoyer" });
  assert.match(ici, /^Vérifiez « E-mail » dans « 2\. Client et visite › 2\.1 Identité » : l’adresse e-mail n’est pas complète\./);
  assert.match(ici, /puis cliquez de nouveau sur « Préparer sans envoyer »\.$/);
  assert.match(messageChampBloquant({ libelle: " ", ou: "x", manque: true, raison: "", bouton: "b" }), /« un champ »/);
});

test("pièces exigées par le point de départ : singulier et pluriel", () => {
  assert.equal(messageDocumentsManquants(["Ordonnance"], "1. Documents", "Confier à Miya"),
    "Il manque la pièce « Ordonnance », demandée pour ce point de départ. Déposez-la dans « 1. Documents » et choisissez ce type dans la liste, puis cliquez de nouveau sur « Confier à Miya ».");
  assert.match(messageDocumentsManquants(["Ordonnance", "Accord PEC"], "1. Documents", "b"), /les pièces « Ordonnance », « Accord PEC », demandées/);
});

test("types des pièces : comme le serveur, l'ordonnance lunettes de son propre champ compte comme une ordonnance", () => {
  const f = new FormData();
  f.set("type", "Lunettes");
  f.append("pieces", fichier(10, "carte.jpg"));
  f.append("pieces_type", "Carte mutuelle");
  f.append("pieces", fichier(0, "vide.jpg")); // un fichier vide n'est pas une pièce
  f.append("pieces_type", "Devis signé");
  f.append("pieces", fichier(10, "ordo.jpg"));
  f.append("pieces_type", "Ordonnance lentilles");
  assert.deepEqual(typesPiecesEnvoyees(f), ["Carte mutuelle", "Ordonnance"]);

  const mixte = new FormData();
  mixte.set("type", "Lunettes");
  mixte.set("avec_lentilles", "on");
  mixte.set("ordonnance_lunettes", fichier(10, "lunettes.jpg"));
  mixte.set("ordonnance_lentilles", fichier(10, "lentilles.jpg"));
  // Seule l'ordonnance lunettes rejoint toujours ce dossier ; celle des lentilles dépend de la règle de la plateforme
  assert.deepEqual(typesPiecesEnvoyees(mixte), ["Ordonnance"]);
  // Sans « avec lentilles » coché, ou pour des lentilles seules, ce champ ne part pas avec la vente
  mixte.delete("avec_lentilles");
  assert.deepEqual(typesPiecesEnvoyees(mixte), []);
  mixte.set("avec_lentilles", "on");
  mixte.set("type", "Lentilles");
  assert.deepEqual(typesPiecesEnvoyees(mixte), []);
  // Un champ laissé vide
  const vide = new FormData();
  vide.set("type", "Lunettes");
  vide.set("avec_lentilles", "on");
  vide.set("ordonnance_lunettes", fichier(0, ""));
  assert.deepEqual(typesPiecesEnvoyees(vide), []);
  // Type absent : « Autre »
  const sansType = new FormData();
  sansType.append("pieces", fichier(10));
  assert.deepEqual(typesPiecesEnvoyees(sansType), ["Autre"]);
});

test("code : un échec d'envoi devient un message, jamais un écran planté ; la redirection d'un envoi réussi passe", () => {
  const lire = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
  for (const f of ["app/espace/vente/FormulaireVente.tsx", "app/espace/confier/FormulaireConfier.tsx"]) {
    const src = lire(f);
    assert.match(src, /catch \(e\) \{\s*unstable_rethrow\(e\);\s*return \{ erreur: await messageApresEchec\(e, /, f);
    // La saisie reste après une réponse du serveur (React vide le formulaire après chaque action)
    assert.match(src, /addEventListener\("reset", \w+, true\)/, f);
  }
  // Les pièces déposées ne sont plus effacées quand l'écran annule ce vidage
  assert.match(lire("components/PiecesJointes.tsx"), /const vider = \(e: Event\) => \{\s*if \(e\.defaultPrevented\) return;/);
  // Une étape cachée ne bloque plus l'envoi en silence : le formulaire montre lui-même le champ à corriger
  assert.match(lire("app/espace/confier/FormulaireConfier.tsx"), /className="conf-form"[^>]*noValidate[\s\S]{0,400}onSubmit=\{avantEnvoi\}/);
  // Plusieurs dossiers : les boutons ne sont plus grisés faute de ligne prête, le clic dit ce qui manque
  assert.match(lire("app/espace/vente/PlusieursDossiers.tsx"), /disabled=\{!!enCours \|\| apercu \|\| !pret\} onClick=\{\(\) => cliquer\(m\.id\)\}/);
  // Un écran qui s'interrompt malgré tout s'explique en français
  assert.match(lire("app/espace/error.tsx"), /Cet écran s’est interrompu/);
});
