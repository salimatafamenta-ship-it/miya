import { test } from "node:test";
import assert from "node:assert/strict";
import { COUVERTURES, RESPONSABLES_VERRES, TYPES_OPTIQUES, consigneCommande, estChoixVente, ligneCorrection, lireVente, suiteDeVente } from "../lib/vente";
import { choisirMethode, cleExigence, combinerPlans, conditionsManquantes, etapesPourVente, exigencesPoints, instantaneProcessus, pointSchema, type Methode, type TacheProcessus } from "../lib/points-depart";

function formulaire(champs: Record<string, string> = {}) {
  const f = new FormData();
  for (const [k,v] of Object.entries({ type: "Lunettes", ...champs })) f.set(k, v);
  return f;
}

test("Nouvelle vente : les champs de garanties devenus inapplicables sont ignorés côté serveur", () => {
  for (const couverture of COUVERTURES.slice(0, 2)) {
    const { vente } = lireVente(formulaire({ couverture, rechercher_garanties: "oui", apres_garanties: "directe" }));
    assert.equal(vente?.garanties, null);
  }
  assert.ok(lireVente(formulaire({ couverture: COUVERTURES[2] })).erreur);
  assert.equal(lireVente(formulaire({ couverture: COUVERTURES[2], rechercher_garanties: "non", apres_garanties: "directe" })).vente?.garanties, null);
  assert.deepEqual(lireVente(formulaire({ couverture: COUVERTURES[2], rechercher_garanties: "oui", apres_garanties: "validation" })).vente?.garanties,
    { apres: "validation", statut: "a_rechercher" });
  assert.ok(lireVente(formulaire({ couverture: COUVERTURES[2], rechercher_garanties: "oui" })).erreur);
});

test("une paire ordonnance et des corrections distinctes coexistent avec traitements indépendants", () => {
  const f = formulaire({ responsable_verres: RESPONSABLES_VERRES[0], avec_lentilles: "on", type_optique: TYPES_OPTIQUES[2] });
  for (const [id, transition, antireflet] of [["ordonnance", "Non", "Classique"], ["autre-1", "Oui", "Sans antireflet"], ["autre-2", "Non", "Filtre lumière bleue"]]) {
    f.append("paire", id);
    f.set(`paire_${id}_transition`, transition);
    f.set(`paire_${id}_antireflet`, antireflet);
    f.set(`paire_${id}_od_sphere`, "-2,25");
    f.set(`paire_${id}_og_sphere`, "-1,00");
  }
  assert.ok(lireVente(f).erreur);
  f.set("correction_autorisee", "on");
  const { vente } = lireVente(f);
  assert.equal(vente?.avecLentilles, true);
  assert.equal(vente?.typeOptique, TYPES_OPTIQUES[2]);
  assert.deepEqual(vente?.commande?.paires.map((p) => [p.source, p.transition, p.antireflet]),
    [["ordonnance", "Non", "Classique"], ["autre", "Oui", "Sans antireflet"], ["autre", "Non", "Filtre lumière bleue"]]);
  assert.ok(!(vente?.commande?.paires[0] && "od" in vente.commande.paires[0]));
  f.append("paire", "autre-1");
  assert.ok(lireVente(f).erreur);
  f.set("type", "Lentilles");
  const lentilles = lireVente(f).vente;
  assert.equal(lentilles?.commande, null);
  assert.equal(lentilles?.avecLentilles, false);
  assert.equal(lentilles?.typeOptique, null);
});

test("méthode : même plateforme, priorité magasin, ambiguïté et autre magasin bloqués", () => {
  const a = { competence_id: "client", methode_id: "my", magasin_id: null, plateforme: "MyEasy", variante: "" };
  const b = { ...a, methode_id: "privee", magasin_id: "look" };
  assert.equal(choisirMethode([a,b], "client", ["MyEasy"], "look")?.methode_id, "privee");
  assert.equal(choisirMethode([a,b], "client", ["MyEasy"], "autre")?.methode_id, "my");
  assert.equal(choisirMethode([a,b], "client", ["Optimum"], "look"), null);
  assert.equal(choisirMethode([a, { ...a, methode_id: "variante" }], "client", ["MyEasy"], "look"), null);
});

