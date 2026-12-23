// Champs d'ÉTAT (liste de choix, Oui / Non) : une valeur que l'opticien a corrigée n'est plus bloquée à vie. Miya la
// remet quand elle voit un fait nouveau (un autre n°, une date ou un montant VRAIMENT nouveau dans la même lecture,
// une mission créée après la correction qui en a noté un, des documents arrivés après la correction), et le dit avec
// la raison. Relire la même information ne suffit pas : même numéro écrit autrement, texte libre retranscrit
// autrement, case vide remplie par la même source pas à jour, vieux document relu. Les champs texte, nombre, montant
// et date gardent la règle simple. Une seule décision (ecritureMiya / faitNouveau, lib/champs-dossier.ts) pour le
// robot, les assistants de document, la conversation et le compte rendu de mission. Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CHAMPS_DEPART, appliquerSaisies, ecritureMiya, estChampEtat, faitNouveau, lecturesCorrigees, leverRefus, prouveUnFait, saisieEnPlace, saisieOpticien,
  type ChampDossier, type DocumentLu,
} from "../lib/champs-dossier";
import { champsAppris } from "../lib/champs-appris";
import { noteConversation, noterDansChamps, noterDossier, texteChampsPourRobot, type NoteChamp } from "../lib/robot-champs";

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
function robot(champs: unknown, notes: NoteChamp[], o: { mission: string; creeeLe: string; source?: string }) {
  const source = o.source ?? "dans le logiciel";
  const r = noterDansChamps(champs, liste, "Lunettes", notes, { source, quand: tic(), mission: o.mission, missionCreeeLe: o.creeeLe });
  return { ...r, note: noteConversation(r.ecrits, liste, source) };
}
/** L'opticien change une case de la fiche : elle montrait `vu`, il choisit `choisi` (enregistrerChampsDossier). */
const fiche = (champs: C, cle: string, vu: string, choisi: string) =>
  appliquerSaisies(champs, liste, new Map([[cle, choisi]]), tic(), new Map([[cle, vu]])).champs;
/** Miya a noté « Commandée » et le n° 1234 (mission m1), puis l'opticien a corrigé en « Annulée ». */
function commandeAnnulee(autres: NoteChamp[] = [{ cle: "numero_commande", valeur: "1234" }]) {
  const m1 = iso(tic());
  const lu = robot({}, [{ cle: "statut_commande", valeur: "Commandée" }, ...autres], { mission: "m1", creeeLe: m1 }).champs;
  return { m1, c: fiche(lu, "statut_commande", "Commandée", "Annulée") };
}

const PHRASE_REMISE = "J'ai remis « Commandée » dans Statut de la commande : nouveau n° de commande 5678 (vous aviez mis « Annulée »). Si c'est une erreur, corrigez-le dans la fiche.";

test("estChampEtat et prouveUnFait : quels champs sont des états, lesquels peuvent prouver un fait nouveau", () => {
  for (const cle of ["statut_commande", "offre", "transition"]) assert.equal(estChampEtat(champ(cle)), true, cle);
  assert.equal(estChampEtat(GARANTIE), true);
  for (const cle of ["numero_vente", "numero_commande", "montant_total", "date_commande", "quantite_boites"]) assert.equal(estChampEtat(champ(cle)), false, cle);
  // Un numéro, une date, un montant : oui
  for (const cle of ["numero_pec", "numero_vente", "numero_facture", "numero_commande", "date_commande", "date_accord", "montant_total", "part_mutuelle", "montant_accorde"]) {
    assert.equal(prouveUnFait(champ(cle)), true, cle);
  }
  // Un texte libre, un nombre, un état : non
  for (const cle of ["mutuelle", "verres", "monture", "couleur", "fournisseur", "plateforme", "verre_droit", "lentilles", "quantite_boites", "statut_commande", "offre", "transition"]) {
    assert.equal(prouveUnFait(champ(cle)), false, cle);
  }
  // Un champ ajouté par la créatrice : reconnu à son nom ou à sa clé
  const ajoute = (cle: string, nom: string, type: ChampDossier["type"] = "texte") => ({ cle, nom, type });
  assert.equal(prouveUnFait(ajoute("n_de_suivi", "N° de suivi")), true);
  assert.equal(prouveUnFait(ajoute("bon_livraison", "Numéro du bon de livraison")), true);
  assert.equal(prouveUnFait(ajoute("date_relance", "Date de relance", "date")), true);
  assert.equal(prouveUnFait(ajoute("nom_conseiller", "Nom du conseiller")), false);
  assert.equal(prouveUnFait(ajoute("notes", "Notes")), false);
});

