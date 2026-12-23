// La liste des champs de la fiche du dossier (lib/champs-dossier.ts) et sa migration : mêmes clés que les 12 champs
// d'origine, liste de départ identique dans le code et dans la base. Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAMPS } from "../lib/dossiers";
import {
  A_COMPLETER, CHAMPS_AJOUTES, CHAMPS_DEPART, CHAMPS_ORIGINE, CHAMPS_SANS_TABLE, CLE_CHAMP, appliquerSaisies, champDepuisLigne, champPourDossier, cleDepuisNomChamp, cleReservee,
  depasserSaisie, ecritureMiya, genreDuDossier, lecturesCorrigees, lireDate, lireNombre, lireSaisie, saisieEnPlace, saisieOpticien, trierChamps, valeurAffichee, valeurDeSaisie,
} from "../lib/champs-dossier";

test("champs d'origine : les 12 mêmes clés, dans le même ordre, mêmes choix", () => {
  assert.deepEqual(CHAMPS_ORIGINE.map((c) => c.cle), CHAMPS.map((c) => c.id));
  for (const c of CHAMPS) {
    const o = CHAMPS_ORIGINE.find((x) => x.cle === c.id)!;
    assert.deepEqual(o.options, c.options ?? [], c.id);
    assert.ok(o.nom && c.label.startsWith(o.nom), c.id);
  }
  // Les anciens montants deviennent des montants ; « Transition » garde sa liste « Oui / Non »
  assert.equal(CHAMPS_ORIGINE.find((c) => c.cle === "montant_total")?.type, "montant");
  assert.deepEqual(CHAMPS_ORIGINE.find((c) => c.cle === "transition")?.options, ["Oui", "Non"]);
});

test("liste de départ : clés valables, uniques, jamais réservées, chaque champ a sa consigne", () => {
  const cles = CHAMPS_DEPART.map((c) => c.cle);
  assert.equal(new Set(cles).size, cles.length);
  for (const c of CHAMPS_DEPART) {
    assert.ok(CLE_CHAMP.test(c.cle), c.cle);
    assert.ok(!cleReservee(c.cle), c.cle);
    assert.ok(c.consigne.length > 10, c.cle);
    if (c.type === "choix") assert.ok(c.options.length >= 2, c.cle);
  }
  for (const cle of ["numero_vente", "numero_facture", "date_facture", "numero_commande", "fournisseur", "date_commande", "date_livraison", "statut_commande",
    "date_accord", "montant_accorde", "date_validite", "plateforme", "lentilles", "quantite_boites", "prix_unitaire", "verre_droit", "verre_gauche", "prix_verres"]) {
    assert.ok(CHAMPS_AJOUTES.some((c) => c.cle === cle), cle);
  }
});