test("l’instantané fige les versions, applique Si/Sinon et signale les méthodes manquantes", () => {
  const tache = (id: string, etapes: unknown, site: string | null = null): TacheProcessus => ({
    id, titre: id, declencheur: id === "principal" ? "manuel" : "etape", site, etapes, procedure: "", updated_at: "v1",
  });
  const principal = tache("principal", [{ texte: "Client", brique: "client" },
    { texte: "Garanties", mode: "si", condition: "garanties" }, { texte: "Sans recherche", mode: "sinon", condition: "garanties" }]);
  const mini = tache("client", [{ texte: "Étape générale" }]);
  const my = tache("myeasy", [{ texte: "Recherche sur MyEasy" }], "MyEasy");
  const methodes: Methode[] = [{ competence_id: mini.id, methode_id: my.id, plateforme: "MyEasy", variante: "", magasin_id: null }];
  const vente = lireVente(formulaire()).vente!;
  const premier = instantaneProcessus(principal, [mini, my], methodes, ["MyEasy"], "look", vente);
  assert.deepEqual(premier.indisponibles, []);
  assert.equal(premier.plan.etapes[0].enfant?.id, "myeasy");
  assert.equal(premier.plan.etapes[0].enfant?.version, "v1");
  assert.equal(premier.plan.etapes[1].texte, "Sans recherche");
  my.updated_at = "v2";
  assert.equal(premier.plan.etapes[0].enfant?.version, "v1");
  assert.deepEqual(instantaneProcessus(principal, [mini, my], methodes, ["Optimum"], "look", vente).indisponibles, ["client"]);
  assert.deepEqual(instantaneProcessus(tache("principal", [{ texte: "Boucle", brique: "principal" }]), [principal], [], [], "look", vente).indisponibles, ["principal"]);
});

test("point de départ : prérequis libres et limites, sans règle historique obligatoire", () => {
  const point = { nom: "Après contrôle", description: "", heritage: "devis", processus_id: "12345678-0000-4000-8000-000000000001",
    requis: ["mutuelle"], documents: ["Ordonnance"], deja_realise: "Contrôle", position: 2, magasin_id: null, actif: true, publie: false };
  assert.equal(pointSchema.safeParse(point).success, true);
  const { heritage: _, ...autonome } = point;
  assert.equal(pointSchema.safeParse({ ...autonome, objectif: "Rapprocher le dossier", requis: ["Référence de vente"], documents: ["Relevé de remboursement"] }).success, true);
  assert.equal(pointSchema.safeParse({ ...autonome, requis: [" "] }).success, false);
  assert.equal(pointSchema.safeParse({ ...autonome, documents: ["x".repeat(101)] }).success, false);
  assert.equal(pointSchema.safeParse({ ...autonome, processus_id: "devis" }).success, false);
});

test("les points compatibles partagent leurs prérequis et leurs méthodes identiques", () => {
  assert.deepEqual(exigencesPoints([
    { requis: ["mutuelle", "Référence"], documents: ["Ordonnance"] },
    { requis: ["Référence"], documents: ["Ordonnance", "Devis"] },
  ]), { informations: ["mutuelle", "Référence"], documents: ["Ordonnance", "Devis"] });
  assert.notEqual(cleExigence("information", "Référence"), cleExigence("document", "Référence"));
  const methode = { id: "m", version: "1", titre: "Rechercher", site: "MyEasy", etapes: [], formation: "demo" };
  const processus = (id: string, version: string) => ({
    id, version, titre: id, site: null, etapes: [{ texte: "Rechercher", mode: "obligatoire", enfant: { ...methode, version } }],
  });
  const a = processus("a", "1"), b = processus("b", "1"), c = processus("c", "2");
  const plan = combinerPlans([a, b, a, c], "Parcours");
  assert.deepEqual(plan.etapes.map(({ enfant }) => enfant?.etapes.map((e) => e.enfant?.version)), [["1"], ["2"]]);
});