test("séquence : Commandée → Annulée par l'opticien → même information relue → nouvelle commande avec un nouveau n°", () => {
  // 1. La mission M1 lit la commande dans le logiciel ; 2. l'opticien corrige : la commande est annulée
  const { m1, c: corrige } = commandeAnnulee();
  let c = corrige;
  assert.equal(c.statut_commande, "Annulée");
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
  // 5. L'opticien corrige encore (« Annulée ») : la même information relue ne revient plus, même écrite autrement
  c = fiche(nouvelle.champs, "statut_commande", "Commandée", "Annulée");
  assert.deepEqual(lecturesCorrigees(c, "statut_commande"), ["Commandée"]);
  const m3 = iso(tic());
  for (const n of ["5678", "CDE-5678", "N° 005678"]) {
    const encore = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: n }], { mission: "m3", creeeLe: m3 });
    assert.equal(encore.champs.statut_commande, "Annulée", n);
    assert.doesNotMatch(encore.note ?? "", /J'ai remis/, n);
  }
  // Ni l'ancien n° 1234, déjà connu à la correction
  const ancien = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "1234" }], { mission: "m3", creeeLe: m3 });
  assert.equal(ancien.champs.numero_commande, "1234");
  assert.equal(ancien.champs.statut_commande, "Annulée");
});

test("relecture : un texte libre retranscrit autrement ne fait pas revenir l'état, mission après mission", () => {
  // Miya note « Commandée » et la mutuelle ; à chaque mission, MyEasy (pas à jour) est relu et la mutuelle retranscrite autrement
  let c: C = robot({}, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "mutuelle", valeur: "MUTUELLE FICTIVE" }], { mission: "m1", creeeLe: iso(tic()) }).champs;
  c = fiche(c, "statut_commande", "Commandée", "Annulée");
  for (const [i, ecriture] of ["Mutuelle Fictive", "MUTUELLE FICTIVE", "M.U.T. Fictive", "mutuelle fictive"].entries()) {
    const r = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "mutuelle", valeur: ecriture }], { mission: `m${i + 2}`, creeeLe: iso(tic()) });
    assert.equal(r.champs.statut_commande, "Annulée", ecriture);
    assert.deepEqual(r.corriges, ["Statut de la commande"], ecriture);
    assert.doesNotMatch(r.note ?? "", /J'ai remis/, ecriture);
    // Puis l'état suivant de la mission : rien de nouveau non plus dans ce qu'elle a déjà noté
    assert.equal(robot(r.champs, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: `m${i + 2}`, creeeLe: iso(tic()) }).champs.statut_commande, "Annulée");
    c = r.champs;
  }
  // Pareil pour les verres retranscrits autrement
  let v: C = robot({}, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "verres", valeur: "VERRE FICTIF 1.6 TRAITEMENT X" }], { mission: "m1", creeeLe: iso(tic()) }).champs;
  v = fiche(v, "statut_commande", "Commandée", "Annulée");
  const verres = robot(v, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "verres", valeur: "Verre Fictif 1,6 Traitement X" }], { mission: "m2", creeeLe: iso(tic()) });
  assert.equal(verres.champs.statut_commande, "Annulée");
  // Et un n° écrit autrement dans la même mission
  const { m1, c: n } = commandeAnnulee();
  const autrement = robot(n, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "CDE-1234" }], { mission: "m1", creeeLe: m1 });
  assert.equal(autrement.champs.numero_commande, "CDE-1234");
  assert.equal(autrement.champs.statut_commande, "Annulée");
  assert.equal(autrement.note, "Miya a noté : N° de commande CDE-1234 (avant : 1234) (lu dans le logiciel).");
});

