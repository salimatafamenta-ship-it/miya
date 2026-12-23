// Montants des factures faites dans le logiciel : contrôles ajoutés après relecture (23/12).
// 1. Montants lus sur la facture par la mission (a) : contrôlés contre le montant accordé, la part déjà connue sur la
//    facture et la fiche du dossier ; contredits → la fiche si elle est valable, sinon « Montant à compléter ».
// 2. « Changer de tâche » et montant sans trace d'écriture : rien n'est affirmé (« montants non datés »).
// 3. « Dupliquer » ne recopie plus les montants de l'ancienne vente.
// 4. Facture enregistrée par l'opticien avec son montant : part Sécu et reste à charge repris de la fiche seulement si
//    elle dit exactement le même total et la même part mutuelle ; sinon un écart à vérifier ; jamais le total ni la part.
// 5. Page Factures : une part connue à 0 s'affiche « 0,00 € » ; l'écart est affiché. 6. Pas de relance à 0,00 €.
// Valeurs inventées ; un faux client enregistre chaque requête (aucune base, aucun site).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  changementsDeVente, controleFactureSaisie, ecartAVerifier, ecartLuSurFacture, montantsDeLaFiche, montantsPourFacture,
} from "../lib/montants-facture";
import {
  colonnesCompletees, completerMontantsFactures, completionDeFacture, controlerFacturesSaisies, factureSaisieAControler,
  ligneFactureLogiciel, majFactureSaisie, montantsAEnregistrer, partInconnue, partsConnuesDe, STATUTS_MONTANT_COMPLETABLE,
  type FactureACompleter,
} from "../lib/facture-logiciel";
import { champsPourDuplicata } from "../lib/dossier-duplique";

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
const raison = (r: ReturnType<typeof montantsPourFacture>) => ("raison" in r ? r.raison : r.source);

// ---------------------------------------------------------------- Valeurs inventées

/** Une vente fictive : total 420 €, part mutuelle 380,50 €, part Sécu 9,50 €, reste à charge 30 €. */
const FICHE = { montant_total: "420", part_mutuelle: "380,50", part_secu: "9,50", reste_a_charge: "30" };
const MONTANTS = { montantTtc: 420, partMutuelle: 380.5, partSecu: 9.5, resteACharge: 30 };
/** Les mêmes montants lus sur la facture, part mutuelle et part Sécu inversées. */
const INVERSES = { total_ttc: 420, part_mutuelle: 9.5, part_secu: 380.5, reste_a_charge: 30 };
const note = (cle: string, apres: string, le: string) => ({ cle, avant: "", apres, par: "miya", source: "dans le document", le, mission: "m1" });
const ecritesLe = (le: string) => Object.entries(FICHE).map(([cle, v]) => note(cle, v, le));
const CHANGEMENT = { vente: { changement: { id: "v2", le: "2026-12-20T10:00:00Z", depuis: "Devis" } } };

// ---------------------------------------------------------------- 1. Montants lus sur la facture, contrôlés

