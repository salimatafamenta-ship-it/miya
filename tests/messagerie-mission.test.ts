// La messagerie du magasin donnée aux missions de facturation (lib/messagerie-mission.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { autresAvecMessagerie, avecMessagerie } from "../lib/messagerie-mission";
import { PARCOURS } from "../lib/departs";

const acces = [
  { id: "gmail", type: "email", owner_id: "o1" },
  { id: "myeasy", type: "logiciel", owner_id: "o1" },
  { id: "gmail-autre", type: "email", owner_id: "o2" },
];

test("messagerie : ajoutée sans doublon, jamais celle d'un autre magasin, rien si « Je m'en occupe »", () => {
  assert.deepEqual(avecMessagerie({ autres: [], principal: "myeasy", acces, ownerId: "o1", decision: "seule" }), ["gmail"]);
  assert.deepEqual(avecMessagerie({ autres: ["almerys"], principal: "myeasy", acces, ownerId: "o1", decision: "valider" }), ["almerys", "gmail"]);
  // Déjà présente (le robot l'a ajoutée de son côté) : rien ne change
  assert.deepEqual(avecMessagerie({ autres: ["gmail", "almerys"], principal: "myeasy", acces, ownerId: "o1", decision: "seule" }), ["gmail", "almerys"]);
  // Accès principal de la mission : pas répété
  assert.deepEqual(avecMessagerie({ autres: [], principal: "gmail", acces, ownerId: "o1", decision: "seule" }), []);
  // « Je m'en occupe » pour l'envoi des factures : la liste reste telle quelle
  assert.deepEqual(avecMessagerie({ autres: ["almerys"], principal: "myeasy", acces, ownerId: "o1", decision: "jamais" }), ["almerys"]);
  // Le magasin o2 ne reçoit que sa propre messagerie
  assert.deepEqual(avecMessagerie({ autres: [], principal: null, acces, ownerId: "o2", decision: "seule" }), ["gmail-autre"]);
});

function base(o: { parametres?: unknown; acces?: unknown[] } = {}) {
  const lectures: { table: string; filtres: [string, unknown][] }[] = [];
  const from = (table: string) => {
    const l = { table, filtres: [] as [string, unknown][] };
    const fin = () => {
      lectures.push(l);
      if (table === "magasins") return Promise.resolve({ data: { autonomie: null, parametres: o.parametres ?? null }, error: null });
      return Promise.resolve({ data: o.acces ?? acces.filter((a) => l.filtres.every(([k, v]) => (a as Record<string, unknown>)[k] === v)), error: null });
    };
    const q: Record<string, unknown> = {
      select: () => q, eq: (k: string, v: unknown) => { l.filtres.push([k, v]); return q; },
      maybeSingle: fin, then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, lectures };
}
const facturation = { type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", donnees: { savoir_faire_id: PARCOURS.facturer, vente: { choix: "facturer" } } };

test("messagerie : seulement pour une mission de facturation, accès lus dans le magasin de la mission", async () => {
  const ok = base();
  assert.deepEqual(await autresAvecMessagerie(ok.db, "o1", facturation, { autres: [], principal: "myeasy" }), ["gmail"]);
  const lecture = ok.lectures.find((l) => l.table === "acces")!;
  assert.deepEqual(lecture.filtres, [["owner_id", "o1"], ["type", "email"]]);
  // Même si la base rendait l'accès d'un autre magasin, il n'est pas pris
  const fuite = base({ acces: [{ id: "gmail-autre", type: "email", owner_id: "o2" }] });
  assert.deepEqual(await autresAvecMessagerie(fuite.db, "o1", facturation, { autres: [], principal: "myeasy" }), []);
  // Une mission qui ne facture pas : aucune lecture, rien d'ajouté
  const autre = base();
  assert.deepEqual(await autresAvecMessagerie(autre.db, "o1", { type: "envoyer_pec", titre: "Demande de prise en charge" }, { autres: ["x"], principal: "myeasy" }), ["x"]);
  assert.equal(autre.lectures.length, 0);
  // Le magasin a répondu « Je m'en occupe » pour l'envoi des factures : rien d'ajouté, les accès ne sont pas lus
  const { AUTONOMIE } = await import("../lib/inscription");
  const jamaisVrai = base({ parametres: { connaissances: { "auto.envoi_facture": { valeur: AUTONOMIE[2].valeur } } } });
  assert.deepEqual(await autresAvecMessagerie(jamaisVrai.db, "o1", facturation, { autres: [], principal: "myeasy" }), []);
  assert.ok(!jamaisVrai.lectures.some((l) => l.table === "acces"));
  // Réglages donnés par l'appelant (création de la mission) : pas de seconde lecture du magasin
  const donnes = base();
  assert.deepEqual(await autresAvecMessagerie(donnes.db, "o1", facturation, { autres: [], principal: "myeasy", magasin: { parametres: null, autonomie: null } }), ["gmail"]);
  assert.ok(!donnes.lectures.some((l) => l.table === "magasins"));
});

test("messagerie : rien pour « Préparer sans envoyer » ni si la vente dit « Je m'en occupe » pour l'envoi de la facture", async () => {
  const { MODE_SANS_ENVOI } = await import("../lib/vente");
  const sansEnvoi = base();
  const preparer = { ...facturation, donnees: { ...facturation.donnees, vente: { choix: "facturer", mode: MODE_SANS_ENVOI } } };
  assert.deepEqual(await autresAvecMessagerie(sansEnvoi.db, "o1", preparer, { autres: ["almerys"], principal: "myeasy" }), ["almerys"]);
  assert.equal(sansEnvoi.lectures.length, 0);
  const drapeau = base();
  assert.deepEqual(await autresAvecMessagerie(drapeau.db, "o1", { ...facturation, donnees: { ...facturation.donnees, sans_envoi: true } }, { autres: [], principal: "myeasy" }), []);
  // Le magasin permet l'envoi, mais pour cette vente l'opticien s'en occupe : la vente, plus prudente, l'emporte
  const vente = base();
  const jeMenOccupe = { ...facturation, donnees: { ...facturation.donnees, vente: { choix: "facturer", autorisations: [{ operation: "auto.envoi_facture", decision: "jamais" }] } } };
  assert.deepEqual(await autresAvecMessagerie(vente.db, "o1", jeMenOccupe, { autres: [], principal: "myeasy" }), []);
  // Une vente qui permet l'envoi garde la messagerie
  const permis = base();
  const seule = { ...facturation, donnees: { ...facturation.donnees, vente: { choix: "facturer", autorisations: [{ operation: "auto.envoi_facture", decision: "seule" }] } } };
  assert.deepEqual(await autresAvecMessagerie(permis.db, "o1", seule, { autres: [], principal: "myeasy" }), ["gmail"]);
});
