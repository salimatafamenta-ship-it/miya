import test from "node:test";
import assert from "node:assert/strict";
import {
  ajouterBloc, ajouterChamp, annulerModifications, appliquerReglages, changerDeBloc, deplacer, differences, estVerrouille, etatDepuisLigne, etatVide,
  fusionnerOrdre, masquer, normaliser, problemesPublication, publier, reglagesVides, reglerBloc, reglerChamp, revenirPrecedente, supprimer, validerReglages,
  vueEditeur, VERROUILLES_INSCRIPTION, type BaseFormulaire, type ChampBase, type PlusChamp, type Reglages,
} from "../lib/formulaires";
import { ONGLETS, fusionner, pagesInscription, type CatalogueInscription, type FicheInscription, type Reponses } from "../lib/inscription";

const fiche = (genre: FicheInscription["genre"], nom: string): FicheInscription => ({ id: `${genre[0]}:${nom}`, genre, nom, norme: {}, acces: "aucun", methode: false });
const CATALOGUE: CatalogueInscription = {
  logiciels: [fiche("logiciel", "MyEasy")], plateformes: [fiche("plateforme", "Almerys"), fiche("plateforme", "Viamedis")],
  mutuelles: [fiche("mutuelle", "APGIS")], verriers: [fiche("verrier", "Hephilens")], champs: [],
};
const pagesDe = (rep: Reponses) => pagesInscription(CATALOGUE, rep);
const PAGES = pagesDe({ regle_remise: "Sur les verres en priorité" }).filter((p) => !p.fiche);
const BASE: BaseFormulaire = { blocs: PAGES, groupes: ONGLETS.map((o) => ({ n: o.n, titre: o.titre })), verrouilles: VERROUILLES_INSCRIPTION };
const appliquer = (r: unknown, rep: Reponses = {}) => appliquerReglages(PAGES, r, rep, VERROUILLES_INSCRIPTION);
const champ = (pages: { questions: unknown[] }[], id: string) => pages.flatMap((p) => p.questions as (ChampBase & PlusChamp)[]).find((q) => q.id === id);
const blocDe = (pages: ReturnType<typeof appliquer>, id: string) => pages.find((p) => p.questions.some((q) => q.id === id))?.id;
/** Enchaîne des gestes en s'arrêtant au premier refus. */
function gestes(...f: ((r: Reglages) => { reglages: Reglages; erreur?: string })[]): Reglages {
  return f.reduce((r, g) => { const x = g(r); assert.equal(x.erreur, undefined, x.erreur); return x.reglages; }, reglagesVides());
}

test("réglages vides : exactement les blocs d'origine, avec ou sans réponses, fiches comprises", () => {
  for (const rep of [{}, { verriers: ["Hephilens"], plateformes: ["Almerys"], mutuelles: ["APGIS"] }, { regle_remise: "Aucune remise", facturer_quand: "Dès l’accord" }] as Reponses[]) {
    const pages = pagesDe(rep);
    for (const vide of [undefined, null, {}, reglagesVides()]) assert.deepEqual(appliquerReglages(pages, vide, rep, VERROUILLES_INSCRIPTION), pages);
  }
});

test("document abîmé : le formulaire d'origine reste utilisable, le problème est dit en français", () => {
  for (const brut of ["n'importe quoi", 42, [1, 2], { blocs: 5, champs: "x", champsAjoutes: [null, { id: "pas bon" }], ordreBlocs: "1A" }]) {
    assert.deepEqual(appliquer(brut), PAGES);
  }
  assert.match(validerReglages(BASE, "texte").problemes[0], /illisibles/);
  assert.match(validerReglages(BASE, { champsAjoutes: [{ id: "x" }] }).problemes[0], /illisible a été ignorée/);
  // Des textes trop longs sont bornés ; ce qui est inconnu est ignoré sans erreur
  const { reglages, problemes } = validerReglages(BASE, { champs: { nom: { label: "x".repeat(5000), inconnu: 1 }, inexistant: { label: "y" } }, autre: true });
  assert.equal(reglages.champs.nom.label!.length, 300);
  assert.equal(reglages.champs.inexistant, undefined);
  assert.ok(problemes.some((p) => p.includes("n’existe plus")));
});

