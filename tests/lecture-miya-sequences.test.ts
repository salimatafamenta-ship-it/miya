// Des enchaînements complets autour de la règle « la lecture de Miya passe devant » (lib/champs-dossier.ts) :
// « Nouvelle vente » avec un prix à centimes, fiche, robot, document, leçon pour Miya, dossier dupliqué, écritures
// des réponses de tâche et du mode de la vente sur un dossier relu. Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CHAMPS_DEPART, appliquerSaisies, lecturesCorrigees, saisieEnPlace, saisieOpticien, saisiesDeLaVente, valeurDeSaisie, venteAuFormat,
  type ChampDossier,
} from "../lib/champs-dossier";
import { champsAppris } from "../lib/champs-appris";
import { noteConversation, noterDansChamps } from "../lib/robot-champs";
import { champsDepuisFiche, lireFiche } from "../lib/vente";
import { champsPourDuplicata } from "../lib/dossier-duplique";
import { complementsChamps, valeursReprises } from "../lib/detail-dossier";

const liste: ChampDossier[] = CHAMPS_DEPART;
type C = Record<string, unknown>;
let minute = 0;
const tic = () => new Date(Date.UTC(2027, 0, 5, 9, minute++));

/** Ce que « Nouvelle vente » écrit dans un nouveau dossier (creerVente, app/espace/actions.ts). */
function nouvelleVente(tapes: Record<string, string>): C {
  const f = new FormData();
  f.set("monture", "MONTURE A");
  for (const [k, v] of Object.entries(tapes)) f.set(k, v);
  const lu = lireFiche(f);
  if (!lu.fiche) throw new Error(lu.erreur);
  const valeurs = venteAuFormat({}, champsDepuisFiche(lu.fiche), liste);
  return { ...valeurs, saisies_opticien: saisiesDeLaVente({}, valeurs, tic(), liste) };
}
/** Le robot note des valeurs (noter_dossier) ; rend les champs et la note de la conversation. */
function robot(champs: unknown, cle: string, valeur: string) {
  const r = noterDansChamps(champs, liste, "Lunettes", [{ cle, valeur }], { source: "dans le logiciel", quand: tic(), mission: "m1" });
  return { ...r, note: r.ecrits.length ? noteConversation(r.ecrits, liste, "dans le logiciel") : null };
}
/** Un assistant lit un document joint (lib/agents/run.ts avec un fichier). */
const documentLu = (champs: unknown, champ: string, valeur: string) => champsAppris(champs, liste, [{ champ, valeur }], "dans le document", { quand: tic() });
/** « Enregistrer » dans la fiche : la case montrait `vu`, l'opticien tape `tape` (enregistrerChampsDossier). */
function fiche(champs: C, cle: string, vu: string, tape: string, pecs: unknown[] = []) {
  const vus = new Map([[cle, vu]].filter(([, v]) => v) as [string, string][]);
  const reprises = vus.size ? valeursReprises({ champs, pecs: pecs as never }, [cle]) : {};
  return appliquerSaisies(champs, liste, new Map([[cle, tape]]), tic(), vus, reprises);
}
const caseMontre = (champs: C, cle: string) => valeurDeSaisie(liste.find((c) => c.cle === cle)!, champs[cle]);

test("« Nouvelle vente » : le prix tapé avec des centimes est écrit comme Miya l'écrit", () => {
  for (const [tape, ecrit] of [["189,90", "189,90"], ["180,00", "180"], ["149,9", "149,90"], ["1 250,50", "1250,50"], ["189.90", "189,90"]]) {
    const c = nouvelleVente({ prix_monture: tape });
    assert.equal(c.prix_monture, ecrit, tape);
    assert.equal(saisieEnPlace(c, "prix_monture")?.valeur, ecrit, tape);
  }
  // Les autres clés (vente, réponses) et les valeurs qui ne sont pas du texte passent telles quelles
  const vente = { choix: "pec", fiche: { monture: { prix: "189.90" } } };
  assert.deepEqual(venteAuFormat({}, { prix_monture: "189.90", vente, mutuelle: " MUTUELLE  A " }, liste),
    { prix_monture: "189,90", vente, mutuelle: "MUTUELLE A" });
});

