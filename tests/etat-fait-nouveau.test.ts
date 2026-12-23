// Champs d'ÉTAT (liste de choix, Oui / Non) : une valeur que l'opticien a corrigée n'est plus bloquée à vie. Miya la
// remet quand elle voit un fait nouveau (autre valeur nouvelle dans la même lecture, mission créée après la correction
// qui a noté une autre valeur nouvelle, documents arrivés après la correction), et le dit avec la raison. Relire la
// même information ne suffit pas. Les champs texte, nombre, montant et date gardent la règle simple.
// Une seule décision (ecritureMiya, lib/champs-dossier.ts) pour le robot, les assistants de document, la conversation
// et le compte rendu de mission. Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CHAMPS_DEPART, appliquerSaisies, ecritureMiya, estChampEtat, faitNouveau, lecturesCorrigees, leverRefus, saisieEnPlace, saisieOpticien,
  type ChampDossier, type DocumentLu,
} from "../lib/champs-dossier";
import { champsAppris } from "../lib/champs-appris";
import { lectureDansUnDocument, noteConversation, noterDansChamps, noterDossier, type NoteChamp } from "../lib/robot-champs";

/** Un champ « Oui / Non » ajouté par la créatrice, et les champs de départ. */
const GARANTIE: ChampDossier = {
  cle: "garantie_casse", nom: "Garantie casse", type: "oui_non", options: [], section: "equipement", types: ["tous"], ordre: 400, consigne: "", actif: true,
};
const liste: ChampDossier[] = [...CHAMPS_DEPART, GARANTIE];
const champ = (cle: string) => liste.find((c) => c.cle === cle)!;
type C = Record<string, unknown>;

// L'horloge des essais : chaque étape une minute plus tard
let minute = 0;
const tic = () => new Date(Date.UTC(2027, 0, 5, 9, minute++));
const iso = (d: Date) => d.toISOString();

/** Le robot note des valeurs (noter_dossier, ou compte rendu de mission) ; rend les champs, l'issue et la phrase. */
function robot(champs: unknown, notes: NoteChamp[], o: { mission: string; creeeLe: string; source?: string; documents?: DocumentLu[] }) {
  const source = o.source ?? "dans le logiciel";
  const r = noterDansChamps(champs, liste, "Lunettes", notes, { source, quand: tic(), mission: o.mission, missionCreeeLe: o.creeeLe, documents: o.documents });
  return { ...r, note: noteConversation(r.ecrits, liste, source) };
}
/** L'opticien change une case de la fiche : elle montrait `vu`, il choisit `choisi` (enregistrerChampsDossier). */
const fiche = (champs: C, cle: string, vu: string, choisi: string) =>
  appliquerSaisies(champs, liste, new Map([[cle, choisi]]), tic(), new Map([[cle, vu]])).champs;

const PHRASE_REMISE = "J'ai remis « Commandée » dans Statut de la commande : nouveau n° de commande 5678 (vous aviez mis « Annulée »). Si c'est une erreur, corrigez-le dans la fiche.";

test("estChampEtat : liste de choix et Oui / Non seulement", () => {
  assert.equal(estChampEtat(champ("statut_commande")), true);
  assert.equal(estChampEtat(champ("offre")), true);
  assert.equal(estChampEtat(champ("transition")), true);
  assert.equal(estChampEtat(GARANTIE), true);
  for (const cle of ["numero_vente", "numero_commande", "montant_total", "date_commande", "quantite_boites"]) assert.equal(estChampEtat(champ(cle)), false, cle);
});