test("dossier existant : une condition non renseignée se bloque au lieu de choisir une branche", () => {
  const tache: TacheProcessus = {
    id: "p", titre: "Vérifier", site: null, declencheur: "manuel", procedure: null, updated_at: "1",
    etapes: [{ texte: "Couvrir", mode: "si", condition: "garanties" }],
  };
  const { plan } = instantaneProcessus(tache, [], [], [], "look", null);
  assert.match(plan.etapes[0].blocage ?? "", /choix de vente/);
});

test("un parcours générique évalue une donnée déclarée et respecte les dépendances", () => {
  const processus: TacheProcessus = {
    id: "p", titre: "Suivre un paiement", site: null, declencheur: "manuel", procedure: null, updated_at: "1",
    etapes: [
      { cle: "1", texte: "Enregistrer le règlement", mode: "si", condition_information: { champ: "Paiement", valeur: "Reçu" } },
      { cle: "2", texte: "Expliquer le retard", mode: "sinon", condition_information: { champ: "Paiement", valeur: "Reçu" } },
      { cle: "3", texte: "Confirmé", dependances: ["1"] },
    ],
  };
  const choisir = (infos: Record<string, string>) => instantaneProcessus(processus, [], [], [], "look", null, infos).plan.etapes;
  assert.deepEqual(choisir({ Paiement: "Reçu" }).map((e) => e.texte), ["Enregistrer le règlement", "Confirmé"]);
  assert.deepEqual(choisir({ Paiement: "En attente" }).map((e) => e.texte), ["Expliquer le retard", "Confirmé"]);
  assert.match(choisir({ Paiement: "En attente" })[1].blocage ?? "", /étape requise/);
  assert.match(choisir({})[0].blocage ?? "", /Information manquante/);
});


test("la condition d’un point refuse les données manquantes et l’incompatibilité entre points", () => {
  const points = [
    { nom: "Suivre", condition_information: { champ: "Paiement", valeur: "En attente" } },
    { nom: "Clore", condition_information: { champ: "Paiement", valeur: "Reçu" } },
  ];
  assert.deepEqual(conditionsManquantes(points, {}), ["Suivre", "Clore"]);
  assert.deepEqual(conditionsManquantes(points, { Paiement: "Reçu" }), ["Suivre"]);
  assert.deepEqual(conditionsManquantes(points.slice(0, 1), { Paiement: "En attente" }), []);
});

test("le point conserve le rejeu surveillé du processus formé avec un accès compatible", () => {
  const processus: TacheProcessus = {
    id: "p", titre: "Recherche", site: "MyEasy", declencheur: "manuel", procedure: null, updated_at: "1",
    etapes: [{ texte: "Chercher", proposition_surveillee: "demo" }],
  };
  const accessible = instantaneProcessus(processus, [], [], ["MyEasy"], "look", null).plan;
  assert.equal(combinerPlans([accessible], "Recherche").etapes[0].enfant?.formation, "demo");
  const bloque = instantaneProcessus(processus, [], [], [], "look", null).plan;
  assert.match(combinerPlans([bloque], "Recherche").etapes[0].blocage ?? "", /Accès/);
});