test("(a) inversion part mutuelle / part Sécu : contredite par le montant accordé → la fiche, jamais 9,50 € de part mutuelle", () => {
  const r = montantsPourFacture({ resultat: { montant_accorde: 380.5, montants_facture: INVERSES }, champs: FICHE });
  assert.deepEqual(r, { montants: MONTANTS, source: "dossier" });
  // Sans le montant accordé : la fiche suffit à la contredire
  assert.deepEqual(montantsPourFacture({ resultat: { montants_facture: INVERSES }, champs: FICHE }), { montants: MONTANTS, source: "dossier" });
  // Sans fiche valable : rien n'est pris, « Montant à compléter » (incohérents)
  const sansFiche = montantsPourFacture({ resultat: { montant_accorde: 380.5, montants_facture: INVERSES }, champs: {} });
  assert.equal(raison(sansFiche), "incoherents");
  assert.match((sansFiche as { detail?: string }).detail ?? "", /n'est pas le montant accordé/);
  // Part mutuelle déjà connue sur la facture (montant à saisir sur le portail) : contredite aussi
  assert.equal(raison(montantsPourFacture({ resultat: { montants_facture: INVERSES }, champs: {}, partMutuelleConnue: 380.5 })), "incoherents");
  // Fiche illisible : la contradiction avec le montant accordé suffit
  assert.equal(raison(montantsPourFacture({ resultat: { montant_accorde: "380,50", montants_facture: INVERSES }, champs: null })), "incoherents");
  // La facture complétée porte la part mutuelle de la fiche : c'est elle que la liste « À facturer sur les plateformes » affiche
  const f: FactureACompleter = { id: "f1", owner_id: "o1", dossier_id: "d1", numero: "7701", statut: "emise",
    details: { source: "logiciel", enregistree_par: "robot", montant_a_completer: true, envoi_mutuelle: "a_faire" } };
  assert.equal(completionDeFacture(f, r)!.maj.part_mutuelle, 380.5);
});

test("(a) total seul égal au montant accordé, sans parts, alors que la fiche dit autre chose → la fiche", () => {
  const r = montantsPourFacture({ resultat: { montant_accorde: 380.5, montants_facture: { total_ttc: 380.5 } }, champs: FICHE });
  assert.deepEqual(r, { montants: MONTANTS, source: "dossier" });
  // Le même total seul, rien pour le contredire (fiche sans montant) : pris tel quel, parts inconnues
  assert.deepEqual(montantsPourFacture({ resultat: { montants_facture: { total_ttc: 380.5 } }, champs: {} }),
    { montants: { montantTtc: 380.5, partMutuelle: null, partSecu: null, resteACharge: null }, source: "facture" });
});

test("(a) contrôlé seulement par une fiche valable pour cette facture ; d'accord avec tout → (a)", () => {
  const lus = { montants_facture: { total_ttc: 410, part_mutuelle: 370.5, part_secu: 9.5, reste_a_charge: 30 } };
  // Fiche d'une autre vente (notée avant le changement) : elle ne dit rien de cette facture, (a) est pris
  const autreVente = { ...FICHE, ...CHANGEMENT, historique_champs: ecritesLe("2026-12-19T10:00:00Z") };
  assert.equal(raison(montantsPourFacture({ resultat: lus, champs: autreVente, debut: "2026-12-22T09:00:00Z" })), "facture");
  // Fiche incohérente avec le montant accordé, (a) d'accord avec lui : (a)
  assert.equal(raison(montantsPourFacture({ resultat: { ...lus, montant_accorde: 370.5 }, champs: FICHE })), "facture");
  // Tout concorde : (a), même avec un montant accordé et une part connue
  assert.deepEqual(montantsPourFacture({ resultat: { montant_accorde: 380.5, montants_facture: { total_ttc: 420, part_mutuelle: 380.5, part_secu: 9.5, reste_a_charge: 30 } },
    champs: FICHE, partMutuelleConnue: 380.5 }), { montants: MONTANTS, source: "facture" });
  // Contredite et fiche incohérente elle aussi : « Montant à compléter »
  assert.equal(raison(montantsPourFacture({ resultat: { montant_accorde: 380.5, montants_facture: INVERSES }, champs: { ...FICHE, reste_a_charge: "90" } })), "incoherents");
});

test("ecartLuSurFacture : chaque contradiction est dite, un montant absent d'un côté ne contredit rien", () => {
  const lus = { montantTtc: 420, partMutuelle: 380.5, partSecu: 9.5, resteACharge: 30 };
  assert.equal(ecartLuSurFacture(lus, {}), null);
  assert.equal(ecartLuSurFacture(lus, { montantAccorde: 380.5, partMutuelleConnue: 380.5, fiche: MONTANTS }), null);
  assert.match(ecartLuSurFacture(lus, { montantAccorde: 370 })!, /montant accordé/);
  assert.match(ecartLuSurFacture(lus, { partMutuelleConnue: 370 })!, /déjà notée sur la facture/);
  assert.match(ecartLuSurFacture(lus, { fiche: { ...MONTANTS, montantTtc: 421 } })!, /total lu/);
  assert.match(ecartLuSurFacture(lus, { fiche: { ...MONTANTS, partSecu: 9 } })!, /part Sécu/);
  assert.match(ecartLuSurFacture(lus, { fiche: { ...MONTANTS, resteACharge: 31 } })!, /reste à charge/);
  // Au centime près ; montant accordé nul ou absent : aucun contrôle
  assert.equal(ecartLuSurFacture(lus, { fiche: { ...MONTANTS, montantTtc: 420.004 } }), null);
  assert.equal(ecartLuSurFacture(lus, { montantAccorde: 0 }), null);
  assert.equal(ecartLuSurFacture({ ...lus, partMutuelle: null }, { montantAccorde: 370, fiche: { ...MONTANTS, partMutuelle: null } }), null);
});

// ---------------------------------------------------------------- 2. « Changer de tâche » et montants sans trace

test("changement + montants sans trace écrits après : la facture d'avant le changement n'est pas complétée avec eux", () => {
  // Facture A faite pendant la première vente ; changement ; l'assistant du document écrit les montants sans trace
  assert.equal(raison(montantsPourFacture({ resultat: null, champs: { ...FICHE, ...CHANGEMENT }, debut: "2026-12-18T09:00:00Z" })), "non_dates");
  // Facture de la nouvelle vente : pas davantage (leur vente est inconnue)
  assert.equal(raison(montantsPourFacture({ resultat: null, champs: { ...FICHE, ...CHANGEMENT }, debut: "2026-12-22T09:00:00Z" })), "non_dates");
  // Un seul montant sans trace suffit
  const unSansTrace = ecritesLe("2026-12-21T10:00:00Z").filter((h) => h.cle !== "reste_a_charge");
  assert.equal(raison(montantsDeLaFiche({ ...FICHE, ...CHANGEMENT, historique_champs: unSansTrace }, { debut: "2026-12-22T09:00:00Z" }) as never), "non_dates");
  // Un montant noté pendant une autre vente prime : « montants d'une autre vente »
  const melange = [...ecritesLe("2026-12-19T10:00:00Z").filter((h) => h.cle === "montant_total")];
  assert.equal(raison(montantsDeLaFiche({ ...FICHE, ...CHANGEMENT, historique_champs: melange }, { debut: "2026-12-22T09:00:00Z" }) as never), "autre_vente");
  // Écrits avec une trace après le changement : repris pour la facture de la nouvelle vente
  assert.equal(raison(montantsDeLaFiche({ ...FICHE, ...CHANGEMENT, historique_champs: ecritesLe("2026-12-21T10:00:00Z") }, { debut: "2026-12-22T09:00:00Z" }) as never), "dossier");
  // Sans « Changer de tâche » : un montant sans trace (saisi à la vente) reste repris
  assert.equal(raison(montantsDeLaFiche(FICHE) as never), "dossier");
});

test("changement : les deux dates d'un même « Changer de tâche » n'en font qu'un", () => {
  const champs = { vente: { changement: { le: "2026-12-20T10:00:00.100Z" } },
    ventes_precedentes: [{ remplacee_le: "2026-12-10T10:00:00Z" }, { remplacee_le: "2026-12-20T10:00:00.700Z" }] };
  assert.deepEqual(changementsDeVente(champs), [Date.parse("2026-12-10T10:00:00Z"), Date.parse("2026-12-20T10:00:00.100Z")]);
  assert.deepEqual(changementsDeVente({ vente: { changement: { le: "2026-12-20T10:00:00Z" } }, ventes_precedentes: [{ remplacee_le: "2026-12-20T10:05:00Z" }] }).length, 2);
});

// ---------------------------------------------------------------- 3. Dupliquer

test("dossier dupliqué : sans les montants de l'ancienne vente, sa facture reste « aucun montant dans le dossier »", () => {
  const duplique = champsPourDuplicata({ ...FICHE, montant_accorde: "380,50", mutuelle: "MUTUELLE FICTIVE", historique_champs: ecritesLe("2026-12-19T10:00:00Z") });
  assert.deepEqual(duplique, { mutuelle: "MUTUELLE FICTIVE" });
  assert.equal(raison(montantsPourFacture({ resultat: { montant_accorde: null }, champs: duplique })), "aucun_montant");
});

// ---------------------------------------------------------------- 4. Facture enregistrée par l'opticien avec son montant

/** Une facture « déjà faite dans le logiciel » saisie par l'opticien : total et part mutuelle, le reste à 0. */
const saisie = (autre: Partial<FactureACompleter> = {}, details: Record<string, unknown> = {}): FactureACompleter => ({
  id: "f5", owner_id: "o1", dossier_id: "d1", numero: "7705", statut: "emise", created_at: "2026-12-22T10:00:00Z",
  montant_ttc: 420, part_mutuelle: 380.5, part_secu: 0, reste_a_charge: 0, montant_paye: 0,
  details: { source: "logiciel", numero_logiciel: "7705", emise_le: "2026-12-22", enregistree_par: "opticien", envoi_mutuelle: "a_faire", ...details },
  ...autre,
});
const ficheValable = { montants: MONTANTS, source: "dossier" as const };

test("saisie : même total et même part mutuelle que la fiche, parts exactes → part Sécu et reste à charge repris", () => {
  assert.deepEqual(controleFactureSaisie(saisie(), ficheValable), { ecart: null, parts: { part_secu: 9.5, reste_a_charge: 30 } });
  // Part mutuelle en texte, comme la base peut la rendre
  assert.deepEqual(controleFactureSaisie(saisie({ montant_ttc: "420.00", part_mutuelle: "380.50" }), ficheValable)!.parts, { part_secu: 9.5, reste_a_charge: 30 });
  // Une part déjà renseignée ou déjà reprise n'est pas réécrite
  assert.deepEqual(controleFactureSaisie(saisie({ part_secu: 9.5 }), ficheValable)!.parts, { reste_a_charge: 30 });
  assert.deepEqual(controleFactureSaisie(saisie(), ficheValable, ["part_secu", "reste_a_charge"])!.parts, {});
  // Une part à 0 dans la fiche est reprise aussi (elle devient connue : « 0,00 € »)
  assert.deepEqual(controleFactureSaisie(saisie({ montant_ttc: 390 }), { montants: { ...MONTANTS, montantTtc: 390, resteACharge: 0 }, source: "dossier" })!.parts,
    { part_secu: 9.5, reste_a_charge: 0 });
});

test("saisie : rien n'est repris sans parts exactes, ni si la part mutuelle n'a pas été saisie", () => {
  for (const [nom, fiche, f] of [
    ["somme à 40 centimes près", { ...MONTANTS, resteACharge: 30.4 }, saisie()],
    ["part Sécu inconnue", { ...MONTANTS, partSecu: null }, saisie()],
    ["part mutuelle inconnue dans la fiche", { ...MONTANTS, partMutuelle: null }, saisie()],
    ["part mutuelle non saisie sur la facture", MONTANTS, saisie({ part_mutuelle: 0 })],
  ] as const) {
    const c = controleFactureSaisie(f, { montants: fiche, source: "dossier" });
    assert.deepEqual(c, { ecart: null, parts: {} }, nom);
  }
});

test("saisie : total ou part mutuelle différents de la fiche → un écart à vérifier, rien n'est complété", () => {
  // Total saisi qui n'est pas celui de la fiche (par exemple la part mutuelle saisie comme total)
  assert.deepEqual(controleFactureSaisie(saisie({ montant_ttc: 380.5, part_mutuelle: 0 }), ficheValable), { ecart: { montantTtc: 420 }, parts: {} });
  assert.deepEqual(controleFactureSaisie(saisie({ part_mutuelle: 370 }), ficheValable), { ecart: { partMutuelle: 380.5 }, parts: {} });
  // Fiche qui ne vaut pas pour cette facture : ni écart ni parts
  for (const r of [{ raison: "autre_vente" as const }, { raison: "non_dates" as const }, { raison: "aucun_montant" as const }, { raison: null }]) {
    assert.equal(controleFactureSaisie(saisie(), r), null, String(r.raison));
  }
  assert.equal(controleFactureSaisie(saisie({ montant_ttc: 0 }), ficheValable), null);
});

test("saisie : la mise à jour ne touche jamais le total ni la part mutuelle ; écart noté une fois, retiré quand il n'existe plus", () => {
  const parts = majFactureSaisie(saisie(), controleFactureSaisie(saisie(), ficheValable))!;
  assert.equal(parts.maj.part_secu, 9.5);
  assert.equal(parts.maj.reste_a_charge, 30);
  for (const c of ["montant_ttc", "part_mutuelle", "statut", "echeance"]) assert.equal(c in parts.maj, false, c);
  assert.deepEqual(parts.maj.details.parts_connues, ["part_secu", "reste_a_charge"]);
  assert.equal(parts.maj.details.parts_de, "dossier");
  assert.equal(parts.maj.details.numero_logiciel, "7705");
  assert.deepEqual(parts.parts, ["part_secu", "reste_a_charge"]);
  assert.equal(parts.note, "Facture n°7705 : part Sécu 9,50 € et reste à charge 30,00 € repris de la fiche du dossier (même total et même part mutuelle que la facture).");
  // Écart : noté, avec une note la première fois
  const f = saisie({ montant_ttc: 380.5, part_mutuelle: 0 });
  const ecart = majFactureSaisie(f, controleFactureSaisie(f, ficheValable))!;
  assert.deepEqual(Object.keys(ecart.maj), ["details"]);
  assert.equal(ecart.maj.details.ecart_dossier_total, "420.00");
  assert.equal("ecart_dossier_mutuelle" in ecart.maj.details, false);
  assert.equal(ecart.note, "Facture n°7705 : le total saisi (380,50 €) n'est pas celui de la fiche du dossier (420,00 €). À vérifier dans votre logiciel et dans la fiche du dossier ; Miya ne modifie pas un montant que vous avez saisi.");
  assert.equal(ecartAVerifier(ecart.maj.details), "Écart à vérifier : le dossier dit total 420,00 €");
  // Le même écart déjà noté : rien ; un autre écart : noté sans seconde note ; plus d'écart : retiré
  const notee = saisie({ montant_ttc: 380.5, part_mutuelle: 0 }, { ecart_dossier_total: "420.00" });
  assert.equal(majFactureSaisie(notee, controleFactureSaisie(notee, ficheValable)), null);
  const autre = majFactureSaisie(notee, controleFactureSaisie(notee, { montants: { ...MONTANTS, montantTtc: 430 }, source: "dossier" }))!;
  assert.equal(autre.maj.details.ecart_dossier_total, "430.00");
  assert.equal(autre.note, null);
  const corrigee = majFactureSaisie(notee, controleFactureSaisie(notee, { raison: "aucun_montant" }))!;
  assert.equal("ecart_dossier_total" in corrigee.maj.details, false);
  assert.equal(corrigee.note, null);
  // Rien à faire : null
  assert.equal(majFactureSaisie(saisie(), { ecart: null, parts: {} }), null);
});

test("saisie : seulement une facture de l'opticien, avec montant, ni payée, ni annulée, ni « Montant à compléter »", () => {
  assert.equal(factureSaisieAControler(saisie()), true);
  for (const [nom, f] of [
    ["payée", saisie({ statut: "payee" })], ["annulée", saisie({ statut: "annulee" })], ["brouillon", saisie({ statut: "brouillon" })],
    ["faite par Miya", saisie({}, { enregistree_par: "robot" })], ["à compléter", saisie({ montant_ttc: 0 }, { montant_a_completer: true })],
    ["sans montant", saisie({ montant_ttc: 0 })], ["autre source", saisie({}, { source: "assistant" })], ["sans dossier", saisie({ dossier_id: null })],
  ] as const) {
    assert.equal(factureSaisieAControler(f), false, nom);
    assert.equal(majFactureSaisie(f, controleFactureSaisie(saisie(), ficheValable)), null, nom);
  }
});

// ---------------------------------------------------------------- 4. Le passage (faux client)

type Appel = { table: string; op: "select" | "insert" | "update"; filtres: [string, string, unknown][]; valeur?: unknown; colonnes?: string };
type Reponse = { data?: unknown; error?: unknown };
function fauxClient(repondre: (a: Appel) => Reponse) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => { appels.push(a); const r = repondre(a); return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); };
    const filtre = (op: string) => (k: string, v: unknown) => { a.filtres.push([k, op, v]); return q; };
    const q: Record<string, unknown> = {
      select: (c?: string) => { if (a.op === "select") a.colonnes = c; return q; },
      insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; },
      update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: filtre("eq"), neq: filtre("neq"), not: filtre("not"), in: filtre("in"), is: filtre("is"), gt: filtre("gt"),
      or: (v: string) => { a.filtres.push(["or", "or", v]); return q; },
      order: () => q, limit: () => q, single: fin, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string, op = "eq") => a.filtres.find(([c, o]) => c === k && o === op)?.[2];
