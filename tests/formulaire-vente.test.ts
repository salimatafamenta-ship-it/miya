// « Nouvelle vente » réglée par la créatrice : sans réglage rien ne change ; une question ajoutée, publiée, remplie,
// est enregistrée à part, affichée dans la fiche et écrite dans les instructions du robot.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  FORMULAIRES, VERROUILLES_INSCRIPTION, VERROUILLES_VENTE, ajouterBloc, ajouterChamp, changerDeBloc, definitionFormulaire, deplacer, differences,
  estVerrouille, etatVide, masquer, pourOpticien, problemesPublication, publier, questionsPourCondition, reglagesVides, reglerBloc, reglerChamp,
  renommerGroupe, supprimer, validerReglages, type BaseFormulaire, type Reglages,
} from "../lib/formulaires";
import {
  GROUPES_VENTE, baseVente, habillageChamp, idBloc, lignesQuestionsAjoutees, lireReponsesAjoutees, nomQuestion, pagesDeLaVente, pageDuBloc,
  lignesQuestionsDuDossier, questionsAjouteesDuDossier, questionsDuLot, questionsSansReponse, venteReglee, type ReponseVente,
} from "../lib/formulaire-vente";
import { CHAMPS_VENTE, IDS_CHAMPS, RUBRIQUES_VENTE, pagesVisibles } from "../lib/vente-formulaire";
import { formulaireDeLigne, controlerLot, type LigneLot } from "../lib/vente-lot";

const BASE = baseVente();
const DATE = "2026-12-21T09:00:00.000Z";
function gestes(...f: ((r: Reglages) => { reglages: Reglages; erreur?: string; id?: string })[]): Reglages {
  return f.reduce((r, g) => { const x = g(r); assert.equal(x.erreur, undefined, x.erreur); return x.reglages; }, reglagesVides());
}
const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const racine = process.cwd();
const ecran = readdirSync(join(racine, "app/espace/vente")).filter((f) => f.endsWith(".tsx"))
  .map((f) => readFileSync(join(racine, "app/espace/vente", f), "utf8")).join("\n");

test("la définition « vente » : six rubriques, leurs sous-pages et les champs que l'écran affiche", () => {
  assert.ok(definitionFormulaire("vente"));
  assert.deepEqual(FORMULAIRES.map((f) => f.cle), ["inscription", "vente", "dossier_existant", "tache_magasin"]);
  assert.deepEqual(GROUPES_VENTE.map((g) => g.n), [1, 2, 3, 4, 5, 6]);
  const pages = RUBRIQUES_VENTE.filter((r) => r.ecran === "un" && r.numero > 0).flatMap((r) => r.pages.map((p) => p.id));
  assert.deepEqual(BASE.blocs.map((b) => pageDuBloc(b.id)), pages);
  // Aucun identifiant de page ne se confond avec un champ (« equipement.articles » est les deux à l'écran)
  const champs = BASE.blocs.flatMap((b) => b.questions.map((q) => q.id));
  assert.ok(BASE.blocs.every((b) => !champs.includes(b.id)));
  for (const b of BASE.blocs) for (const q of b.questions) {
    assert.ok(IDS_CHAMPS.includes(q.id as never), q.id);
    assert.equal(CHAMPS_VENTE[q.id as keyof typeof CHAMPS_VENTE].page, pageDuBloc(b.id), q.id);
    assert.equal(q.label, CHAMPS_VENTE[q.id as keyof typeof CHAMPS_VENTE].libelle);
    assert.ok(q.partie, q.id);
    assert.ok(ecran.includes(`id="${q.id}"`) || q.id.startsWith("suite."), `champ réglable absent de l'écran : ${q.id}`);
  }
  // « Où en est le dossier ? » et « Plusieurs dossiers » ne sont pas dans l'éditeur
  assert.ok(!champs.some((id) => id.startsWith("depart.") || id.startsWith("lot.")));
  // Chaque verrou vise au moins un champ ; tout champ masquable est facultatif
  for (const v of VERROUILLES_VENTE) assert.ok(champs.some((id) => estVerrouille(id, [v])), v);
  for (const b of BASE.blocs) for (const q of b.questions) if (!estVerrouille(q.id, VERROUILLES_VENTE)) assert.ok(q.facultatif, q.id);
  assert.ok(estVerrouille("client.nom", VERROUILLES_VENTE) && !estVerrouille("client.email", VERROUILLES_VENTE));
  assert.deepEqual(problemesPublication(BASE, reglagesVides()), []);
});

