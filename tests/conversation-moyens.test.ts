// Ce que l'assistant de la conversation sait des moyens de la mission (lib/conversation-moyens.ts) : le texte envoyé à
// l'IA est préparé ici, sans aucun appel réel.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alerteOutilsAbsents, blocMoyensMissions, CONSIGNE_MOYENS, outilsAbsents, reponseSansPromesse, texteCommentaire,
} from "../lib/conversation-moyens";

// Le dossier du 21/12 : la mission de facturation n'ouvre que MyEasy
const acces = [
  { id: "a1", nom: "MyEasy", type: "logiciel" },
  { id: "a2", nom: "Almerys", type: "portail_mutuelle" },
];
const mission = { id: "m1", titre: "Facturation · Vente prête à facturer", statut: "echec", acces_id: "a1", autres_acces_ids: [], document_ids: ["doc1"] };
const pieces = [{ id: "doc1", nom: "ordonnance.pdf" }];

test("conversation : chaque mission avec ses sites et ses pièces, des noms seulement", () => {
  const bloc = blocMoyensMissions([mission, { id: "m0", titre: "Ancienne", statut: "annulee", acces_id: "a2" }], acces, pieces);
  assert.match(bloc, /- id m1 · Facturation · Vente prête à facturer \(statut echec\) : sites MyEasy \(logiciel\) ; pièces ordonnance\.pdf/);
  // Une mission annulée n'est pas listée ; les sites du magasin le sont
  assert.doesNotMatch(bloc, /id m0/);
  assert.match(bloc, /Sites enregistrés dans « Sites & accès » du magasin : MyEasy \(logiciel\), Almerys \(plateforme\)/);
  // Un accès inconnu (supprimé ou d'un autre magasin) n'est pas nommé ; aucun identifiant de connexion n'apparaît
  const inconnu = blocMoyensMissions([{ ...mission, autres_acces_ids: ["zz"], document_ids: [] }], acces, []);
  assert.match(inconnu, /sites MyEasy \(logiciel\) ; pièces aucune/);
  assert.doesNotMatch(inconnu, /zz|mot de passe|identifiant/i);
  assert.match(blocMoyensMissions([], [], []), /aucune mission[\s\S]*: aucun$/);
});

test("conversation : Drive ou messagerie absents sont signalés, jamais promis", () => {
  assert.deepEqual(outilsAbsents("si tu peux pas télécharger, mets-le dans le Drive Google", [mission], acces), ["Google Drive"]);
  assert.deepEqual(outilsAbsents("envoie la facture par mail à Almerys", [mission], acces), ["la messagerie du magasin"]);
  // Le magasin a sa messagerie dans « Sites & accès » : le robot l'ouvre lui-même en route, plus d'alerte pour l'e-mail,
  // même si la mission ne l'avait pas au départ
  const avecGmail = [...acces, { id: "a3", nom: "Gmail magasin", type: "email" }];
  assert.deepEqual(outilsAbsents("envoie la facture par mail", [{ ...mission, autres_acces_ids: ["a3"] }], avecGmail), []);
  assert.deepEqual(outilsAbsents("envoie la facture par mail", [mission], avecGmail), []);
  // Sans mission, ou sans outil nommé : rien
  assert.deepEqual(outilsAbsents("mets-le dans le Drive", [], acces), []);
  assert.deepEqual(outilsAbsents("le n° adhérent est 123", [mission], acces), []);
  assert.equal(alerteOutilsAbsents([]), "");

  // Le texte envoyé à l'IA porte la consigne, le contexte, le commentaire et l'alerte
  const texte = texteCommentaire("CONTEXTE", "mets-le dans le Drive Google", { alerte: alerteOutilsAbsents(["Google Drive"]) });
  assert.match(texte, /^CONTEXTE\n\nNOUVEAU COMMENTAIRE DE L'OPTICIEN :\nmets-le dans le Drive Google\n\nATTENTION : le commentaire demande Google Drive, qui n'est pas dans « Sites & accès » du magasin/);
  assert.doesNotMatch(texteCommentaire("C", "x"), /ATTENTION|confirme/);
  assert.match(texteCommentaire("C", "Je confirme", { confirme: true }), /exécute cette demande-là, et elle seule/);
  assert.match(CONSIGNE_MOYENS, /N'écris pas « C'est noté »/);
  assert.match(CONSIGNE_MOYENS, /Sites & accès/);
  assert.match(CONSIGNE_MOYENS, /N'écris « je transmets » que si/);
});

test("conversation : « je transmets » seulement si la consigne est partie au robot", () => {
  const promesse = "C'est noté. Je transmets vos consignes au robot : il déposera la facture dans le Google Drive.";
  assert.equal(reponseSansPromesse(promesse, true), promesse);
  assert.match(reponseSansPromesse(promesse, false), /^Je n'ai rien transmis au robot/);
  assert.match(reponseSansPromesse("Consigne transmise au robot.", false), /^Je n'ai rien transmis/);
  // Une réponse qui ne promet rien reste telle quelle
  const honnete = "La mission n'a pas accès à Google Drive : ajoutez-le dans « Sites & accès », ou déposez la facture vous-même.";
  assert.equal(reponseSansPromesse(honnete, false), honnete);
});

test("conversation : une facture absente des pièces n'empêche pas de relancer une facturation", () => {
  const bloc = blocMoyensMissions([{ id: "m1", titre: "Facturation", statut: "echec", acces_id: "a1", document_ids: [] }], [{ id: "a1", nom: "MyEasy", type: "logiciel" }], []);
  assert.match(bloc, /va la chercher dans le logiciel/);
  assert.match(bloc, /n'empêche donc pas de relancer/);
  assert.match(CONSIGNE_MOYENS, /récupère lui-même en cours de route/);
});