const majs = (appels: Appel[]) => appels.filter((a) => a.table === "factures" && a.op === "update");
const notes = (appels: Appel[]) => appels.filter((a) => a.table === "observations").map((a) => (a.valeur as { texte: string }).texte);

function base(o: { factures?: unknown[]; dossiers?: Reponse; miseAJour?: Reponse } = {}) {
  return fauxClient((a) => {
    if (a.table === "factures" && a.op === "select") return { data: o.factures ?? [saisie()] };
    if (a.table === "factures" && a.op === "update") return o.miseAJour ?? { data: [{ id: "f5" }] };
    if (a.table === "dossiers") return o.dossiers ?? { data: [{ id: "d1", owner_id: "o1", ...FICHE }] };
    return { data: [] };
  });
}

test("passage saisies : parts reprises, une seule écriture gardée par l'état lu, une note ; jamais le total ni la part mutuelle", async () => {
  const { db, appels } = base();
  assert.equal(await controlerFacturesSaisies(db, "o1"), 1);
  const lecture = appels.find((a) => a.table === "factures" && a.op === "select")!;
  assert.equal(filtre(lecture, "details->>source"), "logiciel");
  assert.equal(filtre(lecture, "details->>enregistree_par"), "opticien");
  assert.deepEqual(filtre(lecture, "statut", "in"), STATUTS_MONTANT_COMPLETABLE);
  assert.equal(filtre(lecture, "montant_ttc", "gt"), 0);
  assert.equal(filtre(lecture, "owner_id"), "o1");
  const [maj] = majs(appels);
  const v = maj.valeur as Record<string, unknown>;
  assert.equal(v.part_secu, 9.5);
  assert.equal(v.reste_a_charge, 30);
  assert.equal("montant_ttc" in v || "part_mutuelle" in v, false);
  // L'état lu : mêmes montants saisis, parts encore à 0, toujours pas « à compléter », même envoi, même écart
  for (const [k, op, val] of [["id", "eq", "f5"], ["owner_id", "eq", "o1"], ["dossier_id", "eq", "d1"], ["statut", "eq", "emise"],
    ["montant_ttc", "eq", 420], ["part_mutuelle", "eq", 380.5], ["part_secu", "eq", 0], ["reste_a_charge", "eq", 0],
    ["details->>envoi_mutuelle", "eq", "a_faire"]] as const) {
    assert.equal(filtre(maj, k, op), val, k);
  }
  for (const k of ["details->>montant_a_completer", "details->>ecart_dossier_total", "details->>ecart_dossier_mutuelle", "details->>transmission"]) {
    assert.ok(maj.filtres.some(([c, o]) => c === k && o === "is"), k);
  }
  assert.deepEqual(notes(appels), ["Facture n°7705 : part Sécu 9,50 € et reste à charge 30,00 € repris de la fiche du dossier (même total et même part mutuelle que la facture)."]);
  // La fiche lue dans le magasin de la facture
  const fiche = appels.find((a) => a.table === "dossiers")!;
  assert.equal(filtre(fiche, "owner_id"), "o1");
  // Deux passages simultanés : le second ne trouve plus la facture dans l'état lu → aucune seconde note
  const second = base({ miseAJour: { data: [] } });
  assert.equal(await controlerFacturesSaisies(second.db, "o1"), 0);
  assert.deepEqual(notes(second.appels), []);
});

