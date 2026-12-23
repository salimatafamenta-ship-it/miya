// « Habitudes de base » et « La norme » : un enregistrement ne change que les réponses qu'il touche (23/12 : la plateforme
// utilisée, qui facture sur le portail et les documents à joindre disparaissaient). Fusion pure, écriture sûre quand
// deux enregistrements se croisent, et « Réponse perdue : à ressaisir ». Valeurs inventées, aucune base réelle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ecrireFiche, fusionnerReponses, memeReponse } from "../lib/reponses-fiche";
import { estConfirme, estPerdue, estVide, etatChamp, etatFicheChamps, motPerdue, REPONSE_PERDUE, REPONSE_PERDUE_PROPOSEE, type ChampNorme, type FicheNorme } from "../lib/norme";
import { CHAMPS_CARTE } from "../lib/cartes-plateformes";
import { FausseBase } from "./faux-db-classement";

/** Une fiche de mutuelle complète, comme La norme la remplit. */
const FICHE_MUTUELLE = {
  via: "Plateforme Alpha", facturation_portail: "L'opticien facture lui-même sur le portail", pieces: "Ordonnance, devis signé",
  donnees_facture: "Accord signé ; facture ; ordonnance", chemin_optique: "Menu Optique > Nouvelle facture", delai_paiement: "15 jours",
  canal: "Sur son site (portail)", reglement: "En déposant la facture sur le portail", facturation: "Facture et accord à déposer",
};
/** Ce que le formulaire « Habitudes de base » envoie quand rien n'est touché (il montre les huit réponses). */
const formulaire = (r: Record<string, string>) => Object.fromEntries(CHAMPS_CARTE.map((k) => [k, r[k] ?? ""]));

test("modifier une habitude garde via, qui facture sur le portail, les pièces, les données de facture et le chemin", () => {
  const lue = { reponses: { ...FICHE_MUTUELLE }, confirmes: Object.keys(FICHE_MUTUELLE) };
  const montrees = formulaire(FICHE_MUTUELLE);
  const envoyees = { ...montrees, habitudes: "Appeler avant le dépôt" };
  const f = fusionnerReponses(lue, envoyees, montrees);
  assert.deepEqual(f.changees, ["habitudes"]);
  for (const k of ["via", "facturation_portail", "pieces", "donnees_facture", "chemin_optique", "delai_paiement", "canal", "reglement"]) {
    assert.equal(f.reponses[k], FICHE_MUTUELLE[k as keyof typeof FICHE_MUTUELLE], k);
  }
  assert.equal(f.reponses.habitudes, "Appeler avant le dépôt");
  assert.deepEqual([...f.confirmes].sort(), Object.keys(FICHE_MUTUELLE).sort());
});

test("même chose pour la fiche d'une plateforme : changer le règlement ne touche à rien d'autre", () => {
  const plateforme = { canal: "Sur son site (portail)", facturation_portail: "L'opticien facture lui-même sur le portail", chemin_optique: "Optique > Factures", reglement: "Autre" };
  const lue = { reponses: { ...plateforme }, confirmes: ["canal", "facturation_portail", "chemin_optique"] };
  const montrees = formulaire(plateforme);
  const f = fusionnerReponses(lue, { ...montrees, reglement: "En déposant la facture sur le portail" }, montrees);
  assert.deepEqual(f.changees, ["reglement"]);
  assert.equal(f.reponses.facturation_portail, plateforme.facturation_portail);
  assert.equal(f.reponses.chemin_optique, plateforme.chemin_optique);
  assert.deepEqual(f.confirmes, ["canal", "facturation_portail", "chemin_optique"]);
});

test("une réponse vidée par la créatrice est retirée, et retirée des confirmations ; une réponse déjà vide ne bouge pas", () => {
  const lue = { reponses: { canal: "Par email", pieces: "Ordonnance" }, confirmes: ["canal", "pieces", "reglement"] };
  const montrees = formulaire({ canal: "Par email", pieces: "Ordonnance" });
  const f = fusionnerReponses(lue, { ...montrees, pieces: "" }, montrees);
  assert.deepEqual(f.changees, ["pieces"]);
  assert.equal("pieces" in f.reponses, false);
  // « reglement » était confirmé sans réponse (perdu) : rester vide ne le retire pas, il reste signalé
  assert.deepEqual(f.confirmes, ["canal", "reglement"]);
});