test("sans réglage publié, Nouvelle vente est identique : même habillage, aucune question lue, rien d'écrit", () => {
  assert.equal(venteReglee(null), null);
  assert.equal(venteReglee(reglagesVides()), null);
  assert.equal(venteReglee(validerReglages(BASE, {}).reglages), null);
  for (const id of IDS_CHAMPS) {
    const def: { libelle: string; aide?: string } = CHAMPS_VENTE[id];
    assert.deepEqual(habillageChamp(null, id, def, {}), { titre: def.libelle, aides: def.aide ? [def.aide] : [], masque: false }, id);
    // Les libellés et aides propres à une situation restent ceux d'aujourd'hui
    assert.deepEqual(habillageChamp(null, id, def, { libelle: "Autre libellé", aide: null }), { titre: "Autre libellé", aides: [], masque: false });
    assert.deepEqual(habillageChamp(null, id, def, { aide: "Aide de la situation" }), { titre: def.libelle, aides: ["Aide de la situation"], masque: false });
  }
  // Mêmes champs envoyés : aucune réponse ajoutée lue, rien d'ajouté au dossier ni aux instructions
  assert.deepEqual(lireReponsesAjoutees(form({ nom: "DURAND", choix: "pec", "ajout:perso.x": "y" }), null, pagesDeLaVente("pec")), { reponses: [] });
  assert.equal(lignesQuestionsAjoutees([]), null);
  assert.deepEqual(questionsDuLot(null, "pec"), { parLigne: [], communes: [] });
  assert.deepEqual(questionsAjouteesDuDossier({ vente: { choix: "pec" } }), {});
  // Une ligne de lot sans question ajoutée part exactement comme avant
  const ligne: LigneLot = { id: "6f1d1c9e-1111-4a5b-8c9d-0123456789ab", numero: 1, beneficiaire: "DURAND Jean", equipement: "Lunettes", pieces: [] };
  assert.deepEqual([...formulaireDeLigne({ choix: "pec" }, ligne, "6f1d1c9e-2222-4a5b-8c9d-0123456789ab").keys()],
    ["choix", "vente_id", "titre", "type", "lot", "lot_ligne"]);
});

