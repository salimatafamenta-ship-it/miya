// La facturation lancée par Miya le jour où elle classe un dossier « À facturer » après l'accord
// (lib/facturation-apres-classement.ts et son passage horaire, lib/facturation-apres-classement-serveur.ts) :
// l'autorisation « Facturer le dossier » décide (seule, valider, jamais), une seule fois par dossier, jamais un dossier
// facturé, avec une mission de facturation, déplacé à la main, classé par une autre voie, ni dans un magasin sans la
// règle ; borné par passage, le reste au passage suivant. Base en mémoire (tests/faux-db-classement.ts), noms inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import { FausseBase } from "./faux-db-classement";
import { PARCOURS } from "../lib/departs";
import { cleReservee } from "../lib/champs-dossier";
import { CLE_A_FACTURER_AUTO } from "../lib/a-facturer-apres-accord";
import {
  CLE_FACTURATION_AUTO, CONSIGNE_LANCEMENT_AUTO, champsAvecFacturationALancer, decisionLancement, decisionsFacturation, etapeChangeeALaMainDepuis,
  noteFacturationLancee, texteBilanFacturation, bilanVide, venteAvecAutorisations, type DossierALancer,
} from "../lib/facturation-apres-classement";
import { gardeMission, operationsDuSavoir } from "../lib/garde-mission";

// Modules réservés au serveur : le marqueur « server-only » est remplacé par sa version vide
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};
const classement = () => import("../lib/a-facturer-apres-accord-serveur");
const lancement = () => import("../lib/facturation-apres-classement-serveur");

const QUELQUES_JOURS = "Quelques jours après l’accord (du lundi au vendredi)";
const SEULE = "Miya le fait seule", VALIDER = "Miya prépare, je valide", JAMAIS = "Jamais Miya";
// Lundi 14/12/2026 + 7 jours du lundi au vendredi : mercredi 23/12/2026
const LE_23 = new Date("2026-12-23T08:00:00Z");
const PLUS_TARD = new Date("2026-12-23T09:00:00Z");
const TITRE = "Facturation · Vente prête à facturer";
const A = "magasin-a", B = "magasin-b";

type Ligne = Record<string, unknown>;
/** Le magasin A : la règle « 7 jours après l'accord » et sa réponse pour « Facturer le dossier » (aucune : undefined). */
const parametresA = (facturer?: string) => ({
  facturer_quand: QUELQUES_JOURS, logiciel: "Logiciel Fictif",
  connaissances: {
    "facture.jours_apres_accord": { valeur: "7", source: "inscription", date: "2026-12-01" },
    ...(facturer ? { "auto.facture": { valeur: facturer, source: "inscription", date: "2026-12-01" } } : {}),
  },
});
const PARCOURS_FACTURER = {
  id: PARCOURS.facturer, owner_id: "createur", titre: TITRE, procedure: "Faire la facture du dossier dans le logiciel du magasin.",
  site: null, publie: true, statut: "valide", acces_id: "acces-createur", etapes: [], declencheur: null,
};
/** Un dossier dont l'accord du 14/12 est reçu, à l'étape « Devis ». */
const dossierDevis = (id: string, owner = A, plus: Ligne = {}) => ({
  id, owner_id: owner, etape: "devis", updated_at: "2026-12-20T10:00:00Z", supprime_le: null, titre: `Dossier fictif ${id}`, type: "Lunettes",
  champs: { date_accord: "14/12/2026", mutuelle: "MUTUELLE FICTIVE" }, ...plus,
});
/** Un dossier déjà classé « À facturer » par Miya, dont la facturation reste à lancer. */
const dossierALancer = (id: string, owner = A, champs: Ligne = {}, plus: Ligne = {}) => ({
  id, owner_id: owner, etape: "a_facturer", updated_at: LE_23.toISOString(), supprime_le: null, titre: `Dossier fictif ${id}`, type: "Lunettes",
  champs: {
    date_accord: "14/12/2026", [CLE_A_FACTURER_AUTO]: { le: LE_23.toISOString(), accord: "2026-12-14", jours: 7, source: "magasin", de: "devis" },
    [CLE_FACTURATION_AUTO]: { etat: "a_lancer", classe_le: LE_23.toISOString() }, ...champs,
  }, ...plus,
});

function base(o: { facturer?: string; dossiers?: Ligne[]; savoir?: Ligne[]; acces?: Ligne[]; magasins?: Ligne[]; missions?: Ligne[]; factures?: Ligne[]; observations?: Ligne[] } = {}) {
  return new FausseBase({
    magasins: o.magasins ?? [
      { owner_id: A, autonomie: "autonome", parametres: parametresA(o.facturer ?? SEULE) },
      { owner_id: B, autonomie: "autonome", parametres: { facturer_quand: "Dès l’accord", connaissances: { "auto.facture": { valeur: SEULE } } } },
    ],
    dossiers: o.dossiers ?? [dossierDevis("d1"), dossierDevis("d4", B)],
    prises_en_charge: [
      { id: "p1", owner_id: A, dossier_id: "d1", statut: "accordee", organisme: "MUTUELLE FICTIVE", updated_at: "2026-12-14T09:00:00Z", created_at: "2026-12-10" },
    ],
    savoir_faire: o.savoir ?? [PARCOURS_FACTURER],
    acces: o.acces ?? [
      { id: "acces-a", owner_id: A, nom: "Logiciel Fictif", type: "logiciel", url: "https://logiciel.example", created_at: "2026-12-01" },
      { id: "acces-b", owner_id: B, nom: "Logiciel Fictif", type: "logiciel", url: "https://logiciel.example", created_at: "2026-12-01" },
      { id: "acces-createur", owner_id: "createur", nom: "Logiciel Fictif", type: "logiciel", url: "https://logiciel.example", created_at: "2026-11-01" },
    ],
    missions: o.missions ?? [], factures: o.factures ?? [], observations: o.observations ?? [],
    taches: [], documents: [], commandes_mission: [],
    plateformes_tp: [], mutuelles: [], cartes_catalogue: [], mutuelle_plateformes: [],
  });
}
const leDossier = (f: FausseBase, id: string) => f.lignes("dossiers").find((x) => x.id === id)!;
const champsDe = (f: FausseBase, id: string) => leDossier(f, id).champs as Ligne;
const marqueDe = (f: FausseBase, id: string) => champsDe(f, id)[CLE_FACTURATION_AUTO] as Ligne | undefined;
const notesDe = (f: FausseBase, id: string) => f.lignes("observations").filter((o) => o.dossier_id === id).map((o) => String(o.texte));
const classer = async (f: FausseBase, quand = LE_23) => (await classement()).classerAFacturerApresAccord(f.client, quand);
const lancer = async (f: FausseBase, quand = LE_23, o?: { max?: number; budgetMs?: number; horloge?: () => number }) =>
  (await lancement()).lancerFacturationsApresClassement(f.client, quand, o);