test("case vide remplie par la même source, ou valeur de l'opticien remplacée : pas un fait nouveau ; case qu'il avait vidée : oui", () => {
  // La mission 2 relit le même MyEasy et note cette fois la date de commande (vide jusque-là) : ce n'est pas nouveau
  const { c } = commandeAnnulee();
  const m2 = iso(tic());
  const r = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "1234" }, { cle: "date_commande", valeur: "03/01/2027" }],
    { mission: "m2", creeeLe: m2 });
  assert.equal(r.champs.date_commande, "2027-01-03");
  assert.equal(r.champs.statut_commande, "Annulée");
  assert.equal(r.note, "Miya a noté : Date de commande 03/01/2027 (lu dans le logiciel).");
  // Plus tard dans la même mission (créée après la correction) : cette date notée ne prouve rien non plus
  assert.equal(robot(r.champs, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m2", creeeLe: m2 }).champs.statut_commande, "Annulée");
  // Le n° que l'opticien avait tapé lui-même, remplacé par une lecture : la lecture passe devant, mais l'état reste corrigé
  const tape = fiche(c, "numero_commande", "1234", "1111");
  const surSaisie = robot(tape, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "2222" }], { mission: "m2", creeeLe: m2 });
  assert.equal(surSaisie.champs.numero_commande, "2222");
  assert.equal(surSaisie.champs.statut_commande, "Annulée");
  // L'opticien avait vidé le n° (1234 refusé) : 1234 écrit autrement ne revient pas comme fait nouveau…
  const vide = fiche(c, "numero_commande", "1234", "");
  assert.deepEqual(lecturesCorrigees(vide, "numero_commande"), ["1234"]);
  const memeNumero = robot(vide, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "CDE-1234" }], { mission: "m2", creeeLe: m2 });
  assert.equal(memeNumero.champs.statut_commande, "Annulée");
  // … mais un autre n° dans la case qu'il avait vidée, oui
  const autreNumero = robot(vide, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "5678" }], { mission: "m2", creeeLe: m2 });
  assert.equal(autreNumero.champs.statut_commande, "Commandée");
  assert.match(autreNumero.note ?? "", /J'ai remis « Commandée » dans Statut de la commande : nouveau n° de commande 5678 \(vous aviez mis « Annulée »\)\./);
});

test("une clé donnée deux fois dans le même appel : seule la dernière valeur compte", () => {
  const { m1, c } = commandeAnnulee();
  const r = robot(c, [{ cle: "numero_commande", valeur: "1243" }, { cle: "numero_commande", valeur: "1234" }, { cle: "statut_commande", valeur: "Commandée" }],
    { mission: "m1", creeeLe: m1 });
  assert.equal(r.champs.numero_commande, "1234");
  assert.equal(r.champs.statut_commande, "Annulée");
  assert.deepEqual(r.ecrits, []);
  assert.deepEqual(r.inchanges, ["N° de commande"]);
  assert.equal(r.note, null);
  // Une dernière valeur vide n'efface pas la précédente
  const vide = robot(c, [{ cle: "numero_commande", valeur: "5678" }, { cle: "numero_commande", valeur: "" }], { mission: "m1", creeeLe: m1 });
  assert.equal(vide.champs.numero_commande, "5678");
  assert.deepEqual(vide.refus, []);
  // Même chose pour un assistant de document
  const doc = champsAppris(c, liste, [{ champ: "numero_commande", valeur: "1243" }, { champ: "numero_commande", valeur: "1234" }, { champ: "statut_commande", valeur: "Commandée" }],
    "dans le document", { quand: tic() });
  assert.deepEqual(doc.ecrire, {});
  assert.deepEqual(doc.notes, []);
  // Sur deux appels d'une mission créée après la correction : 1243 puis retour à 1234 (déjà connu) ne prouve rien
  const m2 = iso(tic());
  const a = robot(c, [{ cle: "numero_commande", valeur: "1243" }], { mission: "m2", creeeLe: m2 });
  const b = robot(a.champs, [{ cle: "numero_commande", valeur: "1234" }], { mission: "m2", creeeLe: m2 });
  assert.equal(robot(b.champs, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m2", creeeLe: m2 }).champs.statut_commande, "Annulée");
});

test("la phrase dit la valeur vraiment remplacée quand la fiche montrait une autre lecture de Miya", () => {
  const { m1, c: corrige } = commandeAnnulee();
  // Miya lit ensuite « Reçue » et l'écrit (la saisie de l'opticien est dépassée)
  const recue = robot(corrige, [{ cle: "statut_commande", valeur: "Reçue" }], { mission: "m1", creeeLe: m1 });
  assert.equal(recue.champs.statut_commande, "Reçue");
  // Puis une nouvelle commande, avec un n° nouveau : « Reçue » est citée, puis sa correction et sa date
  const r = robot(recue.champs, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "5678" }], { mission: "m1", creeeLe: m1 });
  assert.equal(r.champs.statut_commande, "Commandée");
  assert.equal(r.note, "Miya a noté : N° de commande 5678 (avant : 1234) (lu dans le logiciel). "
    + "J'ai remis « Commandée » dans Statut de la commande : nouveau n° de commande 5678 (la fiche disait « Reçue » ; vous aviez corrigé en « Annulée » le 05/01). "
    + "Si c'est une erreur, corrigez-le dans la fiche.");
  // Il avait vidé le champ, et Miya y a écrit autre chose depuis
  const vidé: C = {
    statut_commande: "Reçue", numero_commande: "1234",
    saisies_opticien: { statut_commande: { le: "2027-01-05T23:30:00.000Z", valeur: "", refusees: ["Commandée"], depassee: "2027-01-06T08:00:00.000Z" } },
  };
  const d = ecritureMiya(vidé, champ("statut_commande"), "Commandée", "dans le logiciel", { autres: [{ ...champ("numero_commande"), valeur: "5678", avant: "1234" }] });
  // 23 h 30 UTC le 05/01 = le 06/01 à Paris
  assert.equal(d.note, "J'ai remis « Commandée » dans Statut de la commande : nouveau n° de commande 5678 (la fiche disait « Reçue » ; vous aviez vidé ce champ le 06/01). Si c'est une erreur, corrigez-le dans la fiche.");
});