test("migration : la table est préremplie avec exactement la liste de départ du code", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20270118_champs_dossier.sql", import.meta.url), "utf8");
  const lignes = [...sql.matchAll(/^\s*\('([a-z0-9_]+)', '((?:[^']|'')*)', '([a-z_]+)', (?:'\{\}'::text\[\]|array\[[^\]]*\]), '([a-z_]+)', array\[([^\]]*)\], (\d+), /gm)];
  assert.equal(lignes.length, CHAMPS_DEPART.length);
  for (const [, cle, nom, type, section, types, ordre] of lignes) {
    const c = CHAMPS_DEPART.find((x) => x.cle === cle);
    assert.ok(c, cle);
    assert.deepEqual([nom.replace(/''/g, "'"), type, section, types.replace(/'/g, "").split(", "), Number(ordre)], [c!.nom, c!.type, c!.section, c!.types, c!.ordre], cle);
  }
  assert.match(sql, /on conflict \(cle\) do nothing/);
  assert.doesNotMatch(sql, /\b(update|delete)\b/i);
});

test("une ligne de la table relue prudemment", () => {
  assert.equal(champDepuisLigne({ cle: "Mauvaise-Cle", nom: "X" }), null);
  assert.equal(champDepuisLigne({ cle: "x", nom: "  " }), null);
  const c = champDepuisLigne({ id: "u1", cle: "numero_vente", nom: "N° de vente", type: "inconnu", section: "ailleurs", types_dossier: ["lentilles", "bidon"], ordre: "40", actif: false });
  assert.deepEqual(c, { id: "u1", cle: "numero_vente", nom: "N° de vente", type: "texte", options: [], section: "autre", types: ["lentilles"], ordre: 40, consigne: "", actif: false });
  assert.deepEqual(champDepuisLigne({ cle: "a", nom: "A", types_dossier: [] })?.types, ["tous"]);
  assert.deepEqual(trierChamps([{ ...c!, ordre: 20 }, { ...c!, cle: "b", ordre: 10 }]).map((x) => x.cle), ["b", "numero_vente"]);
});

test("dossiers concernés : lentilles, lunettes, et « Autre » voit tout", () => {
  assert.equal(genreDuDossier("Lentilles"), "lentilles");
  for (const t of ["Lunettes", "Deuxième paire", "Solaire", "Renouvellement adapté (RA)", null]) assert.equal(genreDuDossier(t), "lunettes", String(t));
  assert.equal(genreDuDossier("Autre"), null);
  const lentilles = CHAMPS_DEPART.find((c) => c.cle === "lentilles")!;
  const monture = CHAMPS_DEPART.find((c) => c.cle === "monture")!;
  const mutuelle = CHAMPS_DEPART.find((c) => c.cle === "mutuelle")!;
  assert.ok(champPourDossier(lentilles, "Lentilles") && !champPourDossier(lentilles, "Lunettes"));
  assert.ok(champPourDossier(monture, "Lunettes") && !champPourDossier(monture, "Lentilles"));
  assert.ok(champPourDossier(mutuelle, "Lentilles") && champPourDossier(monture, "Autre"));
});

test("clé d'un nouveau champ : depuis son nom, jamais déjà prise ni réservée", () => {
  assert.equal(cleDepuisNomChamp("N° de bon de livraison"), "n_de_bon_de_livraison");
  assert.equal(cleDepuisNomChamp("Fournisseur", ["fournisseur"]), "fournisseur_2");
  assert.equal(cleDepuisNomChamp("Vente"), "champ_vente");
  assert.equal(cleDepuisNomChamp("Questions ajoutées"), "champ_questions_ajoutees");
  assert.ok(!cleReservee(cleDepuisNomChamp("Questions ajoutées")));
  assert.ok(CLE_CHAMP.test(cleDepuisNomChamp("é".repeat(80))));
});

const champ = (cle: string) => CHAMPS_DEPART.find((c) => c.cle === cle)!;

test("saisie : montants avec virgule, dates JJ/MM/AAAA, choix de la liste, Oui / Non", () => {
  assert.deepEqual(lireSaisie(champ("montant_total"), "1 250,5 €"), { ok: true, valeur: "1250,50" });
  assert.deepEqual(lireSaisie(champ("montant_total"), "300"), { ok: true, valeur: "300" });
  assert.deepEqual(lireSaisie(champ("montant_total"), "300.50"), { ok: true, valeur: "300,50" });
  assert.deepEqual(lireSaisie(champ("montant_total"), "1.250"), { ok: true, valeur: "1250" });
  assert.equal(lireSaisie(champ("montant_total"), "trois cents").ok, false);
  assert.equal(lireSaisie(champ("montant_total"), "-5").ok, false);
  assert.deepEqual(lireSaisie(champ("quantite_boites"), "4"), { ok: true, valeur: "4" });
  assert.deepEqual(lireSaisie(champ("date_facture"), "5/1/2027"), { ok: true, valeur: "2027-01-05" });
  assert.deepEqual(lireSaisie(champ("date_facture"), "2027-01-05"), { ok: true, valeur: "2027-01-05" });
  assert.equal(lireSaisie(champ("date_facture"), "31/02/2027").ok, false);
  assert.equal(lireSaisie(champ("date_facture"), "demain").ok, false);
  assert.deepEqual(lireSaisie(champ("offre"), "B (libre)"), { ok: true, valeur: "B (libre)" });
  assert.equal(lireSaisie(champ("offre"), "C").ok, false);
  // Un ancien choix qui n'est plus dans la liste reste accepté tel quel
  assert.deepEqual(lireSaisie(champ("offre"), "Ancienne offre", "Ancienne offre"), { ok: true, valeur: "Ancienne offre" });
  assert.deepEqual(lireSaisie(champ("transition"), "Oui"), { ok: true, valeur: "Oui" });
  assert.deepEqual(lireSaisie(champ("numero_vente"), "  V-0001  "), { ok: true, valeur: "V-0001" });
  assert.deepEqual(lireSaisie(champ("numero_vente"), ""), { ok: true, valeur: "" });
  assert.equal(lireNombre("abc"), null);
  assert.equal(lireDate("2027-13-01"), null);
});

test("affichage : euros, JJ/MM/AAAA, « à compléter » ; un ancien texte libre reste lisible tel quel", () => {
  assert.equal(valeurAffichee(champ("montant_total"), "1250,5").replace(/\s/g, " "), "1 250,50 €");
  assert.equal(valeurAffichee(champ("montant_total"), ""), A_COMPLETER);
  assert.equal(valeurAffichee(champ("montant_total"), "environ 300"), "environ 300");
  assert.equal(valeurAffichee(champ("date_facture"), "2027-01-05"), "05/01/2027");
  assert.equal(valeurDeSaisie(champ("date_facture"), "2027-01-05"), "05/01/2027");
  assert.equal(valeurAffichee(champ("mutuelle"), "Mutuelle Exemple"), "Mutuelle Exemple");
});

test("enregistrer : seulement les champs présentés, vérifiés, marqués ; le reste du dossier ne bouge pas", () => {
  const quand = new Date("2026-12-22T10:00:00Z");
  const avant = { mutuelle: "Mutuelle Exemple", montant_total: "300", vente: { choix: "x" }, numero_pec: "P-1" };
  const r = appliquerSaisies(avant, CHAMPS_DEPART, new Map([["montant_total", "320,00"], ["numero_vente", "V-0002"], ["mutuelle", "Mutuelle Exemple"]]), quand);
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.changements.map((c) => [c.cle, c.avant, c.apres]), [["montant_total", "300", "320"], ["numero_vente", "", "V-0002"]]);
  assert.equal(r.champs.mutuelle, "Mutuelle Exemple");
  assert.equal(r.champs.numero_pec, "P-1");
  assert.deepEqual(r.champs.vente, { choix: "x" });
  assert.deepEqual(saisieOpticien(r.champs, "numero_vente"), { le: quand.toISOString(), valeur: "V-0002" });
  assert.equal(saisieOpticien(r.champs, "mutuelle"), null);
  // Une date affichée JJ/MM/AAAA renvoyée telle quelle n'est pas un changement
  assert.deepEqual(appliquerSaisies({ date_facture: "2027-01-05" }, CHAMPS_DEPART, new Map([["date_facture", "05/01/2027"]]), quand).changements, []);
  // Effacer = valeur retirée, et marquée
  const efface = appliquerSaisies(avant, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand);
  assert.equal("numero_pec" in efface.champs, false);
  assert.deepEqual(saisieOpticien(efface.champs, "numero_pec"), { le: quand.toISOString(), valeur: "", refusees: ["P-1"] });
  // Une erreur : rien n'est appliqué
  const faux = appliquerSaisies(avant, CHAMPS_DEPART, new Map([["numero_vente", "V-3"], ["date_facture", "32/01/2027"]]), quand);
  assert.equal(faux.changements.length, 0);
  assert.equal(faux.erreurs.length, 1);
  assert.deepEqual(faux.champs, avant);
  // Une clé hors de la liste n'est jamais écrite
  assert.equal("vente" in appliquerSaisies({}, CHAMPS_DEPART, new Map([["vente", "piège"]]), quand).champs, false);
});

test("la lecture de Miya passe devant la valeur de l'opticien, sauf la lecture qu'il a corrigée", () => {
  const quand = new Date("2026-12-22T10:00:00Z");
  // L'opticien corrige 14265 (lu par Miya) en 14256 : la valeur remplacée est retenue
  const { champs } = appliquerSaisies({ numero_vente: "14265" }, CHAMPS_DEPART, new Map([["numero_vente", "14256"]]), quand);
  assert.deepEqual(saisieOpticien(champs, "numero_vente"), { le: quand.toISOString(), valeur: "14256", refusees: ["14265"] });
  assert.deepEqual(lecturesCorrigees(champs, "numero_vente"), ["14265"]);
  // La même lecture n'est pas réimposée, rien n'est dit
  assert.deepEqual(ecritureMiya(champs, champ("numero_vente"), "14265"), { ecrire: false, note: null });
  // Une valeur nouvelle passe devant, et Miya le dit
  assert.deepEqual(ecritureMiya(champs, champ("numero_vente"), "14266"), {
    ecrire: true, note: "J'ai lu 14266 dans le logiciel, vous aviez mis 14256 : j'ai mis 14266. Si c'est une erreur, corrigez-le dans la fiche.",
  });
  // La même valeur que la sienne : rien à faire
  assert.deepEqual(ecritureMiya(champs, champ("numero_vente"), "14256"), { ecrire: false, note: null });
  // Sans saisie de l'opticien : Miya écrit, sans rien dire de plus
  assert.deepEqual(ecritureMiya({ numero_vente: "1" }, champ("numero_vente"), "2"), { ecrire: true, note: null });
  // Saisie sur un champ vide : aucune lecture corrigée, la lecture de Miya passe devant
  const premier = appliquerSaisies({}, CHAMPS_DEPART, new Map([["numero_vente", "14256"]]), quand).champs;
  assert.deepEqual(saisieOpticien(premier, "numero_vente"), { le: quand.toISOString(), valeur: "14256" });
  assert.equal(ecritureMiya(premier, champ("numero_vente"), "14265").ecrire, true);
});

test("une saisie d'avant cette règle : les lectures de Miya notées avant la correction ne sont pas réimposées", () => {
  const champs = {
    numero_vente: "14256", saisies_opticien: { numero_vente: { le: "2026-12-20T10:00:00.000Z", valeur: "14256" } },
    historique_champs: [
      { cle: "numero_vente", avant: "", apres: "14265", par: "miya", source: "dans le logiciel", le: "2026-12-19T10:00:00.000Z" },
      // Lue après la correction (ancienne règle : gardée) : ce n'est pas une lecture corrigée
      { cle: "numero_vente", avant: "14256", apres: "14270", par: "miya", source: "dans le logiciel", le: "2026-12-21T10:00:00.000Z", gardee: true },
    ],
  };
  assert.deepEqual(lecturesCorrigees(champs, "numero_vente"), ["14265"]);
  assert.equal(ecritureMiya(champs, champ("numero_vente"), "14265").ecrire, false);
  assert.equal(ecritureMiya(champs, champ("numero_vente"), "14270").ecrire, true);
  // Valeur réécrite depuis par une autre lecture : la lecture corrigée reste refusée
  assert.deepEqual(lecturesCorrigees({ ...champs, numero_vente: "999" }, "numero_vente"), ["14265"]);
});

test("une valeur que l'opticien avait saisie lui-même puis changée n'est pas une lecture corrigée", () => {
  const t1 = appliquerSaisies({}, CHAMPS_DEPART, new Map([["montant_total", "100"]]), new Date("2026-12-22T10:00:00Z")).champs;
  const t2 = appliquerSaisies(t1, CHAMPS_DEPART, new Map([["montant_total", "120"]]), new Date("2026-12-22T11:00:00Z")).champs;
  assert.deepEqual(saisieOpticien(t2, "montant_total"), { le: "2026-12-22T11:00:00.000Z", valeur: "120" });
  assert.deepEqual(lecturesCorrigees(t2, "montant_total"), []);
  // Miya lit 100 : c'est une lecture nouvelle, elle passe devant et elle le dit
  assert.equal(ecritureMiya(t2, champ("montant_total"), "100").ecrire, true);
  assert.ok(ecritureMiya(t2, champ("montant_total"), "100").note?.startsWith("J'ai lu 100,00"));
});

test("une valeur refusée que l'opticien choisit ensuite lui-même n'est plus refusée", () => {
  const t1 = appliquerSaisies({ numero_vente: "A" }, CHAMPS_DEPART, new Map([["numero_vente", "B"]]), new Date("2026-12-22T10:00:00Z")).champs;
  assert.deepEqual(saisieOpticien(t1, "numero_vente")?.refusees, ["A"]);
  const t2 = appliquerSaisies(t1, CHAMPS_DEPART, new Map([["numero_vente", "A"]]), new Date("2026-12-22T11:00:00Z")).champs;
  // B était sa propre saisie : pas refusée ; A est maintenant sa valeur : plus refusée
  assert.deepEqual(saisieOpticien(t2, "numero_vente"), { le: "2026-12-22T11:00:00.000Z", valeur: "A" });
});

test("depasserSaisie : la valeur de l'opticien remplacée par Miya n'est plus « la sienne », ses refus restent", () => {
  const quand = new Date("2026-12-22T12:00:00Z");
  const champs: Record<string, unknown> = { numero_vente: "14256", saisies_opticien: { numero_vente: { le: "2026-12-22T10:00:00.000Z", valeur: "14256", refusees: ["14265"] } } };
  depasserSaisie(champs, "numero_vente", quand);
  champs.numero_vente = "14270";
  assert.deepEqual(saisieOpticien(champs, "numero_vente"), { le: "2026-12-22T10:00:00.000Z", valeur: "14256", refusees: ["14265"], depassee: quand.toISOString() });
  // Une autre lecture remet 14256 : ce n'est pas « Saisi par vous »
  assert.equal(saisieEnPlace({ ...champs, numero_vente: "14256" }, "numero_vente"), null);
  assert.deepEqual(lecturesCorrigees(champs, "numero_vente"), ["14265"]);
  // Rien à faire sans saisie en place
  const sans: Record<string, unknown> = { numero_vente: "1" };
  depasserSaisie(sans, "numero_vente", quand);
  assert.deepEqual(sans, { numero_vente: "1" });
});

test("une valeur reprise de la demande, vidée par l'opticien : son choix est retenu, rien d'autre ne bouge", () => {
  const quand = new Date("2026-12-22T10:00:00Z");
  // Le champ est vide en base (la fiche montrait la valeur de la demande) : sans « efface », rien à faire
  assert.deepEqual(appliquerSaisies({ mutuelle: "Mutuelle Exemple" }, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand).changements, []);
  const r = appliquerSaisies({ mutuelle: "Mutuelle Exemple" }, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand, new Set(["numero_pec"]));
  assert.deepEqual(r.changements, [{ cle: "numero_pec", nom: "N° PEC", avant: "", apres: "" }]);
  assert.deepEqual(saisieOpticien(r.champs, "numero_pec"), { le: quand.toISOString(), valeur: "" });
  assert.equal("numero_pec" in r.champs, false);
  assert.equal(r.champs.mutuelle, "Mutuelle Exemple");
  // Déjà retenu : pas de nouveau changement
  assert.deepEqual(appliquerSaisies(r.champs, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand, new Set(["numero_pec"])).changements, []);
  // Miya le remplit quand elle lit une valeur, et le dit
  assert.deepEqual(ecritureMiya(r.champs, champ("numero_pec"), "F-5409"), {
    ecrire: true, note: "J'ai lu F-5409 dans le logiciel, vous aviez vidé ce champ : je l'ai rempli. Si c'est une erreur, videz-le dans la fiche.",
  });
  // La fiche envoie la valeur qu'il voyait : Miya ne la lui remet pas
  const vu = appliquerSaisies({ mutuelle: "Mutuelle Exemple" }, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand, new Set(["numero_pec"]),
    new Map([["numero_pec", "P-1"]]));
  assert.deepEqual(saisieOpticien(vu.champs, "numero_pec"), { le: quand.toISOString(), valeur: "", refusees: ["P-1"] });
  assert.deepEqual(ecritureMiya(vu.champs, champ("numero_pec"), "P-1"), { ecrire: false, note: null });
  assert.equal(ecritureMiya(vu.champs, champ("numero_pec"), "F-5409").ecrire, true);
});

test("« Saisi par vous » et la protection ne valent que pour la valeur encore en place", () => {
  const quand = new Date("2026-12-22T10:00:00Z");
  const { champs } = appliquerSaisies({ part_mutuelle: "400" }, CHAMPS_DEPART, new Map([["part_mutuelle", "450"]]), quand);
  assert.deepEqual(saisieEnPlace(champs, "part_mutuelle"), { le: quand.toISOString(), valeur: "450", refusees: ["400"] });
  // Un assistant du site a réécrit la valeur depuis : ce n'est plus celle de l'opticien
  const reecrit = { ...champs, part_mutuelle: "400" };
  assert.equal(saisieEnPlace(reecrit, "part_mutuelle"), null);
  assert.deepEqual(ecritureMiya(reecrit, champ("part_mutuelle"), "420"), { ecrire: true, note: null });
});

test("sans la table : un dossier lentilles garde le champ « Verres » pour noter son produit, comme avant", () => {
  assert.deepEqual(CHAMPS_SANS_TABLE.map((c) => c.cle), CHAMPS_ORIGINE.map((c) => c.cle));
  const verres = CHAMPS_SANS_TABLE.find((c) => c.cle === "verres")!;
  assert.equal(champPourDossier(verres, "Lentilles"), true);
  // Avec la table, « Verres » reste pour les lunettes (« Lentilles (produit) » existe)
  assert.equal(champPourDossier(CHAMPS_DEPART.find((c) => c.cle === "verres")!, "Lentilles"), false);
});