const bilan = (o: Partial<ReturnType<typeof bilanVide>>) => ({ ...bilanVide(), parcours: "publie", ...o });

// ---------------------------------------------------------------- Fonctions pures

test("la marque : posée au classement, une seule fois par dossier, clé réservée", () => {
  const c = champsAvecFacturationALancer({ mutuelle: "M" }, LE_23);
  assert.deepEqual(c, { mutuelle: "M", [CLE_FACTURATION_AUTO]: { etat: "a_lancer", classe_le: LE_23.toISOString() } });
  // Un second classement du même dossier (nouvel accord après un changement de tâche) garde la marque d'avant
  const faite = { etat: "faite", classe_le: "2026-12-01T08:00:00.000Z", le: "2026-12-01T08:00:00.000Z", mission_id: "m-0" };
  assert.deepEqual(champsAvecFacturationALancer({ [CLE_FACTURATION_AUTO]: faite }, LE_23)[CLE_FACTURATION_AUTO], faite);
  assert.equal(cleReservee(CLE_FACTURATION_AUTO), true);
});

test("décision : seulement un dossier classé par Miya, toujours « À facturer », sans facture ni mission de facturation", () => {
  const d = (o: Partial<DossierALancer> = {}): DossierALancer => ({
    etape: "a_facturer", champs: { [CLE_FACTURATION_AUTO]: { etat: "a_lancer", classe_le: LE_23.toISOString() } },
    supprime_le: null, factures: [], missions: [], corrections: [], ...o,
  });
  assert.deepEqual(decisionLancement(d(), PLUS_TARD), { lancer: true, classe_le: LE_23.toISOString() });
  // Classé par une autre voie (aucune marque), ou déjà fait : rien, rien à écrire
  assert.deepEqual(decisionLancement(d({ champs: {} }), PLUS_TARD), { lancer: false, raison: "deja", finale: false });
  assert.deepEqual(decisionLancement(d({ champs: { [CLE_FACTURATION_AUTO]: { etat: "faite" } } }), PLUS_TARD), { lancer: false, raison: "deja", finale: false });
  const non = (o: Partial<DossierALancer>) => { const r = decisionLancement(d(o), PLUS_TARD); return r.lancer ? "lancer" : r.raison; };
  for (const etape of ["devis", "commande", "facture", "paye", "clos", "sans_suite", "attente_document", ""]) assert.equal(non({ etape }), "etape", etape);
  assert.equal(non({ supprime_le: "2026-12-23T08:30:00Z" }), "supprime");
  // Toute facture, quel que soit son statut ; un n° de facture dans la fiche
  for (const statut of ["brouillon", "annulee", "emise", "payee"]) assert.equal(non({ factures: [{ statut }] }), "facture", statut);
  assert.equal(non({ champs: { ...d().champs as Ligne, numero_facture: "F-FICTIVE-1" } }), "facture");
  // Toute mission de facturation, quel que soit son statut ; une autre mission ne retient rien
  for (const statut of ["en_attente", "a_valider", "echec", "terminee", "annulee"]) {
    assert.equal(non({ missions: [{ type: "executer_savoir_faire", statut, donnees: { savoir_faire_id: PARCOURS.facturer } }] }), "mission", statut);
  }
  assert.equal(non({ missions: [{ type: "facturer_logiciel", statut: "terminee" }] }), "mission");
  assert.equal(non({ missions: [{ type: "executer_savoir_faire", statut: "terminee", titre: "Commander les verres", donnees: { savoir_faire_id: PARCOURS.commander } }] }), "lancer");
  // Changement d'étape à la main depuis le classement (dans un sens ou dans l'autre) ; un changement d'avant ne compte pas
  const correction = (created_at: string) => ({ texte: "Correction — Étape : « Commandé » → « À facturer ».", created_at });
  assert.equal(non({ corrections: [correction("2026-12-23T08:30:00Z")] }), "manuel");
  assert.equal(non({ corrections: [correction("2026-12-22T08:30:00Z")] }), "lancer");
  assert.equal(non({ corrections: [{ texte: "Correction — Mutuelle : « A » → « B ».", created_at: "2026-12-23T08:30:00Z" }] }), "lancer");
  assert.equal(non({ champs: { ...d().champs as Ligne, etape_changee: { de: "commande", vers: "a_facturer", le: "2026-12-23T08:30:00Z", par: "conversation" } } }), "manuel");
  assert.equal(etapeChangeeALaMainDepuis(LE_23.getTime(), { etape_changee: { le: "2026-12-23T08:30:00Z", par: "robot" } }, []), false);
  // Marque illisible, passage arrêté trop longtemps : rien
  assert.equal(non({ champs: { [CLE_FACTURATION_AUTO]: { etat: "a_lancer" } } }), "illisible");
  assert.equal(decisionLancement(d(), new Date(LE_23.getTime() + 16 * 86_400_000)).lancer, false);
});