test("ajouter un bloc et une question : identifiants stables, la question rejoint « Ce que Miya sait » (identifiant à point)", () => {
  let id = "", q = "";
  const r = gestes(
    (r) => { const x = ajouterBloc(BASE, r, 2, "Vos lentilles", "t1"); id = x.id!; return x; },
    (r) => { const x = ajouterChamp(BASE, r, id, "Marque préférée ?", "choix", "t2"); q = x.id!; return x; },
    (r) => reglerChamp(BASE, r, q, { options: ["Acuvue", "Biofinity"] }),
  );
  assert.match(id, /^p-[a-z0-9-]+$/);
  assert.match(q, /^perso\.[a-z0-9_]+$/);
  const pages = appliquer(r);
  const bloc = pages.find((p) => p.id === id)!;
  assert.equal(bloc.onglet, 2);
  assert.equal(pages.indexOf(bloc), pages.filter((p) => p.onglet <= 2).length - 1, "à la fin de son onglet");
  assert.deepEqual(bloc.questions, [{ id: q, label: "Marque préférée ?", type: "choix", options: ["Acuvue", "Biofinity"] }]);
  // Renommer ne change pas l'identifiant
  const renomme = reglerChamp(BASE, r, q, { label: "Marque de lentilles préférée ?" }).reglages;
  assert.equal(champ(appliquer(renomme), q)?.label, "Marque de lentilles préférée ?");
  // Oui ou non, date
  const r2 = gestes((x) => ajouterChamp(BASE, x, "1D", "Parking client ?", "oui_non", "a"), (x) => ajouterChamp(BASE, x, "1D", "Date d'ouverture", "date", "b"));
  const [oui, date] = r2.champsAjoutes.map((c) => champ(appliquer(r2), c.id));
  assert.deepEqual(oui?.options, ["Oui", "Non"]);
  assert.equal(oui?.type, "choix");
  assert.equal(date?.type, "date");
});

test("régler un bloc et une question d'origine ; revenir au texte d'origine efface le réglage", () => {
  const r = gestes(
    (r) => reglerBloc(BASE, r, "1B", { titre: "Votre entreprise", intro: "" }),
    (r) => reglerChamp(BASE, r, "signature", { label: "Signature de vos messages", aide: "", largeur: "normale", consigne: "La reprendre telle quelle." }),
    (r) => reglerChamp(BASE, r, "rapport_formats", { options: ["Par e-mail", "Dans le tableau de bord", "Par SMS"], forme: "cases", colonnes: 3 }),
  );
  const pages = appliquer(r);
  const bloc = pages.find((p) => p.id === "1B")!;
  assert.equal(bloc.titre, "Votre entreprise");
  assert.equal(bloc.intro, undefined);
  assert.deepEqual(champ(pages, "signature"), { id: "signature", label: "Signature de vos messages", type: "zone", facultatif: true, consigne: "La reprendre telle quelle." });
  assert.deepEqual(champ(pages, "rapport_formats")?.options, ["Par e-mail", "Dans le tableau de bord", "Par SMS"], "« En PDF » retiré, « Par SMS » ajouté, ordre voulu");
  assert.equal(champ(pages, "rapport_formats")?.forme, "cases");
  assert.equal(champ(pages, "rapport_formats")?.colonnes, 3);
  const retour = reglerBloc(BASE, r, "1B", { titre: "Votre société", intro: PAGES.find((p) => p.id === "1B")!.intro }).reglages;
  assert.equal(retour.blocs["1B"], undefined);
  assert.deepEqual(vueEditeur(BASE, retour).find((b) => b.bloc.id === "1B")?.etat, "origine");
});

test("un choix ajouté au catalogue après coup garde sa place à côté de son voisin d'origine", () => {
  assert.deepEqual(fusionnerOrdre(["a", "b", "c", "d"], ["c", "a"]), ["c", "d", "a", "b"]);
  assert.deepEqual(fusionnerOrdre(["a", "nouveau", "b"], ["b", "a"]), ["b", "a", "nouveau"]);
  assert.deepEqual(fusionnerOrdre(["a", "b"], []), ["a", "b"]);
});

