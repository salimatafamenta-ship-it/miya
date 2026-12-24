// La date de dépôt (ou d'envoi) d'une facture : enregistrée au clic « Facturé sur X » (aujourd'hui), écrite dans la
// fiche du dossier (« Date de dépôt / d'envoi »), visible dans le dossier et sur la page Factures ; le suivi du paiement
// part TOUJOURS de cette date (correction de l'opticienne, 24/12 01h00), jamais de la date de facture, et jamais avant
// le dépôt. Faux client, données 100 % fictives, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CHAMP_DATE_DEPOT, champsAvecDateDepot, champsSansDateDepot, CLE_DATE_DEPOT, dateDepotReprise, depotDeLaFacture, dernierDepot, ecrireDateDepot,
  phraseDepot, retirerDateDepot,
} from "../lib/date-depot";
import { CHAMPS_AJOUTES, CLE_SAISIES, saisieEnPlace, saisieOpticien } from "../lib/champs-dossier";
import { complementsChamps } from "../lib/detail-dossier";
import { echeanceApresEnvoi, envoiEnregistre, envoiMutuelle, ligneFactureLogiciel, jourParis } from "../lib/facture-logiciel";
import { echeanceApresDepot } from "../lib/facturer-chaine";

const lire = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const PORTAIL = { envoi_mutuelle: "envoyee", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Portail Test" }, envoyee_le: "2026-12-24" };
const EMAIL = { envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22" };

type Appel = { table: string; op: "select" | "update"; filtres: [string, unknown][]; valeur?: unknown };
/** Un faux dossier (et ses autres factures) : chaque écriture qui passe change `updated_at`. */
function fausseBase(dossier: { champs: unknown; updated_at: string }, autres: { details: unknown }[] = []) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = (liste = false) => {
      appels.push(a);
      if (table === "factures") return Promise.resolve({ data: autres, error: null });
      if (a.op === "select") return Promise.resolve({ data: liste ? [dossier] : { champs: dossier.champs, updated_at: dossier.updated_at }, error: null });
      if (a.filtres.find(([k]) => k === "updated_at")?.[1] !== dossier.updated_at) return Promise.resolve({ data: [], error: null });
      const v = a.valeur as { champs?: unknown; updated_at: string };
      if (v.champs !== undefined) dossier.champs = v.champs;
      dossier.updated_at = `${v.updated_at}#`;
      return Promise.resolve({ data: [{ id: "d1" }], error: null });
    };
    const q: Record<string, unknown> = {
      select: () => q, update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; }, neq: (k: string, v: unknown) => { a.filtres.push([`!${k}`, v]); return q; },
      maybeSingle: () => fin(), then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin(true).then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels, dossier };
}

