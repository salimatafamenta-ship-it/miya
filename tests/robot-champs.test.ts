// Miya remplit les champs de la fiche du dossier : outil « noter_dossier » du robot (lib/robot-champs.ts) et numéros
// du compte rendu « terminer_mission » chacun à sa place (lib/robot-resultat.ts). Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHAMPS_DEPART, appliquerSaisies, saisieEnPlace, type ChampDossier } from "../lib/champs-dossier";
import {
  CLE_HISTORIQUE, lireNotesOutil, noteConversation, noterDansChamps, noterDossier, notesSiRienParti, ressembleSecret, texteChampsPourRobot,
} from "../lib/robot-champs";
import {
  avecNumeroPourLeSite, champsDeFin, majPecApresMission, numeroDePreuve, numerosDeFin, numerosEnTexte, preuvePourLaPec, type FinMission, type Preuve,
} from "../lib/robot-resultat";

const QUAND = new Date("2027-01-05T10:00:00.000Z");
const liste: ChampDossier[] = CHAMPS_DEPART;
const noter = (avant: unknown, notes: { cle: string; valeur: unknown }[], type = "Lentilles") =>
  noterDansChamps(avant, liste, type, notes, { source: "dans le logiciel", quand: QUAND, mission: "m1" });

test("noter_dossier : seules les clés de la liste, du bon type, qui concernent ce dossier", () => {
  const r = noter({ mutuelle: "MUTUELLE FICTIVE", vente: { choix: "pec" } }, [
    { cle: "numero_vente", valeur: "V-14265" },
    { cle: "montant_total", valeur: 300 },
    { cle: "prix_unitaire", valeur: "25,5" },
    { cle: "quantite_boites", valeur: 4 },
    { cle: "statut_commande", valeur: "a commander" },
    { cle: "date_facture", valeur: "05/01/2027" },
    { cle: "inconnu", valeur: "x" },
    { cle: "vente", valeur: "écrasée ?" },
    { cle: "monture", valeur: "Monture fictive" },
    { cle: "date_validite", valeur: "31/02/2027" },
    { cle: "part_secu", valeur: "" },
  ]);
  assert.deepEqual(r.ecrits.map((e) => [e.cle, e.apres]), [
    ["numero_vente", "V-14265"], ["montant_total", "300"], ["prix_unitaire", "25,50"], ["quantite_boites", "4"],
    ["statut_commande", "À commander"], ["date_facture", "2027-01-05"],
  ]);
  // Les autres clés du dossier ne bougent pas ; une clé réservée, inconnue ou hors du type de dossier n'est jamais écrite
  assert.deepEqual(r.champs.vente, { choix: "pec" });
  assert.equal(r.champs.mutuelle, "MUTUELLE FICTIVE");
  assert.equal(r.champs.monture, undefined);
  assert.equal(r.refus.length, 5);
  assert.ok(r.refus.some((x) => x.includes("« inconnu »")));
  assert.ok(r.refus.some((x) => x.includes("« vente »")));
  assert.ok(r.refus.some((x) => x.includes("ne concerne pas ce type de dossier")));
  assert.ok(r.refus.some((x) => x.includes("JJ/MM/AAAA")));
  assert.ok(r.refus.some((x) => x.includes("rien n'est effacé")));
  // Chaque écriture est gardée dans l'historique, avec sa source et sa mission
  const h = r.champs[CLE_HISTORIQUE] as { cle: string; apres: string; par: string; source: string; mission: string; le: string }[];
  assert.equal(h.length, 6);
  assert.deepEqual(h[0], { cle: "numero_vente", avant: "", apres: "V-14265", par: "miya", source: "dans le logiciel", le: QUAND.toISOString(), mission: "m1" });
});

test("noter_dossier : une valeur identique n'est pas réécrite, une valeur de Miya peut être mise à jour", () => {
  const r1 = noter({ numero_vente: "V-14265" }, [{ cle: "numero_vente", valeur: "V-14265" }]);
  assert.equal(r1.ecrits.length, 0);
  assert.deepEqual(r1.inchanges, ["N° de vente du logiciel"]);
  assert.equal(r1.champs[CLE_HISTORIQUE], undefined);
  const r2 = noter({ numero_vente: "V-14265" }, [{ cle: "numero_vente", valeur: "V-14266" }]);
  assert.deepEqual(r2.ecrits, [{ cle: "numero_vente", nom: "N° de vente du logiciel", avant: "V-14265", apres: "V-14266" }]);
});

