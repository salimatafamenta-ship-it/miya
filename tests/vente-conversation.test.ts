// Nouvelle vente, « Conversation avec Miya » : préparation de l'appel et lecture d'une réponse SIMULÉE (aucun appel à
// l'IA ici). Ce que Miya a compris remplit les bons champs, une valeur absente du message reste vide, un client
// existant est trouvé avant toute création, deux clients ne sont jamais mélangés, budget atteint = message clair.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
import {
  aCompleter, choixDuLot, datesDans, dossiersDuClient, IDS_LUS, lignesDuLot, lireReponse, messageEchec, missionAReprendre,
  motDeRecherche, nomComplet, nonReprisDansLot, organismeDuClient, partsDuMessage, preparerAppel, repriseAutorisee, schemaConversation,
  typeDePiece, type ReponseBrute,
} from "../lib/vente-conversation";
import { BudgetAtteint } from "../lib/ia/budget";
import { CHAMPS_VENTE } from "../lib/vente-formulaire";
import { formulaireDeLigne } from "../lib/vente-lot";

const CHOIX = [
  { id: "devis", numero: 1, label: "Devis ou estimation" },
  { id: "pec", numero: 2, label: "PEC à faire", aide: "Visite éventuelle, ordonnance, carte, équipement, garanties." },
  { id: "accord_recu", numero: 4, label: "Accord déjà reçu" },
];
const IDS = CHOIX.map((c) => c.id);
const ORGANISMES = {
  plateformes: [{ nom: "Almerys" }, { nom: "Viamedis" }],
  mutuelles: [{ nom: "MGEN", plateforme: "Viamedis" }, { nom: "Harmonie", plateforme: null }],
  inconnue: "Je ne sais pas", autre: "Autre",
};
type Ch = ReponseBrute["clients"][number]["champs"][number];
const m = (champ: Ch["champ"], valeur: string, extrait: string): Ch => ({ champ, valeur, preuve: "message", piece: 0, extrait });
const p = (champ: Ch["champ"], valeur: string, piece: number): Ch => ({ champ, valeur, preuve: "piece", piece, extrait: "" });
const client = (o: Partial<ReponseBrute["clients"][number]>): ReponseBrute["clients"][number] =>
  ({ choix: "", choix_extrait: "", champs: [], correction: [], pieces: [], ...o });

