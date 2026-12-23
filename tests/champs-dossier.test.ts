// La liste des champs de la fiche du dossier (lib/champs-dossier.ts) et sa migration : mêmes clés que les 12 champs
// d'origine, liste de départ identique dans le code et dans la base. Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAMPS } from "../lib/dossiers";
import {
  A_COMPLETER, CHAMPS_AJOUTES, CHAMPS_DEPART, CHAMPS_ORIGINE, CHAMPS_SANS_TABLE, CLE_CHAMP, appliquerSaisies, champDepuisLigne, champPourDossier, cleDepuisNomChamp, cleReservee,
  depasserSaisie, ecritureMiya, genreDuDossier, lecturesCorrigees, lireDate, lireNombre, lireSaisie, memeValeur, saisieEnPlace, saisieOpticien, trierChamps, valeurAffichee,
  valeurAuFormat, valeurDeSaisie,
} from "../lib/champs-dossier";
import { noteConversation, noterDansChamps } from "../lib/robot-champs";
import { champsAppris } from "../lib/champs-appris";
import { complementsChamps, valeursReprises } from "../lib/detail-dossier";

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
  // Effacer = valeur retirée, et marquée ; la valeur que la case montrait (« vu ») est refusée
  const efface = appliquerSaisies(avant, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand, new Map([["numero_pec", "P-1"]]));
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
  // L'opticien corrige 14265 (lu par Miya, montré dans la case) en 14256 : la valeur remplacée est retenue
  const { champs } = appliquerSaisies({ numero_vente: "14265" }, CHAMPS_DEPART, new Map([["numero_vente", "14256"]]), quand,
    new Map([["numero_vente", "14265"]]));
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

test("seule la liste des valeurs refusées compte : l'historique ne bloque aucune lecture", () => {
  // Une marque sans valeur refusée et des lectures de Miya dans l'historique avant sa date : rien n'est bloqué
  const champs = {
    numero_vente: "14256", saisies_opticien: { numero_vente: { le: "2026-12-20T10:00:00.000Z", valeur: "14256" } },
    historique_champs: [
      { cle: "numero_vente", avant: "", apres: "14265", par: "miya", source: "dans le logiciel", le: "2026-12-19T10:00:00.000Z" },
      { cle: "numero_vente", avant: "14265", apres: "14270", par: "miya", source: "sur la plateforme", le: "2026-12-19T11:00:00.000Z" },
    ],
  };
  assert.deepEqual(lecturesCorrigees(champs, "numero_vente"), []);
  assert.deepEqual(ecritureMiya(champs, champ("numero_vente"), "14265"), {
    ecrire: true, note: "J'ai lu 14265 dans le logiciel, vous aviez mis 14256 : j'ai mis 14265. Si c'est une erreur, corrigez-le dans la fiche.",
  });
  // Avec sa liste : seules ses valeurs refusées sont bloquées, même si Miya a écrit une autre valeur depuis
  const refus = { ...champs, numero_vente: "999", saisies_opticien: { numero_vente: { le: "2026-12-20T10:00:00.000Z", valeur: "14256", refusees: ["14270"] } } };
  assert.deepEqual(lecturesCorrigees(refus, "numero_vente"), ["14270"]);
  assert.equal(ecritureMiya(refus, champ("numero_vente"), "14270").ecrire, false);
  assert.equal(ecritureMiya(refus, champ("numero_vente"), "14265").ecrire, true);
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
  const t1 = appliquerSaisies({ numero_vente: "A" }, CHAMPS_DEPART, new Map([["numero_vente", "B"]]), new Date("2026-12-22T10:00:00Z"),
    new Map([["numero_vente", "A"]])).champs;
  assert.deepEqual(saisieOpticien(t1, "numero_vente")?.refusees, ["A"]);
  const t2 = appliquerSaisies(t1, CHAMPS_DEPART, new Map([["numero_vente", "A"]]), new Date("2026-12-22T11:00:00Z"),
    new Map([["numero_vente", "B"]])).champs;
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
  // Le champ est vide en base (la fiche montrait la valeur de la demande) : sans valeur vue, rien à faire
  assert.deepEqual(appliquerSaisies({ mutuelle: "Mutuelle Exemple" }, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand).changements, []);
  // La case montrait « P-1 », que le serveur ne retrouve pas (ni en base, ni reprise, ni écrite par Miya) : son choix
  // de vider est retenu, mais rien n'est refusé
  const r = appliquerSaisies({ mutuelle: "Mutuelle Exemple" }, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand, new Map([["numero_pec", "P-1"]]));
  assert.deepEqual(r.changements, [{ cle: "numero_pec", nom: "N° PEC", avant: "", apres: "" }]);
  assert.deepEqual(saisieOpticien(r.champs, "numero_pec"), { le: quand.toISOString(), valeur: "" });
  assert.equal("numero_pec" in r.champs, false);
  assert.equal(r.champs.mutuelle, "Mutuelle Exemple");
  // Déjà retenu : pas de nouveau changement
  assert.deepEqual(appliquerSaisies(r.champs, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand, new Map([["numero_pec", "P-1"]])).changements, []);
  // Miya le remplit quand elle lit une valeur, et le dit
  assert.deepEqual(ecritureMiya(r.champs, champ("numero_pec"), "F-5409"), {
    ecrire: true, note: "J'ai lu F-5409 dans le logiciel, vous aviez vidé ce champ : je l'ai rempli. Si c'est une erreur, videz-le dans la fiche.",
  });
  // La valeur vue est bien celle de la demande (recalculée par le serveur) : Miya ne la lui remet pas
  const vu = appliquerSaisies({ mutuelle: "Mutuelle Exemple" }, CHAMPS_DEPART, new Map([["numero_pec", ""]]), quand,
    new Map([["numero_pec", "P-1"]]), { numero_pec: "P-1" });
  assert.deepEqual(vu.changements, [{ cle: "numero_pec", nom: "N° PEC", avant: "", apres: "", refusee: "P-1" }]);
  assert.deepEqual(saisieOpticien(vu.champs, "numero_pec"), { le: quand.toISOString(), valeur: "", refusees: ["P-1"] });
  assert.deepEqual(ecritureMiya(vu.champs, champ("numero_pec"), "P-1"), { ecrire: false, note: null });
  assert.equal(ecritureMiya(vu.champs, champ("numero_pec"), "F-5409").ecrire, true);
});

