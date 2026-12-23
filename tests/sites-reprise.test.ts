// Toutes les reprises reçoivent les sites à jour de leur tâche (lib/sites-reprise.ts), comme relancerMission :
// départ d'une mission prévue, relance d'une étape du parcours, « C'est bon, envoyer » après une préparation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { changementDeSites, sitesAJourALaReprise } from "../lib/sites-reprise";

const db = {} as SupabaseClient;

test("la colonne n'est écrite que si les sites ont changé", () => {
  assert.deepEqual(changementDeSites(["a1"], ["a1"]), {});
  assert.deepEqual(changementDeSites([], []), {});
  assert.deepEqual(changementDeSites(["a1"], ["a1", "a2"]), { autres_acces_ids: ["a1", "a2"] });
  assert.deepEqual(changementDeSites([], ["m1"]), { autres_acces_ids: ["m1"] });
});

test("les sites sont relus pour ce magasin, avec ceux que la mission avait ; une erreur ne change rien", async () => {
  const appels: unknown[] = [];
  const calcul = async (_db: SupabaseClient, ownerId: string, m: Record<string, unknown>) => {
    appels.push({ ownerId, ...m });
    return [...(m.autres_acces_ids as string[]), "site-ajoute"];
  };
  const r = await sitesAJourALaReprise(db, "o1", {
    type: "executer_savoir_faire", titre: "Dossier · Commander les verres", donnees: { savoir_faire_id: "sf1" },
    dossier_id: "d1", acces_id: "principal", autres_acces_ids: ["a1"],
  }, calcul);
  assert.deepEqual(r, { autres_acces_ids: ["a1", "site-ajoute"] });
  assert.deepEqual(appels, [{
    ownerId: "o1", type: "executer_savoir_faire", titre: "Dossier · Commander les verres", donnees: { savoir_faire_id: "sf1" },
    dossier_id: "d1", acces_id: "principal", autres_acces_ids: ["a1"],
  }]);
  // Colonne vide ou absente : la mission n'avait aucun site en plus
  assert.deepEqual(await sitesAJourALaReprise(db, "o1", { autres_acces_ids: null }, async () => []), {});
  assert.deepEqual(await sitesAJourALaReprise(db, "o1", {}, async () => ["m1"]), { autres_acces_ids: ["m1"] });
  // Lecture impossible : les sites restent tels quels, la reprise n'est pas bloquée
  assert.deepEqual(await sitesAJourALaReprise(db, "o1", { autres_acces_ids: ["a1"] }, async () => { throw new Error("hors ligne"); }), {});
});

const source = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("branchement : les trois chemins de reprise écrivent les sites dans la même mise à jour", () => {
  const tache = source("lib/tache-serveur.ts");
  const demarrer = tache.slice(tache.indexOf("export async function demarrerPrevue"), tache.indexOf("export async function lancerMissionsPrevues"));
  assert.match(demarrer, /sitesAJourALaReprise\(db, m\.owner_id/);
  assert.match(demarrer, /\.update\(\{\n\s+statut: valider \? "a_valider" : "en_attente", donnees, [^\n]*\.\.\.sites,/);
  // Sites absents de l'appel : relus pour ce magasin seulement
  assert.match(demarrer, /select\("type, titre, acces_id, autres_acces_ids"\)\.eq\("id", m\.id\)\.eq\("owner_id", m\.owner_id\)/);
  const prevues = tache.slice(tache.indexOf("export async function lancerMissionsPrevues"));
  assert.match(prevues, /acces_id, autres_acces_ids"\)/);
  assert.match(prevues, /autres_acces_ids: m\.autres_acces_ids \?\? \[\]/);

  const processus = source("app/espace/dossiers/[id]/processus-actions.ts");
  const etape = processus.slice(processus.indexOf("async function lancerEtapeOrdinaire"), processus.indexOf("export async function demarrerPoints"));
  assert.match(etape, /select\("instructions, type, titre, donnees, dossier_id, acces_id, autres_acces_ids"\)/);
  assert.match(etape, /sitesAJourALaReprise\(supabase, ownerId,/);
  assert.match(etape, /\.\.\.\(donnees \? \{ donnees \} : \{\}\), \.\.\.sites,/);

  const envoi = source("lib/envoi-apres-preparation.ts");
  assert.match(envoi, /const COLONNES = "[^"]*acces_id, autres_acces_ids"/);
  const accorder = envoi.slice(envoi.indexOf("export async function accorderEnvoi"));
  assert.match(accorder, /sitesAJourALaReprise\(db, ownerId,/);
  assert.match(accorder, /\.\.\.\(pieces \? \{ document_ids: pieces \} : \{\}\), \.\.\.sites,/);
});