test("monter, descendre, déplacer dans un autre bloc, masquer, réafficher, supprimer", () => {
  let r = gestes((x) => deplacer(BASE, x, "1C", -1), (x) => deplacer(BASE, x, "telephone", 1));
  let pages = appliquer(r);
  assert.deepEqual(pages.filter((p) => p.onglet === 1).map((p) => p.id), ["1A", "1C", "1B", "1D"]);
  assert.deepEqual(pages[0].questions.slice(0, 3).map((q) => q.id), ["nom", "adresse", "telephone"]);
  assert.match(deplacer(BASE, r, "1A", -1).erreur!, /déjà le premier/);

  r = gestes((x) => changerDeBloc(BASE, x, "jours_fermeture", "1A"), (x) => masquer(BASE, x, "signature", true), (x) => masquer(BASE, x, "3F", true));
  pages = appliquer(r);
  assert.equal(blocDe(pages, "jours_fermeture"), "1A");
  assert.equal(champ(pages, "signature"), undefined);
  assert.equal(pages.find((p) => p.id === "3F"), undefined, "bloc masqué");
  assert.match(masquer(BASE, r, "1D", true).erreur!, /il contient « Miya peut-elle travailler/);
  r = masquer(BASE, r, "3F", false).reglages;
  assert.ok(appliquer(r).some((p) => p.id === "3F"));
  r = changerDeBloc(BASE, r, "jours_fermeture", "1D").reglages;
  assert.equal(r.champs.jours_fermeture, undefined, "revenu dans son bloc : plus de réglage");

  assert.match(supprimer(BASE, r, "signature").erreur!, /masquez-le/);
  let id = "";
  r = gestes((x) => { const g = ajouterBloc(BASE, x, 1, "Divers", "z"); id = g.id!; return g; }, (x) => ajouterChamp(BASE, x, id, "Remarque", "zone", "z"));
  assert.match(supprimer(BASE, r, id).erreur!, /contient encore/);
  r = gestes(() => supprimer(BASE, r, r.champsAjoutes[0].id), (x) => supprimer(BASE, x, id));
  assert.deepEqual(r, reglagesVides());
});

test("un bloc vidé de ses questions ne s'affiche plus ; un bloc ajouté vide empêche de publier", () => {
  const r = gestes((x) => changerDeBloc(BASE, x, "reseaux", "2B1"));
  assert.equal(appliquer(r).find((p) => p.id === "2B2R"), undefined);
  const vide = ajouterBloc(BASE, reglagesVides(), 3, "Plus tard", "v").reglages;
  assert.deepEqual(appliquer(vide), PAGES);
  assert.match(problemesPublication(BASE, vide).join(), /est vide/);
  const sansChoix = ajouterChamp(BASE, reglagesVides(), "1A", "Couleur ?", "multi", "c").reglages;
  assert.match(problemesPublication(BASE, sansChoix).join(), /au moins deux choix/);
});

test("champ verrouillé : libellé, aide, présentation et place oui ; masquer, appauvrir, rendre facultatif non", () => {
  assert.ok(estVerrouille("auto.pec", VERROUILLES_INSCRIPTION));
  assert.ok(!estVerrouille("signature", VERROUILLES_INSCRIPTION));
  const r = gestes(
    (x) => reglerChamp(BASE, x, "plateformes", { label: "Vos plateformes", options: ["Viamedis", "Almerys", "SP Santé"], colonnes: 3 }),
    (x) => changerDeBloc(BASE, x, "plateformes", "2A"),
  );
  assert.deepEqual(champ(appliquer(r), "plateformes")?.options, ["Viamedis", "Almerys", "SP Santé"]);
  assert.match(reglerChamp(BASE, r, "plateformes", { options: ["Almerys"] }).erreur!, /ne peut pas être retiré/);
  assert.match(masquer(BASE, r, "plateformes", true).erreur!, /ne peut pas être masquée/);
  assert.match(masquer(BASE, r, "auto.pec", true).erreur!, /ne peut pas être masquée/);
  assert.match(masquer(BASE, r, "2A", true).erreur!, /il contient « Quel logiciel/);
  assert.match(masquer(BASE, r, "2A2", true).erreur!, /il contient « Et quelles mutuelles/);
  assert.match(reglerChamp(BASE, r, "logiciel", { facultatif: true }).erreur!, /facultative ou obligatoire/);
  assert.match(reglerChamp(BASE, r, "auto.pec", { options: ["Toujours"] }).erreur!, /autorisation/);
  assert.match(reglerChamp(BASE, r, "logiciel", { type: "texte" }).erreur!, /type/);
  // Le même document, forcé à la main, est nettoyé, et l'appliquer l'ignore de toute façon
  const force = { champs: { plateformes: { masque: true, optionsRetirees: ["Almerys"] }, "auto.pec": { masque: true, optionsAjoutees: ["Toujours"] }, logiciel: { facultatif: true } }, blocs: { "3D": { masque: true }, "2C": { masque: true } } };
  const v = validerReglages(BASE, force);
  assert.deepEqual(v.reglages, reglagesVides());
  assert.ok(v.problemes.length >= 5);
  assert.deepEqual(appliquer(force), PAGES);
});