test("de la question ajoutée par la créatrice au dossier, à la fiche et aux instructions du robot", () => {
  const identite = idBloc("client.identite");
  let id = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, identite, "Nom du parrain", "texte", "t1"); id = g.id!; return g; },
    (x) => reglerChamp(BASE, x, id, { consigne: "Le noter dans la fiche client du logiciel", aide: "Si un client vous a recommandé" }),
    (x) => renommerGroupe(BASE, x, 2, "Client"),
    (x) => reglerChamp(BASE, x, "client.telephone", { label: "Portable du client" }),
    (x) => masquer(BASE, x, "client.email", true),
    (x) => deplacer(BASE, x, "client.prenom", -1),
    (x) => reglerBloc(BASE, x, identite, { intro: "Comme sur la carte Vitale." }),
  );
  assert.match(id, /^perso\./);
  const lignes = differences(BASE, reglagesVides(), r);
  assert.ok(lignes.includes("Titre de la rubrique modifié : « Client et visite » → « Client »"), lignes.join("\n"));
  assert.ok(lignes.some((l) => l.startsWith("Question ajoutée : « Nom du parrain »")));
  assert.deepEqual(problemesPublication(BASE, r), []);
  const etat = publier({ ...etatVide(), brouillon: r }, DATE);

  // Ce que l'écran de l'opticien reçoit : sans la consigne
  const ecranOpticien = venteReglee(pourOpticien(etat.publie))!;
  assert.equal(ecranOpticien.rubriques["2"], "Client");
  assert.deepEqual(ecranOpticien.champs["client.email"], { masque: true });
  assert.equal(ecranOpticien.champs["client.telephone"].libelle, "Portable du client");
  assert.equal(ecranOpticien.pages["client.identite"].intro, "Comme sur la carte Vitale.");
  assert.ok(ecranOpticien.rangs["client.prenom"] < ecranOpticien.rangs["client.nom"]);
  assert.deepEqual(ecranOpticien.questions.map((q) => [q.id, q.page, q.groupe, q.consigne]), [[id, "client.identite", 2, undefined]]);
  const t = habillageChamp(ecranOpticien, "client.telephone", CHAMPS_VENTE["client.telephone"], {});
  assert.equal(t.titre, "Portable du client");
  assert.equal(habillageChamp(ecranOpticien, "client.email", CHAMPS_VENTE["client.email"], {}).masque, true);

  // Ce que le serveur relit, consigne comprise : une question requise bloque l'envoi
  const serveur = venteReglee(etat.publie)!;
  const pages = pagesDeLaVente("pec");
  const sans = lireReponsesAjoutees(form({ nom: "DURAND", choix: "pec" }), serveur, pages);
  assert.ok("erreur" in sans && sans.erreur.includes("« Nom du parrain »") && sans.erreur.includes("rubrique « Client »"));
  const lue = lireReponsesAjoutees(form({ nom: "DURAND", choix: "pec", [nomQuestion(id)]: "  M. Martin\u0007 " }), serveur, pages);
  assert.ok("reponses" in lue);
  const attendu: ReponseVente = { id, libelle: "Nom du parrain", valeur: "M. Martin", rubrique: "Client", onglet: "vue-ensemble", consigne: "Le noter dans la fiche client du logiciel" };
  assert.deepEqual(lue.reponses, [attendu]);
  // Instructions du robot
  assert.equal(lignesQuestionsAjoutees(lue.reponses),
    "Informations ajoutées pour cette vente :\n- Nom du parrain : M. Martin. Ce que Miya doit en faire : Le noter dans la fiche client du logiciel");
  // Fiche du dossier : la réponse, dans l'onglet de sa rubrique, sans la consigne
  const champs = { mutuelle: "MGEN", vente: { choix: "pec", fiche: { client: { nom: "DURAND" } }, questionsAjoutees: lue.reponses } };
  assert.deepEqual(questionsAjouteesDuDossier(champs), { "vue-ensemble": [{ label: "Nom du parrain", valeur: "M. Martin" }] });
  // La clé à part n'écrase aucun champ d'origine de la vente
  assert.ok(!IDS_CHAMPS.some((x) => (CHAMPS_VENTE[x].noms as readonly string[]).includes("questionsAjoutees")));

  // Supprimée ou masquée après coup : rien n'est perdu pour le dossier déjà créé
  const apres = gestes(() => masquer(BASE, r, id, true));
  assert.equal(venteReglee(apres)!.questions.length, 0);
  assert.equal(supprimer(BASE, r, id).erreur, undefined);
  assert.deepEqual(questionsAjouteesDuDossier(champs), { "vue-ensemble": [{ label: "Nom du parrain", valeur: "M. Martin" }] });
  // Une mission lancée plus tard depuis le dossier relit les mêmes lignes, consigne comprise
  assert.equal(lignesQuestionsDuDossier(champs), lignesQuestionsAjoutees(lue.reponses));
});

test("les réponses relues dans le dossier pour une mission lancée plus tard : entrées abîmées ignorées", () => {
  assert.equal(lignesQuestionsDuDossier(null), null);
  assert.equal(lignesQuestionsDuDossier({ vente: { choix: "pec" } }), null);
  assert.equal(lignesQuestionsDuDossier({ vente: { questionsAjoutees: "abîmé" } }), null);
  const champs = { vente: { questionsAjoutees: [
    { libelle: "Options", valeur: ["Étui", 3, "Cordon"], onglet: "equipements" },
    { libelle: "Fin de droits", valeur: "2027-12-31", consigne: "  La reporter sur la demande  " },
    { libelle: "", valeur: "sans libellé" }, { libelle: "Vide", valeur: "" }, null,
  ] } };
  assert.equal(lignesQuestionsDuDossier(champs),
    "Informations ajoutées pour cette vente :\n- Options : Étui, Cordon\n- Fin de droits : 31/12/2027. Ce que Miya doit en faire : La reporter sur la demande");
});

