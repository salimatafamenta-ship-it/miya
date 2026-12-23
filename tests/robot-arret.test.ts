// Arrêt et pause d'une mission au prochain geste sûr (lib/robot-arret.ts) — `npm test`. Aucun appel réel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  aRelancerParLePoste, arretAForcer, DELAI_ARRET_MS, donneesSansPause, ecrireMiseDeCote, estRefusDuStatut, JOURNAL_ARRET, miseDeCote,
  motifArret, RAISON_ARRET_A_VERIFIER, RAISON_PAUSE_REPLI, relancerPausesDuPoste, repliSansEnPause, repriseDepuisLaMission, STATUT_EN_PAUSE,
} from "../lib/robot-arret";
import { controleReprise, memoriserReprise } from "../lib/ia/reprise";
import { creerControleDesktop } from "../worker/controle-desktop";

const reprise = memoriserReprise("Robot redémarré", {
  journal: [{ t: "2027-01-19T10:00:00.000Z", texte: "Ouvre Almerys" }], telecharges: [], consignes: [], sensibles: [], tours: 3,
});

test("motifArret : la pause demandée sur la page l'emporte, puis l'arrêt du robot, puis la pause du poste", () => {
  assert.equal(motifArret("stop", true), "pause");
  assert.equal(motifArret("pause", true), "pause");
  assert.equal(motifArret(null, true), "pause");
  assert.equal(motifArret("stop", false), "redemarrage");
  assert.equal(motifArret("pause", false), "pause_poste");
  assert.equal(motifArret(undefined, false), null);
});

test("Redémarrer : la mission retourne dans la file avec ce qui est déjà fait, et repart d'elle-même", () => {
  const maj = miseDeCote("redemarrage", { vente: { x: 1 }, pause_par: "page", pause_le: "avant" }, reprise, "2027-01-19T10:05:00.000Z", { tours: 3 });
  assert.equal(maj.statut, "en_attente");
  assert.deepEqual(maj.donnees, { vente: { x: 1 }, reprise });
  assert.equal(maj.resultat.raison, "Robot redémarré : Miya reprendra cette mission où elle en était.");
  assert.deepEqual(maj.resultat.mesures, { tours: 3 });
});

test("Mettre en pause : « en_pause », noté par la page ou par le poste, données gardées", () => {
  const page = miseDeCote("pause", { vente: { x: 1 } }, reprise, "2027-01-19T10:05:00.000Z");
  assert.equal(page.statut, STATUT_EN_PAUSE);
  assert.deepEqual(page.donnees, { vente: { x: 1 }, reprise, pause_par: "page", pause_le: "2027-01-19T10:05:00.000Z" });
  assert.deepEqual(page.resultat, { raison: "Mise en pause par vous : Miya reprendra d'ici.", pause: "page" });
  const poste = miseDeCote("pause_poste", {}, reprise, "2027-01-19T10:05:00.000Z");
  assert.equal(poste.donnees.pause_par, "poste");
  assert.equal(poste.resultat.pause, "poste");
  assert.equal(JOURNAL_ARRET.pause_poste, JOURNAL_ARRET.pause);
});

test("avant la migration, une pause refusée par la base se replie sur « besoin_humain », reprenable, rien perdu", () => {
  const poste = miseDeCote("pause_poste", { vente: 1 }, reprise, "2027-01-19T10:05:00.000Z");
  const repli = repliSansEnPause(poste);
  assert.equal(repli.statut, "besoin_humain");
  assert.equal(repli.resultat.raison, RAISON_PAUSE_REPLI);
  assert.equal(repli.resultat.pause, "poste");
  assert.deepEqual(repli.donnees, poste.donnees);
  // Le redémarrage n'a pas besoin de repli
  const redemarrage = miseDeCote("redemarrage", {}, reprise, "x");
  assert.equal(repliSansEnPause(redemarrage), redemarrage);
  // Seul le refus de la contrainte des statuts déclenche le repli
  assert.equal(estRefusDuStatut({ code: "23514", message: "new row violates check constraint" }), true);
  assert.equal(estRefusDuStatut({ message: 'violates check constraint "missions_statut_check"' }), true);
  assert.equal(estRefusDuStatut({ code: "42501", message: "permission denied" }), false);
  assert.equal(estRefusDuStatut(null), false);
});