test("les notes : en français simple, avec le réglage qui a décidé ; rien pour les autres cas", () => {
  const p = parametresA(SEULE);
  assert.equal(noteFacturationLancee({ titre: TITRE, statut: "en_attente", parametres: p }),
    `Facturation lancée par Miya : maintenant que le dossier est « À facturer », Miya fait la facture (« ${TITRE} »), ` +
    "selon votre réglage « Facturer le dossier » : « Miya le fait seule ». Vous suivez la mission depuis ce dossier.");
  // « À valider » : rien n'est encore préparé ; une fois lancée, Miya s'arrête avant de valider la facture
  assert.equal(noteFacturationLancee({ titre: TITRE, statut: "a_valider", parametres: parametresA(VALIDER) }),
    `Facturation à valider : maintenant que le dossier est « À facturer », Miya attend votre feu vert pour lancer « ${TITRE} », ` +
    "selon votre réglage « Facturer le dossier » : « Miya prépare, je valide ». Vous la trouvez dans « À traiter », " +
    "rubrique « Validations nécessaires ». Une fois lancée, Miya prépare la facture et s'arrête avant de la valider : " +
    "rien ne part sans votre accord.");
  // Le choix de la vente qui a rendu Miya plus prudente est dit à la place du réglage du magasin
  assert.match(String(noteFacturationLancee({ titre: TITRE, statut: "a_valider", parametres: p, pourquoi: "la « Validation avant envoi » demandée pour cette vente" })),
    /Miya attend votre feu vert pour lancer « Facturation · Vente prête à facturer », selon la « Validation avant envoi » demandée pour cette vente\. /);
  // Sans réponse : le réglage général du magasin ; plateforme où l'opticienne dépose elle-même : dit
  assert.match(String(noteFacturationLancee({ titre: TITRE, statut: "en_attente", parametres: {}, portail: "Plateforme Fictive" })),
    /selon le réglage général du magasin \(vous n'avez pas encore répondu pour « Facturer le dossier » dans « Mes habitudes et autorisations »\)\. .* Sur Plateforme Fictive, c'est vous qui déposez la facture : .*« À facturer sur les plateformes »\.$/);
  for (const statut of ["echec", "terminee", "", null]) assert.equal(noteFacturationLancee({ titre: TITRE, statut, parametres: p }), null);
  assert.equal(texteBilanFacturation(bilan({ en_attente: 3, lancees: 1, a_valider: 1, reportees: 1 }) as ReturnType<typeof bilanVide>),
    "1 lancee(s), 1 a valider, 0 jamais Miya, 0 sans lancement, 1 reportee(s) au passage suivant, sur 3 en attente");
});

// ---------------------------------------------------------------- Passage horaire

test("« Miya le fait seule » : classé « À facturer », puis la facturation part dans la foulée, une seule fois", async () => {
  const f = base({ facturer: SEULE });
  assert.equal((await classer(f)).classes, 1);
  assert.equal(leDossier(f, "d1").etape, "a_facturer");
  assert.deepEqual(marqueDe(f, "d1"), { etat: "a_lancer", classe_le: LE_23.toISOString() });
  assert.deepEqual(await lancer(f), bilan({ en_attente: 1, lancees: 1 }));
  const missions = f.lignes("missions");
  assert.equal(missions.length, 1);
  const m = missions[0];
  // Le parcours publié, dans le magasin du dossier, avec SON accès au logiciel (jamais celui de la créatrice)
  assert.deepEqual([m.owner_id, m.dossier_id, m.titre, m.statut, m.acces_id, m.type], [A, "d1", TITRE, "en_attente", "acces-a", "executer_savoir_faire"]);
  assert.equal((m.donnees as Ligne).savoir_faire_id, PARCOURS.facturer);
  assert.equal((m.donnees as Ligne).origine, "planifie");
  // L'autorisation appliquée est bien « Facturer le dossier », écrite pour le robot comme pour toute mission
  assert.match(String(m.instructions), /Facturer le dossier : autorisé, Miya le fait seule\./);
  assert.match(String(m.instructions), /Exécute la tâche « Facturation · Vente prête à facturer »/);
  assert.deepEqual(marqueDe(f, "d1"), { etat: "faite", classe_le: LE_23.toISOString(), le: LE_23.toISOString(), autorisation: "seule", mission_id: m.id });
  // Deux notes : le classement, puis la facturation lancée
  const notes = notesDe(f, "d1");
  assert.equal(notes.length, 2);
  assert.match(notes[0], /^Étape : Devis → À facturer \(7 jours après l'accord du 14\/12\/2026/);
  assert.match(notes[1], /^Facturation lancée par Miya : maintenant que le dossier est « À facturer »/);
  assert.equal(f.lignes("factures").length, 0);
  // Une seule fois : ni au passage suivant, ni après l'échec ou l'annulation de la mission (l'opticienne la relance)
  for (const statut of ["en_attente", "echec", "annulee"]) {
    m.statut = statut;
    assert.equal((await lancer(f, PLUS_TARD)).en_attente, 0, statut);
    assert.equal((await classer(f, PLUS_TARD)).classes, 0, statut);
  }
  assert.equal(f.lignes("missions").length, 1);
  assert.equal(notesDe(f, "d1").length, 2);
});

test("« Miya prépare, je valide » : la mission attend dans « Validations nécessaires »", async () => {
  const f = base({ facturer: VALIDER });
  await classer(f);
  assert.deepEqual(await lancer(f), bilan({ en_attente: 1, a_valider: 1 }));
  const [m] = f.lignes("missions");
  assert.equal(m.statut, "a_valider");
  assert.match(String(m.instructions), /Facturer le dossier : prépare tout jusqu'au dernier écran, n'envoie et ne valide rien/);
  assert.equal((marqueDe(f, "d1") as Ligne).autorisation, "valider");
  const notes = notesDe(f, "d1");
  assert.equal(notes.length, 2);
  assert.match(notes[1], /^Facturation à valider : .* Vous la trouvez dans « À traiter », rubrique « Validations nécessaires »/);
  // Un nouveau magasin qui n'a pas répondu : Miya prépare et demande (jamais seule)
  const g = base({ magasins: [{ owner_id: A, autonomie: "autonome", parametres: { ...parametresA(), inscription: { version: 2, nouveau: true } } }] });
  await classer(g);
  assert.equal((await lancer(g)).a_valider, 1);
  assert.equal(g.lignes("missions")[0].statut, "a_valider");
  assert.match(notesDe(g, "d1")[1], /vous n'avez pas encore répondu pour « Facturer le dossier »/);
});

test("« Jamais Miya » : aucune mission, aucune tâche, aucun message, le dossier reste simplement « À facturer »", async () => {
  // Même sans accès au logiciel : rien n'est réclamé à un magasin qui facture lui-même
  const f = base({ facturer: JAMAIS, acces: [] });
  await classer(f);
  assert.deepEqual(await lancer(f), bilan({ en_attente: 1, jamais: 1 }));
  assert.equal(f.lignes("missions").length, 0);
  assert.equal(f.lignes("taches").length, 0);
  assert.equal(leDossier(f, "d1").etape, "a_facturer");
  // Seule la note du classement : ni « Je ne lance pas… », ni accès réclamé
  const notes = notesDe(f, "d1");
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^Étape : Devis → À facturer .* Miya l'a classé d'elle-même ; la facture suit votre réglage « Facturer le dossier » et vos choix pour cette vente\.$/);
  assert.deepEqual({ ...marqueDe(f, "d1"), le: null }, { etat: "faite", classe_le: LE_23.toISOString(), le: null, autorisation: "jamais", raison: "jamais" });
  // La marque ne remonte pas le dossier (aucun lancement)
  assert.equal(leDossier(f, "d1").updated_at, LE_23.toISOString());
  // Une seule fois : rien au passage suivant
  assert.equal((await lancer(f, PLUS_TARD)).en_attente, 0);
  assert.equal(notesDe(f, "d1").length, 1);
  // Douze dossiers classés : toujours ni tâche, ni message, ni mission
  const g = base({ facturer: JAMAIS, dossiers: Array.from({ length: 12 }, (_, i) => dossierALancer(`j${i}`)) });
  assert.equal((await lancer(g)).jamais, 12);
  assert.equal(g.lignes("taches").length + g.lignes("observations").length + g.lignes("missions").length, 0);
});

test("plateforme où l'opticienne facture elle-même : Miya fait la facture dans le logiciel, le dépôt reste à elle (dit dans la note)", async () => {
  const f = base({ facturer: SEULE });
  // La plateforme du dossier, réglée « L'opticien facture lui-même sur le portail » dans La norme (carte fictive)
  f.lignes("plateformes_tp").push({ id: "pa", nom: "Plateforme Fictive", owner_id: null });
  f.lignes("cartes_catalogue").push({ id: "c1", plateforme_id: "pa", mutuelle_id: null, reponses: { facturation_portail: "L'opticien facture lui-même sur le portail" } });
  Object.assign(f.lignes("prises_en_charge")[0], { plateforme: "Plateforme Fictive" });
  f.lignes("acces").push({ id: "acces-pf", owner_id: A, nom: "Plateforme Fictive", type: "plateforme", url: "https://plateforme.example", created_at: "2026-12-01" });
  await classer(f);
  assert.equal((await lancer(f)).lancees, 1);
  const [m] = f.lignes("missions");
  assert.equal(((m.donnees as Ligne).facturation_portail as Ligne).plateforme, "Plateforme Fictive");
  assert.equal(notesDe(f, "d1").length, 2);
  assert.match(notesDe(f, "d1")[1], /Sur Plateforme Fictive, c'est vous qui déposez la facture : Miya la fait dans votre logiciel, puis le dossier vous attend dans « À facturer sur les plateformes »\.$/);
});

test("parcours de facturation absent ou non publié : rien n'est lancé, la marque attend (jamais perdue)", async () => {
  for (const savoir of [[], [{ ...PARCOURS_FACTURER, publie: false }]]) {
    const f = base({ savoir });
    await classer(f);
    assert.deepEqual(await lancer(f), { ...bilanVide(), en_attente: 1, reportees: 1, parcours: "absent" });
    assert.equal(f.lignes("missions").length, 0);
    assert.equal((marqueDe(f, "d1") as Ligne).etat, "a_lancer");
    assert.equal(notesDe(f, "d1").length, 1);
    assert.match(texteBilanFacturation(await lancer(f)), /^parcours de facturation absent ou non publie : rien lance, 1 dossier\(s\) en attente$/);
    // La créatrice le publie : la facturation part au passage suivant
    f.lignes("savoir_faire").splice(0, 1, { ...PARCOURS_FACTURER });
    assert.equal((await lancer(f, PLUS_TARD)).lancees, 1);
  }
  // Lecture du parcours impossible : rien n'est conclu
  const g = base();
  await classer(g);
  g.enPanne.add("savoir_faire");
  assert.equal((await lancer(g)).parcours, "illisible");
  assert.equal((marqueDe(g, "d1") as Ligne).etat, "a_lancer");
});

test("déjà facturé, ou mission de facturation : rien n'est lancé, rien n'est écrit dans la conversation", async () => {
  // Facture en brouillon : le classement passe (elle ne dit pas que le dossier est facturé), la facturation non
  const f = base({ factures: [{ id: "f1", owner_id: A, dossier_id: "d1", statut: "brouillon", numero: null }] });
  await classer(f);
  assert.equal(leDossier(f, "d1").etape, "a_facturer");
  assert.deepEqual(await lancer(f), bilan({ en_attente: 1, sans_lancement: 1 }));
  assert.equal(f.lignes("missions").length, 0);
  assert.equal((marqueDe(f, "d1") as Ligne).raison, "facture");
  assert.equal(notesDe(f, "d1").length, 1);
  // N° de facture dans la fiche, facture annulée : rien
  const g = base({ dossiers: [dossierALancer("d2", A, { numero_facture: "F-FICTIVE-2" }), dossierALancer("d3")],
    factures: [{ id: "f3", owner_id: A, dossier_id: "d3", statut: "annulee" }] });
  assert.equal((await lancer(g)).sans_lancement, 2);
  assert.deepEqual(["d2", "d3"].map((id) => (marqueDe(g, id) as Ligne).raison), ["facture", "facture"]);
  // Mission de facturation en cours (ou finie) : rien, pas même « déjà en cours »
  const h = base({
    dossiers: [dossierALancer("d5"), dossierALancer("d6"), dossierALancer("d7")],
    missions: [
      { id: "m5", owner_id: A, dossier_id: "d5", type: "executer_savoir_faire", titre: TITRE, statut: "en_attente", donnees: { savoir_faire_id: PARCOURS.facturer } },
      { id: "m6", owner_id: A, dossier_id: "d6", type: "executer_savoir_faire", titre: TITRE, statut: "terminee", donnees: { savoir_faire_id: PARCOURS.facturer } },
      // Une mission d'un autre magasin sur le même dossier ne compte pas : chaque magasin à part
      { id: "m7", owner_id: B, dossier_id: "d7", type: "executer_savoir_faire", titre: TITRE, statut: "en_attente", donnees: { savoir_faire_id: PARCOURS.facturer } },
    ],
  });
  assert.deepEqual(await lancer(h), bilan({ en_attente: 3, lancees: 1, sans_lancement: 2 }));
  assert.deepEqual(["d5", "d6"].map((id) => (marqueDe(h, id) as Ligne).raison), ["mission", "mission"]);
  assert.equal(h.lignes("missions").filter((m) => m.dossier_id === "d5" || m.dossier_id === "d6").length, 2);
  assert.deepEqual(notesDe(h, "d5"), []);
  assert.equal(h.lignes("missions").filter((m) => m.dossier_id === "d7" && m.owner_id === A).length, 1);
});

test("magasin sans la règle, dossier classé « À facturer » par l'opticienne ou le robot : aucune facturation", async () => {
  const f = base({ dossiers: [
    dossierDevis("d4", B),
    // Classé « À facturer » à la main ou par le robot : pas de marque de Miya
    { ...dossierDevis("d8"), etape: "a_facturer" },
    { ...dossierDevis("d9", B), etape: "a_facturer" },
  ] });
  assert.equal((await classer(f)).classes, 0);
  assert.deepEqual(await lancer(f), bilanVide());
  assert.equal(f.lignes("missions").length, 0);
  assert.equal(f.lignes("observations").length, 0);
});

test("dossier remis en arrière par l'opticienne : avant le classement, ou avant le lancement reporté → aucune facturation", async () => {
  // Avant le classement : « À facturer » → « Commandé » depuis l'accord ; le classement est retenu, rien n'est lancé
  const f = base({ observations: [{ id: "o1", owner_id: A, dossier_id: "d1", auteur: "opticien", genre: "correction",
    texte: "Correction — Étape : « À facturer » → « Devis ».", created_at: "2026-12-16T09:00:00Z" }] });
  assert.equal((await classer(f)).classes, 0);
  assert.equal((await lancer(f)).en_attente, 0);
  assert.equal(f.lignes("missions").length, 0);
  // Après le classement, lancement reporté (limite du passage) : elle le remet à « Commandé » → rien, une seule fois ;
  // même si elle le remet ensuite à la main à « À facturer »
  const g = base();
  await classer(g);
  assert.deepEqual(await lancer(g, LE_23, { max: 0 }), bilan({ en_attente: 1, reportees: 1 }));
  leDossier(g, "d1").etape = "commande";
  assert.deepEqual(await lancer(g, PLUS_TARD), bilan({ en_attente: 1, sans_lancement: 1 }));
  assert.equal((marqueDe(g, "d1") as Ligne).raison, "etape");
  leDossier(g, "d1").etape = "a_facturer";
  assert.equal((await lancer(g, PLUS_TARD)).en_attente, 0);
  assert.equal(g.lignes("missions").length, 0);
  // Reculé puis remis à « À facturer » à la main avant le lancement : elle a repris la main → rien
  const h = base();
  await classer(h);
  h.lignes("observations").push({ id: "o2", owner_id: A, dossier_id: "d1", auteur: "opticien", genre: "correction",
    texte: "Correction — Étape : « Commandé » → « À facturer ».", created_at: "2026-12-23T08:20:00Z" });
  assert.deepEqual(await lancer(h, PLUS_TARD), bilan({ en_attente: 1, sans_lancement: 1 }));
  assert.equal((marqueDe(h, "d1") as Ligne).raison, "manuel");
  assert.equal(h.lignes("missions").length, 0);
});

test("limite du passage : quelques lancements, le reste au passage suivant (journal du serveur), jamais perdu", async () => {
  const f = base({ dossiers: [dossierALancer("d1"), dossierALancer("d2"), dossierALancer("d3")] });
  const journal: string[] = [];
  const info = console.info;
  console.info = (...x: unknown[]) => { journal.push(x.map(String).join(" ")); };
  try {
    assert.deepEqual(await lancer(f, LE_23, { max: 2 }), bilan({ en_attente: 3, lancees: 2, reportees: 1 }));
    assert.equal(f.lignes("missions").length, 2);
    const reste = ["d1", "d2", "d3"].filter((id) => (marqueDe(f, id) as Ligne).etat === "a_lancer");
    assert.equal(reste.length, 1);
    assert.match(journal.join("\n"), new RegExp(`1 dossier\\(s\\) reporté\\(s\\) au passage suivant : ${reste[0]}`));
    assert.deepEqual(await lancer(f, PLUS_TARD), bilan({ en_attente: 1, lancees: 1 }));
    assert.equal(f.lignes("missions").length, 3);
    // Temps de travail dépassé : le reste attend aussi
    const g = base({ dossiers: [dossierALancer("d1"), dossierALancer("d2")] });
    let t = 0;
    assert.deepEqual(await lancer(g, LE_23, { horloge: () => (t += 40_000), budgetMs: 60_000 }), bilan({ en_attente: 2, lancees: 1, reportees: 1 }));
  } finally {
    console.info = info;
  }
  // La limite par défaut et le temps de travail restent petits devant la durée du passage horaire (300 s)
  const { LANCEMENTS_PAR_PASSAGE, BUDGET_MS } = await lancement();
  assert.ok(LANCEMENTS_PAR_PASSAGE <= 10 && BUDGET_MS <= 60_000);
});

test("accès au logiciel manquant, dossier qui bouge, corbeille, passage arrêté longtemps", async () => {
  // Accès manquant : le message habituel, une seule fois, aucune mission
  const f = base({ acces: [] });
  await classer(f);
  assert.deepEqual(await lancer(f), bilan({ en_attente: 1, sans_lancement: 1 }));
  assert.match(notesDe(f, "d1")[1], /^Je n'ai pas lancé « Facturation · Vente prête à facturer » : il me manque votre accès à votre logiciel\./);
  assert.equal((marqueDe(f, "d1") as Ligne).raison, "acces");
  assert.equal((await lancer(f, PLUS_TARD)).en_attente, 0);
  assert.equal(notesDe(f, "d1").length, 2);
  // L'opticienne enregistre le dossier juste avant la marque : rien n'est lancé, revu au passage suivant
  const g = base({ dossiers: [dossierALancer("d1")] });
  let n = 0;
  g.avantUpdate = (table) => { if (table === "dossiers" && n++ === 0) leDossier(g, "d1").updated_at = "2026-12-23T08:05:00Z"; };
  assert.deepEqual(await lancer(g), bilan({ en_attente: 1, reportees: 1 }));
  assert.equal(g.lignes("missions").length, 0);
  assert.equal((marqueDe(g, "d1") as Ligne).etat, "a_lancer");
  assert.equal((await lancer(g, PLUS_TARD)).lancees, 1);
  // À la corbeille, ou classé il y a plus de 15 jours (passage arrêté) : rien
  const h = base({ dossiers: [dossierALancer("d1", A, {}, { supprime_le: "2026-12-23T08:30:00Z" }), dossierALancer("d2")] });
  assert.deepEqual(await lancer(h, new Date(LE_23.getTime() + 16 * 86_400_000)), bilan({ en_attente: 2, sans_lancement: 2 }));
  assert.deepEqual(["d1", "d2"].map((id) => (marqueDe(h, id) as Ligne).raison), ["supprime", "trop_ancien"]);
  assert.equal(h.lignes("missions").length, 0);
  // Lecture des factures impossible : rien n'est conclu
  const k = base({ dossiers: [dossierALancer("d1")] });
  k.enPanne.add("factures");
  assert.deepEqual(await lancer(k), bilan({ en_attente: 1, reportees: 1 }));
  assert.equal((marqueDe(k, "d1") as Ligne).etat, "a_lancer");
});

test("branchement : le passage horaire lance la facturation juste après le classement ; le robot n'a rien de nouveau à lire", () => {
  const cron = readFileSync(path.join(process.cwd(), "app/api/cron/route.ts"), "utf8");
  assert.match(cron, /await lancerFacturationsApresClassement\(admin\)/);
  assert.ok(cron.indexOf("classerAFacturerApresAccord(admin)") < cron.indexOf("lancerFacturationsApresClassement(admin)"));
  const serveur = readFileSync(path.join(process.cwd(), "lib/facturation-apres-classement-serveur.ts"), "utf8");
  // Le parcours publié lu, jamais écrit ; la mission passe par missionDepuisSavoir (toutes les gardes), origine « planifie »
  assert.match(serveur, /from\("savoir_faire"\)\.select\("id, titre, procedure, site, publie"\)\.eq\("id", PARCOURS\.facturer\)/);
  assert.doesNotMatch(serveur, /from\("savoir_faire"\)\.(update|insert|delete|upsert)/);
  assert.match(serveur, /missionDepuisSavoir\(db, ownerId, [^;]*"planifie", dossierId/);
  const robot = readFileSync(path.join(process.cwd(), "worker/robot.ts"), "utf8");
  assert.doesNotMatch(robot, /facturation_auto/);
});

// ---------------------------------------------------------------- Relecture : choix de la vente, facture déjà faite

/** Un dossier « Devis » dont la vente a ses propres choix (Nouvelle vente : « Qui fait la suite », exceptions…). */
const dossierVente = (id: string, fiche: Ligne, vente: Ligne = {}) => dossierDevis(id, A, {
  champs: { date_accord: "14/12/2026", mutuelle: "MUTUELLE FICTIVE", vente: { equipement: "Lunettes", fiche, ...vente } },
});
const instructionsDe = (f: FausseBase) => String(f.lignes("missions")[0]?.instructions ?? "");
const autorisationsDe = (f: FausseBase) => ((f.lignes("missions")[0]?.donnees as Ligne)?.vente as Ligne | undefined)?.autorisations;

test("vente « Je m'en occupe » pour « Émission de la facture » : rien n'est lancé, même si le magasin dit « Miya le fait seule »", async () => {
  const f = base({ facturer: SEULE, dossiers: [dossierVente("d1", { apresAccord: { suites: { facture: "jamais" } } })] });
  assert.equal((await classer(f)).classes, 1);
  assert.deepEqual(await lancer(f), bilan({ en_attente: 1, jamais: 1 }));
  assert.equal(f.lignes("missions").length + f.lignes("taches").length, 0);
  assert.equal(notesDe(f, "d1").length, 1);
  assert.deepEqual({ ...marqueDe(f, "d1"), le: null }, { etat: "faite", classe_le: LE_23.toISOString(), le: null, autorisation: "jamais", raison: "vente" });
  assert.equal((await lancer(f, PLUS_TARD)).en_attente, 0);
});

test("vente « Miya prépare, je valide » pour la facture : mission « à valider », consigne et note le disent", async () => {
  const f = base({ facturer: SEULE, dossiers: [dossierVente("d1", { apresAccord: { suites: { facture: "valider" } } })] });
  await classer(f);
  assert.deepEqual(await lancer(f), bilan({ en_attente: 1, a_valider: 1 }));
  const [m] = f.lignes("missions");
  assert.equal(m.statut, "a_valider");
  assert.match(instructionsDe(f), /- Facturer le dossier : prépare tout jusqu'au dernier écran, n'envoie et ne valide rien, puis demande la validation de l'opticien\. \(choix de cette vente\)/);
  assert.match(instructionsDe(f), /Pour demander la validation : arrête-toi sur le dernier écran/);
  assert.doesNotMatch(instructionsDe(f), /Facturer le dossier : autorisé/);
  // Le robot la lit aussi avant chaque geste (donnees.vente.autorisations), « Facturer » en tête
  assert.deepEqual((autorisationsDe(f) as Ligne[])[0], { operation: "auto.facture", decision: "valider", exception: "exception pour cette vente" });
  assert.equal((marqueDe(f, "d1") as Ligne).autorisation, "valider");
  assert.match(notesDe(f, "d1")[1], /^Facturation à valider : .*, selon votre choix pour cette vente : « Émission de la facture » : « Miya prépare, je valide »\. /);
});

test("vente « Validation avant envoi » : rien ne part seul, toutes les opérations de la facturation attendent la validation", async () => {
  const f = base({ facturer: SEULE, dossiers: [dossierVente("d1", { exceptions: { validerAvantEnvoi: true } })] });
  await classer(f);
  assert.equal((await lancer(f)).a_valider, 1);
  assert.equal(f.lignes("missions")[0].statut, "a_valider");
  for (const nom of ["Facturer le dossier", "Transformer le devis en vente", "Envoyer la facture à la mutuelle", "Télétransmettre"]) {
    assert.match(instructionsDe(f), new RegExp(`- ${nom} : prépare tout jusqu'au dernier écran[^\\n]*\\(choix de cette vente\\)`), nom);
  }
  assert.doesNotMatch(instructionsDe(f), /autorisé, Miya le fait seule/);
  assert.match(notesDe(f, "d1")[1], /selon la « Validation avant envoi » demandée pour cette vente\. /);
});

test("vente : « Transmission à la mutuelle » et « Télétransmission » rendues plus prudentes ; la facture reste au réglage du magasin", async () => {
  const f = base({ facturer: SEULE, dossiers: [dossierVente("d1", { apresAccord: { suites: { envoiMutuelle: "jamais", teletransmission: "valider" } } })] });
  await classer(f);
  assert.equal((await lancer(f)).lancees, 1);
  assert.equal(f.lignes("missions")[0].statut, "en_attente");
  assert.match(instructionsDe(f), /- Facturer le dossier : autorisé, Miya le fait seule\.\n/);
  assert.match(instructionsDe(f), /- Envoyer la facture à la mutuelle : interdit, l'opticien s'en occupe lui-même\.[^\n]*\(choix de cette vente\)/);
  assert.match(instructionsDe(f), /- Télétransmettre : prépare tout jusqu'au dernier écran[^\n]*\(choix de cette vente\)/);
  const lignes = autorisationsDe(f) as Ligne[];
  assert.equal(lignes.find((l) => l.operation === "auto.envoi_facture")?.decision, "jamais");
  assert.equal(lignes.find((l) => l.operation === "auto.teletransmission")?.decision, "valider");
  assert.match(notesDe(f, "d1")[1], /^Facturation lancée par Miya : .* selon votre réglage « Facturer le dossier » : « Miya le fait seule »\./);
});

test("autorisations figées à la vente plus prudentes : appliquées ; un choix de vente moins prudent que le magasin : ignoré", async () => {
  const figees = [{ operation: "auto.pec", decision: "seule" }, { operation: "auto.facture", decision: "valider" }];
  const f = base({ facturer: SEULE, dossiers: [dossierVente("d1", {}, { autorisations: figees })] });
  await classer(f);
  assert.equal((await lancer(f)).a_valider, 1);
  assert.match(notesDe(f, "d1")[1], /selon les autorisations enregistrées pour cette vente dans « Nouvelle vente »\. /);
  const lignes = autorisationsDe(f) as Ligne[];
  assert.deepEqual(lignes[0], { operation: "auto.facture", decision: "valider", exception: "choix enregistré pour cette vente" });
  // Les autres lignes de la vente restent, sans doublon pour la facture
  assert.deepEqual(lignes.filter((l) => l.operation === "auto.pec"), [{ operation: "auto.pec", decision: "seule" }]);
  assert.equal(lignes.filter((l) => l.operation === "auto.facture").length, 1);
  // « Miya le fait seule » pour la vente, « Miya prépare, je valide » pour le magasin : le magasin l'emporte ; la mission
  // emporte la vente du dossier telle quelle (aucune ligne ajoutée)
  const g = base({ facturer: VALIDER, dossiers: [dossierVente("d1", { apresAccord: { suites: { facture: "seule" } } })] });
  await classer(g);
  assert.equal((await lancer(g)).a_valider, 1);
  assert.doesNotMatch(instructionsDe(g), /choix de cette vente/);
  assert.equal(autorisationsDe(g), undefined);
  assert.match(notesDe(g, "d1")[1], /selon votre réglage « Facturer le dossier » : « Miya prépare, je valide »\. /);
});

test("décisions de la facturation : magasin, puis choix de la vente plus prudents seulement", () => {
  const p = parametresA(SEULE);
  const sans = decisionsFacturation({ mutuelle: "M" }, p, "autonome");
  assert.deepEqual([sans.principale, sans.magasin, sans.plusPrudentes, sans.pourquoi], ["seule", "seule", {}, null]);
  assert.equal(sans.lignes[0].operation, "auto.facture");
  assert.equal(venteAvecAutorisations({ equipement: "Lunettes" }, sans), null);
  // Une valeur illisible dans « Qui fait la suite » est ignorée
  assert.equal(decisionsFacturation({ vente: { fiche: { apresAccord: { suites: { facture: "peut-etre" } } } } }, p, "autonome").principale, "seule");
  const jamais = decisionsFacturation({ vente: { fiche: { apresAccord: { suites: { facture: "jamais" } } } } }, p, "autonome");
  assert.deepEqual([jamais.principale, jamais.magasin], ["jamais", "seule"]);
  assert.equal(jamais.pourquoi, "votre choix pour cette vente : « Émission de la facture » : « Je m’en occupe »");
  // Un magasin « Jamais Miya » le reste, quoi que dise la vente
  assert.equal(decisionsFacturation({ vente: { fiche: { apresAccord: { suites: { facture: "seule" } } } } }, parametresA(JAMAIS), "autonome").principale, "jamais");
});

test("facture notée à la vente : jamais classée « À facturer » d'office ; notée après le classement : rien n'est lancé, c'est dit une fois", async () => {
  const f = base({ dossiers: [dossierVente("d1", { facture: { numero: "F-FICTIVE-9", date: "2026-12-15", envoyee: "non" } })] });
  assert.equal((await classer(f)).classes, 0);
  assert.equal(leDossier(f, "d1").etape, "devis");
  assert.deepEqual(await lancer(f), bilanVide());
  // Classé, puis la facture est notée avant le lancement (passage reporté) : la facturation n'est pas lancée
  const g = base({ dossiers: [dossierALancer("d1", A, { vente: { equipement: "Lunettes", fiche: { facture: { numero: "F-FICTIVE-9" } } } })] });
  assert.deepEqual(await lancer(g), bilan({ en_attente: 1, sans_lancement: 1 }));
  assert.equal(g.lignes("missions").length, 0);
  assert.deepEqual(notesDe(g, "d1"), [
    "Facturation non lancée par Miya : une facture est notée pour cette vente (n° F-FICTIVE-9). Si elle n'est pas encore faite " +
    "dans votre logiciel, lancez « Facturation · Vente prête à facturer » depuis ce dossier.",
  ]);
  assert.equal((marqueDe(g, "d1") as Ligne).raison, "facture");
  assert.equal((await lancer(g, PLUS_TARD)).en_attente, 0);
  assert.equal(notesDe(g, "d1").length, 1);
});

test("document « Facture » dans le dossier : rien n'est lancé (nom ou genre, PDF ou image) ; même avant la migration du genre", async () => {
  const doc = (id: string, dossier: string, nom: string, plus: Ligne = {}) => ({ id, owner_id: A, dossier_id: dossier, nom, type: "application/pdf", chemin: `${A}/${id}`, ...plus });
  const f = base({ dossiers: ["d1", "d2", "d3", "d4", "d5"].map((id) => dossierALancer(id)) });
  f.lignes("documents").push(
    doc("x1", "d1", "Facture_5409.pdf"),
    doc("x2", "d2", "DOSSIER FICTIF DOCUMENT 2026.jpg", { type: "image/jpeg", genre: "facture" }),
    doc("x3", "d3", "facture-scannee.jpg", { type: "image/jpeg" }),
    // Une ordonnance, et une facture d'un AUTRE magasin rattachée au même dossier : rien ne retient la facturation
    doc("x4", "d4", "Ordonnance.pdf"), { ...doc("x5", "d4", "Facture_9999.pdf"), owner_id: B },
    // Le genre enregistré l'emporte sur le nom
    doc("x6", "d5", "facture.pdf", { genre: "ordonnance" }),
  );
  assert.deepEqual(await lancer(f), bilan({ en_attente: 5, lancees: 2, sans_lancement: 3 }));
  assert.deepEqual(f.lignes("missions").map((m) => m.dossier_id).sort(), ["d4", "d5"]);
  assert.deepEqual(["d1", "d2", "d3"].map((id) => (marqueDe(f, id) as Ligne).raison), ["facture", "facture", "facture"]);
  assert.deepEqual(notesDe(f, "d1"), ["Facturation non lancée par Miya : le dossier contient déjà une facture (« Facture_5409.pdf »). " +
    "Si elle n'est pas encore faite dans votre logiciel, lancez « Facturation · Vente prête à facturer » depuis ce dossier."]);
  // Base sans la colonne « genre » (migration du 23/12 pas encore appliquée) : relu sans elle, le nom suffit
  const g = base({ dossiers: [dossierALancer("d1")] });
  g.lignes("documents").push(doc("x1", "d1", "MARTIN FICTIF FACTURE 5448 LUNETTES 2026.pdf"));
  g.erreurLecture = (table, sel) => (table === "documents" && sel.includes("genre") ? { code: "42703", message: "column documents.genre does not exist" } : null);
  assert.deepEqual(await lancer(g), bilan({ en_attente: 1, sans_lancement: 1 }));
  assert.equal(g.lignes("missions").length, 0);
  // Lecture des documents impossible : rien n'est conclu
  const h = base({ dossiers: [dossierALancer("d1")] });
  h.enPanne.add("documents");
  assert.deepEqual(await lancer(h), bilan({ en_attente: 1, reportees: 1 }));
  assert.equal((marqueDe(h, "d1") as Ligne).etat, "a_lancer");
});

test("consigne du lancement automatique : vérifier d'abord dans le logiciel qu'aucune facture n'existe (lisible par tout robot)", async () => {
  const f = base({ facturer: SEULE });
  await classer(f);
  await lancer(f);
  assert.equal(CONSIGNE_LANCEMENT_AUTO, "Lancement automatique par Miya, le jour où le dossier est passé « À facturer » : " +
    "Vérifie d'abord qu'aucune facture n'existe déjà pour cette vente. S'il y en a une, n'en crée pas d'autre et préviens l'opticien.");
  assert.ok(instructionsDe(f).includes(CONSIGNE_LANCEMENT_AUTO));
});

test("garde de toute mission : les choix d'une vente ne font que rendre Miya plus prudente ; sans eux, rien ne change", () => {
  const ops = operationsDuSavoir({ id: PARCOURS.facturer });
  const p = parametresA(SEULE);
  const avant = gardeMission(ops, p, "autonome", "planifie", TITRE);
  assert.deepEqual(gardeMission(ops, p, "autonome", "planifie", TITRE, {}), avant);
  assert.equal(avant.statut, "en_attente");
  // Plus prudente : appliquée et dite ; moins prudente ou illisible : ignorée
  const valider = gardeMission(ops, p, "autonome", "planifie", TITRE, { "auto.facture": "valider" });
  assert.equal(valider.statut, "a_valider");
  assert.ok(valider.consignes.some((c) => /^- Facturer le dossier : prépare tout.*\(choix de cette vente\)$/.test(c)));
  const pv = parametresA(VALIDER);
  assert.deepEqual(gardeMission(ops, pv, "autonome", "planifie", TITRE, { "auto.facture": "seule" }), gardeMission(ops, pv, "autonome", "planifie", TITRE));
  assert.deepEqual(gardeMission(ops, p, "autonome", "planifie", TITRE, { "auto.facture": "n'importe" as "seule" }), avant);
  // « Je m'en occupe » pour cette vente : pas de mission, avec un message qui le dit (sans renvoyer aux réglages du magasin)
  const jamais = gardeMission(ops, p, "autonome", "planifie", TITRE, { "auto.facture": "jamais" });
  assert.equal(jamais.creer, false);
  assert.equal(jamais.message, `Je ne lance pas « ${TITRE} » : pour cette vente, vous avez choisi « Je m’en occupe » pour « Facturer le dossier ». Rien n'est parti.`);
});