test("« Facturé sur X » : la date du dépôt d'aujourd'hui est écrite dans la fiche du dossier (magasin et dossier filtrés)", async () => {
  const aujourdhui = jourParis(new Date("2026-12-24T09:00:00Z"));
  assert.equal(aujourdhui, "2026-12-24");
  const base = fausseBase({ champs: { numero_facture: "9419" }, updated_at: "t0" });
  assert.equal(await ecrireDateDepot(base.db, "o1", "d1", aujourdhui, new Date("2026-12-24T09:00:00Z")), true);
  assert.deepEqual(base.dossier.champs, { numero_facture: "9419", date_depot: "2026-12-24" });
  const maj = base.appels.find((a) => a.op === "update")!;
  assert.deepEqual(maj.filtres.filter(([k]) => k !== "updated_at"), [["id", "d1"], ["owner_id", "o1"]]);
  // Même date : rien n'est réécrit
  assert.equal(await ecrireDateDepot(base.db, "o1", "d1", aujourdhui), true);
  assert.equal(base.appels.filter((a) => a.op === "update").length, 1);
  // Le branchement : la fonction partagée par « Facturé sur X », « Envoyée à la mutuelle » (et l'envoi par Miya à la fusion)
  const serveur = lire("lib/facturer-chaine-serveur.ts");
  assert.match(serveur, /await ecrireDateDepot\(db, ownerId, o\.dossierId, o\.date\)/);
  assert.match(lire("app/espace/dossiers/[id]/facture-actions.ts"), /enregistrerEnvoiFacture\(/);
  // Le bouton de la liste envoie la date du jour, jamais une date choisie
  assert.match(lire("app/espace/facturer-plateformes/ListeChaine.tsx"), /const e = await facturer\(l, aujourdhui\)/);
});

test("le champ « Date de dépôt / d'envoi » : nouveau fait (remplace une saisie, notée dépassée), garde le dépôt le plus récent, se retire à « Annuler »", () => {
  const quand = new Date("2026-12-24T09:00:00Z");
  assert.deepEqual(champsAvecDateDepot({}, "2026-12-24", quand), { date_depot: "2026-12-24" });
  assert.equal(champsAvecDateDepot({ date_depot: "2026-12-24" }, "2026-12-24", quand), null);
  // Dossier à deux factures : la date du dépôt le plus récent reste
  assert.equal(champsAvecDateDepot({ date_depot: "2026-12-24" }, "2026-12-20", quand), null);
  assert.deepEqual(champsAvecDateDepot({ date_depot: "2026-12-20" }, "2026-12-24", quand), { date_depot: "2026-12-24" });
  assert.equal(champsAvecDateDepot({}, "24/12/2026", quand), null);
  // Une saisie de l'opticien remplacée par le nouveau dépôt : marquée dépassée (elle reste dans l'historique)
  const saisi = { date_depot: "2026-12-01", [CLE_SAISIES]: { date_depot: { le: "2026-12-02T10:00:00Z", valeur: "2026-12-01" } } };
  const apres = champsAvecDateDepot(saisi, "2026-12-24", quand)!;
  assert.equal(apres.date_depot, "2026-12-24");
  assert.equal(saisieEnPlace(apres, "date_depot"), null);
  assert.equal(saisieOpticien(apres, "date_depot")?.depassee, quand.toISOString());
  // « Annuler » : retirée si elle est encore là telle quelle ; la date d'une autre facture du dossier reprend sa place
  assert.deepEqual(champsSansDateDepot({ date_depot: "2026-12-24", mutuelle: "M" }, "2026-12-24"), { mutuelle: "M" });
  assert.deepEqual(champsSansDateDepot({ date_depot: "2026-12-24" }, "2026-12-24", "2026-12-20"), { date_depot: "2026-12-20" });
  assert.equal(champsSansDateDepot({ date_depot: "2026-12-23" }, "2026-12-24"), null);
  const corrigee = { date_depot: "2026-12-24", [CLE_SAISIES]: { date_depot: { le: "2026-12-24T09:01:00Z", valeur: "2026-12-24" } } };
  assert.equal(champsSansDateDepot(corrigee, "2026-12-24"), null);
  assert.equal(dernierDepot([{ details: EMAIL }, { details: PORTAIL }, { details: { envoi_mutuelle: "a_faire" } }]), "2026-12-24");
});

test("« Annuler » : la date retirée de la fiche, celle de l'autre facture du dossier remise", async () => {
  const base = fausseBase({ champs: { date_depot: "2026-12-24" }, updated_at: "t0" }, [{ details: EMAIL }]);
  assert.equal(await retirerDateDepot(base.db, "o1", "d1", "2026-12-24", "fa1"), true);
  assert.deepEqual(base.dossier.champs, { date_depot: "2026-12-22" });
  const lecture = base.appels.find((a) => a.table === "factures")!;
  assert.deepEqual(lecture.filtres, [["owner_id", "o1"], ["dossier_id", "d1"], ["!id", "fa1"]]);
  assert.match(lire("lib/facturer-chaine-serveur.ts"), /await retirerDateDepot\(db, ownerId, o\.dossierId, date, o\.factureId\)/);
});

test("visible dans le dossier (« Déposée sur … le … », champ repris de la facture) et sur la page Factures", () => {
  assert.equal(phraseDepot(PORTAIL), "Déposée sur Mutuelle Portail Test le 24/12/2026");
  assert.equal(phraseDepot(EMAIL), "Envoyée à la mutuelle le 22/12/2026");
  assert.equal(phraseDepot({ envoi_mutuelle: "a_faire", transmission: "portail_opticien" }), null);
  assert.deepEqual(depotDeLaFacture({ ...PORTAIL, envoyee_le: "2026-12-24T10:00:00Z" }), { date: "2026-12-24", mot: "Déposée", ou: "sur Mutuelle Portail Test" });
  // L'étape « Envoi » de la facture dans le dossier
  assert.equal(envoiMutuelle(PORTAIL)?.valeur, "Déposée sur Mutuelle Portail Test le 24/12/2026");
  // Le champ de la fiche, repris de la facture tant qu'il est vide
  assert.deepEqual(complementsChamps({ champs: {}, factures: [{ numero: "9419", statut: "emise", date_emission: "2026-12-23", details: PORTAIL }] }).date_depot,
    { valeur: "2026-12-24", source: "d’après la facture enregistrée" });
  assert.equal(dateDepotReprise({}, PORTAIL), "2026-12-24");
  assert.equal(dateDepotReprise({ date_depot: "2026-12-25" }, PORTAIL), null);
  // Page Factures : « Déposée le … » sous la date de la facture
  const factures = lire("app/espace/factures/page.tsx");
  assert.match(factures, /\{date\(f\.date_emission\)\}\{depotDeLaFacture\(f\.details\) && <><br \/><small className="muted">\{depotDeLaFacture\(f\.details\)!\.mot\} le /);
});

test("le champ de la fiche : la migration ajoute exactement CHAMP_DATE_DEPOT (ajout seul, retour arrière), sans toucher aux champs d'origine", () => {
  const sql = lire("supabase/migrations/20270126_champ_date_depot.sql");
  const m = /values\s*\(\s*'([a-z_]+)',\s*'((?:[^']|'')+)',\s*'([a-z_]+)',\s*'\{\}'::text\[\],\s*'([a-z_]+)',\s*array\['([a-z]+)'\],\s*(\d+),\s*'((?:[^']|'')+)'\s*\)\s*on conflict \(cle\) do nothing;/.exec(sql);
  assert.ok(m, "insertion lisible");
  const [, cle, nom, type, section, types, ordre, consigne] = m!;
  assert.deepEqual([cle, nom.replace(/''/g, "'"), type, section, [types], Number(ordre), consigne.replace(/''/g, "'")],
    [CHAMP_DATE_DEPOT.cle, CHAMP_DATE_DEPOT.nom, CHAMP_DATE_DEPOT.type, CHAMP_DATE_DEPOT.section, CHAMP_DATE_DEPOT.types, CHAMP_DATE_DEPOT.ordre, CHAMP_DATE_DEPOT.consigne]);
  assert.equal(CLE_DATE_DEPOT, "date_depot");
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ""), /\b(update|delete|alter|drop)\b/i);
  assert.match(lire("supabase/rollback/20270126_champ_date_depot_down.sql"), /delete from public\.champs_dossier where cle = 'date_depot';/);
  // Les champs ajoutés le 18/01 ne bougent pas (ce champ a sa propre migration)
  assert.ok(!CHAMPS_AJOUTES.some((c) => c.cle === "date_depot"));
});