test("seules les missions mises en pause par le poste repartent quand le poste reprend", () => {
  assert.equal(aRelancerParLePoste({ statut: STATUT_EN_PAUSE, donnees: { pause_par: "poste" }, resultat: {} }), true);
  assert.equal(aRelancerParLePoste({ statut: STATUT_EN_PAUSE, donnees: { pause_par: "page" }, resultat: {} }), false);
  assert.equal(aRelancerParLePoste({ statut: "besoin_humain", donnees: { pause_par: "poste" }, resultat: { pause: "poste", raison: RAISON_PAUSE_REPLI } }), true);
  // Repli dont la raison a changé (interruption après une reprise, marque restée) : elle attend l'opticien
  assert.equal(aRelancerParLePoste({ statut: "besoin_humain", donnees: { pause_par: "poste" }, resultat: { pause: "poste", raison: "Mission interrompue : vérifiez" } }), false);
  // « C'est réglé » : jamais relancée d'elle-même
  assert.equal(aRelancerParLePoste({ statut: STATUT_EN_PAUSE, donnees: { pause_par: "poste", reglee: { par: "opticien", le: "2027-01-19T11:00:00.000Z" } }, resultat: {} }), false);
  // Arrêtée depuis pour une autre raison (son résultat a changé) : elle attend l'opticien
  assert.equal(aRelancerParLePoste({ statut: "besoin_humain", donnees: { pause_par: "poste" }, resultat: { raison: "Vérifiez" } }), false);
  assert.equal(aRelancerParLePoste({ statut: "en_cours", donnees: { pause_par: "poste" }, resultat: null }), false);
  assert.equal(aRelancerParLePoste({ statut: STATUT_EN_PAUSE, donnees: null, resultat: null }), false);
  assert.deepEqual(donneesSansPause({ pause_par: "poste", pause_le: "x", reprise }), { reprise });
});

test("deux postes dans le magasin : seul le poste qui a mis la mission en pause la relance", () => {
  const maj = miseDeCote("pause_poste", { vente: 1 }, reprise, "t", undefined, "poste-1");
  assert.equal(maj.donnees.pause_poste, "poste-1");
  const mission = { statut: STATUT_EN_PAUSE, donnees: maj.donnees, resultat: maj.resultat };
  assert.equal(aRelancerParLePoste(mission, "poste-1"), true);
  assert.equal(aRelancerParLePoste(mission, "poste-2"), false);
  // Mise en pause avant cette règle (aucun poste noté) : relancée comme avant
  assert.equal(aRelancerParLePoste({ ...mission, donnees: { pause_par: "poste" } }, "poste-2"), true);
  // Pause de la page : aucun poste noté ; la marque entière est retirée à la relance
  assert.equal(miseDeCote("pause", {}, reprise, "t", undefined, "poste-1").donnees.pause_poste, undefined);
  assert.deepEqual(donneesSansPause(maj.donnees), { vente: 1, reprise });
});

test("arrêt juste après un geste qui engage : la mission attend la vérification, elle ne retourne pas dans la file", () => {
  const aVerifier = { ...reprise, attente_verification: true };
  const maj = miseDeCote("redemarrage", { vente: 1, pause_par: "poste" }, aVerifier, "t");
  // La base refuse « en_attente » tant que la vérification n'est pas faite (robot_garder_demarrage)
  assert.equal(maj.statut, "besoin_humain");
  assert.equal(maj.resultat.raison, RAISON_ARRET_A_VERIFIER);
  assert.deepEqual(maj.donnees, { vente: 1, reprise: aVerifier });
  assert.equal(miseDeCote("redemarrage", {}, { ...aVerifier, verifiee: true }, "t").statut, "en_attente");
  // Une pause garde « en_pause » (permis par la base même avec une vérification à faire)
  assert.equal(miseDeCote("pause", {}, aVerifier, "t").statut, STATUT_EN_PAUSE);
});

test("l'arrêt est fait depuis l'extérieur 30 s après la demande, jamais pour une pause", () => {
  assert.equal(arretAForcer({ action: "stop", depuis: 0 }, DELAI_ARRET_MS - 1), false);
  assert.equal(arretAForcer({ action: "stop", depuis: 0 }, DELAI_ARRET_MS), true);
  assert.equal(arretAForcer({ action: "pause", depuis: 0 }, DELAI_ARRET_MS * 10), false);
  assert.equal(arretAForcer(null, DELAI_ARRET_MS), false);
});