test("un point de départ saute vraiment les actions déjà faites", () => {
  const t = (id: string, etapes: unknown[], declencheur = "etape") => ({ id, titre: id, site: null, declencheur, procedure: "", etapes, updated_at: "v1" });
  const catalogue = [t("Connexion", [{ texte: "Se connecter" }]), t("Créer la visite", [{ texte: "Nouvelle visite" }]), t("Facturer", [{ texte: "Facturer" }])];
  const parcours = t("p", [{ texte: "Complément métier validé : règles" }, { texte: "", brique: "Connexion", cle: "c" },
    { texte: "", brique: "Créer la visite" }, { texte: "", brique: "Facturer", dependances: ["c"] }], "manuel");
  const noms = (deja: string) => instantaneProcessus(parcours, catalogue, [], [], "look", null, {}, deja).plan.etapes.map((e) => e.enfant?.titre ?? e.texte);
  assert.deepEqual(noms(""), ["Complément métier validé : règles", "Connexion", "Créer la visite", "Facturer"]);
  assert.deepEqual(noms("Déjà fait : Connexion ; Créer la visite. Miya commence à : Facturer."), ["Complément métier validé : règles", "Facturer"]);
  assert.deepEqual(noms("Déjà fait : autre chose."), ["Complément métier validé : règles", "Connexion", "Créer la visite", "Facturer"]);
  assert.equal(instantaneProcessus(parcours, catalogue, [], [], "look", null, {}, "Miya commence à : Facturer.").plan.etapes[1].blocage, undefined);
});

test("Confier à Miya : la demande part vers le robot quel que soit le responsable de la commande des verres", () => {
  const lance = { lancer: true, parcours: false, echecsDocuments: 0 };
  for (const responsable of RESPONSABLES_VERRES) {
    const f = formulaire({ responsable_verres: responsable });
    if (responsable === RESPONSABLES_VERRES[0]) {
      f.append("paire", "ordonnance");
      f.set("paire_ordonnance_transition", "Non");
      f.set("paire_ordonnance_antireflet", "Classique");
    }
    const { vente } = lireVente(f);
    assert.ok(vente, responsable);
    assert.deepEqual(suiteDeVente(vente, lance), { suite: "mission" }, responsable);
    // Le choix est dit en clair au robot, et seule « Miya commande » lui confie une commande
    const consigne = consigneCommande(vente);
    assert.ok(consigne?.startsWith("Commande des verres : "), responsable);
    assert.equal(/AUCUNE commande|aucune commande/.test(consigne ?? ""), responsable !== RESPONSABLES_VERRES[0], responsable);
  }
});

test("Confier à Miya : sans lancement rien ne part, et les cas à préparer d’abord restent une tâche", () => {
  const vente = lireVente(formulaire({ responsable_verres: RESPONSABLES_VERRES[1] })).vente!;
  assert.deepEqual(suiteDeVente(vente, { lancer: false, parcours: false, echecsDocuments: 0 }), { suite: "aucune" });
  assert.deepEqual(suiteDeVente(vente, { lancer: true, parcours: true, echecsDocuments: 0 }), { suite: "preparation", motifs: ["point de départ personnalisé"] });
  assert.deepEqual(suiteDeVente(vente, { lancer: true, parcours: false, echecsDocuments: 2 }), { suite: "preparation", motifs: ["pièce non enregistrée"] });
  const derogation = lireVente(formulaire({ type_optique: TYPES_OPTIQUES[1] })).vente!;
  assert.deepEqual(suiteDeVente(derogation, { lancer: true, parcours: false, echecsDocuments: 0 }), { suite: "preparation", motifs: ["dérogation"] });
  const sansTiersPayant = lireVente(formulaire({ couverture: COUVERTURES[2], rechercher_garanties: "oui", apres_garanties: "validation" })).vente!;
  assert.deepEqual(suiteDeVente(sansTiersPayant, { lancer: true, parcours: false, echecsDocuments: 0 }), { suite: "preparation", motifs: ["vente sans tiers payant"] });
  // Lentilles ou autre : pas de commande de verres, donc pas de consigne
  assert.equal(consigneCommande(lireVente(formulaire({ type: "Lentilles" })).vente!), null);
});