test("passage saisies : total différent de la fiche → écart noté avec une note, aucun montant écrit ; fiche illisible → rien", async () => {
  const { db, appels } = base({ factures: [saisie({ montant_ttc: 380.5, part_mutuelle: 0 })] });
  assert.equal(await controlerFacturesSaisies(db, "o1"), 1);
  const [maj] = majs(appels);
  assert.deepEqual(Object.keys(maj.valeur as object), ["details"]);
  assert.equal((maj.valeur as { details: Record<string, unknown> }).details.ecart_dossier_total, "420.00");
  assert.equal(notes(appels).length, 1);
  for (const o of [{ dossiers: { error: { message: "lecture impossible" } } }, { dossiers: { data: [{ id: "d1", owner_id: "o2", ...FICHE }] } },
    { factures: [saisie({ statut: "payee" })] }, { factures: [saisie({ owner_id: "o2" })] }]) {
    const r = base(o);
    assert.equal(await controlerFacturesSaisies(r.db, "o1"), 0, JSON.stringify(o));
    assert.deepEqual(majs(r.appels), []);
    assert.deepEqual(notes(r.appels), []);
  }
});

test("passage : une facture « aucun montant » ne se complète pas avec des montants sans trace écrits après un changement", async () => {
  const facture: FactureACompleter = { id: "f1", owner_id: "o1", dossier_id: "d1", numero: "7701", statut: "emise", created_at: "2026-12-18T10:00:00Z",
    montant_ttc: 0, part_mutuelle: 0, part_secu: 0, reste_a_charge: 0, montant_paye: 0,
    details: { source: "logiciel", enregistree_par: "robot", mission_id: "m1", montant_a_completer: true, montant_raison: "aucun_montant",
      envoi_mutuelle: "envoyee", envoyee_le: "2026-12-18" } };
  const { db, appels } = fauxClient((a) => {
    if (a.table === "factures" && a.op === "select") return { data: [facture] };
    if (a.table === "factures" && a.op === "update") return { data: [{ id: "f1" }] };
    if (a.table === "missions") return { data: [{ id: "m1", owner_id: "o1", created_at: "2026-12-18T09:00:00Z" }] };
    if (a.table === "dossiers") return { data: [{ id: "d1", owner_id: "o1", montant_total: "450", part_mutuelle: "300", vente: CHANGEMENT.vente.changement }] };
    return { data: [] };
  });
  assert.equal(await completerMontantsFactures(db, "o1"), 0);
  const [maj] = majs(appels);
  assert.deepEqual(Object.keys(maj.valeur as object), ["details"]);
  assert.equal((maj.valeur as { details: Record<string, unknown> }).details.montant_raison, "non_dates");
  assert.deepEqual(notes(appels), []);
});