test("seuls les réglages que l'écran applique sont permis ; les champs dont Miya se sert ne se masquent pas", () => {
  const r = reglagesVides();
  assert.match(masquer(BASE, r, "client.nom", true).erreur ?? "", /ne peut pas être masquée/);
  assert.match(masquer(BASE, r, "mutuelle.plateforme", true).erreur ?? "", /ne peut pas être masquée/);
  assert.match(masquer(BASE, r, idBloc("client.identite"), true).erreur ?? "", /restent affichées/);
  assert.match(ajouterBloc(BASE, r, 2, "Nouvelle page").erreur ?? "", /garde ses pages/);
  assert.match(reglerChamp(BASE, r, "mutuelle.couverture", { options: [...COUVERTURES_ESSAI] }).erreur ?? "", /garde ses choix/);
  assert.match(reglerChamp(BASE, r, "client.email", { facultatif: false }).erreur ?? "", /garde ses choix/);
  assert.match(reglerChamp(BASE, r, "client.email", { consigne: "x" }).erreur ?? "", /garde ses choix/);
  assert.match(changerDeBloc(BASE, r, "client.email", idBloc("client.visite")).erreur ?? "", /reste dans sa page/);
  assert.match(deplacer(BASE, r, idBloc("client.visite"), -1).erreur ?? "", /reste celui de Miya/);
  assert.match(reglerBloc(BASE, r, idBloc("documents.pieces"), { titre: "Mes pièces" }).erreur ?? "", /renommez plutôt la rubrique/);
  // L'ordre change à l'intérieur d'un même groupe de champs de l'écran
  assert.match(deplacer(BASE, r, "mutuelle.organisme", -1).erreur ?? "", /groupe de champs/);
  assert.equal(deplacer(BASE, r, "mutuelle.plateforme", -1).erreur, undefined);
  // Une condition ne vise qu'une question ajoutée
  const a = ajouterChamp(BASE, r, idBloc("mutuelle.organisme"), "Carte présentée ?", "oui_non", "t2");
  assert.deepEqual(questionsPourCondition(BASE, a.reglages, "x"), [{ id: a.id, label: "Carte présentée ?", options: ["Oui", "Non"] }]);
  assert.match(reglerChamp(BASE, a.reglages, a.id!, { condition: { champ: "mutuelle.couverture", valeur: "Sans mutuelle" } }).erreur ?? "", /autre question ajoutée/);
  assert.match(reglerChamp(BASE, a.reglages, a.id!, { autre: true }).erreur ?? "", /présentation de Miya/);
  // Un document forgé (navigateur, base) est nettoyé
  const v = validerReglages(BASE, {
    champs: { "client.nom": { masque: true, label: "Nom de famille" }, "client.email": { options: ["x"], consigne: "y", masque: true } },
    blocs: { [idBloc("client.identite")]: { masque: true, titre: "Identité du client" }, [idBloc("documents.pieces")]: { titre: "Pièces !" } },
    blocsAjoutes: [{ id: "p-x", groupe: 2, titre: "X" }], ordreBlocs: [idBloc("client.visite")],
    champsAjoutes: [{ id: "perso.y", bloc: idBloc("client.visite"), label: "Y", type: "choix", options: ["a", "b"], autre: true, forme: "cases", colonnes: 2, condition: { champ: "visite.choix", valeur: "" } }],
    groupes: { 2: { titre: "Client" }, 9: { titre: "?" } },
  });
  assert.deepEqual(v.reglages.champs, { "client.nom": { label: "Nom de famille" }, "client.email": { masque: true } });
  assert.deepEqual(v.reglages.blocs, { [idBloc("client.identite")]: { titre: "Identité du client" } });
  assert.deepEqual(v.reglages.blocsAjoutes, []);
  assert.deepEqual(v.reglages.ordreBlocs, []);
  assert.deepEqual(v.reglages.champsAjoutes, [{ id: "perso.y", bloc: idBloc("client.visite"), label: "Y", type: "choix", options: ["a", "b"] }]);
  assert.deepEqual(v.reglages.groupes, { 2: { titre: "Client" } });
  assert.ok(v.problemes.length > 0);
});
const COUVERTURES_ESSAI = ["Mutuelle avec tiers payant"];