test("séquence : Commandée → Annulée par l'opticien → même information relue → nouvelle commande avec un nouveau n°", () => {
  // 1. La mission M1 lit la commande dans le logiciel
  const m1 = iso(tic());
  let c: C = robot({}, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "1234" }], { mission: "m1", creeeLe: m1 }).champs;
  assert.equal(c.statut_commande, "Commandée");
  // 2. L'opticien corrige : la commande est annulée (la case montrait « Commandée »)
  c = fiche(c, "statut_commande", "Commandée", "Annulée");
  const correction = saisieOpticien(c, "statut_commande")!;
  assert.deepEqual(lecturesCorrigees(c, "statut_commande"), ["Commandée"]);
  // 3. La même mission relit la même information : sa correction reste, rien n'est dit
  const relu = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "1234" }], { mission: "m1", creeeLe: m1 });
  assert.equal(relu.champs.statut_commande, "Annulée");
  assert.deepEqual(relu.ecrits, []);
  assert.deepEqual(relu.corriges, ["Statut de la commande"]);
  assert.deepEqual(relu.inchanges, ["N° de commande"]);
  assert.equal(relu.note, null);
  // Une NOUVELLE mission qui relit exactement la même chose n'apporte pas de fait nouveau non plus
  const m2 = iso(tic());
  const memeChose = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "1234" }], { mission: "m2", creeeLe: m2 });
  assert.equal(memeChose.champs.statut_commande, "Annulée");
  assert.deepEqual(memeChose.corriges, ["Statut de la commande"]);
  // Un document déjà là avant la correction, relu par un assistant : rien ne change
  const vieuxDoc = champsAppris(c, liste, [{ champ: "statut_commande", valeur: "Commandée" }, { champ: "numero_commande", valeur: "1234" }],
    "dans le document", { quand: tic(), documents: [{ le: m1, nom: "bon-commande.pdf" }] });
  assert.deepEqual(vieuxDoc.ecrire, {});
  assert.deepEqual(vieuxDoc.notes, []);
  // 4. Une nouvelle commande est vraiment passée : nouveau n° (noté APRÈS le statut, dans la même lecture)
  const nouvelle = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "5678" }], { mission: "m2", creeeLe: m2 });
  assert.equal(nouvelle.champs.statut_commande, "Commandée");
  assert.equal(nouvelle.champs.numero_commande, "5678");
  assert.deepEqual(nouvelle.corriges, []);
  assert.equal(nouvelle.note, `Miya a noté : N° de commande 5678 (avant : 1234) (lu dans le logiciel). ${PHRASE_REMISE}`);
  // La valeur sort des refus ; sa marque garde sa date et sa valeur, elle n'est plus « Saisi par vous »
  assert.deepEqual(lecturesCorrigees(nouvelle.champs, "statut_commande"), []);
  const marque = saisieOpticien(nouvelle.champs, "statut_commande")!;
  assert.equal(marque.le, correction.le);
  assert.equal(marque.valeur, "Annulée");
  assert.equal(marque.refusees, undefined);
  assert.ok(marque.depassee);
  assert.equal(saisieEnPlace(nouvelle.champs, "statut_commande"), null);
  // L'historique garde sa correction : l'ancienne valeur (la sienne), sa date et la raison
  const historique = nouvelle.champs.historique_champs as Record<string, unknown>[];
  const derniere = historique[historique.length - 1];
  assert.deepEqual({ ...derniere, le: undefined }, {
    cle: "statut_commande", avant: "Annulée", apres: "Commandée", par: "miya", source: "dans le logiciel", le: undefined, mission: "m2", opticien: true,
    remise: { refusee: "Commandée", raison: "nouveau n° de commande 5678", corrigee_le: correction.le },
  });
  // 5. L'opticien corrige encore (« Annulée ») : la même information relue ne revient plus
  c = fiche(nouvelle.champs, "statut_commande", "Commandée", "Annulée");
  assert.deepEqual(lecturesCorrigees(c, "statut_commande"), ["Commandée"]);
  const encore = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "5678" }], { mission: "m2", creeeLe: m2 });
  assert.equal(encore.champs.statut_commande, "Annulée");
  assert.equal(encore.note, null);
});