test("noter_dossier : la lecture de Miya passe devant la valeur de l'opticien, la lecture qu'il corrige n'est pas reprise", () => {
  const avant = { numero_vente: "14256", saisies_opticien: { numero_vente: { le: "2027-01-04T09:00:00.000Z", valeur: "14256" } } };
  const r = noter(avant, [{ cle: "numero_vente", valeur: "14265" }]);
  assert.deepEqual(r.ecrits, [{ cle: "numero_vente", nom: "N° de vente du logiciel", avant: "14256", apres: "14265", opticien: true }]);
  assert.equal(r.champs.numero_vente, "14265");
  assert.deepEqual(r.corriges, []);
  assert.equal((r.champs.saisies_opticien as Record<string, { depassee?: string }>).numero_vente.depassee, QUAND.toISOString());
  assert.equal(noteConversation(r.ecrits, liste, "dans le logiciel"),
    "Miya a noté : N° de vente du logiciel 14265 (lu dans le logiciel). Vous aviez mis 14256 pour « N° de vente du logiciel » : si c'est une erreur, corrigez-le dans la fiche.");
  // L'opticien remet sa valeur (la case montrait 14265) : la même lecture n'est plus reprise, rien n'est écrit
  const corrige = appliquerSaisies(r.champs, liste, new Map([["numero_vente", "14256"]]), new Date("2027-01-05T09:00:00.000Z"),
    new Map([["numero_vente", "14265"]])).champs;
  const encore = noter(corrige, [{ cle: "numero_vente", valeur: "14265" }]);
  assert.deepEqual(encore.ecrits, []);
  assert.deepEqual(encore.corriges, ["N° de vente du logiciel"]);
  assert.equal(encore.champs.numero_vente, "14256");
  // Une valeur nouvelle passe devant
  assert.equal(noter(corrige, [{ cle: "numero_vente", valeur: "14266" }]).champs.numero_vente, "14266");
  // La même valeur que l'opticien : rien à faire
  assert.deepEqual(noter(avant, [{ cle: "numero_vente", valeur: "14256" }]).inchanges, ["N° de vente du logiciel"]);
});

test("noter_dossier : deux sources qui ne disent pas la même chose ne remettent pas une lecture corrigée", () => {
  // La fiche envoie la valeur que la case montrait (« vu ») : ici, celle qui est en base
  const corriger = (champs: Record<string, unknown>, v: string, h: string) => appliquerSaisies(champs, liste, new Map([["numero_vente", v]]), new Date(h),
    new Map([["numero_vente", String(champs.numero_vente ?? "")]])).champs;
  // t1 : le logiciel dit 14265
  const t1 = noter({}, [{ cle: "numero_vente", valeur: "14265" }]).champs;
  // t2 : l'opticien corrige en 14256
  const t2 = corriger(t1, "14256", "2027-01-04T11:00:00.000Z");
  // t3 : la plateforme dit 14270 : lecture nouvelle, elle passe devant et c'est dit
  const r3 = noter(t2, [{ cle: "numero_vente", valeur: "14270" }]);
  assert.equal(r3.champs.numero_vente, "14270");
  assert.equal(r3.ecrits[0]?.opticien, true);
  // t4 : le logiciel redit 14265 : déjà corrigée par l'opticien, pas réimposée
  const r4 = noter(r3.champs, [{ cle: "numero_vente", valeur: "14265" }]);
  assert.deepEqual(r4.ecrits, []);
  assert.deepEqual(r4.corriges, ["N° de vente du logiciel"]);
  assert.equal(r4.champs.numero_vente, "14270");
  // t5 : la plateforme redit 14270 : rien à faire
  assert.deepEqual(noter(r4.champs, [{ cle: "numero_vente", valeur: "14270" }]).inchanges, ["N° de vente du logiciel"]);
});