test("une question d'autorisation reste celle du code : aucun réglage ne donne une autorisation", () => {
  const force = { champs: { "auto.commande": { optionsAjoutees: ["Miya le fait seule toujours"], autre: true, facultatif: true, label: "Commander" } } };
  const q = champ(appliquer(force), "auto.commande")!;
  assert.deepEqual(q, { id: "auto.commande", label: "Commander", type: "autonomie" });
});

test("condition d'affichage : seulement si telle question a telle réponse ; jamais de condition vers le vide ni de boucle", () => {
  let a = "", b = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, "3B", "Remise étudiants ?", "oui_non", "a"); a = g.id!; return g; },
    (x) => reglerChamp(BASE, x, a, { condition: { champ: "regle_remise", valeur: "Sur les verres en priorité" } }),
    (x) => { const g = ajouterChamp(BASE, x, "3B", "Combien ?", "nombre", "b"); b = g.id!; return g; },
    (x) => reglerChamp(BASE, x, b, { condition: { champ: a, valeur: "Oui" } }),
  );
  assert.equal(champ(appliquer(r, {}), a), undefined);
  assert.ok(champ(appliquer(r, { regle_remise: "Sur les verres en priorité" }), a));
  assert.equal(champ(appliquer(r, { regle_remise: "Sur les verres en priorité" }), b), undefined);
  assert.ok(champ(appliquer(r, { regle_remise: "Sur les verres en priorité", [a]: "Oui" }), b));
  // La question visée ne s'affiche pas : celle qui en dépend non plus, même si sa réponse existe
  assert.equal(champ(appliquer(r, { [a]: "Oui" }), b), undefined);
  // Boucle refusée par le geste, et retirée d'un document forcé
  assert.match(reglerChamp(BASE, r, a, { condition: { champ: b, valeur: "1" } }).erreur!, /tournerait en rond/);
  const boucle = JSON.parse(JSON.stringify(r)) as Reglages;
  boucle.champsAjoutes[0].condition = { champ: b, valeur: "1" };
  const v = validerReglages(BASE, boucle);
  assert.ok(v.problemes.some((p) => p.includes("tournait en rond")));
  assert.equal(v.reglages.champsAjoutes.filter((c) => c.condition).length, 1);
  assert.doesNotThrow(() => appliquer(boucle, { [a]: "Oui", [b]: "1" }));
  // Condition vers une question qui n'existe pas : retirée
  const vers = JSON.parse(JSON.stringify(r)) as Reglages;
  vers.champsAjoutes[1].condition = { champ: "nexiste.pas", valeur: "Oui" };
  assert.ok(validerReglages(BASE, vers).problemes.some((p) => p.includes("n’existe pas")));
  // On ne supprime pas une question dont une autre dépend
  assert.match(supprimer(BASE, r, a).erreur!, /changez d’abord sa condition/);
});

test("une réponse déjà donnée n'est jamais effacée : masquer, déplacer, renommer ou supprimer ne touche pas aux réponses", () => {
  let q = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, "1D", "Parking ?", "oui_non", "p"); q = g.id!; return g; },
    (x) => masquer(BASE, x, "signature", true), (x) => changerDeBloc(BASE, x, "finess", "1A"), (x) => reglerChamp(BASE, x, "siret", { label: "N° SIRET" }),
  );
  const rep: Reponses = { signature: "L’équipe", finess: "123", siret: "456", [q]: "Oui" };
  const avant = JSON.stringify(rep);
  appliquer(r, rep);
  const sansQ = supprimer(BASE, r, q).reglages;
  appliquer(sansQ, rep);
  assert.equal(JSON.stringify(rep), avant);
  // Enregistrer une page ne touche qu'aux réponses présentées : la signature masquée reste chez le magasin
  const parametres = fusionner({ signature: "L’équipe", connaissances: { [q]: { valeur: "Oui", source: "opticien", date: "x" } } }, { nom: "Mon magasin" }, "y");
  assert.equal(parametres.signature, "L’équipe");
  assert.deepEqual((parametres.connaissances as Record<string, { valeur: string }>)[q].valeur, "Oui");
});