test("formulaire ancien (sans les valeurs montrées) : une case vide n'efface jamais rien", () => {
  const lue = { reponses: { ...FICHE_MUTUELLE }, confirmes: [] };
  const f = fusionnerReponses(lue, { canal: "", pieces: "", habitudes: "Nouveau" });
  assert.deepEqual(f.changees, ["habitudes"]);
  assert.equal(f.reponses.canal, FICHE_MUTUELLE.canal);
  assert.equal(f.reponses.pieces, FICHE_MUTUELLE.pieces);
});

test("une réponse sur plusieurs lignes montrée dans un champ d'une ligne n'est pas réécrite", () => {
  // Le navigateur RETIRE les retours à la ligne d'un champ d'une ligne : la valeur arrive collée
  const lue = { reponses: { facturation: "Facture\nAccord signé", canal: "A" }, confirmes: ["facturation"] };
  const f = fusionnerReponses(lue, { facturation: "FactureAccord signé", canal: "B" }, { facturation: "Facture\nAccord signé", canal: "A" });
  assert.deepEqual(f.changees, ["canal"]);
  assert.equal(f.reponses.facturation, "Facture\nAccord signé");
  assert.equal(memeReponse("a\n b", "a b"), true);
  assert.equal(memeReponse("Facture\r\nAccord", "FactureAccord"), true);
  assert.equal(memeReponse("Facture Accord", "FactureAccord"), false);
});

test("une réponse changée par quelqu'un d'autre entre-temps n'est pas écrasée par une case non touchée", () => {
  const lue = { reponses: { canal: "Par email (changé ailleurs)" }, confirmes: ["canal"] };
  const f = fusionnerReponses(lue, { canal: "Sur son site (portail)" }, { canal: "Sur son site (portail)" });
  assert.deepEqual(f.changees, []);
  assert.equal(f.reponses.canal, "Par email (changé ailleurs)");
  // Vidée ici alors qu'elle a changé ailleurs : la nouvelle valeur reste
  const g = fusionnerReponses(lue, { canal: "" }, { canal: "Sur son site (portail)" });
  assert.equal(g.reponses.canal, "Par email (changé ailleurs)");
});

test("écriture sûre : un enregistrement qui croise un autre relit la fiche et ne perd pas sa réponse", async () => {
  const db = new FausseBase({ cartes_catalogue: [{ id: "c1", mutuelle_id: "m1", reponses: { via: "Plateforme Alpha" }, confirmes: ["via"], updated_at: "2026-12-23T10:00:00.000Z" }] });
  let croise = false;
  db.avantUpdate = () => {
    if (croise) return;
    croise = true;
    // Un autre enregistrement (La norme) écrit « facturation_portail » juste avant nous
    const c = db.lignes("cartes_catalogue")[0];
    c.reponses = { ...(c.reponses as object), facturation_portail: "L'opticien facture lui-même sur le portail" };
    c.updated_at = "2026-12-23T10:00:01.000Z";
  };
  const ok = await ecrireFiche(db, { table: "cartes_catalogue", colonne: "mutuelle_id", valeur: "m1", creer: true },
    (lue) => ({ ...fusionnerReponses(lue, { habitudes: "Appeler avant" }, { habitudes: "" }) }));
  assert.equal(ok, true);
  const c = db.lignes("cartes_catalogue")[0];
  assert.deepEqual(c.reponses, { via: "Plateforme Alpha", facturation_portail: "L'opticien facture lui-même sur le portail", habitudes: "Appeler avant" });
});