test("noter_dossier : la valeur de l'opticien remise par une autre lecture n'est pas « Saisi par vous », la phrase n'est pas redite", () => {
  // t1 : l'opticien saisit 14256 sur un champ vide
  const t1 = appliquerSaisies({}, liste, new Map([["numero_vente", "14256"]]), new Date("2027-01-04T08:00:00.000Z")).champs;
  // t2 : le logiciel dit 14265 : remplace, et c'est dit
  const r2 = noter(t1, [{ cle: "numero_vente", valeur: "14265" }]);
  assert.equal(r2.ecrits[0]?.opticien, true);
  // t3 : la plateforme dit 14256 : écrit par Miya, sans phrase, et ce n'est pas « Saisi par vous »
  const r3 = noter(r2.champs, [{ cle: "numero_vente", valeur: "14256" }]);
  assert.equal(r3.champs.numero_vente, "14256");
  assert.equal(r3.ecrits[0]?.opticien, undefined);
  assert.equal(saisieEnPlace(r3.champs, "numero_vente"), null);
  // t4 : le logiciel redit 14265 : pas de « Vous aviez mis » une deuxième fois
  const r4 = noter(r3.champs, [{ cle: "numero_vente", valeur: "14265" }]);
  assert.equal(r4.ecrits[0]?.opticien, undefined);
  assert.ok(!noteConversation(r4.ecrits, liste, "dans le logiciel")?.includes("Vous aviez mis"));
});

test("noter_dossier : rien de secret n'entre dans le dossier", () => {
  for (const v of ["mot de passe : abc123", "Password1234", "code SMS 482913", "eyJhbGciOiJIUzI1NiJ9abcdefghijklmnopqrstuvwxyz0123456789"]) {
    assert.ok(ressembleSecret("numero_vente", v), v);
  }
  assert.ok(ressembleSecret("mot_de_passe", "x"));
  assert.equal(ressembleSecret("numero_vente", "V-14265"), false);
  assert.equal(ressembleSecret("lentilles", "Lentille fictive mensuelle -2,25"), false);
  const r = noter({}, [{ cle: "numero_vente", valeur: "mot de passe : abc123" }]);
  assert.equal(r.ecrits.length, 0);
  assert.ok(r.refus[0].includes("rien de secret"));
});

test("noter_dossier : entrée de l'outil relue prudemment, note courte pour la conversation", () => {
  const lu = lireNotesOutil({ valeurs: [{ cle: " Numero_Vente ", valeur: "V-1" }, { valeur: "sans clé" }, "n'importe quoi"], source: "  sur l'accord  " });
  assert.deepEqual(lu, { notes: [{ cle: "numero_vente", valeur: "V-1" }], source: "sur l'accord" });
  assert.deepEqual(lireNotesOutil(null), { notes: [], source: "pendant la mission" });
  const r = noter({}, [{ cle: "numero_vente", valeur: "14265" }, { cle: "montant_total", valeur: "300" }]);
  assert.equal(noteConversation(r.ecrits, liste, "dans le logiciel"), "Miya a noté : N° de vente du logiciel 14265, Total TTC 300,00\u00a0€ (lu dans le logiciel).");
  assert.equal(noteConversation([], liste, "dans le logiciel"), null);
});

test("consignes du robot : les champs actifs du dossier, avec type, consigne et valeur actuelle", () => {
  const masque = { ...liste.find((c) => c.cle === "lentilles")!, actif: false };
  const t = texteChampsPourRobot([...liste.filter((c) => c.cle !== "lentilles"), masque], "Lentilles",
    { numero_vente: "14256", saisies_opticien: { numero_vente: { le: "2027-01-04T09:00:00.000Z", valeur: "14256" } } });
  assert.ok(t.startsWith("FICHE DU DOSSIER"));
  assert.ok(t.includes("- numero_vente · N° de vente du logiciel · texte · actuellement : 14256 (saisi par l'opticien)"));
  assert.ok(t.includes("ta lecture passe devant"));
  assert.ok(!t.includes("il garde sa valeur"));
  assert.ok(t.includes("- statut_commande · Statut de la commande · un choix parmi : À commander / Commandée / Reçue / Annulée · vide"));
  assert.ok(t.includes("Le numéro de la vente dans le logiciel"));
  assert.ok(!t.includes("- monture ·"), "champ lunettes absent d'un dossier lentilles");
  assert.ok(!t.includes("- lentilles ·"), "champ masqué absent");
  assert.equal(texteChampsPourRobot([], "Lentilles", {}), "");
});

// ---------------------------------------------------------------- Écritures, avec un faux client