test("mission créée après la correction : un autre n° déjà noté par elle compte ; pas pour une mission d'avant", () => {
  const m1 = iso(tic());
  let c: C = robot({}, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "1234" }], { mission: "m1", creeeLe: m1 }).champs;
  c = fiche(c, "statut_commande", "Commandée", "Annulée");
  // La mission d'avant la correction note une nouvelle date de commande, puis, plus tard, le statut seul : la correction reste
  const avant1 = robot(c, [{ cle: "date_commande", valeur: "06/01/2027" }], { mission: "m1", creeeLe: m1 });
  const avant2 = robot(avant1.champs, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m1", creeeLe: m1 });
  assert.equal(avant2.champs.statut_commande, "Annulée");
  // Une mission créée après la correction fait la même chose : son n° noté plus tôt est un fait nouveau
  const m3 = iso(tic());
  const apres1 = robot(c, [{ cle: "numero_commande", valeur: "9012" }], { mission: "m3", creeeLe: m3 });
  const apres2 = robot(apres1.champs, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m3", creeeLe: m3 });
  assert.equal(apres2.champs.statut_commande, "Commandée");
  assert.equal(apres2.note, "J'ai remis « Commandée » dans Statut de la commande : nouveau n° de commande 9012 (vous aviez mis « Annulée »). Si c'est une erreur, corrigez-le dans la fiche.");
  // Ce n° n'est plus en place (l'opticien l'a changé depuis) : il ne prouve plus rien
  const change = { ...apres1.champs, numero_commande: "1234" };
  assert.equal(robot(change, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m3", creeeLe: m3 }).champs.statut_commande, "Annulée");
  // Le compte rendu de la mission (même règle, même fonction) : une nouvelle date dans le même compte rendu
  const compteRendu = robot(c, [{ cle: "date_commande", valeur: "2027-01-07" }, { cle: "statut_commande", valeur: "Commandée" }],
    { mission: "m1", creeeLe: m1, source: "dans le compte rendu de la mission" });
  assert.equal(compteRendu.champs.statut_commande, "Commandée");
  assert.match(compteRendu.note ?? "", /J'ai remis « Commandée » dans Statut de la commande : nouvelle date de commande 07\/01\/2027 \(vous aviez mis « Annulée »\)\./);
});

test("document arrivé après la correction : l'état revient ; un document d'avant, ou mêlé à un ancien, non", () => {
  const m1 = iso(tic());
  let c: C = robot({}, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m1", creeeLe: m1 }).champs;
  c = fiche(c, "statut_commande", "Commandée", "Annulée");
  const corrigeeLe = saisieOpticien(c, "statut_commande")!.le;
  const avantCorrection = iso(new Date(Date.parse(corrigeeLe) - 60_000));
  const apresCorrection = iso(tic());
  const lire = (documents: DocumentLu[]) => champsAppris(c, liste, [{ champ: "statut_commande", valeur: "commandée" }], "dans le document", { quand: tic(), documents });
  // Un nouveau bon de commande déposé après la correction
  const nouveau = lire([{ le: apresCorrection, nom: "bon-commande-2.pdf" }]);
  assert.deepEqual(nouveau.ecrire, { statut_commande: "Commandée" });
  assert.deepEqual(nouveau.notes, ["J'ai remis « Commandée » dans Statut de la commande : nouveau document « bon-commande-2.pdf » (vous aviez mis « Annulée »). Si c'est une erreur, corrigez-le dans la fiche."]);
  assert.deepEqual(lecturesCorrigees(nouveau.champs, "statut_commande"), []);
  assert.equal(saisieEnPlace(nouveau.champs, "statut_commande"), null);
  const h = nouveau.champs.historique_champs as Record<string, unknown>[];
  assert.deepEqual(h[h.length - 1].remise, { refusee: "Commandée", raison: "nouveau document « bon-commande-2.pdf »", corrigee_le: corrigeeLe });
  // Sans nom : la date d'arrivée
  assert.match(lire([{ le: apresCorrection }]).notes[0], /: nouveau document reçu le 05\/01\/2027 \(vous aviez mis « Annulée »\)/);
  // Un document arrivé avant la correction, ou mêlé à un ancien : on ne sait pas d'où vient la lecture, la correction reste
  assert.deepEqual(lire([{ le: avantCorrection, nom: "bon-commande.pdf" }]).ecrire, {});
  assert.deepEqual(lire([{ le: avantCorrection }, { le: apresCorrection }]).ecrire, {});
  assert.deepEqual(lire([{ le: "" }]).ecrire, {});
  // Le robot, quand sa lecture vient des documents de sa mission, tous arrivés après la correction
  const parRobot = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }],
    { mission: "m4", creeeLe: apresCorrection, source: "dans le document joint", documents: [{ le: apresCorrection, nom: "bon-commande-2.pdf" }] });
  assert.equal(parRobot.champs.statut_commande, "Commandée");
  assert.match(parRobot.note ?? "", /nouveau document « bon-commande-2\.pdf »/);
  assert.equal(lectureDansUnDocument("dans le document joint"), true);
  assert.equal(lectureDansUnDocument("sur le bon de commande PDF"), true);
  assert.equal(lectureDansUnDocument("dans le logiciel"), false);
  assert.equal(lectureDansUnDocument("dans le compte rendu de la mission"), false);
});

test("Oui / Non : la même relecture reste corrigée, un fait nouveau la remet ; un autre état ne prouve rien", () => {
  const m1 = iso(tic());
  let c: C = robot({}, [{ cle: "transition", valeur: "Oui" }, { cle: "garantie_casse", valeur: true }], { mission: "m1", creeeLe: m1 }).champs;
  assert.equal(c.transition, "Oui");
  assert.equal(c.garantie_casse, "Oui");
  c = fiche(c, "transition", "Oui", "Non");
  c = fiche(c, "garantie_casse", "Oui", "Non");
  // Relecture identique, et un autre état nouveau (Offre) : ce n'est pas un fait nouveau
  const relu = robot(c, [{ cle: "transition", valeur: "Oui" }, { cle: "garantie_casse", valeur: "oui" }, { cle: "offre", valeur: "B (libre)" }], { mission: "m1", creeeLe: m1 });
  assert.equal(relu.champs.transition, "Non");
  assert.equal(relu.champs.garantie_casse, "Non");
  assert.equal(relu.champs.offre, "B (libre)");
  assert.deepEqual(relu.corriges, ["Transition", "Garantie casse"]);
  // Une nouvelle couleur de verres lue en même temps : les deux reviennent, chacun avec sa phrase
  const nouveau = robot(c, [{ cle: "transition", valeur: "Oui" }, { cle: "garantie_casse", valeur: "Oui" }, { cle: "couleur", valeur: "Gris" }], { mission: "m1", creeeLe: m1 });
  assert.equal(nouveau.champs.transition, "Oui");
  assert.equal(nouveau.champs.garantie_casse, "Oui");
  assert.equal(nouveau.note, "Miya a noté : Couleur Gris (lu dans le logiciel). "
    + "J'ai remis « Oui » dans Transition : nouvelle couleur Gris (vous aviez mis « Non »). Si c'est une erreur, corrigez-le dans la fiche. "
    + "J'ai remis « Oui » dans Garantie casse : nouvelle couleur Gris (vous aviez mis « Non »). Si c'est une erreur, corrigez-le dans la fiche.");
  // Un assistant de document : même règle
  const doc = champsAppris(c, liste, [{ champ: "garantie_casse", valeur: "Oui" }, { champ: "verres", valeur: "VERRES FICTIFS 1.6" }], "dans le document", { quand: tic() });
  assert.deepEqual(doc.ecrire, { verres: "VERRES FICTIFS 1.6", garantie_casse: "Oui" });
  assert.deepEqual(doc.notes, ["J'ai remis « Oui » dans Garantie casse : nouveaux verres VERRES FICTIFS 1.6 (vous aviez mis « Non »). Si c'est une erreur, corrigez-le dans la fiche."]);
});

test("champ texte : une lecture corrigée reste corrigée, même avec un fait nouveau ; seule une autre valeur la remplace", () => {
  const m1 = iso(tic());
  let c: C = robot({}, [{ cle: "numero_vente", valeur: "14265" }], { mission: "m1", creeeLe: m1 }).champs;
  c = fiche(c, "numero_vente", "14265", "14256");
  const m2 = iso(tic());
  const later = iso(tic());
  // Nouveau n° de commande, mission et document d'après la correction : 14265 n'est toujours pas réimposé
  const r = robot(c, [{ cle: "numero_vente", valeur: "14265" }, { cle: "numero_commande", valeur: "5678" }],
    { mission: "m2", creeeLe: m2, source: "dans le document joint", documents: [{ le: later }] });
  assert.equal(r.champs.numero_vente, "14256");
  assert.equal(r.champs.numero_commande, "5678");
  assert.deepEqual(r.corriges, ["N° de vente du logiciel"]);
  const doc = champsAppris(c, liste, [{ champ: "numero_vente", valeur: "14265" }, { champ: "numero_commande", valeur: "5678" }], "dans le document",
    { quand: tic(), documents: [{ le: later }] });
  assert.deepEqual(doc.ecrire, { numero_commande: "5678" });
  // Une autre valeur passe devant, comme avant
  assert.equal(robot(c, [{ cle: "numero_vente", valeur: "14270" }], { mission: "m2", creeeLe: m2 }).champs.numero_vente, "14270");
  // Même règle pour une date ou un montant (pas des états)
  assert.equal(ecritureMiya(c, champ("numero_vente"), "14265", "dans le logiciel", { autres: [{ ...champ("numero_commande"), valeur: "5678" }] }).ecrire, false);
});

test("conversation : ce que l'opticien écrit s'applique ; sa correction compte, et un fait nouveau la lève ensuite", () => {
  const m1 = iso(tic());
  let c: C = robot({}, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m1", creeeLe: m1 }).champs;
  // « La commande est annulée » dans la conversation : c'est sa saisie, « Commandée » est une lecture corrigée
  const message = champsAppris(c, liste, [{ champ: "statut_commande", valeur: "Annulée" }], "dans votre message", { parOpticien: true, quand: tic() });
  c = message.champs;
  assert.equal(c.statut_commande, "Annulée");
  assert.deepEqual(lecturesCorrigees(c, "statut_commande"), ["Commandée"]);
  assert.equal(robot(c, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m1", creeeLe: m1 }).champs.statut_commande, "Annulée");
  // Fait nouveau : remis, avec la phrase
  const fait = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "5678" }], { mission: "m1", creeeLe: m1 });
  assert.equal(fait.champs.statut_commande, "Commandée");
  assert.match(fait.note ?? "", /J'ai remis « Commandée » dans Statut de la commande : nouveau n° de commande 5678 \(vous aviez mis « Annulée »\)/);
  // L'opticien remet lui-même « Commandée » dans la conversation : sa valeur, plus rien de refusé
  const sienne = champsAppris(c, liste, [{ champ: "statut_commande", valeur: "Commandée" }], "dans votre message", { parOpticien: true, quand: tic() });
  assert.equal(sienne.champs.statut_commande, "Commandée");
  assert.deepEqual(lecturesCorrigees(sienne.champs, "statut_commande"), []);
});

test("faitNouveau : la raison en clair, ou rien", () => {
  const c: C = {
    statut_commande: "Annulée", numero_commande: "1234",
    saisies_opticien: { statut_commande: { le: "2027-01-05T10:00:00.000Z", valeur: "Annulée", refusees: ["Commandée"] } },
    historique_champs: [
      { cle: "numero_commande", avant: "", apres: "1234", par: "miya", source: "dans le logiciel", le: "2027-01-05T11:00:00.000Z", mission: "m9" },
      { cle: "offre", avant: "", apres: "B (libre)", par: "miya", source: "dans le logiciel", le: "2027-01-05T11:00:00.000Z", mission: "m9" },
    ],
  };
  const s = champ("statut_commande");
  // Sans marque de l'opticien : rien à lever
  assert.equal(faitNouveau({ statut_commande: "Annulée" }, s, { autres: [{ ...champ("numero_commande"), valeur: "1" }] }), null);
  assert.equal(faitNouveau(c, s), null);
  // Une autre valeur nouvelle : le nom du champ en minuscules, accordé
  assert.equal(faitNouveau(c, s, { autres: [{ ...champ("numero_pec"), valeur: "P-1" }] }), "nouveau n° PEC P-1");
  assert.equal(faitNouveau(c, s, { autres: [{ ...champ("date_livraison"), valeur: "2027-02-01" }] }), "nouvelle date de livraison prévue 01/02/2027");
  assert.match(faitNouveau(c, s, { autres: [{ ...champ("part_mutuelle"), valeur: "120" }] }) ?? "", /^nouvelle part mutuelle 120,00\s€$/u);
  assert.match(faitNouveau(c, s, { autres: [{ ...champ("montant_total"), valeur: "300" }] }) ?? "", /^nouveau total TTC 300,00\s€$/u);
  // Un autre état, ou ce même champ, ne compte pas
  assert.equal(faitNouveau(c, s, { autres: [{ ...champ("offre"), valeur: "B (libre)" }, { ...s, valeur: "Commandée" }] }), null);
  // Mission : créée après la correction, avec un n° noté par elle et toujours en place
  const mission = { id: "m9", creeeLe: "2027-01-05T10:30:00.000Z" };
  assert.equal(faitNouveau(c, s, { mission, liste }), "nouveau n° de commande 1234");
  assert.equal(faitNouveau(c, s, { mission: { ...mission, creeeLe: "2027-01-05T09:30:00.000Z" }, liste }), null);
  assert.equal(faitNouveau(c, s, { mission: { ...mission, id: "autre" }, liste }), null);
  assert.equal(faitNouveau(c, s, { mission }), null, "sans la liste des champs, l'historique ne se lit pas");
  // Une date de base de données (microsecondes, fuseau) se compare bien
  assert.equal(faitNouveau(c, s, { documents: [{ le: "2027-01-05T10:00:00.123456+00:00", nom: "a.pdf" }] }), "nouveau document « a.pdf »");
  assert.equal(faitNouveau(c, s, { documents: [{ le: "2027-01-05T09:59:59.999999+00:00", nom: "a.pdf" }] }), null);
  // Le champ d'état est la seule cible : un champ texte n'est jamais levé par ecritureMiya, même avec la raison
  assert.equal(ecritureMiya(c, s, "Commandée", "dans le logiciel").ecrire, false, "sans contexte : règle d'avant");
  assert.equal(ecritureMiya(c, s, "Commandée", "dans le logiciel", {}).ecrire, false, "contexte vide : aucun fait nouveau");
});

test("leverRefus : seule la valeur remise sort des refus, la marque reste", () => {
  const champs: C = { saisies_opticien: { transition: { le: "2027-01-05T10:00:00.000Z", valeur: "Non", refusees: ["Oui", "Peut-être"] }, autre: { le: "x", valeur: "y" } } };
  leverRefus(champs, champ("transition"), "Oui");
  assert.deepEqual(champs.saisies_opticien, { transition: { le: "2027-01-05T10:00:00.000Z", valeur: "Non", refusees: ["Peut-être"] }, autre: { le: "x", valeur: "y" } });
  leverRefus(champs, champ("transition"), "Peut-être");
  assert.deepEqual(champs.saisies_opticien, { transition: { le: "2027-01-05T10:00:00.000Z", valeur: "Non" }, autre: { le: "x", valeur: "y" } });
  const sans: C = { saisies_opticien: { transition: { le: "x", valeur: "Non" } } };
  leverRefus(sans, champ("transition"), "Oui");
  assert.deepEqual(sans, { saisies_opticien: { transition: { le: "x", valeur: "Non" } } });
});

// ---------------------------------------------------------------- Le robot en base (faux client)

type Appel = { table: string; op: "select" | "insert" | "update"; colonnes?: string; filtres: [string, unknown][]; valeur?: unknown };
function fauxClient(repondre: (a: Appel) => { data?: unknown; error?: unknown }) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => { appels.push(a); const r = repondre(a); return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); };
    const q: Record<string, unknown> = {
      select: (cols?: string) => { if (a.op === "select" && typeof cols === "string") a.colonnes = cols; return q; },
      insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; }, update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; }, in: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; },
      order: () => q, limit: () => q, single: fin, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[1];