test("l'inscription ne change pas : ni rubriques renommées, ni limites", () => {
  const base: BaseFormulaire = { blocs: [{ id: "a", onglet: 1, titre: "A", questions: [{ id: "q", label: "Q", type: "texte" }] }], groupes: [{ n: 1, titre: "Votre magasin" }], verrouilles: VERROUILLES_INSCRIPTION };
  const v = validerReglages(base, { groupes: { 1: { titre: "Magasin" } }, champs: { q: { consigne: "c", largeur: "large" } } });
  assert.equal(v.reglages.groupes, undefined);
  assert.deepEqual(v.reglages.champs, { q: { consigne: "c", largeur: "large" } });
  assert.match(renommerGroupe(base, reglagesVides(), 1, "Magasin").erreur ?? "", /ne se renomment pas/);
  assert.equal(ajouterBloc(base, reglagesVides(), 1, "Bloc", "s").erreur, undefined);
});

test("réponses contrôlées : nombre, date, choix proposés, condition, page non proposée pour ce départ", () => {
  let parent = "", enfant = "", nombre = "", date = "", multi = "", facture = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, idBloc("equipement.type"), "Port de lentilles la nuit ?", "oui_non", "a"); parent = g.id!; return g; },
    (x) => { const g = ajouterChamp(BASE, x, idBloc("equipement.type"), "Depuis combien d'années ?", "nombre", "b"); enfant = g.id!; return g; },
    (x) => reglerChamp(BASE, x, enfant, { condition: { champ: parent, valeur: "Oui" } }),
    (x) => { const g = ajouterChamp(BASE, x, idBloc("mutuelle.organisme"), "Nombre de cartes", "nombre", "c"); nombre = g.id!; return g; },
    (x) => reglerChamp(BASE, x, nombre, { facultatif: true }),
    (x) => { const g = ajouterChamp(BASE, x, idBloc("mutuelle.organisme"), "Fin de droits", "date", "d"); date = g.id!; return g; },
    (x) => reglerChamp(BASE, x, date, { facultatif: true }),
    (x) => { const g = ajouterChamp(BASE, x, idBloc("equipement.articles"), "Options", "multi", "e"); multi = g.id!; return g; },
    (x) => reglerChamp(BASE, x, multi, { options: ["Étui", "Cordon"], facultatif: true }),
    (x) => { const g = ajouterChamp(BASE, x, idBloc("apres_accord.suite"), "Facture à envoyer à", "texte", "f"); facture = g.id!; return g; },
  );
  const reglee = venteReglee(r)!;
  const pec = pagesDeLaVente("pec");
  const lire = (o: Record<string, string | string[]>, pages = pec) => lireReponsesAjoutees(form(o), reglee, pages);
  // Condition non remplie : la question enfant, requise, ne bloque pas
  const base = { [nomQuestion(parent)]: "Non", [nomQuestion(facture)]: "Le client" };
  assert.ok("reponses" in lire(base));
  const oui = lire({ ...base, [nomQuestion(parent)]: "Oui" });
  assert.ok("erreur" in oui && oui.erreur.includes("Depuis combien"));
  const ok = lire({ ...base, [nomQuestion(parent)]: "Oui", [nomQuestion(enfant)]: "12,5", [nomQuestion(date)]: "31/12/2027", [nomQuestion(multi)]: ["Étui", "Cordon", "Étui"] });
  assert.ok("reponses" in ok);
  // Dans l'ordre du formulaire : Mutuelle, puis Équipement, puis Après l'accord
  assert.deepEqual(ok.reponses.map((x) => [x.libelle, x.valeur, x.onglet]), [
    ["Fin de droits", "2027-12-31", "prise-en-charge"], ["Port de lentilles la nuit ?", "Oui", "equipements"],
    ["Depuis combien d'années ?", "12,5", "equipements"], ["Options", ["Étui", "Cordon"], "equipements"], ["Facture à envoyer à", "Le client", "facturation"],
  ]);
  assert.match(lignesQuestionsAjoutees(ok.reponses)!, /- Fin de droits : 31\/12\/2027\n[^]*- Options : Étui, Cordon\n/);
  assert.ok("erreur" in lire({ ...base, [nomQuestion(nombre)]: "deux" }));
  assert.ok("erreur" in lire({ ...base, [nomQuestion(date)]: "31/02/2027" }));
  assert.ok("erreur" in lire({ ...base, [nomQuestion(parent)]: "Peut-être" }));
  assert.ok("erreur" in lire({ ...base, [nomQuestion(multi)]: ["Étui", "Autre chose"] }));
  // Texte borné
  const long = lire({ ...base, [nomQuestion(facture)]: "x".repeat(5000) });
  assert.ok("reponses" in long && (long.reponses.at(-1)!.valeur as string).length === 500);
  // « Devis ou estimation » : pas d'« Après l'accord », la question requise de cette page ne bloque pas
  assert.ok(!pagesVisibles({ choix: "devis" }).includes("apres_accord.suite"));
  assert.ok("reponses" in lire({ [nomQuestion(parent)]: "Non" }, pagesDeLaVente("devis")));
});