test("« Saisi par vous » et la protection ne valent que pour la valeur encore en place", () => {
  const quand = new Date("2026-12-22T10:00:00Z");
  const { champs } = appliquerSaisies({ part_mutuelle: "400" }, CHAMPS_DEPART, new Map([["part_mutuelle", "450"]]), quand, new Map([["part_mutuelle", "400"]]));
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

// ---------------------------------------------------------------- Scénarios en séquence (relecture du 23/12)

let minute = 0;
const tic = () => new Date(Date.UTC(2027, 0, 5, 10, minute++));
type C = Record<string, unknown>;
/** Le robot note des valeurs (noter_dossier) : les champs après, la note de la conversation, les lectures écartées. */
const robot = (champs: C, notes: { cle: string; valeur: unknown }[], source = "dans le logiciel") => {
  const r = noterDansChamps(champs, CHAMPS_DEPART, "Lunettes", notes, { source, quand: tic(), mission: "m" });
  return { champs: r.champs, note: r.ecrits.length ? noteConversation(r.ecrits, CHAMPS_DEPART, source) : null, corriges: r.corriges };
};
/** L'opticien enregistre la fiche : `vus` = ce que chaque case montrait à l'ouverture, `reprises` = recalculées par le serveur. */
const fiche = (champs: C, form: Record<string, string>, vus: Record<string, string>, reprises: Record<string, string> = {}) => {
  const r = appliquerSaisies(champs, CHAMPS_DEPART, new Map(Object.entries(form)), tic(), new Map(Object.entries(vus)), reprises);
  assert.deepEqual(r.erreurs, []);
  return r;
};

test("même valeur, deux écritures : date JJ/MM/AAAA = AAAA-MM-JJ, « 450,5 » = « 450,50 »", () => {
  assert.equal(memeValeur(champ("date_validite"), "18/02/2027", "2027-02-18"), true);
  assert.equal(memeValeur(champ("date_validite"), "18/02/2027", "2027-02-19"), false);
  assert.equal(memeValeur(champ("montant_accorde"), "450,5", "450,50"), true);
  assert.equal(memeValeur(champ("montant_accorde"), "450,5", 450.5), true);
  assert.equal(memeValeur(champ("montant_accorde"), "450", "450,01"), false);
  assert.equal(memeValeur(champ("numero_pec"), "PEC-1", " PEC-1 "), true);
  assert.equal(memeValeur(champ("numero_pec"), "PEC-1", "pec-1"), false);
  assert.equal(memeValeur(champ("numero_pec"), "", ""), true);
  assert.equal(valeurAuFormat(champ("date_validite"), "18/02/2027"), "2027-02-18");
  assert.equal(valeurAuFormat(champ("montant_accorde"), "450,5"), "450,50");
  // Une valeur qui ne se lit pas reste telle quelle
  assert.equal(valeurAuFormat(champ("date_validite"), "bientôt"), "bientôt");
});

test("case vidée qui montrait une valeur reprise (date, montant à décimales) : Miya ne la remet pas", () => {
  const pecs = [{ statut: "accordee", numero_pec: "10001", organisme: "MUTUELLE A", montant_accorde: 450.5, date_validite: "2027-02-18", created_at: "2027-01-02T10:00:00Z" }];
  const factures = [{ statut: "envoyee", numero: "F-10001", date_emission: "2027-01-05", created_at: "2027-01-05T10:00:00Z" }];
  for (const [cle, lu] of [["date_validite", "18/02/2027"], ["montant_accorde", "450,50"], ["date_facture", "05/01/2027"], ["numero_pec", "10001"]] as const) {
    // La fiche montre la valeur reprise, comme la page (valeurDeSaisie de complementsChamps)
    const montre = valeurDeSaisie(champ(cle), complementsChamps({ champs: {}, pecs, factures })[cle]?.valeur);
    assert.ok(montre, cle);
    // Le serveur recalcule la valeur reprise, puis l'opticien vide la case
    const reprises = valeursReprises({ champs: {}, pecs, factures }, [cle]);
    const r = fiche({}, { [cle]: "" }, { [cle]: montre }, reprises);
    assert.equal(r.changements.length, 1, cle);
    assert.equal(r.changements[0].refusee, valeurAuFormat(champ(cle), montre), cle);
    // Plus tard, le robot lit la même valeur (écrite à sa façon) : elle n'est pas remise, rien n'est dit
    const apres = robot(r.champs, [{ cle, valeur: lu }]);
    assert.equal(apres.champs[cle], undefined, cle);
    assert.equal(apres.note, null, cle);
    assert.deepEqual(apres.corriges, [champ(cle).nom], cle);
    // Une valeur nouvelle passe devant, et c'est dit
    const nouvelle = robot(r.champs, [{ cle, valeur: cle === "montant_accorde" ? "460" : cle === "numero_pec" ? "10002" : "20/02/2027" }]);
    assert.ok(nouvelle.champs[cle], cle);
    assert.match(nouvelle.note ?? "", /Vous aviez vidé/, cle);
  }
});

test("seule la valeur refusée bloque : une lecture remplacée par Miya elle-même n'est pas bloquée à vie", () => {
  // Le robot note V1, une plateforme dit V2 (Miya remplace V1), l'opticien corrige V2 (montré dans la case) en V3
  let c: C = robot({}, [{ cle: "numero_vente", valeur: "10001" }]).champs;
  c = robot(c, [{ cle: "numero_vente", valeur: "10002" }], "sur la plateforme").champs;
  c = fiche(c, { numero_vente: "10003" }, { numero_vente: "10002" }).champs;
  assert.deepEqual(lecturesCorrigees(c, "numero_vente"), ["10002"]);
  // V1, qu'il n'a jamais corrigée : lecture qui passe devant, et c'est dit
  const v1 = robot(c, [{ cle: "numero_vente", valeur: "10001" }]);
  assert.equal(v1.champs.numero_vente, "10001");
  assert.match(v1.note ?? "", /Vous aviez mis 10003/);
  // V2, qu'il a corrigée : jamais remise
  assert.equal(robot(c, [{ cle: "numero_vente", valeur: "10002" }]).champs.numero_vente, "10003");
  // L'opticien met Y1, Miya lit Z (et le dit), une autre source dit W, l'opticien met Y2 (la case montrait W) : Z n'est pas bloquée
  let d: C = fiche({}, { numero_vente: "20001" }, {}).champs;
  d = robot(d, [{ cle: "numero_vente", valeur: "20002" }]).champs;
  d = robot(d, [{ cle: "numero_vente", valeur: "20003" }], "sur la plateforme").champs;
  d = fiche(d, { numero_vente: "20004" }, { numero_vente: "20003" }).champs;
  assert.deepEqual(lecturesCorrigees(d, "numero_vente"), ["20003"]);
  assert.equal(robot(d, [{ cle: "numero_vente", valeur: "20002" }]).champs.numero_vente, "20002");
  // Un statut que Miya a elle-même fait avancer n'est pas bloqué par l'historique
  let e: C = robot({}, [{ cle: "statut_commande", valeur: "À commander" }]).champs;
  e = robot(e, [{ cle: "statut_commande", valeur: "Commandée" }]).champs;
  e = fiche(e, { statut_commande: "Annulée" }, { statut_commande: "Commandée" }).champs;
  assert.equal(robot(e, [{ cle: "statut_commande", valeur: "À commander" }]).champs.statut_commande, "À commander");
});

test("fiche ouverte avant une note de Miya : seule la valeur que l'opticien voyait est refusée", () => {
  // Le Total est à 300 (lu dans un document) ; la fiche s'ouvre et montre 300
  let c: C = champsAppris({}, CHAMPS_DEPART, [{ champ: "montant_total", valeur: "300" }], "dans le document", { quand: tic() }).champs;
  // Le robot lit 320 pendant que la case montre toujours 300 ; l'opticien tape 310
  c = robot(c, [{ cle: "montant_total", valeur: "320" }]).champs;
  const r = fiche(c, { montant_total: "310" }, { montant_total: "300" });
  // Sa saisie s'applique ; c'est 300 (écrit par Miya, vu par lui) qui est refusé, pas 320 qu'il n'a jamais vu
  // 300 a été écrit par Miya dans ce champ (historique) : sa correction est une leçon pour elle
  assert.deepEqual(r.changements, [{ cle: "montant_total", nom: "Total TTC", avant: "320", apres: "310", refusee: "300", deMiya: true }]);
  assert.equal(r.champs.montant_total, "310");
  assert.deepEqual(lecturesCorrigees(r.champs, "montant_total"), ["300"]);
  // 320 relu : passe devant, et c'est dit ; 300 relu : jamais remis
  const relu = robot(r.champs, [{ cle: "montant_total", valeur: "320" }]);
  assert.equal(relu.champs.montant_total, "320");
  assert.match(relu.note ?? "", /Vous aviez mis 310,00\s€/u);
  assert.equal(robot(r.champs, [{ cle: "montant_total", valeur: "300" }]).champs.montant_total, "310");
});

test("case vidée qui montrait la valeur de la demande, alors que Miya vient de noter un autre numéro", () => {
  // Le robot note 10002 après l'ouverture de la fiche, qui montrait 10001 (repris de la demande)
  const c = robot({}, [{ cle: "numero_pec", valeur: "10002" }]).champs;
  const pecs = [{ statut: "envoyee", numero_pec: "10001", organisme: "MUTUELLE A", created_at: "2027-01-02T10:00:00Z" }];
  const reprises = valeursReprises({ champs: c, pecs }, ["numero_pec"]);
  assert.deepEqual(reprises, { numero_pec: "10001" });
  const r = fiche(c, { numero_pec: "" }, { numero_pec: "10001" }, reprises);
  // Sa saisie s'applique (le champ est vidé) ; seule la valeur qu'il voyait est refusée
  assert.equal("numero_pec" in r.champs, false);
  assert.deepEqual(lecturesCorrigees(r.champs, "numero_pec"), ["10001"]);
  assert.equal(r.changements[0].refusee, "10001");
  // 10001 ne vient que de la demande : pas une leçon pour Miya
  assert.equal(r.changements[0].deMiya, undefined);
  // 10002, qu'il n'a jamais vu : relu, il est remis, et c'est dit
  const relu = robot(r.champs, [{ cle: "numero_pec", valeur: "10002" }]);
  assert.equal(relu.champs.numero_pec, "10002");
  assert.match(relu.note ?? "", /Vous aviez vidé « N° PEC »/);
});

test("valeur vue envoyée par le formulaire : refusée seulement si elle est vraie", () => {
  const avant = { numero_vente: "10001", date_facture: "2027-01-05" };
  // Une valeur inventée (ni en base, ni reprise, ni écrite par Miya) : la saisie s'applique, rien n'est refusé
  const faux = fiche(avant, { numero_vente: "10003" }, { numero_vente: "99999" });
  assert.equal(faux.champs.numero_vente, "10003");
  assert.equal(saisieOpticien(faux.champs, "numero_vente")?.refusees, undefined);
  assert.equal(faux.changements[0].refusee, undefined);
  // La valeur en base, montrée JJ/MM/AAAA : refusée au format de Miya
  const date = fiche(avant, { date_facture: "06/01/2027" }, { date_facture: "05/01/2027" });
  assert.deepEqual(lecturesCorrigees(date.champs, "date_facture"), ["2027-01-05"]);
  assert.equal(robot(date.champs, [{ cle: "date_facture", valeur: "05/01/2027" }]).champs.date_facture, "2027-01-06");
  // Une valeur vue trop longue est coupée à 500 caractères : elle ne correspond à rien, rien n'est refusé
  const long = fiche({ verres: "V".repeat(600) }, { verres: "Verres B" }, { verres: "V".repeat(600) });
  assert.equal(saisieOpticien(long.champs, "verres")?.refusees, undefined);
  // Sa propre valeur encore en place, montrée dans la case puis changée : pas refusée
  const sienne = fiche(fiche({}, { numero_vente: "10001" }, {}).champs, { numero_vente: "10002" }, { numero_vente: "10001" });
  assert.deepEqual(lecturesCorrigees(sienne.champs, "numero_vente"), []);
  assert.equal(sienne.changements[0].refusee, undefined);
});