test("le robot : la réponse ne lui dit pas comment faire revenir un état ; il renote avec ce qu'il lit sur le même écran : rien ne change", () => {
  const { m1, c } = commandeAnnulee();
  const a = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m1", creeeLe: m1 });
  assert.deepEqual(a.corriges, ["Statut de la commande"]);
  // Le fournisseur (vide jusque-là) lu sur le même écran, noté avec le statut
  const b = robot(a.champs, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "fournisseur", valeur: "FOURNISSEUR FICTIF" }], { mission: "m1", creeeLe: m1 });
  assert.equal(b.champs.fournisseur, "FOURNISSEUR FICTIF");
  assert.equal(b.champs.statut_commande, "Annulée");
  // Ni la consigne, ni la description de l'outil ne parlent de fait nouveau
  const consigne = texteChampsPourRobot(liste, "Lunettes", c);
  assert.match(consigne, /\(une valeur qu'il a déjà corrigée n'est pas reprise\)\. /);
  assert.doesNotMatch(consigne, /fait nouveau|autre n° ou une autre date/);
  const worker = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  assert.match(worker, /\(une lecture qu'il a déjà corrigée n'est pas reprise\)\. Les montants s'écrivent 300,50/);
  assert.doesNotMatch(worker, /revient seulement avec un fait nouveau/);
});