test("noter_dossier en base : la date de la mission et ses documents (même magasin) servent au fait nouveau", async () => {
  const corrige: C = {
    statut_commande: "Annulée", numero_commande: "1234",
    saisies_opticien: { statut_commande: { le: "2027-01-05T10:00:00.000Z", valeur: "Annulée", refusees: ["Commandée"] } },
  };
  const essai = (source: string, docs: { nom: string; created_at: string }[]) => {
    const f = fauxClient((a) => {
      if (a.table === "missions") return { data: { statut: "en_cours", created_at: "2027-01-05T11:00:00.000Z", document_ids: ["doc1", "doc1"] } };
      if (a.table === "documents") return { data: docs };
      if (a.table === "dossiers" && a.op === "select" && a.colonnes?.includes("type")) return { data: { type: "Lunettes", champs: corrige, updated_at: "t1" } };
      if (a.table === "dossiers" && a.op === "update") return { data: [{ id: "d1" }] };
      return { data: null, error: { message: "non lu" } };
    });
    return { ...f, r: noterDossier(f.db, { id: "m5", owner_id: "o1", dossier_id: "d1" }, [{ cle: "statut_commande", valeur: "Commandée" }], source, { liste }) };
  };
  // Lu dans le bon de commande joint à la mission, arrivé après la correction : remis, et c'est dit
  const doc = essai("dans le bon de commande PDF", [{ nom: "bon-commande-2.pdf", created_at: "2027-01-05T10:45:00.000Z" }]);
  const r = await doc.r;
  assert.equal(r.ecrits[0]?.apres, "Commandée");
  assert.equal(r.notes[0], "J'ai remis « Commandée » dans Statut de la commande : nouveau document « bon-commande-2.pdf » (vous aviez mis « Annulée »). Si c'est une erreur, corrigez-le dans la fiche.");
  const lecture = doc.appels.find((a) => a.table === "documents")!;
  assert.equal(filtre(lecture, "owner_id"), "o1");
  assert.deepEqual(filtre(lecture, "id"), ["doc1"]);
  assert.match(doc.appels.find((a) => a.table === "missions")!.colonnes ?? "", /created_at, document_ids/);
  // Document d'avant la correction : la correction reste, et le robot sait pourquoi
  const vieux = await essai("dans le document joint", [{ nom: "bon-commande.pdf", created_at: "2027-01-05T09:00:00.000Z" }]).r;
  assert.deepEqual(vieux.ecrits, []);
  assert.match(vieux.texte, /un état ne revient qu'avec un fait nouveau noté en même temps/);
  // Lu dans le logiciel : les documents de la mission ne sont pas lus du tout
  const logiciel = essai("dans le logiciel", [{ nom: "bon-commande-2.pdf", created_at: "2027-01-05T10:45:00.000Z" }]);
  assert.deepEqual((await logiciel.r).ecrits, []);
  assert.equal(logiciel.appels.some((a) => a.table === "documents"), false);
});