test("écriture : carte absente créée, fiche logiciel absente jamais créée, rien à écrire = aucune écriture", async () => {
  const db = new FausseBase({ cartes_catalogue: [], fiches_norme: [] });
  assert.equal(await ecrireFiche(db, { table: "cartes_catalogue", colonne: "plateforme_id", valeur: "p1", creer: true }, () => ({ reponses: { canal: "Par email" }, confirmes: [] })), true);
  assert.equal(db.lignes("cartes_catalogue").length, 1);
  assert.equal(await ecrireFiche(db, { table: "fiches_norme", colonne: "id", valeur: "f1", creer: false }, () => ({ reponses: {} })), false);
  assert.equal(db.lignes("fiches_norme").length, 0);
  const avant = db.ecritures.length;
  assert.equal(await ecrireFiche(db, { table: "cartes_catalogue", colonne: "plateforme_id", valeur: "p1", creer: true }, () => null), true);
  assert.equal(db.ecritures.length, avant);
});

// ---------------------------------------------------------------- La norme : « Réponse perdue : à ressaisir »

const champ = (p: Partial<ChampNorme>): ChampNorme => ({
  id: p.cle ?? "x", genre: "mutuelle", cle: "x", nom: "X", question: "", type: "texte", options: [], plusieurs: false, qui: "tous", fiches: [], ordre: 0,
  facultatif: false, options_fiche: {}, ...p,
});
const fiche = (p: Partial<FicheNorme>): FicheNorme => ({ id: "m:1", nom: "Mutuelle Exemple", genre: "mutuelle", reponses: {}, confirmes: [], acces: "", supprimable: false, ...p });

test("une réponse confirmée mais vide est perdue : à ressaisir, même pour un champ facultatif", () => {
  const pieces = champ({ cle: "pieces" }), fp = champ({ cle: "facturation_portail", facultatif: true });
  const f = fiche({ reponses: {}, confirmes: ["pieces", "facturation_portail"] });
  assert.equal(estPerdue(f, pieces), true);
  assert.equal(estPerdue(f, fp), true);
  assert.equal(estVide(f, fp), true);
  assert.equal(etatChamp(f, fp), "trou");
  assert.equal(etatFicheChamps(f, [pieces, fp]), "trou");
  assert.equal(REPONSE_PERDUE, "Réponse perdue : à ressaisir");
});

test("ressaisie ou retirée (plus confirmée), elle n'est plus perdue ; les consignes et l'opticien ne comptent pas", () => {
  const fp = champ({ cle: "facturation_portail", facultatif: true });
  assert.equal(estPerdue(fiche({ reponses: { facturation_portail: "Miya facture sur le portail" }, confirmes: ["facturation_portail"] }), fp), false);
  assert.equal(estPerdue(fiche({ confirmes: [] }), fp), false);
  assert.equal(estVide(fiche({ confirmes: [] }), fp), false);
  assert.equal(estPerdue(fiche({ confirmes: ["consignes"] }), champ({ cle: "consignes" })), false);
  assert.equal(estPerdue(fiche({ confirmes: ["x"] }), champ({ cle: "x", qui: "opticien" })), false);
});

test("« Par quelle plateforme » effacé mais plateformes reliées : proposé d'après le catalogue, signalé perdu, à valider", () => {
  const via = champ({ cle: "via", facultatif: true });
  // Ce que La norme montre : la proposition des liens, marquée perdue (la réponse de la fiche est vide et confirmée)
  const f = fiche({ reponses: { via: "Plateforme Alpha" }, confirmes: ["via"], perdues: ["via"] });
  assert.equal(estPerdue(f, via), true);
  assert.equal(estConfirme(f, via), false);
  assert.equal(etatChamp(f, via), "conf");
  assert.equal(motPerdue(f, via), REPONSE_PERDUE_PROPOSEE);
  assert.equal(estVide(f, via), false);
  // Sans proposition : à ressaisir ; validée (écrite dans la fiche) : plus perdue
  assert.equal(motPerdue(fiche({ confirmes: ["via"] }), via), REPONSE_PERDUE);
  const validee = fiche({ reponses: { via: "Plateforme Alpha" }, confirmes: ["via"] });
  assert.equal(motPerdue(validee, via), null);
  assert.equal(estConfirme(validee, via), true);
});