test("échéance : TOUJOURS depuis la date de dépôt ou d'envoi (jamais la date de facture), jamais avant le dépôt ; aucune échéance recalculée", () => {
  const facture = { statut: "emise", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Portail Test" } } };
  // Facture du 01/12, déposée le 24/12, délai de 15 jours : échéance le 08/01, à partir du dépôt
  const r = envoiEnregistre(facture, "2026-12-24", 15);
  assert.ok(!("erreur" in r));
  assert.equal((r as { echeance: string }).echeance, "2027-01-08");
  assert.equal((r as { details: Record<string, unknown> }).details.envoyee_le, "2026-12-24");
  assert.equal(echeanceApresDepot("2026-12-24", 15), "2027-01-08");
  // Sans délai réglé : 30 jours après le dépôt
  assert.equal((envoiEnregistre(facture, "2026-12-24") as { echeance: string }).echeance, echeanceApresEnvoi("2026-12-24"));
  assert.equal(echeanceApresEnvoi("2026-12-24"), "2027-01-23");
  // Avant le dépôt : aucune échéance (le suivi du paiement ne démarre pas)
  const avant = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "9419", date: "2026-12-01", montantTtc: 400, par: "robot",
    portail: { plateforme: "Mutuelle Portail Test", accord: "", date_delivrance: "", montant: null } }, "TEST Client");
  assert.equal(avant.echeance, null);
  // Déjà « envoyée » : pas de nouvel enregistrement (jamais de double dépôt)
  assert.ok("erreur" in envoiEnregistre({ statut: "emise", details: PORTAIL }, "2026-12-25"));
  // Le calcul partagé n'a pas changé : enregistrerEnvoiFacture part de la date du dépôt ; aucune migration d'échéances
  assert.match(lire("lib/facturer-chaine-serveur.ts"), /envoiEnregistre\(f(?: as [^,]+)?, o\.date, /);
  assert.doesNotMatch(lire("supabase/migrations/20270126_champ_date_depot.sql"), /echeance/);
});