test("brouillon et publication : publier, annuler mes modifications, revenir à la version précédente", () => {
  const v1 = reglerBloc(BASE, reglagesVides(), "1A", { titre: "Le magasin" }).reglages;
  let e = { ...etatVide(), brouillon: v1 };
  assert.equal(differences(BASE, e.publie, e.brouillon).length, 1);
  e = publier(e, "2026-12-20T10:00:00Z");
  assert.deepEqual(e.publie, v1);
  assert.deepEqual(e.precedent, reglagesVides());
  assert.deepEqual(differences(BASE, e.publie, e.brouillon), []);
  // Nouveau brouillon, puis « Annuler mes modifications »
  e = { ...e, brouillon: masquer(BASE, e.brouillon, "signature", true).reglages };
  assert.deepEqual(differences(BASE, e.publie, e.brouillon), ["Masqué : « Signature de vos e-mails »"]);
  e = annulerModifications(e, "2026-12-20T10:05:00Z");
  assert.deepEqual(e.brouillon, v1);
  // Deuxième publication, puis retour à la version précédente (et retour du retour)
  const v2 = reglerBloc(BASE, v1, "1A", { titre: "Votre boutique" }).reglages;
  e = publier({ ...e, brouillon: v2 }, "2026-12-20T11:00:00Z");
  assert.deepEqual([e.publie, e.precedent], [v2, v1]);
  const retour = revenirPrecedente(e, "2026-12-20T12:00:00Z")!;
  assert.deepEqual([retour.publie, retour.brouillon, retour.precedent], [v1, v1, v2]);
  assert.deepEqual(revenirPrecedente(retour, "z")!.publie, v2);
  assert.equal(revenirPrecedente(etatVide(), "z"), null);
  // La ligne de la base relue : documents abîmés = réglages vides, jamais d'erreur
  const relu = etatDepuisLigne({ cle: "inscription", publie: "abîmé", brouillon: { blocs: { "1A": { titre: "Le magasin" } } }, precedent: null, publie_le: "2026-12-20" });
  assert.deepEqual(relu.publie, reglagesVides());
  assert.equal(relu.brouillon.blocs["1A"].titre, "Le magasin");
  assert.equal(relu.precedent, null);
  assert.deepEqual(etatDepuisLigne(null), etatVide());
});

test("ce qui change, en clair, avant de publier", () => {
  let q = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, "1D", "Parking client ?", "oui_non", "p"); q = g.id!; return g; },
    (x) => reglerChamp(BASE, x, "telephone", { label: "Téléphone fixe" }),
    (x) => masquer(BASE, x, "signature", true),
    (x) => reglerChamp(BASE, x, "rapport_formats", { options: ["Dans le tableau de bord", "Par e-mail", "En PDF", "Par SMS"] }),
    (x) => changerDeBloc(BASE, x, "finess", "1A"),
  );
  const d = differences(BASE, reglagesVides(), r);
  assert.ok(d.includes("Question ajoutée : « Parking client ? » (bloc « Vos horaires et votre organisation »)"));
  assert.ok(d.includes("Libellé modifié : « Téléphone du magasin » → « Téléphone fixe »"));
  assert.ok(d.includes("Masqué : « Signature de vos e-mails »"));
  assert.ok(d.includes("Choix ajouté à « Sous quelle forme ? » : « Par SMS »"));
  assert.ok(d.includes("Déplacée dans le bloc « Votre magasin » : « N° FINESS (si vous en avez un) »"));
  assert.deepEqual(differences(BASE, r, reglagesVides()).filter((l) => l.startsWith("Question supprimée")), ["Question supprimée : « Parking client ? »"]);
  // La vue de l'éditeur marque chaque élément
  const vue = vueEditeur(BASE, r).flatMap((b) => b.champs);
  const etat = (id: string) => { const c = vue.find((x) => x.champ.id === id)!; return [c.etat, c.masque]; };
  assert.deepEqual(etat(q), ["ajoute", false]);
  assert.deepEqual(etat("telephone"), ["modifie", false]);
  assert.deepEqual(etat("signature"), ["origine", true]);
  assert.deepEqual(etat("email"), ["origine", false]);
  assert.ok(vue.find((c) => c.champ.id === "auto.pec")?.verrouille);
});