test("arrêt depuis l'extérieur sans état en mémoire : un geste qui engage fait pendant cette exécution impose une vérification", () => {
  const debut = "2027-01-19T10:00:00.000Z";
  const mission = (gestes: unknown[]) => ({
    journal: [{ t: "2027-01-19T10:01:00.000Z", texte: "Ouvre Almerys" }],
    donnees: { reprise: { ...reprise, tours: 4, consignes: ["Appeler M. X"] }, gestes_faits: gestes },
  });
  const sansGeste = repriseDepuisLaMission("Robot redémarré", mission([{ t: "2027-01-19T09:00:00.000Z", operations: ["auto.pec"], libelle: "Envoyer", site: "Almerys" }]), debut);
  assert.equal(sansGeste.attente_verification, undefined);
  assert.equal(sansGeste.tours, 4);
  assert.deepEqual(sansGeste.consignes, ["Appeler M. X"]);
  assert.equal(sansGeste.journal.length, 1);
  const avecGeste = repriseDepuisLaMission("Robot redémarré", mission([{ t: "2027-01-19T10:02:00.000Z", operations: ["auto.pec"], libelle: "Envoyer", site: "Almerys" }]), debut);
  assert.equal(avecGeste.attente_verification, true);
  assert.equal(avecGeste.gestes?.length, 1);
  // À la reprise, le code bloque l'IA tant que l'opticien n'a pas vérifié
  assert.equal(controleReprise(avecGeste, { pecAvecDocument: false, pecDejaTraitee: false }).bloquer, true);
  assert.equal(controleReprise(sansGeste, { pecAvecDocument: false, pecDejaTraitee: false }).bloquer, false);
  // Mission sans données lisibles : une reprise vide, jamais d'erreur
  assert.deepEqual(repriseDepuisLaMission("Robot redémarré", { donnees: null, journal: null }, debut).journal, []);
});

// ---------------------------------------------------------------- Écriture en base, avec un faux client

type Appel = { table: string; op: "select" | "update"; filtres: [string, unknown][]; valeur?: unknown };
/** Faux client : une table « missions » en mémoire, la contrainte des statuts d'avant ou d'après la migration. */
function fausseBase(lignes: Record<string, unknown>[], { enPauseAccepte }: { enPauseAccepte: boolean }) {
  const appels: Appel[] = [];
  const correspond = (l: Record<string, unknown>, filtres: [string, unknown][]) => filtres.every(([k, v]) => {
    const val = k === "donnees->>pause_par" ? (l.donnees as Record<string, unknown> | null)?.pause_par : l[k];
    return Array.isArray(v) ? v.includes(val) : val === v;
  });
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => {
      appels.push(a);
      const choisies = lignes.filter((l) => correspond(l, a.filtres));
      if (a.op === "select") return Promise.resolve({ data: choisies.map((l) => ({ ...l })), error: null });
      const v = a.valeur as Record<string, unknown>;
      if (v.statut === STATUT_EN_PAUSE && !enPauseAccepte) {
        return Promise.resolve({ data: null, error: { code: "23514", message: 'new row for relation "missions" violates check constraint "missions_statut_check"' } });
      }
      for (const l of choisies) Object.assign(l, v);
      return Promise.resolve({ data: choisies.map((l) => ({ id: l.id })), error: null });
    };
    const q: Record<string, unknown> = {
      select: () => q, update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; }, in: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; },
      limit: () => q, then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}

test("mise de côté en base : seulement une mission en travail du magasin ; « en_pause » refusé avant la migration → repli", async () => {
  const mission = { id: "m1", owner_id: "o1", statut: "en_cours", donnees: { vente: 1 }, resultat: null };
  const autre = { id: "m1", owner_id: "o2", statut: "en_cours", donnees: {}, resultat: null };
  const maj = miseDeCote("pause", mission.donnees, reprise, "2027-01-19T10:05:00.000Z");
  // Avant la migration : repli sur « besoin_humain », reprise et marque de pause gardées
  const avant = fausseBase([mission, autre], { enPauseAccepte: false });
  assert.equal(await ecrireMiseDeCote(avant.db, mission, maj, [{ t: "x", texte: JOURNAL_ARRET.pause }], "o1/missions/m1.jpg", "2027-01-19T10:05:00.000Z"), "besoin_humain");
  assert.equal(mission.statut, "besoin_humain");
  assert.equal((mission.resultat as unknown as Record<string, unknown>).raison, RAISON_PAUSE_REPLI);
  assert.deepEqual((mission.donnees as Record<string, unknown>).reprise, reprise);
  assert.equal((mission.donnees as Record<string, unknown>).pause_par, "page");
  // Jamais la mission d'un autre magasin
  assert.equal(autre.statut, "en_cours");
  for (const a of avant.appels) assert.deepEqual(a.filtres.find(([k]) => k === "owner_id"), ["owner_id", "o1"]);
  // Après la migration : « en_pause »
  const m2 = { id: "m2", owner_id: "o1", statut: "prise_en_main", donnees: {}, resultat: null };
  const apres = fausseBase([m2], { enPauseAccepte: true });
  assert.equal(await ecrireMiseDeCote(apres.db, m2, miseDeCote("pause_poste", {}, reprise, "t"), [], null, "t"), STATUT_EN_PAUSE);
  assert.equal(m2.statut, STATUT_EN_PAUSE);
  // Arrêtée par l'opticien entre-temps : rien n'est écrit
  const m3 = { id: "m3", owner_id: "o1", statut: "annulee", donnees: {}, resultat: null };
  assert.equal(await ecrireMiseDeCote(fausseBase([m3], { enPauseAccepte: true }).db, m3, miseDeCote("redemarrage", {}, reprise, "t"), [], null, "t"), null);
  assert.equal(m3.statut, "annulee");
});

