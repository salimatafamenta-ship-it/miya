// « Arrête la mission du robot » dans la conversation d'un dossier : même pause que le bouton de la page de la mission
// (lib/mission-pause-serveur.ts). Base fictive en mémoire ; titres inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { messagePause, mettreEnPauseMission, PAUSABLES } from "../lib/mission-pause-serveur";
import { estEnPause, STATUT_EN_PAUSE } from "../lib/mission-pause";

type Appel = { table: string; op: string; valeur?: unknown; filtres: [string, unknown][] };
function fauxClient(o: { mission?: Record<string, unknown> | null; majAcceptee?: boolean; erreurCommande?: boolean } = {}) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => {
      appels.push(a);
      if (a.op === "update") return Promise.resolve({ data: o.majAcceptee ? [{ id: "m1" }] : [], error: o.majAcceptee ? null : { message: "statut refusé" } });
      if (a.op === "insert") return Promise.resolve({ data: null, error: o.erreurCommande ? { message: "panne" } : null });
      return Promise.resolve({ data: o.mission ?? null, error: null });
    };
    const q: Record<string, unknown> = {
      select: () => q, update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; }, insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return fin(); },
      eq: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; },
      maybeSingle: fin, then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[1];

test("pause : une mission qui attend encore le robot passe « en pause » tout de suite, dans ce magasin seulement", async () => {
  assert.deepEqual(PAUSABLES, ["en_attente", "en_cours", "prise_en_main"]);
  const { db, appels } = fauxClient({ mission: { donnees: { numero: "F-1" }, resultat: null }, majAcceptee: true });
  assert.equal(await mettreEnPauseMission(db, "o1", { id: "m1", statut: "en_attente" }), "pause");
  const maj = appels.find((a) => a.op === "update")!;
  const v = maj.valeur as { statut: string; donnees: Record<string, unknown>; resultat: Record<string, unknown> };
  assert.equal(v.statut, STATUT_EN_PAUSE);
  assert.equal(v.donnees.numero, "F-1", "les données de la mission sont gardées");
  assert.equal(v.donnees.pause_par, "page");
  assert.equal(estEnPause({ statut: v.statut, resultat: v.resultat, donnees: v.donnees }), true);
  assert.equal(filtre(maj, "owner_id"), "o1");
  assert.equal(filtre(maj, "statut"), "en_attente", "seulement si elle n'est pas partie entre-temps");
  assert.ok(!appels.some((a) => a.op === "insert"));
});

test("pause : une mission en cours reçoit la commande « pause » (le robot s'arrête au prochain geste)", async () => {
  for (const statut of ["en_cours", "prise_en_main"]) {
    const { db, appels } = fauxClient();
    assert.equal(await mettreEnPauseMission(db, "o1", { id: "m1", statut }), "demandee", statut);
    const commande = appels.find((a) => a.op === "insert")!;
    assert.equal(commande.table, "commandes_mission");
    assert.deepEqual(commande.valeur, { mission_id: "m1", type: "pause", donnees: {} });
    assert.ok(!appels.some((a) => a.op === "update"), "le statut n'est pas changé par le site");
  }
  // Base d'avant la migration « en_pause » (ou robot qui vient de la prendre) : la commande est laissée au robot
  const { db, appels } = fauxClient({ mission: { donnees: {}, resultat: {} }, majAcceptee: false });
  assert.equal(await mettreEnPauseMission(db, "o1", { id: "m1", statut: "en_attente" }), "demandee");
  assert.ok(appels.some((a) => a.op === "insert" && a.table === "commandes_mission"));
});

test("pause : rien n'est fait pour une mission arrêtée, terminée ou déjà en pause", async () => {
  for (const statut of ["terminee", "echec", "annulee", "besoin_humain", STATUT_EN_PAUSE, "a_valider"]) {
    const { db, appels } = fauxClient();
    assert.equal(await mettreEnPauseMission(db, "o1", { id: "m1", statut }), "impossible", statut);
    assert.equal(appels.length, 0, statut);
  }
  const { db } = fauxClient({ erreurCommande: true });
  assert.equal(await mettreEnPauseMission(db, "o1", { id: "m1", statut: "en_cours" }), "impossible");
});

test("pause : la phrase dit que l'étape du dossier ne change pas, et comment reprendre", () => {
  assert.match(messagePause("Facturer et télétransmettre", "demandee"), /^Je mets en pause « Facturer et télétransmettre » : Miya s'arrête au prochain geste et garde ce qui est déjà fait\. L'étape du dossier ne change pas\./);
  assert.match(messagePause("Demande de prise en charge", "pause"), /est en pause : elle n'avait pas commencé\. L'étape du dossier ne change pas\. Pour la relancer : « Reprendre »/);
  assert.match(messagePause("", "impossible"), /^Je n'ai pas pu mettre en pause « la mission »/);
});