test("Plusieurs dossiers : une question par ligne si elle dépend du client, une fois pour le lot sinon", () => {
  let ligneId = "", lotId = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, idBloc("client.identite"), "Nom du parrain", "texte", "a"); ligneId = g.id!; return g; },
    (x) => { const g = ajouterChamp(BASE, x, idBloc("recapitulatif.lancement"), "Opticien référent", "choix", "b"); lotId = g.id!; return g; },
    (x) => reglerChamp(BASE, x, lotId, { options: ["Anne", "Paul"] }),
  );
  const reglee = venteReglee(r)!;
  const { parLigne, communes } = questionsDuLot(reglee, "pec");
  assert.deepEqual(parLigne.map((q) => q.id), [ligneId]);
  assert.deepEqual(communes.map((q) => q.id), [lotId]);
  const pages = pagesDeLaVente("pec");
  assert.deepEqual(questionsSansReponse(communes, reglee.questions, {}, pages), ["Opticien référent"]);
  // Une ligne sans réponse attend seule ; renseignée, elle part avec sa réponse et celle du lot
  const l: LigneLot = { id: "6f1d1c9e-1111-4a5b-8c9d-0123456789ab", numero: 1, beneficiaire: "DURAND Jean", equipement: "Lunettes", mutuelle: "MGEN", pieces: [] };
  const manque = (x: LigneLot) => questionsSansReponse(parLigne, reglee.questions, { ...x.ajouts }, pages).map((q) => `« ${q} »`);
  assert.equal(controlerLot([l], undefined, [], manque)[0].etat, "a_completer");
  const pleine = { ...l, ajouts: { [ligneId]: ["M. Martin"], [lotId]: ["Anne"] } };
  assert.equal(controlerLot([pleine], undefined, [], manque)[0].etat, "pret");
  const f = formulaireDeLigne({ choix: "pec" }, pleine, "6f1d1c9e-2222-4a5b-8c9d-0123456789ab");
  const lue = lireReponsesAjoutees(f, reglee, pages);
  assert.ok("reponses" in lue);
  assert.deepEqual(lue.reponses.map((x) => x.valeur), ["M. Martin", "Anne"]);
});

test("Plusieurs dossiers : une question du lot qui suit la réponse d'une ligne se pose sur chaque ligne", () => {
  let parent = "", enfant = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, idBloc("client.identite"), "Client parrainé ?", "oui_non", "p"); parent = g.id!; return g; },
    (x) => { const g = ajouterChamp(BASE, x, idBloc("recapitulatif.lancement"), "Remise de parrainage", "texte", "e"); enfant = g.id!; return g; },
    (x) => reglerChamp(BASE, x, enfant, { condition: { champ: parent, valeur: "Oui" } }),
  );
  const { parLigne, communes } = questionsDuLot(venteReglee(r)!, "pec");
  assert.deepEqual(parLigne.map((q) => q.id), [parent, enfant]);
  assert.deepEqual(communes, []);
});
