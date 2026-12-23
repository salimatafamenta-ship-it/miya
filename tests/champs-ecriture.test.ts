// Écrire dans les champs du dossier après une lecture (assistant sur un document, message de l'opticien) sans jamais
// perdre ce qui a été écrit entre-temps (lib/champs-ecriture.ts). Faux client, données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHAMPS_DEPART, saisieEnPlace, saisieOpticien } from "../lib/champs-dossier";
import { champsAppris } from "../lib/champs-appris";
import { ESSAIS_ECRITURE, ecrireSurChampsRelus } from "../lib/champs-ecriture";

type Appel = { table: string; op: "select" | "update"; filtres: [string, unknown][]; valeur?: unknown };
/** Un faux dossier en base : chaque écriture qui passe change `updated_at` ; `avantEcriture` simule une autre écriture. */
function fausseBase(dossier: { champs: unknown; updated_at: string }, avantEcriture: (n: number) => void = () => {}, erreur = false) {
  const appels: Appel[] = [];
  let ecritures = 0;
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => {
      appels.push(a);
      if (a.op === "select") return Promise.resolve({ data: { champs: dossier.champs, updated_at: dossier.updated_at }, error: null });
      if (erreur) return Promise.resolve({ data: null, error: { message: "panne" } });
      avantEcriture(++ecritures);
      const lu = a.filtres.find(([k]) => k === "updated_at")?.[1];
      if (lu !== dossier.updated_at) return Promise.resolve({ data: [], error: null });
      const v = a.valeur as { champs?: unknown; updated_at: string };
      if (v.champs !== undefined) dossier.champs = v.champs;
      dossier.updated_at = `${v.updated_at}#${ecritures}`;
      return Promise.resolve({ data: [{ id: "d1" }], error: null });
    };
    const q: Record<string, unknown> = {
      select: () => q, update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; }, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels, dossier };
}
const filtre = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[1];
const lecture = (valeur: string) => (champs: unknown) => {
  const r = champsAppris(champs, CHAMPS_DEPART, [{ champ: "montant_total", valeur }], "dans le document", { quand: new Date("2027-01-05T10:05:00.000Z") });
  return { maj: Object.keys(r.ecrire).length ? { champs: r.champs } : null, resultat: r.notes };
};

test("assistant : l'opticien enregistre pendant la lecture du document, sa saisie et sa marque ne sont pas perdues", async () => {
  // Le Total est à 320 (lu par Miya) ; un assistant lit un document qui donne le n° de vente ; pendant ce temps
  // l'opticien corrige le Total en 310 (la case montrait 320) : son enregistrement passe juste avant l'écriture
  const base = fausseBase({ champs: { montant_total: "320" }, updated_at: "t0" }, (n) => {
    if (n === 1) {
      base.dossier.champs = { montant_total: "310", saisies_opticien: { montant_total: { le: "2027-01-05T10:01:00.000Z", valeur: "310", refusees: ["320"] } } };
      base.dossier.updated_at = "t-opticien";
    }
  });
  const venteLue = (champs: unknown) => {
    const r = champsAppris(champs, CHAMPS_DEPART, [{ champ: "numero_vente", valeur: "10001" }], "dans le document", { quand: new Date("2027-01-05T10:05:00.000Z") });
    return { maj: Object.keys(r.ecrire).length ? { champs: r.champs } : null, resultat: r.notes };
  };
  const r = await ecrireSurChampsRelus(base.db, "o1", "d1", venteLue);
  assert.deepEqual(r, { ok: true, ecrit: true, resultat: [] });
  // Premier essai refusé (le dossier avait bougé), second essai calculé sur les champs relus : rien n'est perdu
  const champs = base.dossier.champs as Record<string, unknown>;
  assert.equal(champs.numero_vente, "10001");
  assert.equal(champs.montant_total, "310");
  assert.ok(saisieEnPlace(champs, "montant_total"));
  assert.deepEqual(saisieOpticien(champs, "montant_total")?.refusees, ["320"]);
  // Écrit dans le magasin seulement, et seulement si le dossier n'a pas bougé depuis la lecture
  const majs = base.appels.filter((a) => a.op === "update");
  assert.equal(majs.length, 2);
  for (const m of majs) { assert.equal(filtre(m, "owner_id"), "o1"); assert.equal(filtre(m, "id"), "d1"); }
  assert.deepEqual(majs.map((m) => filtre(m, "updated_at")), ["t0", "t-opticien"]);
  for (const a of base.appels.filter((x) => x.op === "select")) assert.equal(filtre(a, "owner_id"), "o1");
  // Un autre document relit 320 : c'est une lecture que l'opticien a corrigée, rien n'est écrit ni dit
  assert.deepEqual(await ecrireSurChampsRelus(base.db, "o1", "d1", lecture("320")), { ok: true, ecrit: false, resultat: [] });
  assert.equal((base.dossier.champs as Record<string, unknown>).montant_total, "310");
});