test("séquence Miya Desktop : « Mettre en pause » pendant une mission, puis « Reprendre » relance la mission là où elle en était", async () => {
  const repertoire = await mkdtemp(join(tmpdir(), "miya-controle-"));
  const controle = creerControleDesktop({ repertoire, version: "essai" });
  const commande = async (action: string) => {
    const id = randomUUID();
    await writeFile(join(repertoire, "command.json"), JSON.stringify({ id, pid: process.pid, action }));
    return id;
  };
  const mission = { id: "m1", owner_id: "o1", statut: "en_cours", donnees: { vente: 1 } as Record<string, unknown>, resultat: null as unknown };
  const pageSeule = { id: "m2", owner_id: "o1", statut: STATUT_EN_PAUSE, donnees: { pause_par: "page" }, resultat: { pause: "page" } };
  const { db } = fausseBase([mission, pageSeule], { enPauseAccepte: false });
  try {
    await controle.occuper(randomUUID());
    const pause = await commande("pause");
    await controle.actualiser(); // la lecture faite toutes les 3 s pendant la mission
    // Geste sûr suivant : la mission est mise de côté (repli avant la migration)
    const motif = motifArret(controle.demande()?.action, false);
    assert.equal(motif, "pause_poste");
    assert.equal(await ecrireMiseDeCote(db, mission, miseDeCote(motif!, mission.donnees, reprise, "t1"), [], null, "t1"), "besoin_humain");
    // Mission libérée : la pause du poste est accusée, le robot ne prend plus de mission
    await controle.liberer();
    assert.equal(await controle.actualiser(), "pause");
    assert.equal(JSON.parse(await readFile(join(repertoire, "state.json"), "utf8")).ack, pause);
    // « Reprendre » : le robot redevient disponible et relance la mission mise en pause par le poste, pas celle de la page
    await commande("resume");
    assert.equal(await controle.actualiser(), "disponible");
    assert.deepEqual(await relancerPausesDuPoste(db, "o1", "t2"), ["m1"]);
    assert.equal(mission.statut, "en_attente");
    assert.deepEqual(mission.donnees, { vente: 1, reprise });
    assert.equal((mission.resultat as Record<string, unknown>).pause, undefined);
    assert.equal(pageSeule.statut, STATUT_EN_PAUSE);
  } finally { await controle.liberer(); await rm(repertoire, { recursive: true, force: true }); }
});

test("relance des pauses du poste : une mission réglée (« C'est réglé », ou dossier classé depuis) ne repart pas", async () => {
  const ecrites: string[] = [];
  const missions = [
    { id: "m1", type: "demande_pec", titre: "PEC", statut: STATUT_EN_PAUSE, dossier_id: "d1", donnees: { pause_par: "poste" }, resultat: { pause: "poste" } },
    { id: "m2", type: "demande_pec", titre: "PEC", statut: STATUT_EN_PAUSE, dossier_id: "d2", donnees: { pause_par: "poste" }, resultat: { pause: "poste" } },
    { id: "m3", type: "demande_pec", titre: "PEC", statut: STATUT_EN_PAUSE, dossier_id: null, donnees: { pause_par: "poste", reglee: { par: "opticien", le: "t" } }, resultat: {} },
  ];
  const dossiers = [{ id: "d1", etape: "clos" }, { id: "d2", etape: "devis" }];
  const base = (panne: boolean) => ({
    from: (table: string) => {
      let maj: Record<string, unknown> | null = null;
      let id = "";
      const q: Record<string, unknown> = {
        select: () => q, eq: (k: string, v: unknown) => { if (k === "id") id = String(v); return q; }, in: () => q, limit: () => q,
        update: (v: Record<string, unknown>) => { maj = v; return q; },
        then: (ok: (v: unknown) => unknown) => {
          if (maj) { ecrites.push(id); return Promise.resolve({ data: [{ id }], error: null }).then(ok); }
          if (table === "dossiers") return Promise.resolve(panne ? { data: null, error: { message: "panne" } } : { data: dossiers, error: null }).then(ok);
          return Promise.resolve({ data: table === "missions" ? missions.map((m) => ({ ...m })) : [], error: null }).then(ok);
        },
      };
      return q;
    },
  }) as unknown as SupabaseClient;
  assert.deepEqual(await relancerPausesDuPoste(base(false), "o1", "t2"), ["m2"]);
  assert.deepEqual(ecrites, ["m2"]);
  // Lecture du dossier impossible : rien ne repart d'office (« Reprendre » reste possible)
  ecrites.length = 0;
  assert.deepEqual(await relancerPausesDuPoste(base(true), "o1", "t2"), []);
  assert.deepEqual(ecrites, []);
});