test("« Nouvelle vente » à 189,90 : Miya relit le même prix, puis l'opticien change son prix", () => {
  let c = nouvelleVente({ prix_monture: "189,90" });
  // Le devis joint relu par l'assistant de la vente : même prix, rien n'est écrit ni dit, toujours « Saisi par vous »
  const doc = documentLu(c, "prix_monture", "189,90");
  assert.deepEqual(doc.notes, []);
  assert.deepEqual(doc.ecrire, {});
  assert.ok(saisieEnPlace(doc.champs, "prix_monture"));
  // Le robot lit 189,90 dans le logiciel : rien à noter, aucune phrase « vous aviez mis »
  const r = robot(c, "prix_monture", "189,90");
  assert.deepEqual(r.ecrits, []);
  assert.deepEqual(r.inchanges, ["Prix monture"]);
  assert.equal(r.note, null);
  // L'opticien change son prix dans la fiche (la case montre 189,90) : c'est sa propre valeur, rien n'est refusé
  assert.equal(caseMontre(c, "prix_monture"), "189,90");
  const f = fiche(c, "prix_monture", "189,90", "195");
  assert.deepEqual(f.changements, [{ cle: "prix_monture", nom: "Prix monture", avant: "189,90", apres: "195" }]);
  assert.deepEqual(lecturesCorrigees(f.champs, "prix_monture"), []);
  c = f.champs;
  // Le robot lit ensuite 189,90 : ce n'était pas une lecture corrigée, sa lecture passe devant et c'est dit
  const relu = robot(c, "prix_monture", "189,90");
  assert.equal(relu.champs.prix_monture, "189,90");
  assert.deepEqual(relu.corriges, []);
  assert.match(relu.note ?? "", /Vous aviez mis 195,00\s€ pour « Prix monture »/u);
});

test("dossier créé avant cette correction (prix « 189.90 » marqué) : même valeur relue, revue ou retapée", () => {
  const ancien: C = { prix_monture: "189.90", saisies_opticien: { prix_monture: { le: "2027-01-02T10:00:00.000Z", valeur: "189.90" } } };
  // Document et robot : la même valeur n'est pas « une autre valeur »
  assert.deepEqual(documentLu(ancien, "prix_monture", "189,90").notes, []);
  assert.equal(documentLu(ancien, "prix_monture", "189,90").champs.prix_monture, "189.90");
  const r = robot(ancien, "prix_monture", "189,90");
  assert.deepEqual(r.ecrits, []);
  assert.ok(saisieEnPlace(r.champs, "prix_monture"));
  // Une lecture vraiment différente passe devant, avec la phrase
  assert.match(robot(ancien, "prix_monture", "199,90").note ?? "", /Vous aviez mis 189,90\s€/u);
  // L'opticien change son prix (la case montre 189.90) : pas une lecture corrigée, pas de leçon pour Miya
  const f = fiche(ancien, "prix_monture", caseMontre(ancien, "prix_monture"), "195");
  assert.equal(f.changements[0].refusee, undefined);
  assert.equal(f.changements[0].deMiya, undefined);
  assert.deepEqual(lecturesCorrigees(f.champs, "prix_monture"), []);
  assert.equal(robot(f.champs, "prix_monture", "189,90").champs.prix_monture, "189,90");
  // Il retape le même prix autrement : aucun changement
  assert.deepEqual(fiche(ancien, "prix_monture", "189.90", "189,90").changements, []);
  // Changement de tâche qui garde ce prix : l'écriture du dossier et sa marque restent telles quelles
  const tapees = venteAuFormat(ancien, { prix_monture: "189.90" }, liste);
  assert.equal(tapees.prix_monture, "189.90");
  assert.deepEqual(saisiesDeLaVente(ancien, tapees, tic(), liste), ancien.saisies_opticien);
});

test("changement de tâche : le prix lu par Miya, retapé à l'identique dans la vente, reste sa lecture", () => {
  let c: C = robot({}, "prix_monture", "189,90").champs;
  // La nouvelle vente est préremplie avec 189,90 ; la vente l'enregistre « 189.90 »
  const f = new FormData();
  f.set("monture", "MONTURE A");
  f.set("prix_monture", "189,90");
  const lu = lireFiche(f);
  if (!lu.fiche) throw new Error(lu.erreur);
  const valeurs = venteAuFormat(c, champsDepuisFiche(lu.fiche), liste);
  const saisies = saisiesDeLaVente(c, valeurs, tic(), liste);
  c = { ...c, ...valeurs, saisies_opticien: saisies };
  assert.equal(c.prix_monture, "189,90");
  assert.equal(saisieOpticien(c, "prix_monture"), null);
  // Miya relit le même prix : rien n'est dit
  assert.equal(robot(c, "prix_monture", "189,90").note, null);
  // Un prix changé dans la nouvelle vente est la saisie de l'opticien, au format de Miya
  const autre = venteAuFormat(c, { prix_monture: "199.5" }, liste);
  assert.equal(autre.prix_monture, "199,50");
  assert.deepEqual(saisiesDeLaVente(c, autre, new Date("2027-01-06T10:00:00.000Z"), liste).prix_monture,
    { le: "2027-01-06T10:00:00.000Z", valeur: "199,50" });
});