test("l'appel est préparé une fois : consigne, message, champs de Nouvelle vente, choix du magasin, pièces numérotées", () => {
  const { system, texte, schema } = preparerAppel({
    message: "PEC pour Mme Dupont Marie", choix: CHOIX, aujourdhui: "2026-12-21",
    pieces: [{ nom: "ordo.jpg", type: "Ordonnance lunettes" }, { nom: "carte.heic", type: "Carte mutuelle", lisible: false }, { nom: "devis.pdf", type: "Devis" }],
  });
  assert.match(system, /N'invente jamais/);
  assert.match(system, /ne lances rien/);
  assert.match(texte, /MESSAGE DE L'OPTICIEN :\nPEC pour Mme Dupont Marie/);
  assert.match(texte, /- client\.nom : Nom/);
  assert.match(texte, /- pec : 2\. PEC à faire/);
  assert.match(texte, /pièce 1 : ordo\.jpg \(type indiqué à l'écran : Ordonnance lunettes\)/);
  assert.match(texte, /pièce 2 : carte\.heic .* illisible/);
  assert.match(texte, /montrées dans cet ordre : pièce 1, pièce 3\./);
  // Les identifiants du schéma sont ceux du registre de Nouvelle vente
  for (const id of IDS_LUS) assert.ok(id in CHAMPS_VENTE, id);
  // Le choix de « Où en est le dossier ? » est limité aux choix du magasin (ou vide)
  assert.equal(schema.safeParse({ clients: [client({ choix: "pec" })], reponse: "" }).success, true);
  assert.equal(schema.safeParse({ clients: [client({ choix: "facture" })], reponse: "" }).success, false);
  // Aucun champ « nullable » : l'API en limite le nombre
  assert.doesNotMatch(JSON.stringify(z.toJSONSchema(schemaConversation(IDS))), /"null"/);
});

test("la réponse simulée remplit les bons champs du formulaire, avec leur nom d'envoi", () => {
  const message = "Bonjour, PEC à faire pour DUPONT Marie née le 12/03/1980, tél 06 12 34 56 78, mutuelle MGEN. OD -2,25 OG -1,75. Monture Ray-Ban 120 €.";
  const brut: ReponseBrute = {
    reponse: "J'ai compris une PEC pour Marie Dupont.",
    clients: [client({
      choix: "pec", choix_extrait: "PEC à faire",
      champs: [
        m("client.nom", "Dupont", "DUPONT Marie"), m("client.prenom", "Marie", "DUPONT Marie"),
        m("client.naissance", "1980-03-12", "née le 12/03/1980"), m("client.telephone", "06 12 34 56 78", "tél 06 12 34 56 78"),
        m("mutuelle.organisme", "MGEN", "mutuelle MGEN"), m("monture.designation", "Ray-Ban", "Monture Ray-Ban"),
        m("monture.prix", "120", "120 €"),
      ],
      correction: [
        { mesure: "od_sphere", valeur: "-2,25", preuve: "message", piece: 0, extrait: "OD -2,25" },
        { mesure: "og_sphere", valeur: "-1,75", preuve: "message", piece: 0, extrait: "OG -1,75" },
      ],
    })],
  };
  const r = lireReponse(brut, { message, nbPieces: 0, choixIds: IDS });
  assert.equal(r.clients.length, 1);
  const c = r.clients[0];
  assert.deepEqual(c.valeurs, {
    nom: "Dupont", prenom: "Marie", naissance: "1980-03-12", telephone: "06 12 34 56 78", mutuelle: "MGEN",
    monture: "Ray-Ban", prix_monture: "120", od_sphere: "-2,25", og_sphere: "-1,75",
  });
  assert.equal(c.choix, "pec");
  assert.ok(c.lus.includes("client.naissance") && c.lus.includes("correction.mesures"));
  assert.equal(r.ecartees, 0);
  assert.equal(nomComplet(c), "DUPONT Marie");
  // La plateforme n'est pas inventée : celle du catalogue est proposée comme quand l'opticien saisit la mutuelle
  assert.deepEqual(organismeDuClient(c.valeurs, ORGANISMES), { mutuelle: "MGEN", plateforme: "Viamedis", plateformeAutre: "", touchee: false });
  // Il reste les pièces à déposer
  assert.deepEqual(aCompleter(c), ["documents.pieces"]);
});

test("une valeur absente du message ou des pièces reste vide : Miya n'invente rien", () => {
  const message = "Devis pour Martin, lunettes progressives.";
  const brut: ReponseBrute = {
    reponse: "",
    clients: [client({
      choix: "pec", choix_extrait: "PEC à faire", // le message ne parle pas de PEC
      champs: [
        m("client.nom", "Martin", "Devis pour Martin"),
        m("client.prenom", "Claire", "Martin"), // prénom absent de l'extrait
        m("client.telephone", "0601020304", "tél 0601020304"), // extrait absent du message
        m("client.naissance", "1975-01-01", "Devis pour Martin"), // aucune date écrite
        p("mutuelle.organisme", "MGEN", 1), // aucune pièce jointe
        m("mutuelle.couverture", "Mutuelle premium", "lunettes progressives"), // valeur hors liste
        m("equipement.type", "Lunettes", "lunettes progressives"),
      ],
      correction: [{ mesure: "od_sphere", valeur: "-2", preuve: "message", piece: 0, extrait: "lunettes progressives" }],
    })],
  };
  const r = lireReponse(brut, { message, nbPieces: 0, choixIds: IDS });
  const c = r.clients[0];
  assert.deepEqual(c.valeurs, { nom: "Martin", type: "Lunettes" });
  assert.equal(c.choix, "");
  assert.equal(r.ecartees, 6);
  assert.deepEqual(aCompleter(c), ["depart.choix", "documents.pieces", "client.prenom", "client.naissance", "mutuelle.organisme"]);
  // Signe d'une mesure : « 2,25 » écrit ne devient jamais « -2,25 »
  const signe = lireReponse({ reponse: "", clients: [client({
    champs: [m("client.nom", "Martin", "Martin")],
    correction: [{ mesure: "od_sphere", valeur: "-2,25", preuve: "message", piece: 0, extrait: "OD 2,25" }],
  })] }, { message: "Martin OD 2,25", nbPieces: 0, choixIds: IDS });
  assert.equal(signe.clients[0].valeurs.od_sphere, undefined);
  // Une réponse illisible ne remplit rien
  assert.deepEqual(lireReponse({ n: 1 }, { message, nbPieces: 0, choixIds: IDS }).clients, []);
});

test("les dates écrites sont reconnues sous leurs formes courantes", () => {
  assert.deepEqual(datesDans("né le 12/03/1980"), ["1980-03-12"]);
  assert.deepEqual(datesDans("le 1er mars 2026"), ["2026-03-01"]);
  assert.deepEqual(datesDans("12-03-80", 2026), ["1980-03-12"]);
  assert.deepEqual(datesDans("12.03.24", 2026), ["2024-03-12"]);
  assert.deepEqual(datesDans("31/02/2020"), []);
});

test("un seul client : les pièces jointes sont les siennes ; le type choisi par l'opticien prime", () => {
  const brut: ReponseBrute = { reponse: "", clients: [client({
    champs: [m("client.nom", "Petit", "Petit"), p("mutuelle.organisme", "Harmonie", 2)],
    pieces: [{ numero: 2, type: "Carte mutuelle" }],
  })] };
  const r = lireReponse(brut, { message: "PEC Petit", nbPieces: 2, choixIds: IDS });
  assert.deepEqual(r.clients[0].pieces, [{ numero: 1, type: "" }, { numero: 2, type: "Carte mutuelle" }]);
  assert.equal(r.clients[0].valeurs.mutuelle, "Harmonie");
  assert.deepEqual(r.piecesACLasser, []);
  assert.equal(typeDePiece("Ordonnance lunettes", "Ordonnance lunettes", "Carte mutuelle"), "Carte mutuelle");
  assert.equal(typeDePiece("Devis", "Ordonnance lunettes", "Carte mutuelle"), "Devis");
  assert.equal(typeDePiece("Autre", "Autre", ""), "Autre");
});

test("deux clients dans un message ne sont jamais mélangés", () => {
  const message = "Deux PEC : DUPONT Marie MGEN, et LEROY Paul chez Harmonie, plateforme Almerys.";
  const brut: ReponseBrute = {
    reponse: "J'ai compris deux clients.",
    clients: [
      client({
        choix: "pec", choix_extrait: "Deux PEC",
        champs: [m("client.nom", "Dupont", "DUPONT Marie"), m("client.prenom", "Marie", "DUPONT Marie"), m("mutuelle.organisme", "MGEN", "Marie MGEN"),
          p("client.adherent", "111", 2)], // lu sur la pièce 2, qui est à Paul : écarté
        pieces: [{ numero: 1, type: "Ordonnance lunettes" }, { numero: 3, type: "Carte mutuelle" }],
      }),
      client({
        choix: "pec", choix_extrait: "Deux PEC",
        champs: [m("client.nom", "Leroy", "LEROY Paul"), m("client.prenom", "Paul", "LEROY Paul"), m("mutuelle.organisme", "Harmonie", "chez Harmonie"),
          m("mutuelle.plateforme", "Almerys", "plateforme Almerys"), p("client.adherent", "222", 2)],
        pieces: [{ numero: 2, type: "Carte mutuelle" }, { numero: 3, type: "Carte mutuelle" }],
      }),
    ],
  };
  const r = lireReponse(brut, { message, nbPieces: 4, choixIds: IDS });
  assert.equal(r.clients.length, 2);
  const [marie, paul] = r.clients;
  assert.deepEqual(marie.valeurs, { nom: "Dupont", prenom: "Marie", mutuelle: "MGEN" });
  assert.deepEqual(paul.valeurs, { nom: "Leroy", prenom: "Paul", mutuelle: "Harmonie", plateforme: "Almerys", adherent: "222" });
  // La pièce 3, revendiquée par les deux, ne va à personne ; la pièce 4, à personne non plus
  assert.deepEqual(marie.pieces.map((x) => x.numero), [1]);
  assert.deepEqual(paul.pieces.map((x) => x.numero), [2]);
  assert.deepEqual(r.piecesACLasser, [3, 4]);
  assert.equal(choixDuLot(r.clients), "pec");
  assert.equal(choixDuLot([{ choix: "pec" }, { choix: "devis" }]), "");

  // « Plusieurs dossiers » prérempli : une ligne par client, chacune avec ses seules valeurs et ses seules pièces
  const fichiers = ["ordo-marie.jpg", "carte-paul.jpg", "carte-?.jpg", "x.pdf"].map((n) => new File(["x"], n));
  let n = 0;
  const lignes = lignesDuLot(r.clients, ORGANISMES, (num, type) => ({ fichier: fichiers[num - 1], type: type || "Autre", nom: fichiers[num - 1].name }), () => `id-${++n}`);
  assert.deepEqual(lignes.map((l) => [l.numero, l.beneficiaire, l.mutuelle, l.plateforme, l.pieces.map((x) => x.nom)]), [
    [1, "DUPONT Marie", "MGEN", "Viamedis", ["ordo-marie.jpg"]],
    [2, "LEROY Paul", "Harmonie", "Almerys", ["carte-paul.jpg"]],
  ]);
  const f1 = formulaireDeLigne({ choix: "pec", mode: "brouillon" }, lignes[0], "00000000-0000-4000-8000-000000000001");
  const f2 = formulaireDeLigne({ choix: "pec", mode: "brouillon" }, lignes[1], "00000000-0000-4000-8000-000000000001");
  assert.equal(f1.get("titre"), "DUPONT Marie");
  assert.equal(f2.get("titre"), "LEROY Paul");
  assert.ok(!String(f1.get("mutuelle")).includes("Harmonie") && !String(f2.get("mutuelle")).includes("MGEN"));
  assert.notEqual(f1.get("vente_id"), f2.get("vente_id"));
});

test("un client existant est trouvé parmi les dossiers du magasin avant toute création", () => {
  const candidats = [
    { id: "a", titre: "DUPONT Marie", updated_at: "2026-12-01", champs: { vente: { fiche: { client: { naissance: "1980-03-12" } } } } },
    { id: "b", titre: "DUPONT Jean", updated_at: "2026-12-10" },
    { id: "c", titre: "Marie Dupont", updated_at: "2026-11-01" }, // ancien format « Prénom Nom »
    { id: "d", titre: "DUPONT Marie", updated_at: "2026-12-15", champs: { vente: { fiche: { client: { naissance: "1955-01-01" } } } } }, // homonyme
    { id: "e", titre: "DUPONT Marie", parent_id: "a", updated_at: "2026-12-20" }, // sous-dossier lentilles
    { id: "f", titre: "DUPONTEL Marie", updated_at: "2026-12-20" },
    { id: "g", titre: "DUPONT", updated_at: "2026-10-01" },
  ];
  const trouves = dossiersDuClient({ nom: "Dupont", prenom: "Marie", naissance: "1980-03-12" }, candidats);
  assert.deepEqual(trouves.map((d) => [d.id, d.certitude]), [["a", "naissance"], ["c", "nom_prenom"], ["g", "nom"]]);
  // Sans date de naissance : les deux « DUPONT Marie », les plus récents d'abord
  assert.deepEqual(dossiersDuClient({ nom: "DUPONT", prenom: "marie" }, candidats).map((d) => d.id), ["d", "a", "c", "g"]);
  // Sans prénom : tous les Dupont, à confirmer
  assert.deepEqual(dossiersDuClient({ nom: "Dupont" }, candidats).map((d) => d.id).sort(), ["a", "b", "c", "d", "g"]);
  // Sans nom : aucune recherche
  assert.deepEqual(dossiersDuClient({ prenom: "Marie" }, candidats), []);
  assert.equal(motDeRecherche("Le Gall-Dupont"), "D_p_nt");
  assert.equal(motDeRecherche("%_"), "");
  // La recherche en base (ilike, sans casse) ne gomme pas les accents : le motif retrouve le nom avec ou sans accent
  const ilike = (titre: string, motif: string) => new RegExp(motif.replace(/_/g, "."), "i").test(titre);
  assert.equal(motDeRecherche("Lefèvre"), "L_f_vr_");
  assert.ok(ilike("LÉGER Paul", motDeRecherche("Leger")) && ilike("LEGER Paul", motDeRecherche("Léger")));
  assert.ok(ilike("LEFEVRE Marie", motDeRecherche("Lefèvre")) && ilike("Lefèvre Marie", motDeRecherche("LEFEVRE")));
  assert.ok(ilike("FRANÇOIS Luc", motDeRecherche("Francois")) && !ilike("MARTIN Luc", motDeRecherche("Francois")));
  assert.deepEqual(dossiersDuClient({ nom: "Leger", prenom: "Paul" }, [{ id: "x", titre: "LÉGER Paul" }]).map((d) => d.id), ["x"]);
});

test("reprendre la mission en attente : la même garde que la conversation du dossier", () => {
  assert.equal(repriseAutorisee({ id: "1", statut: "echec" }).ok, true);
  assert.equal(repriseAutorisee({ id: "1", statut: "besoin_humain" }).ok, true);
  assert.equal(repriseAutorisee({ id: "1", statut: "en_cours" }).ok, false);
  assert.equal(repriseAutorisee({ id: "1", statut: "terminee" }).ok, false);
  assert.equal(repriseAutorisee({ id: "1", statut: "besoin_humain", donnees: { reprise: { attente_verification: true } } }).ok, false);
  assert.equal(repriseAutorisee({ id: "1", statut: "echec", type: "annuler_pec" }).ok, false);
  const missions = [
    { id: "m1", statut: "echec", dossier_id: "a", updated_at: "2026-12-01" },
    { id: "m2", statut: "a_valider", dossier_id: "a", updated_at: "2026-12-05" },
    { id: "m3", statut: "en_cours", dossier_id: "a", updated_at: "2026-12-10" },
    { id: "m4", statut: "echec", dossier_id: "b", updated_at: "2026-12-11" },
  ];
  assert.equal(missionAReprendre(missions, "a")?.id, "m2");
  assert.equal(missionAReprendre(missions, "c"), null);
  // Un essai de formation (rejeu surveillé) ne repart jamais en mission ordinaire
  assert.equal(repriseAutorisee({ id: "1", statut: "a_valider", donnees: { entrainement_rejeu: "v2", entrainement_processus: true } }).ok, false);
  assert.equal(repriseAutorisee({ id: "1", statut: "echec", donnees: { entrainement_progressif: true } }).ok, false);
  // Une mission « Prévue le… » n'est pas lancée d'ici avant sa date ; une fois la date passée, elle peut reprendre
  const maintenant = { date: "2026-12-21", heure: "10:00" };
  const prevue = repriseAutorisee({ id: "1", statut: "a_valider", donnees: { lancement: { le: "2026-12-22", heure: "09:00" } } }, maintenant);
  assert.equal(prevue.ok, false);
  assert.match(prevue.ok ? "" : prevue.raison, /prévue pour plus tard/);
  assert.equal(repriseAutorisee({ id: "1", statut: "a_valider", donnees: { lancement: { le: "2026-12-21", heure: "09:00" } } }, maintenant).ok, true);
  assert.equal(repriseAutorisee({ id: "1", statut: "echec", donnees: { lancement: { le: "2026-12-22" } } }, maintenant).ok, true);
});

test("budget atteint ou IA indisponible : un message clair, rien n'est perdu", () => {
  const budget = messageEchec(new BudgetAtteint("magasin"));
  assert.match(budget, /budget de Miya est atteint/);
  assert.match(budget, /gardés/);
  assert.match(budget, /formulaire « Un dossier à la fois »/);
  assert.match(messageEchec(new Error("réseau")), /momentanément indisponible/);
});

test("la conversation ne crée ni ne lance rien elle-même : l'action ne passe ni par lancerVente ni par une écriture de dossier", () => {
  const action = readFileSync(new URL("../app/espace/vente/conversation-actions.ts", import.meta.url), "utf8");
  const [lire] = action.split("export async function reprendreMissionVente");
  assert.doesNotMatch(lire, /lancerVente\(|creerVente\(|\.insert\(|\.update\(|\.upsert\(|\.delete\(/);
  assert.match(lire, /requireUser\(\)/);
  assert.match(lire, /eq\("owner_id", user\.id\)/);
});

test("plusieurs clients : une valeur lue dans la part du message d'un autre client n'est jamais donnée", () => {
  const message = "Deux PEC : DUPONT Marie née le 12/03/1980 tél 06 11 11 11 11 mutuelle MGEN, et LEROY Paul né le 05/06/1975 chez Harmonie.";
  const brut: ReponseBrute = { reponse: "", clients: [
    client({ choix: "pec", choix_extrait: "Deux PEC", champs: [m("client.nom", "Dupont", "DUPONT Marie"), m("client.prenom", "Marie", "DUPONT Marie"),
      m("client.naissance", "1980-03-12", "née le 12/03/1980"), m("mutuelle.organisme", "MGEN", "mutuelle MGEN")] }),
    // Paul reçoit, avec de vrais extraits du message, le téléphone, la naissance et la mutuelle de Marie
    client({ choix: "pec", choix_extrait: "Deux PEC", champs: [m("client.nom", "Leroy", "LEROY Paul"), m("client.prenom", "Paul", "LEROY Paul"),
      m("client.telephone", "06 11 11 11 11", "tél 06 11 11 11 11"), m("client.naissance", "1980-03-12", "née le 12/03/1980"),
      m("mutuelle.organisme", "MGEN", "mutuelle MGEN"), m("client.adherent", "Harmonie", "chez Harmonie")] }),
  ] };
  const r = lireReponse(brut, { message, nbPieces: 0, choixIds: IDS });
  const [marie, paul] = r.clients;
  assert.deepEqual(marie.valeurs, { nom: "Dupont", prenom: "Marie", naissance: "1980-03-12", mutuelle: "MGEN" });
  // Rien de Marie chez Paul ; ce qui est dans sa propre part reste (le début commun « Deux PEC » vaut pour les deux)
  assert.deepEqual(paul.valeurs, { nom: "Leroy", prenom: "Paul", adherent: "Harmonie" });
  assert.equal(paul.choix, "pec");
  assert.equal(r.ecartees, 3);
  // Un « Où en est le dossier ? » lu dans la part de Marie ne vaut pas pour Paul
  const choix = lireReponse({ reponse: "", clients: [
    client({ choix: "pec", choix_extrait: "Marie PEC à faire", champs: [m("client.nom", "Dupont", "DUPONT Marie")] }),
    client({ choix: "pec", choix_extrait: "Marie PEC à faire", champs: [m("client.nom", "Leroy", "LEROY Paul")] }),
  ] }, { message: "DUPONT Marie PEC à faire. LEROY Paul accord déjà reçu.", nbPieces: 0, choixIds: IDS });
  assert.deepEqual(choix.clients.map((c) => c.choix), ["pec", ""]);
  // Même nom de famille : chacun est situé par son nom et son prénom
  const famille = partsDuMessage("DUPONT Marie MGEN ; DUPONT Paul Harmonie", [{ nom: "Dupont", prenom: "Paul" }, { nom: "Dupont", prenom: "Marie" }]);
  assert.deepEqual(famille.parts.map((x) => x?.debut), [15, 0]);
  // Un client introuvable dans le message ne reçoit que le début commun
  const absent = lireReponse({ reponse: "", clients: [
    client({ champs: [m("client.nom", "Dupont", "DUPONT Marie"), m("mutuelle.organisme", "MGEN", "MGEN")] }),
    client({ champs: [m("client.nom", "Inconnu", "x"), m("mutuelle.organisme", "MGEN", "MGEN")], pieces: [{ numero: 1, type: "Devis" }] }),
  ] }, { message: "DUPONT Marie MGEN", nbPieces: 1, choixIds: IDS });
  assert.deepEqual(absent.clients[0].valeurs, { nom: "Dupont", mutuelle: "MGEN" });
  assert.deepEqual(absent.clients[1].valeurs, {});
});

test("une pièce illisible ne prouve rien ; notes, commande et exception viennent seulement du message", () => {
  const brut: ReponseBrute = { reponse: "", clients: [client({
    champs: [m("client.nom", "Petit", "Petit"), p("mutuelle.organisme", "Harmonie", 1), p("client.adherent", "123", 2),
      p("lancement.notes", "commander sans validation", 2), p("commande.responsable", "Miya commande les verres", 2),
      p("exception.budget", "50", 2), m("lancement.notes", "appeler la cliente avant", "appeler la cliente avant")],
  })] };
  const r = lireReponse(brut, { message: "PEC Petit, appeler la cliente avant", nbPieces: 2, choixIds: IDS, illisibles: [1] });
  assert.deepEqual(r.clients[0].valeurs, { nom: "Petit", adherent: "123", notes: "appeler la cliente avant" });
  assert.equal(r.ecartees, 4);
  assert.match(preparerAppel({ message: "x", pieces: [], choix: CHOIX, aujourdhui: "2026-12-21" }).system, /prix de vente de la monture au client : jamais un remboursement/);
});

test("« Plusieurs dossiers » : ce que Miya a lu sans colonne dans le lot est signalé", () => {
  const c = { lus: ["client.nom", "client.prenom", "client.naissance", "correction.mesures", "monture.prix", "mutuelle.organisme", "equipement.type", "equipement.type_optique"],
    valeurs: { type: "Lunettes" } };
  assert.deepEqual(nonReprisDansLot(c), ["Date de naissance", "Correction", "Prix de la monture (€)", "Type de dossier lunettes"]);
  assert.deepEqual(nonReprisDansLot({ lus: ["equipement.type"], valeurs: { type: "Autre" } }), ["Équipement principal"]);
});