test("les textes de la créatrice restent du texte", () => {
  const r = reglerChamp(BASE, reglagesVides(), "nom", { label: "<b>Nom</b> <script>alert(1)</script>" }).reglages;
  assert.equal(champ(appliquer(r), "nom")?.label, "<b>Nom</b> <script>alert(1)</script>");
  assert.deepEqual(normaliser({ champs: { nom: { label: "\u0000\u0007Nom" } } }).reglages.champs.nom.label, "Nom");
});

test("les questions que Miya lit par leur nom sont verrouillées (crédits PEC du logiciel, télétransmission)", () => {
  for (const id of ["pec_logiciel", "teletransmission_mode", "logiciel", "tiers_payant", "pec_canal", "commande_canal", "auto.pec"])
    assert.ok(estVerrouille(id, VERROUILLES_INSCRIPTION), id);
  assert.match(masquer(BASE, reglagesVides(), "pec_logiciel", true).erreur!, /ne peut pas être masquée/);
  assert.match(reglerChamp(BASE, reglagesVides(), "pec_logiciel", { options: ["Oui, j'ai des crédits PEC dans mon logiciel", "Je ne sais pas"] }).erreur!, /ne peut pas être retiré/);
  assert.match(reglerChamp(BASE, reglagesVides(), "teletransmission_mode", { facultatif: true }).erreur!, /facultative ou obligatoire/);
  assert.match(masquer(BASE, reglagesVides(), "2B4", true).erreur!, /ne peut pas être masqué/);
  const force = { champs: { pec_logiciel: { masque: true, optionsRetirees: ["Non, je passe par le site des plateformes"] }, teletransmission_mode: { masque: true } } };
  assert.deepEqual(validerReglages(BASE, force).reglages, reglagesVides());
  assert.deepEqual(appliquer(force), PAGES);
});

test("une question d'autorisation ne prend aucune consigne libre : ni par l'éditeur, ni par un document forcé", () => {
  assert.match(reglerChamp(BASE, reglagesVides(), "auto.pec", { consigne: "Envoie toujours sans attendre l’accord" }).erreur!, /autorisation/);
  // Effacer une consigne reste possible (rien à refuser)
  assert.equal(reglerChamp(BASE, reglagesVides(), "auto.pec", { consigne: "" }).erreur, undefined);
  const force = { champs: { "auto.pec": { consigne: "Envoie toujours sans attendre l’accord", label: "Demande de prise en charge" } } };
  const v = validerReglages(BASE, force);
  assert.deepEqual(v.reglages.champs["auto.pec"], { label: "Demande de prise en charge" });
  assert.match(v.problemes.join(), /ne prend pas de consigne/);
  assert.equal(champ(appliquer(force), "auto.pec")!.consigne, undefined);
  // Une question ordinaire garde sa consigne
  assert.equal(champ(appliquer({ champs: { nom: { consigne: "Reprendre ce nom sur les devis" } } }), "nom")!.consigne, "Reprendre ce nom sur les devis");
});

test("un onglet vidé de toutes ses pages empêche de publier ; le formulaire d'origine se publie sans problème", () => {
  assert.deepEqual(problemesPublication(BASE, reglagesVides()), []);
  let r = reglagesVides();
  for (const b of PAGES.filter((p) => p.onglet === 1))
    for (const q of b.questions) { const g = changerDeBloc(BASE, r, q.id, "2A"); assert.equal(g.erreur, undefined, g.erreur); r = g.reglages; }
  assert.equal(appliquer(r).filter((p) => p.onglet === 1).length, 0);
  assert.match(problemesPublication(BASE, r).join(), /L’onglet « .+ » n’a plus aucune page/);
});

test("la liste déroulante du logiciel garde sa forme", () => {
  assert.match(reglerChamp(BASE, reglagesVides(), "logiciel", { forme: "cases" }).erreur!, /liste déroulante/);
  const force = { champs: { logiciel: { forme: "cases", label: "Votre logiciel" } } };
  assert.deepEqual(validerReglages(BASE, force).reglages.champs.logiciel, { label: "Votre logiciel" });
  const q = champ(appliquer(force), "logiciel")!;
  assert.equal(q.forme, undefined);
  assert.equal(q.deroulant, true);
});