type Appel = { table: string; op: "select" | "insert" | "update"; filtres: [string, unknown][]; valeur?: unknown };
function fauxClient(repondre: (a: Appel) => { data?: unknown; error?: unknown }) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => { appels.push(a); const r = repondre(a); return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); };
    const q: Record<string, unknown> = {
      select: () => q, insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; }, update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; }, in: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; },
      order: () => q, limit: () => q, single: fin, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[1];
const mission = { id: "m1", owner_id: "o1", dossier_id: "d1" };

test("noter_dossier en base : mission en cours, dossier du magasin, écriture si le dossier n'a pas bougé, note dans la conversation", async () => {
  let lectures = 0;
  const { db, appels } = fauxClient((a) => {
    if (a.table === "missions") return { data: { statut: "en_cours" } };
    if (a.table === "dossiers" && a.op === "select") { lectures++; return { data: { type: "Lentilles", champs: { mutuelle: "M" }, updated_at: `t${lectures}` } }; }
    // Premier essai : l'opticien vient d'enregistrer, rien n'est écrit ; second essai : écrit
    if (a.table === "dossiers" && a.op === "update") return { data: filtre(a, "updated_at") === "t1" ? [] : [{ id: "d1" }] };
    return { data: null };
  });
  const r = await noterDossier(db, mission, [{ cle: "numero_vente", valeur: "14265" }], "dans le logiciel", { liste });
  assert.equal(r.ok, true);
  const majs = appels.filter((a) => a.table === "dossiers" && a.op === "update");
  assert.equal(majs.length, 2);
  for (const m of majs) { assert.equal(filtre(m, "owner_id"), "o1"); assert.equal(filtre(m, "id"), "d1"); }
  assert.equal((majs[1].valeur as { champs: Record<string, unknown> }).champs.numero_vente, "14265");
  assert.equal((majs[1].valeur as { champs: Record<string, unknown> }).champs.mutuelle, "M");
  const notes = appels.filter((a) => a.table === "observations" && a.op === "insert").map((a) => a.valeur as Record<string, unknown>);
  assert.equal(notes.length, 1);
  assert.deepEqual(notes[0], { owner_id: "o1", dossier_id: "d1", auteur: "ia", agent_id: "robot", texte: "Miya a noté : N° de vente du logiciel 14265 (lu dans le logiciel)." });
  // La mission et le dossier sont toujours cherchés dans le magasin de la mission
  for (const a of appels.filter((x) => x.op === "select")) assert.equal(filtre(a, "owner_id"), "o1", a.table);
});

test("noter_dossier en base : rien n'est écrit si la mission n'est plus en cours ou si le dossier n'est pas du magasin", async () => {
  const termine = fauxClient((a) => (a.table === "missions" ? { data: { statut: "terminee" } }
    : a.op === "update" ? { data: [{ id: "d1" }] } : { data: { type: "Lentilles", champs: {}, updated_at: "t" } }));
  const r1 = await noterDossier(termine.db, mission, [{ cle: "numero_vente", valeur: "14265" }], "dans le logiciel", { liste });
  assert.equal(r1.ok, false);
  assert.equal(termine.appels.filter((a) => a.op !== "select").length, 0);
  // Compte rendu de fin : la mission vient d'être notée terminée, c'est permis explicitement
  const fin = await noterDossier(termine.db, mission, [{ cle: "numero_vente", valeur: "14265" }], "dans le compte rendu", { liste, statuts: ["terminee"] });
  assert.equal(fin.ecrits.length, 1);
  const autre = fauxClient((a) => (a.table === "missions" ? { data: { statut: "en_cours" } } : { data: null }));
  const r2 = await noterDossier(autre.db, mission, [{ cle: "numero_vente", valeur: "14265" }], "dans le logiciel", { liste });
  assert.equal(r2.ok, false);
  assert.ok(!autre.appels.some((a) => a.op !== "select"));
  const sansDossier = await noterDossier(autre.db, { ...mission, dossier_id: null }, [{ cle: "numero_vente", valeur: "1" }], "", { liste });
  assert.equal(sansDossier.ok, false);
});

// ---------------------------------------------------------------- terminer_mission : chaque numéro à sa place

const fin = (f: Partial<FinMission> = {}): FinMission => ({
  succes: true, resume: "Fait", numero: null, statut_pec: null, montant_accorde: null, date_validite: null, motif: null, ...f,
});
const PEC = { missionPec: true, missionCommande: false };
const AUTRE = { missionPec: false, missionCommande: false };