test("mission créée après la correction : un autre n° déjà noté par elle compte ; pas pour une mission d'avant", () => {
  const { m1, c } = commandeAnnulee();
  // La mission d'avant la correction note un nouveau n°, puis, plus tard, le statut seul : la correction reste
  const avant1 = robot(c, [{ cle: "numero_commande", valeur: "9012" }], { mission: "m1", creeeLe: m1 });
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
  // Une case vide remplie par cette mission ne prouve rien
  const date = robot(c, [{ cle: "date_commande", valeur: "06/01/2027" }], { mission: "m3", creeeLe: m3 });
  assert.equal(robot(date.champs, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m3", creeeLe: m3 }).champs.statut_commande, "Annulée");
  // Le compte rendu de la mission (même règle, même fonction) : un nouveau n° dans le même compte rendu
  const compteRendu = robot(c, [{ cle: "numero_commande", valeur: "4321" }, { cle: "statut_commande", valeur: "Commandée" }],
    { mission: "m1", creeeLe: m1, source: "dans le compte rendu de la mission" });
  assert.equal(compteRendu.champs.statut_commande, "Commandée");
  assert.match(compteRendu.note ?? "", /J'ai remis « Commandée » dans Statut de la commande : nouveau n° de commande 4321 \(vous aviez mis « Annulée »\)\./);
});

test("document arrivé après la correction (assistants) : l'état revient ; un vieux document relu, non, même avec une autre valeur", () => {
  const { c } = commandeAnnulee();
  const corrigeeLe = saisieOpticien(c, "statut_commande")!.le;
  const avantCorrection = iso(new Date(Date.parse(corrigeeLe) - 60_000));
  const apresCorrection = iso(tic());
  const lire = (documents: DocumentLu[], autres: { champ: string; valeur: string }[] = []) =>
    champsAppris(c, liste, [{ champ: "statut_commande", valeur: "commandée" }, ...autres], "dans le document", { quand: tic(), documents });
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
  // Un vieux document relu qui donne aussi un autre n° : le n° s'écrit, l'état reste corrigé
  const vieux = lire([{ le: avantCorrection, nom: "bon-commande.pdf" }], [{ champ: "numero_commande", valeur: "5678" }]);
  assert.deepEqual(vieux.ecrire, { numero_commande: "5678" });
  assert.deepEqual(vieux.notes, []);
  // Date inconnue : comptée comme un vieux document
  assert.deepEqual(lire([{ le: "" }], [{ champ: "numero_commande", valeur: "5678" }]).ecrire, { numero_commande: "5678" });
  // Un vieux et un nouveau document lus ensemble : le nouveau n° compte
  const meles = lire([{ le: avantCorrection }, { le: apresCorrection }], [{ champ: "numero_commande", valeur: "5678" }]);
  assert.deepEqual(meles.ecrire, { numero_commande: "5678", statut_commande: "Commandée" });
  assert.match(meles.notes[0], /: nouveau n° de commande 5678 \(vous aviez mis « Annulée »\)/);
  // L'Offre corrigée ; le vieux devis relu depuis la conversation remplit la monture pour la première fois : rien ne revient
  let o: C = robot({}, [{ cle: "offre", valeur: "B (libre)" }], { mission: "m1", creeeLe: iso(tic()) }).champs;
  const devis = iso(tic());
  o = fiche(o, "offre", "B (libre)", "A (100% Santé)");
  const relu = champsAppris(o, liste, [{ champ: "offre", valeur: "B" }, { champ: "monture", valeur: "MONTURE FICTIVE M1" }], "dans le document",
    { documents: [{ le: devis, nom: "devis.pdf" }], quand: tic() });
  assert.deepEqual(relu.ecrire, { monture: "MONTURE FICTIVE M1" });
  assert.equal(relu.champs.offre, "A (100% Santé)");
});

test("le robot ne devine pas qu'il a lu un document : un écran du logiciel nommé « bon de commande » ne remet rien", () => {
  const { c } = commandeAnnulee([]);
  const m2 = iso(tic());
  for (const source of ["sur le bon de commande dans MyEasy", "dans le document joint", "dans le fichier client"]) {
    const r = robot(c, [{ cle: "statut_commande", valeur: "Commandée" }], { mission: "m2", creeeLe: m2, source });
    assert.equal(r.champs.statut_commande, "Annulée", source);
    assert.deepEqual(r.corriges, ["Statut de la commande"], source);
  }
});

test("Oui / Non : la même relecture reste corrigée, un fait nouveau la remet ; un autre état ne prouve rien", () => {
  const m1 = iso(tic());
  let c: C = robot({}, [{ cle: "transition", valeur: "Oui" }, { cle: "garantie_casse", valeur: true }, { cle: "date_livraison", valeur: "10/01/2027" }],
    { mission: "m1", creeeLe: m1 }).champs;
  assert.equal(c.transition, "Oui");
  assert.equal(c.garantie_casse, "Oui");
  c = fiche(c, "transition", "Oui", "Non");
  c = fiche(c, "garantie_casse", "Oui", "Non");
  // Relecture identique, un autre état nouveau (Offre) et une couleur (texte libre) : ce n'est pas un fait nouveau
  const relu = robot(c, [{ cle: "transition", valeur: "Oui" }, { cle: "garantie_casse", valeur: "oui" }, { cle: "offre", valeur: "B (libre)" }, { cle: "couleur", valeur: "Gris" }],
    { mission: "m1", creeeLe: m1 });
  assert.equal(relu.champs.transition, "Non");
  assert.equal(relu.champs.garantie_casse, "Non");
  assert.equal(relu.champs.offre, "B (libre)");
  assert.deepEqual(relu.corriges, ["Transition", "Garantie casse"]);
  // Une nouvelle date de livraison lue en même temps : les deux reviennent, chacun avec sa phrase
  const nouveau = robot(c, [{ cle: "transition", valeur: "Oui" }, { cle: "garantie_casse", valeur: "Oui" }, { cle: "date_livraison", valeur: "12/01/2027" }],
    { mission: "m1", creeeLe: m1 });
  assert.equal(nouveau.champs.transition, "Oui");
  assert.equal(nouveau.champs.garantie_casse, "Oui");
  assert.equal(nouveau.note, "Miya a noté : Date de livraison prévue 12/01/2027 (avant : 10/01/2027) (lu dans le logiciel). "
    + "J'ai remis « Oui » dans Transition : nouvelle date de livraison prévue 12/01/2027 (vous aviez mis « Non »). Si c'est une erreur, corrigez-le dans la fiche. "
    + "J'ai remis « Oui » dans Garantie casse : nouvelle date de livraison prévue 12/01/2027 (vous aviez mis « Non »). Si c'est une erreur, corrigez-le dans la fiche.");
  // Un assistant de document : même règle
  const doc = champsAppris(c, liste, [{ champ: "garantie_casse", valeur: "Oui" }, { champ: "date_livraison", valeur: "15/01/2027" }], "dans le document", { quand: tic() });
  assert.deepEqual(doc.ecrire, { date_livraison: "2027-01-15", garantie_casse: "Oui" });
  assert.deepEqual(doc.notes, ["J'ai remis « Oui » dans Garantie casse : nouvelle date de livraison prévue 15/01/2027 (vous aviez mis « Non »). Si c'est une erreur, corrigez-le dans la fiche."]);
});

test("champ texte : une lecture corrigée reste corrigée, même avec un fait nouveau ; seule une autre valeur la remplace", () => {
  const m1 = iso(tic());
  let c: C = robot({}, [{ cle: "numero_vente", valeur: "14265" }, { cle: "numero_commande", valeur: "1234" }], { mission: "m1", creeeLe: m1 }).champs;
  c = fiche(c, "numero_vente", "14265", "14256");
  const m2 = iso(tic());
  const later = iso(tic());
  // Nouveau n° de commande, mission et document d'après la correction : 14265 n'est toujours pas réimposé
  const r = robot(c, [{ cle: "numero_vente", valeur: "14265" }, { cle: "numero_commande", valeur: "5678" }], { mission: "m2", creeeLe: m2, source: "dans le document joint" });
  assert.equal(r.champs.numero_vente, "14256");
  assert.equal(r.champs.numero_commande, "5678");
  assert.deepEqual(r.corriges, ["N° de vente du logiciel"]);
  const doc = champsAppris(c, liste, [{ champ: "numero_vente", valeur: "14265" }, { champ: "numero_commande", valeur: "5678" }], "dans le document",
    { quand: tic(), documents: [{ le: later }] });
  assert.deepEqual(doc.ecrire, { numero_commande: "5678" });
  // Une autre valeur passe devant, comme avant
  assert.equal(robot(c, [{ cle: "numero_vente", valeur: "14270" }], { mission: "m2", creeeLe: m2 }).champs.numero_vente, "14270");
  // Même règle pour une date ou un montant (pas des états)
  assert.equal(ecritureMiya(c, champ("numero_vente"), "14265", "dans le logiciel", { autres: [{ ...champ("numero_commande"), valeur: "5678", avant: "1234" }] }).ecrire, false);
});

test("conversation : ce que l'opticien écrit s'applique ; sa correction compte, et un fait nouveau la lève ensuite", () => {
  const m1 = iso(tic());
  let c: C = robot({}, [{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "1234" }], { mission: "m1", creeeLe: m1 }).champs;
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
    statut_commande: "Annulée", numero_commande: "1234", numero_pec: "P-0", numero_facture: "F-12",
    saisies_opticien: {
      statut_commande: { le: "2027-01-05T10:00:00.000Z", valeur: "Annulée", refusees: ["Commandée"] },
      numero_facture: { le: "2027-01-05T09:50:00.000Z", valeur: "F-12", refusees: ["F-77"] },
    },
    historique_champs: [
      { cle: "numero_commande", avant: "", apres: "1000", par: "miya", source: "dans le logiciel", le: "2027-01-05T09:00:00.000Z", mission: "m1" },
      { cle: "numero_commande", avant: "1000", apres: "1234", par: "miya", source: "dans le logiciel", le: "2027-01-05T11:00:00.000Z", mission: "m9" },
      { cle: "offre", avant: "", apres: "B (libre)", par: "miya", source: "dans le logiciel", le: "2027-01-05T11:00:00.000Z", mission: "m9" },
      { cle: "numero_pec", avant: "", apres: "P-0", par: "miya", source: "dans le logiciel", le: "2027-01-05T11:00:00.000Z", mission: "m9" },
    ],
  };
  const s = champ("statut_commande");
  const v = (cle: string, valeur: string, avant: string, opticien?: true) => ({ ...champ(cle), valeur, avant, ...(opticien ? { opticien } : {}) });
  // Sans marque de l'opticien : rien à lever
  assert.equal(faitNouveau({ statut_commande: "Annulée" }, s, { autres: [v("numero_commande", "5678", "1234")] }), null);
  assert.equal(faitNouveau(c, s), null);
  // Une autre valeur qui en remplace une autre : le nom du champ en minuscules, accordé
  assert.equal(faitNouveau(c, s, { autres: [v("numero_pec", "P-1", "P-0")] }), "nouveau n° PEC P-1");
  assert.equal(faitNouveau(c, s, { autres: [v("date_livraison", "2027-02-03", "2027-02-01")] }), "nouvelle date de livraison prévue 03/02/2027");
  assert.match(faitNouveau(c, s, { autres: [v("part_mutuelle", "120", "100")] }) ?? "", /^nouvelle part mutuelle 120,00\s€$/u);
  assert.match(faitNouveau(c, s, { autres: [v("montant_total", "300", "250")] }) ?? "", /^nouveau total TTC 300,00\s€$/u);
  // Case vide remplie : rien ; case vidée par l'opticien remplie : oui ; sa valeur remplacée : rien
  assert.equal(faitNouveau(c, s, { autres: [v("numero_pec", "P-1", "")] }), null);
  assert.equal(faitNouveau(c, s, { autres: [v("numero_pec", "P-1", "", true)] }), "nouveau n° PEC P-1");
  assert.equal(faitNouveau(c, s, { autres: [v("numero_pec", "P-1", "P-0", true)] }), null);
  // La même valeur écrite autrement, une valeur connue à la correction ou refusée par l'opticien : rien
  assert.equal(faitNouveau(c, s, { autres: [v("numero_commande", "CDE-1234", "1234")] }), null);
  assert.equal(faitNouveau(c, s, { autres: [v("numero_commande", "001234", "1234")] }), null);
  assert.equal(faitNouveau(c, s, { autres: [v("date_livraison", "01/02/2027", "2027-02-01")] }), null);
  assert.equal(faitNouveau(c, s, { autres: [v("montant_total", "250,00 €", "250")] }), null);
  assert.equal(faitNouveau(c, s, { autres: [v("numero_commande", "N° 1000", "1234")] }), null, "1000 était déjà là avant la correction");
  assert.equal(faitNouveau(c, s, { autres: [v("numero_facture", "F77", "F-12")] }), null, "F-77 a été refusé par l'opticien");
  // Un texte libre, un nombre, un autre état, ce même champ : rien
  assert.equal(faitNouveau(c, s, { autres: [v("mutuelle", "AUTRE MUTUELLE", "MUTUELLE FICTIVE"), v("verres", "VERRE B", "VERRE A"), v("fournisseur", "F2", "F1")] }), null);
  assert.equal(faitNouveau(c, s, { autres: [v("quantite_boites", "4", "2")] }), null);
  assert.equal(faitNouveau(c, s, { autres: [v("offre", "B (libre)", "A (100% Santé)"), { ...s, valeur: "Commandée", avant: "Annulée" }] }), null);
  // Mission : créée après la correction, avec un n° noté par elle, vraiment nouveau et toujours en place
  const mission = { id: "m9", creeeLe: "2027-01-05T10:30:00.000Z" };
  assert.equal(faitNouveau(c, s, { mission, liste }), "nouveau n° de commande 1234");
  assert.equal(faitNouveau(c, s, { mission: { ...mission, creeeLe: "2027-01-05T09:30:00.000Z" }, liste }), null);
  assert.equal(faitNouveau(c, s, { mission: { ...mission, id: "autre" }, liste }), null);
  assert.equal(faitNouveau(c, s, { mission }), null, "sans la liste des champs, l'historique ne se lit pas");
  // Le n° PEC noté par la mission remplissait une case vide : il ne compte pas
  const sansCommande = { ...c, numero_commande: "9999" };
  assert.equal(faitNouveau(sansCommande, s, { mission, liste }), null);
  // Documents : une date de base de données (microsecondes, fuseau) se compare bien
  assert.equal(faitNouveau(c, s, { documents: [{ le: "2027-01-05T10:00:00.123456+00:00", nom: "a.pdf" }] }), "nouveau document « a.pdf »");
  assert.equal(faitNouveau(c, s, { documents: [{ le: "2027-01-05T09:59:59.999999+00:00", nom: "a.pdf" }] }), null);
  // Lecture faite seulement dans de vieux documents : l'autre valeur ne compte pas ; avec un document nouveau, oui
  assert.equal(faitNouveau(c, s, { autres: [v("numero_pec", "P-1", "P-0")], documents: [{ le: "2027-01-05T09:00:00.000Z" }] }), null);
  assert.equal(faitNouveau(c, s, { autres: [v("numero_pec", "P-1", "P-0")], documents: [{ le: "2027-01-05T09:00:00.000Z" }, { le: "2027-01-05T10:10:00.000Z" }] }), "nouveau n° PEC P-1");
  // Sans contexte : la règle d'avant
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

test("noter_dossier en base : la date de la mission sert au fait nouveau ; ses documents ne sont pas lus ; la réponse ne dit pas comment lever", async () => {
  const corrige: C = {
    statut_commande: "Annulée", numero_commande: "1234",
    saisies_opticien: { statut_commande: { le: "2027-01-05T10:00:00.000Z", valeur: "Annulée", refusees: ["Commandée"] } },
  };
  const essai = (notes: NoteChamp[], source: string) => {
    const f = fauxClient((a) => {
      if (a.table === "missions") return { data: { statut: "en_cours", created_at: "2027-01-05T11:00:00.000Z", document_ids: ["doc1"] } };
      if (a.table === "documents") return { data: [{ nom: "bon-commande-2.pdf", created_at: "2027-01-05T10:45:00.000Z" }] };
      if (a.table === "dossiers" && a.op === "select" && a.colonnes?.includes("type")) return { data: { type: "Lunettes", champs: corrige, updated_at: "t1" } };
      if (a.table === "dossiers" && a.op === "update") return { data: [{ id: "d1" }] };
      return { data: null, error: { message: "non lu" } };
    });
    return { ...f, r: noterDossier(f.db, { id: "m5", owner_id: "o1", dossier_id: "d1" }, notes, source, { liste }) };
  };
  // Un nouveau n° noté avec le statut : remis, et c'est dit dans la conversation
  const nouveau = essai([{ cle: "statut_commande", valeur: "Commandée" }, { cle: "numero_commande", valeur: "5678" }], "dans le logiciel");
  const r = await nouveau.r;
  assert.deepEqual(r.ecrits.map((e) => [e.cle, e.apres]), [["numero_commande", "5678"], ["statut_commande", "Commandée"]]);
  assert.equal(r.notes[0], `Miya a noté : N° de commande 5678 (avant : 1234) (lu dans le logiciel). ${PHRASE_REMISE}`);
  const observation = nouveau.appels.find((a) => a.table === "observations" && a.op === "insert")!;
  assert.equal((observation.valeur as { texte: string }).texte, r.notes[0]);
  assert.equal(nouveau.appels.find((a) => a.table === "missions")!.colonnes, "statut, created_at");
  // Le statut seul, « lu dans le document joint » : les documents de la mission ne sont pas lus, la correction reste
  const doc = essai([{ cle: "statut_commande", valeur: "Commandée" }], "dans le document joint");
  const seul = await doc.r;
  assert.deepEqual(seul.ecrits, []);
  assert.equal(doc.appels.some((a) => a.table === "documents"), false);
  assert.equal(doc.appels.some((a) => a.table === "dossiers" && a.op === "update"), false);
  // La réponse au robot dit seulement de ne plus le noter
  assert.equal(seul.texte, "Gardé tel que l'opticien l'a corrigé (il avait déjà corrigé cette lecture, ne la note plus) : Statut de la commande.");
  assert.doesNotMatch(seul.texte, /fait nouveau|même temps/);
});