test("le robot ne reçoit que les blocs « seulement si » du parcours qui concernent la vente", () => {
  // Les quatre blocs du parcours « Vente · Lunettes ou lentilles avec PEC »
  const parcours = [
    { texte: "Connexion" },
    { texte: "Renouvellement adapté", mode: "si" as const, condition: "ra" as const },
    { texte: "Lentilles", mode: "si" as const, condition: "lentilles" as const },
    { texte: "Visite, ordonnance, équipement, demande" },
    { texte: "Facturation C2S", mode: "si" as const, condition: "css" as const },
    { texte: "Sans C2S", mode: "sinon" as const, condition: "css" as const },
  ];
  const textes = (champs: Record<string, string>) => etapesPourVente(parcours, lireVente(formulaire(champs)).vente!).map((e) => e.texte);
  // Lunettes, nouvelle ordonnance, mutuelle avec tiers payant : ni RA, ni lentilles, ni facturation C2S
  assert.deepEqual(textes({ couverture: COUVERTURES[1] }), ["Connexion", "Visite, ordonnance, équipement, demande", "Sans C2S"]);
  // Client C2S : le bloc de facturation reste, son « sinon » part
  assert.deepEqual(textes({ couverture: COUVERTURES[0] }), ["Connexion", "Visite, ordonnance, équipement, demande", "Facturation C2S"]);
  // Vente de lentilles : le bloc lentilles reste
  assert.deepEqual(textes({ type: "Lentilles", couverture: COUVERTURES[1] }), ["Connexion", "Lentilles", "Visite, ordonnance, équipement, demande", "Sans C2S"]);
  // Renouvellement adapté : le bloc RA reste
  assert.ok(textes({ type_optique: TYPES_OPTIQUES[2], couverture: COUVERTURES[1] }).includes("Renouvellement adapté"));
  // Une étape sans condition n'est jamais retirée
  assert.equal(etapesPourVente([{ texte: "A" }, { texte: "B", mode: "si" as const }], lireVente(formulaire()).vente!).length, 2);
});

test("les choix de vente relus depuis la base sont reconnus, tout le reste est refusé", () => {
  assert.ok(estChoixVente(lireVente(formulaire({ couverture: COUVERTURES[1] })).vente));
  assert.ok(estChoixVente(JSON.parse(JSON.stringify(lireVente(formulaire({ couverture: COUVERTURES[1] })).vente))));
  for (const v of [null, undefined, "", {}, { equipement: "Lunettes" }, { equipement: "Lunettes", couverture: "?" }, { equipement: "Vélo", couverture: COUVERTURES[1] }])
    assert.equal(estChoixVente(v), false);
});

test("correction : le robot lit l’ordonnance jointe au lieu de la demander à chaque prise en charge", () => {
  // Saisie par l'opticien : elle est transmise telle quelle
  assert.equal(ligneCorrection({ od: "-1.25", og: "", ra: false, piecesJointes: true }), "Correction : OD -1.25 ; OG non fournie");
  assert.equal(ligneCorrection({ od: "+2", og: "+2.25", ra: true, piecesJointes: false }), "Nouvelle correction : OD +2 ; OG +2.25");
  // Prise en charge ordinaire avec pièces : lire l'ordonnance, sans s'arrêter
  const avecPieces = ligneCorrection({ od: "", og: "", ra: false, piecesJointes: true });
  assert.match(avecPieces, /à lire sur l'ordonnance jointe/);
  assert.doesNotMatch(avecPieces, /NON FOURNIE/);
  // Sans pièce : reprendre la visite existante avant de demander
  assert.match(ligneCorrection({ od: "", og: "", ra: false, piecesJointes: false }), /visite existante/);
  // Renouvellement adapté : la nouvelle correction vient de l'opticien, Miya ne l'invente pas
  assert.match(ligneCorrection({ od: "", og: "", ra: true, piecesJointes: true }), /NON FOURNIE/);
});
