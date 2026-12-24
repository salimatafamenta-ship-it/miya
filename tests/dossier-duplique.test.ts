// « Dupliquer » un dossier : ni la facture, ni la commande, ni l'accord de l'ancien (lib/dossier-duplique.ts).
// Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLES_NON_DUPLIQUEES, champsPourDuplicata, texteDossierDuplique } from "../lib/dossier-duplique";
import { CHAMPS_DEPART, appliquerSaisies, saisieEnPlace } from "../lib/champs-dossier";
import { noterDansChamps } from "../lib/robot-champs";
import { champsAppris } from "../lib/champs-appris";

test("dossier dupliqué : l'équipement et la mutuelle sont repris, pas la vente ni ses suites", () => {
  const ancien: Record<string, unknown> = {
    mutuelle: "MUTUELLE FICTIVE", monture: "MONTURE FICTIVE", verres: "VERRES FICTIFS", prix_monture: "90", montant_total: "300,00",
    part_mutuelle: "250,00", part_secu: "10,00", reste_a_charge: "40,00", vente: { choix: "pec" },
    numero_pec: "PEC-1", numero_vente: "V-1", numero_facture: "F-1", date_facture: "2027-01-05", numero_commande: "C-1",
    date_commande: "2027-01-03", date_livraison: "2027-01-09", statut_commande: "Reçue", date_accord: "2027-01-02",
    montant_accorde: "120,00", date_validite: "2027-04-02", saisies_opticien: { mutuelle: { le: "x", valeur: "MUTUELLE FICTIVE" } },
    historique_champs: [{ cle: "numero_facture" }], etape_suivie: { vus: ["facture:n:F-1"] }, vente_suivi: { commande: "C-1" },
  };
  // Les montants de l'ancienne vente ne passent pas : la facture de la deuxième paire les aurait repris (23/12) ;
  // la saisie de l'opticien sur un champ repris (la mutuelle) le suit ; rien d'autre des marques internes
  assert.deepEqual(champsPourDuplicata(ancien), {
    mutuelle: "MUTUELLE FICTIVE", monture: "MONTURE FICTIVE", verres: "VERRES FICTIFS", prix_monture: "90", vente: { choix: "pec" },
    saisies_opticien: { mutuelle: { le: "x", valeur: "MUTUELLE FICTIVE" } },
  });
  // 19 clés d'origine, plus la marque du classement « À facturer » fait par Miya après l'accord et celle de la
  // facturation lancée ensuite (24/12)
  assert.equal(CLES_NON_DUPLIQUEES.length, 21);
  assert.ok((CLES_NON_DUPLIQUEES as readonly string[]).includes("a_facturer_auto"));
  assert.ok((CLES_NON_DUPLIQUEES as readonly string[]).includes("facturation_auto"));
  assert.equal(champsPourDuplicata({ mutuelle: "M", a_facturer_auto: { le: "x" } }).a_facturer_auto, undefined);
  assert.equal(champsPourDuplicata({ mutuelle: "M", facturation_auto: { etat: "a_lancer" } }).facturation_auto, undefined);
  for (const cle of ["montant_total", "part_mutuelle", "part_secu", "reste_a_charge"]) assert.ok((CLES_NON_DUPLIQUEES as readonly string[]).includes(cle), cle);
  // L'ancien dossier n'est pas modifié
  assert.equal(ancien.numero_facture, "F-1");
  assert.deepEqual(champsPourDuplicata(null), {});
});

test("dossier dupliqué : le texte de la conversation dit ce qui n'est pas repris", () => {
  assert.equal(texteDossierDuplique("Lentilles"),
    "Dossier dupliqué (Lentilles) : champs repris, sans le n° de PEC, l'accord, les montants, la vente, la commande, la facture, l'historique ni les documents.");
  assert.match(texteDossierDuplique(null), /^Dossier dupliqué \(Lunettes\)/);
  const actions = readFileSync(new URL("../app/espace/actions.ts", import.meta.url), "utf8");
  const dupliquer = actions.slice(actions.indexOf("export async function dupliquerDossier"), actions.indexOf("export async function ajouterObservation"));
  assert.match(dupliquer, /const champs = champsPourDuplicata\(d\.champs\)/);
  assert.match(dupliquer, /texte: texteDossierDuplique\(d\.type\)/);
});