test("assistant : une lecture nouvelle s'écrit sur les champs relus, la marque de l'opticien est dépassée, rien n'est perdu", async () => {
  const base = fausseBase({ champs: { montant_total: "320" }, updated_at: "t0" }, (n) => {
    if (n === 1) {
      base.dossier.champs = { montant_total: "310", numero_vente: "10001", saisies_opticien: { montant_total: { le: "2027-01-05T10:01:00.000Z", valeur: "310", refusees: ["320"] } } };
      base.dossier.updated_at = "t-opticien";
    }
  });
  const r = await ecrireSurChampsRelus(base.db, "o1", "d1", lecture("330"));
  assert.ok(r.ok);
  assert.equal(r.resultat.length, 1);
  assert.match(r.resultat[0], /^J'ai lu 330,00\s€ dans le document, vous aviez mis 310,00\s€ : j'ai mis 330,00\s€\. Si c'est une erreur, corrigez-le dans la fiche\.$/u);
  const champs = base.dossier.champs as Record<string, unknown>;
  assert.equal(champs.montant_total, "330");
  // Ce que l'opticien a écrit pendant la lecture reste : sa valeur sur un autre champ, ses valeurs refusées
  assert.equal(champs.numero_vente, "10001");
  assert.deepEqual(saisieOpticien(champs, "montant_total")?.refusees, ["320"]);
  assert.equal(saisieEnPlace(champs, "montant_total"), null);
  assert.equal(base.appels.filter((a) => a.op === "update").length, 2);
});

test("écriture : rien à écrire, panne, ou dossier qui change à chaque essai", async () => {
  // Rien à écrire : aucune mise à jour
  const rien = fausseBase({ champs: { montant_total: "300" }, updated_at: "t0" });
  assert.deepEqual(await ecrireSurChampsRelus(rien.db, "o1", "d1", lecture("300")), { ok: true, ecrit: false, resultat: [] });
  assert.equal(rien.appels.filter((a) => a.op === "update").length, 0);
  // Le dossier change à chaque essai : 3 essais au plus, puis rien n'est écrit
  const occupe = fausseBase({ champs: {}, updated_at: "t0" }, (n) => { occupe.dossier.updated_at = `autre${n}`; });
  const r = await ecrireSurChampsRelus(occupe.db, "o1", "d1", lecture("300"));
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.raison, "occupe");
  assert.equal(occupe.appels.filter((a) => a.op === "update").length, ESSAIS_ECRITURE);
  assert.deepEqual(occupe.dossier.champs, {});
  // Panne à l'écriture
  const panne = fausseBase({ champs: {}, updated_at: "t0" }, () => {}, true);
  const p = await ecrireSurChampsRelus(panne.db, "o1", "d1", lecture("300"));
  assert.equal(!p.ok && p.raison, "erreur");
});