test("terminer_mission : un n° de facture n'est jamais enregistré comme n° de PEC", () => {
  // Le cas réel (fictif ici) : vente lentilles, le robot rend le n° de la FACTURE dans `numero`
  const facture = fin({ numero: "5409", numero_facture: "5409", numero_vente: "14265", statut_pec: "accordee" });
  assert.deepEqual(numerosDeFin(facture, PEC), { pec: null, facture: "5409", commande: null, vente: "14265" });
  // Ancien robot (seulement `numero`) : n° de PEC pour une mission de prise en charge qui annonce un statut, sinon rien
  assert.equal(numerosDeFin(fin({ numero: "PEC-0042", statut_pec: "envoyee" }), PEC).pec, "PEC-0042");
  assert.equal(numerosDeFin(fin({ numero: "PEC-0042" }), PEC).pec, null);
  assert.equal(numerosDeFin(fin({ numero: "5409", statut_pec: "accordee" }), AUTRE).pec, null);
  assert.equal(numerosDeFin(fin({ numero: "CMD-778" }), { missionPec: false, missionCommande: true }).commande, "CMD-778");
  assert.deepEqual(numerosDeFin(null, PEC), { pec: null, facture: null, commande: null, vente: null });
});

test("terminer_mission : preuve, texte de la conversation et champs remplis", () => {
  const f = fin({ numero: "5409", numero_facture: "5409", numero_vente: "14265", numero_pec: null, statut_pec: "accordee", montant_accorde: 120.5, date_validite: "2027-03-31" });
  const n = numerosDeFin(f, PEC);
  assert.equal(numeroDePreuve(f, n), "5409");
  assert.equal(numeroDePreuve(fin({ numero: "PEC-0042" }), numerosDeFin(fin({ numero: "PEC-0042" }), PEC)), "PEC-0042", "ancien compte rendu : inchangé");
  assert.equal(numeroDePreuve(fin({ numero_vente: "14265" }), numerosDeFin(fin({ numero_vente: "14265" }), PEC)), null, "un n° de vente ne prouve aucun envoi");
  assert.equal(numerosEnTexte(f, n), "n° de facture 5409, n° de vente 14265");
  assert.equal(numerosEnTexte(fin({ numero: "PEC-0042" }), numerosDeFin(fin({ numero: "PEC-0042" }), PEC)), "n° PEC-0042");
  assert.deepEqual(champsDeFin(f, n), [
    { cle: "numero_facture", valeur: "5409" }, { cle: "numero_vente", valeur: "14265" },
    { cle: "montant_accorde", valeur: 120.5 }, { cle: "date_validite", valeur: "2027-03-31" },
  ]);
  assert.deepEqual(champsDeFin(fin({ succes: false, numero_vente: "14265" }), numerosDeFin(fin({ numero_vente: "14265" }), PEC)), []);
  // Un montant accordé sans accord n'est pas noté
  assert.deepEqual(champsDeFin(fin({ montant_accorde: 50, statut_pec: "envoyee" }), numerosDeFin(fin(), PEC)), []);
});

test("terminer_mission : la demande de prise en charge ne reçoit que son propre numéro", () => {
  const DATE = "2027-01-05T10:00:00.000Z";
  const facture: Preuve = { type: "numero", valeur: "5409", date: DATE };
  const capture: Preuve = { type: "capture", valeur: "missions/m1.png", date: DATE };
  assert.deepEqual(preuvePourLaPec(facture, capture, null), capture);
  assert.equal(preuvePourLaPec(facture, null, null), null);
  assert.deepEqual(preuvePourLaPec({ ...facture, valeur: "PEC-0042" }, capture, "PEC-0042"), { ...facture, valeur: "PEC-0042" });
  assert.deepEqual(preuvePourLaPec(capture, null, null), capture);
  const f = fin({ numero: "5409", numero_facture: "5409", statut_pec: "accordee" });
  const avec = majPecApresMission({ typeMission: "dossier_pec_complet", fin: f, preuve: capture, gesteFait: true, prepare: false,
    actuel: { statut: "envoyee", numero_pec: null, details: {} }, missionId: "m1", maintenant: DATE, numeroPec: numerosDeFin(f, PEC).pec });
  assert.equal(avec?.colonnes.statut, "accordee");
  assert.equal(avec?.colonnes.numero_pec, undefined);
  // Sans numeroPec (appel d'avant) : `numero`, comme avant
  const ancien = majPecApresMission({ typeMission: "dossier_pec_complet", fin: fin({ numero: "PEC-0042", statut_pec: "accordee" }), preuve: capture, gesteFait: true, prepare: false,
    actuel: { statut: "envoyee", numero_pec: null, details: {} }, missionId: "m1", maintenant: DATE });
  assert.equal(ancien?.colonnes.numero_pec, "PEC-0042");
});