test("dossier dupliqué : la lecture que l'opticien avait corrigée ne lui est pas réimposée dans la copie", () => {
  const liste = CHAMPS_DEPART;
  const noter = (c: unknown, v: string, h: string) =>
    noterDansChamps(c, liste, "Lunettes", [{ cle: "mutuelle", valeur: v }], { source: "dans le logiciel", quand: new Date(h) }).champs;
  // Le robot lit « MUTUELLE A », l'opticien la corrige (la case montrait MUTUELLE A) en « MUTUELLE B », puis il duplique
  let c = noter({}, "MUTUELLE A", "2027-01-05T10:00:00.000Z");
  c = appliquerSaisies(c, liste, new Map([["mutuelle", "MUTUELLE B"], ["numero_vente", "10001"]]), new Date("2027-01-05T11:00:00.000Z"),
    new Map([["mutuelle", "MUTUELLE A"]])).champs;
  const copie = champsPourDuplicata(c);
  assert.deepEqual(copie, {
    mutuelle: "MUTUELLE B",
    saisies_opticien: { mutuelle: { le: "2027-01-05T11:00:00.000Z", valeur: "MUTUELLE B", refusees: ["MUTUELLE A"] } },
  });
  // « Saisi par vous » dans la copie ; un document y relit la lecture corrigée : rien n'est remplacé, rien n'est dit
  assert.ok(saisieEnPlace(copie, "mutuelle"));
  const doc = champsAppris(copie, liste, [{ champ: "mutuelle", valeur: "MUTUELLE A" }], "dans le document", { quand: new Date("2027-01-06T10:00:00.000Z") });
  assert.equal(doc.champs.mutuelle, "MUTUELLE B");
  assert.deepEqual(doc.notes, []);
  // Une lecture nouvelle passe devant, et Miya le dit
  assert.equal(champsAppris(copie, liste, [{ champ: "mutuelle", valeur: "MUTUELLE C" }], "dans le document").notes.length, 1);
});

test("dossier dupliqué : une saisie déjà remplacée par Miya reste « dépassée » dans la copie", () => {
  const liste = CHAMPS_DEPART;
  // L'opticien met MUTUELLE B ; le robot lit MUTUELLE C (sa saisie est dépassée), puis il duplique
  let c = appliquerSaisies({}, liste, new Map([["mutuelle", "MUTUELLE B"]]), new Date("2027-01-05T10:00:00.000Z")).champs;
  c = noterDansChamps(c, liste, "Lunettes", [{ cle: "mutuelle", valeur: "MUTUELLE C" }], { source: "dans le logiciel", quand: new Date("2027-01-05T11:00:00.000Z") }).champs;
  const copie = champsPourDuplicata(c);
  assert.deepEqual(copie.saisies_opticien, { mutuelle: { le: "2027-01-05T10:00:00.000Z", valeur: "MUTUELLE B", depassee: "2027-01-05T11:00:00.000Z" } });
  // Miya relit MUTUELLE B dans la copie : ce n'est pas « Saisi par vous »
  const relu = noterDansChamps(copie, liste, "Lunettes", [{ cle: "mutuelle", valeur: "MUTUELLE B" }], { source: "sur la plateforme", quand: new Date("2027-01-06T10:00:00.000Z") });
  assert.equal(relu.champs.mutuelle, "MUTUELLE B");
  assert.equal(saisieEnPlace(relu.champs, "mutuelle"), null);
  assert.equal(relu.ecrits[0]?.opticien, undefined);
});