test("leçon pour Miya : seulement pour une valeur qu'elle avait écrite dans ce champ", () => {
  const pecs = [{ statut: "envoyee", numero_pec: "10001", organisme: "MUTUELLE A", created_at: "2027-01-02T10:00:00Z" }];
  // La case montre 10001 (d'après la demande) ; le robot note 10002 avant l'enregistrement ; l'opticien tape 10003
  const vu = complementsChamps({ champs: {}, pecs: pecs as never }).numero_pec?.valeur;
  assert.equal(vu, "10001");
  let c: C = robot({}, "numero_pec", "10002").champs;
  const f = fiche(c, "numero_pec", "10001", "10003", pecs);
  // 10001 est refusé (il l'a vu et remplacé), mais ce n'est pas une valeur de Miya : pas de leçon
  assert.deepEqual(f.changements, [{ cle: "numero_pec", nom: "N° PEC", avant: "10002", apres: "10003", refusee: "10001" }]);
  c = f.champs;
  // Miya relit 10003 puis l'opticien remet 10004 en voyant 10005 qu'elle vient d'écrire : leçon (valeur de Miya en base)
  c = robot(c, "numero_pec", "10005").champs;
  const g = fiche(c, "numero_pec", "10005", "10004", pecs);
  assert.deepEqual(g.changements, [{ cle: "numero_pec", nom: "N° PEC", avant: "10005", apres: "10004", refusee: "10005", deMiya: true }]);
  // L'action n'envoie la leçon qu'avec deMiya ; sinon une observation simple
  const actions = readFileSync(new URL("../app/espace/actions.ts", import.meta.url), "utf8");
  const enregistrer = actions.slice(actions.indexOf("export async function enregistrerChampsDossier"), actions.indexOf("export async function ajouterCommentaire"));
  assert.match(enregistrer, /else if \(c\.avant && c\.refusee && c\.deMiya\) await corrigerMiya\(/);
  assert.match(enregistrer, /else await supabase\.from\("observations"\)\.insert\(\{ dossier_id: id, auteur: "opticien", texte: `\$\{c\.nom\} : \$\{c\.apres \? valeurAffichee\(champ, c\.apres\) : "effacé"\}\.` \}\);/);
});

test("dossier dupliqué : une case vidée sur l'ancien dossier ne suit pas dans la copie", () => {
  // Ancien dossier : la case Mutuelle montrait la mutuelle de la demande, l'opticien l'a vidée ; il garde sa monture
  const pecs = [{ statut: "envoyee", numero_pec: "10001", organisme: "MUTUELLE DEMANDE", created_at: "2027-01-02T10:00:00Z" }];
  let c: C = fiche({}, "mutuelle", "MUTUELLE DEMANDE", "", pecs).champs;
  c = fiche(c, "monture", "", "MONTURE A").champs;
  assert.equal(saisieOpticien(c, "mutuelle")?.valeur, "");
  const copie = champsPourDuplicata(c);
  assert.deepEqual(copie, { monture: "MONTURE A", saisies_opticien: { monture: saisieOpticien(c, "monture") } });
  // La copie montre la mutuelle de SA demande ; un document la lit : rempli, sans « vous aviez vidé ce champ »
  const pecsCopie = [{ statut: "envoyee", numero_pec: "10002", organisme: "MUTUELLE NEUVE", created_at: "2027-01-06T10:00:00Z" }];
  assert.equal(complementsChamps({ champs: copie, pecs: pecsCopie as never }).mutuelle?.valeur, "MUTUELLE NEUVE");
  const doc = documentLu(copie, "mutuelle", "MUTUELLE NEUVE");
  assert.equal(doc.champs.mutuelle, "MUTUELLE NEUVE");
  assert.deepEqual(doc.notes, []);
  // Une case vidée puis remplie par Miya sur l'ancien dossier : la valeur suit, sa marque aussi (dépassée, refus gardés)
  let d: C = robot({}, "verres", "VERRES LUS").champs;
  d = fiche(d, "verres", "VERRES LUS", "").champs;
  d = robot(d, "verres", "VERRES AUTRES").champs;
  const copie2 = champsPourDuplicata(d);
  assert.equal(copie2.verres, "VERRES AUTRES");
  assert.equal(saisieEnPlace(copie2, "verres"), null);
  assert.deepEqual(lecturesCorrigees(copie2, "verres"), ["VERRES LUS"]);
});

test("réponses de tâche et mode de la vente : écrits sur un dossier relu, jamais à l'aveugle", () => {
  const tache = readFileSync(new URL("../lib/tache-serveur.ts", import.meta.url), "utf8");
  const retenir = tache.slice(tache.indexOf("async function retenirReponses"), tache.indexOf("// ------------------------------------------------------------------ Le départ des missions prévues"));
  assert.match(retenir, /await ecrireSurChampsRelus\(db, ownerId, dossierId, \(lus\) => \{/);
  assert.match(retenir, /return \{ maj: \{ champs: suite \}, resultat: null \};/);
  assert.doesNotMatch(retenir, /\.update\(/);
  const envoi = readFileSync(new URL("../lib/envoi-apres-preparation.ts", import.meta.url), "utf8");
  const apres = envoi.slice(envoi.indexOf("NOTE_ENVOI_ACCORDE} Miya reprend"));
  assert.match(apres, /await ecrireSurChampsRelus\(db, ownerId, m\.dossier_id, \(lus\) => \{/);
  assert.doesNotMatch(apres.slice(0, apres.indexOf("return { ok: true")), /from\("dossiers"\)\.update/);
});