test("rien n'est parti (préparé sans envoyer, opération refusée) : aucun n° de PEC, de commande ou de facture n'est noté", () => {
  const COMMANDE = { missionPec: false, missionCommande: true };
  const f = fin({ numero: "PANIER-77", numero_commande: "PANIER-77", numero_vente: "14265" });
  const n = numerosDeFin(f, COMMANDE);
  assert.deepEqual(champsDeFin(f, n), [{ cle: "numero_commande", valeur: "PANIER-77" }, { cle: "numero_vente", valeur: "14265" }]);
  assert.deepEqual(champsDeFin(f, n, { rienParti: true }), [{ cle: "numero_vente", valeur: "14265" }]);
  const accord = fin({ numero_pec: "A1", statut_pec: "accordee", montant_accorde: 120 });
  assert.deepEqual(champsDeFin(accord, numerosDeFin(accord, PEC), { rienParti: true }), []);
  // Pendant la mission, avec noter_dossier
  const notes = [{ cle: "numero_commande", valeur: "PANIER-77" }, { cle: "statut_commande", valeur: "Commandée" }, { cle: "lentilles", valeur: "Lentille Exemple" }];
  assert.deepEqual(notesSiRienParti(notes, false).notes, notes);
  const r = notesSiRienParti(notes, true);
  assert.deepEqual(r.notes, [{ cle: "lentilles", valeur: "Lentille Exemple" }]);
  assert.match(r.ecartees[0], /numero_commande, statut_commande/);
});

test("compte rendu enregistré : `numero` (lu par le site pour les factures et les PEC) est celui du genre de la mission", () => {
  const FACT = { facturation: true, missionPec: false, missionCommande: false };
  // Le n° de vente rendu comme « numéro principal » ne devient jamais un n° de facture
  assert.equal(avecNumeroPourLeSite(fin({ numero: "10002", numero_vente: "10002", numero_facture: "5409" }), FACT)?.numero, "5409");
  assert.equal(avecNumeroPourLeSite(fin({ numero: null, numero_facture: "5409" }), FACT)?.numero, "5409");
  assert.equal(avecNumeroPourLeSite(fin({ numero: "10002", numero_vente: "10002" }), FACT)?.numero, null);
  assert.equal(avecNumeroPourLeSite(fin({ numero: "5409", numero_facture: "5409", numero_pec: null }), { ...PEC, facturation: false })?.numero, null);
  assert.equal(avecNumeroPourLeSite(fin({ numero: "X", numero_commande: "CMD-1" }), { facturation: false, missionPec: false, missionCommande: true })?.numero, "CMD-1");
  // Rien n'est parti : aucun numéro
  assert.equal(avecNumeroPourLeSite(fin({ numero_facture: "5409" }), { ...FACT, rienParti: true })?.numero, null);
  // Ancien compte rendu, ou autre mission : inchangé
  assert.equal(avecNumeroPourLeSite(fin({ numero: "PEC-0042" }), { ...PEC, facturation: false })?.numero, "PEC-0042");
  assert.equal(avecNumeroPourLeSite(fin({ numero: "Z", numero_vente: "1" }), { facturation: false, missionPec: false, missionCommande: false })?.numero, "Z");
});

test("note de la conversation : une valeur remplacée est citée", () => {
  const liste = CHAMPS_DEPART;
  assert.equal(noteConversation([
    { cle: "reste_a_charge", nom: "Reste à charge", avant: "120", apres: "0" },
    { cle: "numero_vente", nom: "N° de vente du logiciel", avant: "", apres: "14265" },
  ], liste, "dans le logiciel")?.replace(/[\u00a0\u202f]/g, " "), "Miya a noté : Reste à charge 0,00 € (avant : 120,00 €), N° de vente du logiciel 14265 (lu dans le logiciel).");
});