test("confirmerFacturesEmises fait aussi le passage des factures saisies", () => {
  assert.match(lire("lib/facture-emission.ts"), /await controlerFacturesSaisies\(db, ownerId, dossierId\)\.catch\(\(\) => 0\)/);
});

// ---------------------------------------------------------------- 5. Page Factures

test("page Factures : une part connue à 0 s'affiche « 0,00 € », une part jamais connue « — » ; l'écart est affiché", () => {
  // Facture complétée avec un reste à charge de 0 : connu
  const c = colonnesCompletees({ source: "logiciel", montant_a_completer: true }, montantsAEnregistrer({ montants: { ...MONTANTS, resteACharge: 0, partSecu: null }, source: "dossier" }))!;
  assert.deepEqual(c.details.parts_connues, ["part_mutuelle", "reste_a_charge"]);
  assert.equal(partInconnue(c.details, 0, "reste_a_charge"), false);
  assert.equal(partInconnue(c.details, 0, "part_secu"), true);
  // Sans la colonne précisée, ou sans parts connues : comme avant
  assert.equal(partInconnue(c.details, 0), true);
  assert.equal(partInconnue({ source: "logiciel" }, 0, "reste_a_charge"), true);
  assert.deepEqual(partsConnuesDe({ parts_connues: ["reste_a_charge", "autre"] }), ["reste_a_charge"]);
  // Enregistrée avec ses montants : mêmes parts connues
  const ligne = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "7701", date: "2026-12-22", par: "robot",
    ...montantsAEnregistrer({ montants: { ...MONTANTS, resteACharge: 0 }, source: "facture" }) }, "Client fictif");
  assert.deepEqual(ligne.details.parts_connues, ["part_mutuelle", "part_secu", "reste_a_charge"]);
  const page = lire("app/espace/factures/page.tsx");
  for (const cle of ["part_secu", "part_mutuelle", "reste_a_charge"]) {
    assert.match(page, new RegExp(`partInconnue\\(f\\.details, f\\.${cle}, "${cle}"\\) \\? "—" : euros\\(f\\.${cle}\\)`), cle);
  }
  assert.match(page, /ecartAVerifier\(f\.details\)/);
  assert.equal(ecartAVerifier({ ecart_dossier_total: "420.00", ecart_dossier_mutuelle: "380.50" }), "Écart à vérifier : le dossier dit total 420,00 €, part mutuelle 380,50 €");
  assert.equal(ecartAVerifier({}), "");
});

// ---------------------------------------------------------------- 6. Relances

test("relances : une facture à 0,00 € n'est jamais passée en retard ni relancée", () => {
  const jobs = lire("lib/jobs.ts");
  const relances = jobs.slice(jobs.indexOf("export async function jobRelances"), jobs.indexOf("export async function jobSynthese"));
  assert.match(relances, /update\(\{ statut: "en_retard" \}\)[\s\S]*?\.gt\("montant_ttc", 0\)[\s\S]*?\.or\(/);
  // … ni une facture pas encore déposée ou envoyée (« envoi à faire » : aucun paiement attendu avant le dépôt)
  assert.match(relances, /\.eq\("statut", "en_retard"\)\.gt\("montant_ttc", 0\)\s*\.or\("details->>envoi_mutuelle\.is\.null,details->>envoi_mutuelle\.neq\.a_faire"\)\.limit\(10\)/);
});

// ---------------------------------------------------------------- Lecture des montants de la fiche

test("fiche : « 1.250 » se lit 1 250 €, comme la fiche l'affiche", () => {
  assert.deepEqual(montantsDeLaFiche({ montant_total: "1.250" }), { montants: { montantTtc: 1250, partMutuelle: null, partSecu: null, resteACharge: null }, source: "dossier" });
  assert.deepEqual(montantsDeLaFiche({ montant_total: "1.250,40", part_mutuelle: "1.000" }),
    { montants: { montantTtc: 1250.4, partMutuelle: 1000, partSecu: null, resteACharge: null }, source: "dossier" });
});
